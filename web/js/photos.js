// Falling photo snowflakes: each host photo becomes a tiny drifting snowflake whose
// circular thumbnail enlarges and pauses while the pointer rests on it.

const ALLOWED_URL = /^(?:https:\/\/photos\.local\/|data:image\/)/;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Keep an open center inside the viewport; on viewports too small for the open
// snowflake fall back to a finite, centered-enough position instead of inverting.
function clampAxis(v, extent, half) {
  const lo = half + 8;
  const hi = extent - half - 8;
  if (hi < lo) return Math.max(half, extent - half);
  return clamp(v, lo, hi);
}

function safeCssUrl(url) {
  return 'url("' + url.replace(/"/g, '%22').replace(/\\/g, '%5C').replace(/[\r\n]/g, '') + '")';
}

export function createPhotoSnow({ layer, reducedMotion = false }) {
  const win = layer.ownerDocument.defaultView;
  let width = win.innerWidth || 0;
  let height = win.innerHeight || 0;
  let items = [];
  let hoveredId = null;
  let generation = 0;
  let raf = 0;
  let lastTime = 0;

  function openSize() {
    return Math.round(clamp(Math.min(width, height) * 0.28, 180, 260));
  }

  function renderPos(it) {
    it.el.style.transform = `translate3d(${it.x.toFixed(2)}px,${it.y.toFixed(2)}px,0)`;
  }

  function renderRot(it) {
    it.rotEl.style.transform = `rotate(${it.rot.toFixed(2)}deg)`;
  }

  function applySize(it) {
    const px = `${it.hovered ? it.open : it.base}px`;
    it.sizeEl.style.width = px;
    it.sizeEl.style.height = px;
    it.el.classList.toggle('photo-snowflake--open', it.hovered);
  }

  function tick(now) {
    raf = 0;
    const dt = lastTime ? Math.min(0.1, Math.max(0, (now - lastTime) / 1000)) : 0;
    lastTime = now;
    let falling = false;
    for (const it of items) {
      if (it.hovered) continue;
      falling = true;
      it.phase += it.swayFreq * dt;
      it.y += it.speed * dt;
      it.x = clamp(it.anchorX + Math.sin(it.phase) * it.swayAmp, 0, width);
      it.rot += it.rotSpeed * dt;
      if (it.y - it.base / 2 >= height) respawn(it);
      renderPos(it);
      renderRot(it);
    }
    if (falling) raf = win.requestAnimationFrame(tick);
    else lastTime = 0;
  }

  function ensureLoop() {
    if (reducedMotion || raf) return;
    if (!items.some((it) => !it.hovered)) return;
    lastTime = 0;
    raf = win.requestAnimationFrame(tick);
  }

  function respawn(it) {
    it.anchorX = rnd(it.base / 2, Math.max(it.base / 2, width - it.base / 2));
    it.phase = rnd(0, Math.PI * 2);
    it.y = -it.base / 2 - rnd(0, 16);
    it.speed = rnd(16, 38);
    it.swayAmp = rnd(6, 16);
    it.swayFreq = rnd(0.4, 0.9);
    it.rot = rnd(0, 360);
    it.rotSpeed = rnd(-16, 16);
    it.x = clamp(it.anchorX + Math.sin(it.phase) * it.swayAmp, 0, width);
    renderPos(it);
    renderRot(it);
  }

  function open(it) {
    hoveredId = it.id;
    it.hovered = true;
    it.rot = 0;
    renderRot(it);
    it.open = openSize();
    const half = it.open / 2;
    it.x = clampAxis(it.x, width, half);
    it.y = clampAxis(it.y, height, half);
    applySize(it);
    renderPos(it);
    ensureLoop();
  }

  function close(it) {
    it.hovered = false;
    if (hoveredId === it.id) hoveredId = null;
    // Resume the fall from the center where the snowflake was released instead of
    // snapping back to the pre-hover sway anchor.
    it.anchorX = clamp(it.x, 0, width);
    it.phase = 0;
    applySize(it);
    ensureLoop();
  }

  function clearPointer() {
    const cur = items.find((it) => it.hovered);
    if (cur) close(cur);
    hoveredId = null;
  }

  function setPointer(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      clearPointer();
      return;
    }
    if (hoveredId) {
      const cur = items.find((it) => it.hovered);
      if (cur && Math.hypot(x - cur.x, y - cur.y) <= cur.open / 2 + 4) return;
      if (cur) close(cur);
      hoveredId = null;
    }
    let best = null;
    let bestDist = Infinity;
    for (const it of items) {
      if (it.hovered) continue;
      const d = Math.hypot(x - it.x, y - it.y);
      if (d <= Math.max(it.base / 2 + 4, 12) && d < bestDist) {
        best = it;
        bestDist = d;
      }
    }
    if (best) open(best);
  }

  function spawn(desc, url, gen) {
    if (gen !== generation) return;
    const doc = layer.ownerDocument;
    const el = doc.createElement('div');
    el.className = 'photo-snowflake';
    el.dataset.photoId = desc.id;
    const rotEl = doc.createElement('div');
    rotEl.className = 'photo-snowflake__rot';
    const sizeEl = doc.createElement('div');
    sizeEl.className = 'photo-snowflake__size';
    const flake = doc.createElement('div');
    flake.className = 'photo-snowflake__flake';
    const photo = doc.createElement('div');
    photo.className = 'photo-snowflake__photo';
    photo.style.backgroundImage = safeCssUrl(url);
    sizeEl.append(flake, photo);
    rotEl.append(sizeEl);
    el.append(rotEl);
    layer.append(el);

    const base = Math.round(rnd(18, 26));
    const it = {
      id: desc.id, url, el, rotEl, sizeEl,
      base,
      open: openSize(),
      hovered: false,
      anchorX: rnd(base / 2, Math.max(base / 2, width - base / 2)),
      x: 0,
      y: 0,
      phase: rnd(0, Math.PI * 2),
      speed: rnd(16, 38),
      swayAmp: rnd(6, 16),
      swayFreq: rnd(0.4, 0.9),
      rot: rnd(0, 360),
      rotSpeed: rnd(-16, 16),
    };
    it.x = clamp(it.anchorX + Math.sin(it.phase) * it.swayAmp, 0, width);
    it.y = rnd(base / 2, Math.max(base / 2, height - base / 2));
    items.push(it);
    applySize(it);
    renderPos(it);
    renderRot(it);
    ensureLoop();
  }

  function setPhotos(list) {
    generation++;
    const gen = generation;
    clearPointer();
    for (const it of items) it.el.remove();
    items = [];
    hoveredId = null;
    if (!Array.isArray(list)) return;
    for (const desc of list) {
      if (!desc || typeof desc !== 'object') continue;
      if (typeof desc.id !== 'string' || !desc.id) continue;
      if (typeof desc.url !== 'string' || !ALLOWED_URL.test(desc.url)) continue;
      const img = new win.Image();
      img.onload = () => {
        if (gen !== generation) return;
        spawn(desc, desc.url, gen);
      };
      img.onerror = () => { /* skip photos that fail to load */ };
      img.src = desc.url;
    }
  }

  function resize() {
    width = win.innerWidth || 0;
    height = win.innerHeight || 0;
    const next = openSize();
    for (const it of items) {
      it.open = next;
      if (it.hovered) {
        const half = next / 2;
        it.x = clampAxis(it.x, width, half);
        it.y = clampAxis(it.y, height, half);
      } else {
        it.anchorX = clamp(it.anchorX, 0, width);
        it.x = clamp(it.anchorX + Math.sin(it.phase) * it.swayAmp, 0, width);
        it.y = clamp(it.y, 0, height);
      }
      applySize(it);
      renderPos(it);
    }
  }

  function getState() {
    return {
      count: items.length,
      hoveredId,
      items: items.map((it) => ({
        id: it.id,
        x: it.x,
        y: it.y,
        size: it.hovered ? it.open : it.base,
        openSize: it.open,
        hovered: it.hovered,
      })),
    };
  }

  return { setPhotos, setPointer, clearPointer, resize, getState };
}
