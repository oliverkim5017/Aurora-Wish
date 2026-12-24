# Aurora Wish — a living Christmas card for your desktop

**Aurora Wish** is a real behind-the-icons Windows wallpaper made of starlight.
Four GPU-rendered particle sculptures — a ribbon-wrapped **Tree**, a beating
layered **Heart**, a six-fold **Snowflake**, and **“Merry Christmas”** spelled
in calligraphy — float in a sapphire night with an aurora, twinkling stars,
drifting bokeh snow, and an original music-box soundtrack.

It reacts to your hands through a webcam when one is available, and to your
mouse everywhere else.

![Aurora Wish prototype storyboard](prototype/screenshots/storyboard.jpg)

> The image above is from the approved mouse-only design spike in `prototype/`.
> The production app in `app/` adds the real Windows wallpaper host, tray,
> companion Preview window, webcam tracking, and sound.

## Quick start

Double-click a launcher in this folder:

| Launcher | What it does |
|---|---|
| **Start Christmas Wallpaper.cmd** | Starts the tray host and mounts Aurora Wish behind your desktop icons. |
| **Preview & Controls.cmd** | Ensures the host is running and opens the companion Preview window for onboarding, formation buttons, sound, camera, and fullscreen. |
| **Stop Christmas Wallpaper.cmd** | Cleanly stops the host and restores your normal wallpaper. |

- The host lives in the notification area (the `^` overflow on Windows 10).
  Left-click or double-click the **gold-star tray icon** for Preview & Controls,
  or right-click for the menu: Open preview & controls, Next sculpture, Hand
  gestures (camera), Sound, Exit.
- Only one host runs at a time. Starting again, or opening Preview, reuses it.
  Closing Preview does **not** stop the wallpaper; use Stop or tray Exit.
- Nothing is written to the registry or Startup folder. No autostart, installer,
  or permanent wallpaper change is made.

## Controls

