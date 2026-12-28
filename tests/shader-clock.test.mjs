import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createShaderClock,
  updateShaderClock,
  DRIFT_EPOCH_SECONDS,
  DRIFT_FADE_SECONDS,
} from '../web/js/engine.js';

const TAU = Math.PI * 2;
assert.equal(DRIFT_EPOCH_SECONDS, 28800, 'drift epoch constant');
assert.equal(DRIFT_FADE_SECONDS, 30, 'drift fade constant');
const P = DRIFT_EPOCH_SECONDS, F = DRIFT_FADE_SECONDS, DT = 1 / 75;

const CLOCK_FIELDS = [
  'frame',
  'particleTwinkleA',
  'particleTwinkleB',
  'starTwinkleA',
  'starTwinkleB',
  'starPhase',
  'slowA',
  'slowB',
  'wave0A',
  'wave0B',
  'wave1A',
  'wave1B',
  'wave2A',
  'wave2B',
  'wave3',
  'driftTimeA',
  'driftTimeB',
  'driftBlend',
];

const close = (actual, expected, message, eps = 1e-9) => {
  assert.ok(Number.isFinite(actual), `${message}: expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) < eps, `${message}: expected ${expected}, got ${actual}`);
};

const assertDriftBounds = (clock, label) => {
  for (const field of ['driftTimeA', 'driftTimeB', 'driftBlend']) {
    assert.ok(Number.isFinite(clock[field]), `${label}: ${field} must be finite, got ${clock[field]}`);
  }
  assert.ok(clock.driftTimeA >= 0 && clock.driftTimeA <= P + F, `${label}: driftTimeA out of bounds: ${clock.driftTimeA}`);
  assert.ok(clock.driftTimeB >= 0 && clock.driftTimeB <= F, `${label}: driftTimeB out of bounds: ${clock.driftTimeB}`);
  assert.ok(clock.driftBlend >= 0 && clock.driftBlend <= 1, `${label}: driftBlend out of bounds: ${clock.driftBlend}`);
};

test('fresh shader clock matches original formulas and drift identity', () => {
  const out = createShaderClock();
  assert.deepEqual(Object.keys(out).sort(), [...CLOCK_FIELDS].sort(), 'clock must expose exactly the scalar fields');
  for (const field of CLOCK_FIELDS) {
    assert.equal(typeof out[field], 'number', `${field} must be numeric`);
    assert.equal(out[field], 0, `${field} must start at 0`);
  }

  const returned = updateShaderClock(1.25, out);
  assert.equal(returned, out, 'updater must return the same clock object');

  const expected = {
    frame: 0.25,
    particleTwinkleA: 0.8125,
    particleTwinkleB: 2.875,
    starTwinkleA: 0.6875,
    starTwinkleB: 2.375,
    starPhase: 0.4625,
    slowA: 0.25,
    slowB: 0.2,
    wave0A: 0.13125,
    wave0B: 0.18125,
    wave1A: 0.102375,
    wave1B: 0.141375,
    wave2A: 0.15225,
    wave2B: 0.21025,
    wave3: 0.0875,
    driftTimeA: 1.25,
    driftTimeB: 0,
    driftBlend: 0,
  };
  for (const field of CLOCK_FIELDS) close(out[field], expected[field], `t=1.25 ${field}`);
});

test('periodic phases stay bounded and advance every frame at long uptime', () => {
  const rates = [
    ['particleTwinkleA', 0.65],
    ['particleTwinkleB', 2.3],
    ['starTwinkleA', 0.55],
    ['starTwinkleB', 1.9],
    ['starPhase', 0.37],
    ['slowA', 0.20],
    ['slowB', 0.16],
    ['wave0A', 0.105],
    ['wave0B', 0.145],
    ['wave1A', 0.105 * 0.78],
    ['wave1B', 0.145 * 0.78],
    ['wave2A', 0.105 * 1.16],
    ['wave2B', 0.145 * 1.16],
    ['wave3', 0.070],
  ];
  const wrap = (radians) => {
    const phase = radians % TAU;
    return phase < 0 ? phase + TAU : phase;
  };
  const turn = (delta) => {
    const wrapped = delta % TAU;
    if (wrapped > Math.PI) return wrapped - TAU;
    if (wrapped < -Math.PI) return wrapped + TAU;
    return wrapped;
  };
  const out = createShaderClock();

  for (const t of [240480.3, 262145.1, 2592000.7]) {
    updateShaderClock(t, out);
    const from = {};
    for (const [field] of rates) from[field] = out[field];
    const frameFrom = out.frame;

    updateShaderClock(t + DT, out);
    assert.ok(frameFrom >= 0 && frameFrom < 1, `frame must stay bounded at t=${t}`);
    assert.ok(out.frame >= 0 && out.frame < 1, `frame must stay bounded at t=${t} + DT`);
    assert.equal(frameFrom, t - Math.floor(t), `frame at t=${t}`);
    assert.equal(out.frame, (t + DT) - Math.floor(t + DT), `frame at t=${t} + DT`);

    for (const [field, rate] of rates) {
      const value = from[field];
      const next = out[field];
      assert.ok(value >= 0 && value < TAU, `${field} must stay bounded at t=${t}`);
      assert.ok(next >= 0 && next < TAU, `${field} must stay bounded at t=${t} + DT`);
      close(value, wrap(t * rate), `${field} at t=${t}`);
      close(next, wrap((t + DT) * rate), `${field} at t=${t} + DT`);
      close(turn(next - value), rate * DT, `${field} per-frame phase at t=${t}`);
    }
  }
});

test('drift clock stays local and crossfades through the first and later generations', () => {
  const out = createShaderClock();
  const x90 = 0.9;
  const states = [
    [1.25, 1.25, 0, 0],
    [P - F - 1, P - F - 1, 0, 0],
    [P - F, P - F, 0, 0],
    [P - F + F / 2, P - F + F / 2, F / 2, 0.5],
    [P - F + F * x90, P - F + F * x90, F * x90, x90 * x90 * (3 - 2 * x90)],
    [P, F, 0, 0],
    [1.5 * P, F + 0.5 * P, 0, 0],
    [2 * P - F, P, 0, 0],
    [2 * P - F + F / 2, P + F / 2, F / 2, 0.5],
    [2 * P, F, 0, 0],
    [30 * 86400, F, 0, 0],
    [30 * 86400 + P - F + F / 2, P + F / 2, F / 2, 0.5],
  ];
  for (const [t, timeA, timeB, blend] of states) {
    updateShaderClock(t, out);
    close(out.driftTimeA, timeA, `t=${t} driftTimeA`);
    close(out.driftTimeB, timeB, `t=${t} driftTimeB`);
    close(out.driftBlend, blend, `t=${t} driftBlend`);
    assertDriftBounds(out, `table t=${t}`);
  }

  const xs = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99];
  let previousBlend = -Infinity;
  for (const x of xs) {
    const t = P - F + F * x;
    updateShaderClock(t, out);
    close(out.driftTimeA, t, `first fade x=${x} driftTimeA`);
    close(out.driftTimeB, F * x, `first fade x=${x} driftTimeB`);
    close(out.driftBlend, x * x * (3 - 2 * x), `first fade x=${x} driftBlend`);
    assert.ok(out.driftBlend > previousBlend, `first fade blend must strictly increase at x=${x}`);
    assertDriftBounds(out, `first fade x=${x}`);
    previousBlend = out.driftBlend;
  }

  previousBlend = -Infinity;
  for (const x of xs) {
    const t = 2 * P - F + F * x;
    updateShaderClock(t, out);
    close(out.driftTimeA, P + F * x, `later fade x=${x} driftTimeA`);
    close(out.driftTimeB, F * x, `later fade x=${x} driftTimeB`);
    close(out.driftBlend, x * x * (3 - 2 * x), `later fade x=${x} driftBlend`);
    assert.ok(out.driftBlend > previousBlend, `later fade blend must strictly increase at x=${x}`);
    assertDriftBounds(out, `later fade x=${x}`);
    previousBlend = out.driftBlend;
  }

  updateShaderClock(1.25, out);
  assertDriftBounds(out, 'before direct jump');
  const jumpTime = 30 * 86400 + P - F + F / 2;
  updateShaderClock(jumpTime, out);
  assertDriftBounds(out, 'after direct jump');
  const jumped = { ...out };
  const fresh = createShaderClock();
  updateShaderClock(jumpTime, fresh);
  assert.deepEqual(jumped, fresh, 'direct jump result must match a freshly created clock');
});
