// Aurora Wish — original generative music-box ambience and gesture sounds.
// Pure Web Audio synthesis; no audio files. Never throws to callers.

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const BEAT = 60 / 72;          // gentle 72 bpm
const STEP_DUR = BEAT / 2;     // eighth notes

// 16 bars in D major; original lullaby written for Aurora Wish.
const BARS = [
  { chord: [50, 57, 62, 66], notes: [74, null, 78, 81, 78, null, 76, 74] },       // D
  { chord: [47, 54, 59, 62], notes: [71, 74, 78, null, 76, 74, 71, null] },      // Bm
  { chord: [43, 50, 55, 59], notes: [79, 78, 74, null, 71, 74, 76, null] },      // G
  { chord: [45, 52, 57, 61], notes: [76, 74, 73, null, 69, null, 73, 76] },      // A
  { chord: [50, 57, 62, 66], notes: [74, 78, 81, 86, null, 81, 79, 78] },        // D
  { chord: [42, 49, 54, 57], notes: [78, 74, 73, 74, 78, null, 81, null] },      // F#m
  { chord: [43, 50, 55, 59], notes: [79, 76, 74, 71, 74, 76, 79, null] },        // G
  { chord: [45, 52, 57, 61], notes: [76, null, 74, 73, 69, 73, 76, 74] },        // A
  { chord: [47, 54, 59, 62], notes: [78, 74, 71, 74, 78, 79, 78, null] },        // Bm
  { chord: [43, 50, 55, 59], notes: [79, 78, 76, 74, 71, 74, 76, 79] },          // G
  { chord: [50, 57, 62, 66], notes: [81, 78, 74, 78, 81, null, 86, null] },      // D
  { chord: [45, 52, 57, 61], notes: [85, 81, 78, 76, 74, 73, 76, null] },        // A
  { chord: [43, 50, 55, 59], notes: [79, null, 74, 71, 74, 78, 79, 78] },        // G
  { chord: [45, 52, 57, 61], notes: [76, 73, 69, 73, 76, 78, 76, null] },        // A
  { chord: [50, 57, 62, 66], notes: [74, 78, 81, 86, 81, 78, 74, 78] },          // D
  { chord: [50, 57, 62, 66], notes: [81, 78, 74, 78, 74, null, 74, null] },      // D
];
const STEP_COUNT = BARS.length * 8;

