# Aurora Wish — Photo Snow, Embedded Web, Installer & Autostart Implementation Plan

**Contract**
- Status: APPROVED
- Spec: [Photo snow, embedded web, installer & autostart design](../specs/2026-12-24-photo-snow-and-rename-design.md) (approved 2026-12-24).
- Approval record: user said "approve. 1" on 2026-12-24 (m00391), approving this plan and choosing option 1, subagent-driven execution.
- Approved plan SHA-256 (version presented for approval, before this contract block was added): `C9F21CB9A2F5EE5AF5668E41F6D52D4EEF3205F2DB66265C7B2AFB2C59444B77`.
- Immutability: this approved plan is not edited in place; later revisions require an amendments file or a v2, per the code-skills-load-protocol.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the Aurora Wish rename; let users add local photos that fall as tiny snowflakes and enlarge only while the mouse pointer is on them; embed every web asset in the exe; ship a per-user Windows installer; add start-with-Windows.

**Architecture:** Keep the existing single-process WinForms + WebView2 host. The host extracts embedded `web/` resources into `%LOCALAPPDATA%\AuroraWish\web\<build-id>`, owns the photo folder, and broadcasts small photo descriptors to the wallpaper and preview WebViews. A pointer-transparent DOM layer renders snowflakes; the existing DOM pointer path and the host desktop pointer relay both feed the same hit-test. Inno Setup wraps the published single-file exe with shortcuts, an uninstaller, and an optional HKCU Run value.

**Tech Stack:** C# .NET 8 WinForms, Microsoft.Web.WebView2, vanilla ES modules/CSS/SVG, Inno Setup 6, PowerShell, Node test scripts.

**Spec:** [Photo snow, embedded web, installer & autostart design](../specs/2026-12-24-photo-snow-and-rename-design.md) (approved 2026-12-24).

**Global Constraints:**
- Windows 10/11 x64 with WebView2; everything stays local and offline. No new runtime dependencies.
- Runtime data goes in `%LOCALAPPDATA%\AuroraWish`; never depend on the repo/install folder being writable. `AURORA_WISH_DATA_DIR` overrides the root only for tests/portable runs.
- The wallpaper window does not receive DOM pointer events; both pointer sources must work. Gestures never touch photos; no gate or poker commands are added.
- No delete-photo UI, cloud upload, auto-updater, code signing, or MSI. Uninstall keeps user photos.
- Historical files under `docs/superpowers/` are history; do not rewrite their old names. Current code, tests, launchers, installer, and README must say Aurora Wish.

**Review Focus:**
- **Read-only install / clean folder:** the exe must extract embedded assets to LocalAppData and run without `web/` beside it or a writable install dir.
- **Photo names and failures:** spaces/Unicode, duplicate names, invalid extensions, oversized files, over-limit counts, and failed copies must be handled without overwriting or crashing.
- **Pointer sources:** enlarged snowflake must not flicker or steal hover from tiny snowflakes; leaving the window, interactive UI, taskbar, or another app closes it; **Release** build works with no devtools.
- **Autostart truth:** only the current exe path counts; installer writes the exact command; tray toggle and uninstall remove it; `--autostart` stays silent.
- **Upgrade/uninstall while running:** installer and uninstaller stop the host before replacing/removing files; user data remains.
- **Build/package inputs:** embedded MediaPipe/font assets load from LocalAppData, photo URLs with spaces/Unicode load through `photos.local`, and installer contains only the published exe + LICENSE.

---

## Task 1: Rename the executable, project, and launchers

**Files:**
- Rename `host/ChristmasWallpaper.csproj` → `host/AuroraWish.csproj`; modify `<AssemblyName>` to `AuroraWish`, add `<Version>1.0.0</Version>`.
- Rename `Start Christmas Wallpaper.cmd` → `Start Aurora Wish.cmd`; rename `Stop Christmas Wallpaper.cmd` → `Stop Aurora Wish.cmd`; modify both and `Preview & Controls.cmd` to call `app\AuroraWish.exe`.
- Modify `host/HostApplication.cs` tray tooltip to `"Aurora Wish"`.
- Modify `tests/host-smoke.ps1`, `tests/host-relay-smoke.mjs` exe/csproj/process names.

