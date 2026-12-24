import test from 'node:test';
import assert from 'node:assert/strict';
import { WaveDetector, HandGestureState } from '../web/js/gestures.js';

const reading = (label, x, y, tMs, score = 0.9) => ({ label, score, x, y, tMs });

test('WaveDetector ignores steady drift, fires once per sweep, and respects cooldown', () => {
  const w = new WaveDetector({ threshold: 0.16, windowMs: 340, cooldownMs: 1100, minSamples: 3 });
  // Slow rightward drift: never enough travel inside the rolling window.
  for (let i = 0; i < 20; i++) assert.equal(w.push(0.30 + i * 0.008, 0.5, i * 100), false);
  // Fast rightward sweep.
  const sweep = [[0.2, 2400], [0.24, 2450], [0.30, 2500], [0.37, 2550], [0.42, 2600]];
  const fired = sweep.map(([x, t]) => w.push(x, 0.5, t));
  assert.equal(fired.filter(Boolean).length, 1);
  assert.equal(fired[3], true, 'sweep fires once enough consecutive travel has accumulated');
  assert.equal(fired[4], false, 'samples reset after firing');
  // Immediate second sweep is suppressed by cooldown.
  for (const [x, t] of [[0.2, 2700], [0.3, 2730], [0.42, 2760]]) assert.equal(w.push(x, 0.5, t), false);
  // After cooldown, an opposite-direction sweep fires again.
  const second = [[0.5, 4000], [0.45, 4030], [0.38, 4060], [0.30, 4090]];
  const fired2 = second.map(([x, t]) => w.push(x, 0.5, t));
  assert.equal(fired2.filter(Boolean).length, 1);
  assert.equal(fired2[fired2.length - 1], true);
});

test('HandGestureState mirrors camera x, follows the pointer, and clamps input', () => {
  const s = new HandGestureState();
  const a = s.update(reading('Pointing_Up', 0.2, 0.3, 0));
  assert.equal(a.pointerActive, true);
  assert.ok(a.pointer.x > 0.65, `mirrored x should be right of centre, got ${a.pointer.x}`);
  assert.ok(a.pointer.y > 0.2 && a.pointer.y < 0.4);
  assert.equal(a.glow, false);
  let b;
  for (let i = 1; i <= 12; i++) b = s.update(reading('Pointing_Up', -2, 5, 50 * i));
  assert.ok(b.pointer.x <= 0.98 && b.pointer.x > 0.95, `x clamps near 0.98, got ${b.pointer.x}`);
  assert.ok(b.pointer.y <= 0.98 && b.pointer.y > 0.95, `y clamps near 0.98, got ${b.pointer.y}`);
  let c;
  for (let i = 13; i <= 24; i++) c = s.update(reading('Pointing_Up', 4, -3, 50 * i));
  assert.ok(c.pointer.x >= 0.02 && c.pointer.x < 0.05, `x clamps near 0.02, got ${c.pointer.x}`);
  assert.ok(c.pointer.y >= 0.02 && c.pointer.y < 0.05, `y clamps near 0.02, got ${c.pointer.y}`);
});

test('HandGestureState: steady open palm holds glow without firing a gust or transform', () => {
  const s = new HandGestureState();
  const seq = [0, 60, 120, 180, 240, 360, 480];
  const out = seq.map((t) => s.update(reading('Open_Palm', 0.5, 0.5, t)));
  assert.equal(out[0].glow, false);
  assert.equal(out[1].glow, false);
  assert.equal(out[2].glow, false, '180 ms stability must not be reached at 120 ms');
  assert.equal(out[3].glow, true, 'glow turns on at 180 ms of stable Open_Palm');
  assert.equal(out[4].glow, true);
  assert.equal(out.every((o) => o.gust === false), true);
  assert.equal(out.every((o) => o.transform === false), true);
});

test('HandGestureState: low-confidence Open_Palm never glows', () => {
  const s = new HandGestureState();
  for (let t = 0; t <= 500; t += 50) {
    const o = s.update(reading('Open_Palm', 0.5, 0.5, t, 0.3));
    assert.equal(o.glow, false);
    assert.equal(o.transform, false);
  }
});

