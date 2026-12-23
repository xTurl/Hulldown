param(
  [Parameter(Mandatory)][string]$Installer,
  [Parameter(Mandatory)][ValidateSet("fresh", "upgrade")][string]$Scenario
)
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Use an isolated GitHub-hosted Windows runner.'
}
$root = Join-Path $env:LOCALAPPDATA 'hulldown'
if (Test-Path $root) { throw 'Expected a clean Windows profile.' }
$testProfile = Join-Path $env:RUNNER_TEMP 'Hulldown QA'
$baseline = '1.12.2'
$version = (Get-Content 'package.json' -Raw | ConvertFrom-Json).version
function Install-Hulldown([string]$Setup, [string]$Expected) {
  $setupProcess = Start-Process -FilePath $Setup -ArgumentList '-s' -PassThru
  if (!$setupProcess.WaitForExit(120000)) { throw "Setup timed out for $Expected" }
  if ($setupProcess.ExitCode -ne 0) { throw "Setup returned $($setupProcess.ExitCode)" }
  $binary = Join-Path $root "app-$Expected\hulldown.exe"
  foreach ($file in @($binary, "$root\Update.exe", "$root\hulldown.exe")) {
    if (!(Test-Path $file -PathType Leaf)) { throw "Missing $file" }
  }
  Write-Host "Installed $Expected"
}
function Test-Hulldown([string]$Expected, [string]$Mode) {
  # Start via the same launcher as the user's shortcut, including after upgrade.
  node scripts/smoke-desktop.mjs "$root\hulldown.exe" "$testProfile" $Expected $Mode
  if ($LASTEXITCODE -ne 0) { throw "Desktop check failed for $Mode" }
}
if ($Scenario -eq 'upgrade') {
  $old = Join-Path $env:RUNNER_TEMP 'Hulldown-Previous-Setup.exe'
  Invoke-WebRequest "https://github.com/xTurl/hulldown-releases/releases/download/v$baseline/Hulldown-Setup.exe" -OutFile $old
  if ((Get-FileHash $old -Algorithm SHA256).Hash -ne '712c9ebe1280ef109e030ef388a9311612876c377921b6179b83f63ad392e6d2') {
    throw 'Unexpected checksum for the previous release'
  }
  Install-Hulldown $old $baseline
  Test-Hulldown $baseline 'baseline'
}
Install-Hulldown $Installer $version
Test-Hulldown $version $Scenario
Test-Hulldown $version 'restart'
