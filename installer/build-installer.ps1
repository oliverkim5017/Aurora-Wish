$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $root

dotnet publish 'host\AuroraWish.csproj' -c Release -o app
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed (exit $LASTEXITCODE)" }

$iscc = $null
$cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
if ($null -ne $cmd) { $iscc = $cmd.Source }
if (-not $iscc) {
  foreach ($candidate in @(
    'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
    'C:\Program Files\Inno Setup 6\ISCC.exe',
    (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
  )) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { $iscc = $candidate; break }
  }
}
if (-not $iscc) { throw 'ISCC.exe not found. Install Inno Setup 6 first.' }
Write-Host "Using ISCC: $iscc"

& $iscc 'installer\AuroraWish.iss'
if ($LASTEXITCODE -ne 0) { throw "ISCC failed (exit $LASTEXITCODE)" }

$installer = Join-Path $root 'dist\AuroraWish-Setup.exe'
if (-not (Test-Path -LiteralPath $installer -PathType Leaf)) { throw "Installer not found: $installer" }
Get-Item -LiteralPath $installer | Select-Object FullName, Length, LastWriteTime
