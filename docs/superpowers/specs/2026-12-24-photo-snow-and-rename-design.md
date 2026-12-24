# Aurora Wish — Photo Snowflakes, Embedded Web, Installer & Autostart Design

- Date: 2026-12-24
- Status: Approved — 2026-12-24
- Scope: rename the shipped app to **Aurora Wish**; add user photos that fall as tiny snowflakes and enlarge only while the mouse pointer is on them; embed all web assets in the exe; ship a Windows installer; add start-with-Windows support.

## Intent

Three requests from the user:

1. The app is still shipped as `ChristmasWallpaper.exe` / `Christmas Wallpaper` launchers even though the in-app brand is already Aurora Wish. Finish the rename.
2. In the app UI the user can add photos. When photos exist, they fall randomly as very small snowflakes. Only when the mouse pointer is on a snowflake does that photo enlarge. This part has **no hand-gesture commands**.
3. The app is distributed as a GitHub Release, not only run from this repo. The web resources must be embedded in the exe, there must be an installer version, and the app must support starting with Windows.

## Goals

- **Add photos** is reachable from the app's real control surfaces: the tray menu (works without opening Preview & Controls), a secondary button on the welcome screen, and the Preview & Controls toolbar. Each opens a native image picker and accepts one or more images.
- Added photos persist locally and appear in both the Preview & Controls window and the real desktop wallpaper.
- Each photo is rendered as a tiny ice-white snowflake with the photo in its center, falling at a random horizontal position and speed with gentle sway.
- Hovering the snowflake with the mouse enlarges that photo; moving the pointer away shrinks it and resumes the fall. No click, keyboard shortcut, or hand gesture is needed or added for photos.
- All web assets (HTML, CSS, JS, fonts, MediaPipe vendor files, snowflake SVG) are embedded in `AuroraWish.exe`; the exe runs without a repo checkout or a `web/` folder next to it.
- A per-user Windows installer installs the app, creates Start Menu shortcuts, registers an uninstaller, and offers a start-with-Windows option.
- Start with Windows is also a checkable tray-menu setting, so users can change it after installation.
- The shipped executable, installer, launchers, tray tooltip, tests, and current README all use the Aurora Wish name.

## Non-goals

- No cloud upload, account, sharing, editing, cropping, captions, or album UI.
- No delete/clear-photo UI in this version. Removing photos is done by deleting the local photo folder while the app is stopped.
- No hand-gesture, keyboard, or click command for photos. Existing gestures and controls keep their current behavior.
- No changes to the particle engine, formations, audio, camera, or desktop-attach behavior.
- No compatibility launchers for the old names; old launchers are replaced.
- No auto-updater, no code signing, no per-machine/all-users install, and no MSI in this version. The installer is unsigned; Windows SmartScreen may warn until a certificate is configured.

## Constraints

- Windows 10/11 x64 with WebView2; everything stays local and offline.
- The web folder is about 37 MB (MediaPipe wasm/task files dominate). Embedding it increases the exe size; extraction to disk is needed because WebView2's virtual-host folder mapping takes a folder path.
- The app must not depend on the repo or install directory being writable. Runtime data goes in `%LOCALAPPDATA%\AuroraWish`: extracted web assets, logs, status, WebView2 user-data folders, and photos. Photos specifically go in `%LOCALAPPDATA%\AuroraWish\photos` so they survive app updates and uninstall-by-replace.
- The wallpaper window sits behind desktop icons and does not receive DOM mouse events. Its pointer position arrives from the host `InputRelay` as normalized coordinates. Hover must therefore work from two pointer sources: DOM pointer events in Preview/standalone, and host `pointer` messages in wallpaper mode.
- Preview and wallpaper are separate WebView2 environments with separate user-data folders, so they do not share `localStorage` or IndexedDB. The host must own the photo list and broadcast it.
- WebView2 web messages are not suitable for shipping image bytes. Photos are served as files through a virtual host mapping; messages carry only small descriptors.
- No new runtime dependencies. Inno Setup 6 (`ISCC.exe`) is a build-time tool for the installer; WinForms `OpenFileDialog`, native DOM/CSS/SVG, and the existing host bridge cover the rest.

