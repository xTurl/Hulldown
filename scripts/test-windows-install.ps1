param(
  [Parameter(Mandatory)][string]$Installer,
  [Parameter(Mandatory)][ValidateSet("fresh", "upgrade", "update")][string]$Scenario
)
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Use an isolated GitHub-hosted Windows runner.'
}
$root = Join-Path $env:LOCALAPPDATA 'hulldown'
if (Test-Path $root) { throw 'Expected a clean Windows profile.' }
$testProfile = Join-Path $env:RUNNER_TEMP 'Hulldown QA Łódź'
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
  if ($Expected -ne $baseline) {
    if ($env:WINDOWS_SIGNING_THUMBPRINT) {
      $signature = Get-AuthenticodeSignature -LiteralPath $binary
      if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $env:WINDOWS_SIGNING_THUMBPRINT) {
        throw 'Unexpected application signature.'
      }
    }
    $sqlite = Join-Path $root "app-$Expected\resources\node_modules\better-sqlite3\build\Release\better_sqlite3.node"
    if (!(Test-Path -LiteralPath $sqlite -PathType Leaf)) { throw 'Missing packaged native SQLite binding.' }
  }
  Write-Host "Installed $Expected"
}
function Test-HulldownShortcut {
  # Check the created link separately so a failure doesn't hide the UI and migration results.
  $desktop = [Environment]::GetFolderPath('DesktopDirectory')
  $shell = New-Object -ComObject WScript.Shell
  foreach ($file in Get-ChildItem -LiteralPath $desktop -Filter '*.lnk' -File) {
    $link = $shell.CreateShortcut($file.FullName)
    $direct = $link.TargetPath -eq "$root\hulldown.exe" -and !$link.Arguments
    $legacy = $link.TargetPath -eq "$root\Update.exe" -and
      $link.Arguments -match '^--processStart(?:AndWait)?(?:=|\s+)(?:"hulldown\.exe"|hulldown\.exe)\s*$'
    if ($direct -or $legacy) {
      Write-Host "Verified desktop shortcut through $(Split-Path $link.TargetPath -Leaf)"
      return
    }
  }
  throw 'No desktop shortcut to the installed Squirrel launcher.'
}
function Test-Hulldown([string]$Expected, [string]$Mode) {
  # Exercise the Squirrel root launcher, including after upgrade.
  $checks = @()
  if ($Mode -ne 'baseline') {
    $checks += '--check-views'
    # Both starts after migration have a saved v3 row without the original replay.
    if ($Scenario -ne 'fresh') { $checks += '--from-baseline' }
  }
  node scripts/smoke-desktop.mjs "$root\hulldown.exe" "$testProfile" $Expected $Mode @checks
  if ($LASTEXITCODE -ne 0) { throw "Desktop check failed for $Mode" }

  # The root launcher may exit before the versioned app releases the profile.
  $until = [DateTime]::UtcNow.AddSeconds(20)
  while (Get-Process -Name hulldown -ErrorAction SilentlyContinue) {
    if ([DateTime]::UtcNow -ge $until) { throw "Hulldown did not exit after $Mode" }
    Start-Sleep -Milliseconds 250
  }
}
if ($Scenario -ne 'fresh') {
  $old = Join-Path $env:RUNNER_TEMP 'Hulldown-Previous-Setup.exe'
  Invoke-WebRequest "https://github.com/xTurl/hulldown-releases/releases/download/v$baseline/Hulldown-Setup.exe" -OutFile $old
  if ((Get-FileHash $old -Algorithm SHA256).Hash -ne '712c9ebe1280ef109e030ef388a9311612876c377921b6179b83f63ad392e6d2') {
    throw 'Unexpected checksum for the previous release'
  }
  Install-Hulldown $old $baseline
  Test-Hulldown $baseline 'baseline'
  # 1.12.2 predates account linking. Use a separate synthetic session across the real installer run.
  if ($Scenario -eq 'update') {
    # Exercise the two commands used by Electron's Squirrel autoUpdater on a local feed.
    $feed = Split-Path -Parent $Installer
    ./scripts/test-windows-wg.ps1 -BetweenStarts {
      foreach ($command in @('--checkForUpdate', '--update')) {
        $process = Start-Process -FilePath "$root\Update.exe" -ArgumentList @($command, ('"' + $feed + '"')) -PassThru
        if (!$process.WaitForExit(120000) -or $process.ExitCode -ne 0) { throw "Squirrel failed $command" }
      }
      if (!(Test-Path -LiteralPath "$root\app-$version\hulldown.exe")) { throw 'Missing updated app.' }
    }
  } else {
    ./scripts/test-windows-wg.ps1 -BetweenStarts { Install-Hulldown $Installer $version }
  }
} else {
  Install-Hulldown $Installer $version
}
Test-Hulldown $version $(if ($Scenario -eq 'fresh') { 'fresh' } else { 'upgrade' })
Test-Hulldown $version 'restart'
Test-HulldownShortcut
if ($Scenario -eq 'fresh') {
  ./scripts/test-windows-wg-live.ps1 -CheckControls -Executable "$root\app-$version\hulldown.exe"
}
