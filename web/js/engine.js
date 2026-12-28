// Aurora Wish — WebGL2 particle engine (renderer + simulation).
// Ported from the approved visual prototype; UI and host messaging live in main.js.

const TAU = Math.PI * 2;
const GATHER_DUR = 0.30;
const TRAIL_MAX = 190;
const ORB_MAX = 8;
export const DRIFT_EPOCH_SECONDS = 28800;
export const DRIFT_FADE_SECONDS = 30;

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

function wrapPhase(radians) {
  const phase = radians % TAU;
  return phase < 0 ? phase + TAU : phase;
}

export function createShaderClock() {
  return {
    frame: 0,
    particleTwinkleA: 0,
    particleTwinkleB: 0,
    starTwinkleA: 0,
    starTwinkleB: 0,
    starPhase: 0,
    slowA: 0,
    slowB: 0,
    wave0A: 0,
    wave0B: 0,
    wave1A: 0,
    wave1B: 0,
    wave2A: 0,
    wave2B: 0,
    wave3: 0,
    driftTimeA: 0,
    driftTimeB: 0,
    driftBlend: 0,
  };
}

export function updateShaderClock(time, out) {
  out.frame = time - Math.floor(time);
  out.particleTwinkleA = wrapPhase(time * 0.65);
  out.particleTwinkleB = wrapPhase(time * 2.3);
  out.starTwinkleA = wrapPhase(time * 0.55);
  out.starTwinkleB = wrapPhase(time * 1.9);
  out.starPhase = wrapPhase(time * 0.37);
  out.slowA = wrapPhase(time * 0.20);
  out.slowB = wrapPhase(time * 0.16);
  out.wave0A = wrapPhase(time * 0.105);
  out.wave0B = wrapPhase(time * 0.145);
  out.wave1A = wrapPhase(time * 0.105 * 0.78);
  out.wave1B = wrapPhase(time * 0.145 * 0.78);
  out.wave2A = wrapPhase(time * 0.105 * 1.16);
  out.wave2B = wrapPhase(time * 0.145 * 1.16);
  out.wave3 = wrapPhase(time * 0.070);

  const k = Math.floor(time / DRIFT_EPOCH_SECONDS);
  const r = time - k * DRIFT_EPOCH_SECONDS;
  out.driftTimeA = k === 0 ? r : DRIFT_FADE_SECONDS + r;
  if (r >= DRIFT_EPOCH_SECONDS - DRIFT_FADE_SECONDS) {
    const b = r - (DRIFT_EPOCH_SECONDS - DRIFT_FADE_SECONDS);
    const x = b / DRIFT_FADE_SECONDS;
    out.driftTimeB = b;
    out.driftBlend = x * x * (3 - 2 * x);
  } else {
    out.driftTimeB = 0;
    out.driftBlend = 0;
  }
  return out;
}

// ---------------------------------------------------------------- shaders
const SKY_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
vUv = p;
gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uResolution;
uniform float uDriftTimeA;
uniform float uDriftTimeB;
uniform float uDriftBlend;
uniform float uGlow;
uniform float uGust;
uniform float uFlash;
uniform float uAspect;
uniform vec2 uTilt;
uniform vec2 uTwinkle;
uniform float uStarPhase;
uniform vec2 uSlow;
uniform vec2 uWaveA;
uniform vec2 uWaveB;
uniform vec2 uWaveC;
uniform float uWave3;
uniform float uFramePhase;

