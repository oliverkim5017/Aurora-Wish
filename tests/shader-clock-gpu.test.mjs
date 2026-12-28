// GPU contract, fade-boundary pixels, and presented cadence for the shader clock.
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, startStaticServer, waitFor } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
const P = 28800;
const F = 30;
const DT = 1 / 75;
const T30 = 30 * 86400;
const T30_FADE_MID = T30 + P - F + F / 2;
const TOLERANCE = 2e-3;
const MAX_RAF_MEAN_MS = 14.0;
const BOUNDARY_SLACK = 0.05 / 255;

const pageErrors = [];
const consoleErrors = [];
const browserWarnings = [];

const SKY_ANCHORS = [
  'detail = mix(detail, auroraDetail(x, seed, speed, uDriftTimeB), uDriftBlend);',
  'float n1New = fbm(vec2(q.x * 3.0 + 2.4, q.y * 7.5 + 1.2 + uDriftTimeB * 0.006));',
  'n1 = mix(n1, n1New, uDriftBlend);',
  'float cloudNew = fbm(vec2(q.x * 2.3 + uDriftTimeB * 0.20 * 0.3, q.y * 4.8 - 0.1));',
  'cloud = mix(cloud, cloudNew, uDriftBlend);',
];

const NUM = String.raw`[+-]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?`;
const WRAPPED = String.raw`\b(?:uTwinkle|uStarPhase|uSlow|uWaveA|uWaveB|uWaveC|uWave3)(?:\.[xy])?\b`;
const WRAPPED_MULTIPLIERS = [
  new RegExp(`${WRAPPED}\\s*\\*\\s*${NUM}`, 'g'),
  new RegExp(`${NUM}\\s*\\*\\s*${WRAPPED}`, 'g'),
];

const SKY_UNIFORMS = [
  'uTwinkle', 'uStarPhase', 'uSlow', 'uWaveA', 'uWaveB', 'uWaveC',
  'uWave3', 'uFramePhase', 'uDriftTimeA', 'uDriftTimeB', 'uDriftBlend',
].sort();
const PART_UNIFORMS = ['uTwinkle'];

