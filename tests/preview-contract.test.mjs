// Companion preview contract test: a mocked WebView2 host bridge drives the
// real preview page over CDP and asserts command/state/handFrame behaviour.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, startStaticServer, waitFor, sleep } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
const ART = join(ROOT, 'tests', 'artifacts');
mkdirSync(ART, { recursive: true });

const MOCK_HOST = `(() => {
  try {
    const listeners = [];
    window.__hostOutbox = [];
    const existing = window.chrome || {};
    const bridge = {
      postMessage: (m) => { window.__hostOutbox.push(m); },
      addEventListener: (type, cb) => { if (type === 'message') listeners.push(cb); },
    };
    try { Object.defineProperty(existing, 'webview', { value: bridge, configurable: true }); }
    catch (_) { existing.webview = bridge; }
    try { window.chrome = existing; } catch (_) {}
    window.__hostSend = (obj) => { for (const l of listeners.slice()) l({ data: obj }); };
    window.__gumCalled = 0;
    if (navigator.mediaDevices) {
      try {
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
          value: async () => { window.__gumCalled++; throw new Error('preview must not open a camera'); },
          configurable: true,
        });
      } catch (_) {}
    }
    window.__audioCreated = 0;
    const OrigAC = window.AudioContext || window.webkitAudioContext;
    if (OrigAC) {
      window.AudioContext = new Proxy(OrigAC, { construct(target, args) { window.__audioCreated++; return new target(...args); } });
    }
  } catch (err) { window.__mockError = String(err); }
})();`;