**Interfaces:**
- Build: `dotnet build host\AuroraWish.csproj -c Release` → `host\bin\Release\net8.0-windows\win-x64\AuroraWish.exe`.
- Publish: `dotnet publish host\AuroraWish.csproj -c Release -o app` → `app\AuroraWish.exe`.
- Launchers: `Start Aurora Wish.cmd` runs `%~dp0app\AuroraWish.exe`; `Stop Aurora Wish.cmd` runs it with `--stop`; `Preview & Controls.cmd` runs it with `--preview`.

**Steps:**
- [ ] Update the test paths/process names first. In `tests/host-smoke.ps1` replace csproj/exe/dev-exe names and `Get-Process -Name ChristmasWallpaper` with `AuroraWish`; in `tests/host-relay-smoke.mjs` replace `APP_EXE`/`DEV_EXE` basenames and process name.
- [ ] Run `dotnet build host\AuroraWish.csproj -c Release`. Expected: fails because the project is still `ChristmasWallpaper.csproj`.
- [ ] `git mv host/ChristmasWallpaper.csproj host/AuroraWish.csproj`; set `AssemblyName`/`Version`; rename launchers with `git mv` and update their three contents; update tray tooltip and test constants.
- [ ] Run `dotnet build host\AuroraWish.csproj -c Release`, `npm test`, `pwsh -NoProfile -File tests/host-smoke.ps1 -ShellOnly`, and `npm run relay-test`. Expected: all pass; relay test uses the new dev exe.
- [ ] Commit only the task files: `git add host/AuroraWish.csproj host/HostApplication.cs "Start Aurora Wish.cmd" "Stop Aurora Wish.cmd" "Preview & Controls.cmd" tests/host-smoke.ps1 tests/host-relay-smoke.mjs` then `git commit -m "Rename app executable and launchers to Aurora Wish"`.

---

## Task 2: Embed web assets and move runtime data to LocalAppData

**Files:**
- Modify `host/AuroraWish.csproj`: add `<EmbeddedResource Include="..\web\**\*" LogicalName="web/%(RecursiveDir)%(Filename)%(Extension)" />`.
- Modify `host/HostApplication.cs`: remove `_repoRoot`, `_cacheDir`, `FindRepoRoot`; add `_dataDir`, `_photosDir`, `ExtractWebAssets`, `BuildId`.
- Modify `tests/host-smoke.ps1`, `tests/host-relay-smoke.mjs`: use a per-run temp `AURORA_WISH_DATA_DIR`, status under that dir, assert extracted web.

**Interfaces:**
- Constructor remains `HostApplication(EventWaitHandle showPreviewEvent, EventWaitHandle stopEvent, bool openPreviewOnStart)` until Task 6 adds `autostart`.
- Fields: `_dataDir`, `_webRoot`, `_logsDir`, `_statusPath`, `_logPath`, `_wallpaperUdf`, `_previewUdf`, `_photosDir`.
- `private static string BuildId()` → `Assembly.GetExecutingAssembly().ManifestModule.ModuleVersionId.ToString("N")`.
- `private void ExtractWebAssets()`: for each manifest resource whose normalized name starts `web/`, strip `web/`, guard the destination under `_webRoot`, create directories, copy the stream; write `.extracted` last. If `.extracted` already exists, skip. After a successful extraction, best-effort delete sibling folders under `_dataDir\web` except the current build id. Any failure throws to the existing startup error dialog.
- Data root: `Environment.GetEnvironmentVariable("AURORA_WISH_DATA_DIR")` when non-empty, else `Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AuroraWish")`. `_webRoot = _dataDir\web\<build-id>`; logs `_dataDir\logs`; status `_dataDir\status.json`; WebView2 profiles `_dataDir\webview2\wallpaper` and `...\preview`; photos `_dataDir\photos`. Create all directories in the constructor.
- `ConfigureCore`: `core.SetVirtualHostNameToFolderMapping("christmas.local", _webRoot, DenyCors)`.

