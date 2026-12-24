// Host-level relay test: starts the real host with opt-in WebView2 debug ports,
// drives the real wallpaper/preview pages through CDP, and verifies the host
// forwards hand landmarks (and empty-hand clears) from wallpaper to preview.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDP, sleep, waitFor } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_EXE = join(ROOT, 'app', 'AuroraWish.exe');
const DEV_EXE = join(ROOT, 'host', 'bin', 'Release', 'net8.0-windows', 'win-x64', 'AuroraWish.exe');
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0sAAAAASUVORK5CYII=',
  'base64',
);
const EXE = process.env.AURORA_EXE || (existsSync(APP_EXE) ? APP_EXE : DEV_EXE);
// Without an explicit AURORA_WISH_DATA_DIR this run owns a fresh temp dir and removes it in finally.
// A caller-provided AURORA_WISH_DATA_DIR is used as-is and never removed here.
const PROVIDED_DATA_DIR = process.env.AURORA_WISH_DATA_DIR || '';
const DATA_DIR = PROVIDED_DATA_DIR || mkdtempSync(join(tmpdir(), 'AuroraWish-relay-'));
const STATUS = join(DATA_DIR, 'status.json');

function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
}
function readStatus() {
  try { return JSON.parse(readFileSync(STATUS, 'utf8')); } catch (_) { return null; }
}
async function stopHost() {
  try { spawnSync(EXE, ['--stop'], { windowsHide: true, timeout: 5000 }); } catch (_) { /* ignore */ }
  for (let i = 0; i < 40; i++) {
    const s = readStatus();
    if (!s) break;
    await sleep(100);
  }
}
function waitForExit(child, timeoutMs) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return Promise.race([new Promise((res) => child.once('exit', res)), sleep(timeoutMs)]);
}
async function fetchTarget(port, match, timeoutMs = 12000) {
  return waitFor(`CDP target on ${port} matching ${match}`, async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return list.find((t) => t.type === 'page' && typeof t.url === 'string' && t.url.includes(match)) || null;
  }, { timeoutMs, intervalMs: 200 });
}

let host = null;
let wall = null;
let prev = null;
let wallCdp = null;
let prevCdp = null;

