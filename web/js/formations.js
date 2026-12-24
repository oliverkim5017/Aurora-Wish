// Pure formation target generators for Aurora Wish.
// Ported from the approved visual prototype and tuned per the implementation plan.
// Node-testable: only rasterizeTextSamples touches the DOM, and only when called.

export const PARTICLE_COUNT = 12000;

export const FORMATION_META = [
  { id: 'tree', label: 'Tree', particleTitle: true },
  { id: 'heart', label: 'Heart', particleTitle: true },
  { id: 'snowflake', label: 'Snowflake', particleTitle: true },
  { id: 'greeting', label: 'Wish', particleTitle: false },
];

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

function createBuilder(n) {
  const f = {
    pos: new Float32Array(n * 3),
    col: new Float32Array(n * 3),
    size: new Float32Array(n),
    alpha: new Float32Array(n),
  };
  let k = 0;
  return {
    f,
    get count() { return k; },
    add(x, y, z, r, g, b, size, alpha) {
      if (k >= n) return;
      const i3 = k * 3;
      f.pos[i3] = x; f.pos[i3 + 1] = y; f.pos[i3 + 2] = z;
      f.col[i3] = r; f.col[i3 + 1] = g; f.col[i3 + 2] = b;
      f.size[k] = size; f.alpha[k] = alpha;
      k++;
    },
  };
}