**Test first:**
- In `tests/host-smoke.ps1`, create `$dataDir = Join-Path $env:TEMP "AuroraWish-host-smoke-$PID"`, set `$env:AURORA_WISH_DATA_DIR = $dataDir` for the host process, set `$statusPath = Join-Path $dataDir 'status.json'`, and after the host reports previewReady assert `Test-Path (Join-Path $dataDir 'web\*\index.html')`. Restore the env var and remove the temp dir in `finally`.
- In `tests/host-relay-smoke.mjs`, read `const DATA_DIR = process.env.AURORA_WISH_DATA_DIR || join(process.env.LOCALAPPDATA, 'AuroraWish'); const STATUS = join(DATA_DIR, 'status.json');` and spawn the host with `env: { ...process.env, AURORA_WISH_DATA_DIR: DATA_DIR, AURORA_WEBVIEW_DEBUG_PORT: ..., AURORA_WEBVIEW_PREVIEW_DEBUG_PORT: ... }`.
- Run `pwsh -NoProfile -File tests/host-smoke.ps1 -ShellOnly`. Expected: fails because status is still written under `.cache` and no `web\*\index.html` is extracted.

**Steps:**
- [ ] Implement the fields/constructor, resource embedding, extraction, and virtual-host mapping. Remove `FindRepoRoot` and `_repoRoot`/`_cacheDir` references.
- [ ] Run `dotnet build host\AuroraWish.csproj -c Release`, then `pwsh -NoProfile -File tests/host-smoke.ps1 -ShellOnly`. Expected: pass and extracted `index.html` exists.
- [ ] Publish `dotnet publish host\AuroraWish.csproj -c Release -o app`, copy only `app\AuroraWish.exe` to a fresh temp folder, and run `pwsh -NoProfile -File tests/host-smoke.ps1 -ExePath <temp-exe> -ShellOnly`. Expected: pass with no `web/` near the exe. Remove the temp folder.
- [ ] Run `npm run relay-test`. Expected: pass.
- [ ] Commit: `git add host/AuroraWish.csproj host/HostApplication.cs tests/host-smoke.ps1 tests/host-relay-smoke.mjs` then `git commit -m "Embed web assets and use LocalAppData runtime data"`.

---

## Task 3: Host photo store, dialog, and bridge

**Files:**
- Modify `host/HostApplication.cs`.
- Modify `tests/host-relay-smoke.mjs` to seed a photo and assert `photoCount`.

**Interfaces:**
- `private sealed record PhotoInfo(string Id, string Name, string Url);` and `private List<PhotoInfo> _photos = new();`.
- `private void LoadPhotos()`: allow only `.jpg .jpeg .png .webp .gif .bmp`; enumerate `_photosDir`, order by `File.GetCreationTimeUtc` then file name; each descriptor `Id = stored file name`, `Name = stored base name`, `Url = "https://photos.local/" + Uri.EscapeDataString(fileName)`.
- `private string PhotosJson()` → `JsonSerializer.Serialize(new { type = "photos", photos = _photos.Select(p => new { id = p.Id, name = p.Name, url = p.Url }) })`.
- `private void SendPhotos()` → `SendWallpaper(PhotosJson())`; if `_preview != null && _previewReady` also `_preview.SendJson(PhotosJson())`.
- `private void AddPhotosFromDialog()`: multiselect `OpenFileDialog { Filter = "Images|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.bmp", Title = "Add photos to Aurora Wish" }`; cap 30 MB per file and 60 total; copy into `_photosDir` with never-overwrite unique names (`name-2.ext`, `name-3.ext`, …); log and count failures; then `LoadPhotos(); SendPhotos(); WriteStatus();`. If added > 0 or skipped > 0, send `{ type: "photoNotice", message }` to a ready preview, else show a balloon when skipped > 0. Messages: `"Added 3 photos."`, `"Added 3 photos. 1 file was skipped."`, `"No photos added. 2 files were skipped."`.
- `ConfigureCore`: also `core.SetVirtualHostNameToFolderMapping("photos.local", _photosDir, CoreWebView2HostResourceAccessKind.DenyCors)`.
- `OnWallpaperReady` and preview `previewReady` call `SendPhotos()` after the existing state push.
- Tray menu adds `Add photos...` after `Next sculpture`; its click calls `AddPhotosFromDialog()` directly.
- `OnPreviewMessage` `command` handles `addPhotos` → `AddPhotosFromDialog()` (never from wallpaper messages).
- `WriteStatus` adds `photoCount = _photos.Count`.

