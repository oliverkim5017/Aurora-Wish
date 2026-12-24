# Aurora Wish — Interactive Particle Christmas Wallpaper Design

- **Status**: APPROVED (G1 passed 2026-12-24)
- **Date**: 2026-12-24
- **Author**: lead (product direction from the user)
- **Spec path**: `docs/superpowers/specs/2026-12-24-christmas-wallpaper-design.md`
- **Related plan**: `docs/superpowers/plans/2026-12-24-aurora-wish-wallpaper.md`, see `## 8. Plans`

## 1. Background and Problem

The user wants a Christmas gift in this previously empty folder: a Windows
wallpaper that reacts to their gestures. They chose:

1. **Hybrid control** — real hand gestures through a webcam when available,
   with mouse gestures as a fallback that works on this PC (which has no
   webcam).
2. **True behind-the-icons wallpaper** — the scene renders in the Windows
   desktop background layer, behind desktop icons, with normal desktop use
   intact.

After seeing an initial design, the user showed a 17.9-second phone recording
of a friend's project (`C:\Users\Administrator\Downloads\bd23585c3fd312a69b13d3d7265d3c9d.mp4`)
and confirmed that **this is the direction they want, only better**. In that
video a hand in front of a laptop triggers a dark-blue glowing particle scene:
particles burst into a blizzard, form a Christmas tree and a large heart, and
a script "Merry Christmas" with a small Chinese blessing line stays below;
aurora ribbons and a starry sky sit behind it. The video briefly shows an
unrelated bright window and has audio, but its exact gesture mapping is not
legible from sampled frames.

Without action the folder stays empty. Copying the friend's monochrome
particle demo would not satisfy "I want better." This design keeps the
recognizable core — **a magical blue particle Christmas card driven by hand
gestures** — and raises the bar in artwork, choreography, gesture depth,
typography, sound, and the fact that it becomes the real Windows wallpaper.

## 2. Goals / Non-Goals

### Goals

- An original, polished **"Aurora Wish"** experience: a living Christmas card
  of luminous particles in a deep sapphire night, with aurora curtains,
  twinkling stars, and refined ice-blue + champagne-gold typography.
- **Four particle formations** that visibly outdo the reference's tree/heart
  pair:
  1. **Tree** — a 3D tiered evergreen built from stardust with five spiraling
     light ribbons, a five-point star topper, warm gold ornaments, and a
     shimmering base.
  2. **Heart** — a layered 3D heart of nested ribbons and an orbiting
     stardust ring, beating with a double-pulse heartbeat.
  3. **Snowflake** — a six-fold crystalline snowflake with branched arms,
     dual-depth layers, and a slow spin.
  4. **Greeting** — particles that resolve into **"Merry Christmas"** in
     calligraphy, with **"A LITTLE MAGIC, JUST FOR YOU"** beneath it.
- **Expressive hybrid gestures**, mirrored by mouse/keyboard equivalents:
  - Move hand/cursor -> snow-spirit orb, comet trail, stardust swirls around
    it, subtle parallax/tilt in the sculpture.
  - Wave open hand / sweep cursor quickly -> **gust**: particles stream
    sideways, the sculpture ripples, aurora surges.
  - Hold open palm / hold left mouse button -> **glow**: warm gold bloom rises,
    star and ornaments flare, aurora brightens, particles lift toward the
    light.
  - Hold a closed fist / middle-click on the desktop (double-click in the
    preview window) -> **transform**: the sculpture gathers into a spinning
    vortex and blooms into the next formation, in the order Tree -> Heart ->
    Snowflake -> Greeting -> Tree.
- **Optional original sound**: a gentle generative music-box/pad ambience and
  gesture sounds synthesized with Web Audio (no third-party recordings). The
  wallpaper host starts silent; tray or preview sound controls enable it.
  The preview entry offers a checked-by-default "Play music" choice.
- **True desktop wallpaper**: the scene renders behind real Windows desktop
  icons on the primary display, with no taskbar button or Alt+Tab entry. A
  tray icon provides Open preview & controls, Next sculpture, Hand gestures
  (camera), Sound, and Exit.
- **Preview & Controls** window: a companion controller for the live
  wallpaper, with elegant onboarding, formation selector, shared camera and
  sound toggles, relayed hand-skeleton visual, help/fullscreen controls, and
  local preview pointer/keyboard interaction.
- **Graceful degradation**: without a camera (this PC), preview shows a clear
  message and mouse gestures work fully; if camera capture fails in wallpaper
  mode the scene silently remains interactive with the mouse. No runtime
  network access, no camera frame recording/upload.
- **One-folder, repeatable gift**: Start / Preview & Controls / Stop launchers
  plus documentation; clean stop restores the normal desktop; no registry or
  startup changes.

### Non-Goals

- No autostart-at-login, installer, Microsoft Store packaging, multiple
  monitors, or mobile/remote-camera streaming. Primary display only.
- No user accounts, telemetry, cloud storage, uploads, social sharing, or
  arbitrary user-supplied images/music.
- No general-purpose wallpaper engine, plugin system, or configuration UI
  beyond the listed controls.
- No auto-recovery after Explorer restart in v1; relaunching Start restores
  the wallpaper.
- No photo-realistic 3D renderer or external 3D engine; the look is a
  hand-tuned shader-and-particles illustration.
- Not a screensaver, static image, video loop, or screensaver preview.
- The friend's exact app, assets, UI, or audio are not copied.

## 3. Current State and Constraints

Reconnaissance on 2026-12-24 (verify again at execution; claims are not
binding over observed facts):

- `D:\2Code\Christmas` was empty at start (no Git repository, no existing
  code/assets). Only design notes exist so far.
- OS: Windows 10 Pro 22H2, build 19045.6466. Explorer shell is running.
- Display/GPU: primary display 1920x1080, NVIDIA GTX 1660 SUPER.
- **No webcam is detected** (`Get-PnpDevice -Class Camera,Image -Status OK`
  returned nothing). Physical live-hand capture cannot be hardware-verified
  here; fake-device pipeline tests and pure state-machine tests cover the
  software path. Mouse control is the guaranteed fallback on this PC.
- Installed tooling: .NET SDK 8.0.428 (`Microsoft.WindowsDesktop.App` 8.0.34
  present), Node 22.17.0, Python 3.14.5, Chrome and Edge 159.
- Microsoft Edge WebView2 Runtime 159 is installed at
  `C:\Program Files (x86)\Microsoft\EdgeWebView\Application`.
