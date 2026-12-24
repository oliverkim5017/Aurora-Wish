param(
  [string]$ExePath = '',
  [switch]$ShellOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

function Write-Step([string]$text) { Write-Host "  $text" }

# --------------------------------------------------------------- resolve/build
$usingDevExe = $false
if (-not $ExePath) {
  $appExe = Join-Path $root 'app\AuroraWish.exe'
  $devExe = Join-Path $root 'host\bin\Release\net8.0-windows\win-x64\AuroraWish.exe'
  if (Test-Path -LiteralPath $appExe) { $ExePath = $appExe } else { $ExePath = $devExe; $usingDevExe = $true }
}
if ($usingDevExe -or -not (Test-Path -LiteralPath $ExePath) -or $env:AURORA_FORCE_BUILD -eq '1') {
  $build = Start-Process -FilePath 'dotnet' -ArgumentList @('build', (Join-Path $root 'host\AuroraWish.csproj'), '-c', 'Release', '--nologo', '-v:minimal') -PassThru -Wait -NoNewWindow
  if ($build.ExitCode -ne 0) { throw 'dotnet build failed' }
}
if (-not (Test-Path -LiteralPath $ExePath)) { throw "Missing executable: $ExePath" }
Write-Host "host-smoke: exe = $ExePath"

# ------------------------------------------------------------------ Win32 helpers
if (-not ('AuroraSmokeNative' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class AuroraSmokeNative {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string win);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int idx);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT pt);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT pt);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static string ClassOf(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, sb.Capacity); return sb.ToString(); }
  public static string TextOf(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, sb.Capacity); return sb.ToString(); }
  public static long StyleOf(IntPtr h) { return GetWindowLongPtr(h, -16).ToInt64(); }
  public static long ExStyleOf(IntPtr h) { return GetWindowLongPtr(h, -20).ToInt64(); }
  public static string RootClassAt(int x, int y) {
    var pt = new POINT { X = x, Y = y };
    var hit = WindowFromPoint(pt);
    if (hit == IntPtr.Zero) return "";
    var root = GetAncestor(hit, 2);
    return ClassOf(root == IntPtr.Zero ? hit : root);
  }
}
'@
}

# ------------------------------------------------------------------ status helpers
$dataDir = Join-Path $env:TEMP "AuroraWish-host-smoke-$PID"
$previousDataDir = $env:AURORA_WISH_DATA_DIR
$env:AURORA_WISH_DATA_DIR = $dataDir
$statusPath = Join-Path $dataDir 'status.json'
function Read-Status {
  try {
    if (-not (Test-Path -LiteralPath $statusPath)) { return $null }
    return Get-Content -LiteralPath $statusPath -Raw -ErrorAction Stop | ConvertFrom-Json
  } catch { return $null }
}
function Wait-Status([string]$description, [scriptblock]$condition, [int]$timeoutSec = 30) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  do {
    $s = Read-Status
    if ($null -ne $s -and (& $condition $s)) { return $s }
    Start-Sleep -Milliseconds 150
  } while ((Get-Date) -lt $deadline)
  $last = Read-Status
  throw "Timed out waiting for $description. Last status: $($last | ConvertTo-Json -Compress)"
}
function Get-HostProcesses { @(Get-Process -Name 'AuroraWish' -ErrorAction SilentlyContinue) }
function Stop-AllHosts {
  foreach ($p in (Get-HostProcesses)) { try { $p.Kill(); $p.WaitForExit(3000) | Out-Null } catch {} }
  Start-Sleep -Milliseconds 250
}

# Regression guard: the host must never touch HKCU Run AuroraWish on its own.
$runKeyPath = 'Software\Microsoft\Windows\CurrentVersion\Run'
$runValueName = 'AuroraWish'
function Get-AuroraRunFingerprint {
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($runKeyPath, $false)
  if ($null -eq $key) { return '<Run key absent>' }
  try {
    if ($key.GetValueNames() -notcontains $runValueName) { return '<absent>' }
    $kind = $key.GetValueKind($runValueName)
    $value = $key.GetValue($runValueName, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    return "$kind|$value"
  } finally { $key.Dispose() }
}
function Send-Mouse([uint32]$flags) { [AuroraSmokeNative]::mouse_event($flags, 0, 0, 0, [UIntPtr]::Zero) }
function Show-Desktop { (New-Object -ComObject Shell.Application).MinimizeAll() }
function Restore-DesktopWindows { (New-Object -ComObject Shell.Application).UndoMinimizeALL() }
function Save-Screen([string]$name) {
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Windows.Forms
  $art = Join-Path $root 'tests\artifacts'
  New-Item -ItemType Directory -Force -Path $art | Out-Null
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try { $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size) } finally { $g.Dispose() }
  $path = Join-Path $art $name
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  return $path
}