float hash12(vec2 p) {
vec3 p3 = fract(vec3(p.xyx) * 0.1031);
p3 += dot(p3, p3.yzx + 33.33);
return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
vec2 i = floor(p), f = fract(p);
vec2 u = f * f * (3.0 - 2.0 * f);
float a = hash12(i);
float b = hash12(i + vec2(1.0, 0.0));
float c = hash12(i + vec2(0.0, 1.0));
float d = hash12(i + vec2(1.0, 1.0));
return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
float v = 0.0, a = 0.5;
mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
for (int i = 0; i < 4; i++) {
  v += a * noise(p);
  p = rot * p * 2.03 + 11.7;
  a *= 0.5;
}
return v;
}
vec3 starLayer(vec2 p, float scale, float density, float seed, float sizeMul) {
vec2 gp = p * scale + seed * 7.3;
vec2 id = floor(gp);
vec2 f = fract(gp) - 0.5;
float h = hash12(id + seed + 3.1);
float h2 = hash12(id * 1.31 + seed + 17.0);
float h3 = hash12(id * 0.73 + seed + 41.0);
if (h3 > density) return vec3(0.0);
vec2 off = (vec2(h, h2) - 0.5) * 0.68;
float d = length(f - off);
float r = (0.035 + 0.055 * h2) * sizeMul;
float core = exp(-d * d / (r * r * 0.42));
float halo = exp(-d * d / (r * r * 2.8)) * 0.22;
// Fade the glow to zero at the cell edge so neighboring cells don't cut it into squares.
float edge = smoothstep(0.0, 0.14, 0.5 - abs(f.x)) * smoothstep(0.0, 0.14, 0.5 - abs(f.y));
float tw = 0.62 + 0.38 * sin(uTwinkle.x + h * uTwinkle.y + h2 * 37.0 + seed);
vec3 tint = mix(vec3(0.68, 0.82, 1.0), vec3(1.0, 0.85, 0.67), step(0.86, h2));
return tint * (core + halo) * edge * tw * (0.68 + 0.5 * h);
}
vec2 auroraDetail(float x, float seed, float speed, float driftTime) {
float curtain = fbm(vec2(x * 7.5 + driftTime * 0.14 * speed + seed, seed * 3.1 + driftTime * 0.035));
float fine = noise(vec2(x * 31.0 + driftTime * 0.25 * speed + seed * 2.0, seed * 5.0));
return vec2(curtain, fine);
}
float auroraBand(vec2 p, vec2 wavePhase, float sharedPhase, float y0, float thick, float amp, float seed, float speed) {
float x = p.x * 1.08 + seed * 2.7 + uTilt.x * 0.035 + uGust * 0.06;
float wave = amp * (0.58 * sin(x * 2.05 + wavePhase.x + seed * 1.9)
                  + 0.28 * sin(x * 3.83 - wavePhase.y + seed * 3.1)
                  + 0.14 * sin(x * 7.10 + sharedPhase + seed * 0.7));
float dy = p.y - (y0 + wave);
float body = smoothstep(-0.022, 0.018, dy) * exp(-max(dy, 0.0) / thick);
vec2 detail = auroraDetail(x, seed, speed, uDriftTimeA);
if (uDriftBlend > 0.0) {
detail = mix(detail, auroraDetail(x, seed, speed, uDriftTimeB), uDriftBlend);
}
float curtain = detail.x;
float fine = detail.y;
float rays = smoothstep(0.18, 0.82, curtain) * 0.82 + 0.18 + 0.16 * fine;
float hem = smoothstep(-0.04, 0.04, dy) * (1.0 - smoothstep(0.0, 0.045, dy));
return body * rays + hem * 0.18 * (0.4 + 0.6 * curtain);
}
vec3 auroraPalette(float x, float w1, float w2) {
vec3 c1 = vec3(0.08, 0.80, 0.70);
vec3 c2 = vec3(0.16, 0.52, 1.00);
vec3 c3 = vec3(0.52, 0.30, 0.96);
float k = smoothstep(-0.7, 0.7, x * 0.85 + w1 * 0.55);
vec3 c = mix(c1, c2, k);
return mix(c, c3, smoothstep(0.15, 0.95, x * 0.7 + w2 * 0.6));
}
void main() {
vec2 uv = vUv;
vec2 q = vec2((uv.x - 0.5) * uAspect, uv.y - 0.5);
float glow = uGlow;
float gust = uGust;

vec3 top = vec3(0.0035, 0.0070, 0.032);
vec3 upper = vec3(0.0080, 0.0240, 0.085);
vec3 midc = vec3(0.0180, 0.0620, 0.155);
vec3 low = vec3(0.0150, 0.0480, 0.125);
vec3 col = mix(top, upper, smoothstep(0.95, 0.55, uv.y));
col = mix(col, midc, smoothstep(0.64, 0.24, uv.y));
col = mix(col, low, smoothstep(0.26, 0.0, uv.y));

float dc = length(q * vec2(0.82, 1.06));
col += vec3(0.016, 0.050, 0.115) * exp(-dc * dc * 3.0) * (0.82 + 0.55 * glow + 0.35 * gust);
col += vec3(0.045, 0.020, 0.012) * exp(-dc * dc * 5.5) * glow * 0.34;

float band = exp(-pow((q.y - 0.035 - 0.34 * q.x) * 3.1, 2.0));
float n1 = fbm(vec2(q.x * 3.0 + 2.4, q.y * 7.5 + 1.2 + uDriftTimeA * 0.006));
if (uDriftBlend > 0.0) {
float n1New = fbm(vec2(q.x * 3.0 + 2.4, q.y * 7.5 + 1.2 + uDriftTimeB * 0.006));
n1 = mix(n1, n1New, uDriftBlend);
}
col += vec3(0.065, 0.115, 0.27) * band * smoothstep(0.30, 0.85, n1) * (0.42 + 0.25 * glow);

float starFade = smoothstep(-0.48, -0.08, q.y);
vec3 stars = vec3(0.0);
stars += starLayer(q, 24.0, 0.12, 3.1, 1.70) * 1.55;
stars += starLayer(q, 43.0, 0.18, 11.7, 1.15) * 1.05;
stars += starLayer(q, 73.0, 0.24, 27.3, 0.95) * 0.78;
stars += starLayer(q, 112.0, 0.26, 43.9, 0.85) * 0.50;
stars *= starFade * (0.82 + 0.18 * sin(uStarPhase + q.x * 7.0)) * (1.0 + 0.22 * glow);
col += stars;

float boost = 0.78 + 0.44 * glow + 0.36 * gust + uFlash * 0.35;
float a1 = auroraBand(q, uWaveA, uWave3, 0.195, 0.185, 0.058, 1.31, 1.00);
float a2 = auroraBand(q, uWaveB, uWave3, 0.295, 0.105, 0.036, 4.77, 0.78);
float a3 = auroraBand(q, uWaveC, uWave3, 0.085, 0.155, 0.050, 9.12, 1.16);
vec3 ac1 = auroraPalette(q.x * 1.1 + 0.22 * sin(uSlow.x + 0.6), 0.9, 0.25);
vec3 ac2 = auroraPalette(q.x * 0.9 - 0.6 + 0.25 * sin(uSlow.y), 0.5, 0.9);
vec3 ac3 = vec3(0.10, 0.76, 0.72) * 0.70 + vec3(0.18, 0.52, 1.0) * 0.30 * smoothstep(-0.8, 0.8, q.x);
col += a1 * ac1 * 0.50 * boost;
col += a2 * ac2 * 0.42 * boost;
col += a3 * ac3 * 0.30 * boost;
float cloud = fbm(vec2(q.x * 2.3 + uDriftTimeA * 0.20 * 0.3, q.y * 4.8 - 0.1));
if (uDriftBlend > 0.0) {
float cloudNew = fbm(vec2(q.x * 2.3 + uDriftTimeB * 0.20 * 0.3, q.y * 4.8 - 0.1));
cloud = mix(cloud, cloudNew, uDriftBlend);
}
col += vec3(0.06, 0.20, 0.34) * (cloud - 0.35) * 0.12 * smoothstep(-0.15, 0.45, q.y) * boost;

col += vec3(0.010, 0.028, 0.066) * smoothstep(-0.18, -0.5, q.y);

float vig = smoothstep(1.28, 0.42, length(q * vec2(0.86, 1.02)));
col *= 0.76 + 0.24 * vig;

float n = hash12(gl_FragCoord.xy + uFramePhase * 113.0) - 0.5;
col += n * 0.012;
outColor = vec4(max(col, 0.0), 1.0);
}`;

const PART_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aSize;
layout(location = 3) in float aAlpha;
layout(location = 4) in float aSeed;
uniform float uAspect;
uniform vec2 uResolution;
uniform vec2 uTwinkle;
uniform float uGlow;
out vec4 vColor;
void main() {
gl_Position = vec4(aPos.x / uAspect, aPos.y, 0.0, 1.0);
float depth = clamp(1.0 + aPos.z * 0.44, 0.55, 1.65);
float size = aSize * (uResolution.y / 1080.0) * depth * (1.0 + 0.14 * uGlow);
gl_PointSize = clamp(size, 1.0, 150.0);
float tw = 1.0 + 0.14 * sin(uTwinkle.x + aSeed * uTwinkle.y + aSeed * 41.0);
vec3 cool = aColor;
vec3 warm = cool * vec3(1.28, 1.02, 0.72) + vec3(0.060, 0.032, 0.004);
vec3 col = mix(cool, warm, clamp(uGlow * 0.68, 0.0, 1.0));
col *= 1.0 + 0.34 * uGlow;
vColor = vec4(col, clamp(aAlpha * tw, 0.0, 2.0));
}`;