let failed = false;
async function run() {
  const server = await startStaticServer(WEB);
  const session = await launchChrome({ width: 1280, height: 800 });
  const { cdp } = session;
  const pageErrors = [], consoleErrors = [], requests = [];
  cdp.on('Runtime.exceptionThrown', (p) => pageErrors.push(p.exceptionDetails?.exception?.description || JSON.stringify(p.exceptionDetails)));
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type !== 'error') return;
    const text = p.args.map((a) => a.value ?? a.description).join(' ');
    if (/^INFO: .*(XNNPACK|TensorFlow Lite)/.test(text)) return;
    consoleErrors.push(text);
  });
  cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') consoleErrors.push(p.entry.text); });
  cdp.on('Network.requestWillBeSent', (p) => requests.push(p.request.url));
  await cdp.send('Network.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK_HOST });

  const outbox = () => cdp.evaluate('window.__hostOutbox || []');
  const state = () => cdp.evaluate('window.__aurora.getState()');
  const sendHost = (obj) => cdp.evaluate(`window.__hostSend(${JSON.stringify(obj)})`);
  const gmCalled = () => cdp.evaluate('window.__gumCalled || 0');
  const audioCreated = () => cdp.evaluate('window.__audioCreated || 0');
  const rect = async (sel) => cdp.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  const move = (x, y, buttons = 0) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons, button: 'none' });
  const press = (x, y, buttons = 1, clickCount = 1) => cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons, clickCount });
  const release = (x, y, clickCount = 1) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount });
  const clickAt = async (x, y) => { await move(x, y); await sleep(30); await press(x, y); await sleep(35); await release(x, y); };
  const clickSel = async (sel) => { const r = await rect(sel); await clickAt(r.x, r.y); };
  const waitSettled = async (extra = 350) => {
    await waitFor('preview settled', async () => { const s = await state(); return s && s.settled && !s.gathering; }, { timeoutMs: 30000, intervalMs: 120 });
    if (extra) await sleep(extra);
  };
  const hasCommand = (msgs, action, extra = {}) => msgs.some((m) => m && m.type === 'command' && m.action === action && Object.entries(extra).every(([k, v]) => m[k] === v));
  const handState = (cameraStatus, cameraEnabled, extra = {}) => ({
    type: 'hostState', formation: 0, cameraStatus, cameraReason: null, cameraEnabled, soundEnabled: false, previewOpen: true, connected: true, ...extra,
  });

  try {
    const url = `${server.url}/index.html?mode=preview&hint=0`;
    await cdp.send('Page.navigate', { url });
    await waitFor('preview ready', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 20000 });
    await waitFor('previewReady posted', async () => (await outbox()).some((m) => m && m.type === 'previewReady'), { timeoutMs: 5000, intervalMs: 80 });
    assert.equal(await cdp.evaluate('window.__mockError || null'), null, 'mock bridge installed');

    // Initial host state drives Heart; overlay stays visible until the user enters.
    await sendHost({
      type: 'hostState', formation: 1, cameraStatus: 'unavailable',
      cameraReason: 'No camera found on this PC — mouse gestures are ready.',
      cameraEnabled: false, soundEnabled: false, previewOpen: true, connected: true,
    });
    await waitFor('heart from hostState', async () => { const s = await state(); return s.formationIndex === 1 && s.formationName === 'heart'; }, { timeoutMs: 5000 });
    await waitSettled(300);
    let s = await state();
    assert.equal(s.mode, 'preview');
    assert.equal(s.connected, true);
    assert.equal(s.entered, false, 'overlay waits for user entry');
    assert.equal(await cdp.evaluate("document.querySelector('#intro').checkVisibility()"), true);

    // Enter with mouse: hides overlay, applies music choice via command, never creates AudioContext.
    await clickSel('#enterBtn');
    await waitFor('entered in preview', async () => (await state()).entered === true, { timeoutMs: 4000 });
    await sleep(200);
    let msgs = await outbox();
    assert.ok(hasCommand(msgs, 'setSound', { enabled: true }), 'Enter applies Play music choice');
    assert.equal(await audioCreated(), 0, 'preview must not create an AudioContext');
    assert.equal(await gmCalled(), 0, 'preview must not call getUserMedia');
    await waitFor('overlay hidden after Enter', () => cdp.evaluate("getComputedStyle(document.querySelector('#intro')).visibility === 'hidden'"), { timeoutMs: 2500, intervalMs: 80 });

    // Formation pills send commands; local formation waits for hostState.
    await sendHost({ type: 'hostState', formation: 1, cameraStatus: 'unavailable', cameraReason: 'No camera found on this PC — mouse gestures are ready.', cameraEnabled: false, soundEnabled: true, previewOpen: true, connected: true });
    await sleep(80);
    await clickSel('.pill[data-formation="0"]');
    await waitFor('setFormation command', async () => hasCommand(await outbox(), 'setFormation', { index: 0 }), { timeoutMs: 3000 });
    await sleep(150);
    s = await state();
    assert.equal(s.formationIndex, 1, 'preview does not change formation before hostState');
    await sendHost({ type: 'hostState', formation: 0, cameraStatus: 'unavailable', cameraReason: 'No camera found on this PC — mouse gestures are ready.', cameraEnabled: false, soundEnabled: true, previewOpen: true, connected: true });
    await waitFor('tree from hostState', async () => (await state()).formationIndex === 0, { timeoutMs: 5000 });
    await waitSettled(300);
    s = await state();
    assert.equal(s.formationName, 'tree');

    // Sound button commands the host; still no local AudioContext.
    await clickSel('#soundBtn');
    await waitFor('setSound false command', async () => hasCommand(await outbox(), 'setSound', { enabled: false }), { timeoutMs: 3000 });
    assert.equal(await audioCreated(), 0, 'preview sound toggle never creates a local AudioContext');

    // Camera button commands the host and never opens a camera locally.
    await clickSel('#camBtn');
    await waitFor('setCamera true command', async () => hasCommand(await outbox(), 'setCamera', { enabled: true }), { timeoutMs: 3000 });
    assert.equal(await gmCalled(), 0, 'preview camera toggle never calls getUserMedia');
    await sendHost(handState('starting', true, { cameraReason: null }));
    await sleep(120);
    assert.equal(await cdp.evaluate("document.querySelector('#handPanel').hidden"), true, 'hand panel hidden while starting');
    await sendHost(handState('active', true, { cameraReason: null }));
    await waitFor('hand panel visible', () => cdp.evaluate("document.querySelector('#handPanel').hidden === false"), { timeoutMs: 4000 });
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('#handVideo')).display"), 'none', 'companion preview has no second webcam video');
    const pts = [];
    for (let i = 0; i < 21; i++) { pts.push(0.35 + i * 0.012, 0.55 - i * 0.01); }
    await sendHost({ type: 'handFrame', points: pts, label: 'Open_Palm', score: 0.93 });
    await waitFor('handFrame processed', async () => (await state()).skeletonFrames >= 1, { timeoutMs: 3000 });
    assert.match(await cdp.evaluate("document.querySelector('#handLabel').textContent"), /Open palm/i);
    // Empty-hand frames clear the skeleton and label (relayed when the hand leaves view).
    await sendHost({ type: 'handFrame', points: [], label: 'None', score: 0 });
    await waitFor('empty handFrame clears skeleton', async () => (await state()).skeletonFrames >= 2, { timeoutMs: 3000 });
    await waitFor('hand label resets', async () => /No hand/i.test(await cdp.evaluate("document.querySelector('#handLabel').textContent")), { timeoutMs: 3000 });
    const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(join(ART, '10-preview-contract.png'), Buffer.from(r.data, 'base64'));

    // Local preview gestures mirror and send semantic commands when connected.
    const canvasPoint = { x: 760, y: 430 };
    await move(canvasPoint.x, canvasPoint.y); await sleep(50);
    await press(canvasPoint.x, canvasPoint.y);
    await waitFor('glow command from preview', async () => hasCommand(await outbox(), 'glow', { on: true }), { timeoutMs: 2000 });
    await waitFor('local preview glow', async () => (await state()).glow > 0.6, { timeoutMs: 4000, intervalMs: 60 });
    await release(canvasPoint.x, canvasPoint.y);
    await waitFor('glow off command', async () => hasCommand(await outbox(), 'glow', { on: false }), { timeoutMs: 2000 });
    await waitFor('local glow decays', async () => (await state()).glow < 0.2, { timeoutMs: 4000, intervalMs: 60 });
    const gustBefore = (await state()).gustCount;
    await move(400, 430); await sleep(35);
    for (let i = 1; i <= 7; i++) { await move(Math.round(400 + 480 * i / 7), 430); await sleep(20); }
    await waitFor('gust command from preview', async () => hasCommand(await outbox(), 'gust'), { timeoutMs: 2500, intervalMs: 30 });
    assert.ok((await state()).gustCount > gustBefore, 'preview gust mirrors locally');
    await sleep(500);
    await clickAt(620, 360); await sleep(65);
    await press(620, 360, 1, 2); await sleep(35); await release(620, 360, 2);
    await waitFor('next command from preview double-click', async () => hasCommand(await outbox(), 'next'), { timeoutMs: 2500 });

    // Disconnect: banner visible, disabled controls, no further commands or local glow.
    const beforeDisconnect = await outbox();
    await sendHost({ ...handState('active', true), connected: false, formation: 0, soundEnabled: true });
    await waitFor('disconnected class', () => cdp.evaluate("document.body.classList.contains('disconnected')"), { timeoutMs: 2000 });
    assert.equal(await cdp.evaluate("document.querySelector('#disconnectedBanner').checkVisibility()"), true);
    assert.equal(await cdp.evaluate("document.querySelector('#soundBtn').disabled"), true, 'toolbar disabled when disconnected');
    assert.equal(await cdp.evaluate("document.querySelector('.pill').disabled"), true, 'formation pills disabled when disconnected');
    await move(640, 430); await sleep(30);
    await press(640, 430); await sleep(40); await release(640, 430);
    await cdp.evaluate("document.querySelector('.pill[data-formation=\"2\"]').click()");
    await sleep(250);
    const afterDisconnect = await outbox();
    assert.equal(afterDisconnect.length, beforeDisconnect.length, 'no commands emitted while disconnected');

    // Reload: camera-starting flow keeps overlay up until host reports active.
    await cdp.send('Page.navigate', { url });
    await waitFor('preview ready again', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 20000 });
    await waitFor('previewReady posted again', async () => (await outbox()).some((m) => m && m.type === 'previewReady'), { timeoutMs: 5000 });
    await sendHost(handState('off', false, { cameraReason: null }));
    await sleep(200);
    assert.equal((await state()).entered, false);
    await clickSel('#handBtn');
    await waitFor('camera enable command from hand button', async () => hasCommand(await outbox(), 'setCamera', { enabled: true }), { timeoutMs: 3000 });
    await sleep(160);
    assert.equal((await state()).entered, false, 'overlay waits for camera active');
    assert.ok((await cdp.evaluate("document.querySelector('#introError').textContent")).length > 0, 'overlay shows waking state');
    // Stale optimistic state race: an unavailable status with cameraEnabled still true is not terminal.
    await sendHost(handState('unavailable', true, { cameraReason: 'stale previous error' }));
    await sleep(180);
    assert.equal((await state()).entered, false, 'pending camera entry ignores stale unavailable while cameraEnabled=true');
    assert.ok(!/stale previous error/.test(await cdp.evaluate("document.querySelector('#introError').textContent")), 'stale camera error is not shown while enable is pending');
    await sendHost(handState('starting', true, { cameraReason: null }));
    await sleep(180);
    assert.equal((await state()).entered, false, 'overlay stays while host camera is starting');
    await sendHost(handState('active', true, { cameraReason: null }));
    await waitFor('entered when host camera active', async () => (await state()).entered === true, { timeoutMs: 4000 });
    await waitFor('overlay hidden after active', () => cdp.evaluate("getComputedStyle(document.querySelector('#intro')).visibility === 'hidden' || document.body.dataset.entered === 'true'"), { timeoutMs: 2500 });
    assert.equal(await cdp.evaluate("document.querySelector('#handPanel').hidden"), false);
    assert.equal(await gmCalled(), 0, 'preview still never called getUserMedia');
    assert.equal(await audioCreated(), 0, 'preview still never created AudioContext');

    const bad = requests.filter((u) => !u.startsWith(server.url) && !u.startsWith('data:'));
    assert.deepEqual(bad, [], 'preview loads no third-party resources');
    assert.deepEqual(pageErrors, [], 'no uncaught preview errors');
    assert.deepEqual(consoleErrors, [], 'no preview console errors');
    console.log(`  preview protocol: commands/state/handFrame/disconnect/entry OK (requests=${requests.length})`);
  } finally {
    await session.close();
    await server.close();
  }
}

async function runWebglFailureCheck() {
  const server = await startStaticServer(WEB);
  const session = await launchChrome({ width: 1280, height: 800, extraArgs: ['--disable-3d-apis', '--disable-webgl', '--disable-webgl2'] });
  const { cdp } = session;
  try {
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK_HOST });
    await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=preview&hint=0` });
    await waitFor('WebGL fallback ready', () => cdp.evaluate("document.body.dataset.ready === 'true' && document.body.dataset.fallback === 'true'"), { timeoutMs: 20000 });
    assert.equal(await cdp.evaluate("document.querySelector('#fallback').checkVisibility()"), true, 'WebGL failure card visible');
    const msgs = await cdp.evaluate('window.__hostOutbox || []');
    assert.ok(msgs.some((m) => m && m.type === 'engineFailed' && typeof m.reason === 'string' && m.reason.length > 0), 'engineFailed posted to host');
    console.log('  preview engine-failure fallback: OK');
  } finally {
    await session.close();
    await server.close();
  }
}

try {
  await run();
  await runWebglFailureCheck();
  console.log('preview-contract: PASS');
} catch (err) {
  failed = true;
  console.error('preview-contract: FAIL —', err.message);
  process.exitCode = 1;
}
void failed;