**Test first:**
- In `tests/host-relay-smoke.mjs`, create `DATA_DIR\photos`; write a tiny valid PNG to `test photo.png` and a `notes.txt`; spawn the host; poll status until `photoCount === 1`; assert `notes.txt` is not counted. Run `npm run relay-test`. Expected: fails because `photoCount` is undefined.

**Steps:**
- [ ] Add `_photosDir` creation and `LoadPhotos()` in the constructor; add the fields, mapping, tray item, command handler, `AddPhotosFromDialog`, `SendPhotos`, and status field.
- [ ] Run `dotnet build host\AuroraWish.csproj -c Release`, `npm run relay-test`, and `npm run preview-test`. Expected: pass.
- [ ] Commit: `git add host/HostApplication.cs tests/host-relay-smoke.mjs` then `git commit -m "Add host-owned photo store and add-photo bridge"`.

---

## Task 4: Snowflake rendering and hover

**Files:**
- Create `web/snowflake.svg` (six-arm ice-white snowflake with branches and soft center).
- Create `web/js/photos.js`.
- Modify `web/index.html` (add `<div id="photoLayer" class="photo-layer" aria-hidden="true"></div>` after `#grain`).
- Modify `web/style.css` (photo layer, snowflake frame, circular photo, size transition, hidden while intro open).
- Modify `web/js/main.js` (import/create `photoSnow`, message routing, pointer sources, resize, state).
- Modify `tests/preview-contract.test.mjs`, `tests/host-relay-smoke.mjs`.

**Interfaces:**
- `export function createPhotoSnow({ layer, reducedMotion = false })` returns `{ setPhotos, setPointer, clearPointer, resize, getState }`.
- DOM per snowflake: `.photo-snowflake[data-photo-id]` → `.photo-snowflake__rot` → `.photo-snowflake__size` → `.photo-snowflake__flake` (SVG background) + `.photo-snowflake__photo` (circular `background-image: url(...)`, 50% size, `cover`, thin ice border).
- `.photo-layer`: `position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 9; opacity: 0; visibility: hidden;`; `body[data-entered="true"] .photo-layer { opacity: 1; visibility: visible; }`.
- Base size 18–26 px; open size `Math.round(clamp(Math.min(width, height) * 0.28, 180, 260))` px; `.photo-snowflake__size` transitions width/height 220 ms.
- `setPhotos(list)`: validate `id`/`url` strings, accept only `https://photos.local/` or `data:image/` URLs, preload with `new Image()`, skip failures, rebuild on every call (generation counter ignores stale loads), clear hovered state.
- Motion: fall 16–38 px/s, sine sway, slow rotation; respawn above top with new x/speed after leaving bottom. `prefers-reduced-motion`: static positions, no fall/rotation, hover still enlarges.
- `setPointer(x, y)`: if open, stay open while distance to its center ≤ `openSize / 2 + 4`; otherwise close it and choose the nearest closed snowflake whose radius `max(baseSize / 2 + 4, 12)` contains the pointer. Only one open. On open: pause, `rot = 0`, clamp center to `[openSize/2 + 8, width - openSize/2 - 8]` (same for y) with `Math.max(half, width - half)` safety, then grow. On leave: shrink, resume from current position.
- `clearPointer()` closes any open photo. `resize()` recomputes viewport/open size and clamps. `getState()` → `{ count, hoveredId, items: [{ id, x, y, size, openSize, hovered }] }` where `size` is current target (base or open).
- `main.js`: create `photoSnow` after engine; route `photos` to `photoSnow.setPhotos(msg.photos)` in both preview and wallpaper; route `photoNotice` in preview to `showToast(msg.message)`; in DOM `pointermove` after `engine.setPointer(x, y)` call `photoSnow.setPointer(x, y)` (only when entered, preview connected, non-interactive); in `isInteractive` branch call `photoSnow.clearPointer()`; in wallpaper `pointer` message call `photoSnow.setPointer(clamp(msg.x,0,1)*innerWidth, clamp(msg.y,0,1)*innerHeight)`; clear in `pointerLeave`, `releaseLocalPointers`, and preview disconnect; `resize` listener calls `photoSnow.resize()`; add `photos: photoSnow.getState()` to `window.__aurora.getState()`. Do not touch gesture handlers.

