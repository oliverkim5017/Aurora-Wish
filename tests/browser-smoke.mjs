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

    // Add-photo controls are preview-only and must never appear in standalone mode.
    const addPhotoDisplays = () => cdp.evaluate(`(() => {
      const display = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).display : null; };
      return { intro: display('#introAddPhotoBtn'), toolbar: display('#addPhotoBtn') };
    })()`);
    let addUi = await addPhotoDisplays();
    assert.equal(addUi.intro, 'none', 'welcome Add photos button hidden in standalone mode');
    assert.equal(addUi.toolbar, 'none', 'toolbar Add photo button hidden in standalone mode');

    // Enter with mouse through the real welcome button, then confirm the overlay is gone.
    await clickSel('#enterBtn');
    await waitFor('entered', () => cdp.evaluate("document.body.dataset.entered === 'true'"), { timeoutMs: 4000 });
    await sleep(950);
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('#intro')).visibility"), 'hidden');
    addUi = await addPhotoDisplays();
    assert.equal(addUi.intro, 'none', 'welcome Add photos button stays hidden in standalone mode after entry');
    assert.equal(addUi.toolbar, 'none', 'toolbar Add photo button stays hidden in standalone mode after entry');
    // Wallpaper uses the same non-preview mode and must keep them hidden too.
    await cdp.evaluate("document.body.dataset.mode = 'wallpaper'");
    addUi = await addPhotoDisplays();
    assert.equal(addUi.intro, 'none', 'welcome Add photos button hidden in wallpaper mode');
    assert.equal(addUi.toolbar, 'none', 'toolbar Add photo button hidden in wallpaper mode');
    await cdp.evaluate("document.body.dataset.mode = 'standalone'");

    // Audio: entering with "Play music" checked starts the local synthesized soundscape.
    await waitFor('audio enabled after Enter', async () => {
      const a = (await state()).audio;
      return a.enabled === true && a.contextState === 'running';
    }, { timeoutMs: 5000, intervalMs: 80 });
    let audio = (await state()).audio;
    assert.equal(audio.contextState, 'running', 'enabled audio must have a running AudioContext');
    console.log(`  audio after Enter: enabled=${audio.enabled}, context=${audio.contextState}`);
    // Toolbar sound button toggles off and back on.
    await clickSel('#soundBtn');
    await waitFor('audio off via toolbar', async () => (await state()).audio.enabled === false, { timeoutMs: 4000, intervalMs: 80 });
    await clickSel('#soundBtn');
    await waitFor('audio on via toolbar', async () => (await state()).audio.enabled === true, { timeoutMs: 4000, intervalMs: 80 });
    // Keyboard M toggles off and back on.
    const pressKey = async (key) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: 'Key' + key.toUpperCase(), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: 'Key' + key.toUpperCase(), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
    };
    await pressKey('m');
    await waitFor('audio off via M', async () => (await state()).audio.enabled === false, { timeoutMs: 4000, intervalMs: 80 });
    await pressKey('m');
    await waitFor('audio on via M', async () => (await state()).audio.enabled === true, { timeoutMs: 4000, intervalMs: 80 });
    // Serialized desired state: after a real suspend, two synchronous toggles from
    // disabled must end disabled (off -> on -> off), not both latch on.
    await clickSel('#soundBtn');
    await waitFor('audio off before rapid toggles', async () => (await state()).audio.enabled === false, { timeoutMs: 4000, intervalMs: 80 });
    await sleep(850);
    await cdp.evaluate("document.querySelector('#soundBtn').click(); document.querySelector('#soundBtn').click();");
    await sleep(900);
    audio = (await state()).audio;
    assert.equal(audio.enabled, false, `two rapid toggles from disabled must end disabled; got enabled=${audio.enabled}, context=${audio.contextState}`);
    await clickSel('#soundBtn');
    await waitFor('audio re-enabled after rapid toggles', async () => {
      const a = (await state()).audio;
      return a.enabled === true && a.contextState === 'running';
    }, { timeoutMs: 5000, intervalMs: 80 });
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

