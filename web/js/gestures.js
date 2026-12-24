// Pure gesture trackers shared by the pointer and webcam paths.
// No DOM or MediaPipe imports: Node can test this module directly.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Detects one quick sideways excursion and rate-limits repeated gusts.
 */
export class WaveDetector {
  constructor({ threshold = 0.16, windowMs = 340, cooldownMs = 1100, minSamples = 3 } = {}) {
    this.threshold = threshold;
    this.windowMs = windowMs;
    this.cooldownMs = cooldownMs;
    this.minSamples = minSamples;
    this.samples = [];
    this.lastFire = -Infinity;
  }

  reset() {
    this.samples.length = 0;
  }

  push(x, _y, tMs) {
    const s = this.samples;
    s.push({ x, t: tMs });
    while (s.length && tMs - s[0].t > this.windowMs) s.shift();
    if (tMs - this.lastFire < this.cooldownMs) return false;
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
      this.lastFire = tMs;
      s.length = 0;
      return true;
    }
    return false;
  }
}

/**
 * Turns per-frame hand readings into semantic signals:
 *   { pointer, pointerActive, glow, gust, transform }
 * x mirroring matches a mirror-facing camera: moving your hand right moves the
 * pointer right.
 */
export class HandGestureState {
  constructor(options = {}) {
    this.opts = {
      scoreThreshold: 0.55,
      mirror: true,
      gain: 1.12,
      min: 0.02,
      max: 0.98,
      smoothTauMs: 45,
      palmStableMs: 180,
      palmReleaseMs: 180,
      handLossMs: 200,
      fistStableMs: 200,
      fistRearmMs: 250,
      ...options,
    };
    this.wave = new WaveDetector(
      options.wave || { threshold: 0.14, windowMs: 350, cooldownMs: 1100, minSamples: 3 },
    );
    this.reset();
  }

  reset() {
    this.sx = null;
    this.sy = null;
    this.lastT = null;
    this.glow = false;
    this.palmSince = null;
    this.palmAbsentSince = null;
    this.fistSince = null;
    this.fistArmed = true;
    this.fistAbsentSince = null;
    this.wave.reset();
  }

  /**
   * @param {{label:string, score:number, x:number, y:number, tMs:number}|null} reading
   * @param {number|null} [nowMs] optional timestamp for a null (hand lost) update
   */
  update(reading, nowMs = null) {
    const o = this.opts;
    const missing = reading == null || !Number.isFinite(reading.x) || !Number.isFinite(reading.y);
    let t;
    if (missing) {
      if (nowMs != null && Number.isFinite(nowMs)) t = nowMs;
      else if (reading && Number.isFinite(reading.tMs)) t = reading.tMs;
      else if (this.lastT != null) t = this.lastT + 33.333;
      else t = 0;
    } else {
      t = Number.isFinite(reading.tMs) ? reading.tMs : (this.lastT ?? 0) + 33.333;
    }
    const dt = this.lastT == null ? 0 : t - this.lastT;

    if (!missing) {
      let mx = o.mirror ? 1 - reading.x : reading.x;
      mx = 0.5 + (mx - 0.5) * o.gain;
      const tx = clamp(mx, o.min, o.max);
      const ty = clamp(reading.y, o.min, o.max);
      if (this.sx == null || dt <= 0 || !Number.isFinite(dt)) {
        this.sx = tx;
        this.sy = ty;
      } else {
        const a = 1 - Math.exp(-dt / o.smoothTauMs);
        this.sx += (tx - this.sx) * a;
        this.sy += (ty - this.sy) * a;
      }
      this.sx = clamp(this.sx, o.min, o.max);
      this.sy = clamp(this.sy, o.min, o.max);
    }
    if (this.lastT == null || t > this.lastT) this.lastT = t;

    const pose = missing
      ? 'None'
      : (reading.score >= o.scoreThreshold && typeof reading.label === 'string' ? reading.label : 'None');
    const palm = pose === 'Open_Palm';
    const fist = pose === 'Closed_Fist';

    const out = {
      pointer: missing ? null : { x: this.sx, y: this.sy },
      pointerActive: !missing,
      glow: false,
      gust: false,
      transform: false,
    };

    // Open palm -> sustained glow, with a short grace period.
    if (palm) {
      this.palmAbsentSince = null;
      if (!this.glow) {
        if (this.palmSince == null) this.palmSince = t;
        if (t - this.palmSince >= o.palmStableMs) this.glow = true;
      }
    } else {
      this.palmSince = null;
      if (this.glow) {
        if (this.palmAbsentSince == null) this.palmAbsentSince = t;
        const grace = missing ? o.handLossMs : o.palmReleaseMs;
        if (t - this.palmAbsentSince >= grace) this.glow = false;
      } else {
        this.palmAbsentSince = null;
      }
    }

    // Open-palm sideways sweep -> gust.
    if (palm && !missing && this.wave.push(this.sx, this.sy, t)) out.gust = true;

    // Closed fist -> one-shot transform per hold; re-arms only after release.
    if (fist) {
      this.fistAbsentSince = null;
      if (this.fistArmed) {
        if (this.fistSince == null) this.fistSince = t;
        if (t - this.fistSince >= o.fistStableMs) {
          out.transform = true;
          this.fistArmed = false;
          this.fistSince = null;
          this.fistAbsentSince = null;
        }
      }
    } else {
      this.fistSince = null;
      if (!this.fistArmed) {
        if (this.fistAbsentSince == null) this.fistAbsentSince = t;
        if (t - this.fistAbsentSince >= o.fistRearmMs) {
          this.fistArmed = true;
          this.fistAbsentSince = null;
        }
      } else {
        this.fistAbsentSince = null;
      }
    }

    out.glow = this.glow;
    return out;
  }
}
