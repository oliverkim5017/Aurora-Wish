// Wallpaper-page contract check for normalized desktop pointer coordinates.
// Simulates a 125% Windows display scale (1920x1080 physical -> 1536x864 CSS)
// and verifies host pointer messages are interpreted as normalized 0..1.
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, startStaticServer, waitFor, sleep } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');

const MOCK = `(() => {
  const listeners = [];
  window.__hostOutbox = [];
  const existing = window.chrome || {};
  const bridge = {
    postMessage: (m) => { window.__hostOutbox.push(m); },
    addEventListener: (type, cb) => { if (type === 'message') listeners.push(cb); },
  };
  try { Object.defineProperty(existing, 'webview', { value: bridge, configurable: true }); } catch (_) { existing.webview = bridge; }
  try { window.chrome = existing; } catch (_) {}
  window.__hostSend = (obj) => { for (const l of listeners.slice()) l({ data: obj }); };
})();`;

async function main() {
  const server = await startStaticServer(WEB);
  const session = await launchChrome({ width: 1920, height: 1080 });
  const { cdp } = session;
  const errors = [];
  cdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || 'exception'));
  try {
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 864, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=wallpaper&hint=0` });
    await waitFor('wallpaper page ready', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 25000 });
    await waitFor('ready posted to host', async () => {
      const msgs = await cdp.evaluate('window.__hostOutbox || []');
      return msgs.some((m) => m && m.type === 'ready');
    }, { timeoutMs: 5000 });
    const send = (obj) => cdp.evaluate(`window.__hostSend(${JSON.stringify(obj)})`);
    assert.equal(await cdp.evaluate('window.innerWidth'), 1536);
    assert.equal(await cdp.evaluate('window.innerHeight'), 864);
    await send({ type: 'pointer', x: 0.68, y: 0.28 });
    await sleep(350);
    const s = await cdp.evaluate('window.__aurora.getState()');
    assert.equal(s.mode, 'wallpaper');
    assert.equal(s.pointerActive, true, 'wallpaper pointer active after normalized host message');
    assert.ok(Math.abs(s.pointerX - 0.68 * 1536) < 1.5, `expected pointerX ${0.68 * 1536}, got ${s.pointerX}`);
    assert.ok(Math.abs(s.pointerY - 0.28 * 864) < 1.5, `expected pointerY ${0.28 * 864}, got ${s.pointerY}`);
    assert.ok(Math.abs(s.pointerX / 1536 - 0.68) < 0.001 && Math.abs(s.pointerY / 864 - 0.28) < 0.001, 'normalized mapping is DPI-scale independent');
    assert.deepEqual(errors, [], 'no page errors');
    console.log(`  normalized pointer under 1536x864 CSS viewport: (${s.pointerX.toFixed(1)}, ${s.pointerY.toFixed(1)}) OK`);
  } finally {
    await session.close();
    await server.close();
  }
}

try {
  await main();
  console.log('wallpaper-coords: PASS');
} catch (err) {
  console.error('wallpaper-coords: FAIL —', err.message);
  process.exitCode = 1;
}
