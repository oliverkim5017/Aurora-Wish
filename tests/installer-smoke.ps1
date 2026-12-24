$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

function Write-Step([string]$text) { Write-Host "  $text" }

$InstallerPath = Join-Path $root 'dist\AuroraWish-Setup.exe'
if (-not (Test-Path -LiteralPath $InstallerPath -PathType Leaf)) {
  throw "Missing installer: $InstallerPath (run installer\build-installer.ps1 first)"
}
$InstallerPath = (Resolve-Path -LiteralPath $InstallerPath).Path
Write-Host "installer-smoke: installer = $InstallerPath"

# ------------------------------------------------------------------ safety preflight
$programsDir = [Environment]::GetFolderPath('Programs')
$desktopDir = [Environment]::GetFolderPath('Desktop')
$groupDir = Join-Path $programsDir 'Aurora Wish'
$desktopLink = Join-Path $desktopDir 'Aurora Wish.lnk'
$defaultInstallDir = Join-Path $env:LOCALAPPDATA 'Programs\AuroraWish'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\{8F3C2A6E-5B1D-4C7A-9E2F-1A6B3C4D5E7F}_is1'
$preexisting = @()
foreach ($path in @($groupDir, $desktopLink, $defaultInstallDir)) {
  if (Test-Path -LiteralPath $path) { $preexisting += $path }
}
if (Test-Path -LiteralPath $uninstallKey) { $preexisting += $uninstallKey }
if ($preexisting.Count -gt 0) {
  throw "Refusing to overwrite a pre-existing Aurora Wish install: $($preexisting -join '; ')"
}

# ------------------------------------------------------------------ registry helpers
$runKeyPath = 'Software\Microsoft\Windows\CurrentVersion\Run'
$runValueName = 'AuroraWish'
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

# ------------------------------------------------------------------ process / wait helpers
function Get-AuroraProcesses { @(Get-Process -Name 'AuroraWish' -ErrorAction SilentlyContinue) }
function Stop-AllAurora {
  $procs = @(Get-AuroraProcesses)
  foreach ($p in $procs) {
    try {
      if (-not $p.HasExited) { $p.Kill(); $p.WaitForExit(5000) | Out-Null }
    } catch { }
  }
  Start-Sleep -Milliseconds 250
  $left = @(Get-AuroraProcesses)
  if ($left.Count -gt 0) { throw "Could not stop AuroraWish process(es): $($left.Id -join ', ')" }
  return $procs.Count
}
function Wait-For([string]$description, [scriptblock]$condition, [int]$timeoutSec = 20) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  do {
    if (& $condition) { return }
    Start-Sleep -Milliseconds 200
  } while ((Get-Date) -lt $deadline)
  throw "Timed out waiting for $description"
}

$workRoot = Join-Path $env:TEMP ("AuroraWish-installer-smoke-" + [guid]::NewGuid().ToString('N'))
$installDir = Join-Path $workRoot 'install'
$dataDir = Join-Path $workRoot 'data'
$installedExe = Join-Path $installDir 'AuroraWish.exe'
$uninstaller = Join-Path $installDir 'unins000.exe'
$licensePath = Join-Path $installDir 'LICENSE'
$statusPath = Join-Path $dataDir 'status.json'
$photoSentinel = Join-Path $dataDir 'photos\keep.txt'
$expectedRunValue = '"' + $installedExe + '" --autostart'
$shortcutNames = @('Aurora Wish.lnk', 'Preview & Controls.lnk', 'Uninstall Aurora Wish.lnk')
$startLink = Join-Path $groupDir 'Aurora Wish.lnk'
$previewLink = Join-Path $groupDir 'Preview & Controls.lnk'
$uninstallLink = Join-Path $groupDir 'Uninstall Aurora Wish.lnk'

