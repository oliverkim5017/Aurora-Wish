$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

function Write-Step([string]$text) { Write-Host "  $text" }

# ------------------------------------------------------------------ exe
$ExePath = Join-Path $root 'app\AuroraWish.exe'
if (-not (Test-Path -LiteralPath $ExePath)) { throw "Missing executable: $ExePath (publish app\AuroraWish.exe first)" }
$ExePath = (Resolve-Path -LiteralPath $ExePath).Path
Write-Host "autostart-smoke: exe = $ExePath"

# ------------------------------------------------------------------ registry helpers
$runKeyPath = 'Software\Microsoft\Windows\CurrentVersion\Run'
$runValueName = 'AuroraWish'
$expectedCommand = '"' + $ExePath + '" --autostart'
$staleCommand = '"' + (Join-Path $env:TEMP 'AuroraWish-stale\AuroraWish.exe') + '" --autostart'

function Get-RunEntry {
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($runKeyPath, $false)
  if ($null -eq $key) { return $null }
  try {
    if ($key.GetValueNames() -notcontains $runValueName) { return $null }
    return [pscustomobject]@{
      Value = $key.GetValue($runValueName, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
      Kind  = $key.GetValueKind($runValueName)
    }
  } finally { $key.Dispose() }
}
function Set-RunValue([string]$value) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($runKeyPath)
  try { $key.SetValue($runValueName, $value, [Microsoft.Win32.RegistryValueKind]::String) } finally { $key.Dispose() }
}
function Remove-RunValue {
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($runKeyPath, $true)
  if ($null -eq $key) { return }
  try { $key.DeleteValue($runValueName, $false) } finally { $key.Dispose() }
}
function Restore-RunEntry($entry) {
  if ($null -eq $entry) { Remove-RunValue; return }
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($runKeyPath)
  try { $key.SetValue($runValueName, $entry.Value, $entry.Kind) } finally { $key.Dispose() }
}

# ------------------------------------------------------------------ status helpers
$dataDir = Join-Path $env:TEMP "AuroraWish-autostart-smoke-$PID"
$previousDataDir = $env:AURORA_WISH_DATA_DIR
$statusPath = Join-Path $dataDir 'status.json'
function Read-Status {
  try {
    if (-not (Test-Path -LiteralPath $statusPath)) { return $null }
    return Get-Content -LiteralPath $statusPath -Raw -ErrorAction Stop | ConvertFrom-Json
  } catch { return $null }
}
function Wait-Status([string]$description, $proc, [scriptblock]$condition, [int]$timeoutSec = 35) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  do {
    $s = Read-Status
    if ($null -ne $s -and $s.pid -eq $proc.Id -and (& $condition $s)) { return $s }
    if ($proc.HasExited) {
      throw "Host exited before $description (exit code $($proc.ExitCode)). Last status: $((Read-Status) | ConvertTo-Json -Compress)"
    }
    Start-Sleep -Milliseconds 150
  } while ((Get-Date) -lt $deadline)
  $last = Read-Status
  throw "Timed out waiting for $description. Last status: $($last | ConvertTo-Json -Compress)"
}
function Get-HostProcesses { @(Get-Process -Name 'AuroraWish', 'ChristmasWallpaper' -ErrorAction SilentlyContinue) }
function Stop-AllHosts {
  foreach ($p in (Get-HostProcesses)) { try { $p.Kill(); $p.WaitForExit(3000) | Out-Null } catch {} }
  Start-Sleep -Milliseconds 250
}
function Stop-Host($proc) {
  if ($null -eq $proc -or $proc.HasExited) { return }
  $stopProc = Start-Process -FilePath $ExePath -ArgumentList '--stop' -PassThru -Wait
  if ($stopProc.ExitCode -ne 0) { throw "--stop exited with $($stopProc.ExitCode)" }
  # --stop must be synchronous: no WaitForExit grace after the helper returns.
  $proc.Refresh()
  if (-not $proc.HasExited) { throw '--stop returned before the host had exited (asynchronous stop)' }
  if ((Get-HostProcesses).Count -ne 0) { throw 'Stray host process remains immediately after --stop returned' }
}
function Assert-Bool($actual, [bool]$expected, [string]$what) {
  if (-not ($actual -is [bool]) -or $actual -ne $expected) {
    $shown = if ($null -eq $actual) { '<missing>' } else { "$actual ($($actual.GetType().Name))" }
    throw "${what}: expected $expected, got $shown"
  }
}
function Wait-ForPreviewLeak([int]$ownerPid, [int]$seconds, [string]$what) {
  $deadline = (Get-Date).AddSeconds($seconds)
  do {
    $cur = Read-Status
    if ($null -eq $cur -or $cur.pid -ne $ownerPid) { throw "Running host pid changed after $what" }
    if ($cur.previewOpen -eq $true -or $cur.previewReady -eq $true) { throw "$what opened preview in running host pid=$ownerPid" }
    Start-Sleep -Milliseconds 100
  } while ((Get-Date) -lt $deadline)
}