const PAGE_HELPERS = `(() => {
  const P = 28800, F = 30, DT = 1 / 75, TAU = Math.PI * 2;
  const T30 = 30 * 86400;
  const T30_FADE_MID = T30 + P - F + F / 2;
  const wrap = (x) => {
    const phase = x % TAU;
    return phase < 0 ? phase + TAU : phase;
  };
  const expected = (t) => {
    let drift;
    if (t === T30) {
      drift = { driftTimeA: F, driftTimeB: 0, driftBlend: 0 };
    } else if (t === T30_FADE_MID) {
      drift = { driftTimeA: P + F / 2, driftTimeB: F / 2, driftBlend: 0.5 };
    } else {
      throw new Error('no independent drift expectation for t=' + t);
    }
    return {
      part: { uTwinkle: [wrap(t * 0.65), wrap(t * 2.3)] },
      sky: {
        uTwinkle: [wrap(t * 0.55), wrap(t * 1.9)],
        uStarPhase: wrap(t * 0.37),
        uSlow: [wrap(t * 0.20), wrap(t * 0.16)],
        uWaveA: [wrap(t * 0.105), wrap(t * 0.145)],
        uWaveB: [wrap(t * 0.105 * 0.78), wrap(t * 0.145 * 0.78)],
        uWaveC: [wrap(t * 0.105 * 1.16), wrap(t * 0.145 * 1.16)],
        uWave3: wrap(t * 0.070),
        uFramePhase: t - Math.floor(t),
        uDriftTimeA: drift.driftTimeA,
        uDriftTimeB: drift.driftTimeB,
        uDriftBlend: drift.driftBlend,
      },
    };
  };
  const waitFrames = (n) => new Promise((resolve) => {
    let left = n;
    if (left <= 0) { resolve(); return; }
    const step = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const measureIntervals = (n) => new Promise((resolve) => {
    let left = n, previous = null, sum = 0, count = 0;
    let min = Infinity, max = -Infinity, finite = true;
    const step = (ts) => {
      if (previous !== null) {
        const delta = ts - previous;
        count += 1;
        if (Number.isFinite(delta)) {
          sum += delta;
          if (delta < min) min = delta;
          if (delta > max) max = delta;
        } else {
          finite = false;
        }
      }
      previous = ts;
      if (left > 0) {
        left -= 1;
        requestAnimationFrame(step);
      } else {
        resolve({
          count,
          mean: count > 0 ? sum / count : NaN,
          min: min === Infinity ? null : min,
          max: max === -Infinity ? null : max,
          allFinite: finite && count === n,
        });
      }
    };
    requestAnimationFrame(step);
  });
  const readback = (t) => {
    const engine = window.__engine;
    const gl = engine.gl;
    engine.time = t;
    engine._render();
    gl.finish();
    const read = (group, name) => {
      const wrapper = engine[group];
      const location = wrapper.uniforms[name];
      if (location === undefined || location === null) {
        throw new Error('missing program uniform wrapper ' + group + '.' + name);
      }
      if (gl.getUniformLocation(wrapper.prog, name) === null) {
        throw new Error('gl.getUniformLocation returned null for ' + group + '.' + name);
      }
      const value = gl.getUniform(wrapper.prog, location);
      if (typeof value === 'number') return value;
      if (value === null || value === undefined) {
        throw new Error('gl.getUniform returned ' + value + ' for ' + group + '.' + name);
      }
      return Array.from(value);
    };
    const exp = expected(t);
    const part = {}, sky = {};
    for (const name of Object.keys(exp.part)) part[name] = read('part', name);
    for (const name of Object.keys(exp.sky)) sky[name] = read('sky', name);
    return { t, part, sky, expected: exp, glError: gl.getError() };
  };
  const frameAt = (t) => {
    const engine = window.__engine;
    const gl = engine.gl;
    engine.time = t;
    engine._render();
    gl.finish();
    const width = engine.canvas.width, height = engine.canvas.height;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return { t, width, height, pixels, glError: gl.getError() };
  };
  const meanAbs = (a, b) => {
    if (a.length !== b.length) throw new Error('frame size mismatch');
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      sum += Math.abs(a[i] - b[i])
        + Math.abs(a[i + 1] - b[i + 1])
        + Math.abs(a[i + 2] - b[i + 2]);
    }
    return sum / ((a.length / 4) * 3 * 255);
  };
  const boundaryStats = (boundary) => {
    const times = [boundary - 2 * DT, boundary - DT, boundary, boundary + DT];
    const frames = times.map(frameAt);
    const stats = {
      boundary,
      times,
      width: frames[0].width,
      height: frames[0].height,
      control: meanAbs(frames[0].pixels, frames[1].pixels),
      boundaryDelta: meanAbs(frames[1].pixels, frames[2].pixels),
      afterDelta: meanAbs(frames[2].pixels, frames[3].pixels),
      glErrors: frames.map((frame) => frame.glError),
    };
    for (const frame of frames) frame.pixels = null;
    frames.length = 0;
    return stats;
  };
  window.__clockGpu = { waitFrames, measureIntervals, expected, readback, frameAt, meanAbs, boundaryStats };
})()`;

function assertFloat(actual, expected, label) {
  assert.equal(typeof actual, 'number', `${label}: expected a number, got ${typeof actual}`);
  assert.ok(Number.isFinite(actual), `${label}: non-finite value ${actual}`);
  assert.ok(
    Math.abs(actual - expected) <= TOLERANCE,
    `${label}: expected ${expected}, got ${actual} (tolerance ${TOLERANCE})`,
  );
}