- Build-time network works: npm registry (`@mediapipe/tasks-vision` 1.5.0),
  NuGet (`Microsoft.Web.WebView2`), and the MediaPipe model host responded.
  Runtime must use only vendored/local assets.
- Fonts are not yet bundled. Plan is to download OFL-licensed `Great Vibes`
  and `Cormorant Garamond` woff2 files plus licenses during build; fallbacks
  are Windows serif/cursive fonts.
- Lively Wallpaper is not installed and is not required by the chosen
  approach.
- Reference video: vertical 720x1280, 30 fps, about 17.9 s. Observed frames:
  dark-blue particle blizzard, glowing particle Christmas tree with spiral
  ribbon, large particle heart outline, cursive "Merry Christmas" with a
  small Chinese line, snow-pine horizon, aurora, and a small blue robot icon.
  It is inspiration for direction only.

### 3.1 Decisions vs claims

- **Decisions** (binding once approved): the Aurora Wish concept and its four
  formations, the four gesture semantics and mouse/keyboard equivalents, the
  WebGL2 particle engine with shader sky and soft bloom, optional original
  synthesized sound with the stated defaults, the bundled Windows host
  architecture, local-only runtime, and acceptance criteria in section 6.
- **Claims** (to verify during execution): installed runtime/SDK versions,
  package versions, exact WorkerW/Progman topology on this Windows build,
  MediaPipe/npm/font availability, WebGL2 support in the host/WebView2 and
  headless browser, and camera absence. A contradicted claim is a doc defect
  to record and rule on with evidence, not a reason to silently change intent.

## 4. Approach

### 4.1 Chosen Approach

**Bundled desktop host + GPU particle web experience.**

#### A. Desktop host (`host/`, C# .NET 8 WinForms + WebView2)

- Published to `app/` as a self-contained Windows x64 single-file executable
  (fallback to framework-dependent only if single-file publishing is blocked
  by evidence; then record the ruling).
- Creates a borderless, non-activating tool-window WinForms host with a
  WebView2 control filling the primary display.
- Loads the local `web/` folder through WebView2 virtual host mapping at
  `https://christmas.local/index.html?mode=wallpaper` (secure origin for
  `getUserMedia`; no HTTP server process needed).
- Finds the desktop wallpaper layer by sending `0x052C` to `Progman` and
  reparenting the host HWND behind icons (`WorkerW` sibling on classic
  Windows 10; raised-desktop fallback under `Progman` beneath
  `SHELLDLL_DefView`). Window styles: no border, no taskbar button, no
  Alt+Tab entry, no activation. Primary monitor bounds only.
- WebView2 environment options include
  `--autoplay-policy=no-user-gesture-required` so the tray-enabled sound can
  start while the wallpaper is unfocused. `PermissionRequested` grants only
  `VideoCapture` to the `https://christmas.local` origin; every other
  permission and origin is denied. Context menus, downloads, new windows,
  devtools, and zoom are disabled in the wallpaper control. Preview allows
  normal page keyboard/pointer use but still only camera permission for the
  local origin.
- Tray icon (`NotifyIcon`) menu:
  - **Open preview & controls**
  - **Next sculpture** (sends `transform`)
  - **Hand gestures (camera)** (checkable; sends `setCamera`)
  - **Sound** (checkable, default off; sends `setSound`)
  - **Exit** (clean shutdown)
- **One process model.** The single host process always owns the wallpaper,
  tray, canonical settings/formation state, and the page that captures camera
  and plays audio. A default launch starts that host (or, if one exists,
  signals it to open its preview window). `--preview` starts the host if none
  is running and opens its companion preview window; if a host is already
  running it signals that host to open/focus preview. `--stop` signals the
  host to exit. Closing the preview window closes only that window; the host,
  tray, and wallpaper keep running until tray Exit or `--stop`. There is no
  preview-only process and no promotion between modes.
- **Preview is the companion controller for the live wallpaper**, not an
  independent demo. It is a normal WinForms window titled "Aurora Wish —
  Preview & Controls" containing WebView2 at
  `https://christmas.local/index.html?mode=preview`, centered at ~1280x800.
  Formation selection, next, camera toggle, sound toggle, and preview-canvas
  gust/glow actions are sent to the host, applied to the live wallpaper page,
  and reflected in the preview; state comes back from the host so both stay
  in sync. Camera capture and audio synthesis run **only in the wallpaper
  page** to avoid duplicate camera opens or double music. While preview is
  open, the wallpaper page relays compact hand landmarks (~30 Hz) through the
  host and the preview draws a mirrored glass hand-skeleton visual with a
  gesture label (no second webcam stream). Pointer hover/trail stays local to
  the preview canvas; wheel/keyboard/double-click on the canvas that change
  formation, glow, or gust are forwarded as commands. Tracker state is
  requested when preview opens and cleared when it closes.
- **Wallpaper pointer forwarding:** a ~60 Hz UI timer polls `GetCursorPos`
  plus the left and middle mouse buttons. It forwards only when
  `WindowFromPoint` resolves to the desktop shell (`Progman` or `WorkerW`),
  i.e. not over the taskbar or another app window. It never installs hooks
  and never suppresses or injects input. Sent messages: pointer move, left
  button down/up (glow), transform on a **middle-button press edge**, and
  pointer leave. Desktop transform deliberately does not use left
  double-click, so double-clicking a desktop icon stays purely native and
  never advances the sculpture. Webcam gestures, including fist-to-transform,
  continue through the wallpaper page's tracker regardless of focus.
- Diagnostics: append lifecycle/error/status lines to `.cache/logs/host.log`
  (no pointer coordinates, images, landmarks, or camera data) and refresh
  `.cache/status.json` about every second with
  `{pid, attached, parentClass, pointerEvents, transforms, formation, camera,
  cameraReason, sound, previewOpen}` for verification and troubleshooting.
- On startup, show one short tray balloon identifying Aurora Wish and noting
  that double-clicking the tray icon opens Preview & Controls.
- Missing WebView2 Runtime or failed initialization: message box naming the
  prerequisite, log entry, non-zero exit. Desktop-attach failure: log and
  show a message box with a clear next step (run Preview; exit), never leave
  an invisible process.
- Exit: stop timer, dispose WebView2 and form, hide tray icon, release named
  objects. No registry writes, no Startup shortcut, no permanent wallpaper
  set.

#### B. Visual experience (`web/`, ES modules + WebGL2 + HTML/CSS)

**Art direction.** Midnight-sapphire starfield with flowing teal, cyan, and
violet aurora curtains; luminous ice-blue and white stardust sculptures with
restrained champagne-gold, rose-violet, and warm-white accents. Cinematic
vignette, soft bloom, crisp layered typography. The reference's monochrome
blue screen is the starting point, not the ceiling.

