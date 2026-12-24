// Local webcam hand tracking using vendored MediaPipe GestureRecognizer.
// All frames stay in this browser; only semantic signals and normalized
// landmarks leave this module.
import { FilesetResolver, GestureRecognizer } from '../vendor/mediapipe/vision_bundle.mjs';
import { HandGestureState } from './gestures.js';

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

const REASON_NO_CAMERA = 'No camera found on this PC — mouse gestures are ready.';
const REASON_NO_ACCESS = 'Camera access is not available here — mouse gestures are ready.';
const REASON_DENIED = 'Camera permission was denied — mouse gestures still work.';
const REASON_BUSY = 'The camera is busy in another app — mouse gestures still work.';
const REASON_MODEL = 'Hand tracking could not load — mouse gestures still work.';
const REASON_CAMERA = 'The camera could not be opened — mouse gestures still work.';

export class HandsController {
  constructor({ videoElement = null, onStatus = null, onSignals = null, onFrame = null } = {}) {
    this.ownsVideo = !videoElement;
    this.video = videoElement || document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.onStatus = onStatus;
    this.onSignals = onSignals;
    this.onFrame = onFrame;
    this.recognizer = null;
    this.modelPromise = null;
    this.stream = null;
    this.running = false;
    this.starting = false;
    this.attempt = 0;
    this.raf = 0;
    this.tracker = new HandGestureState();
    this.status = 'off';
    this.reason = null;
    this.label = 'No hand';
    this.score = 0;
    this.frameCount = 0;
    this.lastVideoTime = -1;
    this.lastInferenceTs = 0;
  }

  getState() {
    return {
      status: this.status,
      reason: this.reason,
      ready: !!this.recognizer,
      running: this.running,
      label: this.label,
      score: this.score,
      frameCount: this.frameCount,
    };
  }

  _setStatus(status, reason = null) {
    if (this.status === status && this.reason === reason) return;
    this.status = status;
    this.reason = reason;
    if (this.onStatus) this.onStatus(this.getState());
  }

  async hasVideoInput() {
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return false;
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.some((d) => d.kind === 'videoinput');
    } catch (_) {
      return false;
    }
  }

  isReady() {
    return !!this.recognizer;
  }

  async initModel() {
    if (this.recognizer) return;
    if (!this.modelPromise) {
      this.modelPromise = (async () => {
        const wasmRoot = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
        const modelPath = new URL('../vendor/mediapipe/gesture_recognizer.task', import.meta.url).href;
        const vision = await FilesetResolver.forVisionTasks(wasmRoot);
        const options = (delegate) => ({
          baseOptions: { modelAssetPath: modelPath, delegate },
          runningMode: 'VIDEO',
          numHands: 1,
        });
        let rec;
        try {
          rec = await GestureRecognizer.createFromOptions(vision, options('GPU'));
        } catch (_) {
          rec = await GestureRecognizer.createFromOptions(vision, options('CPU'));
        }
        this.recognizer = rec;
      })();
    }
    try {
      await this.modelPromise;
    } catch (err) {
      this.modelPromise = null;
      throw err;
    }
  }

  async start() {
    if (this.running) return true;
    if (this.starting) return false;
    // Every start attempt owns a monotonic token; stop() and newer starts
    // invalidate older attempts so a late model/getUserMedia resolution can
    // never attach a stale stream or overwrite the active one.
    const attempt = ++this.attempt;
    const stale = () => attempt !== this.attempt;
    this.starting = true;
    this._setStatus('starting', null);
    const fail = (reason) => {
      if (stale()) return false;
      this.starting = false;
      this.running = false;
      this._setStatus('unavailable', reason);
      return false;
    };

    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return fail(REASON_NO_ACCESS);
    }
    if (!(await this.hasVideoInput())) return fail(REASON_NO_CAMERA);
    if (stale()) return false;
    try {
      await this.initModel();
    } catch (_) {
      return fail(REASON_MODEL);
    }
    if (stale()) return false;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        audio: false,
      });
    } catch (err) {
      const name = err && err.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') return fail(REASON_DENIED);
      if (name === 'NotReadableError' || name === 'AbortError') return fail(REASON_BUSY);
      if (name === 'NotFoundError' || name === 'OverconstrainedError') return fail(REASON_NO_CAMERA);
      return fail(REASON_CAMERA);
    }

    // stop() or a newer start may have invalidated this attempt while awaiting.
    if (stale()) {
      for (const track of stream.getTracks()) track.stop();
      return false;
    }

    this.stream = stream;
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    try { await this.video.play(); } catch (_) { /* autoplay policies do not block muted inline video */ }
    if (stale()) {
      if (this.stream === stream) this.stream = null;
      if (this.video.srcObject === stream) this.video.srcObject = null;
      for (const track of stream.getTracks()) track.stop();
      return false;
    }

    this.tracker.reset();
    this.running = true;
    this.starting = false;
    this.lastVideoTime = -1;
    this.label = 'None';
    this.score = 0;
    this._setStatus('active', null);

    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      this._tick();
    };
    this.raf = requestAnimationFrame(loop);
    return true;
  }

  _tick() {
    const video = this.video;
    if (!this.running || !this.recognizer || !video || video.readyState < 2) return;
    if (video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime;
    const now = performance.now();
    if (now - this.lastInferenceTs < 12) return;
    this.lastInferenceTs = now;

    let result;
    try {
      result = this.recognizer.recognizeForVideo(video, now);
    } catch (_) {
      return;
    }
    const landmarks = result && result.landmarks && result.landmarks[0] ? result.landmarks[0] : null;
    const category = result && result.gestures && result.gestures[0] ? result.gestures[0][0] : null;
    const label = category && category.categoryName ? category.categoryName : 'None';
    const score = category && Number.isFinite(category.score) ? category.score : 0;

    let signals;
    if (landmarks && landmarks[8]) {
      this.label = label;
      this.score = score;
      signals = this.tracker.update({ label, score, x: landmarks[8].x, y: landmarks[8].y, tMs: now });
      if (this.onFrame) this.onFrame({ landmarks, label, score });
    } else {
      this.label = 'None';
      this.score = 0;
      signals = this.tracker.update({ label: 'None', score: 0, x: NaN, y: NaN, tMs: now }, now);
      if (this.onFrame) this.onFrame({ landmarks: null, label: 'None', score: 0 });
    }
    this.frameCount++;
    if (this.onSignals) this.onSignals(signals);
  }

  stop() {
    this.attempt++;
    this.starting = false;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    try { this.video.srcObject = null; } catch (_) { /* ignore */ }
    this.tracker.reset();
    this.label = 'No hand';
    this.score = 0;
    this._setStatus('off', null);
  }

  dispose() {
    this.stop();
    try { if (this.recognizer && this.recognizer.close) this.recognizer.close(); } catch (_) { /* ignore */ }
    this.recognizer = null;
    this.modelPromise = null;
    if (this.ownsVideo) {
      try { this.video.remove(); } catch (_) { /* ignore */ }
    }
  }
}

export function handLabelText(label, hasHand) {
  if (!hasHand) return 'No hand';
  const map = { Open_Palm: 'Open palm', Closed_Fist: 'Closed fist', Pointing_Up: 'Pointing up', Victory: 'Victory', ILoveYou: 'I love you', Thumb_Up: 'Thumb up', Thumb_Down: 'Thumb down', None: 'Hand detected' };
  return map[label] || String(label || 'Hand detected').replace(/_/g, ' ');
}

export { CONNECTIONS as HAND_CONNECTIONS };