## Approaches considered

### Rendering

- **A. DOM overlay layer (chosen).** A fixed, pointer-transparent layer above the WebGL canvas holds one DOM snowflake per photo. CSS/SVG draws the snowflake and photo; a small JS module animates positions and performs hit-testing. It reuses browser compositing, gives smooth size transitions, and needs no WebGL changes. The same hit-test is fed by DOM pointer events or host pointer messages.
- **B. WebGL textured quads.** More integrated with the particle scene, but needs texture upload, shader/render-pass changes, and engine-side hit-testing. Much larger risk to the existing renderer for no visible gain.
- **C. Canvas 2D overlay.** Workable, but requires manual image drawing, scaling, and hit-testing, with no CSS transitions. More code than A.

### Photo storage and sync

- **A. Host-owned photo folder + virtual host + broadcast (chosen).** The host copies picked files into `%LOCALAPPDATA%\AuroraWish\photos`, serves them at `https://photos.local/<file>`, and broadcasts a small `photos` descriptor list to both windows. Persistent across app updates, shared, and avoids large bridge messages.
- **B. Browser storage + data URLs.** No host changes, but preview and wallpaper have separate storage, image bytes hit message/storage limits, and the wallpaper would not see preview-added photos.
- **C. `<input type="file">` + object URLs only.** Simplest, but photos vanish on reload and never reach the wallpaper.

### Snowflake look

- **A. Snowflake frame with circular photo (chosen).** A six-arm ice-white SVG snowflake with a circular photo in its center. At rest it is a tiny snowflake; on hover the whole snowflake grows and the photo becomes clearly visible. Faces stay recognizable.
- **B. Photo clipped to a snowflake silhouette.** More literal, but a six-arm crop hides most of a portrait when enlarged.
- **C. Plain circular photo with a small snowflake badge.** Less distinctive and less faithful to "snowflake style".

### Embedding web assets

- **A. Embedded resources extracted to LocalAppData (chosen).** Add every file under `web/` as an `EmbeddedResource` with a logical name. On startup the host extracts them to `%LOCALAPPDATA%\AuroraWish\web\<build-id>` and maps `christmas.local` to that folder. No build-time zip tool, no runtime repo dependency, and WebView2 keeps using its fast folder mapping.
- **B. Embed a zip of `web/` and extract it.** Similar runtime behavior, but needs an extra build step to create the zip. Not worth the extra moving part.
- **C. Serve resources in memory with `WebResourceRequested`.** No extraction, but requires intercepting every request and returning streams; more code and more risk for fonts/wasm range requests.

### Installer

- **A. Inno Setup 6, per-user install (chosen).** One `AuroraWish-Setup.exe`, no admin prompt, installs under `%LOCALAPPDATA%\Programs\AuroraWish`, creates Start Menu shortcuts and an uninstaller, and writes the optional HKCU Run entry. Standard, small script, easy to build in CI.
- **B. WiX/MSI.** More enterprise-friendly, but heavier tooling and more ceremony than this app needs.
- **C. NSIS.** Capable, but Inno Setup's built-in tasks/registry/uninstall support is simpler for this case.

### Autostart

- **A. HKCU Run registry value + installer task + tray toggle (chosen).** No admin rights, visible in Task Manager's Startup tab, easy to toggle at runtime, and the installer can offer it as a checked task.
- **B. Startup-folder shortcut.** Also per-user, but toggling means creating/deleting a `.lnk` file; registry is simpler and easier to inspect.
- **C. Task Scheduler.** Overkill; adds complexity and can behave differently under elevation.