function starVerts(cx, cy, outer, inner, points = 5, rot = -Math.PI / 2) {
  const vs = [];
  for (let i = 0; i < points * 2; i++) {
    const a = rot + i * Math.PI / points;
    const rr = i % 2 === 0 ? outer : inner;
    vs.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return vs;
}

// ---------------------------------------------------------- wave detector
class WaveDetector {
  constructor({ threshold = 0.16, windowMs = 340, cooldownMs = 1100, minSamples = 3 } = {}) {
    this.threshold = threshold;
    this.windowMs = windowMs;
    this.cooldownMs = cooldownMs;
    this.minSamples = minSamples;
    this.samples = [];
    this.lastFire = -1e9;
  }
  reset() { this.samples.length = 0; }
  push(x, _y, t) {
    const s = this.samples;
    s.push({ x, t });
    while (s.length && t - s[0].t > this.windowMs) s.shift();
    if (t - this.lastFire < this.cooldownMs) return false;
    if (s.length < this.minSamples) return false;
    let minX = s[0].x, maxX = s[0].x;
    for (let i = 1; i < s.length; i++) {
      if (s[i].x < minX) minX = s[i].x;
      if (s[i].x > maxX) maxX = s[i].x;
    }
    const last = s[s.length - 1].x;
    const prev = s[s.length - 2].x;
    const travel = last >= prev ? last - minX : maxX - last;
    if (travel >= this.threshold) {
      this.lastFire = t;
      s.length = 0;
      return true;
    }
    return false;
  }
}

// ------------------------------------------------------------- formations
export function buildTree(n = PARTICLE_COUNT) {
  const rng = mulberry32(1042);
  const B = createBuilder(n);
  const baseY = -0.53, H = 1.10, R0 = 0.48, tiers = 6;

  // 1. Tiered evergreen volume — airy, brighter toward branch tips.
  const CORE = 6600;
  for (let i = 0; i < CORE; i++) {
    const t = 1 - Math.sqrt(rng());
    const tf = (t * tiers) % 1;
    const tierScale = 0.72 + 0.28 * Math.pow(1 - tf, 0.85);
    const radMax = R0 * Math.pow(1 - 0.945 * t, 0.95) * tierScale;
    const theta = rng() * TAU;
    const u = 0.25 + 0.75 * Math.sqrt(rng());
    const rad = radMax * u;
    const x = Math.cos(theta) * rad + (rng() - 0.5) * 0.008;
    const y = baseY + t * H + Math.sin(theta * 3 + i * 0.7) * 0.005 + (rng() - 0.5) * 0.011;
    const z = Math.sin(theta) * rad * 0.64 + (rng() - 0.5) * 0.03;
    const light = Math.pow(rng(), 2.2);
    let r = 0.16 + 0.28 * light + 0.10 * t;
    let g = 0.53 + 0.32 * light + 0.08 * t;
    let b = 0.98;
    if (rng() < 0.08) { r = 0.78; g = 0.93; b = 1.0; }
    const alpha = (0.085 + 0.225 * u + 0.14 * light) * (0.9 + 0.1 * t);
    const size = 2.2 + rng() * 2.4 + (rng() < 0.06 ? 2.2 : 0);
    B.add(x, y, z, r, g, b, size, alpha);
  }

  // 2. Luminous trunk.
  for (let i = 0; i < 180; i++) {
    const f = rng();
    const y = baseY - 0.055 + f * H * 0.28;
    const r = 0.032 * (1 - f * 0.55);
    B.add(gauss(rng) * r, y, gauss(rng) * r * 0.7, 0.82, 0.58, 0.34, 2.4 + rng() * 2.2, 0.22 + rng() * 0.24);
  }

  // 3. Five helical starlight ribbons.
  for (let r = 0; r < 5; r++) {
    const phase = r * TAU / 5 + 0.35 * Math.sin(r * 1.7);
    for (let j = 0; j < 560; j++) {
      const tt = 0.035 + 0.92 * ((j + rng()) / 560);
      const theta = phase + tt * TAU * 2.65;
      const radBase = R0 * Math.pow(1 - tt, 0.94) * (1.015 + 0.012 * Math.sin(r * 2.4));
      const rad = radBase + (rng() - 0.5) * 0.036;
      const x = Math.cos(theta) * rad;
      const z = Math.sin(theta) * rad * 0.64;
      const y = baseY + tt * H + (rng() - 0.5) * 0.014;
      const white = rng() < 0.3;
      const br = 0.8 + 0.35 * rng();
      const cr = white ? 0.92 : 0.58 + 0.16 * br;
      const cg = white ? 0.98 : 0.88 + 0.08 * br;
      const cb = 1.0;
      const alpha = 0.44 + 0.42 * rng() + 0.10 * Math.pow(Math.sin(tt * 22 - r * 1.9), 2);
      const size = 3.0 + 2.2 * rng() + (rng() < 0.08 ? 2.4 : 0);
      B.add(x, y, z, cr, cg, cb, size, clamp(alpha, 0, 0.98));
    }
  }

  // 4. Warm baubles with tiny flare companions.
  for (let k = 0; k < 250; k++) {
    const tt = 0.08 + 0.82 * Math.pow(rng(), 0.9);
    const theta = rng() * TAU;
    const tf = (tt * tiers) % 1;
    const tierScale = 0.72 + 0.28 * Math.pow(1 - tf, 0.85);
    const rad = R0 * Math.pow(1 - 0.945 * tt, 0.95) * tierScale * (0.84 + 0.14 * rng());
    const ox = Math.cos(theta) * rad;
    const oy = baseY + tt * H + (rng() - 0.5) * 0.02;
    const oz = Math.sin(theta) * rad * 0.64;
    const gold = rng() < 0.72;
    const cr = gold ? 1.0 : 1.0;
    const cg = gold ? 0.70 + 0.08 * rng() : 0.88;
    const cb = gold ? 0.32 + 0.08 * rng() : 0.68;
    B.add(ox, oy, oz, cr, cg, cb, 10.5 + 8.5 * rng(), 0.8 + 0.2 * rng());
    for (let j = 0; j < 3; j++) {
      const a = rng() * TAU, rr = 0.012 + rng() * 0.018;
      B.add(ox + Math.cos(a) * rr, oy + Math.sin(a) * rr * 0.8, oz + (rng() - 0.5) * 0.02,
        Math.min(1, cr * 1.0 + 0.05), Math.min(1, cg + 0.08), Math.min(1, cb + 0.14),
        3.0 + 2.4 * rng(), 0.4 + 0.38 * rng());
    }
  }

  // 5. Five-point star topper.
  const starC = [0, 0.62], outer = 0.135, inner = outer * 0.43;
  const sv = starVerts(starC[0], starC[1], outer, inner);
  for (let e = 0; e < 10; e++) {
    const a = sv[e], b = sv[(e + 1) % 10];
    for (let j = 0; j < 42; j++) {
      const f = (j + rng()) / 42;
      const x = lerp(a[0], b[0], f) + gauss(rng) * 0.0034;
      const y = lerp(a[1], b[1], f) + gauss(rng) * 0.0034;
      const white = rng() < 0.4;
      B.add(x, y, gauss(rng) * 0.016, 1.0, white ? 0.95 : 0.84 + 0.07 * rng(), white ? 0.8 : 0.52 + 0.12 * rng(),
        3.1 + 2.5 * rng(), 0.68 + 0.3 * rng());
    }
  }
  for (let e = 0; e < 10; e++) {
    const a = sv[e], b = sv[(e + 1) % 10];
    const ia = [lerp(starC[0], a[0], 0.56), lerp(starC[1], a[1], 0.56)];
    const ib = [lerp(starC[0], b[0], 0.56), lerp(starC[1], b[1], 0.56)];
    for (let j = 0; j < 9; j++) {
      const f = (j + rng()) / 9;
      B.add(lerp(ia[0], ib[0], f) + gauss(rng) * 0.003, lerp(ia[1], ib[1], f) + gauss(rng) * 0.003, gauss(rng) * 0.02,
        1.0, 0.86, 0.58, 2.7 + 1.6 * rng(), 0.5 + 0.28 * rng());
    }
  }
  for (let j = 0; j < 50; j++) {
    const a = rng() * TAU, rr = Math.sqrt(rng()) * outer * 0.42;
    B.add(starC[0] + Math.cos(a) * rr, starC[1] + Math.sin(a) * rr, gauss(rng) * 0.02,
      1.0, 0.9 + 0.08 * rng(), 0.66 + 0.2 * rng(), 4.5 + 7.0 * rng(), 0.68 + 0.3 * rng());
  }

  // 6. Ground stardust drift.
  for (let i = 0; i < 460; i++) {
    const x = (rng() * 2 - 1) * 0.60;
    const center = Math.exp(-(x / 0.34) * (x / 0.34));
    const y = baseY - 0.022 - 0.038 * center + (rng() - 0.5) * 0.034;
    const z = (rng() * 2 - 1) * 0.16;
    const white = rng() < 0.15;
    B.add(x, y, z, white ? 0.85 : 0.32 + 0.2 * rng(), white ? 0.94 : 0.68 + 0.14 * rng(), 1.0,
      2.2 + 3.2 * rng(), 0.16 + 0.36 * rng());
  }

  // 7. Drifting halo sparkles around the tree.
  while (B.count < n) {
    const theta = rng() * TAU;
    const tt = rng() * 0.98;
    const rad = R0 * Math.pow(1 - 0.945 * tt, 0.95) * (1.04 + 0.52 * rng());
    const x = Math.cos(theta) * rad;
    const y = baseY + tt * H + (rng() - 0.5) * 0.05;
    const z = Math.sin(theta) * rad * 0.68;
    const gold = rng() < 0.13;
    const white = rng() < 0.3;
    B.add(x, y, z, gold ? 1.0 : white ? 0.8 : 0.35 + 0.16 * rng(), gold ? 0.8 : white ? 0.92 : 0.7 + 0.12 * rng(),
      gold ? 0.5 : 1.0, 2.0 + 2.8 * rng(), 0.12 + 0.26 * rng());
  }
  return B.f;
}

// Heart curve, normalized around its own centre.
const HEART = (() => {
  const raw = (t) => {
    const st = Math.sin(t), ct = Math.cos(t);
    return [16 * st * st * st, 13 * ct - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)];
  };
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let i = 0; i < 1440; i++) {
    const [x, y] = raw(i / 1440 * TAU);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const sx = 1.01 / (maxX - minX), sy = 0.88 / (maxY - minY);
  // Arc-length lookup so ribbons have even thickness in particle space.
  const LUT = 960;
  const cum = new Float32Array(LUT + 1);
  let prev = raw(0);
  for (let i = 1; i <= LUT; i++) {
    const p = raw(i / LUT * TAU);
    cum[i] = cum[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  const total = cum[LUT];
  const arcT = (rng) => {
    const target = rng() * total;
    let lo = 0, hi = LUT;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= target) lo = mid; else hi = mid;
    }
    const span = cum[hi] - cum[lo] || 1;
    return ((lo + (target - cum[lo]) / span) / LUT) * TAU;
  };
  return { minX, maxX, minY, maxY, cx, cy, sx, sy, raw, arcT };
})();