# ------------------------------------------------------------------ run
$hostProc = $null
$originalRun = $null
$restoreRun = $false
$exitCode = 0
try {
  # Back up any existing Run value before touching the registry.
  $originalRun = Get-RunEntry
  $restoreRun = $true
  if ($null -eq $originalRun) { Write-Step 'backed up HKCU Run AuroraWish: <absent>' }
  else { Write-Step "backed up HKCU Run AuroraWish ($($originalRun.Kind)): $($originalRun.Value)" }

  # Ensure no stale host holds the Local\AuroraWish.Host mutex.
  $stale = Get-HostProcesses
  if ($stale.Count -gt 0) { Write-Step "stopping $($stale.Count) stale host process(es)" }
  Stop-AllHosts
  if (Test-Path -LiteralPath $dataDir) { Remove-Item -LiteralPath $dataDir -Recurse -Force }
  $env:AURORA_WISH_DATA_DIR = $dataDir
  Write-Host "autostart-smoke: data dir = $dataDir"

  # Phase 1: no Run value -> autostart false, launched silently (no preview).
  Remove-RunValue
  $hostProc = Start-Process -FilePath $ExePath -ArgumentList '--autostart' -PassThru
  $st = Wait-Status 'status with no Run value' $hostProc { param($s) $s.wallpaperReady -eq $true }
  Assert-Bool $st.autostart $false 'no Run value: autostart'
  Assert-Bool $st.previewOpen $false 'no Run value: previewOpen'
  Write-Step "phase 1 (no Run value): pid=$($st.pid) autostart=$($st.autostart) previewOpen=$($st.previewOpen)"
  Stop-Host $hostProc
  $hostProc = $null

  # Phase 2: Run value matches this exe -> autostart true, still silent.
  Set-RunValue $expectedCommand
  $hostProc = Start-Process -FilePath $ExePath -ArgumentList '--autostart' -PassThru
  $st = Wait-Status 'status with matching Run value' $hostProc { param($s) $s.wallpaperReady -eq $true }
  Assert-Bool $st.autostart $true 'matching Run value: autostart'
  Assert-Bool $st.previewOpen $false 'matching Run value: previewOpen'
  Write-Step "phase 2 (matching Run value): pid=$($st.pid) autostart=$($st.autostart) previewOpen=$($st.previewOpen)"
  Stop-Host $hostProc
  $hostProc = $null

  # Phase 3: Run value points at a stale exe -> autostart false.
  Set-RunValue $staleCommand
  $hostProc = Start-Process -FilePath $ExePath -ArgumentList '--autostart' -PassThru
  $st = Wait-Status 'status with stale Run value' $hostProc { param($s) $s.wallpaperReady -eq $true }
  Assert-Bool $st.autostart $false 'stale Run value: autostart'
  Assert-Bool $st.previewOpen $false 'stale Run value: previewOpen'
  Write-Step "phase 3 (stale Run value): pid=$($st.pid) autostart=$($st.autostart) previewOpen=$($st.previewOpen)"
  Stop-Host $hostProc
  $hostProc = $null

  # Phase 4: duplicate autostart launches must stay silent in the already-running host.
  Set-RunValue $expectedCommand
  $hostProc = Start-Process -FilePath $ExePath -ArgumentList '--autostart' -PassThru
  $st = Wait-Status 'status before duplicate autostart launches' $hostProc { param($s) $s.wallpaperReady -eq $true }
  Assert-Bool $st.previewOpen $false 'before duplicate autostart launches: previewOpen'
  $firstPid = [int]$st.pid
  foreach ($dupArgs in @('--autostart', '--preview --autostart')) {
    $dup = Start-Process -FilePath $ExePath -ArgumentList $dupArgs -PassThru -Wait
    if ($dup.ExitCode -ne 0) { throw "duplicate '$dupArgs' exited with $($dup.ExitCode)" }
    Wait-ForPreviewLeak $firstPid 8 "duplicate '$dupArgs'"
    if ($hostProc.HasExited) { throw "Running host exited after duplicate '$dupArgs'" }
    $cur = Read-Status
    if ($null -eq $cur -or $cur.pid -ne $firstPid) { throw "Running host pid changed after duplicate '$dupArgs'" }
    Assert-Bool $cur.previewOpen $false "after duplicate '$dupArgs': previewOpen"
    Assert-Bool $cur.autostart $true "after duplicate '$dupArgs': autostart"
    Write-Step "phase 4 (duplicate '$dupArgs'): duplicate exit=0, host pid=$firstPid unchanged, previewOpen=False"
  }
  Stop-Host $hostProc
  $hostProc = $null

  Write-Host 'autostart-smoke: PASS'
}
catch {
  Write-Host "autostart-smoke: FAIL — $($_.Exception.Message)"
  $exitCode = 1
}
finally {
  if ($null -ne $hostProc) {
    try { Stop-AllHosts } catch {}
  }
  if ($restoreRun) {
    try {
      Restore-RunEntry $originalRun
      Write-Step 'restored original HKCU Run AuroraWish value: OK'
    } catch {
      Write-Host "autostart-smoke: FAIL — could not restore HKCU Run value: $($_.Exception.Message)"
      $exitCode = 1
    }
  }
  if ($null -eq $previousDataDir) { Remove-Item Env:AURORA_WISH_DATA_DIR -ErrorAction SilentlyContinue }
  else { $env:AURORA_WISH_DATA_DIR = $previousDataDir }
  for ($i = 0; $i -lt 10 -and (Test-Path -LiteralPath $dataDir); $i++) {
    try { Remove-Item -LiteralPath $dataDir -Recurse -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 200 }
  }
  if (Test-Path -LiteralPath $dataDir) { Write-Host "autostart-smoke: warning — could not remove temp data dir: $dataDir" }
}
exit $exitCode