Chosen combination: **DOM overlay + host-owned photos + snowflake frame + embedded resources + Inno Setup per-user + HKCU Run**.

## Design

### 1. App rename

- Rename `host/ChristmasWallpaper.csproj` to `host/AuroraWish.csproj`; set `<AssemblyName>AuroraWish</AssemblyName>` and `<Version>1.0.0</Version>` (the root namespace is already `AuroraWish`).
- Publish output becomes `app/AuroraWish.exe`. Remove the old `app/ChristmasWallpaper.exe` after the new build is verified.
- Replace launchers:
  - `Start Christmas Wallpaper.cmd` → `Start Aurora Wish.cmd`
  - `Stop Christmas Wallpaper.cmd` → `Stop Aurora Wish.cmd`
  - `Preview & Controls.cmd` keeps its name and points at `app\AuroraWish.exe --preview`.
- Tray tooltip `"Aurora Wish — Christmas Wallpaper"` becomes `"Aurora Wish"`. Other visible titles already say Aurora Wish; verify no old user-facing name remains.
- Update current tests (`tests/host-smoke.ps1`, `tests/host-relay-smoke.mjs`) and current `README.md` build/launcher/exe references. Historical design/plan documents under `docs/superpowers/` are left as history.

### 2. Embedded web assets and runtime data

- `host/AuroraWish.csproj` embeds every file under `..\web\**\*` as an `EmbeddedResource` with logical name `web/%(RecursiveDir)%(Filename)%(Extension)`. This includes `index.html`, `style.css`, `js/*`, `fonts/*`, `vendor/mediapipe/*`, and the new `snowflake.svg`. The old `FindRepoRoot()` / `_repoRoot` lookup is removed.
- Runtime data root: `_dataDir = %LOCALAPPDATA%\AuroraWish` (created on startup).
  - `_webRoot = _dataDir\web\<build-id>`; `<build-id>` is derived from the assembly's module version id (changes every build). On startup, if the folder or its `.extracted` marker is missing, extract all embedded `web/` resources there, creating subdirectories and writing the marker last. Best-effort delete older `web\*` folders. If extraction fails, startup shows the existing error dialog.
  - `_logsDir = _dataDir\logs`, `_statusPath = _dataDir\status.json`, `_logPath = _dataDir\logs\host.log`, `_wallpaperUdf = _dataDir\webview2\wallpaper`, `_previewUdf = _dataDir\webview2\preview`, `_photosDir = _dataDir\photos`.
- `ConfigureCore` maps `christmas.local` to `_webRoot` and `photos.local` to `_photosDir`; navigation remains restricted to `https://christmas.local/`.
- The published `AuroraWish.exe` is self-contained: it runs from any folder without `web/` next to it. The repo's `web/` folder remains the source that gets embedded at build time.
- `Program.cs` accepts `--autostart` in addition to `--preview` / `--stop`; `HostApplication` skips the startup "Aurora Wish is alive" balloon when launched with `--autostart`.

### 3. Host photo store and bridge

- `_photosDir = %LOCALAPPDATA%\AuroraWish\photos`, created on startup; `_photos` is the current descriptor list.
- Allowed extensions: `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`, `.bmp`. Limits: 30 MB per file, 60 photos total. Invalid, oversized, or over-limit files are skipped with a short notice.
- Photo descriptor: `{ id, name, url }`, where `id` is the stored file name, `name` is the original base name, and `url` is `https://photos.local/<URI-escaped file name>`.
- On startup the host enumerates the folder (allowed extensions, oldest first) and sends `{ type: "photos", photos: [...] }` when the wallpaper is ready and when the preview is ready.
- The tray menu gets an **Add photos...** item. It calls the host dialog directly, so a user who never opens Preview & Controls can still add photos.
- Preview sends `{ type: "command", action: "addPhotos" }` from the welcome-screen button or the toolbar button. Host handles it only from the preview window: opens a multiselect `OpenFileDialog` with an image filter, copies selected files into `_photosDir` with sanitized unique names (never overwriting), re-enumerates, and broadcasts the new `photos` list to both windows. Copy failures are logged and reported in a `photoNotice` message.
- `photoNotice` (`{ type: "photoNotice", message }`) is shown as a toast in the preview. `photoCount` is added to `%LOCALAPPDATA%\AuroraWish\status.json` for diagnostics and tests.
- No delete message in this version.

