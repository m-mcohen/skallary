# The sample's commands window: a PowerShell prompt whose skl command reaches only the sample.
param([Parameter(Mandatory = $true)][string]$Repo)
$Host.UI.RawUI.WindowTitle = 'Skallary Sample commands'
Set-Location -LiteralPath $Repo
$env:SKALLARY_SAMPLE = '1'
$env:PATH = "$Repo;$env:PATH"
Write-Host 'Skallary Sample commands. Everything you run here reaches only the sample.'
& skl help