**Background (fragment shader, full screen).**
- Vertical/radial gradient from near-black indigo at the top through deep
  sapphire to a faint teal horizon glow.
- Animated aurora curtains: 3 bands with warped vertical ray structure, soft
  top fade and brighter lower edge; color ramps between mint-teal, ice-cyan,
  and violet. Brightness and speed rise with gesture glow/gust and decay back.
- Procedural twinkling star field (multi-layer hashed grid + hashed color
  variation), plus a faint mist/nebula noise. Not a static background image.
- A CSS radial vignette and subtle bottom gradient keep the title legible and
  frame the sculpture.

**Particles (WebGL2, additive).**
- Roughly 10,000-12,000 sculpture particles plus ~900 ambient snow/dust
  particles, with counts tuned to hold 60 fps at 1920x1080 on the GTX 1660
  SUPER (exact count recorded in the plan's implementation notes; adaptive
  quality may lower DPR/drawn count if frame time stays poor).
- Each particle has position, velocity, target, seed, stiffness, color, and
  size. CPU simulation computes per-frame positions; GPU renders soft radial
  glow sprites with additive blending. Depth is expressed through 3D target
  coordinates (z affects size/brightness slightly) and perspective transforms.
- Ambient particles drift, twinkle, and wrap around the screen; a subset are
  larger, softer foreground bokeh flakes. Near the pointer they spiral and
  streak; in glow they lean toward the light; in a gust they accelerate
  sideways with a decaying wave.
- Pointer snow-spirit: a warm-white core with an ice-blue halo and a comet
  trail of short-lived sparkles. Subtle scene tilt/formation rotation follows
  the pointer's horizontal position.
- Post-process: render particles to an offscreen texture then composite onto
  the sky with a soft multi-tap bloom plus the sharp layer. This gives dense
  clusters a believable luminous halo without post-processing dependencies.
- If WebGL2 is unavailable, show a styled DOM fallback message (sky gradient,
  title, explanation) and log it; do not crash.

**Formations.** All target generation is deterministic and built in a
canonical 16:9 world space (x about -1.6..1.6, y about -0.9..0.9), scaled to
fit narrower viewports; particles are assigned per formation so every
formation uses the full cast.

1. **Tree** — about 5,500 particles:
   - Tiered conical evergreen volume with 6-7 bough layers (sawtooth radius
     modulation), denser toward outer branches, plus a slim luminous trunk.
   - Five helical starlight ribbons wrapping the cone, with brighter heads and
     traveling shimmer along each ribbon.
   - A five-point star topper (~0.24 units wide) with dense glowing core and
     extended points; ~120 warm-gold/champagne ornaments sprinkled near branch
     tips; elliptical ground stardust ring beneath.
   - Gentle Y-axis sway/rotation and pointer tilt; tree tips read clearly as a
     Christmas tree even in a still screenshot.
2. **Heart** — a 3D layered heart:
   - Parametric heart curve (classic 16 sin^3 t, 13 cos t - 5 cos 2t - 2 cos 3t
     - cos 4t) sampled into a thick outer particle ribbon with z depth.
   - Nested inner ribbons at smaller scales and offset z values create a
     wireframe-sculpture look with an airy interior glow.
   - A tilted elliptical orbit ring of fine stardust circles the heart, with a
     few warm-gold and rose-gold sparkles. Ice-blue outer ribbons grade to
     violet/rose near the center.
   - Double-beat pulse (about 1.1 s cycle, two soft scale bumps) plus gentle
     rocking; glow amplifies the pulse and warmth.
3. **Snowflake** — a crystalline six-fold star:
   - Six main arms at 60-degree spacing with a dense central shaft, a
     hexagonal core, and chevron side branches at three radii; secondary thin
     layer rotated 30 degrees at different z depth for parallax.
   - Ice-white/cyan with occasional violet and gold glints; slow continuous
     rotation in plane, pointer tilt, twinkling tips.
4. **Greeting** — particle typography:
   - "Merry Christmas" in Great Vibes (calligraphy) is rasterized to an
     offscreen canvas, sampled to ~7,000 particle targets, and mapped across
     the central sky. Colors flow ivory -> champagne-gold with ice-blue
     glints and slight z-depth.
   - "A LITTLE MAGIC, JUST FOR YOU" in spaced uppercase Cormorant Garamond is
     sampled to ~1,300 particles below; remaining particles form a halo of
     drifting sparkles.
   - The HTML title fades out while this formation is active so the text is
     not duplicated; it returns for the other formations.

**Transformation choreography (fist / middle-click; double-click in preview;
Next sculpture).**
- Target cycle: Tree -> Heart -> Snowflake -> Greeting -> Tree. Direct
  selection (preview) allows any formation.
- On trigger, if not already gathering: enter **gather** for ~0.30 s. All
  sculpture particles are pulled toward a central vortex with tangential
  swirl; ambient particles accelerate inward; bloom briefly intensifies.
- Then switch targets to the next formation and enter **bloom**: particles
  receive an outward radial burst and spring toward their new targets with
  varied stiffness, while colors/sizes crossfade to the new palette. Settled
  within roughly 1.2-1.8 s. Re-triggering during gather/bloom is accepted and
  restarts from current positions.
- A gust during any phase perturbs particles; springs return them to shape.

**Gust and glow.**
- Gust adds a decaying horizontal wind field (wave-shaped in y) to all
  particles, boosts aurora speed/brightness, tilts formation rotation, and
  spawns bright streak particles. Scene-level cooldown ~1.1 s.
- Glow is a smoothed 0..1 state. It raises particle brightness/size, shifts
  highlights toward warm gold, intensifies star/ornaments/aurora, makes the
  pointer halo and sparkle aura more active, and slightly lifts formation
  particles. Releasing palm/button smoothly decays it.
- Reduced-motion preference: lower particle draw count/DPR, slower aurora,
  weaker gust/transform displacement, no large camera-like shake; semantic
  feedback (glow, toast, formation change) remains.

**Typography and UI.**
- Bundle `Great Vibes` (script) and `Cormorant Garamond` (display serif) woff2
  files and their OFL license texts under `web/fonts/`. UI controls use a
  clean system sans stack (Segoe UI etc.).
- Canvas particles sample text after `document.fonts.load` for the two faces;
  if font loading fails, use fallback fonts and still generate targets.