export function buildHeart(n = PARTICLE_COUNT) {
  const rng = mulberry32(2026);
  const B = createBuilder(n);
  const CY = 0.035;
  const eps = 0.002;
  const at = (t, scale, thick, zBase, zWobble) => {
    const [rx, ry] = HEART.raw(t);
    const x0 = (rx - HEART.cx) * HEART.sx * scale;
    const y0 = (ry - HEART.cy) * HEART.sy * scale;
    const [rx2, ry2] = HEART.raw(t + eps);
    const [rx1, ry1] = HEART.raw(t - eps);
    let nx = -(ry2 - ry1) * HEART.sy, ny = (rx2 - rx1) * HEART.sx;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    const off = gauss(rng) * thick;
    return [
      x0 + nx * off,
      CY + y0 + ny * off,
      zBase + Math.sin(t * 2 + 0.6) * zWobble + gauss(rng) * 0.022,
    ];
  };

  // 1. Outer stardust ribbon.
  for (let i = 0; i < 3600; i++) {
    const t = HEART.arcT(rng);
    const [x, y, z] = at(t, 1.0, 0.0115 + 0.004 * Math.sin(t * 5), 0, 0.05);
    const k = rng();
    let r, g, b;
    if (k < 0.16) { r = 0.84; g = 0.95; b = 1.0; }
    else if (k < 0.26) { r = 0.60; g = 0.66; b = 1.0; }
    else if (k < 0.32) { r = 0.98; g = 0.86; b = 0.7; }
    else { r = 0.34 + 0.12 * rng(); g = 0.70 + 0.12 * rng(); b = 1.0; }
    B.add(x, y, z, r, g, b, 2.7 + 2.3 * rng() + (rng() < 0.06 ? 2.4 : 0), 0.42 + 0.46 * rng());
  }

  // 2. Nested inner ribbons — cool outside, warm rose-gold inside.
  const layers = [
    { s: 0.82, count: 1800, thick: 0.0095, z: -0.035, a: [0.36, 0.68, 1.0], b: [0.62, 0.58, 1.0] },
    { s: 0.65, count: 1400, thick: 0.0085, z: -0.065, a: [0.66, 0.52, 1.0], b: [0.94, 0.56, 0.86] },
    { s: 0.48, count: 1000, thick: 0.0075, z: -0.025, a: [1.0, 0.58, 0.66], b: [1.0, 0.82, 0.64] },
  ];
  for (const L of layers) {
    for (let i = 0; i < L.count; i++) {
      const t = HEART.arcT(rng);
      const [x, y, z] = at(t, L.s, L.thick, L.z, 0.035);
      const f = clamp(0.5 + 0.5 * Math.sin(t * 1.4 + L.s * 9) + (rng() - 0.5) * 0.5, 0, 1);
      const r = lerp(L.a[0], L.b[0], f), g = lerp(L.a[1], L.b[1], f), b = lerp(L.a[2], L.b[2], f);
      B.add(x, y, z, r, g, b, 2.4 + 1.9 * rng() + (rng() < 0.04 ? 2.0 : 0), 0.32 + 0.42 * rng());
    }
  }

  // 3. Soft heart-interior nebula.
  for (let i = 0; i < 1500; i++) {
    const t = rng() * TAU;
    const sc = Math.sqrt(rng()) * 0.9;
    const [rx, ry] = HEART.raw(t);
    const x = (rx - HEART.cx) * HEART.sx * sc + gauss(rng) * 0.012;
    const y = CY + (ry - HEART.cy) * HEART.sy * sc + gauss(rng) * 0.012;
    const z = gauss(rng) * 0.11;
    const f = rng();
    B.add(x, y, z, lerp(0.42, 0.92, f), lerp(0.5, 0.56, f), 1.0, 2.0 + 1.8 * rng(), 0.06 + 0.14 * rng());
  }

  // 4. Tilted orbit ring.
  const tilt = 0.34, R = 0.645;
  for (let i = 0; i < 1450; i++) {
    const phi = rng() * TAU;
    const rr = R + gauss(rng) * 0.014 + 0.008 * Math.sin(phi * 9);
    const x = Math.cos(phi) * rr;
    const y = 0.035 + Math.sin(phi) * rr * Math.sin(tilt) + gauss(rng) * 0.004;
    const z = 0.04 + Math.sin(phi) * rr * Math.cos(tilt) * 0.8 + gauss(rng) * 0.012;
    const bright = rng() < 0.085;
    if (bright) {
      B.add(x, y, z, 1.0, 0.82 + 0.1 * rng(), 0.55 + 0.15 * rng(), 4.0 + 4.4 * rng(), 0.62 + 0.32 * rng());
    } else {
      const f = rng();
      B.add(x, y, z, lerp(0.34, 0.68, f), lerp(0.70, 0.58, f), 1.0, 2.2 + 2.0 * rng(), 0.20 + 0.35 * rng());
    }
  }

  // 5. Halo sparkles escaping the heart.
  // Emit mirrored (+x/-x) pairs so the whole sculpture stays bilaterally balanced.
  while (B.count < n) {
    const a = rng() * TAU;
    const rr = Math.sqrt(rng());
    const x = Math.cos(a) * rr * (0.78 + 0.42 * rng());
    const y = CY + Math.sin(a) * rr * (0.54 + 0.30 * rng());
    const z = (rng() * 2 - 1) * 0.18;
    const k = rng();
    let r, g, b;
    if (k < 0.5) { r = 0.36 + 0.16 * rng(); g = 0.7 + 0.12 * rng(); b = 1.0; }
    else if (k < 0.8) { r = 1.0; g = 0.8 + 0.08 * rng(); b = 0.58 + 0.12 * rng(); }
    else { r = 1.0; g = 0.62 + 0.1 * rng(); b = 0.76 + 0.1 * rng(); }
    const size = 2.0 + 3.0 * rng() + (rng() < 0.05 ? 5.5 : 0);
    const alpha = 0.12 + 0.36 * rng();
    if (B.count + 1 < n) {
      B.add(x, y, z, r, g, b, size, alpha);
      B.add(-x, y, z, r, g, b, size, alpha);
    } else {
      // Odd count: the last particle sits on the symmetry axis.
      B.add(0, y, z, r, g, b, size, alpha);
    }
  }
  return B.f;
}

