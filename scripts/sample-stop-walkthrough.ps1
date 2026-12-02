# Stops the walk-through sample server, but only the one Start-Sample.cmd started.
# Prints one word:
#   none      nothing answers on the port
#   foreign   something answers that is not a walk-through sample, or this launcher did not start it
#   stopped   the remembered server was stopped and the port is free again
#   stuck     the remembered server was stopped but the port did not free in time
param(
  [Parameter(Mandatory = $true)][int]$Port,
  [Parameter(Mandatory = $true)][string]$PidFile,
  [int]$WaitSeconds = 15
)
$ErrorActionPreference = 'Stop'
$url = "http://127.0.0.1:$Port/api/instance"

function Get-Instance {
  try { return Invoke-RestMethod -Uri $url -TimeoutSec 2 } catch { return $null }
}

$answer = Get-Instance
if ($null -eq $answer) { 'none'; exit 0 }
if ($answer.walkthrough -ne $true) { 'foreign'; exit 0 }

# Only the process this launcher remembered, and only while it is still a node process.
$remembered = $null
if (Test-Path -LiteralPath $PidFile) {
  $text = (Get-Content -LiteralPath $PidFile -TotalCount 1).Trim()
  if ($text -match '^\d+$') { $remembered = [int]$text }
}
if ($null -eq $remembered) { 'foreign'; exit 0 }
$proc = Get-Process -Id $remembered -ErrorAction SilentlyContinue
if ($null -eq $proc -or $proc.ProcessName -ne 'node') { 'foreign'; exit 0 }

& taskkill.exe /PID $remembered /T /F | Out-Null
Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue

$until = (Get-Date).AddSeconds($WaitSeconds)
while ((Get-Date) -lt $until) {
  if ($null -eq (Get-Instance)) { 'stopped'; exit 0 }
  Start-Sleep -Milliseconds 300
}
'stuck'