# ------------------------------------------------------------------ run
$hostProc = $null
$p2 = $null
$desktopVisible = $false
$runBefore = $null
try {
  $runBefore = Get-AuroraRunFingerprint
  Stop-AllHosts
  if (Test-Path -LiteralPath $dataDir) { Remove-Item -LiteralPath $dataDir -Recurse -Force }

  # ---- Phase 1: shell, preview, relay-ready, single instance
  $hostProc = Start-Process -FilePath $ExePath -ArgumentList '--preview' -PassThru
  $st = Wait-Status 'preview window + host handles' { param($s) $s.previewOpen -eq $true -and $s.previewReady -eq $true -and $s.hostHwnd -ne 0 -and $s.previewHwnd -ne 0 } 35
  Write-Step "host pid=$($st.pid) hostHwnd=$($st.hostHwnd) previewHwnd=$($st.previewHwnd)"
  if (-not (Test-Path (Join-Path $dataDir 'web\*\index.html'))) { throw "Embedded web assets were not extracted under $dataDir\web" }
  Write-Step "extracted web: $((Get-ChildItem (Join-Path $dataDir 'web\*\index.html')).FullName)"

  $camSt = Wait-Status 'camera unavailable on this PC' { param($s) $s.camera -eq 'unavailable' -and -not [string]::IsNullOrWhiteSpace($s.cameraReason) } 25
  Write-Step "camera status: $($camSt.camera) — $($camSt.cameraReason)"

  $procs = Get-HostProcesses
  if ($procs.Count -ne 1) { throw "Expected exactly one AuroraWish process, found $($procs.Count)" }
  if ($procs[0].Id -ne [int]$st.pid) { throw "Status pid $($st.pid) does not match running process $($procs[0].Id)" }

  $pv = [IntPtr][long]$st.previewHwnd
  if (-not [AuroraSmokeNative]::IsWindowVisible($pv)) { throw 'Preview window is not visible' }
  $rect = New-Object AuroraSmokeNative+RECT
  [AuroraSmokeNative]::GetWindowRect($pv, [ref]$rect) | Out-Null
  $pw = $rect.Right - $rect.Left; $ph = $rect.Bottom - $rect.Top
  Write-Step "preview window: ${pw}x${ph} title='$([AuroraSmokeNative]::TextOf($pv))'"
  if ($pw -lt 1150 -or $pw -gt 1450 -or $ph -lt 700 -or $ph -gt 920) { throw "Preview window size unexpected: ${pw}x${ph}" }

  # Close preview (WM_CLOSE): host must stay alive, wallpaper page continues.
  [AuroraSmokeNative]::PostMessage($pv, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  $closed = Wait-Status 'preview closed' { param($s) $s.previewOpen -eq $false } 8
  $alive = Get-Process -Id $st.pid -ErrorAction SilentlyContinue
  if ($null -eq $alive) { throw 'Host exited when preview closed' }
  Start-Sleep -Milliseconds 700
  $after = Read-Status
  if ($null -eq $after -or $after.pid -ne $st.pid) { throw 'Status file did not keep updating after preview closed' }
  Write-Step 'preview closes without stopping host: OK'

  # Second default launch must activate the same host and reopen preview, not spawn a second host.
  $p2 = Start-Process -FilePath $ExePath -PassThru
  $exited = $p2.WaitForExit(8000)
  if (-not $exited) { throw 'Second default launch did not exit quickly' }
  if ($p2.ExitCode -ne 0) { throw "Second launch exited with $($p2.ExitCode)" }
  $reopened = Wait-Status 'preview reopened via existing host' { param($s) $s.previewOpen -eq $true -and $s.previewReady -eq $true -and $s.pid -eq $st.pid -and $s.previewHwnd -ne 0 -and $s.previewHwnd -ne $pv.ToInt64() } 12
  $procs = Get-HostProcesses
  if ($procs.Count -ne 1) { throw "Expected one host after second launch, found $($procs.Count)" }
  Write-Step "second launch reopened preview in same host pid=$($reopened.pid): OK"

  if (-not $ShellOnly) {
    # ---- Phase 2: desktop mount, Win32 topology, pointer relay, desktop captures
    $hostHwnd = [IntPtr][long]$reopened.hostHwnd
    $parent = [AuroraSmokeNative]::GetParent($hostHwnd)
    $parentClass = [AuroraSmokeNative]::ClassOf($parent)
    $grand = [AuroraSmokeNative]::GetParent($parent)
    $rootAnc = [AuroraSmokeNative]::GetAncestor($hostHwnd, 2)
    $rootClass = [AuroraSmokeNative]::ClassOf($rootAnc)
    $style = [AuroraSmokeNative]::StyleOf($hostHwnd)
    $exStyle = [AuroraSmokeNative]::ExStyleOf($hostHwnd)
    Write-Step "host parent='$parentClass' (grand=$([AuroraSmokeNative]::ClassOf($grand))) root='$rootClass'"
    if ($reopened.attached -ne $true) { throw 'status.attached is not true' }
    if ($reopened.parentClass -ne $parentClass) { throw "status.parentClass '$($reopened.parentClass)' != actual '$parentClass'" }
    if ($parentClass -ne 'WorkerW' -and $parentClass -ne 'Progman') { throw "host parent class unexpected: $parentClass" }
    if ($parentClass -eq 'WorkerW' -and [AuroraSmokeNative]::FindWindowEx($parent, [IntPtr]::Zero, 'SHELLDLL_DefView', $null) -ne [IntPtr]::Zero) {
      throw 'Host was attached to the icon-host WorkerW instead of the wallpaper WorkerW sibling'
    }
    if (($style -band [long]0x40000000) -eq 0) { throw 'host window lacks WS_CHILD' }
    if (($style -band [long]0x80000000) -ne 0) { throw 'host window still has WS_POPUP' }
    if (($exStyle -band [long]0x80) -eq 0 -or ($exStyle -band [long]0x08000000) -eq 0) { throw 'host window lacks WS_EX_TOOLWINDOW or WS_EX_NOACTIVATE' }
    if (-not [AuroraSmokeNative]::IsWindowVisible($hostHwnd)) { throw 'host wallpaper window is not visible' }
    $hr = New-Object AuroraSmokeNative+RECT
    [AuroraSmokeNative]::GetWindowRect($hostHwnd, [ref]$hr) | Out-Null
    Add-Type -AssemblyName System.Windows.Forms
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $hw = $hr.Right - $hr.Left; $hh = $hr.Bottom - $hr.Top
    Write-Step "host rect ${hw}x${hh} at $($hr.Left),$($hr.Top); primary display $($bounds.Width)x$($bounds.Height)"
    if ([math]::Abs($hw - $bounds.Width) -gt 4 -or [math]::Abs($hh - $bounds.Height) -gt 4) { throw "Host rect ${hw}x${hh} does not cover primary display" }

    # Close preview before desktop input checks so nothing covers the desktop.
    $pv2 = [IntPtr][long]$reopened.previewHwnd
    [AuroraSmokeNative]::PostMessage($pv2, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    Wait-Status 'preview closed for desktop phase' { param($s) $s.previewOpen -eq $false } 8 | Out-Null
    if ($null -eq (Get-Process -Id $st.pid -ErrorAction SilentlyContinue)) { throw 'Host exited closing preview before desktop phase' }

    # Reveal the real desktop, then use real mouse input at a safe empty corner.
    Show-Desktop
    $desktopVisible = $true
    Start-Sleep -Milliseconds 1000
    # Upper centre-right sky: clear of the desktop icon columns in this layout,
    # so test presses here can never grab or move a user's icon.
    $safeX = $bounds.Left + [int]($bounds.Width * 0.68)
    $safeY = $bounds.Top + [int]($bounds.Height * 0.28)
    $rootAtSafe = [AuroraSmokeNative]::RootClassAt($safeX, $safeY)
    Write-Step "desktop point ($safeX,$safeY) root class='$rootAtSafe'"
    if ($rootAtSafe -ne 'Progman' -and $rootAtSafe -ne 'WorkerW') { throw "Safe desktop point is covered by '$rootAtSafe'" }

    $s0 = Read-Status
    $eventsBefore = [long]$s0.pointerEvents
    for ($i = 0; $i -lt 7; $i++) {
      [AuroraSmokeNative]::SetCursorPos($safeX - 90 + $i * 14, $safeY - 36 + $i * 5) | Out-Null
      Start-Sleep -Milliseconds 38
    }
    $s1 = Wait-Status 'desktop pointer moves forwarded' { param($s) $s.pointerOnDesktop -eq $true -and [long]$s.pointerEvents -ge $eventsBefore + 3 } 8
    Write-Step "pointer moves forwarded: pointerEvents $eventsBefore -> $($s1.pointerEvents), pointerOnDesktop=$($s1.pointerOnDesktop)"

    # Left-hold glow on the desktop; screenshot while held.
    $slBefore = Read-Status
    $transBeforeLeft = [long]$slBefore.transforms
    $formBeforeLeft = [int]$slBefore.formation
    [AuroraSmokeNative]::SetCursorPos($safeX, $safeY) | Out-Null
    Start-Sleep -Milliseconds 120
    Send-Mouse 0x0002
    Start-Sleep -Milliseconds 750
    Save-Screen 'desktop-glow.png' | Out-Null
    Send-Mouse 0x0004
    $sLeft = Wait-Status 'left button release forwarded' { param($s) $s.lastInputEvent -eq 'pointerUp' } 5
    if ([long]$sLeft.transforms -ne $transBeforeLeft -or [int]$sLeft.formation -ne $formBeforeLeft) { throw 'Left click/hold on the desktop must not advance transforms or formation' }
    Write-Step 'left click + hold forwarded without any transform: OK'

    # Automated empty-desktop double-click must also never advance transforms.
    for ($i = 0; $i -lt 2; $i++) {
      Send-Mouse 0x0002
      Start-Sleep -Milliseconds 42
      Send-Mouse 0x0004
      Start-Sleep -Milliseconds 75
    }
    Start-Sleep -Milliseconds 650
    $sDbl = Read-Status
    if ([long]$sDbl.transforms -ne $transBeforeLeft -or [int]$sDbl.formation -ne $formBeforeLeft) { throw 'Left double-click on the desktop must not advance transforms or formation' }
    Write-Step 'desktop left double-click produced no transform: OK'

    # Middle-click on desktop -> transform (never left double-click).
    $sm = Read-Status
    $transformsBefore = [long]$sm.transforms
    $formationBefore = [int]$sm.formation
    [AuroraSmokeNative]::SetCursorPos($safeX, $safeY) | Out-Null
    Start-Sleep -Milliseconds 120
    Send-Mouse 0x0020
    Start-Sleep -Milliseconds 55
    Send-Mouse 0x0040
    $s2 = Wait-Status 'middle-click transform relayed' { param($s) [long]$s.transforms -ge $transformsBefore + 1 -and [int]$s.formation -eq (($formationBefore + 1) % 4) } 7
    Write-Step "middle-click transformed wallpaper: formation $formationBefore -> $($s2.formation), transforms=$($s2.transforms)"
    Start-Sleep -Milliseconds 2600
    Save-Screen 'desktop-heart.png' | Out-Null

    # Move to taskbar: forwarding stops, pointerLeave is sent, last event is pointerLeave.
    $s3 = Read-Status
    [AuroraSmokeNative]::SetCursorPos($bounds.Left + [int]($bounds.Width / 2), $bounds.Top + $bounds.Height - 8) | Out-Null
    $s4 = Wait-Status 'pointer leaves desktop onto taskbar' { param($s) $s.pointerOnDesktop -eq $false -and $s.lastInputEvent -eq 'pointerLeave' } 6
    $eventsOnTaskbar = [long]$s4.pointerEvents
    Start-Sleep -Milliseconds 420
    $s5 = Read-Status
    if ([long]$s5.pointerEvents -ne $eventsOnTaskbar) { throw "Pointer events kept increasing over taskbar ($eventsOnTaskbar -> $($s5.pointerEvents))" }
    Write-Step "taskbar gate: pointerOnDesktop=false, lastInputEvent=pointerLeave, events frozen at $eventsOnTaskbar"

    # Hold left on desktop, drag onto taskbar, ensure release + leave are emitted.
    [AuroraSmokeNative]::SetCursorPos($safeX, $safeY) | Out-Null
    Start-Sleep -Milliseconds 250
    Send-Mouse 0x0002
    Start-Sleep -Milliseconds 220
    [AuroraSmokeNative]::SetCursorPos($bounds.Left + [int]($bounds.Width / 2), $bounds.Top + $bounds.Height - 8) | Out-Null
    $s6 = Wait-Status 'held pointer leaves desktop' { param($s) $s.pointerOnDesktop -eq $false -and $s.lastInputEvent -eq 'pointerLeave' } 6
    Send-Mouse 0x0004
    Start-Sleep -Milliseconds 180
    Write-Step 'held-button leave released glow via pointerUp + pointerLeave: OK'
    [AuroraSmokeNative]::SetCursorPos($safeX, $safeY) | Out-Null
    Start-Sleep -Milliseconds 300
  }

  # ---- Phase 3: clean stop, restored desktop (full), no autostart traces
  $stopProc = Start-Process -FilePath $ExePath -ArgumentList '--stop' -PassThru -Wait
  if ($stopProc.ExitCode -ne 0) { throw "--stop exited with $($stopProc.ExitCode)" }
  # Regression guard: --stop must be synchronous. The host must already be gone when
  # the helper returns; do not give it any WaitForExit grace here.
  $hostProc.Refresh()
  if (-not $hostProc.HasExited) { throw '--stop returned before the host had exited (asynchronous stop)' }
  if ($null -ne (Get-Process -Id $hostProc.Id -ErrorAction SilentlyContinue)) { throw 'Host process is still alive immediately after --stop returned' }
  if ((Get-HostProcesses).Count -ne 0) { throw 'Stray AuroraWish process remains immediately after --stop returned' }
  Write-Step '--stop waited for host exit (host already gone when helper returned): OK'

  # No host running: --stop must still exit 0 quietly (missing stop event/mutex).
  $stopAgain = Start-Process -FilePath $ExePath -ArgumentList '--stop' -PassThru
  if (-not $stopAgain.WaitForExit(5000)) { try { $stopAgain.Kill() } catch {}; throw '--stop with no host running did not return promptly' }
  if ($stopAgain.ExitCode -ne 0) { throw "--stop with no host running exited with $($stopAgain.ExitCode)" }
  Write-Step '--stop with no host running exited 0 promptly: OK'

  # A stale stop event with no host must not make --stop hang.
  $staleStopEvent = [System.Threading.EventWaitHandle]::new($false, [System.Threading.EventResetMode]::AutoReset, 'Local\AuroraWish.Stop')
  try {
    $staleStop = Start-Process -FilePath $ExePath -ArgumentList '--stop' -PassThru
    if (-not $staleStop.WaitForExit(5000)) { try { $staleStop.Kill() } catch {}; throw '--stop hung on a stale stop event with no host' }
    if ($staleStop.ExitCode -ne 0) { throw "--stop with a stale stop event exited with $($staleStop.ExitCode)" }
  } finally { $staleStopEvent.Dispose() }
  Write-Step '--stop with stale stop event and no host exited 0 promptly: OK'

  $runAfter = Get-AuroraRunFingerprint
  if ($runAfter -cne $runBefore) { throw "host-smoke: HKCU Run AuroraWish changed during host run (before=$runBefore after=$runAfter)" }
  Write-Step 'HKCU Run AuroraWish unchanged by host run: OK'

  if (-not $ShellOnly) {
    Start-Sleep -Milliseconds 500
    Save-Screen 'desktop-restored.png' | Out-Null
    Restore-DesktopWindows
    $desktopVisible = $false
    Start-Sleep -Milliseconds 450

    $startupDirs = @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('CommonStartup'))
    foreach ($dir in $startupDirs) {
      if ($dir -and (Test-Path -LiteralPath $dir)) {
        $badLnk = @(Get-ChildItem -LiteralPath $dir -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'ChristmasWallpaper|AuroraWish|Aurora Wish' })
        if ($badLnk.Count -gt 0) { throw "Unexpected Startup shortcut: $($badLnk[0].FullName)" }
      }
    }
    Write-Step 'no Startup shortcut created: OK'
    Write-Host 'host-smoke: PASS (full desktop mode)'
  } else {
    Write-Host 'host-smoke (shell): PASS'
  }
  exit 0
}
catch {
  Write-Error "host-smoke: FAIL — $($_.Exception.Message)"
  exit 1
}
finally {
  if ($null -ne $hostProc) { Stop-AllHosts }
  if ($desktopVisible) {
    try { Restore-DesktopWindows; Start-Sleep -Milliseconds 350 } catch {}
  }
  if ($null -eq $previousDataDir) { Remove-Item Env:AURORA_WISH_DATA_DIR -ErrorAction SilentlyContinue }
  else { $env:AURORA_WISH_DATA_DIR = $previousDataDir }
  for ($i = 0; $i -lt 10 -and (Test-Path -LiteralPath $dataDir); $i++) {
    try { Remove-Item -LiteralPath $dataDir -Recurse -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 200 }
  }
}
