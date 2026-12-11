# Opens the running sample in two windows of its own, called by start-sample.cmd once the server on
# the sample's port says it is the sample:
#   1. the sample app, in Edge or Chrome as an app-style window (--app=), never as a tab beside
#      another copy of the app;
#   2. the "Skallary Sample commands" window (Windows Terminal, or PowerShell when Terminal is not
#      installed), where skl reaches only the sample;
# then brings the commands window to the front, so it does not land behind the browser.
# For tests: -Describe prints each step instead of taking it, -Browsers replaces the browsers looked
# for (paths separated by ;), and -NoTerminal acts as if Windows Terminal were not installed.
# Exit code 1 when no browser window could be opened; the commands window still opens.
param(
  [Parameter(Mandatory = $true)][string]$Repo,
  [string]$Base = '',
  [Parameter(Mandatory = $true)][string]$Url,
  [string[]]$Browsers = @(),
  [switch]$Describe,
  [switch]$NoTerminal
)
$ErrorActionPreference = 'Stop'
$Title = 'Skallary Sample commands'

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

# 1. The browser window.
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

# 2. The commands window, after the browser, so it opens on top.
$commands = Join-Path $Repo 'scripts\sample-commands.ps1'
$shell = @('powershell', '-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $commands, '-Repo', $Repo, '-Base', $Base)
$terminal = Get-Command wt.exe -ErrorAction SilentlyContinue
if ($NoTerminal) { $terminal = $null }
try {
  if ($terminal) { Start-Step $terminal.Source (@('--window', 'new', '--title', $Title, '--suppressApplicationTitle') + $shell) }
  else { Start-Step $shell[0] $shell[1..($shell.Count - 1)] }
} catch {
  Write-Output "Could not open the $Title window. In a PowerShell window, run: & '$commands' -Repo '$Repo' -Base '$Base'"
  exit 1
}

# 3. Bring it to the front, retrying while the window appears. A browser that finishes opening
# later can cover it again, so it is brought forward once more after a short wait.
if ($Describe) {
  Write-Output "activate $Title"
} else {
  $wsh = New-Object -ComObject WScript.Shell
  $front = $false
  for ($i = 0; $i -lt 40 -and -not $front; $i++) {
    Start-Sleep -Milliseconds 250
    $front = $wsh.AppActivate($Title)
  }
  if ($front) {
    Start-Sleep -Milliseconds 1500
    $null = $wsh.AppActivate($Title)
  } else {
    Write-Output "The $Title window opened but could not be brought to the front. Find it on the taskbar."
  }
}
if (-not $opened) { exit 1 }
exit 0
