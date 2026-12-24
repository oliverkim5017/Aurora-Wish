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
  await cdp.send('DOM.enable');
  await cdp.send('Accessibility.enable');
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
  const addPhotoUi = () => cdp.evaluate(`(() => {
    const read = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return { exists: false };
      const cs = getComputedStyle(el);
      return {
        exists: true, display: cs.display, visibility: cs.visibility, disabled: el.disabled,
        visible: el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
        label: el.textContent.trim(),
      };
    };
    return { intro: read('#introAddPhotoBtn'), toolbar: read('#addPhotoBtn') };
  })()`);
  const addPhotoAccessibleName = async () => {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#addPhotoBtn' });
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    const button = nodes.find((n) => n.role && n.role.value === 'button');
    return button && button.name ? button.name.value : '';
  };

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
    assert.equal(await cdp.evaluate("(() => { const el = document.querySelector('#photoLayer'); return el ? getComputedStyle(el).visibility + '/' + getComputedStyle(el).pointerEvents : 'missing #photoLayer'; })()"), 'hidden/none', 'photo layer exists and stays hidden/click-through while the intro is open');

    // Add-photo buttons: visible in preview and each posts one addPhotos command to the host.
    let addUi = await addPhotoUi();
    assert.equal(addUi.intro.exists, true, 'welcome Add photos button exists');
    assert.equal(addUi.toolbar.exists, true, 'toolbar Add photo button exists');
    assert.notEqual(addUi.intro.display, 'none', 'welcome Add photos button is shown in preview mode');
    assert.equal(addUi.intro.visible, true, 'welcome Add photos button is visible on the welcome screen');
    assert.equal(addUi.intro.label, 'Add photos');
    assert.notEqual(addUi.toolbar.display, 'none', 'toolbar Add photo button is shown in preview mode');
    assert.equal(addUi.toolbar.label, 'Add photo');
    await clickSel('#introAddPhotoBtn');
    await waitFor('addPhotos command from welcome button', async () => (await outbox()).filter((m) => m && m.type === 'command' && m.action === 'addPhotos').length === 1, { timeoutMs: 3000 });

    // Enter with mouse: hides overlay, applies music choice via command, never creates AudioContext.
    await clickSel('#enterBtn');
    await waitFor('entered in preview', async () => (await state()).entered === true, { timeoutMs: 4000 });
    await sleep(200);
    let msgs = await outbox();
    assert.ok(hasCommand(msgs, 'setSound', { enabled: true }), 'Enter applies Play music choice');
    assert.equal(await audioCreated(), 0, 'preview must not create an AudioContext');
    assert.equal(await gmCalled(), 0, 'preview must not call getUserMedia');
    await waitFor('overlay hidden after Enter', () => cdp.evaluate("getComputedStyle(document.querySelector('#intro')).visibility === 'hidden'"), { timeoutMs: 2500, intervalMs: 80 });
    assert.deepEqual((await state()).photos, { count: 0, hoveredId: null, items: [] }, 'no photo snowflakes before the host sends photos');
    await waitFor('toolbar Add photo visible after entering', async () => (await addPhotoUi()).toolbar.visible === true, { timeoutMs: 2500, intervalMs: 80 });
    const beforeToolbarClick = (await outbox()).length;
    await clickSel('#addPhotoBtn');
    await waitFor('addPhotos command from toolbar button', async () => (await outbox()).filter((m) => m && m.type === 'command' && m.action === 'addPhotos').length === 2, { timeoutMs: 3000 });
    assert.deepEqual(
      (await outbox()).slice(beforeToolbarClick),
      [{ type: 'command', action: 'addPhotos' }],
      'toolbar Add photo click emits only the addPhotos command',
    );
    const toolbarAddPhotoState = await cdp.evaluate(`(() => {
      const btn = document.querySelector('#addPhotoBtn');
      return { active: btn.classList.contains('active'), ariaPressed: btn.hasAttribute('aria-pressed') };
    })()`);
    assert.equal(toolbarAddPhotoState.active, false, 'toolbar Add photo does not receive the formation active class');
    assert.equal(toolbarAddPhotoState.ariaPressed, false, 'toolbar Add photo has no formation aria-pressed attribute');
    assert.deepEqual(
      (await outbox()).filter((m) => m && m.type === 'command' && m.action === 'addPhotos'),
      [{ type: 'command', action: 'addPhotos' }, { type: 'command', action: 'addPhotos' }],
      'both add-photo buttons post the exact host command',
    );
    for (const width of [920, 1000, 1040, 1041]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
      await sleep(80);
      const spanDisplay = await cdp.evaluate("getComputedStyle(document.querySelector('#addPhotoBtn span')).display");
      assert.equal(spanDisplay, width <= 1040 ? 'none' : 'block', `toolbar Add photo label visibility at ${width}px`);
      assert.equal(await addPhotoAccessibleName(), 'Add photo', `toolbar Add photo accessible name at ${width}px`);
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(80);

    // Photo snowflakes: host `photos` descriptors render as tiny snowflakes that enlarge under a real pointer.
    const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0sAAAAASUVORK5CYII=';
    await sendHost({ type: 'photos', photos: [{ id: 'test.png', name: 'test', url: TINY_PNG }] });
    const photoBase = await waitFor('photo snowflake rendered from host photos message', async () => {
      const p = (await state()).photos;
      return p && p.count === 1 && p.items.length === 1 ? p.items[0] : null;
    }, { timeoutMs: 5000, intervalMs: 80 });
    assert.equal((await state()).photos.hoveredId, null, 'no photo is open before the pointer reaches it');
    assert.ok(photoBase.size >= 18 && photoBase.size <= 26, `base snowflake size stays tiny (got ${photoBase.size})`);
    assert.strictEqual(photoBase.openSize, 224, 'open size follows round(clamp(min(1280,800)*0.28,180,260))');
    const photoCss = await cdp.evaluate(`(() => {
      const layer = getComputedStyle(document.querySelector('#photoLayer'));
      const size = getComputedStyle(document.querySelector('.photo-snowflake__size'));
      const photo = getComputedStyle(document.querySelector('.photo-snowflake__photo'));
      return {
        layer: [layer.position, layer.pointerEvents, layer.overflow, layer.zIndex, layer.opacity, layer.visibility].join(' '),
        transitionProperty: size.transitionProperty,
        transitionDuration: size.transitionDuration,
        radius: photo.borderRadius,
        fit: photo.backgroundSize,
      };
    })()`);
    assert.equal(photoCss.layer, 'fixed none hidden 9 1 visible', 'entered photo layer is fixed, click-through, clipped, and stacked above the title');
    assert.equal(photoCss.transitionProperty, 'width, height', 'size wrapper transitions width/height');
    assert.equal(photoCss.transitionDuration, '0.22s, 0.22s', 'size transition lasts 220 ms');
    assert.equal(photoCss.radius, '50%', 'photo is circular');
    assert.equal(photoCss.fit, 'cover', 'photo covers its circle');
    assert.equal(await cdp.evaluate("getComputedStyle(document.querySelector('.photo-snowflake__flake')).backgroundImage.includes('snowflake.svg')"), true, 'snowflake frame uses the SVG asset');
    // Wait out the toolbar strip at the top-right so the real pointer lands on the scene canvas.
    const photoPoint = await waitFor('photo snowflake clear of the toolbar', async () => {
      const p = (await state()).photos;
      if (!p || p.count !== 1 || p.items.length !== 1) return null;
      const it = p.items[0];
      const top = await cdp.evaluate(`document.elementFromPoint(${it.x}, ${it.y})?.id`);
      return top === 'scene' ? { x: it.x, y: it.y } : null;
    }, { timeoutMs: 15000, intervalMs: 150 });
    await move(photoPoint.x, photoPoint.y);
    const photoOpen = await waitFor('photo hovered by real CDP mouse move', async () => {
      const p = (await state()).photos;
      return p && p.hoveredId === 'test.png' ? p : null;
    }, { timeoutMs: 3000, intervalMs: 60 });
    assert.equal(photoOpen.items[0].hovered, true, 'hovered photo flagged');
    assert.strictEqual(photoOpen.items[0].size, photoOpen.items[0].openSize, 'open target size equals openSize');
    assert.ok(photoOpen.items[0].openSize >= 180, `hovered photo enlarges (got ${photoOpen.items[0].openSize})`);
    // Move to the corner farthest from the snowflake so the pointer is certainly outside its hover radius.
    const photoAt = (await state()).photos.items[0];
    const corners = [[8, 8], [8, 790], [1272, 790]];
    const far = corners.reduce((a, b) => (Math.hypot(b[0] - photoAt.x, b[1] - photoAt.y) > Math.hypot(a[0] - photoAt.x, a[1] - photoAt.y) ? b : a));
    await move(far[0], far[1]);
    await waitFor('photo hover ends when mouse moves away', async () => (await state()).photos.hoveredId === null, { timeoutMs: 3000, intervalMs: 60 });
    const photoClosed = (await state()).photos;
    assert.equal(photoClosed.items[0].hovered, false, 'closed photo no longer flagged');
    assert.strictEqual(photoClosed.items[0].size, photoBase.size, 'size returns to the base size after hover');
    assert.equal(await audioCreated(), 0, 'photo hover never creates an AudioContext');
    assert.equal(await gmCalled(), 0, 'photo hover never calls getUserMedia');

    // Interactive UI clears the open photo instead of hovering through the toolbar.
    const reopenPoint = await waitFor('photo snowflake clear of the toolbar again', async () => {
      const p = (await state()).photos;
      const it = p && p.items[0];
      if (!it) return null;
      const top = await cdp.evaluate(`document.elementFromPoint(${it.x}, ${it.y})?.id`);
      return top === 'scene' ? { x: it.x, y: it.y } : null;
    }, { timeoutMs: 15000, intervalMs: 150 });
    await move(reopenPoint.x, reopenPoint.y);
    await waitFor('photo hovered again', async () => (await state()).photos.hoveredId === 'test.png', { timeoutMs: 2000, intervalMs: 60 });
    const soundPoint = await rect('#soundBtn');
    await move(soundPoint.x, soundPoint.y);
    await waitFor('interactive toolbar clears photo hover', async () => (await state()).photos.hoveredId === null, { timeoutMs: 2000, intervalMs: 60 });

    // photoNotice is shown as a toast in preview only.
    await sendHost({ type: 'photoNotice', message: 'Added 1 photo.' });
    await waitFor('photoNotice toast', () => cdp.evaluate("document.querySelector('#toast').textContent.includes('Added 1 photo.')"), { timeoutMs: 2000, intervalMs: 60 });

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
    const addUiOff = await addPhotoUi();
    assert.equal(addUiOff.intro.disabled, true, 'welcome Add photos disabled when disconnected');
    assert.equal(addUiOff.toolbar.disabled, true, 'toolbar Add photo disabled when disconnected');
    await move(640, 430); await sleep(30);
    await press(640, 430); await sleep(40); await release(640, 430);
    await cdp.evaluate("document.querySelector('.pill[data-formation=\"2\"]').click()");
    await cdp.evaluate("document.querySelector('#addPhotoBtn').click(); document.querySelector('#introAddPhotoBtn').click()");
    await sleep(250);
    const afterDisconnect = await outbox();
    assert.equal(afterDisconnect.length, beforeDisconnect.length, 'no commands emitted while disconnected');
    await sendHost({ ...handState('active', true), connected: true, formation: 0, soundEnabled: true });
    await waitFor('add-photo buttons re-enabled on reconnect', async () => {
      const ui = await addPhotoUi();
      return ui.intro.disabled === false && ui.toolbar.disabled === false;
    }, { timeoutMs: 2000, intervalMs: 80 });
    const addUiOn = await addPhotoUi();
    assert.equal(addUiOn.intro.disabled, false, 'welcome Add photos enabled after reconnect');
    assert.equal(addUiOn.toolbar.disabled, false, 'toolbar Add photo enabled after reconnect');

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

    await runPhotoSnowEdgeChecks(cdp);
    console.log('  photo snow edge semantics: validation/preload/generation/hover/motion/clamp/reduced-motion OK');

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

// Deterministic edge coverage for web/js/photos.js: real DOM + CSS in a hidden same-origin
// iframe, with only the two browser APIs it drives (Image loading, animation frames) and
// Math.random scripted so positions, timing, stale preloads and respawns are reproducible.
async function runPhotoSnowEdgeChecks(cdp) {
  await cdp.evaluate(`(async () => {
    const fail = (msg) => { throw new Error('photo snow edge check: ' + msg); };
    const eq = (a, b, msg) => { if (a !== b) fail(msg + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); };
    const ok = (v, msg) => { if (!v) fail(msg); };
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0sAAAAASUVORK5CYII=';
    const degOf = (el) => parseFloat((el.style.transform.match(/rotate\\(([-0-9.eE]+)deg\\)/) || [0, 'NaN'])[1]);
    const mod = await import('/js/photos.js');
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:800px;border:0;visibility:hidden';
    const loaded = new Promise((r) => { frame.onload = r; });
    frame.src = 'about:blank';
    document.body.append(frame);
    await loaded;
    const fw = frame.contentWindow;
    const fd = frame.contentDocument;
    const makeLayer = () => { const d = fd.createElement('div'); fd.body.append(d); return d; };

    const OrigImage = fw.Image;
    const OrigRAF = fw.requestAnimationFrame;
    const origRandom = Math.random;
    const pending = [];
    let autoLoad = true;
    fw.Image = function FakeImage() {
      this.onload = null; this.onerror = null; this._src = '';
      Object.defineProperty(this, 'src', {
        get() { return this._src; },
        set(v) { this._src = v; if (autoLoad) { if (this.onload) this.onload(); } else pending.push(this); },
      });
    };
    let now = 0;
    let rafQ = [];
    fw.requestAnimationFrame = (cb) => { rafQ.push(cb); return rafQ.length; };
    const step = (ms) => { now += ms; const q = rafQ; rafQ = []; for (const cb of q) cb(now); };
    let rng = 0.5;
    let advance = false;
    Math.random = () => { if (advance) rng = (rng + 0.137) % 1; return rng; };
    const withRng = (v, fn) => { const prev = rng; rng = v; try { return fn(); } finally { rng = prev; } };
    const photo = (id) => ({ id, name: id, url: PNG });
    const spawnWith = (snow, ids, rngs) => {
      autoLoad = false;
      pending.length = 0;
      snow.setPhotos(ids.map(photo));
      const imgs = pending.splice(0);
      eq(imgs.length, ids.length, 'every valid descriptor preloads an Image');
      for (let i = 0; i < imgs.length; i++) withRng(rngs[i], () => { if (imgs[i].onload) imgs[i].onload(); });
      autoLoad = true;
    };

    try {
      // ---- validation, preload failures, stale generations, rebuild clears hover
      {
        autoLoad = false;
        pending.length = 0;
        const layer = makeLayer();
        const snow = mod.createPhotoSnow({ layer });
        eq(snow.getState().count, 0, 'a fresh instance is empty');
        eq(snow.getState().hoveredId, null, 'a fresh instance has no hovered photo');
        snow.setPhotos([
          { id: 'bad-url', name: 'x', url: 'https://evil.example/a.png' },
          { id: 'http-url', name: 'x', url: 'http://photos.local/a.png' },
          { id: 'bad-id', url: 'javascript:alert(1)' },
          { id: 7, name: 'x', url: PNG },
          { id: 'no-url' },
          null, 'nope', 42,
        ]);
        eq(pending.length, 0, 'invalid descriptors are rejected before any Image preload');
        snow.setPhotos('not-a-list');
        eq(pending.length, 0, 'non-array photo lists are ignored');
        snow.setPhotos([photo('stale')]);
        eq(pending.length, 1, 'valid descriptor preloads');
        snow.setPhotos([photo('broken'), photo('fresh')]);
        eq(pending.length, 3, 'rebuild preloads the new list');
        const imgs = pending.splice(0);
        withRng(0.4, () => imgs[0].onload());
        eq(snow.getState().count, 0, 'a stale generation load is ignored after rebuild');
        imgs[1].onerror();
        eq(snow.getState().count, 0, 'a failed preload is skipped');
        withRng(0.4, () => imgs[2].onload());
        eq(snow.getState().count, 1, 'only the loaded fresh descriptor appears');
        eq(snow.getState().items[0].id, 'fresh', 'item id comes from the descriptor');
        const el = layer.querySelector('.photo-snowflake');
        ok(el, 'snowflake root exists');
        eq(el.dataset.photoId, 'fresh', 'root carries data-photo-id');
        const rot = el.firstElementChild;
        eq(rot && rot.className, 'photo-snowflake__rot', 'rotation wrapper');
        const sizeEl = rot.firstElementChild;
        eq(sizeEl && sizeEl.className, 'photo-snowflake__size', 'size wrapper');
        eq(sizeEl.children.length, 2, 'size wrapper has flake + photo');
        eq(sizeEl.children[0].className, 'photo-snowflake__flake', 'flake frame element');
        eq(sizeEl.children[1].className, 'photo-snowflake__photo', 'photo element');
        ok(sizeEl.children[1].style.backgroundImage.indexOf('url("' + PNG + '")') === 0, 'photo uses the validated url as background-image');
        ok(el.style.transform.indexOf('translate3d(') === 0, 'root positioned with translate3d');
        const it = snow.getState().items[0];
        ok(it.size >= 18 && it.size <= 26, 'base size stays in 18..26 px');
        eq(it.openSize, 224, 'open size = round(clamp(min(1280,800)*0.28,180,260))');
        snow.setPointer(it.x, it.y);
        eq(snow.getState().hoveredId, 'fresh', 'closed snowflake opens under the pointer');
        snow.setPhotos([]);
        const st = snow.getState();
        eq(st.count, 0, 'rebuild removes previous items');
        eq(st.hoveredId, null, 'rebuild clears hovered state');
        eq(layer.children.length, 0, 'rebuild clears the layer DOM');
        step(16);
        eq(rafQ.length, 0, 'animation loop stops when no snowflakes remain');
        autoLoad = true;
      }

      // ---- reduced motion: static, hover still enlarges; single open; radii; nearest; clamps
      {
        autoLoad = true;
        const layer = makeLayer();
        const snow = mod.createPhotoSnow({ layer, reducedMotion: true });
        spawnWith(snow, ['a', 'b', 'c', 'n1', 'n2'], [0.1, 0.9, 0.99, 0.30, 0.306]);
        const base = snow.getState();
        eq(base.count, 5, 'five snowflakes spawned');
        const item = (p, id) => p.items.find((x) => x.id === id);
        ok(base.items.every((x) => x.size >= 18 && x.size <= 26), 'all base sizes are 18..26 px');
        ok(base.items.every((x) => x.x >= 0 && x.x <= 1280 && x.y >= 0 && x.y <= 800), 'spawn positions are inside the viewport');
        eq(rafQ.length, 0, 'reduced motion schedules no animation frames');
        const snap = JSON.stringify(base.items.map((x) => [x.id, x.x, x.y]));
        for (let i = 0; i < 5; i++) step(100);
        eq(JSON.stringify(snow.getState().items.map((x) => [x.id, x.x, x.y])), snap, 'reduced-motion snowflakes never move');
        eq(rafQ.length, 0, 'reduced motion still schedules nothing after ticks');

        const a = item(base, 'a');
        snow.setPointer(a.x, a.y);
        let st = snow.getState();
        eq(st.hoveredId, 'a', 'pointer on a closed snowflake opens it');
        const oa = item(st, 'a');
        eq(oa.size, oa.openSize, 'open target size is the open size');
        eq(oa.openSize, 224, 'open size at 1280x800 is 224');
        eq(oa.hovered, true, 'open item flagged hovered');
        eq(st.items.filter((x) => x.hovered).length, 1, 'only one snowflake open');
        eq(oa.x, a.x, 'x inside bounds is kept on open');
        eq(oa.y, 120, 'y near the top is clamped to openSize/2 + 8');
        eq(layer.querySelector('.photo-snowflake[data-photo-id="a"] .photo-snowflake__size').style.width, '224px', 'DOM size wrapper targets the open size');
        eq(degOf(layer.querySelector('.photo-snowflake[data-photo-id="a"] .photo-snowflake__rot')), 0, 'rotation resets to zero on open');
        snow.setPointer(oa.x, oa.y + 116);
        eq(snow.getState().hoveredId, 'a', 'stays open exactly at openSize/2 + 4 from its center');
        snow.setPointer(oa.x, oa.y + 116.5);
        eq(snow.getState().hoveredId, null, 'closes just outside openSize/2 + 4');
        st = snow.getState();
        eq(item(st, 'a').size, item(base, 'a').size, 'closing returns to the base size');
        eq(item(st, 'a').hovered, false, 'closed item not flagged');
        eq(layer.querySelector('.photo-snowflake[data-photo-id="a"] .photo-snowflake__size').style.width, item(base, 'a').size + 'px', 'DOM shrinks back to the base size');

        const b = item(base, 'b');
        snow.setPointer(b.x, b.y);
        st = snow.getState();
        eq(st.hoveredId, 'b', 'jumping to a far snowflake opens it');
        eq(st.items.filter((x) => x.hovered).length, 1, 'still only one open after switching');
        eq(item(st, 'a').hovered, false, 'previously open snowflake closed');
        const ob = item(st, 'b');
        eq(ob.x, b.x, 'x inside the right bound is kept on open');
        eq(ob.y, 680, 'y near the bottom is clamped to height - openSize/2 - 8');

        const c = item(base, 'c');
        snow.setPointer(c.x, c.y);
        st = snow.getState();
        eq(st.hoveredId, 'c', 'pointer on another closed snowflake switches hover');
        eq(item(st, 'c').x, 1160, 'right-edge clamp holds');
        eq(item(st, 'c').y, 680, 'bottom-edge clamp holds');
        eq(st.items.filter((x) => x.hovered).length, 1, 'only c is open');

        const n1 = item(base, 'n1'), n2 = item(base, 'n2');
        const d = Math.hypot(n2.x - n1.x, n2.y - n1.y);
        ok(d > 0.1 && d < 10, 'scripted near pair spawned close together (d=' + d + ')');
        snow.setPointer(n1.x + 0.75 * (n2.x - n1.x), n1.y + 0.75 * (n2.y - n1.y));
        st = snow.getState();
        eq(st.hoveredId, 'n2', 'nearest closed snowflake containing the pointer opens');
        eq(st.items.filter((x) => x.hovered).length, 1, 'only nearest is open');

        snow.clearPointer();
        eq(snow.getState().hoveredId, null, 'clearPointer closes the open photo');
        eq(snow.getState().items.filter((x) => x.hovered).length, 0, 'clearPointer clears every hovered flag');
        const ra = Math.max(item(base, 'a').size / 2 + 4, 12);
        const aNow = snow.getState().items.find((x) => x.id === 'a');
        snow.setPointer(aNow.x + ra + 0.1, aNow.y + 0.1);
        eq(snow.getState().hoveredId, null, 'pointer just outside the closed radius opens nothing');
        snow.setPointer(aNow.x + ra - 0.1, aNow.y);
        eq(snow.getState().hoveredId, 'a', 'pointer just inside the closed radius opens the snowflake');

        frame.style.width = '140px'; frame.style.height = '120px';
        snow.resize();
        eq(fw.innerWidth, 140, 'test iframe viewport narrowed');
        st = snow.getState();
        eq(st.hoveredId, 'a', 'resize keeps the open photo');
        const oaSmall = item(st, 'a');
        eq(oaSmall.openSize, 180, 'open size clamps to 180 px on a tiny viewport');
        eq(oaSmall.size, 180, 'tiny viewport open target is 180 px');
        eq(oaSmall.x, 90, 'degenerate clamp keeps center at Math.max(half, width-half) in x');
        eq(oaSmall.y, 90, 'degenerate clamp keeps center at Math.max(half, height-half) in y');
        snow.clearPointer();
        snow.resize();
        st = snow.getState();
        ok(st.items.every((x) => x.x >= 0 && x.x <= 140 && x.y >= 0 && x.y <= 120), 'resize clamps closed snowflakes into the viewport');
        frame.style.width = '1280px'; frame.style.height = '800px';
        snow.resize();
        eq(snow.getState().items[0].openSize, 224, 'open size recomputed after growing the viewport');
        snow.setPhotos([]);
        eq(rafQ.length, 0, 'reduced-motion hover cycles schedule no frames');
      }

      // ---- motion: falls, pauses on open, resumes from current position, respawns above top
      {
        autoLoad = false;
        pending.length = 0;
        now = 0; rafQ = [];
        const layer = makeLayer();
        const snow = mod.createPhotoSnow({ layer });
        withRng(0.25, () => snow.setPhotos([photo('fall')]));
        const img = pending.splice(0)[0];
        withRng(0.25, () => img.onload());
        autoLoad = true;
        eq(rafQ.length, 1, 'falling motion schedules a frame');
        const p0 = snow.getState().items[0];
        ok(p0.x >= 0 && p0.x <= 1280 && p0.y >= 0 && p0.y <= 800, 'spawn inside viewport');
        advance = true;
        step(16);
        eq(snow.getState().items[0].y, p0.y, 'first frame only establishes the clock');
        step(100);
        const p1 = snow.getState().items[0];
        ok(p1.y > p0.y, 'snowflake falls downward');
        const rotSel = '.photo-snowflake[data-photo-id="fall"] .photo-snowflake__rot';
        ok(degOf(layer.querySelector(rotSel)) !== 0, 'snowflake slowly rotates while falling');
        for (let i = 0; i < 4; i++) step(100);
        const p2 = snow.getState().items[0];
        const speedOld = (p2.y - p1.y) / 0.4;
        ok(speedOld >= 16 && speedOld <= 38, 'fall speed stays in 16..38 px/s (got ' + speedOld + ')');
        snow.setPointer(p2.x, p2.y);
        let st = snow.getState();
        eq(st.hoveredId, 'fall', 'hover opens the falling snowflake');
        const opened = st.items[0];
        eq(degOf(layer.querySelector(rotSel)), 0, 'rotation reset to 0 when opened');
        for (let i = 0; i < 5; i++) step(100);
        const paused = snow.getState().items[0];
        eq(paused.x, opened.x, 'paused x does not drift');
        eq(paused.y, opened.y, 'paused y does not fall');
        eq(degOf(layer.querySelector(rotSel)), 0, 'paused rotation stays at 0');
        snow.setPointer(opened.x, opened.y + 200);
        st = snow.getState();
        eq(st.hoveredId, null, 'moving outside the open radius closes it');
        eq(st.items[0].size, p0.size, 'closing shrinks back to the base size');
        const atLeave = st.items[0];
        eq(atLeave.x, opened.x, 'x does not jump on leave');
        eq(atLeave.y, opened.y, 'y does not jump on leave');
        ok(rafQ.length >= 1, 'resuming schedules animation frames again');
        step(100);
        step(100);
        const resumed = snow.getState().items[0];
        ok(resumed.y > opened.y && resumed.y - opened.y < 4, 'resumes falling from the paused position');
        ok(Math.abs(resumed.x - opened.x) < 3, 'resumes sway from the current position without a snap');
        let prev = resumed;
        let respawned = null;
        for (let i = 0; i < 700 && !respawned; i++) {
          step(100);
          const cur = snow.getState().items[0];
          if (cur.y < 0 && prev.y >= 0) respawned = { prev, cur };
          else { ok(cur.y > prev.y, 'falls monotonically between respawns'); prev = cur; }
        }
        ok(respawned, 'snowflake leaving the bottom respawns');
        ok(respawned.prev.y > 780, 'respawn happens only after leaving the bottom (prev y=' + respawned.prev.y + ')');
        ok(respawned.cur.y < 0, 'respawned snowflake starts above the top');
        ok(Math.abs(respawned.cur.x - respawned.prev.x) > 1, 'respawn picks a new x');
        const r0 = respawned.cur;
        for (let i = 0; i < 5; i++) step(100);
        const r1 = snow.getState().items[0];
        const speedNew = (r1.y - r0.y) / 0.5;
        ok(speedNew >= 16 && speedNew <= 38, 'respawned speed stays in 16..38 px/s (got ' + speedNew + ')');
        ok(Math.abs(speedNew - speedOld) > 1e-6, 'respawn picks a new speed');
        snow.setPhotos([]);
        advance = false;
        step(16);
        eq(rafQ.length, 0, 'animation loop stops when no snowflakes remain');
      }
    } finally {
      Math.random = origRandom;
      fw.Image = OrigImage;
      fw.requestAnimationFrame = OrigRAF;
      frame.remove();
    }
  })()`);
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
