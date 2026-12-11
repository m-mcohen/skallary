# The sample's commands window: a PowerShell prompt whose skl command reaches only the sample.
# -Base is the running sample's folder (the filled sample's or the walk-through's), so commands
# that read the database file read that sample's.
param(
  [Parameter(Mandatory = $true)][string]$Repo,
  [string]$Base = ''
)
$Host.UI.RawUI.WindowTitle = 'Skallary Sample commands'
Set-Location -LiteralPath $Repo
$env:SKALLARY_SAMPLE = '1'
$env:SKALLARY_SAMPLE_BASE = $Base
$env:PATH = "$Repo;$env:PATH"
Write-Host 'Skallary Sample commands. Everything you run here reaches only the sample.'
& skl help
Write-Host ''
Write-Host 'Type claude to begin.'