- Scene title (Tree/Heart/Snowflake): bottom-center "Merry Christmas" in large
  warm-ivory/gold gradient Great Vibes with soft glow; beneath it a small
  spaced-uppercase line "A LITTLE MAGIC, JUST FOR YOU". Title fades for
  Greeting formation and in the entry overlay moment is replaced by the
  overlay title.
- **Three page contexts** share one DOM/CSS design:
  - **`mode=preview` — companion controller** (host window; also what
    `Preview & Controls.cmd` shows). The page does not open a camera or
    synthesize audio itself; it talks to the host adapter
    (`window.chrome.webview`). On boot it sends `previewReady`; the host
    answers with `hostState` (formation, camera status/reason,
    soundEnabled). Formation pills, next, gust/glow, camera, and sound
    actions send `command` messages to the host, which applies them to the
    wallpaper page and updates state. When `hostState.formation` changes, the
    preview engine morphs to match. If the host relay disconnects or
    `chrome.webview` is unavailable, show "Preview disconnected" and disable
    host commands; the wallpaper keeps running independently.
  - **`mode=standalone` — local browser demo**, used by
    `tests/browser-smoke.mjs` and for quick development. It has the same
    overlay/toolbar but owns local pointer input, local camera via `hands.js`,
    local audio via `audio.js`, and direct engine control. It is not a
    launcher target for the gift; documentation mentions it only for
    development/tests. It is entered as `index.html?mode=standalone` over
    loopback HTTP.
  - **`mode=wallpaper` — the live desktop page**. No blocking overlay, no
    toolbar, no hand-skeleton panel; the scene and title appear immediately.
    A slim auto-fading hint near the bottom lists the four desktop gestures
    for ~12 s on start ("Move — stir stardust · Wave — send a gust · Hold —
    glow · Middle-click / fist — transform"). Host messages drive pointer,
    glow, transform, formation, camera, sound, and preview-open state; DOM
    pointer handlers are disabled so there is no double handling. After
    `ready`, the host sends `setCamera {enabled:true}` by default; the page
    then checks for video input (no camera -> report `unavailable` without
    downloading the model; otherwise initialize the vendored recognizer and
    open the camera) and reports every status change. No error modal or
    repeated prompt.

  Preview and standalone UI details:
  - Entry overlay over the live dimmed scene: overline "A LITTLE CHRISTMAS
    WISH", large Great Vibes "Merry Christmas", short tagline, primary button
    **Enter with mouse**, secondary button **Enable hand gestures** (camera),
    a checked-by-default **Play music** checkbox, and the privacy note
    "Camera processing stays on this device." Error line (`aria-live`) for
    camera/model failure.
    - **Enter with mouse:** in standalone, starts local audio (if checked)
      and fades the overlay. In companion preview, sends `setSound` according
      to the checkbox and immediately fades the overlay.
    - **Enable hand gestures:** companion preview sends a camera-enable
      command (and applies the music choice), then fades the overlay when
      the host reports camera `active`; if camera `starting` it shows
      "Waking hand tracking..." and if `unavailable` it shows the reason and
      keeps the overlay so mouse entry remains available. Standalone starts
      local camera (showing the same starting/error states) and on success
      fades the overlay. If camera is already active on entry, clicking this
      button just enters.
  - Top-left small "AURORA WISH" wordmark; top-right compact glass toolbar:
    four formation pills (Tree, Heart, Snowflake, Greeting with small inline
    SVG icons), camera toggle, sound toggle, help, fullscreen. Controls have
    labels, `aria-pressed`/`aria-label`, visible focus rings.
  - After entry: cursor hidden over the scene (custom orb replaces it);
    toolbar/controls show normal cursor. A compact legend (bottom-left or
    centered pill) lists gestures + mouse equivalents, visible for the first
    ~10 s after entry; H or help button toggles it. While camera is active, a
    small glass panel at left/right shows a dark stylized "hand link":
    - standalone: mirrored webcam image plus a 21-landmark skeleton overlay
      and hand/gesture label;
    - companion preview: a 21-landmark mirrored skeleton visual with gesture
      label, driven by relayed `handFrame` messages (no webcam image, no
      second camera stream).
    It hides when camera turns off or status is unavailable.
  - Toasts near the lower-center/top announce meaningful reactions: gust,
    glow engaged, formation changes (e.g., "Heart", "Greeting"), camera
    active/off/unavailable, copy stays short and fades after ~1.5 s.
  - Preview/standalone pointer semantics: pointer move is local; pointer
    down/up sets glow (standalone locally; companion sends a glow command so
    the wallpaper glows too while preview mirrors it); a fast sweep calls
    local gust and, in companion mode, also sends a gust command; double-click
    or N/X/toolbar/wheel changes formation (standalone locally; companion
    sends a `next`/`setFormation` command and lets host state drive the
    morph). Interactive controls/overlay ignore scene gesture handlers.
- Keyboard (preview/standalone): arrow keys/WASD move orb, Space hold = glow,
  G = gust, N or X = next formation, 1-4 select formations, C = camera,
  M = sound, H = help/legend, F = fullscreen, Esc closes help. Wheel cycles
  formations in preview/standalone with a short debounce. Wallpaper mode has
  no keyboard capture.

#### C. Gesture recognition

All thresholds below are starting values to tune in tests/visual checks; the
semantic mapping is the binding decision.

| Intent | Webcam gesture | Mouse / keyboard equivalent | Visible reaction |
|---|---|---|---|
| Move | Hand in frame; pointer follows index fingertip (mirrored, smoothed, clamped) | Move cursor; arrows/WASD in preview | Orb + comet trail, stardust swirl, subtle tilt/parallax |
| Wave | Open palm swept sideways (~14% of frame width in <=350 ms, ~1 s cooldown) | Fast horizontal cursor sweep (same detector, normalized width) | Gust: streaking particles, rippling sculpture, aurora surge, whoosh |
| Glow | Open_Palm stable for ~180 ms (score >= 0.55), releases after pose/hand loss grace (~150-200 ms) | Hold left mouse button on scene/desktop (Space in preview) | Warm gold bloom, brighter star/lights, lifted particles, aura around pointer |
| Transform | Closed_Fist stable for ~200 ms; one shot per fist, re-arms only after release (~250 ms) | Live desktop: middle-click; preview/standalone: double-click scene, N/X, wheel, formation pills; tray "Next sculpture" | Gather vortex -> bloom into next formation |

- Gesture labels use MediaPipe's pretrained categories: Open_Palm,
  Closed_Fist, plus other categories treated as pointer-only poses. Other
  supported poses (Victory, Pointing_Up, etc.) are not assigned actions in
  v1; they simply move the pointer. No custom pinch/pose heuristics.
- Desktop double-click is reserved for normal Windows icon use. The host
  transforms on a middle-button press edge over desktop surface instead.
  Preview/standalone canvases may use left double-click because they do not
  host desktop icons. Left-hold over desktop icons or drag-selection may
  engage glow; this does not block the native action.
- `web/js/gestures.js` is DOM/MediaPipe-free and exports:
  - `WaveDetector(options?)` with `push(x, y, tMs) -> boolean` (true once when
    a qualifying horizontal sweep completes; respects cooldown).
  - `HandGestureState(options?)` with `update(reading | null) -> {pointer:
    {x,y}|null, pointerActive, glow, gust, transform}`; `reading` is
    `{label, score, x, y, tMs}` in camera-normalized coordinates (raw index
    tip). It mirrors x, applies gain around center and EMA smoothing, runs
    pose stability timers, feeds open-palm movement to WaveDetector, and
    emits one-shot gust/transform booleans only on the frame they fire.
- `web/js/hands.js`:
  - Imports the vendored Tasks Vision ES bundle and WASM; constructs
    `GestureRecognizer` in VIDEO mode with the vendored
    `gesture_recognizer.task`, GPU delegate first and CPU fallback. Options:
    one hand, sensible confidence thresholds.
  - `hasVideoInput()` via `enumerateDevices` (no camera on this PC -> fast
    unavailable); `initModel()`, `start()`, `stop()`, `isReady()`,
    `onStatus`, `onFrame` callbacks.
  - `start()` requests `getUserMedia({video:{facingMode:'user', width:
    {ideal:640}, height:{ideal:480}}, audio:false})`, attaches to a hidden
    video element, runs inference at camera cadence with timestamps, feeds
  `HandGestureState`, and invokes `onFrame({landmarks, label, score})` for
  the local skeleton preview or host relay. Stops every media track on
  `stop()`.
  - Status values: `starting`, `active`, `off`, `unavailable` plus a short
    human-readable reason (e.g., no camera found, camera permission denied,
    camera busy, tracking model failed to load). Missing camera/model never
    throws into the animation loop.
- Pointer gating: DOM pointer/wheel/double-click handlers exist only in
  preview/standalone contexts and ignore events whose target is inside
  overlay, toolbar, help panel, camera panel, links, or buttons; leaving the
  scene releases glow.

#### D. Original audio (`web/js/audio.js`, optional)

- Pure Web Audio synthesis; no audio files. A master gain feeds a generated
  stereo reverb impulse and destination. Master fades smoothly on/off.
- Ambience: an original, slow music-box melody over a soft evolving pad
  (triangle/sine voices with bell-like partials and long decay), scheduled
  with a look-ahead timer. Key/tempo: gentle major/Lydian, ~68-76 bpm.
- Gesture sounds: airy filtered-noise gust/whoosh; rising bell arpeggio +
  low soft thump on transform timed to gather/bloom; subtle shimmer when glow
  rises/falls; light pings on formation arrival. Volumes are low and mixed
  under the melody.
- **One audio engine and one host-level sound state.** When hosted, audio is
  synthesized only in the wallpaper page; the companion preview never plays
  its own music, so there is exactly one stream. The host starts with
  `soundEnabled=false`; tray "Sound", preview toolbar/M, or the preview
  entry's "Play music" choice send `setSound` to the wallpaper page. On
  `setSound true`, `audio.setEnabled(true)` creates/resumes the
  `AudioContext` and fades the music in; `false` fades out and suspends.
  The host launches WebView2 with `--autoplay-policy=no-user-gesture-required`
  so a preview/tray click can start audio in the unfocused wallpaper page.
  In standalone browser mode there is no host: Enter/Enable camera starts
  local audio according to the checkbox and the toolbar/M/tray-equivalent
  controls the local engine. The preview overlay's "Play music" checkbox is
  checked by default and its value is applied to the host sound state when
  entering; wallpaper mode itself stays silent by default until the user
  enables Sound.
- Audio failures (no AudioContext, suspended context) are caught; scene keeps
  running and the UI reflects sound as off. The context is resumed only by
  the host autoplay flag for host-driven toggles, or by a user click in
  standalone browser mode.
- Audio is a "better" enhancement, not an acceptance-critical dependency for
  the visual/gesture experience; smoke tests assert enabled audio does not
  throw, with running/suspended state recorded in diagnostics.

#### E. Vendored assets, launchers, docs

- `web/vendor/mediapipe/`: pinned `vision_bundle.mjs`, WASM runtime files
  (SIMD + no-SIMD), `gesture_recognizer.task`, and a README with package and
  model versions/sources/licenses. Downloaded at build time only.
- `web/fonts/`: Great Vibes Regular and Cormorant Garamond (needed weights)
  woff2 files + OFL license texts + README with sources.
- Repo-root launchers:
  - `Start Christmas Wallpaper.cmd` -> `app\ChristmasWallpaper.exe`
  - `Preview & Controls.cmd` -> `app\ChristmasWallpaper.exe --preview`
  - `Stop Christmas Wallpaper.cmd` -> `app\ChristmasWallpaper.exe --stop`
- `README.md`: what it is, start/preview/stop, gesture and mouse cheat sheet,
  camera requirements/status on this PC, sound defaults, privacy, build/test
  commands, known limits, rollback.
- `.gitignore` for `.cache/`, `host/bin/`, `host/obj/`, `tests/artifacts/`
  temporary output if desired (screenshots intended for review may be kept
  separately; decide in plan).

#### Data flow

```text
Wallpaper page (only camera + audio owner when hosted):
  webcam -> hands.js (MediaPipe, local WASM/model) -> HandGestureState
         -> semantic signals -> main.js -> engine.js (WebGL2)
  host pointer/tray/preview commands -> main.js -> engine.js / hands.js / audio.js
  main.js -> formationChanged / cameraStatus / audioStatus / handFrame -> host

Host process:
  desktop poll (move, left down/up, middle-click transform) --+
  tray (preview, next, camera, sound, exit) ------------------+-> command router
  preview WebView2 <-> preview page: commands, hostState, handFrame relay
  .cache/status.json + logs

Preview page (companion controller): toolbar/keyboard/pointer -> commands -> host
  hostState/setFormation -> engine.js; renders same formations, no camera/audio

Standalone browser demo (tests/dev): local DOM + hands.js + audio.js + engine.js
```

#### Error handling summary

- No camera: companion/standalone preview shows the host's/controller's
  concise reason and keeps mouse entry available; the wallpaper page reports
  `unavailable` to the host and remains fully interactive with mouse; no
  crash loops or repeated requests.
- Preview relay failure/disconnect: preview shows a disconnected notice and
  disables host-command controls; the host and wallpaper keep running.
- Model/WASM load failure: same fallback; message states hand tracking could
  not load.
- WebGL2 unavailable/context lost: show styled fallback message; on
  `webglcontextlost` prevent default and attempt a bounded restore/reload.
- Host errors: missing WebView2 -> message box + non-zero exit; attach
  failure -> log + message box; malformed host messages -> ignored.
- Audio errors: silently degrade; toggle reflects off if context cannot run.
- Window hidden/minimized/unfocused: animation pauses when document hidden;
  otherwise WebView2 keeps rendering the visible desktop layer. Wallpaper
  behind other windows may still animate; acceptable at tuned resource cost.

## 5. Interfaces / Data / Error Handling

### Host executable

- `app/ChristmasWallpaper.exe` (default) — start the one host process
  (wallpaper + tray); if a host already runs, signal it to open/focus its
  preview window instead.
- `... --preview` — ensure a host is running (start it if needed) and open
  its companion preview window; if one already runs, signal it to open/focus
  preview. Closing preview never stops the host.
- `... --stop` — signal a running host to exit cleanly.
- The host stays alive until Exit/`--stop` even when the preview window is
  closed. Exit code 0 on normal completion/signaling; non-zero for WebView2
  initialization failure.

### Host <-> page messages (WebView2 JSON)

Host -> wallpaper page:
- `{"type":"pointer","x":number,"y":number}` — CSS pixels relative to page.
- `{"type":"pointerDown"}` / `{"type":"pointerUp"}`.
- `{"type":"transform"}` — desktop middle-click or tray "Next sculpture".
- `{"type":"pointerLeave"}` — cursor left desktop surface; release glow.
- `{"type":"setCamera","enabled":boolean}` — tray/preview camera toggle
  (host sends `enabled:true` after wallpaper `ready` to auto-attempt).
- `{"type":"setSound","enabled":boolean}` — tray/preview sound toggle.
- `{"type":"setFormation","index":number}` — direct formation selection from
  preview.
- `{"type":"gust"}` / `{"type":"glow","on":boolean}` — transient actions
  forwarded from preview controls/canvas.
- `{"type":"setPreviewOpen","open":boolean}` — enables/disables `handFrame`
  relay from the wallpaper page.

Wallpaper page -> host:
- `{"type":"ready"}` after boot.
- `{"type":"cameraStatus","status":"starting"|"active"|"off"|"unavailable",
  "reason":string?}`.
- `{"type":"audioStatus","enabled":boolean}` (host tray/UI reflects it).
- `{"type":"formationChanged","index":number}` — after local fist, middle-click,
  or host transform settles/advances; host updates its canonical index and
  forwards to preview.
- `{"type":"handFrame","points":number[42],"label":string,"score":number}` —
  normalized landmark x/y pairs (21 x 2) + top gesture label; sent only
  while preview is open and forwarded by the host to the preview window.

Preview page -> host:
- `{"type":"previewReady"}`; host replies with `hostState`.
- `{"type":"command","action":"setFormation","index":number}`
- `{"type":"command","action":"next"}` (maps to host `transform`)
- `{"type":"command","action":"setCamera","enabled":boolean}`
- `{"type":"command","action":"setSound","enabled":boolean}`
- `{"type":"command","action":"gust"}` / `{"type":"command","action":"glow","on":boolean}`
  — transient actions applied to both the wallpaper and the preview canvas.

Host -> preview page:
- `{"type":"hostState","formation":number,"cameraStatus":string,
  "cameraReason":string|null,"cameraEnabled":boolean,
  "soundEnabled":boolean,"previewOpen":boolean,"connected":boolean}` on
  `previewReady` and on any state change. Preview applies
  `hostState.formation` to its engine (morphing when it changes), updates
  toggles/status/skeleton panel visibility, and shows disconnected if
  `connected:false`.
- `{"type":"handFrame","points":number[42],"label":string,"score":number}` —
  relayed landmarks for the skeleton visual.

Host validates message shapes defensively; no pointer coordinates are
persisted in logs/status files. The host keeps the canonical `formation`
(initial 0 = Tree), `soundEnabled` (initial false), `cameraEnabled` (initial
true auto-attempt), actual `cameraStatus`/`cameraReason`, and `previewOpen`.
Any command from preview or tray updates those; host -> wallpaper messages
use the shapes above. In preview companion mode the formation engine only
changes via host state so wallpaper and preview never drift.

### Web module boundaries

- `web/js/gestures.js` — pure `WaveDetector`, `HandGestureState` (Node
  importable; no DOM/MediaPipe).
- `web/js/formations.js` — pure formation target generator used by engine;
  deterministic and Node-testable. Exports formation metadata (id, title,
  subtitle, order) and builders that return per-particle target positions,
  colors, and sizes for a given count; Greeting sampling accepts a
  text-rasterizing callback or precomputed sample data so Node tests do not
  need Canvas.
- `web/js/engine.js` — WebGL2 renderer + particle simulation; exports
  `createEngine(canvas, formations, options)` with semantic methods
  `setPointer(xPx,yPx)`, `pointerDown()`, `pointerUp()`, `pointerLeave()`,
  `gust()`, `setGlow(on)`, `transform(nextIndex?)`, `setFormation(index)`,
  `setReducedMotion(bool)`, `resize()`, `dispose()`, plus read-only
  `getState()` for tests. It owns rAF and pause/resume on visibility.
- `web/js/hands.js` — camera + MediaPipe controller as described above; used
  only by the wallpaper page in hosted mode and by standalone browser mode.
- `web/js/audio.js` — `createAudio()` with `setEnabled(bool)`,
  `isEnabled()`, gesture hooks `gust()`, `transform(stage)`, `glow(bool)`,
  `formationSettled(index)`, `dispose()`; never throws to callers; active
  only in the wallpaper page (hosted) and standalone browser mode.
- `web/js/main.js` — composition root and UI wiring for the three contexts
  (`wallpaper`, companion `preview`, `standalone`); owns host adapter,
  command routing, and the debug hook. Exposes `window.__christmas` with
  `getState()` and semantic test triggers used by standalone smoke tests;
  only place combining DOM, host messages, camera, audio, engine.
- Debug state (`window.__christmas.getState()`) includes at least: ready,
  mode, hostLinked/connected, formation index/name, glow level, gust
  count/active strength, last gust time, transforms count, pointer
  active/coordinates, frame count, fps estimate, WebGL/fallback status,
  camera state/reason, audio state, skeleton frame count. Tests rely on
  these; they are not a public API.

### Storage and side effects

- `.cache/` inside this project holds WebView2 user data folders, logs, and
  `status.json`; no user profile settings required (sound/camera preferences
  reset to documented defaults on each launch).
- No registry writes, Startup entries, or permanent wallpaper change.

## 6. Acceptance Criteria (Executable)

The plan turns these into exact commands. Stage 5 reuses them directly.

1. **Unit tests:** `node --test tests/gestures.test.mjs tests/formations.test.mjs`
   exits 0. Gestures: palm hold glow on/off and grace release, steady palm
   does not gust, sideways open-palm wave fires exactly one gust and respects
   cooldown, fist fires exactly one transform and re-arms only after release,
   pointer mirroring/clamping/smoothing, mouse WaveDetector threshold/cooldown.
   Formations: deterministic output, exactly N finite points/colors/sizes for
   each formation, points inside documented bounds; tree has distinct apex
   (star) and base widths; heart is bilaterally symmetric and pulse-ready;
   snowflake targets are 6-fold symmetric; greeting builder accepts sampled
   text points and fills remaining particles as halo/sparkles.
2. **Browser smoke (visual + interaction):** a CDP-driven headless
   Chrome/Edge test (`node tests/browser-smoke.mjs`) serves the page from a
   loopback server, records console/page errors, opens the **standalone
   browser demo** (`?mode=standalone`), uses real CDP pointer input to click
   "Enter with mouse" on the overlay, then moves, holds, sweeps and
   double-clicks. Via `window.__christmas.getState()` it asserts: overlay
   dismissed, audio enabled without errors (running or a recorded
   environment-suspended state), pointer/glow engage and decay, gust count
   increases and decays, each transform advances through all four formations
   and settles. It captures 1920x1080 PNGs into `tests/artifacts/` for each
   formation plus glow and gust variants, asserts the canvas is rendering
   (WebGL active, frame count increasing, non-uniform screenshot) and exits
   0. Any page error fails the test.
3. **Visual bar ("better" check):** the four 1920x1080 formation screenshots
   visibly show: deep sapphire sky with aurora curtains and twinkling stars;
   a clearly readable decorated particle Tree with star + spiral ribbons;
   a layered Heart with orbit ring; a six-fold Snowflake; and particle-sampled
   "Merry Christmas" with subtitle and HTML title hidden. Title/typography is
   crisp and not clipped at 1280x800 preview or 1920x1080; no HUD overlaps the
   sculpture; glow screenshot is visibly warmer/brighter and gust screenshot
   shows streaking/ripple vs ambient. Iterate art parameters until these hold
   under actual visual inspection.
4. **Hand-tracking pipeline:** vendored MediaPipe files and fonts are served
   locally with zero third-party runtime requests (verify resource origins).
   In headless Chrome with fake media capture enabled, opening the standalone
   demo and clicking "Enable hand gestures" leads to camera `active` with
   recognizer ready and no page errors (fake video has no hand, so pose
   classification is covered by unit tests instead). On this camera-less PC
   with normal flags, clicking the button reports "no camera" gracefully,
   keeps the overlay/help usable, and mouse entry still works. Companion
   preview's camera path is verified through the host (criterion 5/7). If a
   sample hand image can be fed through MediaPipe during execution, record
   the classification check; otherwise state clearly that real-hand accuracy
   is unverified without hardware.
5. **Preview & Controls (companion controller):** running
   `Preview & Controls.cmd` (or `app\ChristmasWallpaper.exe --preview`) with
   no host running starts exactly one host process and opens its visible
   preview window showing the scene; overlay Enter, Play music choice, camera
   button/inline "no camera" message, all four formation pills, keyboard
   shortcuts (1-4/N/G/Space/M/H, double-click, wheel), sound toggle, help, and
   fullscreen work without errors. Preview actions change the live wallpaper,
   not just the preview: selecting a formation in preview (or via keyboard)
   updates the desktop capture and host status to that formation; tray "Next
   sculpture" advances both wallpaper and preview state; camera enable/
   unavailable is reflected in both. Closing preview leaves the host running
   and the wallpaper animating; re-running `--preview` or default launcher
   reopens preview without launching a duplicate host. The preview's
   manager/relay protocol is exercised end to end (commands, hostState echo,
   handFrame absence when no camera), and no second camera/audio stream is
   opened by the preview window.
6. **True desktop layer:** after `Start Christmas Wallpaper.cmd`, the host
   process runs; a Win32 probe shows the host HWND is parented beneath the
   desktop's icon layer (WorkerW sibling or raised-desktop fallback under
   Progman/SHELLDLL_DefView), has tool-window/no-activate styling, no taskbar
   button or Alt+Tab entry, and fills the primary display. `.cache/status.json`
   reports `attached=true`. A full-screen desktop capture shows the Aurora
   Wish scene behind real desktop icons and the taskbar. A single click on a
   desktop icon still selects it and right-click on desktop still opens the
   Windows menu.
