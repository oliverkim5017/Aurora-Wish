param(
  [string]$ExePath = '',
  [switch]$ShellOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

function Write-Step([string]$text) { Write-Host "  $text" }

# --------------------------------------------------------------- resolve/build
if (-not $ExePath) {
  $appExe = Join-Path $root 'app\ChristmasWallpaper.exe'
  $devExe = Join-Path $root 'host\bin\Release\net8.0-windows\win-x64\ChristmasWallpaper.exe'
  if (Test-Path -LiteralPath $appExe) { $ExePath = $appExe } else { $ExePath = $devExe }
}
if (-not (Test-Path -LiteralPath $ExePath) -or $env:AURORA_FORCE_BUILD -eq '1') {
  & dotnet build (Join-Path $root 'host\ChristmasWallpaper.csproj') -c Release --nologo -v:minimal
  if ($LASTEXITCODE -ne 0) { throw 'dotnet build failed' }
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
}
'@
}

# ------------------------------------------------------------------ status helpers
$statusPath = Join-Path $root '.cache\status.json'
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
function Get-HostProcesses { @(Get-Process -Name 'ChristmasWallpaper' -ErrorAction SilentlyContinue) }
function Stop-AllHosts {
  foreach ($p in (Get-HostProcesses)) { try { $p.Kill(); $p.WaitForExit(3000) | Out-Null } catch {} }
  Start-Sleep -Milliseconds 250
}
function Send-Mouse([uint32]$flags) { [AuroraSmokeNative]::mouse_event($flags, 0, 0, 0, [UIntPtr]::Zero) }
function Click-DesktopPoint([int]$x, [int]$y, [string]$button = 'left') {
  [AuroraSmokeNative]::SetCursorPos($x, $y) | Out-Null
  Start-Sleep -Milliseconds 60
  if ($button -eq 'middle') {
    Send-Mouse 0x0020; Start-Sleep -Milliseconds 40; Send-Mouse 0x0040
  } else {
    Send-Mouse 0x0002; Start-Sleep -Milliseconds 45; Send-Mouse 0x0004
  }
}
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
$main = $null
$desktopVisible = $false
try {
  Stop-AllHosts
  if (Test-Path -LiteralPath $statusPath) { Remove-Item -LiteralPath $statusPath -Force }

  # ---- Phase 1: shell, preview, relay-ready, single instance, clean stop
  $hostProc = Start-Process -FilePath $ExePath -ArgumentList '--preview' -PassThru
  $st = Wait-Status 'preview window + host handles' { param($s) $s.previewOpen -eq $true -and $s.hostHwnd -ne 0 -and $s.previewHwnd -ne 0 } 35
  $main = $hostProc
  Write-Step "host pid=$($st.pid) hostHwnd=$($st.hostHwnd) previewHwnd=$($st.previewHwnd)"

  $camSt = Wait-Status 'camera unavailable on this PC' { param($s) $s.camera -eq 'unavailable' -and -not [string]::IsNullOrWhiteSpace($s.cameraReason) } 25
  Write-Step "camera status: $($camSt.camera) — $($camSt.cameraReason)"

  $procs = Get-HostProcesses
  if ($procs.Count -ne 1) { throw "Expected exactly one ChristmasWallpaper process, found $($procs.Count)" }
  if ($procs[0].Id -ne [int]$st.pid) { throw "Status pid $($st.pid) does not match running process $($procs[0].Id)" }

  $pv = [IntPtr][long]$st.previewHwnd
  if (-not [AuroraSmokeNative]::IsWindowVisible($pv)) { throw 'Preview window is not visible' }
  $rect = New-Object AuroraSmokeNative+RECT
  [AuroraSmokeNative]::GetWindowRect($pv, [ref]$rect) | Out-Null
  $pw = $rect.Right - $rect.Left; $ph = $rect.Bottom - $rect.Top
  Write-Step "preview window: ${pw}x${ph} title='$([AuroraSmokeNative]::TextOf($pv))'"
  if ($pw -lt 1150 -or $pw -gt 1450 -or $ph -lt 700 -or $ph -gt 920) { throw "Preview window size unexpected: ${pw}x${ph}" }

  if ($st.attached -ne $false) { throw 'Shell phase expected attached=false before desktop mount task' }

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
  $reopened = Wait-Status 'preview reopened via existing host' { param($s) $s.previewOpen -eq $true -and $s.pid -eq $st.pid -and $s.previewHwnd -ne 0 -and $s.previewHwnd -ne $pv.ToInt64() } 12
  $procs = Get-HostProcesses
  if ($procs.Count -ne 1) { throw "Expected one host after second launch, found $($procs.Count)" }
  Write-Step "second launch reopened preview in same host pid=$($reopened.pid): OK"

  if (-not $ShellOnly) {
    throw 'Full desktop phase is implemented in Task 8 (run with -ShellOnly for shell phase)'
  }

  # Stop via CLI and verify clean exit.
  $stopProc = Start-Process -FilePath $ExePath -ArgumentList '--stop' -PassThru -Wait
  if ($stopProc.ExitCode -ne 0) { throw "--stop exited with $($stopProc.ExitCode)" }
  $gone = $hostProc.WaitForExit(12000)
  if (-not $gone) { throw 'Host did not exit after --stop' }
  if ((Get-HostProcesses).Count -ne 0) { throw 'Stray ChristmasWallpaper process remains after --stop' }
  Write-Step '--stop terminated host cleanly: OK'

  Write-Host 'host-smoke (shell): PASS'
  exit 0
}
catch {
  Write-Error "host-smoke: FAIL — $($_.Exception.Message)"
  exit 1
}
finally {
  if ($ShellOnly) {
    foreach ($p in @($hostProc, $p2)) {
      if ($null -ne $p) { try { if (-not $p.HasExited) { $p.Kill(); $p.WaitForExit(3000) | Out-Null } } catch {} }
    }
  }
  if ($desktopVisible) {
    try { (New-Object -ComObject Shell.Application).ToggleDesktop() } catch {}
  }
}