const PART_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() {
vec2 d = gl_PointCoord - 0.5;
float r = length(d) * 2.0;
if (r > 1.0) discard;
float core = exp(-r * r * 8.0);
float halo = exp(-r * r * 2.8) * 0.26;
float falloff = 1.0 - smoothstep(0.78, 1.0, r);
float g = (core + halo) * falloff;
outColor = vec4(vColor.rgb * vColor.a * g, g * vColor.a);
}`;

const COMP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uBloom;
uniform float uFlash;
void main() {
vec3 sharp = texture(uTex, vUv).rgb;
vec3 b = vec3(0.0);
float wsum = 0.0;
for (int i = 0; i < 14; i++) {
  float a = float(i) * 2.39996323 + 0.7;
  float rad = 3.0 + 1.5 * sin(float(i) * 1.7);
  b += texture(uTex, vUv + vec2(cos(a), sin(a)) * rad * uTexel).rgb;
  wsum += 1.0;
  float rad2 = 11.0;
  b += texture(uTex, vUv + vec2(cos(a + 0.9), sin(a + 0.9)) * rad2 * uTexel).rgb * 0.55;
  wsum += 0.55;
}
b /= wsum;
vec3 col = sharp * 1.03 + b * uBloom * (1.35 + 0.35 * uFlash) + b * b * uBloom * 0.45;
outColor = vec4(col, 1.0);
}`;

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error('Shader compile failed: ' + log);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc, uniformNames) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs); gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error('Program link failed: ' + log);
  }
  const uniforms = {};
  for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(prog, name);
  return { prog, uniforms };
}