// ---------------------------------------------------------------- camera checks
async function runCameraChecks() {
  const server = await startStaticServer(WEB);
  try {
    // (a) Normal flags on this camera-less PC: graceful unavailable, overlay usable.
    {
      const session = await launchChrome({ width: 1280, height: 800 });
      const { cdp } = session;
      const errs = [];
      cdp.on('Runtime.exceptionThrown', (p) => errs.push(p.exceptionDetails?.exception?.description || 'exception'));
      cdp.on('Runtime.consoleAPICalled', (p) => {
        if (p.type !== 'error') return;
        const text = p.args.map((a) => a.value ?? a.description).join(' ');
        // MediaPipe's WASM runtime prints this informational line through console.error.
        if (/^INFO: .*(XNNPACK|TensorFlow Lite)/.test(text)) return;
        errs.push(text);
      });
      const state = () => cdp.evaluate('window.__aurora.getState()');
      const rect = async (sel) => cdp.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
      const click = async (sel) => {
        const r = await rect(sel);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
        await sleep(30);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 });
        await sleep(35);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', buttons: 0, clickCount: 1 });
      };
      try {
        await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=standalone&hint=0` });
        await waitFor('ready (no-camera)', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 25000 });
        await waitFor('tree settled', async () => (await state()).settled, { timeoutMs: 30000 });
        await click('#handBtn');
        await waitFor('camera unavailable', async () => (await state()).camera.status === 'unavailable', { timeoutMs: 10000, intervalMs: 120 });
        const s = await state();
        assert.match(String(s.camera.reason || ''), /camera/i, 'no-camera reason is user-readable');
        assert.equal(s.entered, false, 'overlay stays available after camera failure');
        const msg = await cdp.evaluate("document.querySelector('#introError').textContent");
        assert.match(msg, /camera/i, 'overlay shows camera error');
        assert.equal(await cdp.evaluate("document.querySelector('#intro').checkVisibility()"), true);
        // Mouse entry still works after failure.
        await click('#enterBtn');
        await waitFor('mouse entry after camera failure', async () => (await state()).entered === true, { timeoutMs: 4000 });
        assert.equal(await cdp.evaluate("document.querySelector('#handPanel').hidden"), true);
        const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        writeFileSync(join(ART, '08-camera-unavailable.png'), Buffer.from(r.data, 'base64'));
        assert.deepEqual(errs, [], 'no camera-unavailable page errors');
        console.log('  camera unavailable path: OK');
      } finally { await session.close(); }
    }

    // (b) Fake camera device: full local pipeline through MediaPipe on bundled assets.
    {
      const session = await launchChrome({ width: 1280, height: 720, extraArgs: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
      const { cdp } = session;
      const errs = [], requests = [];
      cdp.on('Runtime.exceptionThrown', (p) => errs.push(p.exceptionDetails?.exception?.description || 'exception'));
      cdp.on('Runtime.consoleAPICalled', (p) => {
        if (p.type !== 'error') return;
        const text = p.args.map((a) => a.value ?? a.description).join(' ');
        // MediaPipe's WASM runtime prints this informational line through console.error.
        if (/^INFO: .*(XNNPACK|TensorFlow Lite)/.test(text)) return;
        errs.push(text);
      });
      cdp.on('Network.requestWillBeSent', (p) => requests.push(p.request.url));
      await cdp.send('Network.enable');
      const state = () => cdp.evaluate('window.__aurora.getState()');
      const rect = async (sel) => cdp.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
      const click = async (sel) => {
        const r = await rect(sel);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
        await sleep(30);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 });
        await sleep(35);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', buttons: 0, clickCount: 1 });
      };
      try {
        await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=standalone&hint=0` });
        await waitFor('ready (fake camera)', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 25000 });
        await waitFor('tree settled (fake camera)', async () => (await state()).settled, { timeoutMs: 30000 });
        await click('#handBtn');
        await waitFor('camera active with fake device', async () => {
          const s = await state();
          return s.camera.status === 'active' && s.camera.ready === true && s.camera.frameCount > 5;
        }, { timeoutMs: 45000, intervalMs: 250 });
        const s = await state();
        assert.equal(s.entered, true, 'successful camera start enters the scene');
        assert.equal(await cdp.evaluate("document.querySelector('#handPanel').hidden"), false, 'hand panel visible while tracking');
        await sleep(350);
        const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        writeFileSync(join(ART, '09-camera-fake.png'), Buffer.from(r.data, 'base64'));
        await click('#camBtn');
        await waitFor('camera stopped', async () => (await state()).camera.status === 'off', { timeoutMs: 6000, intervalMs: 100 });
        assert.equal(await cdp.evaluate("document.querySelector('#handPanel').hidden"), true);

        // (c) Delayed getUserMedia + stop/start race: a stale first start must never
        // attach its late stream or leak its tracks once a second start is running.
        await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=standalone&hint=0` });
        await waitFor('ready (delayed camera)', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 25000 });
        await waitFor('tree settled (delayed camera)', async () => (await state()).settled, { timeoutMs: 30000 });
        await cdp.evaluate(`(() => {
          const md = navigator.mediaDevices;
          window.__origGUM = md.getUserMedia.bind(md);
          window.__gumWaiters = [];
          window.__gumCalls = 0;
          window.__trackStops = 0;
          md.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'fake', label: 'Fake Camera', groupId: 'fake' }];
          md.getUserMedia = async (constraints) => {
            window.__gumCalls++;
            const call = window.__gumCalls;
            if (call <= 2) await new Promise((resolve) => { window.__gumWaiters[call] = resolve; });
            const stream = await window.__origGUM(constraints);
            for (const t of stream.getTracks()) { const stop = t.stop.bind(t); t.stop = () => { window.__trackStops++; stop(); }; }
            return stream;
          };
        })()`);
        await click('#handBtn');
        await waitFor('first getUserMedia pending', async () => (await cdp.evaluate('window.__gumCalls')) === 1, { timeoutMs: 45000, intervalMs: 200 });
        await click('#enterBtn');
        await waitFor('entered while camera pending', async () => (await state()).entered === true, { timeoutMs: 4000 });
        await click('#camBtn');
        await waitFor('camera off after cancelling pending start', async () => (await state()).camera.status === 'off', { timeoutMs: 5000 });
        // Restart while the stale first attempt is still pending; the second
        // attempt is also awaiting getUserMedia, so it is still "starting".
        await click('#camBtn');
        await waitFor('second getUserMedia pending', async () => (await cdp.evaluate('window.__gumCalls')) === 2, { timeoutMs: 15000, intervalMs: 120 });
        // Resolve the obsolete first attempt while the second is still in flight.
        await cdp.evaluate('window.__gumWaiters[1]()');
        await sleep(900);
        const raceState = await state();
        assert.equal(raceState.camera.status, 'starting', 'stale first attempt must not promote itself to active while second start is pending');
        assert.ok((await cdp.evaluate('window.__trackStops')) >= 1, 'stale first stream tracks must be stopped, not leaked');
        await cdp.evaluate('window.__gumWaiters[2]()');
        await waitFor('second camera start active', async () => (await state()).camera.status === 'active', { timeoutMs: 10000, intervalMs: 150 });
        await click('#camBtn');
        await waitFor('camera stopped after race', async () => (await state()).camera.status === 'off', { timeoutMs: 6000, intervalMs: 100 });
        console.log('  camera start/stop generation guard: OK');

        const bad = requests.filter((u) => !u.startsWith(server.url) && !u.startsWith('data:') && !u.startsWith('blob:'));
        assert.deepEqual(bad, [], 'camera pipeline uses only local bundled assets');
        assert.deepEqual(errs, [], 'no fake-camera page errors');
        console.log(`  camera fake-device path: OK (frames=${s.camera.frameCount}, requests=${requests.length})`);
      } finally { await session.close(); }
    }
  } finally {
    await server.close();
  }
}

try {
  await run();
  await runCameraChecks();
  console.log('browser-smoke: PASS');
} catch (err) {
  failed = true;
  console.error('browser-smoke: FAIL —', err.message);
  process.exitCode = 1;
}
void failed;