### 4. Web UI and rendering

- `web/index.html`:
  - Add `<div id="photoLayer" class="photo-layer" aria-hidden="true"></div>` after `#grain`.
  - Add a secondary `Add photos` button (`#introAddPhotoBtn`, `.cta.secondary`) to the welcome-screen actions, and an `Add photo` button (`#addPhotoBtn`, `.pill`) in the toolbar after the divider, with a small photo/plus icon and the label `Add photo`. Both are visible only in preview mode and disabled while the preview is disconnected.
- `web/snowflake.svg`: a new six-arm ice-white snowflake asset with branches and a soft center, used as the snowflake frame.
- `web/style.css`:
  - `.photo-layer` is fixed, inset 0, `pointer-events: none`, `overflow: hidden`, `z-index: 9` (above the title, below hint/toolbar/hand panel/intro).
  - Each snowflake is positioned at its center with `translate3d`; its size wrapper transitions width/height (~220 ms) between the tiny base size (18–26 px) and the enlarged size (`clamp(180px, 28vmin, 260px)`). The photo is a circular element centered inside the snowflake, 50% of its size, `background-size: cover`, with a thin ice border. The snowflake frame is the SVG background.
  - Hidden while the intro overlay is open (`body[data-entered="false"]`), so photos appear once the user enters the scene.
- `web/js/photos.js` (new module): `createPhotoSnow({ layer, reducedMotion })` returns `{ setPhotos, setPointer, clearPointer, resize, getState }`.
  - `setPhotos(list)` validates descriptors, preloads each image, and creates one snowflake per photo. Invalid or failed images are skipped. Calling it again rebuilds the set.
  - Each snowflake gets a random horizontal position, initial vertical position, fall speed (about 16–38 px/s), sway amplitude/frequency, and slow rotation. It falls downward with a gentle sine sway; when it leaves the bottom it respawns above the top at a new random x/speed. With `prefers-reduced-motion`, snowflakes are placed statically and do not fall or rotate; hover still enlarges.
  - `setPointer(x, y)` is the only hover input. If a snowflake is already open, it stays open while the pointer is inside its enlarged radius; otherwise the nearest snowflake whose tiny radius (at least 12 px) contains the pointer becomes open. Only one photo is open at a time.
  - When opened, that snowflake pauses, stops swaying/rotating, is nudged inside the viewport if near an edge, and grows to the enlarged size. When the pointer leaves, it shrinks and resumes falling from its current position.
  - `clearPointer()` closes any open photo. `resize()` updates the viewport and clamps positions. `getState()` returns `{ count, hoveredId, items: [{ id, x, y, size, openSize, hovered }] }` for tests.
- `web/js/main.js`:
  - Import and create `photoSnow` after the engine; add `photoLayer`, `addPhotoBtn`, and `introAddPhotoBtn` to `els`.
  - Handle `photos` in both preview and wallpaper host-message paths; handle `photoNotice` in preview with `showToast`.
  - Feed `photoSnow.setPointer` from the existing DOM `pointermove` path (only when entered, not over interactive UI) and from the wallpaper `pointer` host message (normalized × viewport). Clear it on `pointerLeave`, `releaseLocalPointers`, interactive targets, and preview disconnect.
  - `addPhotoBtn` and `introAddPhotoBtn` clicks send `previewSend('addPhotos')`; `updatePreviewCommandButtons` disables both when disconnected.
  - Include `photos: photoSnow.getState()` in `window.__aurora.getState()`.
  - No changes to gesture handling: hand signals never touch `photoSnow`.