**Test first:**
- In `tests/preview-contract.test.mjs`, add a section that enters the scene, sends `{ type: 'photos', photos: [{ id: 'test.png', name: 'test', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0sAAAAASUVORK5CYII=' }] }` through the mock host, waits for `getState().photos.count === 1`, reads the item center, dispatches a real CDP mouse move to that center, waits for `hoveredId === 'test.png'`, asserts the item’s `size === openSize` and `openSize >= 180`, moves the mouse to a far corner, asserts `hoveredId === null` and size returns to base, and asserts no audio/camera APIs were created.
- In `tests/host-relay-smoke.mjs`, after the seeded-photo status check, assert `window.__aurora.getState().photos.count === 1` in the preview and in the wallpaper, hover the preview item center via CDP, assert `hoveredId === 'test photo.png'`, then move away and assert null. Wallpaper hover is covered by the manual/CUA check in Task 8 (it requires the real desktop pointer relay).
- Run `npm run preview-test` and `npm run relay-test`. Expected: fail before implementation.

**Steps:**
- [ ] Add the SVG, `photos.js` (use the exact constants/logic above), CSS, `#photoLayer`, and `main.js` wiring.
- [ ] Run `npm run preview-test` and `npm run relay-test`. Expected: pass; preview hover opens/closes; wallpaper/preview both receive the seeded photo.
- [ ] Run `npm run smoke` and `npm test`. Expected: existing scene/gesture behavior unchanged.
- [ ] Commit: `git add web/snowflake.svg web/js/photos.js web/index.html web/style.css web/js/main.js tests/preview-contract.test.mjs tests/host-relay-smoke.mjs` then `git commit -m "Add falling photo snowflakes with hover enlarge"`.

---

## Task 5: Add-photo buttons in the real UI

**Files:**
- Modify `web/index.html`: add `#introAddPhotoBtn` (`.cta.secondary`, label `Add photos`) to `.intro-actions`; add `#addPhotoBtn` (`.pill`, label `Add photo`) to the toolbar after the divider; use a small photo/plus inline SVG icon.
- Modify `web/style.css`: hide both buttons unless `body[data-mode="preview"]`; style disabled state through the existing `.cta:disabled`/toolbar disabled rules.
- Modify `web/js/main.js`: add `els.addPhotoBtn`/`els.introAddPhotoBtn`; click handlers call `previewSend('addPhotos')`; `updatePreviewCommandButtons` disables both when disconnected; ignore clicks when not connected.
- Modify `tests/preview-contract.test.mjs`, `tests/browser-smoke.mjs`.

**Interfaces:**
- In preview mode both buttons are visible; when `hostState.connected === false` both are disabled; in standalone/wp modes both are `display: none`.
- Clicking either button posts `{ type: 'command', action: 'addPhotos' }` to the host (captured in `window.__hostOutbox`).

**Test first:**
- In `tests/preview-contract.test.mjs`, assert both buttons are visible in preview, click `#introAddPhotoBtn` and `#addPhotoBtn` and assert the mock host outbox contains two `addPhotos` commands, send `hostState` with `connected: false` and assert both disabled, then reconnect and assert enabled.
- In `tests/browser-smoke.mjs`, assert both buttons are hidden in standalone mode.
- Run `npm run preview-test` and `npm run smoke`. Expected: fail before implementation.

**Steps:**
- [ ] Add the buttons, CSS visibility rules, element refs, click handlers, and disabled-state wiring.
- [ ] Run `npm run preview-test` and `npm run smoke`. Expected: pass.
- [ ] Commit: `git add web/index.html web/style.css web/js/main.js tests/preview-contract.test.mjs tests/browser-smoke.mjs` then `git commit -m "Add photo buttons to preview welcome and toolbar"`.

---

## Task 6: Start with Windows

**Files:**
- Modify `host/Program.cs`: parse `--autostart`; pass to `HostApplication`.
- Modify `host/HostApplication.cs`: constructor `HostApplication(EventWaitHandle showPreviewEvent, EventWaitHandle stopEvent, bool openPreviewOnStart, bool autostart)`; field `_autostart`; skip startup balloon when true; registry helpers; tray checkable item; status field.
- Create `tests/autostart-smoke.ps1`; update `tests/host-smoke.ps1` Run trace check to compare against the pre-existing value.

