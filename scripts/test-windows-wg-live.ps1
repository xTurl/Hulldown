#Requires -Version 7.2
# Runs against a regular installed build. Never attach a debugger or automate the WG website.
[CmdletBinding(DefaultParameterSetName='Installed')]
param(
  [Parameter(ParameterSetName='Installed')][string]$Executable,
  [Parameter(Mandatory,ParameterSetName='Setup')][string]$Installer,
  [Parameter(Mandatory,ParameterSetName='Setup')][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$InstallerSha256,
  [ValidateSet('EU','NA','ASIA')][string]$Region = 'EU',
  [Parameter(ParameterSetName='Installed')][switch]$CheckControls
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Run this test in an interactive Windows desktop session.' }
if (!$CheckControls -and ($env:CI -or $env:GITHUB_ACTIONS)) { throw 'Live sign-in is disabled in CI.' }
if (Get-Process -Name hulldown -ErrorAction SilentlyContinue) { throw 'Close Hulldown before testing.' }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$installRoot = Join-Path $env:LOCALAPPDATA 'hulldown'
if ($Installer) {
  if (Test-Path -LiteralPath $installRoot) { throw 'Use -Executable for an existing installation.' }
  $setup = (Resolve-Path -LiteralPath $Installer).Path
  if ((Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash -ne $InstallerSha256) { throw 'Unexpected installer checksum.' }
  $install = Start-Process -FilePath $setup -ArgumentList '-s' -PassThru
  if (!$install.WaitForExit(120000) -or $install.ExitCode) { throw 'Setup failed.' }
}
if (!$Executable) {
  $apps = @(Get-ChildItem -LiteralPath $installRoot -Directory -Filter 'app-*' |
    Where-Object Name -Match '^app-\d+\.\d+\.\d+$' | Sort-Object { [version]$_.Name.Substring(4) } -Descending)
  if (!$apps.Count) { throw 'No installed version found.' }
  $Executable = Join-Path $apps[0].FullName 'hulldown.exe'
}
$exe = (Resolve-Path -LiteralPath $Executable).Path
if (!(Test-Path -LiteralPath (Join-Path (Split-Path $exe) 'resources\app.asar'))) {
  throw 'Select the versioned Hulldown executable, not the Squirrel launcher.'
}
$version = (Get-Content -LiteralPath "$PSScriptRoot/../package.json" -Raw | ConvertFrom-Json).version
$pl = Get-Content -LiteralPath "$PSScriptRoot/../src/shared/i18n/pl.json" -Raw | ConvertFrom-Json -AsHashtable
$account = 101
if (!$CheckControls) {
  $inputId = Read-Host 'Numeric WoT account ID for this authorized test (never enter a password or token)'
  if ($inputId -notmatch '^[1-9][0-9]{0,14}$') { throw 'Expected a numeric account ID.' }
  $account = [long]$inputId
}
$profile = Join-Path $env:LOCALAPPDATA ('Hulldown-Live-Test-' + [guid]::NewGuid().ToString('N'))
$session = Join-Path $profile 'wg-session.bin'
$journal = Join-Path $profile 'diagnostics.jsonl'
$script:client = $null
$script:run = 0
$script:checks = [Collections.Generic.List[string]]::new()
function Confirm-TestStep([string]$Text) {
  $script:checks.Add($Text)
  Write-Host "PASS $Text"
}
function Get-TestEvents {
  if (Test-Path -LiteralPath $journal) {
    $rows = [IO.File]::ReadAllLines($journal)
    if ($rows -match 'access_token|redirect_uri|127\.0\.0\.1|openid\.|wg-session\.bin|private\.(credits|garage|boosters)') {
      throw 'Unexpected credential marker in diagnostics.'
    }
    foreach ($row in $rows) {
      if ($row) { $row | ConvertFrom-Json }
    }
  }
}
function Wait-TestEvent([string]$Code, [string]$Result, [int]$Seconds = 45, [int]$After = 0) {
  $limit = [datetime]::UtcNow.AddSeconds($Seconds)
  do {
    if ($script:client.HasExited) { throw 'Test application exited unexpectedly.' }
    $events = @(Get-TestEvents | Where-Object { $_.run -eq $script:run -and $_.op -gt $After })
    if ($events | Where-Object { $_.code -match '^wg-(auth-(?!partial)|link-memory-only|revocation-(active|unconfirmed)|removal-failed)' }) {
      throw 'WG connection or storage check failed. Review the status in Hulldown and check active sessions at WG.'
    }
    if ($events | Where-Object { $_.code -eq $Code -and $_.result -eq $Result }) { return }
    Start-Sleep -Milliseconds 400
  } while ([datetime]::UtcNow -lt $limit)
  throw "Missing $Code $Result"
}
function Start-TestClient {
  $script:client = Start-Process -FilePath $exe -PassThru -ArgumentList @("--user-data-dir=`"$profile`"", '--force-renderer-accessibility')
  $limit = [datetime]::UtcNow.AddSeconds(35)
  do {
    Start-Sleep -Milliseconds 300
    $script:client.Refresh()
    if ($script:client.HasExited) { throw 'The test build did not stay open.' }
    $ready = Get-TestEvents | Where-Object { $_.run -gt $script:run -and $_.code -eq 'vue-ready' } | Select-Object -Last 1
    if ($ready -and $script:client.MainWindowHandle -ne 0) {
      $script:run = $ready.run
      return
    }
  } while ([datetime]::UtcNow -lt $limit)
  throw 'Missing test window or diagnostics.'
}
function Close-TestClient {
  if (!$script:client -or $script:client.HasExited) { return }
  if (!$script:client.CloseMainWindow() -or !$script:client.WaitForExit(20000)) { throw 'Close the isolated test window manually.' }
}
function Invoke-TestControl([string]$Label, [string]$Action = 'Invoke') {
  $limit = [datetime]::UtcNow.AddSeconds(15)
  do {
    $window = [Windows.Automation.AutomationElement]::FromHandle($script:client.MainWindowHandle)
    if (!$window -or $window.Current.ProcessId -ne $script:client.Id) { throw 'Lost the test window.' }
    foreach ($name in @($Label,$pl[$Label])) {
      if (!$name) { continue }
      $match = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $name)
      $nodes = $window.FindAll([Windows.Automation.TreeScope]::Descendants, $match)
      foreach ($node in $nodes) {
        if (!$node.Current.IsEnabled) { continue }
        if ($Action -eq 'Find') { return }
        $pattern = $null
        if ($Action -eq 'Remember' -and $node.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) {
          if ($pattern.Current.ToggleState -ne 'Off') { throw 'Remember must be off by default.' }
          $pattern.Toggle()
          return
        }
        if ($Action -eq 'Remember') { continue }
        if ($node.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
          $pattern.Invoke()
          return
        }
        if ($node.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) {
          $pattern.Expand()
          return
        }
      }
    }
    Start-Sleep -Milliseconds 300
  } while ([datetime]::UtcNow -lt $limit)
  throw "Control unavailable in the test window ($Label)"
}
function Open-TestSettings {
  Invoke-TestControl 'Player and settings'
  Invoke-TestControl 'Settings'
  Invoke-TestControl 'Wargaming account' 'Find'
}
function Assert-TestSignedOut {
  Wait-TestEvent 'wg-restore' 'empty'
  if (Get-ChildItem -LiteralPath $profile -Filter 'wg-session.bin*' -Force) { throw 'Unexpected session file.' }
  Invoke-TestControl 'Connect Wargaming account' 'Find'
}

New-Item $profile -ItemType Directory | Out-Null
try {
  $folder = (New-Item (Join-Path $profile 'Replays') -ItemType Directory).FullName
  @{ username='TestPlayer'; accountId=$account; region=$Region.ToUpperInvariant(); replaysDir=$folder; autoRefresh=$false } |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $profile 'config.json') -Encoding utf8NoBOM
  @{ lastSeenVersion=$version } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $profile 'app-state.json') -Encoding utf8NoBOM
  Start-TestClient
  Open-TestSettings
  Confirm-TestStep 'Isolated profile and Windows accessibility controls'
  if (!$CheckControls) {
    Assert-TestSignedOut
    Invoke-TestControl 'Remember on this device for up to 7 days if secure storage is available' 'Remember'
    Invoke-TestControl 'Connect Wargaming account'
    Write-Host 'Review the permission dialog and continue. Sign in only on the WG website. Do not copy the return address.'
    Wait-TestEvent 'wg-link-saved' 'ok' 300
    if (!(Test-Path -LiteralPath $session -PathType Leaf)) { throw 'Session was not saved.' }
    Confirm-TestStep 'Verified sign-in and remembered session'
    Close-TestClient
    Start-TestClient
    Wait-TestEvent 'wg-restore' 'ok'
    Open-TestSettings
    $last = (Get-TestEvents | Where-Object { $_.run -eq $script:run } | Measure-Object op -Maximum).Maximum
    Invoke-TestControl 'Refresh'
    Wait-TestEvent 'wg-sync' 'ok' 45 $last
    Confirm-TestStep 'Restore and private refresh after restart'
    Invoke-TestControl 'Disconnect WG'
    Wait-TestEvent 'wg-revocation-confirmed' 'ok'
    if (Get-ChildItem -LiteralPath $profile -Filter 'wg-session.bin*' -Force) { throw 'Session file remains after disconnect.' }
    Confirm-TestStep 'Token invalidation and local removal'
    Close-TestClient
    Start-TestClient
    Open-TestSettings
    Assert-TestSignedOut
    Confirm-TestStep 'Signed out after a second restart'
  }
  Close-TestClient
  Get-TestEvents | Out-Null
  Confirm-TestStep 'Diagnostic marker check'
  [pscustomobject]@{ Result='PASS'; Checks=$script:checks.ToArray() } | ConvertTo-Json
} finally {
  if (Test-Path -LiteralPath $session) {
    Write-Warning 'Check Sessions in WG Account Management and revoke the application session if present.'
  }
  Close-TestClient
  Remove-Item -LiteralPath $profile -Recurse -Force
}