### 5. Installer

- New `installer/AuroraWish.iss` for Inno Setup 6, built by `installer/build-installer.ps1` (publishes `app\AuroraWish.exe`, then runs `ISCC.exe`).
- Per-user install: `PrivilegesRequired=lowest`, `DefaultDirName={autopf}\AuroraWish`, x64 only, stable `AppId`, `AppName=Aurora Wish`, `AppVersion=1.0.0`, `OutputDir=..\dist`, `OutputBaseFilename=AuroraWish-Setup`.
- Files: `..\app\AuroraWish.exe` and `..\LICENSE` (MIT notice). The exe already contains all web assets; no `web/` folder is installed.
- Tasks:
  - `autostart`: "Start Aurora Wish when I sign in", checked by default on first install (`checkedonce`).
  - `desktopicon`: optional desktop shortcut, unchecked by default.
- Icons: Start Menu group `Aurora Wish` with `Aurora Wish`, `Preview & Controls` (runs `AuroraWish.exe --preview`), and `Uninstall Aurora Wish`; optional desktop shortcut for `Aurora Wish`.
- Registry: HKCU `Software\Microsoft\Windows\CurrentVersion\Run`, value `AuroraWish` = `"{app}\AuroraWish.exe" --autostart`, `uninsdeletevalue`, attached to the `autostart` task.
- Upgrade/uninstall safety: a small `[Code]` `PrepareToInstall` runs `{app}\AuroraWish.exe --stop` if present; `[UninstallRun]` runs the same before removing files. `[Run]` offers to launch the app after install (`postinstall skipifsilent`).
- Uninstall removes the installed exe, shortcuts, and autostart value; it leaves `%LOCALAPPDATA%\AuroraWish` (photos, logs, extracted web) in place by default. README explains how to delete that folder manually.
- Build output: `dist/AuroraWish-Setup.exe` (git-ignored). The installer is unsigned; code signing is a later release step.

### 6. Start with Windows

- Host helper reads/writes HKCU `Software\Microsoft\Windows\CurrentVersion\Run` value `AuroraWish`. The expected command is `"<current exe path>" --autostart`; the check is true only when the stored command matches the current exe path.
- Tray menu gets a checkable **Start with Windows** item. Clicking toggles the registry value, updates the check, and shows a short balloon confirmation. `UpdateTrayChecks` refreshes it from the registry.
- The installer's `autostart` task writes the same value; the tray toggle can turn it off/on later without reinstalling.
- `status.json` includes `autostart` (bool) for diagnostics and tests.
- Autostart launches the app silently in the tray (`--autostart` suppresses the startup balloon); the wallpaper mounts as usual.

### 7. Behavior summary

- User installs `AuroraWish-Setup.exe`; Start Menu shortcuts and optional autostart are created. On first launch the exe extracts its embedded web assets to `%LOCALAPPDATA%\AuroraWish\web\<build-id>` and starts the wallpaper.
- User adds photos from the tray menu, the welcome screen, or the Preview & Controls toolbar, and picks images. They are copied to `%LOCALAPPDATA%\AuroraWish\photos` and immediately appear as tiny snowflakes in both the preview and the desktop wallpaper. The tray path works even if Preview & Controls was never opened.
- Snowflakes drift down at random positions/speeds. Moving the mouse onto one enlarges that photo in place; moving away shrinks it and it continues falling.
- In wallpaper mode the same hover works from the host's desktop pointer relay; moving onto the taskbar or another window sends `pointerLeave` and closes the photo.
- No gesture command is added for photos. Existing hand gestures continue to control only the original scene behaviors.
- Start with Windows can be set in the installer or toggled later from the tray menu.

## Files expected to change

