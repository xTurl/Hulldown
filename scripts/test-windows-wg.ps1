#Requires -Version 7.2
param([scriptblock]$BetweenStarts)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Windows DPAPI is required.' }
$directory = Join-Path $env:LOCALAPPDATA ('Hulldown-WG-Test-' + [guid]::NewGuid().ToString('N'))
$bundle = Join-Path $directory 'wg-native.cjs'
node node_modules/electron/install.js
if ($LASTEXITCODE) { throw 'Electron test runtime installation failed.' }
$electron = (Resolve-Path 'node_modules/electron/dist/electron.exe').Path
$previousKey = $env:WG_API_KEY
function Start-WgTestPhase([string]$Phase) {
  $process = Start-Process -FilePath $electron -PassThru -NoNewWindow -ArgumentList @(
    "--user-data-dir=`"$directory`"", "--wg-phase=$Phase", '--disable-background-networking', "`"$bundle`""
  )
  if (!$process.WaitForExit(60000)) {
    $process.Kill($true)
    throw "Timeout in WG test $Phase"
  }
  if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $directory "$Phase.passed"))) {
    throw "Failed WG test $Phase"
  }
  Write-Host "PASS Windows WG $Phase"
}
New-Item $directory -ItemType Directory | Out-Null
try {
  $env:WG_API_KEY = 'synthetic-only'
  & ./node_modules/.bin/esbuild.cmd scripts/qa/wg-native.mjs --platform=node --format=cjs --bundle --alias:electron=./scripts/qa/wg-electron.mjs "--outfile=$bundle"
  if ($LASTEXITCODE) { throw 'Could not build the isolated Electron test.' }
  Start-WgTestPhase 'save'
  $file = Join-Path $directory 'wg-session.bin'
  $acl = Get-Acl -LiteralPath $file
  $grants = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  foreach ($grant in $grants) {
    if ($grant.AccessControlType -eq 'Allow' -and $grant.IdentityReference.Value -in @('S-1-1-0','S-1-5-11','S-1-5-32-545','S-1-5-32-546')) {
      throw 'Session file grants access to a broad group.'
    }
  }
  Write-Host 'PASS Windows session ACL and encrypted synthetic credential'
  if ($BetweenStarts) { & $BetweenStarts }
  Start-WgTestPhase 'restore'
  Start-WgTestPhase 'signed-out'
  Write-Host 'PASS DPAPI restart, revocation, deletion, damaged and expired sessions, temporary mode and redaction'
} finally {
  $env:WG_API_KEY = $previousKey
  Remove-Item -LiteralPath $directory -Recurse -Force
}