**Interfaces:**
- Constants: `RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run"`, `RunValueName = "AuroraWish"`.
- `private static string AutostartCommand()` → `$"\"{Environment.ProcessPath ?? Application.ExecutablePath}\" --autostart"`.
- `private static bool IsAutostartEnabled()` reads HKCU Run value and returns true only when `string.Equals(stored?.Trim(), AutostartCommand(), StringComparison.OrdinalIgnoreCase)`.
- `private void SetAutostart(bool enabled)`: writes `AutostartCommand()` as `RegistryValueKind.String` or deletes the value (`throwOnMissingValue: false`); catches/logs errors; refreshes tray check; calls `WriteStatus()`; shows balloon `"Aurora Wish will start with Windows."` / `"Aurora Wish won't start with Windows."`.
- Tray item `Start with Windows` (checkable) after `Sound`; click toggles `SetAutostart(!IsAutostartEnabled())`; `UpdateTrayChecks` sets `Checked = IsAutostartEnabled()`.
- `WriteStatus` adds `autostart = IsAutostartEnabled()`.
- `Program.cs` `--autostart` means `openPreviewOnStart = false` and `autostart = true`; `--preview` still opens preview.

**Test first:**
- Create `tests/autostart-smoke.ps1`: back up any existing HKCU Run `AuroraWish` value; set `AURORA_WISH_DATA_DIR` to a temp dir; start `app\AuroraWish.exe --autostart`; wait for status; assert `previewOpen === false` and `autostart === false`. Stop. Write `"$ExePath" --autostart` to Run; start with `--autostart`; assert `autostart === true` and `previewOpen === false`. Stop. Write a stale path command; start; assert `autostart === false`. Restore the original value and remove temp data in `finally`.
- Run `pwsh -NoProfile -File tests/autostart-smoke.ps1`. Expected: fails before implementation.
- In `tests/host-smoke.ps1`, capture the existing Run value before the run and assert it is unchanged after Stop (instead of asserting no Run key exists).

**Steps:**
- [ ] Implement `--autostart`, the registry helpers, tray item, check refresh, status field, and silent startup.
- [ ] Run `dotnet build host\AuroraWish.csproj -c Release`; publish `app\AuroraWish.exe`; run `pwsh -NoProfile -File tests/autostart-smoke.ps1`. Expected: pass.
- [ ] Manually/CUA toggle `Start with Windows` in the tray menu; confirm the check mark and `status.json` change; toggle back. Record the observation.
- [ ] Run `pwsh -NoProfile -File tests/host-smoke.ps1 -ShellOnly`. Expected: pass.
- [ ] Commit: `git add host/Program.cs host/HostApplication.cs tests/autostart-smoke.ps1 tests/host-smoke.ps1` then `git commit -m "Add start-with-Windows support and tray toggle"`.

---

## Task 7: Inno Setup installer

**Files:**
- Create `installer/AuroraWish.iss`.
- Create `installer/build-installer.ps1`.
- Create `tests/installer-smoke.ps1`.
- Modify `.gitignore`: add `dist/`.
- Commit the existing `LICENSE` file (the installer packages it as the MIT notice).