7. **Desktop gesture reaction:** with the host running and desktop exposed,
   moving the cursor over desktop, holding left, sweeping, and middle-clicking
   produce observable glow/gust/formation changes in captures and in
   `.cache/status.json` counters (pointerEvents/transforms increment; status
   `formation` changes on middle-click); leaving the desktop to the taskbar/
   another window causes pointerLeave/glow release (observable via screenshots
   or host status). Left single-click icon selection and right-click desktop
   menu still work; double-clicking a desktop icon launches the item normally
   without incrementing `transforms` (desktop transform is middle-click only).
   Starting on this PC reports camera unavailable in host status and remains
   mouse-interactive; the tray camera toggle retries and returns unavailable;
   tray "Next sculpture" advances the formation; tray "Sound" starts audio in
   the wallpaper page without crashing and updates status. Preview's relayed
   hand-skeleton visual is verified statically/unit-wise without a camera;
   with no camera it stays hidden.
8. **Clean stop/rollback:** `Stop Christmas Wallpaper.cmd` and tray Exit
   terminate the host with exit code 0, remove tray icon, and a desktop
   capture shows the normal Windows wallpaper restored. Start/Stop works
   repeatedly, including after closing a preview window without stopping.
   No registry Run entry or Startup shortcut is created. Only
   `.cache/` and `app/` artifacts are generated outside source/docs/tests.