export function buildSnowflake(n = PARTICLE_COUNT) {
  const rng = mulberry32(7331);
  const B = createBuilder(n);
  const CY = 0.035;
  const dir = (a) => [Math.cos(a), Math.sin(a)];

  // 1. Main crystal layer: six arms.
  for (let arm = 0; arm < 6; arm++) {
    const a0 = arm * Math.PI / 3 - Math.PI / 2;
    const [dx, dy] = dir(a0);
    const [px, py] = [-dy, dx];
    // main shaft
    for (let i = 0; i < 520; i++) {
      const r = 0.035 + 0.548 * Math.pow(rng(), 0.88);
      const off = gauss(rng) * (0.0038 + 0.0012 * (1 - r / 0.58));
      const x = dx * (r + gauss(rng) * 0.003) + px * off;
      const y = CY + dy * (r + gauss(rng) * 0.003) + py * off;
      const z = 0.035 + (rng() - 0.5) * 0.055;
      const tip = r > 0.48;
      const k = rng();
      let cr, cg, cb;
      if (tip || k < 0.18) { cr = 0.88; cg = 0.96; cb = 1.0; }
      else if (k < 0.28) { cr = 0.58; cg = 0.66; cb = 1.0; }
      else { cr = 0.44 + 0.16 * k; cg = 0.80 + 0.12 * k; cb = 1.0; }
      B.add(x, y, z, cr, cg, cb, 2.6 + 2.3 * rng() + (tip && rng() < 0.12 ? 2.6 : 0), 0.36 + 0.48 * rng());
    }
    // three pairs of chevron branches
    const branches = [
      { r0: 0.205, len: 0.178 },
      { r0: 0.355, len: 0.136 },
      { r0: 0.478, len: 0.094 },
    ];
    for (const br of branches) {
      for (const side of [-1, 1]) {
        const ba = a0 + side * Math.PI / 3;
        const [bx, by] = dir(ba);
        for (let i = 0; i < 130; i++) {
          const s = br.len * Math.pow(rng(), 0.92);
          const wob = gauss(rng) * (0.0036 + 0.001 * s / br.len);
          const x = dx * br.r0 + bx * s + px * wob + dx * gauss(rng) * 0.003;
          const y = CY + dy * br.r0 + by * s + py * wob + dy * gauss(rng) * 0.003;
          const z = 0.035 + (rng() - 0.5) * 0.055;
          const tip = s > br.len * 0.8;
          const k = rng();
          const cr = tip ? 0.9 : 0.46 + 0.16 * k;
          const cg = tip ? 0.97 : 0.81 + 0.1 * k;
          const cb = 1.0;
          B.add(x, y, z, cr, cg, cb, 2.4 + 2.1 * rng(), 0.34 + 0.46 * rng());
        }
      }
    }
  }

  // 2. Luminous hexagonal core.
  const hexR = [0.096, 0.048];
  const hexCounts = [52, 24];
  for (let ring = 0; ring < 2; ring++) {
    const R = hexR[ring];
    const V = [];
    for (let i = 0; i < 6; i++) V.push([Math.cos(i * Math.PI / 3 + Math.PI / 6) * R, CY + Math.sin(i * Math.PI / 3 + Math.PI / 6) * R]);
    for (let e = 0; e < 6; e++) {
      const A = V[e], Bv = V[(e + 1) % 6];
      for (let j = 0; j < hexCounts[ring]; j++) {
        const f = (j + rng()) / hexCounts[ring];
        const warm = ring === 1 || rng() < 0.28;
        B.add(lerp(A[0], Bv[0], f) + gauss(rng) * 0.003, lerp(A[1], Bv[1], f) + gauss(rng) * 0.003, 0.04 + gauss(rng) * 0.025,
          warm ? 1.0 : 0.72, warm ? 0.86 : 0.9, warm ? 0.62 : 1.0, 2.8 + 2.0 * rng(), 0.58 + 0.34 * rng());
      }
    }
  }
  for (let i = 0; i < 64; i++) {
    const a = rng() * TAU, rr = Math.sqrt(rng()) * 0.075;
    B.add(Math.cos(a) * rr, CY + Math.sin(a) * rr, gauss(rng) * 0.025, 1.0, 0.87 + 0.08 * rng(), 0.64 + 0.16 * rng(), 3.5 + 4.5 * rng(), 0.6 + 0.33 * rng());
  }

  // 3. Offset crystalline echo layer, rotated 30 degrees.
  for (let arm = 0; arm < 6; arm++) {
    const a0 = arm * Math.PI / 3 - Math.PI / 2 + Math.PI / 6;
    const [dx, dy] = dir(a0);
    const [px, py] = [-dy, dx];
    for (let i = 0; i < 212; i++) {
      const r = 0.04 + 0.44 * Math.pow(rng(), 0.9);
      const off = gauss(rng) * 0.0036;
      B.add(dx * r + px * off, CY + dy * r + py * off, -0.095 + (rng() - 0.5) * 0.04,
        0.48 + 0.16 * rng(), 0.56 + 0.1 * rng(), 1.0, 2.0 + 1.6 * rng(), 0.15 + 0.25 * rng());
    }
    for (const [r0, len] of [[0.255, 0.112], [0.40, 0.074]]) {
      for (const side of [-1, 1]) {
        const ba = a0 + side * Math.PI / 3;
        const [bx, by] = dir(ba);
        for (let i = 0; i < 72; i++) {
          const s = len * rng();
          B.add(dx * r0 + bx * s + px * gauss(rng) * 0.003 + dx * gauss(rng) * 0.002,
            CY + dy * r0 + by * s + py * gauss(rng) * 0.003 + dy * gauss(rng) * 0.002,
            -0.095 + (rng() - 0.5) * 0.04, 0.5 + 0.14 * rng(), 0.58 + 0.1 * rng(), 1.0, 2.0 + 1.4 * rng(), 0.13 + 0.22 * rng());
        }
      }
    }
  }

  // 4. Sparkling crystal dust + bright tips.
  for (let arm = 0; arm < 6; arm++) {
    const a0 = arm * Math.PI / 3 - Math.PI / 2;
    const [dx, dy] = dir(a0);
    const [px, py] = [-dy, dx];
    for (let j = 0; j < 36; j++) {
      // Same ladder for every arm keeps all six tips identical in extent.
      const rr = 0.576 + 0.036 * ((j % 12) / 11);
      const off = (((j * 7) % 13) - 6) * 0.0026;
      const white = j < 26;
      B.add(dx * rr + px * off, CY + dy * rr + py * off, 0.04 + gauss(rng) * 0.04,
        white ? 0.86 : 1.0, white ? 0.95 : 0.84, white ? 1.0 : 0.6, white ? 2.6 + 2.4 * rng() : 3.6 + 3.4 * rng(), white ? 0.45 + 0.4 * rng() : 0.65 + 0.3 * rng());
    }
  }
  // Crystal halo in six-fold groups (plus centre-fixed leftovers) so the
  // whole formation — not only the arms — is rotationally symmetric.
  while (B.count < n) {
    const left = n - B.count;
    if (left >= 6) {
      const a = rng() * (Math.PI / 3), rr = 0.10 + Math.sqrt(rng()) * 0.66;
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      const gold = rng() < 0.16;
      const r = gold ? 1.0 : 0.38 + 0.2 * rng();
      const g = gold ? 0.82 : 0.76 + 0.12 * rng();
      const b = gold ? 0.56 : 1.0;
      const size = 2.0 + 2.6 * rng() + (rng() < 0.04 ? 4.0 : 0);
      const alpha = 0.10 + 0.32 * rng();
      for (let k = 0; k < 6; k++) {
        const ang = k * Math.PI / 3;
        B.add(x * Math.cos(ang) - y * Math.sin(ang), CY + x * Math.sin(ang) + y * Math.cos(ang),
          (rng() * 2 - 1) * 0.12, r, g, b, size, alpha);
      }
    } else {
      const gold = rng() < 0.16;
      B.add(0, CY, (rng() * 2 - 1) * 0.12,
        gold ? 1.0 : 0.4 + 0.2 * rng(), gold ? 0.82 : 0.8, gold ? 0.56 : 1.0,
        2.0 + 2.6 * rng(), 0.10 + 0.32 * rng());
    }
  }
  return B.f;
}

