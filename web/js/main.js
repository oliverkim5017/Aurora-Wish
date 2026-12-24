// Aurora Wish — composition root: scene boot, UI, pointer/keyboard gestures,
// and (in later tasks) camera, sound, preview controller and wallpaper page.
import { createEngine } from './engine.js';
import { PARTICLE_COUNT, FORMATION_META, buildFormations, rasterizeTextSamples } from './formations.js';
import { WaveDetector } from './gestures.js';
import { HandsController, handLabelText, HAND_CONNECTIONS } from './hands.js';
import { createAudio } from './audio.js';

const FORM_NAMES = FORMATION_META.map((m) => m.id);
const FORM_LABELS = FORMATION_META.map((m) => m.label);
const FORM_ALIASES = { tree: 0, heart: 1, snowflake: 2, greeting: 3, wish: 3, 0: 0, 1: 1, 2: 2, 3: 3 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const $ = (sel) => document.querySelector(sel);
const els = {
  canvas: $('#scene'),
  intro: $('#intro'),
  enterBtn: $('#enterBtn'),
  handBtn: $('#handBtn'),
  musicCheck: $('#musicCheck'),
  introError: $('#introError'),
  toolbar: $('#toolbar'),
  pills: Array.from(document.querySelectorAll('.pill')),
  camBtn: $('#camBtn'),
  soundBtn: $('#soundBtn'),
  helpBtn: $('#helpBtn'),
  fsBtn: $('#fsBtn'),
  hint: $('#hint'),
  toast: $('#toast'),
  fallback: $('#fallback'),
  title: $('#title'),
  handPanel: $('#handPanel'),
  handVideo: $('#handVideo'),
  handCanvas: $('#handCanvas'),
  handLabel: $('#handLabel'),
  handHint: $('#handHint'),
  disconnectedBanner: $('#disconnectedBanner'),
};

function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function showFallback(err) {
  if (err) console.error(err);
  if (els.fallback) els.fallback.hidden = false;
  document.body.dataset.fallback = 'true';
  document.body.dataset.ready = 'true';
}

async function loadFonts() {
  try {
    await Promise.allSettled([
      document.fonts.load('400 300px "Great Vibes"'),
      document.fonts.load('500 54px "Cormorant Garamond"'),
    ]);
    await document.fonts.ready;
  } catch (_) { /* fall back to serif/cursive */ }
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode') || 'standalone';
  document.body.dataset.mode = mode;
  const rawFormation = (params.get('formation') || 'tree').toLowerCase();
  const initialIndex = FORM_ALIASES[rawFormation] ?? 0;
  const initialEntered = params.get('enter') === '1' || mode === 'wallpaper';
  const initialNoHint = params.get('hint') === '0';
  const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  let engine;
  let forms;
  try {
    await loadFonts();
    const mainSamples = rasterizeTextSamples({
      text: 'Merry Christmas',
      family: '"Great Vibes", "Segoe Script", "Brush Script MT", cursive',
      weight: 400,
      baseSize: 320,
      fitWidth: 1375,
      width: 1500,
      height: 500,
      target: 8200,
      threshold: 0.28,
      maxStep: 2.25,
      minStep: 0.80,
    }, mulberry32(9001));
    const subSamples = rasterizeTextSamples({
      text: 'A LITTLE MAGIC, JUST FOR YOU',
      family: '"Cormorant Garamond", "Palatino Linotype", Georgia, serif',
      weight: 500,
      baseSize: 64,
      fitWidth: 1210,
      width: 1400,
      height: 120,
      target: 1750,
      threshold: 0.30,
      letterSpacing: '7px',
      maxStep: 2.1,
      minStep: 0.80,
    }, mulberry32(9002));

    forms = buildFormations({ count: PARTICLE_COUNT, samples: { main: mainSamples, sub: subSamples } });
    engine = createEngine(els.canvas, forms, {
      initialFormation: initialIndex,
      reducedMotion,
      onContextLost: () => showFallback(new Error('WebGL context lost')),
    });
  } catch (err) {
    showFallback(err);
    return;
  }

  // ------------------------------------------------------ composition state
  let entered = false;
  let hintHidden = initialNoHint;
  let hintTimer = 0, toastTimer = 0, wheelLock = 0, lastGlowToast = -1e9;
  let audioBloomTimer = 0, audioSettleTimer = 0, lastGlowOn = false;
  let lastMoveX = null, lastMoveY = null;
  const glowSources = { mouse: false, space: false, camera: false, hostPointer: false, hostCommand: false };
  let lastPointerSource = null;
  const virtualPointer = { x: Math.round(window.innerWidth * 0.5), y: Math.round(window.innerHeight * 0.43) };
  const wave = new WaveDetector({ threshold: 0.16, windowMs: 340, cooldownMs: 1100, minSamples: 3 });
  const audioState = { enabled: false, contextState: 'uninitialized', musicLoop: false };
  const cameraState = { status: 'off', reason: null, ready: false, running: false, label: 'No hand', score: 0, frameCount: 0 };
  let skeletonFrames = 0;
  let hands = null;
  let audio = null;
  let pendingCameraEnter = false;

  const glowOn = () => Object.values(glowSources).some(Boolean);
  function syncGlow() {
    const on = glowOn();
    engine.setGlow(on);
    if (on !== lastGlowOn) {
      lastGlowOn = on;
      if (audio) audio.glow(on);
    }
  }

  function refreshAudioState() {
    if (audio) Object.assign(audioState, audio.getState());
    els.soundBtn.setAttribute('aria-pressed', String(audioState.enabled));
    els.soundBtn.title = audioState.enabled ? 'Mute sound (M)' : 'Sound (M)';
  }

  async function setAudioEnabled(want) {
    if (!audio) return false;
    let actual = false;
    try { actual = await audio.setEnabled(!!want); } catch (_) { actual = false; }
    refreshAudioState();
    if (!!want && !actual) showToast('Sound is unavailable right now');
    return actual;
  }

  function toggleSound() {
    if (!audio) return;
    setAudioEnabled(!audio.getState().enabled);
  }

  function cueFormationAudio(index) {
    if (!audio) return;
    audio.transform('gather');
    clearTimeout(audioBloomTimer);
    clearTimeout(audioSettleTimer);
    audioBloomTimer = setTimeout(() => { if (audio) audio.transform('bloom'); }, 320);
    audioSettleTimer = setTimeout(() => { if (audio) audio.formationSettled(index); }, 2100);
  }

  function applyFormationUI(index) {
    document.body.dataset.formation = FORM_NAMES[index];
    for (const pill of els.pills) {
      const active = Number(pill.dataset.formation) === index;
      pill.classList.toggle('active', active);
      pill.setAttribute('aria-pressed', String(active));
    }
  }

  function showToast(text, ms = 1700) {
    const star = document.createElement('span');
    star.className = 'star';
    star.textContent = '✦';
    const label = document.createElement('span');
    label.textContent = text;
    els.toast.replaceChildren(star, label);
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
  }

  function setHint(visible, autoHide = false) {
    hintHidden = !visible;
    els.hint.classList.toggle('hidden', !visible);
    els.helpBtn.setAttribute('aria-pressed', String(visible));
    clearTimeout(hintTimer);
    if (visible && autoHide) hintTimer = setTimeout(() => setHint(false), 11500);
  }

  function triggerGust(dir = 1, { toast = true } = {}) {
    engine.gust(dir);
    if (audio) audio.gust();
    if (toast) showToast('A gust of stardust');
  }

  function nextFormation(via = 'ui') {
    const next = engine.transform();
    applyFormationUI(next);
    cueFormationAudio(next);
    showToast(FORM_LABELS[next]);
    return next;
  }

  function goToFormation(index, via = 'pill') {
    index = ((index % 4) + 4) % 4;
    engine.setFormation(index);
    applyFormationUI(index);
    cueFormationAudio(index);
    showToast(FORM_LABELS[index]);
    return index;
  }

  function enterScene({ instant = false } = {}) {
    if (entered) return;
    entered = true;
    pendingCameraEnter = false;
    if (instant) document.body.classList.add('instant');
    els.enterBtn.blur();
    document.body.dataset.entered = 'true';
    virtualPointer.x = Math.round(window.innerWidth * 0.5);
    virtualPointer.y = Math.round(window.innerHeight * 0.43);
    if (initialNoHint) setHint(false);
    else setHint(true, true);
    updateCameraUI();
  }

  // --------------------------------------------------------------- hand camera
  function drawHandSkeleton(landmarks) {
    const canvas = els.handCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (!landmarks || !landmarks.length) return;
    const pts = landmarks.map((lm) => [(1 - lm.x) * w, lm.y * h]);
    ctx.save();
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(150, 220, 255, 0.84)';
    ctx.shadowColor = 'rgba(92, 171, 255, 0.6)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const A = pts[a], B = pts[b];
      if (!A || !B) continue;
      ctx.moveTo(A[0], A[1]);
      ctx.lineTo(B[0], B[1]);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(232, 247, 255, 0.94)';
    for (const [x, y] of pts) {
      ctx.beginPath();
      ctx.arc(x, y, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function updateCameraUI() {
    const active = cameraState.status === 'active';
    const busy = cameraState.status === 'starting';
    els.camBtn.setAttribute('aria-pressed', String(active || busy));
    els.handBtn.disabled = busy;
    const showPanel = active && entered && mode !== 'wallpaper';
    els.handPanel.hidden = !showPanel;
    if (showPanel) {
      els.handLabel.textContent = handLabelText(cameraState.label, cameraState.label !== 'None');
    }
  }

  function releaseCameraSources() {
    glowSources.camera = false;
    syncGlow();
    if (lastPointerSource === 'camera') {
      engine.pointerLeave();
      lastPointerSource = null;
    }
    drawHandSkeleton(null);
  }

  function onHandsStatus(next) {
    Object.assign(cameraState, next);
    if (next.status === 'unavailable') {
      releaseCameraSources();
      const reason = next.reason || 'Hand tracking is unavailable — mouse gestures still work.';
      if (pendingCameraEnter) {
        pendingCameraEnter = false;
        els.introError.textContent = reason;
      } else if (entered) {
        showToast(reason);
      }
    } else if (next.status === 'off') {
      releaseCameraSources();
    } else if (next.status === 'starting') {
      if (pendingCameraEnter) els.introError.textContent = 'Waking hand tracking…';
    } else if (next.status === 'active') {
      els.introError.textContent = '';
      if (pendingCameraEnter) {
        pendingCameraEnter = false;
        enterScene({ instant: false });
        setAudioEnabled(els.musicCheck.checked);
      } else if (entered) {
        showToast('Hand tracking active');
      }
    }
    updateCameraUI();
  }

  function onHandSignals(signals) {
    if (!signals) return;
    if (signals.pointerActive && signals.pointer) {
      engine.setPointer(signals.pointer.x * window.innerWidth, signals.pointer.y * window.innerHeight);
      lastPointerSource = 'camera';
    } else if (lastPointerSource === 'camera') {
      engine.pointerLeave();
      lastPointerSource = null;
    }
    if (glowSources.camera !== signals.glow) {
      glowSources.camera = signals.glow;
      syncGlow();
      if (signals.glow) {
        const now = performance.now();
        if (now - lastGlowToast > 4500) { lastGlowToast = now; showToast('Make a wish'); }
      }
    }
    if (signals.gust) triggerGust(1);
    if (signals.transform) nextFormation('gesture');
  }

  function onHandFrame({ landmarks, label, score }) {
    cameraState.label = landmarks ? label : 'None';
    cameraState.score = score || 0;
    if (hands) cameraState.frameCount = hands.getState().frameCount;
    skeletonFrames++;
    if (entered && cameraState.status === 'active') {
      drawHandSkeleton(landmarks);
      els.handLabel.textContent = handLabelText(label, !!landmarks);
    }
  }

  async function enableCameraForEntry() {
    if (!hands) return;
    els.handBtn.blur();
    els.introError.textContent = '';
    if (hands.getState().status === 'active') {
      enterScene({ instant: false });
      setAudioEnabled(els.musicCheck.checked);
      return;
    }
    pendingCameraEnter = true;
    els.introError.textContent = 'Waking hand tracking…';
    await hands.start();
  }

  function toggleCamera() {
    if (!hands) return;
    const st = hands.getState().status;
    if (st === 'active' || st === 'starting') {
      hands.stop();
    } else {
      pendingCameraEnter = false;
      els.introError.textContent = '';
      hands.start();
    }
  }

  function releaseLocalPointers() {
    glowSources.mouse = false;
    glowSources.space = false;
    syncGlow();
    engine.pointerLeave();
    wave.reset();
    lastMoveX = null; lastMoveY = null;
  }

  function isInteractive(target) {
    return !!(target && target.closest && target.closest('button, a, input, select, textarea, [role="button"], .toolbar, .intro, .hand-panel, .music-choice'));
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch (_) { /* fullscreen may be refused in embeds/headless */ }
  }

  // -------------------------------------------------------------- true events
  window.addEventListener('pointermove', (e) => {
    if (!entered) return;
    if (isInteractive(e.target)) {
      if (engine.getState().pointerActive) engine.pointerLeave();
      wave.reset();
      lastMoveX = null; lastMoveY = null;
      return;
    }
    const x = e.clientX, y = e.clientY;
    virtualPointer.x = x; virtualPointer.y = y;
    engine.setPointer(x, y);
    lastPointerSource = 'dom';
    if (lastMoveX !== null && e.pointerType !== 'touch' && !glowSources.space) {
      if (wave.push(x / Math.max(1, window.innerWidth), y / Math.max(1, window.innerHeight), performance.now())) {
        triggerGust(x >= lastMoveX ? 1 : -1);
      }
    }
    lastMoveX = x; lastMoveY = y;
  }, { passive: true });

  window.addEventListener('pointerdown', (e) => {
    if (!entered || e.button !== 0 || isInteractive(e.target)) return;
    e.preventDefault();
    const x = e.clientX, y = e.clientY;
    virtualPointer.x = x; virtualPointer.y = y;
    engine.setPointer(x, y);
    lastPointerSource = 'dom';
    glowSources.mouse = true;
    syncGlow();
    const now = performance.now();
    if (now - lastGlowToast > 4500) { lastGlowToast = now; showToast('Make a wish'); }
  });

  window.addEventListener('pointerup', () => {
    if (!glowSources.mouse) return;
    glowSources.mouse = false;
    syncGlow();
  });
  window.addEventListener('pointercancel', releaseLocalPointers);
  window.addEventListener('blur', releaseLocalPointers);
  window.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) releaseLocalPointers();
  });

  window.addEventListener('dblclick', (e) => {
    if (!entered || isInteractive(e.target)) return;
    e.preventDefault();
    nextFormation('dblclick');
  });

  window.addEventListener('wheel', (e) => {
    if (!entered || isInteractive(e.target)) return;
    e.preventDefault();
    const now = performance.now();
    if (now - wheelLock < 650) return;
    wheelLock = now;
    nextFormation('wheel');
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (!entered) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !isInteractive(document.activeElement)) {
        e.preventDefault();
        enterScene({ instant: false });
      }
      return;
    }
    const k = e.key;
    const interactive = isInteractive(e.target);
    if (k === ' ' || e.code === 'Space') {
      if (interactive) return;
      e.preventDefault();
      if (!glowSources.space) {
        glowSources.space = true;
        syncGlow();
        const now = performance.now();
        if (now - lastGlowToast > 4500) { lastGlowToast = now; showToast('Make a wish'); }
      }
      return;
    }
    if (k === 'h' || k === 'H') { e.preventDefault(); setHint(hintHidden); return; }
    if (k === 'f' || k === 'F') { e.preventDefault(); toggleFullscreen(); return; }
    if (k === 'Escape') {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      return;
    }
    if (interactive) return;
    if (k === 'g' || k === 'G') { triggerGust(1); return; }
    if (k === 'c' || k === 'C') { toggleCamera(); return; }
    if (k === 'm' || k === 'M') { toggleSound(); return; }
    if (k === 'n' || k === 'N' || k === 'x' || k === 'X') { nextFormation('key'); return; }
    if (k >= '1' && k <= '4') { goToFormation(Number(k) - 1, 'key'); return; }
    const dirs = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
      a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1],
      A: [-1, 0], D: [1, 0], W: [0, -1], S: [0, 1],
    };
    const dir = dirs[k];
    if (dir) {
      e.preventDefault();
      virtualPointer.x = clamp(virtualPointer.x + dir[0] * 28, 0, window.innerWidth);
      virtualPointer.y = clamp(virtualPointer.y + dir[1] * 28, 0, window.innerHeight);
      engine.setPointer(virtualPointer.x, virtualPointer.y);
      lastPointerSource = 'keyboard';
      wave.reset();
      lastMoveX = null; lastMoveY = null;
    }
  });

  window.addEventListener('keyup', (e) => {
    if ((e.key === ' ' || e.code === 'Space') && glowSources.space) {
      glowSources.space = false;
      syncGlow();
    }
  });

  els.enterBtn.addEventListener('click', async () => {
    enterScene({ instant: false });
    await setAudioEnabled(els.musicCheck.checked);
  });
  els.handBtn.addEventListener('click', enableCameraForEntry);
  els.camBtn.addEventListener('click', () => { toggleCamera(); els.camBtn.blur(); });
  els.soundBtn.addEventListener('click', () => { toggleSound(); els.soundBtn.blur(); });
  for (const pill of els.pills) {
    pill.addEventListener('click', () => {
      goToFormation(Number(pill.dataset.formation), 'pill');
      pill.blur();
    });
  }
  els.helpBtn.addEventListener('click', () => { setHint(hintHidden); els.helpBtn.blur(); });
  els.fsBtn.addEventListener('click', () => { toggleFullscreen(); els.fsBtn.blur(); });
  window.addEventListener('resize', () => engine.resize());

  if (mode === 'standalone') {
    hands = new HandsController({
      videoElement: els.handVideo,
      onStatus: onHandsStatus,
      onSignals: onHandSignals,
      onFrame: onHandFrame,
    });
    audio = createAudio();
    refreshAudioState();
  }

  // --------------------------------------------------------------- initial UI
  applyFormationUI(initialIndex);
  document.body.dataset.entered = 'false';
  if (initialNoHint) els.hint.classList.add('hidden');
  els.helpBtn.setAttribute('aria-pressed', String(!initialNoHint));
  if (initialEntered) enterScene({ instant: true });
  updateCameraUI();

  window.__engine = engine;
  window.__forms = forms;
  window.__aurora = {
    getState: () => {
      const s = engine.getState();
      return {
        ...s,
        mode,
        entered,
        hintHidden,
        formationLabel: FORM_LABELS[s.formationIndex],
        webgl: s.webgl || 'webgl2',
        reducedMotion,
        audio: audio ? { ...audioState, ...audio.getState() } : { ...audioState },
        camera: hands ? { ...cameraState, ...hands.getState() } : { ...cameraState },
        skeletonFrames,
      };
    },
    hideHint: () => setHint(false),
    showHint: () => setHint(true),
  };
  document.body.dataset.ready = 'true';
}

boot();