9. **Docs/build artifacts:** `app\ChristmasWallpaper.exe` exists and runs
   without requiring a separately installed .NET runtime; `README.md` covers
   start/preview/stop, gesture/mouse cheat sheet, camera note, sound defaults,
   privacy, prerequisites (WebView2 Runtime), build/test commands, known
   limits, and rollback. Vendor READMEs record pinned versions/sources/
   licenses. Final report includes commands, outputs, changed files, and
   residual risks.

## 7. Risks and Rollback

- **Art quality risk (primary "better" risk).** Particle art can look noisy or
  amateurish if palette/density/glow are untuned. Mitigation: iterate on
  1920x1080 screenshots for each formation and state; restrained palette,
  readable silhouettes, layered typography, bloom, and deliberate negative
  space. Acceptance criterion 3 is judged visually, not only by tests.
- **WebGL performance / headless rendering.** 10k+ particles + shader sky +
  FBO bloom should be easy for GTX 1660 SUPER, but WebView2 hardware
  acceleration or headless SwiftShader may vary. Mitigation: cap DPR, adaptive
  quality, pause when hidden, benchmark in preview and wallpaper host; smoke
  test can use ANGLE/SwiftShader flags as needed. If WebGL2 is unavailable in
  WebView2 on this PC, record evidence and either enable GPU flags or fall back
  to a reduced Canvas 2D renderer only after a design revision (no silent
  scope cut).