function assertChannel(actual, expected, label) {
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${label}: expected a vec2, got ${JSON.stringify(actual)}`);
    assert.equal(actual.length, expected.length, `${label}: component count`);
    expected.forEach((value, index) => assertFloat(actual[index], value, `${label}[${index}]`));
  } else {
    assertFloat(actual, expected, label);
  }
}

async function main() {
  const server = await startStaticServer(WEB);
  let session;
  try {
    session = await launchChrome();
    const { cdp } = session;
    cdp.on('Runtime.exceptionThrown', (p) => {
      pageErrors.push(p.exceptionDetails?.exception?.description || JSON.stringify(p.exceptionDetails));
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      const text = p.args.map((a) => a.value ?? a.description).join(' ');
      if (p.type === 'error') consoleErrors.push(text);
      else if (p.type === 'warning') browserWarnings.push(`console.warning: ${text}`);
    });
    cdp.on('Log.entryAdded', (p) => {
      if (p.entry.level === 'error') consoleErrors.push(p.entry.text);
      else if (p.entry.level === 'warning') browserWarnings.push(`log.warning: ${p.entry.text}`);
    });

    await cdp.send('Page.navigate', { url: `${server.url}/index.html?mode=standalone&hint=0` });
    await waitFor(
      'ready with window.__engine',
      () => cdp.evaluate("document.body.dataset.ready === 'true' && !!window.__engine"),
      { timeoutMs: 25000 },
    );
    await cdp.evaluate(PAGE_HELPERS);

    // Measured before freezing: real presented rAF cadence at 30 days and mid-fade.
    const cadence = await cdp.evaluate(`(async () => {
      const engine = window.__engine;
      const gl = engine.gl;
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const vendor = debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
      const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const namedHardware = /GTX\\s*1660\\s*SUPER/i.test(renderer) && /(?:Direct3D11|D3D11)/i.test(renderer);

      engine.time = ${T30};
      await window.__clockGpu.waitFrames(60);
      const steadyTimeStart = engine.time;
      const steady = await window.__clockGpu.measureIntervals(240);
      const steadyTimeEnd = engine.time;

      engine.time = ${T30_FADE_MID};
      await window.__clockGpu.waitFrames(10);
      const fadeTimeStart = engine.time;
      const fade = await window.__clockGpu.measureIntervals(120);
      const fadeTimeEnd = engine.time;
      return {
        vendor, renderer, namedHardware, steady, fade,
        steadyTimeStart, steadyTimeEnd, fadeTimeStart, fadeTimeEnd,
        glError: gl.getError(),
      };
    })()`);
    const cadenceMode = cadence.namedHardware
      ? 'named hardware, acceptance'
      : 'non-named hardware, diagnostic only';
    console.log(`  cadence (${cadenceMode}): renderer=${cadence.renderer}`);
    for (const [label, m, samples] of [['steady', cadence.steady, 240], ['fade', cadence.fade, 120]]) {
      console.log(
        `  ${label} rAF: mean=${m.mean.toFixed(3)} ms min=${m.min?.toFixed(3)} max=${m.max?.toFixed(3)} ` +
        `samples=${m.count}/${samples} allFinite=${m.allFinite}`,
      );
      assert.equal(m.count, samples, `${label}: sample count`);
      assert.equal(m.allFinite, true, `${label}: all sampled intervals must be finite`);
      if (cadence.namedHardware) {
        assert.ok(
          m.mean <= MAX_RAF_MEAN_MS,
          `${label}: mean rAF interval ${m.mean.toFixed(3)} ms exceeded ${MAX_RAF_MEAN_MS} ms`,
        );
      }
    }
    assert.ok(cadence.steadyTimeStart >= T30, `steady sampling started before 30 days: ${cadence.steadyTimeStart}`);
    assert.ok(
      cadence.steadyTimeEnd < T30 + P - F,
      `steady sampling entered the next fade: ${cadence.steadyTimeEnd}`,
    );
    assert.ok(
      cadence.fadeTimeStart >= T30 + P - F && cadence.fadeTimeStart < T30 + P,
      `fade sampling started outside the fade: ${cadence.fadeTimeStart}`,
    );
    assert.ok(
      cadence.fadeTimeEnd >= T30 + P - F && cadence.fadeTimeEnd < T30 + P,
      `fade sampling left the 30-second fade: ${cadence.fadeTimeEnd}`,
    );
    assert.deepEqual(pageErrors, [], 'no uncaught page errors after cadence sampling');
    assert.deepEqual(consoleErrors, [], 'no console errors after cadence sampling');
    assert.equal(cadence.glError, 0, 'no GL error after cadence sampling');

    // Freeze the loop and inspect the sources actually attached to the three programs.
    const contract = await cdp.evaluate(`(() => {
      const engine = window.__engine;
      const gl = engine.gl;
      cancelAnimationFrame(engine.rafId);
      const sources = {};
      for (const name of ['sky', 'part', 'comp']) {
        const shaders = gl.getAttachedShaders(engine[name].prog);
        sources[name] = shaders.map((shader) => {
          const source = gl.getShaderSource(shader);
          return source === null ? null : source.replace(/\\s+/g, ' ').trim();
        });
      }
      const compHas = (name) => gl.getUniformLocation(engine.comp.prog, name) !== null;
      return {
        sources,
        compClockUniforms: { uFramePhase: compHas('uFramePhase'), uTime: compHas('uTime') },
        glError: gl.getError(),
      };
    })()`);
    for (const [program, list] of Object.entries(contract.sources)) {
      assert.ok(Array.isArray(list) && list.length >= 2, `${program}: attached shader sources missing`);
      list.forEach((source, index) => {
        assert.equal(typeof source, 'string', `${program}[${index}]: source is not a string`);
        assert.ok(source.length > 0, `${program}[${index}]: source is empty`);
      });
    }
    const allSources = Object.entries(contract.sources).flatMap(([program, list]) =>
      list.map((source, index) => ({ label: `${program}[${index}]`, source })));
    for (const { label, source } of allSources) {
      assert.equal(/\buTime\b/.test(source), false, `${label}: production source still references uTime`);
    }
    const skyFragments = contract.sources.sky.filter((source) => source.includes('auroraDetail'));
    assert.equal(skyFragments.length, 1, 'expected one attached sky fragment source containing auroraDetail');
    const skySrc = skyFragments[0];
    for (const anchor of SKY_ANCHORS) {
      assert.ok(skySrc.includes(anchor), `sky fragment missing pinned crossfade expression: ${anchor}`);
    }
    const multiplierViolations = [];
    for (const { label, source } of allSources) {
      for (const pattern of WRAPPED_MULTIPLIERS) {
        for (const match of source.matchAll(pattern)) {
          multiplierViolations.push(`${label}: "${match[0]}"`);
        }
      }
    }
    assert.deepEqual(
      multiplierViolations,
      [],
      `numeric literal multiplier on a pre-wrapped uniform: ${multiplierViolations.join(', ')}`,
    );
    assert.equal(contract.compClockUniforms.uFramePhase, false, 'composite must not expose uFramePhase');
    assert.equal(contract.compClockUniforms.uTime, false, 'composite must not expose uTime');
    assert.equal(contract.glError, 0, 'no GL error after attached-shader inspection');
    console.log(
      `  contract: ${allSources.length} attached sources, no uTime, ${SKY_ANCHORS.length}/${SKY_ANCHORS.length} ` +
      'sky fade anchors, no numeric wrapped-rate multipliers, composite has no clock uniform',
    );

    // Read back every surviving uniform at 30 days and at the 30-day fade midpoint.
    let readbackUniforms = 0;
    let readbackComponents = 0;
    let checkedUniformsPerTime = 0;
    let checkedComponentsPerTime = 0;
    for (const t of [T30, T30_FADE_MID]) {
      const rb = await cdp.evaluate(`window.__clockGpu.readback(${t})`);
      assert.equal(rb.glError, 0, `GL error after uniform readback at t=${t}`);
      assert.deepEqual(Object.keys(rb.part).sort(), PART_UNIFORMS, `part uniform set at t=${t}`);
      assert.deepEqual(Object.keys(rb.sky).sort(), SKY_UNIFORMS, `sky uniform set at t=${t}`);
      let passUniforms = 0;
      let passComponents = 0;
      for (const [group, names] of [['part', PART_UNIFORMS], ['sky', SKY_UNIFORMS]]) {
        for (const name of names) {
          const expected = rb.expected[group][name];
          assertChannel(rb[group][name], expected, `t=${t} ${group}.${name}`);
          passUniforms += 1;
          passComponents += Array.isArray(expected) ? expected.length : 1;
        }
      }
      assert.equal(passUniforms, 12, `t=${t}: expected all 12 surviving uniform reads`);
      assert.equal(passComponents, 18, `t=${t}: expected all 18 scalar components`);
      checkedUniformsPerTime = passUniforms;
      checkedComponentsPerTime = passComponents;
      readbackUniforms += passUniforms;
      readbackComponents += passComponents;
      const A = rb.sky.uDriftTimeA;
      const B = rb.sky.uDriftTimeB;
      const blend = rb.sky.uDriftBlend;
      assert.ok(A >= 0 && A <= P + F, `t=${t}: driftTimeA out of bounds: ${A}`);
      assert.ok(B >= 0 && B <= F, `t=${t}: driftTimeB out of bounds: ${B}`);
      assert.ok(blend >= 0 && blend <= 1, `t=${t}: driftBlend out of bounds: ${blend}`);
      console.log(
        `  uniform readback t=${t}: part.uTwinkle=[${rb.part.uTwinkle.join(', ')}] ` +
        `sky.uDriftTimeA=${A} sky.uDriftTimeB=${B} sky.uDriftBlend=${blend}`,
      );
    }

    // Compare real pixels at the first fade start and the first reset.
    const boundaryResults = [];
    for (const boundary of [P - F, P]) {
      const stats = await cdp.evaluate(`window.__clockGpu.boundaryStats(${boundary})`);
      const limit = 2 * stats.control + BOUNDARY_SLACK;
      stats.limit = limit;
      boundaryResults.push(stats);
      assert.equal(stats.width, 1920, `boundary t=${boundary}: canvas width`);
      assert.equal(stats.height, 1080, `boundary t=${boundary}: canvas height`);
      assert.deepEqual(
        stats.glErrors,
        [0, 0, 0, 0],
        `boundary t=${boundary}: GL errors for B-2DT, B-DT, B, B+DT frames`,
      );
      console.log(
        `  pixels t=${boundary}: control=${stats.control.toFixed(8)} ` +
        `boundary=${stats.boundaryDelta.toFixed(8)} limit=${limit.toFixed(8)} ` +
        `after=${stats.afterDelta.toFixed(8)} glErrors=${stats.glErrors.join(',')}`,
      );
      assert.ok(
        stats.boundaryDelta <= limit,
        `boundary t=${boundary}: meanAbs ${stats.boundaryDelta} exceeded limit ${limit} ` +
        `(control ${stats.control}, slack ${BOUNDARY_SLACK})`,
      );
    }
    assert.deepEqual(pageErrors, [], 'no uncaught page errors after boundary frames');
    assert.deepEqual(consoleErrors, [], 'no console errors after boundary frames');
    assert.equal(await cdp.evaluate('window.__engine.gl.getError()'), 0, 'no GL error after boundary frames');

    if (browserWarnings.length === 0) console.log('  browser warnings: none');
    else browserWarnings.forEach((warning) => console.warn(`  browser warning: ${warning}`));
    console.log(
      `  result: ${checkedUniformsPerTime}/12 uniforms and ${checkedComponentsPerTime}/18 scalar components ` +
      `matched at each of 2 times (${readbackUniforms} reads, ${readbackComponents} comparisons) within ` +
      `${TOLERANCE}; boundaries=${boundaryResults.length}/2 within 2*control+0.05/255; ` +
      'pageErrors=0 consoleErrors=0 glError=0',
    );
  } finally {
    if (session) await session.close();
    await server.close();
  }
}

try {
  await main();
  console.log('shader-clock-gpu: PASS');
} catch (err) {
  console.error('shader-clock-gpu: FAIL —', err?.stack || err);
  if (pageErrors.length) console.error('  raw pageErrors:', JSON.stringify(pageErrors));
  if (consoleErrors.length) console.error('  raw consoleErrors:', JSON.stringify(consoleErrors));
  if (browserWarnings.length) console.error('  raw browserWarnings:', JSON.stringify(browserWarnings));
  process.exitCode = 1;
}