export function rasterizeTextSamples(opts, rng) {
  const { text, family, weight = 400, baseSize, fitWidth, width, height, target, threshold = 0.3, letterSpacing = null, maxStep = 2.4, minStep = 0.85 } = opts;
  if (typeof document === 'undefined') {
    const out = [];
    for (let i = 0; i < target; i++) {
      out.push([(i % 60) / 59, (Math.floor(i / 60) % 20) / 19, 0.7]);
    }
    return out;
  }
  const cv = document.createElement('canvas');
  cv.width = width; cv.height = height;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const setFont = (size) => {
    ctx.font = `${weight} ${size}px ${family}`;
    if (letterSpacing !== null && 'letterSpacing' in ctx) ctx.letterSpacing = letterSpacing;
  };
  let size = baseSize;
  setFont(size);
  let m = ctx.measureText(text);
  if (m.width > 0) {
    size *= fitWidth / m.width;
    setFont(size);
    m = ctx.measureText(text);
  }
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const asc = m.actualBoundingBoxAscent || size * 0.75;
  const desc = m.actualBoundingBoxDescent || size * 0.25;
  const baseline = height / 2 + (asc - desc) / 2;
  ctx.fillText(text, width / 2, baseline);
  const img = ctx.getImageData(0, 0, width, height).data;
  let step = maxStep;
  let cand = [];
  for (let attempt = 0; attempt < 9; attempt++) {
    cand = [];
    for (let y = step * 0.5; y < height; y += step) {
      const iy = Math.min(height - 1, Math.floor(y));
      for (let x = step * 0.5; x < width; x += step) {
        const ix = Math.min(width - 1, Math.floor(x));
        const a = img[(iy * width + ix) * 4 + 3] / 255;
        if (a > threshold) {
          cand.push([
            x + (rng() - 0.5) * step * 0.72,
            y + (rng() - 0.5) * step * 0.72,
            a,
          ]);
        }
      }
    }
    if (cand.length >= target) break;
    step *= 0.86;
    if (step < minStep) break;
  }
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = cand[i]; cand[i] = cand[j]; cand[j] = tmp;
  }
  const out = cand.slice(0, target);
  let guard = 0;
  while (out.length < target && cand.length > 0 && guard++ < 20000) {
    const base = cand[Math.floor(rng() * cand.length)];
    out.push([
      clamp(base[0] + gauss(rng) * step * 0.55, 0, width),
      clamp(base[1] + gauss(rng) * step * 0.55, 0, height),
      base[2] * 0.85,
    ]);
  }
  // fallback if the font could not draw anything at all
  while (out.length < target) {
    out.push([0.2 + 0.6 * rng(), 0.35 + 0.3 * rng(), 0.55]);
  }
  return out.map(([x, y, a]) => [clamp(x / width, 0, 1), clamp(y / height, 0, 1), a]);
}