- **Undocumented desktop layer.** `0x052C` + `SetParent` is not a public API.
  Verify on this Windows 10 19045 build; classic WorkerW route plus
  raised-desktop fallback. Explorer restart is not auto-recovered; relaunch
  Start. Stop/Exit destroys the host window and restores the desktop.
- **No physical webcam.** MediaPipe pipeline, model init, fake-camera path,
  and the gesture state machine can be tested; live-hand accuracy and lighting
  cannot be verified here. Mouse mode is the guaranteed working path. Users
  with a camera should test in Preview first.
- **Gesture false positives.** Fist-to-transform and open-palm-to-glow use
  score/stability gates and release/re-arm rules; transform needs release
  before repeating. Real-hand thresholds may need tuning once the user tests
  with a camera; thresholds are centralized in `gestures.js`.
- **Desktop input side effects.** Polling never blocks native input. Live
  desktop transform uses middle-click, so left double-clicking icons stays
  purely native. Hovering or left-holding over icons/drag-selection may still
  drive the orb/glow because no icon hit-testing is done; this is harmless
  and documented. Tray Next sculpture and preview formation pills are
  deterministic alternatives.
- **Preview relay and audio ownership.** Companion preview depends on
  host<->page WebView2 messaging for state/commands/landmark relay. A relay
  failure leaves the wallpaper unaffected; preview must show disconnected
  and disable host commands. Single-owner camera/audio in the wallpaper page
  avoids competing streams, but means the wallpaper page's AudioContext must
  start from host messages; the host's autoplay flag is required. If the
  context stays suspended or unavailable, the app runs silently and the
  toggles/status reflect failure. Volume is deliberately gentle and the
  sound toggle is visible.
