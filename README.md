# Aurora Wish

**A living Christmas card for your Windows desktop.**

![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D6)
![.NET](https://img.shields.io/badge/.NET-8-512BD4)
![Node](https://img.shields.io/badge/Node-22%20for%20tests-5FA04E)
[![License: MIT](https://img.shields.io/badge/license-MIT-2EA44F)](LICENSE)

Aurora Wish is a real, behind-the-icons animated wallpaper. Four GPU-rendered
particle sculptures — a ribbon-wrapped **Tree**, a beating layered **Heart**, a
six-fold **Snowflake**, and a calligraphic **"Merry Christmas"** — float in a
sapphire night with an aurora, twinkling stars, drifting snow, and an original
music-box soundtrack. Control it with your mouse, hand gestures through a
webcam, or add your own photos to fall as tiny snowflakes that enlarge while
you hover over them.

![Aurora Wish wallpaper showing the Tree formation](docs/screenshots/aurora-wish.jpg)

*The Tree formation, rendered by the live wallpaper host.*

## Features

- **Real desktop wallpaper** — draws in Explorer's wallpaper layer behind the
  desktop icons on the primary display, with no taskbar button or Alt+Tab
  entry.
- **Four GPU particle formations** — Tree, Heart, Snowflake, and Greeting,
  built from 12,000 deterministic particles with a WebGL2 renderer (aurora
  curtains, bloom, physics).
- **Photo snow** — add local photos from the tray or Preview and watch them
  drift as small snowflake-framed circular thumbnails. Hovering enlarges a
  photo; moving away shrinks it again. Photos never leave your PC.
- **Gesture control** — move, gust, glow, and transform with local webcam hand
  tracking; Preview & Controls and the browser demo also accept mouse and
  keyboard scene controls.
- **Original generative soundtrack** — a 72 bpm music-box lullaby over a soft
  pad, with gesture chimes, synthesized live with Web Audio. No audio files.
- **Preview & Controls** — an optional companion window with onboarding,
  formation buttons, sound and camera toggles, a relayed hand skeleton, photo
  buttons, and fullscreen mode.
- **Installer and start with Windows** — a per-user Windows installer creates
  shortcuts, an uninstaller, and an optional sign-in task. The portable single
  executable and `.cmd` launchers keep working without installing.
- **Offline and private** — the front end, fonts, and MediaPipe model are
  embedded in the executable, extracted under `%LOCALAPPDATA%\AuroraWish`, and
  served from a local virtual origin. Camera frames never leave the machine;
  the runtime makes no third-party requests.
- **Clean stop** — stopping the host restores your normal wallpaper. Aurora
  Wish changes your Windows wallpaper setting only while running; autostart is
  opted in explicitly by the installer task or the tray toggle.

## Requirements

| | |
|---|---|
| OS | Windows 10 or 11, x64 |
| Runtime | Microsoft Edge WebView2 Runtime (preinstalled on most Windows 10/11 PCs) |
| Display | One primary display, tested at 1920×1080 |
| Webcam | Optional. The build PC has no webcam, so real-hand accuracy in your lighting has not been hardware-tested |
| Build tools | .NET 8 SDK or newer (the project targets `net8.0-windows`); Node.js 22 and Chrome or Edge for tests; Inno Setup 6 to build the installer |

## Install and run

### Installer (Release)

Release builds package the app as a per-user installer:

`dist\AuroraWish-Setup.exe`

`dist/` is generated and git-ignored, so build it first if it is missing (see
[Build from source](#build-from-source)). The installer needs no administrator
rights, installs under `%LOCALAPPDATA%\Programs\AuroraWish`, and contains only
`AuroraWish.exe` and `LICENSE` — the front end is embedded in the executable.
It is not code-signed, so Windows SmartScreen may ask you to confirm before
running it.

- **Install options:** *Start Aurora Wish when I sign in* is checked by default
  on first install; *Create a desktop shortcut* is off by default. Both are
  optional.
- **Start Menu:** the `Aurora Wish` folder gets **Aurora Wish**,
  **Preview & Controls**, and **Uninstall Aurora Wish**. The installer can
  launch Aurora Wish when finished.
- **Upgrades and reinstalls:** run the newer setup over the existing install.
  Setup and the uninstaller stop a running host first (`AuroraWish.exe --stop`)
  and wait for it to exit before replacing or removing files.
- **Uninstall:** use **Settings → Apps → Installed apps → Aurora Wish**, the
  Start Menu **Uninstall Aurora Wish** shortcut, or run `unins000.exe` in the
  install folder. Uninstall stops the running host and removes the installed
  executable, shortcuts, uninstaller entry, and the `AuroraWish` autostart
  value. It deliberately leaves your data in `%LOCALAPPDATA%\AuroraWish`
  (photos, logs, extracted web assets, WebView2 profiles) in place.
- **Silent setup (automation):**
  `dist\AuroraWish-Setup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART`
  installs to the default folder with the default tasks. Add
  `/TASKS="autostart"` to select only the sign-in task; silent uninstall is
  `unins000.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART` from the install
  folder.

### Portable executable and launchers

`app\AuroraWish.exe` is the self-contained single-file executable produced by
publishing. It needs no separate .NET runtime and can be copied to any folder
(including a read-only one): it never expects `web/` beside it, because the
front end is embedded.

With `app\AuroraWish.exe` present, use the launchers in the repository folder:

| Launcher | What it does |
|---|---|
| `Start Aurora Wish.cmd` | Starts the tray host and mounts Aurora Wish behind your desktop icons. Silent apart from a tray notification. |
| `Preview & Controls.cmd` | Ensures the host is running and opens the companion Preview window. |
| `Stop Aurora Wish.cmd` | Cleanly stops the host, waits for it to exit, and restores your normal wallpaper. |

The launchers run `app\AuroraWish.exe`, `app\AuroraWish.exe --preview`, and
`app\AuroraWish.exe --stop`. The installed app uses the same executable without
the launchers; its Start Menu shortcut launches it normally, and **Preview &
Controls** runs it with `--preview`.

- **Tray icon.** The host lives in the notification area as a gold-star icon
  (under the `^` overflow on Windows 10). Left-click it to open Preview &
  Controls; right-click for the menu: **Open preview & controls**, **Next
  sculpture**, **Add photos...**, **Hand gestures (camera)**, **Sound**,
  **Start with Windows**, **Exit**.
- **One host at a time.** Starting again, or opening Preview, reuses the
  running instance. Closing Preview does **not** stop the wallpaper — use the
  Stop launcher, tray **Exit**, or the uninstaller.
- **Switch sculpture without opening a window.** Right-click the tray icon and
  choose **Next sculpture**, or middle-click anywhere on the primary desktop,
  including over desktop icons. Both advance one formation in the order
  Tree → Heart → Snowflake → Greeting → Tree.
- **Command line.** `--preview` opens Preview on start, `--stop` stops a running
  host and waits for it to exit, and `--autostart` starts silently for the
  Windows sign-in task.

### Add photos and photo snow

- **Add photos** from any of three places: tray **Add photos...**, the
  Preview welcome card's **Add photos** button, or the Preview toolbar's
  **Add photo** button. The two Preview buttons are shown only in Preview and
  are disabled while Preview is disconnected. Each opens a multi-select file
  dialog.
- **Supported files:** JPG, JPEG, PNG, WebP, GIF, and BMP, up to **30 MB per
  file** and **60 photos total**. Unsupported, oversized, over-limit, or
  failed copies are skipped and reported in a Preview toast or tray
  notification. Duplicate names get `-2`, `-3`, ... suffixes; existing photos
  are never overwritten.
- **Where photos live:** copies are stored in
  `%LOCALAPPDATA%\AuroraWish\photos` (or under your
  `AURORA_WISH_DATA_DIR` override). Originals are never modified, and new
  photos appear in both the wallpaper and Preview as soon as they are added.
- **Hover behaviour:** photos drift and sway as tiny snowflakes (18–26 px)
  in both Preview and the desktop wallpaper. Rest the pointer on one and it
  grows into a circular photo (180–260 px), stops falling, and straightens;
  only one is enlarged at a time. Move off it and it shrinks and resumes
  falling from where it was. Enlarging is hover-only: clicking, double-clicking,
  scrolling, and hand gestures keep their existing scene behaviour and never
  open or manipulate photos.
- **Clearing the enlarged photo:** moving the pointer off the open photo,
  leaving the window (or the desktop surface, taskbar, or another app on the
  live wallpaper), pointer cancel/blur, disconnecting Preview, or moving onto
  interactive controls (buttons, links, toolbar, welcome card, panels) all
  return it to its small falling state.
- **Reduced motion:** with `prefers-reduced-motion`, snowflakes hold static
  positions and do not rotate, while hover still enlarges them.
- **Removing photos:** there is no delete-photo UI. Stop Aurora Wish, delete
  or move files in `%LOCALAPPDATA%\AuroraWish\photos`, then start it again.
- Photos are served only to the app's own pages through the local
  `https://photos.local` mapping; nothing is uploaded or sent off the device.

### Start with Windows

- The installer's **Start Aurora Wish when I sign in** task writes the exact
  command `"<install dir>\AuroraWish.exe" --autostart` to
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` as value `AuroraWish`.
- Toggle it at any time from the tray: **Start with Windows**. The check mark
  is on only when the stored command exactly matches the currently running
  executable's path with `--autostart`; a missing or stale path shows
  unchecked. Toggling writes the current executable path, so re-toggle after
  moving a portable copy.
- `--autostart` starts silently: no Preview window and no startup balloon. If
  Aurora Wish is already running, an autostart launch does nothing visible.
- The uninstaller removes the `AuroraWish` Run value. If you use the portable
  copy, turn **Start with Windows** off before deleting its folder.

## Controls

| Intent | Webcam gesture | Preview / browser demo | Live desktop (behind icons) |
|---|---|---|---|
| **Move** | Keep a hand in frame; the light follows your index fingertip | Move the mouse; arrow keys / WASD also nudge the orb | Move the cursor over the desktop |
| **Gust** | Sweep an open palm sideways | Sweep the cursor quickly sideways, or press **G** | Not via desktop mouse sweep; press **G** in Preview (relayed) or use the webcam sweep |
| **Glow** | Hold an open palm toward the camera | Hold the left mouse button on the scene, or hold **Space** | Hold the left mouse button on the desktop |
| **Transform** | Hold a closed fist (one change per fist; release and close again) | Double-click the scene, press **N** or **X**, scroll the wheel, or click a formation pill | Middle-click the primary desktop, or tray → **Next sculpture** |

Photo snow is hover-only and does not add any click, keyboard, or gesture
action. Desktop pointer input is forwarded whenever the root window under the
cursor is the desktop (`Progman` / `WorkerW`), including over desktop icons:
hover still enlarges a snowflake, and the other relayed pointer actions work
there too. The relay only reads input and leaves Windows' native icon selection
and double-click behavior untouched.

**Preview / browser demo keys:** `Enter` or `Space` enters the scene from the
title card; `1`–`4` select Tree, Heart, Snowflake, and Greeting directly; `N`
or `X` advances to the next sculpture; arrow keys / `WASD` nudge the orb;
`Space` (held in the scene) glows; `G` gust; `C` toggles hand gestures; `M`
toggles sound; `H` (or the `?` toolbar button) toggles the legend; `F` toggles
fullscreen; `Esc` leaves fullscreen.

The mouse-sweep gust detector (a fast horizontal excursion of about 16% of the
window width inside 340 ms, with a 1.1 s cooldown) is active only in Preview
and the browser demo. On the live desktop, the host forwards only pointer move,
left-button press/release (glow), middle-click (transform), and pointer-leave
events, and only while the root window under the cursor is the desktop
(`Progman` / `WorkerW`); moving over the taskbar or another app stops forwarding
and releases the glow. The relay does not run the mouse-sweep detector, so a
live-desktop Gust comes from the webcam open-palm sweep or from Preview: its
**G** key or mouse sweep sends the host a `gust` command. In the standalone
browser demo, **G** and the mouse sweep gust only that page. The host never
installs hooks and never blocks or injects mouse input.

## Sound

The soundtrack is synthesized live with Web Audio: a generative 72 bpm
music-box lullaby over a soft pad, plus gesture sounds — soft gust whooshes, a
rising wish shimmer, a gather/bloom arpeggio, and a settle chime.

- **Start** is silent by default; enable sound from the tray **Sound** item or
  the speaker button in Preview.
- **Preview & Controls** starts with **Play music** checked; uncheck it to
  enter silent. The speaker button or **M** toggles sound at any time.
- Audio comes from one engine only — the wallpaper page — so Preview never
  double-plays music. If Web Audio is unavailable, the scene keeps working
  silently and the toggle reflects the failure.

## Webcam gestures and privacy

- **Fully local.** Tracking uses vendored `@mediapipe/tasks-vision` 1.5.0 (ES
  bundle + WASM), the MediaPipe `gesture_recognizer.task` model, and the two
  bundled woff2 fonts. All front-end assets are embedded in the executable and
  extracted to `%LOCALAPPDATA%\AuroraWish\web\<build-id>`; they are served only
  from the local virtual origin `https://christmas.local`. Camera frames never
  leave the machine and nothing is recorded or uploaded.
- **One camera owner.** In wallpaper mode the wallpaper page alone opens the
  camera. Preview's camera button sends a command to the host and draws the
  hand skeleton from relayed, normalized landmarks; it never opens a second
  camera.
- **Least privilege.** Camera permission is granted only to
  `https://christmas.local` and only for camera capture. All other WebView2
  permission requests are denied, and navigation is restricted to that origin.
- **Supported poses.** `Open_Palm` (glow + sideways wave) and `Closed_Fist`
  (transform). Other recognized poses only move the pointer; a missing, denied,
  or busy camera leaves Preview's mouse/keyboard controls and the live
  desktop's mouse relay (move, glow, transform) working. Gesture thresholds
  live in `web/js/gestures.js`.
- **Hardware note.** This build PC has no webcam. The software pipeline was
  verified with Chrome's fake camera device (model loads, camera activates,
  frames are processed, Stop releases tracks) and the no-camera fallback is
  verified on this PC; real-hand pose accuracy has not been hardware-tested.

## Project structure

```
host/                     .NET 8 WinForms host (published as a self-contained single exe)
  AuroraWish.csproj       net8.0-windows, win-x64, WebView2 package, embeds ..\web\**\*
  Program.cs              --preview / --stop / --autostart, single-instance mutex, named events
  HostApplication.cs      tray, embedded-asset extraction, photo store, autostart, state, status/log
  DesktopHost.cs          off-screen WebView2 form attached under WorkerW/Progman
  PreviewForm.cs          normal companion window + fullscreen handling
  InputRelay.cs           16 ms cursor/button poll, gated to the desktop surface
  NativeMethods.cs        Win32 P/Invoke
web/                      offline front end, embedded in the exe; served at https://christmas.local
  index.html, style.css, snowflake.svg
  js/main.js              standalone / preview / wallpaper contexts, photo + pointer wiring
  js/photos.js            falling photo snowflakes, preload, hover/open/close state
  js/engine.js            WebGL2 sky, aurora, stars, particles, bloom, physics
  js/formations.js        deterministic 12,000-particle target generators
  js/gestures.js          pure wave / open-palm / fist / pointer state machine
  js/hands.js             MediaPipe GestureRecognizer camera controller
  js/audio.js             Web Audio music box + gesture effects
  fonts/                  Great Vibes + Cormorant Garamond woff2 subsets and licenses
  vendor/mediapipe/       pinned Tasks Vision bundle, WASM, model, license notes
installer/
  AuroraWish.iss          per-user Inno Setup script: files, shortcuts, Run value, uninstaller
  build-installer.ps1     publishes app\AuroraWish.exe, then builds dist\AuroraWish-Setup.exe
tests/                    unit, browser, contract, coordinate, relay, host, autostart, installer smokes
docs/                     design and plan records, screenshots
*.cmd                     Start / Preview & Controls / Stop launchers
app/                      publish output: AuroraWish.exe (generated, git-ignored)
dist/                     installer output: AuroraWish-Setup.exe (generated, git-ignored)
```

Runtime data (default `%LOCALAPPDATA%\AuroraWish`, never the repo or install
folder):

| Path | Contents |
|---|---|
| `photos\` | Your added photo copies. The only folder with user content; preserved on uninstall. |
| `web\<build-id>\` | Front end extracted from the embedded resources on first run (`.extracted` marker); older build folders are cleaned best-effort. |
| `status.json` | Diagnostic snapshot refreshed twice per second. |
| `logs\host.log` | Lifecycle, state, skipped-photo reasons, and errors. |
| `webview2\wallpaper\`, `webview2\preview\` | WebView2 user-data profiles for the two pages. |

Set `AURORA_WISH_DATA_DIR` to a non-empty path to override the data root for
tests or isolated portable runs. All host test scripts use temporary data
directories and restore any HKCU Run value they touch, so they never modify
real user photos.

## Build from source

Building needs the .NET 8 SDK (or a newer SDK targeting `net8.0-windows`).
NuGet restore requires network access at build time; the runtime is offline.

```powershell
# Compile check -> host\bin\Release\net8.0-windows\win-x64\AuroraWish.exe
dotnet build host\AuroraWish.csproj -c Release

# Self-contained single-file executable -> app\AuroraWish.exe
dotnet publish host\AuroraWish.csproj -c Release -o app
```

The project file sets `win-x64`, self-contained, single-file, native-library
extraction, and compression. The existing build emits a harmless MSB3277
warning about an unused WPF reference assembly. The WebView2 NuGet package is
pinned to `Microsoft.Web.WebView2` `1.0.4402.50`, and the published executable
is about 86 MB. Embedded assets are baked in at publish time, so republish
after changing anything under `web\`.

### Build the installer

Install [Inno Setup 6](https://jrsoftware.org/isinfo.php) so `ISCC.exe` is on
`PATH` or in a standard install location (for example
`winget install --id JRSoftware.InnoSetup --exact --silent --accept-package-agreements --accept-source-agreements`),
then:

```powershell
pwsh -NoProfile -File installer\build-installer.ps1
```

The script publishes `app\AuroraWish.exe` and compiles
`installer\AuroraWish.iss` into `dist\AuroraWish-Setup.exe`, failing if the
installer is missing. The setup bundles only the published exe and `LICENSE`.

## Testing

The unit and contract tests need Node 22 and a local Chrome or Edge for the
browser-driven ones. Host, autostart, and installer smokes run the real Windows
app/WebView2 and modify desktop state briefly; run them on an interactive
desktop where you can tolerate focus/window changes.

```powershell
npm test                                         # Node unit tests
npm run preview-test                             # mock host contract + photo snow hover/add-photo coverage
npm run smoke                                    # headless Chrome/Edge via CDP: scene, gestures, audio, camera
npm run coords-test                              # normalized pointer mapping at simulated 125% DPI
npm run relay-test                               # real host: hand relay + seeded photo + preview hover
pwsh -NoProfile -File tests\host-smoke.ps1       # real host: embedded assets, preview lifecycle, desktop input
pwsh -NoProfile -File tests\autostart-smoke.ps1  # real host: --autostart silence, exact Run command, stale path
pwsh -NoProfile -File tests\installer-smoke.ps1  # silent install, reinstall while running, uninstall keeps data
```

For the clean-folder check, copy only the executable to an empty temp folder
(no `web\` beside it) and point the host smoke at it:

```powershell
$clean = Join-Path $env:TEMP 'AuroraWish-clean-check'
New-Item -ItemType Directory -Force $clean | Out-Null
Copy-Item app\AuroraWish.exe $clean
pwsh -NoProfile -File tests\host-smoke.ps1 -ExePath (Join-Path $clean 'AuroraWish.exe')
Remove-Item -Recurse -Force $clean
```

| Test | What it verifies |
|---|---|
| `tests/gestures.test.mjs` | Pure wave, open-palm, fist, and pointer state machines. |
| `tests/formations.test.mjs` | Deterministic particle formations, bounds, tree star/base, heart symmetry, snowflake six-fold symmetry, greeting fallbacks. |
| `tests/browser-smoke.mjs` | Serves `web/` on loopback and drives headless Chrome with WebGL: pointer, glow, gust, transform, rapid-retarget stability, AudioContext start and toggle via toolbar/M, no-camera and fake-camera paths (including a delayed-camera stop/start race), and hidden add-photo buttons in standalone mode. Fails on any console/page error or third-party runtime request. Writes 1920×1080 captures to `tests/artifacts/`. |
| `tests/preview-contract.test.mjs` | Injects a mock `chrome.webview` bridge: preview commands and state, relayed hand landmarks, clearing on empty frames, stale camera state, disconnect handling, and a visible fallback when WebGL is disabled. Also covers the photo layer: welcome/toolbar add-photo commands and disabled-when-disconnected state, message routing, seeded photo rendering, hovering a snowflake to open it (`size === openSize >= 180`), closing it on pointer-away/interactive controls, and deterministic `photos.js` edge cases. |
| `tests/wallpaper-coords.test.mjs` | Loads the wallpaper page at a simulated 1536×864 CSS viewport (125% scale on 1920×1080); normalized host pointer messages land in the right place with correct DPI mapping. |
| `tests/host-relay-smoke.mjs` | Starts the real host with two opt-in loopback WebView2 DevTools ports (`AURORA_WEBVIEW_DEBUG_PORT` for wallpaper, `AURORA_WEBVIEW_PREVIEW_DEBUG_PORT` for preview) and a fresh temp data dir (or an explicit `AURORA_WISH_DATA_DIR`, which it leaves in place). Seeds `photos\test photo.png` and `notes.txt`, checks `photoCount === 1` and extracted embedded web, drives both pages over CDP for hand-frame relay, malformed-frame rejection, recovery, photo delivery to preview and wallpaper, and preview hover open/close. |
| `tests/host-smoke.ps1` | Uses `app\AuroraWish.exe` when present (else the Release dev exe, building if needed) with a temp data dir. Verifies embedded web extraction under that data dir, single instance and preview lifecycle, Win32 parent chain and styles (`WorkerW`/`Progman`, `WS_CHILD`, no `WS_POPUP`), real desktop mouse input, middle-click transform, taskbar gating, clean Stop, wallpaper restore, and that HKCU Run `AuroraWish` is unchanged. `-ShellOnly` runs only the preview/lifecycle phase; `-ExePath <path>` runs a specific copy. |
| `tests/autostart-smoke.ps1` | Backs up HKCU Run `AuroraWish`, uses a temp data dir and `app\AuroraWish.exe`, and checks `--autostart` stays silent with preview closed: missing Run value → `autostart=false`; exact `"<exe>" --autostart` command → `true`; stale path → `false`; duplicate autostart launches do not open Preview. Restores the original Run value and removes temp data. |
| `tests/installer-smoke.ps1` | Refuses to run over a pre-existing Aurora Wish install/default install folder/shortcuts/uninstall entry, and backs up HKCU Run `AuroraWish`. Silently installs `dist\AuroraWish-Setup.exe` to a temp folder with the autostart task, checks exe, `LICENSE`, uninstaller, Start Menu shortcuts, exact Run command, no `web\` folder, and no desktop shortcut, launches the installed exe with a temp data dir and verifies extracted web, drops a photo sentinel, reinstalls over the running host, then uninstalls while running. Asserts the process stops, exe/shortcuts/Run value are removed, and the data directory with the photo sentinel survives; cleans up temp files and restores Run. |

> **Note:** `tests\host-smoke.ps1` temporarily minimizes all windows with Shell
> `MinimizeAll` and restores them with `UndoMinimizeAll`. Do not run it while
> you need the desktop untouched.

Test artifacts are written to `tests/artifacts/` (git-ignored). The manual
screenshot check of add-photo and hover on the live desktop is not replaced by
the automated preview/relay tests.

## How it works

- **One host process owns everything.** The embedded front end is extracted to
  `%LOCALAPPDATA%\AuroraWish\web\<build-id>` and mapped to the virtual origin
  `https://christmas.local` (a secure context for `getUserMedia`, with no HTTP
  server process). The photos folder is mapped to `https://photos.local`; both
  mappings deny CORS access by other origins. The wallpaper window is
  reparented beneath the desktop icon view — a sibling `WorkerW` after the one
  hosting `SHELLDLL_DefView`, with a `Progman` fallback for the raised desktop
  — and hidden from the taskbar and Alt+Tab.
- **Preview is a companion controller, not an independent demo.** It sends
  commands (`setFormation`, `next`, `setCamera`, `setSound`, `gust`, `glow`,
  `addPhotos`) to the host, which forwards scene commands to the wallpaper
  page; state returns as `hostState`. Photo commands are accepted only from
  Preview, never from the wallpaper page. The camera and audio engines live
  only in the wallpaper page.
- **Photo snow.** The host scans `photos\` at startup and after each add,
  publishes lightweight `{id, name, url}` descriptors to both pages as a
  `photos` message, and ignores non-image files. Each page preloads photos and
  layers falling snowflake elements over the scene; a pointer over a snowflake
  feeds the same hit-test whether it comes from DOM pointer events in Preview
  or the host's normalized `pointer` relay over the wallpaper. Hover never
  changes the gesture state machine.
- **DPI-correct input.** Pointer messages are normalized 0..1 from host to
  wallpaper page and then multiplied by the page's CSS viewport, so 125%/150%
  Windows display scaling lands the orb on the real cursor.
- **Status and logs.** `status.json` in the data root is refreshed twice per
  second with `{pid, attached, parentClass, pointerEvents, transforms,
  pointerOnDesktop, lastInputEvent, formation, photoCount, camera,
  cameraReason, sound, autostart, previewOpen, previewReady, engineError,
  hostHwnd, previewHwnd, wallpaperReady}`. `logs\host.log` records lifecycle,
  state, photo add/skip reasons, autostart update failures, and errors only —
  never pointer coordinates or camera data.
- **Locked down.** New WebView2 windows, downloads, context menus, devtools,
  zoom, and all permissions except camera capture for `https://christmas.local`
  are blocked.

## Limitations and troubleshooting

- **Why a background process?** Windows has no native animated-wallpaper API;
  Settings → Personalization accepts only static images or slideshows. Like
  other live-wallpaper tools, Aurora Wish renders in Explorer's wallpaper layer
  through a running host. It is hidden whenever windows cover the desktop and
  does not appear on the lock screen or at sign-in.
- **Multi-monitor is not supported.** The wallpaper is rendered on the primary
  display only; other monitors keep the normal Windows wallpaper. There is no
  auto-updater and the installer is not code-signed, and Explorer-restart
  auto-recovery is not implemented.
- **Wallpaper not visible behind icons?** Check
  `%LOCALAPPDATA%\AuroraWish\logs\host.log` for `Desktop attach
  attached=True parent=WorkerW` (or `Progman`). If attaching failed, Preview &
  Controls still opens from the tray. Make sure the desktop is actually visible
  on the primary display.
- **Explorer restart.** The host does not re-attach automatically if
  `explorer.exe` restarts; start Aurora Wish again (Start launcher, Start Menu
  **Aurora Wish**, or tray icon) or Stop then Start. If the shell looks wrong
  after a forced kill, restart Explorer or sign out and back in; no permanent
  wallpaper changes were made.
- **Tray icon hidden.** Windows 10 puts new notification icons in the `^`
  overflow. Drag the gold star onto the taskbar to keep it visible.
- **Autostart not checked?** The tray check turns on only when the Run value
  exactly matches the current executable path with `--autostart`. If you moved
  the app or toggled from another copy, turn **Start with Windows** off and back
  on. Sign-in starts are silent by design — look for the tray icon, and confirm
  `autostart` in `status.json`.
- **Photos not showing?** Use JPG, JPEG, PNG, WebP, GIF, or BMP under 30 MB each
  (60 photos max). Check `logs\host.log` for `Skipped photo` or copy errors.
  To remove photos, stop the app and delete files from the `photos` folder in
  the data root.
- **No sound?** Check the tray **Sound** toggle or the Preview speaker button.
  The host passes `--autoplay-policy=no-user-gesture-required`; if Web Audio
  cannot start, the scene stays silent and the toggle reflects the failure.
- **Camera prompts or failures.** A missing, denied, or busy camera shows a
  short message in Preview and leaves Preview's mouse/keyboard controls and the
  live desktop's mouse relay working; wallpaper mode reports
  `camera: "unavailable"` in `status.json` and keeps running. It does not prompt
  repeatedly.
- **Uninstall / rollback.** Uninstall Aurora Wish to stop the host and remove
  the installed program, shortcuts, and autostart value. Your photos and other
  data remain in `%LOCALAPPDATA%\AuroraWish`; delete that folder manually to
  remove them completely. For the portable build, stop the host (Stop launcher
  or tray Exit) and delete `app\` (and the data folder if desired). Your
  original Windows wallpaper returns as soon as the host exits.

## Credits and licenses

- **Great Vibes** (TypeSETit) and **Cormorant Garamond** (Christian Thalmann):
  SIL Open Font License 1.1. The subset woff2 files and license texts are in
  `web/fonts/`.
- **MediaPipe Tasks Vision** © Google LLC, Apache-2.0. The vendored bundle,
  WASM, model, and license notes are in `web/vendor/mediapipe/`.
- The particle formations, shaders, gesture state machine, audio engine, host,
  and artwork were written for this project.
- **Aurora Wish** is released under the [MIT License](LICENSE). Third-party
  components remain under their respective licenses listed above.