function Read-Status {
  try {
    if (-not (Test-Path -LiteralPath $statusPath)) { return $null }
    return Get-Content -LiteralPath $statusPath -Raw -ErrorAction Stop | ConvertFrom-Json
  } catch { return $null }
}
function Wait-Status([string]$description, $proc, [scriptblock]$condition, [int]$timeoutSec = 45) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  do {
    $s = Read-Status
    if ($null -ne $s -and $s.pid -eq $proc.Id -and (& $condition $s)) { return $s }
    if ($proc.HasExited) {
      $last = Read-Status
      $tail = if ($null -eq $last) { '<no status>' } else { $last | ConvertTo-Json -Compress }
      throw "Aurora Wish exited before $description (exit code $($proc.ExitCode)). Last status: $tail"
    }
    Start-Sleep -Milliseconds 150
  } while ((Get-Date) -lt $deadline)
  $last = Read-Status
  $tail = if ($null -eq $last) { '<no status>' } else { $last | ConvertTo-Json -Compress }
  throw "Timed out waiting for $description. Last status: $tail"
}

function Invoke-SilentInstall([string]$phase) {
  $args = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR="{0}" /TASKS="autostart"' -f $installDir
  $proc = Start-Process -FilePath $InstallerPath -ArgumentList $args -PassThru -Wait
  if ($proc.ExitCode -ne 0) { throw "$phase installer exited with $($proc.ExitCode)" }
  return $proc.ExitCode
}
function Assert-Installed([string]$phase) {
  if (-not (Test-Path -LiteralPath $installedExe -PathType Leaf)) { throw "${phase}: missing installed exe $installedExe" }
  if (-not (Test-Path -LiteralPath $licensePath -PathType Leaf)) { throw "${phase}: missing installed LICENSE $licensePath" }
  if (Test-Path -LiteralPath (Join-Path $installDir 'web')) { throw "${phase}: installer unexpectedly put a web folder beside the exe" }
  if (-not (Test-Path -LiteralPath $uninstaller -PathType Leaf)) { throw "${phase}: missing uninstaller $uninstaller" }
  foreach ($name in $shortcutNames) {
    $link = Join-Path $groupDir $name
    if (-not (Test-Path -LiteralPath $link -PathType Leaf)) { throw "${phase}: missing Start Menu shortcut $link" }
  }
  if (Test-Path -LiteralPath $desktopLink) { throw "${phase}: desktop shortcut was created even though only autostart was selected" }
  if (Test-Path -LiteralPath $defaultInstallDir) { throw "${phase}: default install dir was created: $defaultInstallDir" }
  $run = Get-RunEntry
  if ($null -eq $run) { throw "${phase}: HKCU Run AuroraWish is missing" }
  if ($run.Kind -ne [Microsoft.Win32.RegistryValueKind]::String) { throw "${phase}: HKCU Run AuroraWish kind is $($run.Kind), expected String" }
  if ($run.Value -cne $expectedRunValue) { throw "${phase}: HKCU Run AuroraWish is '$($run.Value)', expected '$expectedRunValue'" }
}
function Stop-InstalledApp($proc) {
  if ($null -eq $proc) { return }
  if (-not $proc.HasExited) {
    $stop = Start-Process -FilePath $installedExe -ArgumentList '--stop' -PassThru -Wait
    if ($stop.ExitCode -ne 0) { throw "--stop exited with $($stop.ExitCode)" }
    if (-not $proc.WaitForExit(15000)) { throw "Installed app pid=$($proc.Id) did not exit after --stop" }
  }
  Wait-For 'no AuroraWish process after --stop' { @(Get-AuroraProcesses).Count -eq 0 } 10
}
function Assert-Uninstalled {
  if (@(Get-AuroraProcesses).Count -ne 0) { throw "AuroraWish process remains after uninstall: $((Get-AuroraProcesses).Id -join ', ')" }
  if (Test-Path -LiteralPath $installedExe) { throw "Installed exe still exists after uninstall: $installedExe" }
  foreach ($name in $shortcutNames) {
    $link = Join-Path $groupDir $name
    if (Test-Path -LiteralPath $link) { throw "Start Menu shortcut still exists after uninstall: $link" }
  }
  if (Test-Path -LiteralPath $desktopLink) { throw "Desktop shortcut still exists after uninstall: $desktopLink" }
  $run = Get-RunEntry
  if ($null -ne $run) { throw "HKCU Run AuroraWish still exists after uninstall: $($run.Value)" }
  if (-not (Test-Path -LiteralPath $dataDir -PathType Container)) { throw "Temp data dir was removed by uninstall: $dataDir" }
  if (-not (Test-Path -LiteralPath $photoSentinel -PathType Leaf)) { throw "Temp photo data was removed by uninstall: $photoSentinel" }
}