test('HandGestureState: hand loss releases pointer and glow after the grace period', () => {
  const s = new HandGestureState();
  assert.equal(s.update(reading('Open_Palm', 0.5, 0.5, 0)).glow, false);
  assert.equal(s.update(reading('Open_Palm', 0.5, 0.5, 200)).glow, true);
  let o = s.update(null, 320);
  assert.equal(o.pointerActive, false);
  assert.equal(o.pointer, null);
  o = s.update(null, 440);
  assert.equal(o.glow, true, 'glow still inside 200 ms loss grace');
  o = s.update(null, 560);
  assert.equal(o.glow, false, 'glow releases after 200 ms without a hand');
  assert.equal(o.pointerActive, false);
});

test('HandGestureState: open-palm wave fires one gust, respects cooldown, and repeats later', () => {
  const s = new HandGestureState();
  const gusts = [];
  const feed = (label, x, t) => {
    const o = s.update(reading(label, x, 0.5, t));
    if (o.gust) gusts.push(t);
    return o;
  };
  // First sweep, raw x decreasing => mirrored pointer moving right.
  for (const [x, t] of [[0.72, 0], [0.66, 40], [0.60, 80], [0.54, 120], [0.48, 160]]) feed('Open_Palm', x, t);
  assert.equal(gusts.length, 1);
  assert.ok(gusts[0] <= 160);
  // Keep the palm steady inside cooldown: no new gust.
  for (let t = 200; t <= 1000; t += 80) feed('Open_Palm', 0.48, t);
  assert.equal(gusts.length, 1);
  // A second sweep after cooldown fires again.
  for (const [x, t] of [[0.48, 1300], [0.42, 1330], [0.36, 1360], [0.30, 1390]]) feed('Open_Palm', x, t);
  assert.equal(gusts.length, 2);
  assert.ok(gusts[1] >= 1300);
});

test('HandGestureState: fist transforms once per hold and re-arms only after release', () => {
  const s = new HandGestureState();
  const seq = [0, 60, 120, 180, 200, 300, 500, 1000];
  const held = seq.map((t) => s.update(reading('Closed_Fist', 0.5, 0.5, t)));
  assert.equal(held.slice(0, 4).every((o) => o.transform === false), true);
  assert.equal(held[4].transform, true, 'fist fires at 200 ms');
  assert.equal(held.slice(5).every((o) => o.transform === false), true, 'held fist must not repeat');
  assert.equal(held.every((o) => o.glow === false), true);
  assert.equal(held.every((o) => o.pointerActive === true), true);
  // Release: 200 ms of open palm is not enough to re-arm (needs 250 ms).
  assert.equal(s.update(reading('Open_Palm', 0.5, 0.5, 1100)).transform, false);
  assert.equal(s.update(reading('Open_Palm', 0.5, 0.5, 1300)).transform, false);
  assert.equal(s.update(reading('Open_Palm', 0.5, 0.5, 1400)).transform, false);
  // Second fist hold fires exactly once more.
  const second = [1400, 1500, 1600, 1800].map((t) => s.update(reading('Closed_Fist', 0.5, 0.5, t)).transform);
  assert.equal(second.filter(Boolean).length, 1);
  assert.equal(second[2], true, 'second fist fires after 200 ms of hold');
});

test('HandGestureState: adjacent poses move the pointer but do not glow or transform', () => {
  const s = new HandGestureState();
  let sawAny = false;
  for (const [i, label] of ['Victory', 'Pointing_Up', 'ILoveYou', 'Thumb_Up'].entries()) {
    for (let k = 0; k < 4; k++) {
      const o = s.update(reading(label, 0.3 + k * 0.05, 0.4, i * 400 + k * 80));
      assert.equal(o.pointerActive, true);
      assert.equal(o.glow, false);
      assert.equal(o.transform, false);
      assert.equal(o.gust, false);
      sawAny = true;
    }
  }
  assert.equal(sawAny, true);
});
