# Opens the "Skallary Sample commands" window for the running sample, called by Sample-Commands.cmd
# (scripts\sample-commands.cmd) once the sample's port says which sample is running: Windows
# Terminal, or PowerShell when Terminal is not installed, where skl reaches only that sample (-Base is
# its folder). Then brings the window to the front.
# For tests: -Describe prints each step instead of taking it, and -NoTerminal acts as if Windows
# Terminal were not installed.
param(
  [Parameter(Mandatory = $true)][string]$Repo,
  [string]$Base = '',
  [switch]$Describe,
  [switch]$NoTerminal
)
$ErrorActionPreference = 'Stop'
$Title = 'Skallary Sample commands'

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

# 1. The commands window.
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

# 2. Bring it to the front, retrying while the window appears, and once more after a short wait.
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
exit 0
