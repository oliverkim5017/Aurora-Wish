// Real-Chrome regression check for the gradient greeting and whole welcome overlay.
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, startStaticServer, waitFor, sleep } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIT_VIEWPORTS = [
  [1920, 1080], [1366, 768], [1280, 720],
  [1440, 720], [1366, 700], [1366, 650], [1280, 650],
  [1600, 600], [1280, 540], [360, 640],
];
const SCROLL_VIEWPORT = [320, 568];

const measure = `(() => {
  const intro = document.querySelector('#intro');
  const inner = document.querySelector('.intro-inner');
  const title = document.querySelector('.intro-title');
  const titleStyle = getComputedStyle(title);
  const titleRect = title.getBoundingClientRect();
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = titleStyle.fontWeight + ' ' + titleStyle.fontSize + ' ' + titleStyle.fontFamily;
  const metrics = ctx.measureText(title.textContent.trim());
  const lineHeight = parseFloat(titleStyle.lineHeight);
  const paddingTop = parseFloat(titleStyle.paddingTop);
  const lines = Math.max(1, Math.round((titleRect.height - paddingTop - parseFloat(titleStyle.paddingBottom)) / lineHeight));
  const baseline = (lineHeight - (metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent)) / 2 + metrics.fontBoundingBoxAscent;
  const inkTop = titleRect.top + paddingTop + baseline - metrics.actualBoundingBoxAscent;
  const inkBottom = titleRect.top + paddingTop + (lines - 1) * lineHeight + baseline + metrics.actualBoundingBoxDescent;
  const rect = (r) => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
  const parts = [...inner.querySelectorAll('*')]
    .filter((el) => { const s = getComputedStyle(el); return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0; })
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  const bounds = {
    top: Math.min(...parts.map((r) => r.top)),
    bottom: Math.max(...parts.map((r) => r.bottom)),
    left: Math.min(...parts.map((r) => r.left)),
    right: Math.max(...parts.map((r) => r.right)),
  };
  const style = getComputedStyle(intro);
  return {
    viewport: [innerWidth, innerHeight],
    title: {
      bgClip: titleStyle.backgroundClip, fontSize: titleStyle.fontSize, lines,
      rect: rect(titleRect), ink: { top: inkTop, bottom: inkBottom },
    },
    intro: {
      overflowY: style.overflowY, paddingTop: parseFloat(style.paddingTop), paddingBottom: parseFloat(style.paddingBottom),
      scrollHeight: intro.scrollHeight, clientHeight: intro.clientHeight,
    },
    inner: rect(inner.getBoundingClientRect()),
    bounds: rect(bounds),
    privacy: rect(document.querySelector('.privacy-note').getBoundingClientRect()),
  };
})()`;

const server = await startStaticServer(join(ROOT, 'web'));
const session = await launchChrome({ width: 1920, height: 1080 });
const { cdp } = session;
const rows = [];
try {
  await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=standalone&hint=0` });
  await waitFor('page ready', () => cdp.evaluate("document.body.dataset.ready === 'true'"), { timeoutMs: 30000 });
  await cdp.evaluate('document.fonts.ready');
  await sleep(700);

  for (const [width, height] of FIT_VIEWPORTS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    const m = await cdp.evaluate(measure);
    const label = `${width}x${height}`;
    assert.deepEqual(m.viewport, [width, height], `viewport override ${label}`);
    // Soft line-height must not crop script ink inside the gradient-clipped box.
    assert.equal(m.title.bgClip, 'text', `intro gradient clip ${label}`);
    assert.ok(m.title.ink.top >= m.title.rect.top && m.title.ink.bottom <= m.title.rect.bottom,
      `intro gradient box clips script ink at ${label}: ${JSON.stringify(m.title)}`);
    // Every visible part of the greeting, controls and privacy note fits inside the padded viewport.
    assert.ok(m.bounds.top >= m.intro.paddingTop - 0.5 && m.bounds.bottom <= height - m.intro.paddingBottom + 0.5,
      `welcome content is clipped vertically at ${label}: ${JSON.stringify({ bounds: m.bounds, inner: m.inner, intro: m.intro })}`);
    assert.ok(m.bounds.left >= -0.5 && m.bounds.right <= width + 0.5,
      `welcome content overflows horizontally at ${label}: ${JSON.stringify(m.bounds)}`);
    assert.equal(m.intro.scrollHeight, m.intro.clientHeight, `welcome should fit without scrolling at ${label}`);
    rows.push({ viewport: label, fontSize: m.title.fontSize, titleLines: m.title.lines, bounds: m.bounds, scrollHeight: m.intro.scrollHeight });
  }

  // Below the supported comfort range the overlay must scroll rather than clip the privacy note.
  const [scrollWidth, scrollHeight] = SCROLL_VIEWPORT;
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: scrollWidth, height: scrollHeight, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  const fallback = await cdp.evaluate(measure);
  const label = `${scrollWidth}x${scrollHeight}`;
  assert.equal(fallback.title.bgClip, 'text', `intro gradient clip ${label}`);
  assert.ok(fallback.title.ink.top >= fallback.title.rect.top && fallback.title.ink.bottom <= fallback.title.rect.bottom,
    `intro gradient box clips script ink at ${label}: ${JSON.stringify(fallback.title)}`);
  assert.equal(fallback.intro.overflowY, 'auto', `short viewport needs scrollable overlay at ${label}`);
  assert.ok(fallback.intro.scrollHeight > fallback.intro.clientHeight, `short viewport should exercise scroll fallback at ${label}`);
  assert.ok(fallback.inner.top >= 0, `scroll fallback must start with the overline visible at ${label}`);
  const scrolled = await cdp.evaluate(`(() => {
    const intro = document.querySelector('#intro');
    intro.scrollTop = intro.scrollHeight;
    const note = document.querySelector('.privacy-note').getBoundingClientRect();
    const inner = document.querySelector('.intro-inner').getBoundingClientRect();
    return { scrollTop: intro.scrollTop, noteBottom: note.bottom, innerBottom: inner.bottom, height: innerHeight };
  })()`);
  assert.ok(scrolled.scrollTop > 0, 'short viewport can scroll');
  assert.ok(scrolled.noteBottom <= scrolled.height + 0.5 && scrolled.innerBottom <= scrolled.height + 0.5,
    `scrolling must reveal the privacy note at ${label}: ${JSON.stringify(scrolled)}`);
  rows.push({ viewport: label, scrollFallback: true, scrollTop: scrolled.scrollTop, noteBottom: scrolled.noteBottom });
} finally {
  await session.close();
  await server.close();
}
console.log(JSON.stringify(rows, null, 2));
console.log('typography-fit: PASS — script ink, all welcome content, and compact-height scrolling verified');