- **Asset downloads at build time.** npm, NuGet, Google Fonts, and the
  MediaPipe model host may be blocked/changed. Pin versions, vendor files in
  the repo, and verify no runtime third-party requests.
- **Rollback:** Stop shortcut or tray Exit; if the host is killed, its window
  disappears and the desktop returns. If the shell looks wrong, restart
  Explorer or sign out/in. Delete `.cache/` and `app/` to remove generated
  runtime/build artifacts; source remains in `host/`, `web/`, `tests/`,
  `docs/`.

## 8. Plans

- Plan file: `docs/superpowers/plans/2026-12-24-aurora-wish-wallpaper.md`
- Status: APPROVED v1 (G2 passed 2026-12-24; user selected Native execution)
- Note: This plan is a preliminary plan only: later agents may challenge it
  and propose revisions, but must not modify the original plan file;
  revisions require user approval and a new version, and the original stays
  archived for rollback.

## 9. Approval Record

- **Date**: 2026-12-24
- **Approval target**: `docs/superpowers/specs/2026-12-24-christmas-wallpaper-design.md` (v3, Aurora Wish particle direction) together with the reviewed visual prototype (`prototype/index.html`, `prototype/screenshots/storyboard.jpg`, `prototype/aurora-wish-tour.mp4`)
- **User's exact words**: "good. so I approve. work on it" — said immediately after reviewing the prototype and the handoff message that asked for "Design v3 approved — write the plan"
- **Approval scope**: design intent, visual direction validated by the prototype, four formations, gesture semantics, hybrid camera/mouse control, bundled host + companion preview, original optional audio, constraints, and acceptance criteria. Implementation plan still requires its own G2 approval before product code is written.
- **Plan SHA-256**: `2014dfb5bb47bb5e5af396ba3e8b07e17d97d97987d893d98e3ba28c1623cc1e` (reviewed DRAFT content; plan approved with exact word "native" on 2026-12-24, Native execution chosen)

## 10. Prototype Validation Notes (no intent change)

These facts were observed after the draft and are recorded for the builder;
they clarify the approved direction rather than change it.

- The throwaway prototype (`prototype/index.html`, single offline file, ~183 KB) ran in Chrome 159 headless with hardware WebGL2 (ANGLE, NVIDIA GTX 1660 SUPER, Direct3D 11). Each formation used exactly **12,000 particles**, plus 820 ambient dust/bokeh particles, 190 trail particles, and 8 orb sprites; the engine reported ~75 fps in the 1920x1080 capture run with zero page/console errors.
- All four formations and interactions (pointer orb/trail, hold-glow, fast-sweep gust, double-click gather/bloom, formation pills, wheel, keyboard, intro, auto tour) rendered and behaved as designed; full-screen stills and a 26.6 s recording are under `prototype/screenshots/` and `prototype/aurora-wish-tour.mp4`.
- Concrete art learnings: sampling heart ribbons by arc length removed cusp spikes; a 1.05 base scale for the snowflake matched its visual weight to the heart; bloom and glow needed restraint so the tree stays golden rather than blowing out. The prototype's `src/app.js`, `src/style.css`, and `src/index.html` are a reference, not product files.
- Bundled fonts confirmed working in-browser: Great Vibes 400 and Cormorant Garamond 500 woff2 from `@fontsource` 5.3.1 (OFL). The prototype's single-file base64 embedding is spike-only; production uses `web/fonts/` files.
- Insertion point/behavior detail confirmed during the spike: while the pointer is hidden over the scene, the custom orb replaces the cursor; toolbar buttons and overlays keep the normal pointer cursor. Persisted product notes must keep warning that real webcam gestures are not hardware-verified on this camera-less PC.
