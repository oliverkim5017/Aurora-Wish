import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PARTICLE_COUNT,
  FORMATION_META,
  buildFormations,
  buildGreeting,
} from '../web/js/formations.js';

const cache = {};
function forms() {
  if (!cache.forms) cache.forms = buildFormations();
  return cache.forms;
}
const checksum = (arr) => {
  let s = 0;
  for (let i = 0; i < arr.length; i += 17) s += arr[i] * ((i % 97) + 1);
  return s;
};
const syntheticSamples = () => {
  const main = [], sub = [];
  for (let y = 0; y < 18; y++) for (let x = 0; x < 45; x++) main.push([0.12 + x * 0.017, 0.32 + y * 0.017, 0.8]);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 40; x++) sub.push([0.2 + x * 0.015, 0.42 + y * 0.035, 0.7]);
  return { main, sub };
};

test('formation metadata is ordered and labelled for the UI', () => {
  assert.equal(PARTICLE_COUNT, 12000);
  assert.deepEqual(FORMATION_META.map((m) => m.id), ['tree', 'heart', 'snowflake', 'greeting']);
  assert.deepEqual(FORMATION_META.map((m) => m.label), ['Tree', 'Heart', 'Snowflake', 'Wish']);
  assert.equal(FORMATION_META[3].particleTitle, false);
  assert.equal(FORMATION_META[0].particleTitle !== false, true);
});

test('all four formations have exactly 12,000 finite particles within bounds and are deterministic', () => {
  const a = forms();
  assert.equal(a.length, 4);
  for (const [idx, f] of a.entries()) {
    assert.equal(f.id, FORMATION_META[idx].id);
    assert.equal(f.pos.length, PARTICLE_COUNT * 3);
    assert.equal(f.col.length, PARTICLE_COUNT * 3);
    assert.equal(f.size.length, PARTICLE_COUNT);
    assert.equal(f.alpha.length, PARTICLE_COUNT);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const x = f.pos[i * 3], y = f.pos[i * 3 + 1], z = f.pos[i * 3 + 2];
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), `${f.id} pos ${i}`);
      assert.ok(x >= -1.8 && x <= 1.8 && y >= -0.95 && y <= 0.95, `${f.id} bounds ${i}: ${x},${y}`);
      assert.ok(Number.isFinite(f.size[i]) && f.size[i] > 0);
      assert.ok(Number.isFinite(f.alpha[i]) && f.alpha[i] >= 0);
      for (let c = 0; c < 3; c++) {
        const v = f.col[i * 3 + c];
        assert.ok(Number.isFinite(v) && v >= 0 && v <= 1.1, `${f.id} colour ${i}`);
      }
    }
  }
  const b = buildFormations();
  for (let k = 0; k < 4; k++) {
    assert.equal(checksum(a[k].pos), checksum(b[k].pos), `${a[k].id} deterministic positions`);
    assert.equal(checksum(a[k].col), checksum(b[k].col), `${a[k].id} deterministic colours`);
  }
});

test('tree has a star above a broad base and distinct tiers', () => {
  const f = forms()[0];
  const pts = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) pts.push([f.pos[i * 3], f.pos[i * 3 + 1]]);
  pts.sort((p, q) => p[1] - q[1]);
  const top1 = pts[Math.floor(PARTICLE_COUNT * 0.99)][1];
  assert.ok(top1 > 0.65, `tree top 1% y=${top1}`);
  const span = (slice) => {
    let mn = Infinity, mx = -Infinity;
    for (const [x] of slice) { if (x < mn) mn = x; if (x > mx) mx = x; }
    return mx - mn;
  };
  const low15 = span(pts.slice(0, Math.floor(PARTICLE_COUNT * 0.15)));
  const high15 = span(pts.slice(Math.floor(PARTICLE_COUNT * 0.85)));
  assert.ok(low15 > high15 * 2, `base width ${low15.toFixed(3)} should exceed 2x top width ${high15.toFixed(3)}`);
});

test('heart is bilaterally balanced and mirror-symmetric within tolerance', () => {
  const f = forms()[1];
  const pts = [];
  let left = 0, right = 0, sumX = 0;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const x = f.pos[i * 3], y = f.pos[i * 3 + 1];
    pts.push([x, y]);
    if (x < 0) left++; else if (x > 0) right++;
    sumX += x;
  }
  assert.ok(Math.abs(left - right) / PARTICLE_COUNT < 0.03, `left ${left} right ${right}`);
  assert.ok(Math.abs(sumX / PARTICLE_COUNT) < 0.015, `mean x ${sumX / PARTICLE_COUNT}`);
  let close = 0;
  const sampled = 400;
  for (let s = 0; s < sampled; s++) {
    const idx = Math.floor((s + 0.5) * PARTICLE_COUNT / sampled);
    const mx = -pts[idx][0], my = pts[idx][1];
    let best = Infinity;
    for (let j = 0; j < PARTICLE_COUNT; j++) {
      const dx = pts[j][0] - mx, dy = pts[j][1] - my;
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    if (Math.sqrt(best) <= 0.035) close++;
  }
  assert.ok(close / sampled >= 0.90, `mirror match ${close}/${sampled}`);
});

test('snowflake is six-fold symmetric around its centre', () => {
  const f = forms()[2];
  const cx = 0, cy = 0.035;
  const ext = new Array(6).fill(0);
  const counts = new Array(6).fill(0);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const x = f.pos[i * 3] - cx, y = f.pos[i * 3 + 1] - cy;
    let a = Math.atan2(y, x) % (Math.PI * 2);
    if (a < 0) a += Math.PI * 2;
    const sector = Math.floor(a / (Math.PI / 3)) % 6;
    const r = Math.hypot(x, y);
    if (r > ext[sector]) ext[sector] = r;
    counts[sector]++;
  }
  const spread = Math.max(...ext) - Math.min(...ext);
  assert.ok(spread <= 0.04, `sector extents ${ext.map((v) => v.toFixed(3))} spread ${spread.toFixed(3)}`);
  for (const c of counts) assert.ok(c > PARTICLE_COUNT / 6 * 0.75, `sector counts ${counts}`);
});

test('greeting works with synthetic samples, empty samples, and without samples', () => {
  const samples = syntheticSamples();
  const g = buildGreeting(PARTICLE_COUNT, samples);
  assert.equal(g.pos.length, PARTICLE_COUNT * 3);
  for (let i = 0; i < g.pos.length; i++) assert.ok(Number.isFinite(g.pos[i]));
  const g2 = buildGreeting(PARTICLE_COUNT, samples);
  assert.equal(checksum(g.pos), checksum(g2.pos));
  for (const empty of [{ main: [], sub: [] }, null, { main: [[0.5, 0.5, 1]], sub: [[0.5, 0.5, 1]] }]) {
    const e = buildGreeting(PARTICLE_COUNT, empty);
    assert.equal(e.pos.length, PARTICLE_COUNT * 3);
    assert.equal(e.size.length, PARTICLE_COUNT);
    for (let i = 0; i < e.pos.length; i++) assert.ok(Number.isFinite(e.pos[i]), 'finite fallback greeting');
  }
  const built = buildFormations({ count: PARTICLE_COUNT, samples });
  assert.equal(built.length, 4);
  assert.equal(built[3].id, 'greeting');
  assert.equal(built[3].size.length, PARTICLE_COUNT);
});