// ----------------------------------------------------------------- engine
export class AuroraEngine {
  constructor(canvas, forms, opts = {}) {
    this.canvas = canvas;
    this.forms = forms;
    this.N = forms[0].size.length;
    this.M = 820;
    this.CAP = this.N + this.M + TRAIL_MAX + ORB_MAX;
    this.qualityScale = 1;
    this.slowFrames = 0;
    this.onContextLost = typeof opts.onContextLost === 'function' ? opts.onContextLost : null;
    this.reduced = !!opts.reducedMotion;
    this.initialFormation = ((opts.initialFormation | 0) % 4 + 4) % 4;
    this.gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, powerPreference: 'high-performance',
    });
    if (!this.gl) throw new Error('WebGL2 is not available');
    this.cssW = 1; this.cssH = 1; this.dpr = 1; this.aspect = 1;
    this.rand = mulberry32(424242);
    this._initGL();
    this._initState();
    this._clock = createShaderClock();
    this.resize();
    this._loop = this._loop.bind(this);
    this.lastTs = null;
    this.rafId = requestAnimationFrame(this._loop);
  }

  _initGL() {
    const gl = this.gl;
    this.sky = createProgram(gl, SKY_VS, SKY_FS, [
      'uResolution', 'uGlow', 'uGust', 'uFlash', 'uAspect', 'uTilt',
      'uTwinkle', 'uStarPhase', 'uSlow', 'uWaveA', 'uWaveB', 'uWaveC', 'uWave3', 'uFramePhase',
      'uDriftTimeA', 'uDriftTimeB', 'uDriftBlend',
    ]);
    this.part = createProgram(gl, PART_VS, PART_FS, ['uAspect', 'uResolution', 'uTwinkle', 'uGlow']);
    this.comp = createProgram(gl, SKY_VS, COMP_FS, ['uTex', 'uTexel', 'uBloom', 'uFlash']);
    this.emptyVao = gl.createVertexArray();

    this.partVao = gl.createVertexArray();
    gl.bindVertexArray(this.partVao);
    this.partVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.CAP * 9 * 4, gl.DYNAMIC_DRAW);
    const stride = 9 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 28);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 32);
    gl.bindVertexArray(null);

    this.fbo = gl.createFramebuffer();
    this.fboTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    this.contextLost = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      console.error('WebGL context lost');
      if (this.onContextLost) this.onContextLost();
    });
  }

  _initState() {
    const N = this.N, M = this.M;
    const rng = mulberry32(20261224);
    this.px = new Float32Array(N); this.py = new Float32Array(N); this.pz = new Float32Array(N);
    this.vx = new Float32Array(N); this.vy = new Float32Array(N); this.vz = new Float32Array(N);
    this.seed = new Float32Array(N);
    this.stiff = new Float32Array(N); this.damp = new Float32Array(N);
    this.r = new Float32Array(N); this.g = new Float32Array(N); this.b = new Float32Array(N);
    this.a = new Float32Array(N); this.sz = new Float32Array(N);
    this.tr = new Float32Array(N); this.tg = new Float32Array(N); this.tb = new Float32Array(N);
    this.ta = new Float32Array(N); this.tsz = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const ang = rng() * TAU, rr = 0.10 + 0.52 * Math.sqrt(rng());
      this.px[i] = Math.cos(ang) * rr * 0.72;
      this.py[i] = 0.045 + Math.sin(ang) * rr * 0.68;
      this.pz[i] = (rng() * 2 - 1) * 0.30;
      this.vx[i] = -Math.sin(ang) * rr * 1.4;
      this.vy[i] = Math.cos(ang) * rr * 1.4;
      this.vz[i] = 0;
      this.seed[i] = rng();
      const k = 27 + rng() * 25;
      this.stiff[i] = k;
      this.damp[i] = 2 * 0.68 * Math.sqrt(k) * (0.93 + 0.15 * rng());
    }

    // ambient dust / bokeh
    this.ax = new Float32Array(M); this.ay = new Float32Array(M); this.az = new Float32Array(M);
    this.avx = new Float32Array(M); this.avy = new Float32Array(M);
    this.asize = new Float32Array(M); this.aalpha = new Float32Array(M); this.aseed = new Float32Array(M);
    this.ar = new Float32Array(M); this.ag = new Float32Array(M); this.ab = new Float32Array(M);
    this.abaseVx = new Float32Array(M); this.abaseVy = new Float32Array(M); this.abokeh = new Float32Array(M);
    for (let j = 0; j < M; j++) {
      const bokeh = rng() < 0.24;
      this.abokeh[j] = bokeh ? 1 : 0;
      this.ax[j] = (rng() * 2 - 1) * 2.6;
      this.ay[j] = rng() * 2.2 - 1.1;
      this.az[j] = (rng() * 2 - 1) * 0.7;
      this.aseed[j] = rng();
      const warm = rng() < 0.14;
      if (bokeh) {
        this.asize[j] = 9 + 26 * rng() * rng();
        this.aalpha[j] = 0.045 + 0.085 * rng();
        this.abaseVx[j] = (rng() - 0.5) * 0.020;
        this.abaseVy[j] = -(0.008 + 0.018 * rng());
        this.ar[j] = warm ? 1.0 : 0.52 + 0.22 * rng();
        this.ag[j] = warm ? 0.82 : 0.72 + 0.16 * rng();
        this.ab[j] = warm ? 0.64 : 1.0;
      } else {
        this.asize[j] = 2.0 + 3.2 * rng() * rng();
        this.aalpha[j] = 0.15 + 0.35 * rng();
        this.abaseVx[j] = (rng() - 0.5) * 0.050;
        this.abaseVy[j] = -(0.016 + 0.048 * rng());
        if (warm) { this.ar[j] = 1.0; this.ag[j] = 0.82 + 0.08 * rng(); this.ab[j] = 0.58 + 0.12 * rng(); }
        else if (rng() < 0.3) { this.ar[j] = 0.8; this.ag[j] = 0.92; this.ab[j] = 1.0; }
        else { this.ar[j] = 0.34 + 0.2 * rng(); this.ag[j] = 0.72 + 0.14 * rng(); this.ab[j] = 1.0; }
      }
    }

    // pointer comet trail
    this.trail = [];
    for (let i = 0; i < TRAIL_MAX; i++) {
      this.trail.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 3, r: 1, g: 0.9, b: 0.7, alpha: 0.6 });
    }
    this.trailCursor = 0;
    this.trailAcc = 0;

    this.pointer = {
      active: false, tx: 0, ty: 0, sx: 0, sy: 0, vx: 0, vy: 0, speed: 0,
      glowTarget: 0, glow: 0, tiltTarget: 0, tilt: 0, cssX: 0, cssY: 0,
    };
    this.gustStrength = 0; this.gustDir = 1; this.gustCount = 0; this.gustTime = 0;
    this.flash = 0;
    this.time = 0; this.frames = 0; this.fps = 60;
    this.transforms = 0;

    this.gathering = false; this.gatherTime = 0; this.pending = null;
    this.targetIndex = this.initialFormation; this.active = this.initialFormation;
    this.morphTime = 0;
    this._loadTargets(this.active, true);
    // initial bloom: star-dust cloud settles into the first sculpture
    for (let i = 0; i < N; i++) {
      const dx = this.px[i], dy = this.py[i] - 0.04;
      const a = Math.atan2(dy, dx) + (rng() - 0.5) * 1.6;
      const sp = 0.35 + rng() * 0.95;
      this.vx[i] += Math.cos(a) * sp - Math.sin(a) * sp * 0.35;
      this.vy[i] += Math.sin(a) * sp + Math.cos(a) * sp * 0.35;
      this.vz[i] += (rng() - 0.5) * 0.45;
    }
    this.buffer = new Float32Array(this.CAP * 9);
    this.particleCount = 0;
  }

  _loadTargets(index, copyToCurrent = false) {
    const f = this.forms[index];
    // split rgb target into r/g/b arrays
    for (let i = 0; i < this.N; i++) {
      const i3 = i * 3;
      this.tr[i] = f.col[i3]; this.tg[i] = f.col[i3 + 1]; this.tb[i] = f.col[i3 + 2];
    }
    this.ta.set(f.alpha); this.tsz.set(f.size);
    if (copyToCurrent) {
      this.r.set(this.tr); this.g.set(this.tg); this.b.set(this.tb);
      this.a.set(this.ta); this.sz.set(this.tsz);
    }
  }

  resize() {
    const cssW = Math.max(320, window.innerWidth), cssH = Math.max(240, window.innerHeight);
    const dprCap = (this.reduced ? 1.0 : 1.75) * this.qualityScale;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const w = Math.max(2, Math.round(cssW * dpr)), h = Math.max(2, Math.round(cssH * dpr));
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr;
    this.canvas.width = w; this.canvas.height = h;
    this.aspect = w / h;
    const gl = this.gl;
    gl.viewport(0, 0, w, h);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  setPointer(cssX, cssY) {
    const p = this.pointer;
    const wx = ((cssX / this.cssW) * 2 - 1) * this.aspect;
    const wy = 1 - (cssY / this.cssH) * 2;
    p.tx = wx; p.ty = wy; p.cssX = cssX; p.cssY = cssY;
    if (!p.active) {
      p.active = true; p.sx = wx; p.sy = wy; p.vx = 0; p.vy = 0;
    }
  }

  pointerLeave() {
    const p = this.pointer;
    p.active = false; p.vx = 0; p.vy = 0; p.speed = 0;
  }

  setGlow(on) { this.pointer.glowTarget = on ? 1 : 0; }

  requestFormation(index, opts = {}) {
    index = ((index % 4) + 4) % 4;
    if (opts.immediate) {
      this.gathering = false; this.pending = null;
      this.active = index; this.targetIndex = index;
      this._loadTargets(index);
      this._burstFromCenter(0.6, 1.25);
      this.morphTime = 0;
      return;
    }
    this.pending = index;
    this.targetIndex = index;
    if (!this.gathering) {
      this.gathering = true;
      this.gatherTime = 0;
      this.morphTime = 0;
    }
    this.transforms++;
  }

  transform() {
    const next = (this.targetIndex + 1) % 4;
    this.requestFormation(next);
    return next;
  }

  _burstFromCenter(minSp, maxSp) {
    const rng = this.rand;
    for (let i = 0; i < this.N; i++) {
      const dx = this.px[i], dy = this.py[i] - 0.045;
      const a = Math.atan2(dy, dx) + (rng() - 0.5) * 1.5;
      const sp = minSp + rng() * (maxSp - minSp);
      this.vx[i] += Math.cos(a) * sp - Math.sin(a) * sp * 0.35;
      this.vy[i] += Math.sin(a) * sp + Math.cos(a) * sp * 0.35;
      this.vz[i] += (rng() - 0.5) * 0.6;
    }
  }

  gust(dir = 1) {
    this.gustDir = dir >= 0 ? 1 : -1;
    this.gustStrength = Math.min(1.3, this.gustStrength + 0.95);
    this.gustCount++;
    this.gustTime = this.time;
    this.flash = Math.min(1, this.flash + 0.22);
  }

  _spawnTrail() {
    const p = this.pointer, rng = this.rand;
    const tr = this.trail[this.trailCursor];
    this.trailCursor = (this.trailCursor + 1) % TRAIL_MAX;
    const spread = 0.018 + 0.035 * rng();
    tr.active = true;
    tr.x = p.sx + gauss(rng) * spread;
    tr.y = p.sy + gauss(rng) * spread;
    tr.z = (rng() * 2 - 1) * 0.30;
    tr.vx = -p.vx * 0.12 + gauss(rng) * 0.075;
    tr.vy = -p.vy * 0.12 + gauss(rng) * 0.075 + 0.025;
    tr.life = 0.45 + rng() * 0.85;
    tr.maxLife = tr.life;
    tr.size = 3.0 + 4.2 * rng() + p.glow * 1.8 + (rng() < 0.08 ? 3.5 : 0);
    tr.alpha = 0.56 + 0.38 * rng();
    const k = rng();
    if (k < 0.52) { tr.r = 1.0; tr.g = 0.82 + 0.08 * rng(); tr.b = 0.55 + 0.14 * rng(); }
    else if (k < 0.78) { tr.r = 1.0; tr.g = 0.94; tr.b = 0.82; }
    else { tr.r = 0.62 + 0.15 * rng(); tr.g = 0.86; tr.b = 1.0; }
  }

  _update(dt) {
    const N = this.N, M = this.M, t = this.time;
    const p = this.pointer, bk = this.buffer;
    const reduced = this.reduced;

    this.flash = Math.max(0, this.flash - dt * 1.7);
    this.gustStrength *= Math.exp(-dt * 1.85);
    if (this.gustStrength < 0.001) this.gustStrength = 0;

    if (p.active) {
      const a = 1 - Math.exp(-dt * 14);
      const nx = p.sx + (p.tx - p.sx) * a, ny = p.sy + (p.ty - p.sy) * a;
      const ivx = (nx - p.sx) / Math.max(dt, 1e-4), ivy = (ny - p.sy) / Math.max(dt, 1e-4);
      p.vx += (clamp(ivx, -4, 4) - p.vx) * (1 - Math.exp(-dt * 10));
      p.vy += (clamp(ivy, -4, 4) - p.vy) * (1 - Math.exp(-dt * 10));
      p.sx = nx; p.sy = ny;
      p.speed = Math.hypot(p.vx, p.vy);
      p.tiltTarget = clamp(p.tx / Math.max(this.aspect * 0.5, 0.1), -1, 1);
    } else {
      p.vx *= Math.exp(-dt * 5); p.vy *= Math.exp(-dt * 5); p.speed *= Math.exp(-dt * 5);
      p.tiltTarget = 0;
    }
    p.tilt += (p.tiltTarget - p.tilt) * (1 - Math.exp(-dt * 2.6));
    p.glow += (p.glowTarget - p.glow) * (1 - Math.exp(-dt * (p.glowTarget > p.glow ? 5.0 : 2.8)));
    const glow = p.glow;

    // ---- pointer comet trail
    if (p.active) {
      const rate = 36 + glow * 62 + Math.min(p.speed, 3) * 18;
      this.trailAcc += rate * dt;
      let guard = 0;
      while (this.trailAcc >= 1 && guard++ < 6) { this.trailAcc -= 1; this._spawnTrail(); }
      if (this.trailAcc > 4) this.trailAcc = 0;
    } else {
      this.trailAcc = 0;
    }
    for (let j = 0; j < TRAIL_MAX; j++) {
      const tr = this.trail[j];
      if (!tr.active) continue;
      tr.life -= dt;
      if (tr.life <= 0) { tr.active = false; continue; }
      tr.x += tr.vx * dt; tr.y += tr.vy * dt;
      const drag = Math.exp(-dt * 1.6);
      tr.vx *= drag; tr.vy *= drag;
      tr.vy += 0.018 * dt;
    }

    // ---- ambient dust / bokeh
    const aspect = this.aspect, halfW = aspect * 0.5;
    const gather = this.gathering;
    const gS = this.gustStrength * this.gustDir;
    const gMag = this.gustStrength;
    const prx = p.sx, pry = p.sy, pvx = p.vx, pvy = p.vy, pActive = p.active;
    const bg = 1 - Math.exp(-dt * 0.34);
    for (let j = 0; j < M; j++) {
      const bokeh = this.abokeh[j] === 1;
      let x = this.ax[j], y = this.ay[j];
      let fx = 0, fy = 0;
      if (pActive) {
        const dx = x - prx, dy = y - pry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 0.25) {
          const d = Math.sqrt(d2) + 1e-4;
          const f = 1 - d / 0.5;
          const f2 = f * f * (bokeh ? 0.45 : 1);
          const sw = 18 + 38 * glow;
          fx += (-dy / d) * sw * f2 + pvx * 6.2 * f2 - (dx / d) * (2.0 + 9.0 * glow) * f2;
          fy += (dx / d) * sw * f2 + pvy * 6.2 * f2 - (dy / d) * (2.0 + 9.0 * glow) * f2;
        }
      }
      if (gMag > 0.001) {
        const gb = bokeh ? 0.45 : 1;
        fx += gS * 25 * gb * (0.72 + 0.28 * Math.sin(y * 4.2 + x * 2.0 - t * 5.5));
        fy += gMag * 5.5 * gb * Math.sin(x * 2.6 + t * 3.1 + y * 1.8);
      }
      if (gather) {
        const dx = -x, dy = 0.045 - y;
        const d = Math.hypot(dx, dy) + 1e-4;
        const f = Math.max(0, 1 - d / 1.0) * (bokeh ? 0.5 : 1);
        fx += ((dx / d) * 8 + (-dy / d) * 20) * f;
        fy += ((dy / d) * 8 + (dx / d) * 20) * f;
      }
      if (reduced) { fx *= 0.45; fy *= 0.45; }
      const vx = this.avx[j] = (this.avx[j] + fx * dt) * (1 - bg);
      const vy = this.avy[j] = (this.avy[j] + fy * dt) * (1 - bg);
      x += (this.abaseVx[j] + vx + 0.012 * Math.sin(t * 0.65 + this.aseed[j] * 41.0)) * dt;
      y += (this.abaseVy[j] + vy + 0.010 * Math.cos(t * 0.52 + this.aseed[j] * 33.0)) * dt;
      const pad = 0.16;
      if (x > halfW + pad) x -= aspect + pad * 2; else if (x < -halfW - pad) x += aspect + pad * 2;
      if (y < -1.14) y += 2.28; else if (y > 1.14) y -= 2.28;
      this.ax[j] = x; this.ay[j] = y;
    }

    // ---- sculpture particles
    const px = this.px, py = this.py, pz = this.pz, vx = this.vx, vy = this.vy, vz = this.vz;
    const r = this.r, g = this.g, b = this.b, a = this.a, sz = this.sz;
    const tr = this.tr, tg = this.tg, tb = this.tb, ta = this.ta, tsz = this.tsz;
    const cf = 1 - Math.exp(-dt * 3.6), af = 1 - Math.exp(-dt * 4.6);

    if (gather) {
      this.gatherTime += dt;
      const K = reduced ? 52 : 88, SW = reduced ? 14 : 42, KC = 5.5;
      for (let i = 0; i < N; i++) {
        const x = px[i], y = py[i], z = pz[i];
        const dx = -x, dy = 0.055 - y;
        let ax = dx * K + dy * SW - vx[i] * KC;
        let ay = dy * K * 1.06 - dx * SW - vy[i] * KC;
        let az = -z * 56 - vz[i] * 4.8;
        let nvx = vx[i] + ax * dt, nvy = vy[i] + ay * dt, nvz = vz[i] + az * dt;
        const sp2 = nvx * nvx + nvy * nvy + nvz * nvz;
        if (sp2 > 121) { const s = 11 / Math.sqrt(sp2); nvx *= s; nvy *= s; nvz *= s; }
        vx[i] = nvx; vy[i] = nvy; vz[i] = nvz;
        px[i] = x + nvx * dt; py[i] = y + nvy * dt; pz[i] = z + nvz * dt;
        r[i] += (tr[i] - r[i]) * cf; g[i] += (tg[i] - g[i]) * cf; b[i] += (tb[i] - b[i]) * cf;
        a[i] += (ta[i] - a[i]) * af; sz[i] += (tsz[i] - sz[i]) * cf;
      }
      if (this.gatherTime >= GATHER_DUR) this._releaseBloom();
    } else {
      this.morphTime += dt;
      const mode = this.active;
      const tilt = reduced ? 0 : p.tilt;
      const gs = reduced ? gS * 0.45 : gS;
      const gl = glow;
      let cY = 1, sY = 0, cZ = 1, sZ = 0, cA = 1, sA = 0, scale = 1, centerY = 0.04, bobY = 0, skew = 0, ripple = 0, treeMode = false, heartMode = false, flakeMode = false, greetMode = false, corrY = 0, corrZ = 0;
      if (mode === 0) {
        treeMode = true;
        const rotY = (reduced ? 0.10 : 0.24) * Math.sin(t * 0.27) + tilt * 0.28 + gs * 0.075;
        const sway = (reduced ? 0.004 : 0.011) * Math.sin(t * 0.70) + gs * 0.022;
        cY = Math.cos(rotY); sY = Math.sin(rotY); cZ = Math.cos(sway); sZ = Math.sin(sway);
        scale = 1 + 0.013 * gl; centerY = 0.04;
      } else if (mode === 1) {
        heartMode = true;
        const period = 1.12, ph = ((t % period) + period) % period;
        const b1 = Math.exp(-Math.pow((ph - 0.16) / 0.06, 2));
        const b2 = Math.exp(-Math.pow((ph - 0.40) / 0.075, 2));
        const beat = Math.min(1, b1 + 0.66 * b2);
        centerY = 0.035;
        scale = 1 + beat * (0.031 + 0.012 * gl) + 0.014 * gl;
        const rotY = (reduced ? 0.10 : 0.22) * Math.sin(t * 0.33) + tilt * 0.30 + gs * 0.06;
        cY = Math.cos(rotY); sY = Math.sin(rotY);
      } else if (mode === 2) {
        flakeMode = true;
        centerY = 0.035;
        const ang = t * (reduced ? 0.035 : 0.11) + tilt * 0.42 + gs * 0.045;
        cA = Math.cos(ang); sA = Math.sin(ang);
        scale = 1.05 + 0.028 * gl + 0.005 * Math.sin(t * 0.8);
      } else {
        greetMode = true;
        centerY = 0;
        bobY = (reduced ? 0.004 : 0.008) * Math.sin(t * 0.65);
        skew = tilt * 0.016;
        ripple = gs * 0.015;
        scale = 1 + 0.012 * gl;
      }

      const pr2 = 0.292 * 0.292;
      const swirlAmp = pActive ? (18 + 28 * gl) * (reduced ? 0.4 : 1) : 0;
      const pdx = pvx * 7.5 * (reduced ? 0.4 : 1), pdy = pvy * 7.5 * (reduced ? 0.4 : 1);
      const pull = (gl * 2.4 - 0.6) * (reduced ? 0.4 : 1);
      for (let i = 0; i < N; i++) {
        const bx = this.forms[mode].pos[i * 3], by = this.forms[mode].pos[i * 3 + 1], bz = this.forms[mode].pos[i * 3 + 2];
        let tx, ty, tz;
        if (treeMode) {
          const x1 = bx * cY + bz * sY, z1 = -bx * sY + bz * cY, y1 = by - centerY;
          tx = (x1 * cZ - y1 * sZ) * scale;
          ty = centerY + (x1 * sZ + y1 * cZ) * scale;
          tz = z1 * scale;
        } else if (heartMode) {
          const x1 = bx * cY + bz * sY, z1 = -bx * sY + bz * cY;
          tx = x1 * scale; ty = centerY + (by - centerY) * scale; tz = z1 * scale;
        } else if (flakeMode) {
          const xr = bx, yr = by - centerY;
          tx = (xr * cA - yr * sA) * scale;
          ty = centerY + (xr * sA + yr * cA) * scale;
          tz = bz * scale + 0.02;
        } else {
          const wob = ripple * Math.sin(by * 9.5 + t * 3.2);
          tx = (bx + wob + skew * by) * scale;
          ty = (by + bobY + 0.007 * tilt * bx) * scale + 0.01;
          tz = bz * scale;
        }
        const x = px[i], y = py[i], z = pz[i];
        const k = this.stiff[i], c = this.damp[i];
        let ax = k * (tx - x) - c * vx[i];
        let ay = k * (ty - y) - c * vy[i];
        let az = k * (tz - z) - c * vz[i] * 1.1;
        if (pActive) {
          const dx = x - prx, dy = y - pry;
          const d2 = dx * dx + dy * dy;
          if (d2 < pr2 && d2 > 1e-8) {
            const d = Math.sqrt(d2);
            const f = 1 - d / 0.292, f2 = f * f;
            ax += (-dy / d) * swirlAmp * f2 + pdx * f2 + (dx / d) * pull * f2;
            ay += (dx / d) * swirlAmp * f2 + pdy * f2 + (dy / d) * pull * f2;
          }
        }
        if (gs !== 0) {
          ax += gs * 20.0 * (0.72 + 0.28 * Math.sin(y * 5.2 - t * 7.0));
          ay += gs * 4.2 * Math.sin(x * 3.4 + t * 3.8);
        }
        let nvx = vx[i] + ax * dt, nvy = vy[i] + ay * dt, nvz = vz[i] + az * dt;
        const sp2 = nvx * nvx + nvy * nvy + nvz * nvz;
        if (sp2 > 144) { const sc = 12 / Math.sqrt(sp2); nvx *= sc; nvy *= sc; nvz *= sc; }
        vx[i] = nvx; vy[i] = nvy; vz[i] = nvz;
        px[i] = x + nvx * dt; py[i] = y + nvy * dt; pz[i] = z + nvz * dt;
        r[i] += (tr[i] - r[i]) * cf; g[i] += (tg[i] - g[i]) * cf; b[i] += (tb[i] - b[i]) * cf;
        a[i] += (ta[i] - a[i]) * af; sz[i] += (tsz[i] - sz[i]) * cf;
      }
    }

    // ---- pack GPU buffer: [x,y,z, r,g,b, size, alpha, seed]
    let off = 0;
    for (let i = 0; i < N; i++) {
      const o = i * 9;
      bk[o] = px[i]; bk[o + 1] = py[i]; bk[o + 2] = pz[i];
      bk[o + 3] = r[i]; bk[o + 4] = g[i]; bk[o + 5] = b[i];
      bk[o + 6] = sz[i]; bk[o + 7] = a[i]; bk[o + 8] = this.seed[i];
    }
    off = N * 9;
    for (let j = 0; j < M; j++) {
      const o = off + j * 9;
      bk[o] = this.ax[j]; bk[o + 1] = this.ay[j]; bk[o + 2] = this.az[j];
      bk[o + 3] = this.ar[j]; bk[o + 4] = this.ag[j]; bk[o + 5] = this.ab[j];
      bk[o + 6] = this.asize[j]; bk[o + 7] = this.aalpha[j] * (1 + 0.35 * glow); bk[o + 8] = this.aseed[j];
    }
    off += M * 9;
    for (let j = 0; j < TRAIL_MAX; j++) {
      const trl = this.trail[j];
      if (!trl.active) continue;
      const lf = Math.max(0, trl.life / trl.maxLife);
      const fade = Math.min(1, (trl.maxLife - trl.life) / 0.07 + 0.25) * Math.pow(lf, 0.72);
      bk[off] = trl.x; bk[off + 1] = trl.y; bk[off + 2] = trl.z;
      bk[off + 3] = trl.r; bk[off + 4] = trl.g; bk[off + 5] = trl.b;
      bk[off + 6] = trl.size * (0.75 + 0.25 * lf);
      bk[off + 7] = trl.alpha * fade * (1 + 0.35 * glow);
      bk[off + 8] = 0.37 + (j / TRAIL_MAX) * 0.6;
      off += 9;
    }
    if (pActive) {
      const z0 = 0.03;
      const orb = [
        [p.sx, p.sy, z0, 1.0, 0.985, 0.9, 8.8 * (1 + 0.12 * glow), 0.92],
        [p.sx, p.sy, z0, 1.0, 0.86, 0.62, 28 * (1 + 0.16 * glow), 0.56 + 0.18 * glow],
        [p.sx, p.sy, z0, 1.0, 0.68, 0.36, 92 * (1 + 0.20 * glow), 0.21 + 0.10 * glow],
        [p.sx, p.sy, 0.0, 0.26, 0.58, 1.0, 176 * (1 + 0.18 * glow), 0.10 + 0.05 * glow],
      ];
      for (let j = 0; j < orb.length; j++) {
        const o = orb[j];
        bk[off] = o[0]; bk[off + 1] = o[1]; bk[off + 2] = o[2];
        bk[off + 3] = o[3]; bk[off + 4] = o[4]; bk[off + 5] = o[5];
        bk[off + 6] = o[6]; bk[off + 7] = o[7]; bk[off + 8] = 0.13 + j * 0.19;
        off += 9;
      }
    }
    this.particleCount = off / 9;
  }

  _releaseBloom() {
    this.gathering = false;
    this.gatherTime = 0;
    this.active = this.pending ?? this.targetIndex;
    this.pending = null;
    this._loadTargets(this.active);
    this._burstFromCenter(0.55, 1.35);
    this.morphTime = 0;
    this.flash = Math.max(this.flash, 0.52);
  }

  _render() {
    const gl = this.gl;
    if (this.contextLost) return;
    const w = this.canvas.width, h = this.canvas.height;
    const p = this.pointer;
    const clock = updateShaderClock(this.time, this._clock);

    // 1) particles into offscreen RGBA8 buffer (additive)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.part.prog);
    gl.uniform1f(this.part.uniforms.uAspect, this.aspect);
    gl.uniform2f(this.part.uniforms.uResolution, w, h);
    gl.uniform2f(this.part.uniforms.uTwinkle, clock.particleTwinkleA, clock.particleTwinkleB);
    gl.uniform1f(this.part.uniforms.uGlow, p.glow);
    gl.bindVertexArray(this.partVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.buffer, 0, this.particleCount * 9);
    gl.drawArrays(gl.POINTS, 0, this.particleCount);
    gl.bindVertexArray(null);

    // 2) sky onto the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(this.sky.prog);
    gl.uniform2f(this.sky.uniforms.uResolution, w, h);
    gl.uniform1f(this.sky.uniforms.uGlow, p.glow);
    gl.uniform1f(this.sky.uniforms.uGust, Math.min(1, this.gustStrength));
    gl.uniform1f(this.sky.uniforms.uFlash, this.flash);
    gl.uniform1f(this.sky.uniforms.uAspect, this.aspect);
    gl.uniform2f(this.sky.uniforms.uTilt, p.tilt, 0);
    gl.uniform2f(this.sky.uniforms.uTwinkle, clock.starTwinkleA, clock.starTwinkleB);
    gl.uniform1f(this.sky.uniforms.uStarPhase, clock.starPhase);
    gl.uniform2f(this.sky.uniforms.uSlow, clock.slowA, clock.slowB);
    gl.uniform2f(this.sky.uniforms.uWaveA, clock.wave0A, clock.wave0B);
    gl.uniform2f(this.sky.uniforms.uWaveB, clock.wave1A, clock.wave1B);
    gl.uniform2f(this.sky.uniforms.uWaveC, clock.wave2A, clock.wave2B);
    gl.uniform1f(this.sky.uniforms.uWave3, clock.wave3);
    gl.uniform1f(this.sky.uniforms.uFramePhase, clock.frame);
    gl.uniform1f(this.sky.uniforms.uDriftTimeA, clock.driftTimeA);
    gl.uniform1f(this.sky.uniforms.uDriftTimeB, clock.driftTimeB);
    gl.uniform1f(this.sky.uniforms.uDriftBlend, clock.driftBlend);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 3) composite particles + soft bloom over the sky (additive)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.comp.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.uniform1i(this.comp.uniforms.uTex, 0);
    gl.uniform2f(this.comp.uniforms.uTexel, 1 / w, 1 / h);
    gl.uniform1f(this.comp.uniforms.uBloom, 0.62 + 0.15 * p.glow + 0.22 * Math.min(1, this.gustStrength) + 0.32 * this.flash);
    gl.uniform1f(this.comp.uniforms.uFlash, this.flash);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  _loop(ts) {
    this.rafId = requestAnimationFrame(this._loop);
    if (this.lastTs == null) this.lastTs = ts;
    let dt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.05) dt = 0.05;
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.06;
    if (this.fps < 40) this.slowFrames++; else this.slowFrames = 0;
    if (this.slowFrames > 90 && this.qualityScale > 0.55) {
      this.slowFrames = 0;
      this.qualityScale = Math.max(0.5, this.qualityScale - 0.25);
      this.resize();
    }
    this.time += dt;
    this.frames++;
    this._update(dt);
    this._render();
  }

  pointerDown() { this.setGlow(true); }

  pointerUp() { this.setGlow(false); }

  setFormation(index, opts = {}) {
    this.requestFormation(index, opts);
    return ((index % 4) + 4) % 4;
  }

  dispose() {
    cancelAnimationFrame(this.rafId);
    const gl = this.gl;
    try {
      if (this.fboTex) gl.deleteTexture(this.fboTex);
      if (this.fbo) gl.deleteFramebuffer(this.fbo);
      if (this.partVbo) gl.deleteBuffer(this.partVbo);
      if (this.partVao) gl.deleteVertexArray(this.partVao);
      if (this.emptyVao) gl.deleteVertexArray(this.emptyVao);
      for (const p of [this.sky, this.part, this.comp]) if (p && p.prog) gl.deleteProgram(p.prog);
    } catch (_) { /* context may already be gone */ }
  }

  getState() {
    const p = this.pointer;
    return {
      webgl: 'webgl2',
      formationIndex: this.targetIndex,
      activeFormation: this.active,
      formationName: this.forms[this.targetIndex].id,
      gathering: this.gathering,
      gatheringPending: this.pending,
      settled: !this.gathering && this.morphTime > 1.95,
      morphTime: this.morphTime,
      glow: p.glow,
      glowTarget: p.glowTarget,
      pointerActive: p.active,
      pointerX: p.cssX, pointerY: p.cssY,
      gustStrength: this.gustStrength,
      gustCount: this.gustCount,
      gustTime: this.gustTime,
      transforms: this.transforms,
      frames: this.frames,
      fps: this.fps,
      time: this.time,
      particleCount: this.particleCount,
      aspect: this.aspect,
      canvasWidth: this.canvas.width,
      canvasHeight: this.canvas.height,
      flash: this.flash,
    };
  }
}


export function createEngine(canvas, formations, options = {}) {
  return new AuroraEngine(canvas, formations, options);
}