**Interfaces / exact installer values:**
- `AppId={{8F3C2A6E-5B1D-4C7A-9E2F-1A6B3C4D5E7F}`, `AppName=Aurora Wish`, `AppVersion=1.0.0`, `AppPublisher=fadesinc`, `DefaultDirName={autopf}\AuroraWish`, `PrivilegesRequired=lowest`, `ArchitecturesAllowed=x64compatible`, `ArchitecturesInstallIn64BitMode=x64compatible`, `OutputDir=..\dist`, `OutputBaseFilename=AuroraWish-Setup`, `Compression=lzma2/ultra64`, `SolidCompression=yes`, `WizardStyle=modern`, `DisableProgramGroupPage=yes`, `CloseApplications=no`, `SetupLogging=yes`, `UninstallDisplayName=Aurora Wish`, `UninstallDisplayIcon={app}\AuroraWish.exe`.
- `[Files]`: `..\app\AuroraWish.exe` and `..\LICENSE` to `{app}`; no `web/`.
- `[Tasks]`: `autostart` (`"Start Aurora Wish when I sign in"`, `Flags: checkedonce`), `desktopicon` (`"Create a desktop shortcut"`, `Flags: unchecked`).
- `[Icons]`: `{group}\Aurora Wish`, `{group}\Preview & Controls` with `Parameters: "--preview"`, `{group}\Uninstall Aurora Wish` → `{uninstallexe}`; `{autodesktop}\Aurora Wish` with `Tasks: desktopicon`.
- `[Registry]`: `Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "AuroraWish"; ValueData: """{app}\AuroraWish.exe"" --autostart"; Flags: uninsdeletevalue; Tasks: autostart`.
- `[Run]`: `Filename: "{app}\AuroraWish.exe"; Description: "Launch Aurora Wish"; Flags: nowait postinstall skipifsilent`.
- `[UninstallRun]`: `Filename: "{app}\AuroraWish.exe"; Parameters: "--stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopAuroraWish"`.
- `[Code] PrepareToInstall(var NeedsRestart: Boolean): String;` if `{app}\AuroraWish.exe` exists, `Exec(..., '--stop', '', SW_HIDE, ewWaitUntilTerminated, ResultCode)`; return `''`.
- `installer/build-installer.ps1`: resolve repo root from `$PSScriptRoot\..`; run `dotnet publish host\AuroraWish.csproj -c Release -o app`; locate `ISCC.exe` via `Get-Command iscc.exe` or `C:\Program Files (x86)\Inno Setup 6\ISCC.exe` / `C:\Program Files\Inno Setup 6\ISCC.exe`; run `& $iscc "installer\AuroraWish.iss"`; fail if `dist\AuroraWish-Setup.exe` is missing.
- Uninstall removes installed exe, shortcuts, and Run value; leaves `%LOCALAPPDATA%\AuroraWish` (or the test data dir) intact.

**Test first:**
- Install Inno Setup 6: `winget install --id JRSoftware.InnoSetup --exact --silent --accept-package-agreements --accept-source-agreements` (fallback `choco install innosetup -y`); verify `ISCC.exe` is found.
- Create `tests/installer-smoke.ps1`: back up HKCU Run value; stop any running `AuroraWish`; install silently to a temp `-InstallDir` with `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR="..." /TASKS="autostart"`; assert exit 0, exe exists, Start Menu `Aurora Wish` folder has `Aurora Wish.lnk` and `Preview & Controls.lnk`, Run value equals `"$InstallDir\AuroraWish.exe" --autostart`; launch installed exe with `AURORA_WISH_DATA_DIR=<temp data> --preview`, wait for `previewReady`, assert extracted web exists; stop. Start installed exe again, then run `unins000.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART`; assert process stopped, exe and shortcuts removed, Run value gone, and the temp data dir still exists. Restore original Run value and clean temp dirs in `finally`.
- Run `pwsh -NoProfile -File installer/build-installer.ps1`; then `pwsh -NoProfile -File tests/installer-smoke.ps1`. Expected: build succeeds; smoke passes.

**Steps:**
- [ ] Write `installer/AuroraWish.iss` with the exact values above; write `installer/build-installer.ps1`; add `dist/` to `.gitignore`.
- [ ] Run `pwsh -NoProfile -File installer/build-installer.ps1`. Expected: `dist\AuroraWish-Setup.exe` exists; record size/hash.
- [ ] Run `pwsh -NoProfile -File tests/installer-smoke.ps1`. Expected: pass; installed exe loads UI from embedded assets even with no `web/` beside it.
- [ ] Also run the installer over a running installed app to exercise `PrepareToInstall` stopping the host; confirm no stale process and install succeeds.
- [ ] Commit: `git add installer/AuroraWish.iss installer/build-installer.ps1 tests/installer-smoke.ps1 .gitignore LICENSE` then `git commit -m "Add per-user Inno Setup installer"`.

---

## Task 8: Documentation, cleanup, and full verification