| Intent | Webcam gesture | Mouse / keyboard in Preview or browser demo | Live desktop (behind icons) |
|---|---|---|---|
| **Move** | Keep a hand in frame; the light follows your index fingertip | Move the mouse (arrow keys / WASD also nudge the orb) | Move the cursor over the desktop |
| **Gust** | Sweep an open palm sideways | Sweep the cursor quickly sideways, or press **G** | Sweep the cursor quickly sideways |
| **Glow** | Hold an open palm toward the camera | Hold the left mouse button on the scene, hold **Space**, or hold on a desktop icon (may also start a native selection) | Hold the left mouse button |
| **Transform** | Hold a closed fist (one change per fist; release and close again for the next) | Left double-click the scene, press **N**/**X**, scroll the wheel, or click a formation pill | **Middle-click** the desktop, or tray **Next sculpture** |

Other keys in Preview/browser demo: **1–4** select Tree / Heart / Snowflake /
Wish directly, **C** toggles hand gestures, **M** toggles sound, **H** (or the
`?` toolbar button) toggles the legend, **F** toggles fullscreen, **Esc**
leaves fullscreen.

Mouse gestures use a fast horizontal excursion detector (about 16% of the
window width inside 340 ms, with a 1.1 s cooldown). On the live desktop, input
is forwarded **only while the window under the cursor belongs to the desktop
shell** (`Progman`/`WorkerW`). Moving over the taskbar or another app stops
forwarding and releases the glow. The host never installs hooks and never
blocks or injects mouse input; left double-clicking desktop icons stays purely
native and never advances the sculpture.

## Sound

The soundtrack is an original, generative 72 bpm music-box lullaby over a soft
pad with gesture chimes, synthesized live with Web Audio; there are no audio
files. Soft gust whooshes, a rising wish shimmer, a gather/bloom arpeggio, and
a settle chime mirror your gestures.

- **Preview & Controls:** Enter with **Play music** checked (default) starts
  the sound on the wallpaper page; uncheck it to enter silent. Use the speaker
  button or **M** to toggle any time.
- **Wallpaper-only Start:** silent by default. Enable **Sound** from the tray
  menu (the preview speaker button also controls the same host sound state).
- Audio comes from one engine only — the wallpaper page — so preview never
  double-plays music. If Web Audio is unavailable or blocked, the scene keeps
  working and the toggle reflects failure.

## Webcam hand gestures

- Tracking is local and offline at runtime: vendored
  `@mediapipe/tasks-vision@1.5.0` (ES bundle + WASM), the MediaPipe
  `gesture_recognizer.task` model (float16, version 1), and the two woff2 fonts
  are served only from this folder. No camera frames leave the machine, nothing
  is recorded or uploaded, and no runtime request goes to a third party.
- The wallpaper page is the only camera owner when hosted. In Preview, the
  camera button commands the host and the Preview draws the hand skeleton from
  relayed normalized landmarks — it never opens a second camera.
- Camera permission is granted only to the local `https://christmas.local`
  origin and only for camera capture. All other WebView2 permission requests
  are denied.
- **This build PC has no webcam.** The full pipeline was verified with
  Chrome's fake camera device (model loads, camera becomes active, frames are
  processed, Stop releases tracks) and a graceful "no camera" path is verified
  on this PC. Real-hand pose accuracy in your lighting has **not** been
  hardware-tested; the gesture thresholds live in `web/js/gestures.js` and can
  be tuned. Mouse control is always available and never depends on the camera.
- Supported poses: Open_Palm (glow + sideways wave) and Closed_Fist
  (transform). Other recognized poses just move the pointer.

## Requirements

- Windows 10 or 11 x64, Microsoft Edge WebView2 Runtime. It is installed on
  most Windows 10/11 PCs; this build PC has WebView2 Runtime 159. The app shows a
  message if the runtime is missing.
- One primary display (tested at 1920×1080). Multi-monitor, autostart, and
  Explorer-restart auto-recovery are not implemented.
- The published host is a **self-contained single-file** `app\ChristmasWallpaper.exe`
  (about 72 MB) and does not need a separately installed .NET runtime.
- Building from source needs the .NET 8 SDK (or a newer SDK targeting
  `net8.0-windows`), Node 22 for tests, and Chrome or Edge for browser tests.
  Build-time network was used to restore NuGet/MediaPipe/font packages; the
  runtime is offline.

## Build and publish

From this folder:

```powershell
# Restore + build host
dotnet build host\ChristmasWallpaper.csproj -c Release

# Self-contained single-file executable -> app\ChristmasWallpaper.exe
dotnet publish host\ChristmasWallpaper.csproj -c Release -r win-x64 --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:EnableCompressionInSingleFile=true -o app
```

`app\` is generated output (git-ignored). The WebView2 NuGet package is pinned
to `1.0.4402.50` in `host\ChristmasWallpaper.csproj`; its build emits a harmless
MSB3277 warning about an unused WPF reference assembly.

## Tests

```powershell
npm test                                    # Node unit tests: 14 tests
node tests/browser-smoke.mjs               # real Chrome via CDP: standalone scene, audio, camera
node tests/preview-contract.test.mjs       # mocked host bridge: preview commands/state/handFrame/disconnect
node tests/wallpaper-coords.test.mjs       # normalized host pointer mapping at simulated 125% DPI
node tests/host-relay-smoke.mjs            # real host: wallpaper handFrame -> preview relay
pwsh -NoProfile -File tests\host-smoke.ps1 # real host, filesystem, Win32 topology, desktop input
```

- **`tests/gestures.test.mjs`** — pure wave/open-palm/fist/pointer state machine.
- **`tests/formations.test.mjs`** — deterministic 12,000-particle formations,
  bounds, tree star/base, heart symmetry, snowflake six-fold symmetry, greeting
  fallbacks.
- **`tests/browser-smoke.mjs`** — serves `web/` on loopback, launches headless
  Chrome with WebGL, drives real mouse input, asserts pointer/glow/gust/
  transform and rapid-retarget stability, starts AudioContext from the Enter
  click and toggles sound via toolbar/M (including rapid-toggle convergence),
  runs the no-camera and fake-camera paths (including a delayed-camera
  stop/start race), and rejects any console/page error or third-party runtime
  request.
  Full-size 1920×1080 captures are written to `tests/artifacts/`
  (`01-tree.png`, `03-heart.png`, `04-snowflake.png`, `05-greeting.png`,
  glow/gust, camera screenshots).
- **`tests/preview-contract.test.mjs`** — injects a mock `chrome.webview` bridge
  to prove preview sends `previewReady`/commands, waits for `hostState` before
  morphing, draws relayed hand landmarks, clears on an empty hand-frame,
  ignores stale optimistic camera state, never constructs an AudioContext or
  calls `getUserMedia`, disables itself on `connected:false`, and posts
  `engineFailed` with a visible fallback card when WebGL is disabled.
- **`tests/wallpaper-coords.test.mjs`** — loads the wallpaper page at a
  simulated 1536×864 CSS viewport (125% Windows scale on 1920×1080) and proves
  normalized host pointer messages map correctly into the engine.
- **`tests/host-relay-smoke.mjs`** — starts the real host with two opt-in
  loopback WebView2 DevTools ports (`AURORA_WEBVIEW_DEBUG_PORT` for wallpaper,
  `AURORA_WEBVIEW_PREVIEW_DEBUG_PORT` for preview; only used by this test) and
  drives both real pages over CDP: injected `cameraStatus`/`handFrame` messages
  must reach Preview's hand panel and canvas, empty-hand frames must clear it,
  malformed frames must be rejected, and the relay must recover afterward.
- **`tests/host-smoke.ps1`** — builds (when using the dev exe), starts the real
  host with `--preview`, verifies single instance and preview lifecycle,
  inspects the actual Win32 parent chain/styles (host parent `WorkerW`, grand
  `Progman`, WS_CHILD, no WS_POPUP, WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
  1920×1080), reveals the desktop with Shell `MinimizeAll`, sends real desktop
  mouse input, and checks pointer forwarding, middle-click transform, taskbar
  gating/pointerLeave, held-button leave, that left click/hold and desktop left
  double-click never change transforms, clean Stop, normal wallpaper restore,
  and absence of Run/Startup entries. It uses an icon-free upper-centre-right
  desktop point; `-ShellOnly` runs only the preview/lifecycle phase.
  Artifacts include `tests/artifacts/desktop-tree.png`, `desktop-glow.png`,
  `desktop-heart.png`, `desktop-restored.png`, `preview-host*.png`.

The test harness temporarily minimizes all windows with Shell `MinimizeAll`
and restores them with `UndoMinimizeALL`; do not run it while you need the
desktop untouched.

## How it is built

```
host/                          .NET 8 WinForms host (self-contained single exe)
  Program.cs                   CLI (--preview, --stop), mutex + named events
  HostApplication.cs           tray, WebView2 envs, state, command routing, status/log
  DesktopHost.cs               off-screen WebView2 form, WorkerW/Progman attach
  PreviewForm.cs               normal companion window + fullscreen handling
  InputRelay.cs                16 ms cursor/button poll, desktop-surface gate
  NativeMethods.cs             Win32 P/Invoke
web/                           offline front-end served at https://christmas.local
  index.html, style.css
  js/main.js                   standalone / preview / wallpaper contexts
  js/engine.js                 WebGL2 sky/aurora/stars, particles, bloom, physics
  js/formations.js             deterministic 12,000-particle target generators
  js/gestures.js               pure WaveDetector + HandGestureState
  js/hands.js                  MediaPipe GestureRecognizer camera controller
  js/audio.js                  original Web Audio music box + gesture FX
  fonts/                       Great Vibes + Cormorant Garamond woff2 + OFL
  vendor/mediapipe/            pinned Tasks Vision bundle, WASM, model
app/ChristmasWallpaper.exe     published single-file app (generated, ignored)
prototype/                     approved mouse-only visual spike (throwaway, ignored)
tests/                         unit, browser, preview contract, host smoke
docs/superpowers/              approved design, plan, and spike ruling
.cache/                        runtime WebView2 data, host.log, status.json (ignored)
```

- **Host:** one process owns everything. WebView2 maps the local `web/` folder
  to `https://christmas.local` (a secure origin for `getUserMedia`, no HTTP
  server process). The wallpaper window is reparented below the icon view —
  classic Windows 10 `WorkerW` sibling, with a `Progman`/`SHELLDLL_DefView`
  fallback — and is hidden from the taskbar and Alt+Tab.
- **Preview is a companion controller, not an independent demo.** It sends
  commands (`setFormation`, `next`, `setCamera`, `setSound`, `gust`, `glow`) to
  the host, which forwards them to the wallpaper page; state returns as
  `hostState`. Camera frames/audio exist only there.
- **Status and logs:** `.cache/status.json` is refreshed twice a second with
  `{pid, attached, parentClass, pointerEvents, transforms, pointerOnDesktop,
  lastInputEvent, formation, camera, cameraReason, sound, previewOpen, previewReady,
  engineError, hostHwnd, previewHwnd, wallpaperReady}`. `.cache/logs/host.log` records
  lifecycle/state/errors only — never pointer coordinates or camera data.
- **Pointer messages are normalized 0..1** from host to wallpaper page (then
  multiplied by the page's CSS viewport), so 125%/150% Windows display scaling
  lands the orb on the real cursor. WebView2 navigation is limited to
  `christmas.local`; new windows, downloads, context menus, devtools, zoom, and
  all permissions except camera capture for that local origin are blocked.

## Known limits and troubleshooting

- **Explorer restart:** the custom wallpaper host is not re-attached
  automatically if `explorer.exe` restarts. Run **Start Christmas Wallpaper.cmd**
  again (or Stop then Start). If the shell looks wrong after a forced kill,
  restart Explorer or sign out/in; no permanent changes were made.
- **Tray icon hidden:** Windows 10 puts new notification icons in the `^`
  overflow. Drag it onto the taskbar or right-click it in the overflow.
- **No sound?** Make sure WebView2 has autoplay permission (the host passes
  `--autoplay-policy=no-user-gesture-required`), check the tray **Sound** or
  Preview speaker toggle; if Web Audio cannot start, the scene stays silent
  and the toggle reflects it.
- **Camera prompts/failures:** missing, denied, or busy cameras show a short
  message in Preview and leave mouse gestures fully active; wallpaper mode
  reports `camera: "unavailable"` in `status.json` and keeps running. No
  repeated prompts.
- **Wallpaper not visible behind icons?** Check `.cache/logs/host.log` for
  `Desktop attach attached=True parent=WorkerW` (or `Progman` on raised
  desktop). If attach failed, Preview & Controls still opens from the tray.
- **Uninstall / rollback:** Stop the host, then delete `.cache/` and `app/` if
  desired. The original Windows wallpaper returns as soon as the host exits.
- **No physical webcam here** — see the Webcam section above. The preview
  contract and fake-camera tests verify the software pipeline, not real-hand
  accuracy.

## Credits and licenses

- **Great Vibes** (TypeSETit) and **Cormorant Garamond** (Christian Thalmann):
  SIL Open Font License 1.1; woff2 subsets and license texts in `web/fonts/`.
- **MediaPipe Tasks Vision** © Google LLC, Apache-2.0; vendored bundle, WASM,
  model and license notes in `web/vendor/mediapipe/`.
- The particle formations, shaders, gesture state machine, audio engine, host
  and artwork in this folder were written for this gift. `prototype/` is the
  approved throwaway visual spike and is excluded from version control.