function syntheticGreetingSamples() {
  const main = [], sub = [];
  for (let y = 0; y < 20; y++) for (let x = 0; x < 45; x++) main.push([0.12 + x * 0.017, 0.32 + y * 0.017, 0.8]);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 40; x++) sub.push([0.2 + x * 0.015, 0.42 + y * 0.035, 0.7]);
  return { main, sub };
}

export function buildGreeting(n = PARTICLE_COUNT, samples = null) {
  const rng = mulberry32(1225);
  const B = createBuilder(n);
  const fallback = syntheticGreetingSamples();
  const main = samples && Array.isArray(samples.main) && samples.main.length ? samples.main : fallback.main;
  const sub = samples && Array.isArray(samples.sub) && samples.sub.length ? samples.sub : fallback.sub;

  // Main calligraphy: "Merry Christmas" sampled from the bundled font.
  for (const [nx, ny, a] of main) {
    const x = (nx - 0.5) * 2.36;
    const y = (0.5 - ny) * 0.755 + 0.09;
    const z = 0.03 + gauss(rng) * 0.036;
    const k = rng();
    let r, g, b;
    if (k < 0.18) { r = 0.82; g = 0.92; b = 1.0; }
    else if (k < 0.52) { r = 1.0; g = 0.93; b = 0.79; }
    else { r = 1.0; g = 0.80 + 0.07 * rng(); b = 0.50 + 0.12 * rng(); }
    // icy edges, warm centre
    const edge = Math.max(0, 1 - Math.min(nx, 1 - nx) / 0.24);
    r = lerp(r, 0.76, edge * 0.32); g = lerp(g, 0.90, edge * 0.2); b = lerp(b, 1.0, edge * 0.4);
    const size = 2.8 + 2.1 * rng() + (rng() < 0.065 ? 2.2 : 0);
    const alpha = 0.5 + 0.38 * rng() + 0.1 * a;
    B.add(x + gauss(rng) * 0.002, y + gauss(rng) * 0.002, z, r, g, b, size, clamp(alpha, 0, 0.98));
  }

  // Spaced-uppercase subtitle.
  for (const [nx, ny, a] of sub) {
    const x = (nx - 0.5) * 2.02;
    const y = (0.5 - ny) * 0.154 - 0.374;
    const z = -0.02 + gauss(rng) * 0.025;
    const warm = rng() < 0.38;
    B.add(x, y, z + gauss(rng) * 0.001, warm ? 1.0 : 0.72 + 0.1 * rng(), warm ? 0.88 : 0.86 + 0.06 * rng(), warm ? 0.68 : 1.0,
      2.2 + 1.5 * rng() + (rng() < 0.045 ? 1.2 : 0), 0.42 + 0.36 * rng() + 0.13 * a);
  }

  // Halo of free stardust around the words.
  let guard = 0;
  while (B.count < n && guard++ < 50000) {
    const ang = rng() * TAU, rr = Math.sqrt(rng());
    const x = Math.cos(ang) * rr * 1.46;
    const y = 0.04 + Math.sin(ang) * rr * 0.56;
    const inWords = Math.abs(x) < 1.14 && y > -0.43 && y < 0.44;
    if (inWords && rng() < 0.66) continue;
    const k = rng();
    let r, g, b;
    if (k < 0.55) { r = 0.36 + 0.18 * rng(); g = 0.72 + 0.12 * rng(); b = 1.0; }
    else if (k < 0.8) { r = 1.0; g = 0.82 + 0.08 * rng(); b = 0.58 + 0.12 * rng(); }
    else if (k < 0.92) { r = 1.0; g = 0.9; b = 0.76; }
    else { r = 0.84; g = 0.93; b = 1.0; }
    const z = (rng() * 2 - 1) * 0.14;
    B.add(x, y, z, r, g, b, 2.0 + 2.8 * rng() + (rng() < 0.065 ? 5.0 : 0), 0.12 + 0.36 * rng());
  }
  return B.f;
}

export function buildFormations({ count = PARTICLE_COUNT, samples = null } = {}) {
  return [
    { id: 'tree', ...buildTree(count) },
    { id: 'heart', ...buildHeart(count) },
    { id: 'snowflake', ...buildSnowflake(count) },
    { id: 'greeting', ...buildGreeting(count, samples) },
  ];
}