export function createAudio() {
  let ctx = null;
  let master = null;
  let bus = null;
  let noiseBuffer = null;
  let timer = 0;
  let enabled = false;
  let disposed = false;
  let nextNoteTime = 0;
  let stepIndex = 0;

  const safe = (fn) => { try { fn(); } catch (_) { /* audio is an enhancement; never break the scene */ } };
  const running = () => !!(enabled && ctx && ctx.state === 'running');

  function buildImpulse() {
    const len = Math.floor(ctx.sampleRate * 2.6);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6) * (ch === 0 ? 1 : 0.9);
      }
    }
    return impulse;
  }

  function ensureContext() {
    if (disposed) return false;
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(master);
    // Generated stereo reverb send.
    const conv = ctx.createConvolver();
    conv.buffer = buildImpulse();
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    bus.connect(conv);
    conv.connect(wet);
    wet.connect(master);
    // Shared white-noise buffer for airy gestures.
    const len = Math.floor(ctx.sampleRate * 1.6);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const nd = noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.25 + white * 0.75;
      nd[i] = last;
    }
    return true;
  }

  function bell(midi, time, dur = 2.3, gain = 0.11) {
    if (!ctx || !bus) return;
    const f = midiToHz(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    const partials = [[1, 1, 'sine'], [2, 0.24, 'sine'], [3, 0.09, 'sine'], [4.02, 0.045, 'sine']];
    for (const [mul, amp, type] of partials) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = f * mul;
      osc.detune.value = (mul - 1) * 1.5;
      const og = ctx.createGain();
      og.gain.value = amp;
      osc.connect(og);
      og.connect(g);
      osc.start(time);
      osc.stop(time + dur + 0.06);
    }
    g.connect(bus);
  }

  function padChord(chord, time, dur) {
    if (!ctx || !bus) return;
    for (const midi of chord) {
      const f = midiToHz(midi);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.4;
      filter.frequency.setValueAtTime(520, time);
      filter.frequency.linearRampToValueAtTime(900, time + dur * 0.62);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(0.020, time + 1.1);
      g.gain.setValueAtTime(0.020, time + Math.max(1.2, dur - 0.4));
      g.gain.linearRampToValueAtTime(0.0001, time + dur + 1.3);
      for (const det of [-4, 4]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = f;
        osc.detune.value = det;
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 1.4);
      }
      filter.connect(g);
      g.connect(bus);
    }
  }

  function scheduleStep(step, time) {
    const barIdx = Math.floor(step / 8);
    const inBar = step % 8;
    const bar = BARS[barIdx];
    if (inBar === 0) padChord(bar.chord, time, BEAT * 4);
    const note = bar.notes[inBar];
    if (note != null) {
      const accent = inBar === 0 || inBar === 4 ? 1.16 : 1.0;
      bell(note, time, 2.25, 0.095 * accent);
    }
    // A whisper of high sparkle on the second half of every second bar.
    if (barIdx % 2 === 1 && inBar === 6) bell(98, time + 0.11, 1.3, 0.018);
  }

  function scheduleAhead() {
    if (!running()) return;
    const horizon = ctx.currentTime + 0.3;
    let guard = 0;
    while (nextNoteTime < horizon && guard++ < 8) {
      safe(() => scheduleStep(stepIndex, nextNoteTime));
      nextNoteTime += STEP_DUR;
      stepIndex = (stepIndex + 1) % STEP_COUNT;
    }
  }

  function startScheduler() {
    clearInterval(timer);
    nextNoteTime = ctx.currentTime + 0.14;
    stepIndex = 0;
    timer = setInterval(() => safe(scheduleAhead), 95);
    scheduleAhead();
  }

  function whoosh(time, gain = 0.07) {
    if (!ctx || !bus || !noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.85;
    bp.frequency.setValueAtTime(420, time);
    bp.frequency.exponentialRampToValueAtTime(1900, time + 0.3);
    bp.frequency.exponentialRampToValueAtTime(680, time + 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.95);
    src.connect(bp); bp.connect(g); g.connect(bus);
    src.start(time);
    src.stop(time + 1.0);
  }

  function thump(time) {
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, time);
    osc.frequency.exponentialRampToValueAtTime(52, time + 0.34);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.11, time + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.4);
    osc.connect(g); g.connect(bus);
    osc.start(time); osc.stop(time + 0.44);
    // Airy rising sweep under the thump.
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer; src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(340, time);
    bp.frequency.exponentialRampToValueAtTime(1500, time + 0.3);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, time);
    ng.gain.exponentialRampToValueAtTime(0.045, time + 0.24);
    ng.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
    src.connect(bp); bp.connect(ng); ng.connect(bus);
    src.start(time); src.stop(time + 0.38);
  }

  return {
    async setEnabled(on) {
      if (disposed) return false;
      on = !!on;
      if (!on) {
        enabled = false;
        clearInterval(timer); timer = 0;
        if (ctx && master) {
          const t = ctx.currentTime;
          safe(() => {
            master.gain.cancelScheduledValues(t);
            master.gain.setTargetAtTime(0, t, 0.11);
          });
          const c = ctx;
          setTimeout(() => { if (!enabled && c && c.state === 'running') c.suspend().catch(() => {}); }, 520);
        }
        return false;
      }
      try {
        if (!ensureContext()) { enabled = false; return false; }
        if (ctx.state !== 'running') {
          try {
            await Promise.race([
              ctx.resume().catch(() => {}),
              new Promise((resolve) => setTimeout(resolve, 450)),
            ]);
          } catch (_) { /* stay failed/disabled below */ }
        }
        // Report enabled only when sound can actually play; a suspended
        // context (autoplay policy, no device) must stay visibly off.
        if (ctx.state !== 'running') {
          enabled = false;
          clearInterval(timer); timer = 0;
          return false;
        }
        enabled = true;
        const t = ctx.currentTime;
        safe(() => {
          master.gain.cancelScheduledValues(t);
          master.gain.setTargetAtTime(0.58, t, 0.3);
        });
        startScheduler();
        return true;
      } catch (_) {
        enabled = false;
        return false;
      }
    },
    isEnabled() { return enabled; },
    getState() {
      return {
        enabled,
        contextState: ctx ? ctx.state : 'uninitialized',
        musicLoop: !!timer && enabled,
      };
    },
    gust() { if (!running()) return; safe(() => whoosh(ctx.currentTime + 0.01, 0.07)); },
    transform(stage = 'bloom') {
      if (!running()) return;
      safe(() => {
        const t = ctx.currentTime + 0.01;
        if (stage === 'gather') { thump(t); return; }
        const arp = [74, 78, 81, 86, 90, 93];
        arp.forEach((n, i) => bell(n, t + i * 0.072, 1.9, 0.085 - i * 0.005));
        whoosh(t, 0.035);
      });
    },
    glow(on) {
      if (!running() || !on) return;
      safe(() => {
        const t = ctx.currentTime + 0.01;
        [86, 90, 93].forEach((n, i) => bell(n, t + i * 0.075, 1.5, 0.026));
      });
    },
    formationSettled(index = 0) {
      if (!running()) return;
      const notes = [86, 81, 83, 88];
      safe(() => bell(notes[((index % 4) + 4) % 4], ctx.currentTime + 0.01, 2.5, 0.038));
    },
    dispose() {
      disposed = true; enabled = false;
      clearInterval(timer); timer = 0;
      if (ctx) { try { ctx.close(); } catch (_) { /* ignore */ } }
      ctx = null; master = null; bus = null; noiseBuffer = null;
    },
  };
}
