// Browser smoke test for the Aurora Wish standalone scene.
// Runs real Chrome via CDP and drives real pointer input; no mocks.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, startStaticServer, waitFor, sleep } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
const ART = join(ROOT, 'tests', 'artifacts');
mkdirSync(ART, { recursive: true });

let failed = false;
async function run() {
  const server = await startStaticServer(WEB);
  const session = await launchChrome({ width: 1920, height: 1080 });
  const { cdp } = session;
  const pageErrors = [], consoleErrors = [], requests = [];
  cdp.on('Runtime.exceptionThrown', (p) => pageErrors.push(p.exceptionDetails?.exception?.description || JSON.stringify(p.exceptionDetails)));
  cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push(p.args.map((a) => a.value ?? a.description).join(' ')); });
  cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') consoleErrors.push(p.entry.text); });
  cdp.on('Network.requestWillBeSent', (p) => requests.push(p.request.url));
  await cdp.send('Network.enable');

  const state = () => cdp.evaluate('window.__aurora.getState()');
  const shot = async (name) => {
    const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const buf = Buffer.from(r.data, 'base64');
    writeFileSync(join(ART, name), buf);
    console.log(`  saved ${name} (${Math.round(buf.length / 1024)} KB)`);
  };
  const move = (x, y, buttons = 0) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons, button: 'none' });
  const press = (x, y, button = 'left', clickCount = 1, buttons = button === 'left' ? 1 : button === 'middle' ? 4 : 0) =>
    cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons, clickCount });
  const release = (x, y, button = 'left', clickCount = 1) =>
    cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount });
  const clickAt = async (x, y, button = 'left') => {
    await move(x, y);
    await sleep(35);
    await press(x, y, button);
    await sleep(40);
    await release(x, y, button);
  };
  const clickSel = async (sel) => {
    const rect = await cdp.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()`);
    await clickAt(rect.x, rect.y);
  };
  const waitSettled = async (extra = 350) => {
    await waitFor('scene settled', async () => {
      const s = await state();
      return s && s.settled && !s.gathering;
    }, { timeoutMs: 60000, intervalMs: 150 });
    if (extra) await sleep(extra);
  };
  const clickFormation = async (index) => {
    const before = await state();
    await clickSel(`.pill[data-formation="${index}"]`);
    await waitFor(`formation ${index}`, async () => {
      const s = await state();
      return s.formationIndex === index && s.transforms > before.transforms;
    }, { timeoutMs: 6000, intervalMs: 80 });
    await waitSettled(500);
  };

  try {
    await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=standalone&hint=0` });
    await waitFor('page ready', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 25000 });
    assert.equal(await cdp.evaluate("document.body.dataset.fallback === 'true'"), false, 'WebGL fallback must not be shown');
    const stats = await cdp.evaluate(`window.__forms.map((f) => {
      let finite = true, minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (let i = 0; i < f.pos.length; i += 3) {
        const x = f.pos[i], y = f.pos[i + 1], z = f.pos[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) finite = false;
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      return { id: f.id, count: f.size.length, finite, minX, maxX, minY, maxY };
    })`);
    assert.deepEqual(stats.map((s) => s.id), ['tree', 'heart', 'snowflake', 'greeting']);
    for (const s of stats) {
      assert.equal(s.count, 12000, `${s.id} particle count`);
      assert.equal(s.finite, true, `${s.id} finite targets`);
      assert.ok(s.minX >= -1.8 && s.maxX <= 1.8 && s.minY >= -0.95 && s.maxY <= 0.95, `${s.id} bounds`);
    }
    let s0 = await state();
    assert.equal(s0.webgl, 'webgl2');
    await waitSettled(500);
    await shot('01-tree.png');

    // Enter with mouse through the real welcome button, then confirm the overlay is gone.
    await clickSel('#enterBtn');
    await waitFor('entered', () => cdp.evaluate("document.body.dataset.entered === 'true'"), { timeoutMs: 4000 });
    await sleep(950);
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('#intro')).visibility"), 'hidden');
    await shot('02-entered.png');

    // Formation pills via real clicks + gather/bloom settle + captures.
    for (const [i, name] of [[1, '03-heart.png'], [2, '04-snowflake.png'], [3, '05-greeting.png']]) {
      await clickFormation(i);
      const s = await state();
      assert.equal(s.formationName, ['tree', 'heart', 'snowflake', 'greeting'][i]);
      await shot(name);
    }
    await clickFormation(0);

    // Pointer hover: move onto scene at the upper right, assert orb is active.
    const path = [[860, 420], [920, 440], [990, 470], [1040, 500], [1080, 520]];
    for (const [x, y] of path) { await move(x, y); await sleep(35); }
    await sleep(120);
    let st = await state();
    assert.equal(st.pointerActive, true, 'pointer orb active on scene');
    assert.ok(Math.abs(st.pointerX - 1080) < 2 && Math.abs(st.pointerY - 520) < 2);

    // Hold -> glow.
    const glowBefore = st;
    await press(1080, 520);
    await waitFor('glow high', async () => (await state()).glow > 0.85, { timeoutMs: 8000, intervalMs: 80 });
    await sleep(260);
    await shot('06-glow.png');
    st = await state();
    assert.ok(st.glow > 0.85 && st.glowTarget === 1);
    await release(1080, 520);
    await waitFor('glow decay', async () => (await state()).glow < 0.15, { timeoutMs: 8000, intervalMs: 80 });
    assert.equal((await state()).glowTarget, 0);
    void glowBefore;
    await sleep(450);

    // Fast real horizontal sweep -> gust.
    const gustBefore = await state();
    await move(460, 500); await sleep(40);
    for (let i = 1; i <= 8; i++) { await move(Math.round(460 + (1300 - 460) * i / 8), 500); await sleep(22); }
    await waitFor('gust triggered', async () => (await state()).gustCount > gustBefore.gustCount, { timeoutMs: 4000, intervalMs: 30 });
    await sleep(60);
    await shot('07-gust.png');
    st = await state();
    assert.ok(st.gustCount === gustBefore.gustCount + 1);
    await sleep(800);

    // Real double-click -> next formation (gather + bloom).
    const beforeDbl = await state();
    await clickAt(700, 360);
    await sleep(70);
    await press(700, 360, 'left', 2);
    await sleep(40);
    await release(700, 360, 'left', 2);
    await waitFor('double-click transform', async () => {
      const now = await state();
      return now.transforms > beforeDbl.transforms && now.formationIndex === (beforeDbl.formationIndex + 1) % 4;
    }, { timeoutMs: 5000, intervalMs: 80 });
    await waitSettled(400);

    // Stress: rapid pill clicks while gather/bloom is still in flight must land on the last target.
    const tBeforeStress = await state();
    for (const i of [2, 3, 1, 3, 1, 0, 2]) {
      await clickSel(`.pill[data-formation="${i}"]`);
      await sleep(45);
    }
    await waitFor('stress target', async () => (await state()).formationIndex === 2, { timeoutMs: 5000, intervalMs: 80 });
    await waitSettled(400);
    st = await state();
    assert.equal(st.formationName, 'snowflake');
    assert.ok(st.transforms >= tBeforeStress.transforms + 7, 'each pill click counted');
    for (const key of ['glow', 'glowTarget', 'gustStrength', 'fps', 'time', 'morphTime', 'frames']) {
      assert.ok(Number.isFinite(st[key]), `finite state ${key}=${st[key]}`);
    }
    assert.ok(st.frames > 30, 'animation loop is running');

    // Runtime resource origins: local loopback or data: only.
    const badRequests = requests.filter((u) => !u.startsWith(server.url) && !u.startsWith('data:'));
    assert.deepEqual(badRequests, [], 'all runtime requests must be local');
    assert.deepEqual(pageErrors, [], 'no uncaught page errors');
    assert.deepEqual(consoleErrors, [], 'no console errors');
    console.log(`  state: formation=${st.formationName}, frames=${st.frames}, fps=${Math.round(st.fps)}, requests=${requests.length}, errors=0`);
  } finally {
    await session.close();
    await server.close();
  }
}

try {
  await run();
  console.log('browser-smoke: PASS');
} catch (err) {
  failed = true;
  console.error('browser-smoke: FAIL —', err.message);
  process.exitCode = 1;
}
void failed;
