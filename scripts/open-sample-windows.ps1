# Opens the running sample in a window of its own, called by start-sample.cmd once the server on the
# sample's port says it is the sample: the sample app, in Edge or Chrome as an app-style window
# (--app=), never as a tab beside another copy of the app. The "Skallary Sample commands" window
# does not open here; Sample-Commands.cmd opens it when it is wanted (open-sample-commands.ps1).
# For tests: -Describe prints each step instead of taking it, and -Browsers replaces the browsers
# looked for (paths separated by ;).
# Exit code 1 when no browser window could be opened.
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [string[]]$Browsers = @(),
  [switch]$Describe
)
$ErrorActionPreference = 'Stop'

# -Browsers arrives as one string through powershell -File: the paths are separated by ;.
$Browsers = @($Browsers | ForEach-Object { $_ -split ';' } | Where-Object { $_ })
# Edge first (Windows always has it), then Chrome, in the usual install folders.
if ($Browsers.Count -eq 0) {
  $Browsers = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
}

# Quotes one argument for a Windows command line, so a folder with spaces stays one argument.
function Format-Arg([string]$a) {
  if ($a -eq '' -or $a -match '[\s"]') { return '"' + ($a -replace '"', '\"') + '"' }
  return $a
}

function Start-Step([string]$exe, [string[]]$arguments) {
  $line = ($arguments | ForEach-Object { Format-Arg $_ }) -join ' '
  if ($Describe) {
    Write-Output "start $(Format-Arg $exe) $line"
    return
  }
  Start-Process -FilePath $exe -ArgumentList $line | Out-Null
}

# The browser window.
$opened = $false
foreach ($browser in $Browsers) {
  if (-not $browser -or -not (Test-Path -LiteralPath $browser -PathType Leaf)) { continue }
  try {
    Start-Step $browser @("--app=$Url", '--new-window')
    $opened = $true
    break
  } catch {
    # This browser would not start; try the next one.
  }
}
if (-not $opened) {
  Write-Output "Could not open Edge or Chrome for the sample. Open a new browser window yourself, not a tab beside your own app, and go to $Url."
}

if (-not $opened) { exit 1 }
exit 0