# ------------------------------------------------------------------ run
$appProc = $null
$originalRun = $null
$restoreRun = $false
$ownedInstall = $false
$previousDataDir = $env:AURORA_WISH_DATA_DIR
$exitCode = 0
try {
  $originalRun = Get-RunEntry
  $restoreRun = $true
  if ($null -eq $originalRun) { Write-Step 'backed up HKCU Run AuroraWish: <absent>' }
  else { Write-Step "backed up HKCU Run AuroraWish ($($originalRun.Kind)): $($originalRun.Value)" }

  $stopped = Stop-AllAurora
  Write-Step "stopped $stopped pre-existing AuroraWish process(es)"
  $env:AURORA_WISH_DATA_DIR = $dataDir
  Write-Host "installer-smoke: install dir = $installDir"
  Write-Host "installer-smoke: data dir = $dataDir"

  # Phase 1: silent per-user install into the temp directory.
  $ownedInstall = $true
  Write-Step 'phase 1: silent install to temp dir with autostart task'
  $null = Invoke-SilentInstall 'phase 1'
  Assert-Installed 'phase 1'
  Write-Step 'installed exe, LICENSE, uninstaller, Start Menu shortcuts, and HKCU Run value: OK'

  $appProc = Start-Process -FilePath $installedExe -ArgumentList '--preview' -PassThru
  $st = Wait-Status 'previewReady from installed exe' $appProc { param($s) $s.previewReady -eq $true -and $s.previewOpen -eq $true }
  $extracted = @(Get-ChildItem -Path (Join-Path $dataDir 'web\*\index.html') -ErrorAction SilentlyContinue)
  if ($extracted.Count -eq 0) { throw "Installed exe did not extract embedded web assets under $dataDir\web" }
  if (Test-Path -LiteralPath (Join-Path $installDir 'web')) { throw 'Installed exe created a web folder beside the exe' }
  Set-Content -LiteralPath $photoSentinel -Value 'installer smoke sentinel' -Encoding ascii
  Write-Step "installed exe previewReady pid=$($st.pid); extracted web: $($extracted[0].FullName)"
  Stop-InstalledApp $appProc
  $appProc = $null
  Write-Step 'installed exe stopped via --stop: OK'

  # Phase 2: install over a running installed app (exercises PrepareToInstall --stop).
  $appProc = Start-Process -FilePath $installedExe -ArgumentList '--preview' -PassThru
  $st = Wait-Status 'previewReady before running-app reinstall' $appProc { param($s) $s.previewReady -eq $true -and $s.previewOpen -eq $true }
  $oldPid = $st.pid
  Write-Step "phase 2: reinstall over running installed app pid=$oldPid"
  $null = Invoke-SilentInstall 'phase 2 reinstall'
  if (-not $appProc.WaitForExit(15000)) { throw "Running app pid=$oldPid was not stopped by PrepareToInstall" }
  $appProc = $null
  Wait-For 'no stale AuroraWish process after running-app reinstall' { @(Get-AuroraProcesses).Count -eq 0 } 10
  Assert-Installed 'phase 2'
  Write-Step "reinstall over running app exited 0; old pid=$oldPid stopped; no stale process; installed state still OK"

  # Phase 3: restart installed exe, then uninstall silently while it runs.
  Write-Step 'phase 3: restart installed app, then silent uninstall'
  $appProc = Start-Process -FilePath $installedExe -ArgumentList '--preview' -PassThru
  $st = Wait-Status 'previewReady before uninstall' $appProc { param($s) $s.previewReady -eq $true -and $s.previewOpen -eq $true }
  Write-Step "restarted installed app pid=$($st.pid); running before uninstall"
  $uninstallProc = Start-Process -FilePath $uninstaller -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -PassThru -Wait
  if ($uninstallProc.ExitCode -ne 0) { throw "Silent uninstaller exited with $($uninstallProc.ExitCode)" }
  if (-not $appProc.WaitForExit(20000)) { throw 'Running app did not stop after silent uninstall' }
  $appProc = $null
  Wait-For 'silent uninstall cleanup' {
    (-not (Test-Path -LiteralPath $installedExe)) -and
    (-not (Test-Path -LiteralPath $startLink)) -and
    (-not (Test-Path -LiteralPath $previewLink)) -and
    (-not (Test-Path -LiteralPath $uninstallLink)) -and
    ($null -eq (Get-RunEntry))
  } 20
  Assert-Uninstalled
  Write-Step 'uninstaller exit=0; running process stopped; exe/shortcuts/Run value removed; temp data dir and photo sentinel preserved: OK'

  Write-Host 'installer-smoke: PASS'
}
catch {
  Write-Host "installer-smoke: FAIL — $($_.Exception.Message)"
  $exitCode = 1
}
finally {
  $cleanupErrors = @()

  # Stop any host started by this test before removing files.
  try { $null = Stop-AllAurora } catch { $cleanupErrors += "stop processes: $($_.Exception.Message)" }

  # Clean through the uninstaller whenever it exists (normal and failure paths).
  if ((Test-Path -LiteralPath $uninstaller) -or (Test-Path -LiteralPath $installedExe)) {
    if (Test-Path -LiteralPath $uninstaller) {
      try {
        $cleanupUninstall = Start-Process -FilePath $uninstaller -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -PassThru -Wait
        if ($cleanupUninstall.ExitCode -ne 0) { Write-Step "cleanup uninstaller exit=$($cleanupUninstall.ExitCode)" }
        Wait-For 'cleanup uninstaller to remove installed exe' { -not (Test-Path -LiteralPath $installedExe) } 20
      } catch { $cleanupErrors += "uninstaller cleanup: $($_.Exception.Message)" }
    } else {
      $cleanupErrors += "uninstaller missing; cannot run uninstaller cleanup for leftover install dir $installDir"
    }
  }

  # Only remove leftovers after a successful preflight (these paths did not exist before the test).
  foreach ($leftover in @($groupDir, $desktopLink)) {
    if (Test-Path -LiteralPath $leftover) {
      try {
        Remove-Item -LiteralPath $leftover -Recurse -Force -ErrorAction Stop
        Write-Step "removed leftover test shortcut path: $leftover"
      } catch { $cleanupErrors += "leftover shortcut cleanup $leftover`: $($_.Exception.Message)" }
    }
  }

  for ($i = 0; $i -lt 10 -and (Test-Path -LiteralPath $workRoot); $i++) {
    try { Remove-Item -LiteralPath $workRoot -Recurse -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 200 }
  }
  if (Test-Path -LiteralPath $workRoot) { $cleanupErrors += "could not remove temp dir $workRoot" }

  if ($restoreRun) {
    try {
      Restore-RunEntry $originalRun
      Write-Step 'restored original HKCU Run AuroraWish value: OK'
    } catch { $cleanupErrors += "restore HKCU Run: $($_.Exception.Message)" }
  }

  if ($null -eq $previousDataDir) { Remove-Item Env:AURORA_WISH_DATA_DIR -ErrorAction SilentlyContinue }
  else { $env:AURORA_WISH_DATA_DIR = $previousDataDir }

  # Final stop check after uninstaller/cleanup, as required by the test contract.
  try {
    $left = @(Get-AuroraProcesses)
    if ($left.Count -gt 0) {
      $null = Stop-AllAurora
      $after = @(Get-AuroraProcesses)
      if ($after.Count -gt 0) { $cleanupErrors += "AuroraWish still running after cleanup: $($after.Id -join ', ')" }
    }
  } catch { $cleanupErrors += "final process stop: $($_.Exception.Message)" }

  if ($cleanupErrors.Count -gt 0) {
    foreach ($err in $cleanupErrors) { Write-Host "installer-smoke: CLEANUP FAIL — $err" }
    $exitCode = 1
  }
}
exit $exitCode