try {
  if (!existsSync(EXE)) throw new Error('Missing host executable: ' + EXE);
  await stopHost();
  await sleep(350);
  const photosDir = join(DATA_DIR, 'photos');
  mkdirSync(photosDir, { recursive: true });
  writeFileSync(join(photosDir, 'test photo.png'), TINY_PNG);
  writeFileSync(join(photosDir, 'notes.txt'), 'not an image\n');
  const debugWallPort = await freePort();
  let debugPreviewPort = await freePort();
  while (debugPreviewPort === debugWallPort) debugPreviewPort = await freePort();
  host = spawn(EXE, ['--preview'], {
    env: {
      ...process.env,
      AURORA_WISH_DATA_DIR: DATA_DIR,
      AURORA_WEBVIEW_DEBUG_PORT: String(debugWallPort),
      AURORA_WEBVIEW_PREVIEW_DEBUG_PORT: String(debugPreviewPort),
    },
    stdio: 'ignore',
  });

  await waitFor('host status with preview ready + attached', () => {
    const s = readStatus();
    return s && s.pid === host.pid && s.previewReady === true && s.attached === true && s.previewHwnd;
  }, { timeoutMs: 30000, intervalMs: 200 });
  const st = readStatus();
  console.log(`  host pid=${st.pid} attached=${st.attached} previewReady=${st.previewReady}`);
  const photoStatus = await waitFor('status.photoCount === 1 for the seeded photo (notes.txt ignored)', () => {
    const s = readStatus();
    if (!s || s.pid !== host.pid) return null;
    if (s.photoCount === undefined) throw new Error('photoCount is undefined in status.json');
    return s.photoCount === 1 ? s : null;
  }, { timeoutMs: 5000, intervalMs: 100 });
  assert.equal(photoStatus.photoCount, 1, 'seeded test photo.png is counted and notes.txt is not');
  console.log(`  photo store: photoCount=${photoStatus.photoCount} (test photo.png counted, notes.txt ignored)`);
  const webDir = join(DATA_DIR, 'web');
  const webBuild = existsSync(webDir) ? readdirSync(webDir).find((id) => existsSync(join(webDir, id, 'index.html'))) : null;
  assert.ok(webBuild, `embedded web assets must be extracted under ${webDir}`);
  console.log(`  extracted web build=${webBuild}`);

  wall = await fetchTarget(debugWallPort, 'mode=wallpaper');
  prev = await fetchTarget(debugPreviewPort, 'mode=preview');
  wallCdp = new CDP(wall.webSocketDebuggerUrl);
  prevCdp = new CDP(prev.webSocketDebuggerUrl);
  await wallCdp.ready; await prevCdp.ready;
  const errors = [];
  const hook = (p) => errors.push(p.exceptionDetails?.exception?.description || 'exception');
  wallCdp.on('Runtime.exceptionThrown', hook);
  prevCdp.on('Runtime.exceptionThrown', hook);
  await wallCdp.send('Runtime.enable');
  await prevCdp.send('Runtime.enable');

  const pState = () => prevCdp.evaluate('window.__aurora.getState()');
  const wPost = (msg) => wallCdp.evaluate(`window.chrome.webview.postMessage(${JSON.stringify(msg)})`);
  await waitFor('preview page ready', async () => (await pState()).mode === 'preview', { timeoutMs: 10000 });
  await prevCdp.evaluate("document.querySelector('#enterBtn').click()");
  await waitFor('preview entered', async () => (await pState()).entered === true, { timeoutMs: 4000 });
  await sleep(250);

  // Seeded photo descriptors reach both web surfaces; a real pointer in the preview enlarges a snowflake.
  await waitFor('wallpaper receives the seeded photo descriptor', async () => {
    const s = await wallCdp.evaluate('window.__aurora.getState()');
    return !!(s && s.photos && s.photos.count === 1 && s.photos.items[0].id === 'test photo.png');
  }, { timeoutMs: 6000, intervalMs: 100 });
  const seeded = await waitFor('preview renders the seeded photo snowflake', async () => {
    const s = await pState();
    return s && s.photos && s.photos.count === 1 && s.photos.items.length === 1 ? s.photos : null;
  }, { timeoutMs: 6000, intervalMs: 100 });
  assert.equal(seeded.items[0].id, 'test photo.png', 'preview snowflake id is the seeded photo name');
  assert.equal(seeded.hoveredId, null, 'seeded preview photo starts closed');
  const seededPoint = await waitFor('seeded preview snowflake clear of the toolbar', async () => {
    const s = await pState();
    const it = s && s.photos && s.photos.items[0];
    if (!it) return null;
    const top = await prevCdp.evaluate(`document.elementFromPoint(${it.x}, ${it.y})?.id`);
    return top === 'scene' ? { x: it.x, y: it.y } : null;
  }, { timeoutMs: 15000, intervalMs: 150 });
  await prevCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: seededPoint.x, y: seededPoint.y, buttons: 0, button: 'none' });
  const seededOpen = await waitFor('preview hover opens the seeded photo', async () => {
    const s = await pState();
    return s.photos && s.photos.hoveredId === 'test photo.png' ? s.photos : null;
  }, { timeoutMs: 3000, intervalMs: 60 });
  assert.strictEqual(seededOpen.items[0].size, seededOpen.items[0].openSize, 'hovered seeded photo uses the open target size');
  assert.ok(seededOpen.items[0].openSize >= 180, `hovered seeded photo is enlarged (openSize=${seededOpen.items[0].openSize})`);
  const previewViewport = await prevCdp.evaluate('({ w: window.innerWidth, h: window.innerHeight })');
  const seededCorners = [[8, 8], [8, previewViewport.h - 8], [previewViewport.w - 8, previewViewport.h - 8]];
  const seededFar = seededCorners.reduce((a, b) => (Math.hypot(b[0] - seededPoint.x, b[1] - seededPoint.y) > Math.hypot(a[0] - seededPoint.x, a[1] - seededPoint.y) ? b : a));
  await prevCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: seededFar[0], y: seededFar[1], buttons: 0, button: 'none' });
  await waitFor('preview hover closes after the pointer leaves', async () => {
    const s = await pState();
    return !!(s.photos && s.photos.hoveredId === null && s.photos.items[0].size === seeded.items[0].size);
  }, { timeoutMs: 3000, intervalMs: 60 });
  console.log(`  seeded photo rendered in wallpaper+preview; real hover enlarged it to ${seededOpen.items[0].openSize}px and closed on leave`);

  // Simulate a camera becoming active (no physical camera on this PC) from the
  // wallpaper page so Preview reveals the hand panel.
  await wPost({ type: 'cameraStatus', status: 'active', reason: null });
  await waitFor('preview sees camera active + hand panel', async () => {
    const s = await pState();
    return s.connected === true && s.camera.status === 'active' && (await prevCdp.evaluate("document.querySelector('#handPanel').hidden")) === false;
  }, { timeoutMs: 5000, intervalMs: 100 });

  const pts = [];
  for (let i = 0; i < 21; i++) pts.push(0.36 + i * 0.011, 0.58 - i * 0.009);
  await wPost({ type: 'handFrame', points: pts, label: 'Open_Palm', score: 0.93 });
  await waitFor('preview receives relayed handFrame', async () => (await pState()).skeletonFrames >= 1, { timeoutMs: 4000, intervalMs: 80 });
  assert.match(await prevCdp.evaluate("document.querySelector('#handLabel').textContent"), /Open palm/i, 'relayed gesture label shown');
  const painted = await prevCdp.evaluate(`(() => { const c = document.querySelector('#handCanvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`);
  assert.ok(painted > 50, `relayed skeleton must be drawn on preview canvas (painted=${painted})`);
  console.log(`  real host relayed handFrame -> preview skeleton painted pixels=${painted}`);

  // Empty-hand frame clears the preview skeleton and resets the label.
  await wPost({ type: 'handFrame', points: [], label: 'None', score: 0 });
  await waitFor('preview clears on empty handFrame', async () => {
    const s = await pState();
    const label = await prevCdp.evaluate("document.querySelector('#handLabel').textContent");
    return s.skeletonFrames >= 2 && /No hand/i.test(label);
  }, { timeoutMs: 4000, intervalMs: 80 });
  const cleared = await prevCdp.evaluate(`(() => { const c = document.querySelector('#handCanvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`);
  assert.equal(cleared, 0, 'empty hand frame clears canvas');
  const framesAfterClear = (await pState()).skeletonFrames;

  // Malformed frame must be ignored by the host, and the relay must remain usable.
  await wPost({ type: 'handFrame', points: [1, 2, 3], label: 'Open_Palm', score: 1 });
  await wPost({ type: 'handFrame', points: pts.map(() => 'x'), label: 'Open_Palm', score: 1 });
  await sleep(350);
  assert.equal((await pState()).skeletonFrames, framesAfterClear, 'malformed handFrames are not forwarded');
  await wPost({ type: 'handFrame', points: pts, label: 'Closed_Fist', score: 0.9 });
  await waitFor('relay still works after malformed frames', async () => (await pState()).skeletonFrames > framesAfterClear, { timeoutMs: 3000, intervalMs: 80 });
  assert.match(await prevCdp.evaluate("document.querySelector('#handLabel').textContent"), /Closed fist/i);
  assert.deepEqual(errors, [], 'no page errors in relay participants');
  console.log('  empty-hand clear + malformed-frame rejection + recovery: OK');
} catch (err) {
  console.error('host-relay-smoke: FAIL —', err.message);
  process.exitCode = 1;
} finally {
  try { wallCdp?.close(); } catch (_) {}
  try { prevCdp?.close(); } catch (_) {}
  try {
    await stopHost();
    if (host) {
      try { host.kill(); } catch (_) {}
      await waitForExit(host, 5000);
      await sleep(300);
    }
  } finally {
    if (!PROVIDED_DATA_DIR) {
      try { rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (_) {}
    }
  }
}
if (!process.exitCode) console.log('host-relay-smoke: PASS');