- Host: `host/ChristmasWallpaper.csproj` → `host/AuroraWish.csproj` (embedded resources, version), `host/HostApplication.cs` (LocalAppData paths, web extraction, photo store, tray menu items, autostart, dialog, bridge, tooltip), `host/Program.cs` (`--autostart`).
- Web: `web/index.html`, `web/style.css`, `web/js/main.js`, new `web/js/photos.js`, new `web/snowflake.svg`.
- Installer: new `installer/AuroraWish.iss`, new `installer/build-installer.ps1`.
- Launchers: rename Start/Stop, update `Preview & Controls.cmd`.
- Tests/docs: `tests/host-smoke.ps1`, `tests/host-relay-smoke.mjs`, `tests/preview-contract.test.mjs` (photo contract coverage), `README.md`, `.gitignore` (`dist/`).
- Build output: `app/AuroraWish.exe`, `dist/AuroraWish-Setup.exe`; remove old `app/ChristmasWallpaper.exe`.

## Verification

- `npm test` (existing unit tests plus photo contract coverage).
- Preview contract test: send a `photos` message with a tiny test image; assert one snowflake appears, pointer over its center opens it (`hoveredId` set, size grows), pointer away closes it, and no gesture/camera/audio path is touched.
- Browser smoke: enter standalone scene, inject photos via the exposed test hook or a preview-mode mock, capture a screenshot of falling snowflakes and an enlarged hover photo; assert no console/page errors.
- Host smoke: build/publish `AuroraWish.exe`, verify launchers and tray tooltip, verify a seeded `%LOCALAPPDATA%\AuroraWish\photos` image is served and broadcast to the preview (and wallpaper), verify the exe runs from a clean folder with no `web/` next to it, and verify Stop restores the desktop. Tests back up and restore any existing user data they touch.
- Installer check: build `dist/AuroraWish-Setup.exe`; silent install to a test directory; verify installed exe, Start Menu shortcuts, uninstaller, and HKCU Run value; launch installed app and confirm the UI loads from embedded assets; silent uninstall and confirm app files/shortcuts/autostart value are removed while user photos remain.
- Autostart check: verify tray toggle writes/removes the HKCU Run value and `status.json` reflects it; verify `--autostart` launch stays silent.
- Manual/CUA check of the real **Add photo** file dialog, preview hover, and wallpaper hover; capture screenshots.
- Final grep for `ChristmasWallpaper` / `Christmas Wallpaper` in current source, tests, launchers, installer, and README (historical docs excluded).

## Open decisions taken as defaults

- Photos are added from the tray menu, the welcome screen, and the Preview & Controls toolbar. The wallpaper layer itself has no toolbar (it sits behind desktop icons); the tray is its control surface.
- Photos persist in `%LOCALAPPDATA%\AuroraWish\photos` and are shared by preview and wallpaper.
- One snowflake per photo; no duplicate copies.
- Snowflake frame with circular photo (not a snowflake-shaped crop).
- No delete UI in this version.
- Installer is per-user (no admin), Inno Setup 6, unsigned; autostart task checked by default; tray toggle available.
- Runtime data (extracted web, logs, status, WebView2 profiles, photos) lives in `%LOCALAPPDATA%\AuroraWish`; uninstall keeps user photos.
- No auto-updater or code signing in this version.

## Approval Record

- Status: APPROVED
- Approved by: user
- Date: 2026-12-24
- Exact words: "approve" (m00301), after this design was presented for review.
- Approved version SHA-256: `C05523C06D734640AD830423AA3F698AE2CF3504D2ABFF471F2B75061300DCF6`.

## Plans

- Current plan: [Photo snow, embedded web, installer & autostart implementation plan](../plans/2026-12-24-photo-snow-embed-installer.md), approved 2026-12-24.

This plan is a preliminary plan only: later agents may challenge it and propose revisions, but must not modify the original plan file; revisions require user approval and a new version, and the original stays archived for rollback.
