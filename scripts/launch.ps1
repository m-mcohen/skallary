# Skallary launcher: the target of the "Skallary" Start menu shortcut.
# If the server already answers on its port, open the app in the browser.
# Otherwise start run.bat with no window, its output kept in a log in the app's data folder;
# the server opens the browser itself once it listens. If the server does not answer in time,
# or stops first, show a message with the end of the log.
# If the running server identifies itself as the sample, show a message and stop.
# If the sample check fails, open the running app so older versions still work.
# The options are for tests; the shortcut passes none.
param(
    [int]$Port = 4321,
    [string]$RunBat = "",
    [string]$LogBase = $env:LOCALAPPDATA,
    # A first start can be slow (database updates, a virus scan of the app's files).
    [int]$StartWaitSeconds = 120,
    # Write messages to the output instead of showing them in a box.
    [switch]$Quiet
)
$ErrorActionPreference = "SilentlyContinue"
# The tests read the messages as UTF-8.
if ($Quiet) { [Console]::OutputEncoding = [Text.Encoding]::UTF8 }
if (-not $RunBat) { $RunBat = Join-Path (Split-Path -Parent $PSScriptRoot) "run.bat" }
$url = "http://127.0.0.1:$Port"

function Test-Answering {
    try {
        $r = Invoke-WebRequest -Uri "$url/api/simplefin/status" -UseBasicParsing -TimeoutSec 3
        return $r.StatusCode -eq 200
    } catch { return $false }
}

function Show-Note([string]$text, [int]$icon) {
    if ($Quiet) { Write-Output $text }
    else { (New-Object -ComObject WScript.Shell).Popup($text, 0, "Skallary", $icon) | Out-Null }
}

# The log sits in the app's data folder, chosen by the same rule as src/data/data-folder.node.ts:
# <base>\skallary, or <base>\finance when only that one holds the database.
function Get-LogFile {
    $folder = Join-Path $LogBase "skallary"
    $old = Join-Path $LogBase "finance"
    if (-not (Test-Path -LiteralPath (Join-Path $folder "finance.db")) -and (Test-Path -LiteralPath (Join-Path $old "finance.db"))) {
        $folder = $old
    }
    $logs = Join-Path $folder "logs"
    New-Item -ItemType Directory -Force -Path $logs | Out-Null
    return Join-Path $logs "server.log"
}

# Data that has moved to another computer leaves a note with the app's new address, by the same rule
# as src/data/moved.node.ts. It counts only while neither folder holds a database.
$folders = @((Join-Path $LogBase "skallary"), (Join-Path $LogBase "finance"))
$held = @($folders | Where-Object { Test-Path -LiteralPath (Join-Path $_ "finance.db") })
$note = @($folders | ForEach-Object { Join-Path $_ "moved-to.txt" } | Where-Object { Test-Path -LiteralPath $_ })[0]
if (-not $held.Count -and $note) {
    $address = ([string](Get-Content -LiteralPath $note -Raw)).Trim()
    if ($address -notmatch '^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$') {
        Show-Note "$note should hold only the app's new address, such as https://money.example.net. Nothing was opened." 16
        exit 1
    }
    if ($Quiet) { Write-Output "would open $address" }
    else { Start-Process msedge -ArgumentList "--profile-directory=Default", "--app=$address" }
    exit 0
}

if (Test-Answering) {
    $sample = $false
    try { $sample = (Invoke-RestMethod -Uri "$url/api/instance" -TimeoutSec 3).sample -eq $true } catch {}
    if (-not $sample) {
        # The running app opens its own window in the browser saved in Settings.
        # If that request fails, open the app in Microsoft Edge with the default profile.
        try { Invoke-RestMethod -Method Post -Uri "$url/api/open-window" -TimeoutSec 5 | Out-Null }
        catch { Start-Process msedge -ArgumentList "--profile-directory=Default", "--app=$url" }
    } else {
        Show-Note "The sample app is answering on your app's port, so nothing was opened. Close it and start the app again." 48
    }
    exit 0
}

$log = Get-LogFile
# run.bat must not wait for a key press that nobody can see.
$env:SKALLARY_HIDDEN = "1"
# A server that is still starting (from an earlier click) holds the log open. Then wait for it
# instead of starting a second one that could only fail.
$starting = $false
try { ([IO.File]::Open($log, 'OpenOrCreate', 'ReadWrite', 'None')).Close() } catch { $starting = $true }
$p = $null
if (-not $starting) {
    $p = Start-Process -FilePath cmd -ArgumentList "/s /c `"`"$RunBat`" > `"$log`" 2>&1`"" -WindowStyle Hidden -PassThru
    if ($Quiet -and $p) { Write-Output "started $($p.Id)" }
}

$until = (Get-Date).AddSeconds($StartWaitSeconds)
while ((Get-Date) -lt $until) {
    if (Test-Answering) { exit 0 }
    if ((-not $starting) -and ((-not $p) -or $p.HasExited)) { break }
    Start-Sleep -Milliseconds 500
}

# Not answering: stop what this launcher started, so nothing is left running out of sight.
if ($p -and -not $p.HasExited) { taskkill /PID $p.Id /T /F | Out-Null }
Start-Sleep -Milliseconds 300
# Node writes the log as UTF-8.
$tail = (Get-Content -LiteralPath $log -Tail 15 -Encoding UTF8) -join "`r`n"
if (-not $tail.Trim()) { $tail = "No details were written." }
Show-Note "Skallary could not start.`r`n`r`n$tail`r`n`r`nThe full details are in $log." 16
exit 1