**Files:**
- Modify `README.md`: installer/Release usage (`dist\AuroraWish-Setup.exe`), portable exe, `AuroraWish.csproj`, launcher names, LocalAppData runtime data and `AURORA_WISH_DATA_DIR` test override, photo snow usage (tray/welcome/toolbar; hover), autostart, installer build/uninstall, tests; remove `.cache`/old exe references.
- Verify `docs/superpowers/specs/2026-12-24-photo-snow-and-rename-design.md` status line is `Approved — 2026-12-24` (history otherwise unchanged).
- Remove stale `app\ChristmasWallpaper.exe` after the new build is verified; keep `dist/` out of git.
- Final grep and full test run.

**Steps:**
- [ ] Update `README.md` and verify the spec status line.
- [ ] Remove old `app\ChristmasWallpaper.exe` if present (verify the absolute path first); ensure `app\AuroraWish.exe` exists and `dist\AuroraWish-Setup.exe` is built.
- [ ] Run full verification:
  - `npm test`
  - `npm run preview-test`
  - `npm run smoke`
  - `npm run coords-test`
  - `pwsh -NoProfile -File tests/host-smoke.ps1`
  - `npm run relay-test`
  - `pwsh -NoProfile -File tests/host-smoke.ps1 -ExePath <clean-folder copy>` (no `web/` beside it)
  - `pwsh -NoProfile -File tests/autostart-smoke.ps1`
  - `pwsh -NoProfile -File tests/installer-smoke.ps1`
  - `dotnet build host\AuroraWish.csproj -c Release` (Release build, not Debug)
- [ ] Grep current files for old names: `git grep -n -E "ChristmasWallpaper|Christmas Wallpaper" -- ':!docs/superpowers/**' ':!prototype/**' ':!app/**' ':!.cache/**' ':!dist/**'`. Expected: no matches.
- [ ] Manual/CUA check: add a real photo from the tray and from Preview; confirm snowflakes fall in preview and wallpaper, enlarge only under hover, and no gesture changes behavior; capture screenshots.
- [ ] Commit: `git add README.md docs/superpowers/specs/2026-12-24-photo-snow-and-rename-design.md` then `git commit -m "Document Aurora Wish photo snow, installer, and autostart"`.
- [ ] Request a fresh code review against the design and this plan; fix valid findings and re-run the affected checks before reporting completion.

---

## Verification matrix

| Risk | Check | Pass condition |
|---|---|---|
| Clean-folder exe | Copy `AuroraWish.exe` to empty temp dir; run host smoke | Preview loads, `status.json` and extracted `web\*\index.html` under data dir, no `web/` beside exe |
| Photo descriptor load | Seed `photos\test photo.png` + `notes.txt` | `photoCount === 1`; preview and wallpaper `photos.count === 1` |
| Hover open/close | Preview contract + host relay CDP mouse move | `hoveredId` set, `size === openSize >= 180`; move away → null and base size |
| Pointer sources | DOM pointermove and host `pointer` relay | Both feed `photoSnow`; `pointerLeave`/release/interactive/disconnect clear |
| Autostart | `autostart-smoke.ps1` + manual tray toggle | Matching command true, missing/stale false, `--autostart` preview closed, toggle updates registry/status |
| Installer | Silent install/uninstall smoke | Exe, shortcuts, Run value created; uninstall removes them, keeps data; running host stopped |
| Regression | `npm test`, `npm run smoke`, `npm run coords-test` | Existing formations/gestures/audio/camera behavior unchanged |
| Release | Build/publish `-c Release` and run installer exe | No devtools dependency; WebView2 loads embedded assets |

## Notes for the implementer

- Prefer editing the existing helpers (`clamp`, `showToast`, `previewSend`) instead of adding parallel utilities.
- Keep the existing JSON style (lowercase anonymous-object fields) so `main.js` and tests see `type`, `photos`, `photoNotice`, `photoCount`, `autostart`.
- `PhotoInfo.Name` is the display base name of the stored file; duplicate copies get a `-2`/`-3` suffix. The `id` is always the stored file name and must be unique.
- Do not add photo handling to `handFrame`, gesture state, or `pointerDown` gesture logic. `photoSnow` is hover-only.
- Tests must not touch real user data: use `AURORA_WISH_DATA_DIR` temp dirs and back up/restore any HKCU Run value.
- If Inno Setup cannot be installed, stop and report the blocker; do not replace the installer with a zip or script.
