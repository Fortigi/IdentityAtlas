<#
.SYNOPSIS
  Make one day of file-share usage in the lab: connect to the file server as each persona of
  fileshare-usage-plan.json and read, change and add files, as that persona.

.DESCRIPTION
  The file-share twin of sharepoint/dev/Invoke-SharePointLabUsage.ps1, and it decides the day
  the same way (the same day gives the same choices). Run it from a Windows workstation that
  reaches the file server on 445, after Invoke-IIDemosFileShareUsageSetup.ps1 gave the
  personas their password and switched on auditing.

  Windows keeps one sign-in per server, so the personas take turns: connect, work, disconnect.
  An existing connection of your own to the same server (another account) gets in the way;
  disconnect it first (net use).

  An action marked "denied" in the plan is expected to be refused; the refusal is what it is
  for, and it is logged as done.

  Every run writes what it did to <StatePath>\runs\fileshare-<date>.json: the ground truth to
  hold next to what the crawler collected.

.EXAMPLE
  ./Invoke-FileShareLabUsage.ps1 -DryRun
  ./Invoke-FileShareLabUsage.ps1
  ./Invoke-FileShareLabUsage.ps1 -Only dept:FIN:0
#>
[CmdletBinding()]
param(
    [string]$PlanPath = (Join-Path $PSScriptRoot 'fileshare-usage-plan.json'),
    [string]$StatePath = (Join-Path $HOME '.identityatlas-lab' 'usage'),
    [string]$Server,
    [string]$Date = ([datetime]::UtcNow.ToString('yyyy-MM-dd')),
    [string[]]$Only = @(),
    [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'FileShareUsage.Functions.ps1')
# The day-planning is shared with the SharePoint simulator.
. (Join-Path $PSScriptRoot '..' '..' 'sharepoint' 'dev' 'SharePointLabUsage.Functions.ps1')

$plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
$planErrors = @(Test-FsUsagePlan -Plan $plan)
if ($planErrors.Count -gt 0) { throw "fileshare-usage-plan.json is not valid:`n  $($planErrors -join "`n  ")" }

$actions = @(Get-LabUsageActions -Plan $plan -Date $Date -Only $Only)
if ($DryRun) {
    $actions | ForEach-Object { [pscustomobject]@{ who = $_.upn; do = $_.do; share = $_.action.share; folder = $_.action.folder; count = $_.count; denied = [bool]$_.action.denied } } | Format-Table -AutoSize
    Write-Host "$($actions.Count) actions by $(@($actions.upn | Select-Object -Unique).Count) personas on $Date (dry run, nothing done)."
    return
}

$known = Get-Content -LiteralPath (Join-Path $StatePath 'fileshare-personas.json') -Raw | ConvertFrom-Json
if (-not $Server) { $Server = $known.server }
$accounts = @{}
foreach ($p in $known.personas) { if ($p.enabled) { $accounts[$p.who] = $p.account } }
$password = (Get-Content -LiteralPath (Join-Path $StatePath 'persona-password.txt') -Raw).Trim()
$done = [System.Collections.Generic.List[object]]::new()
$failed = [System.Collections.Generic.List[object]]::new()

function Disconnect-Server {
    Get-SmbMapping -ErrorAction SilentlyContinue | Where-Object { $_.RemotePath -like "\\$Server\*" } | ForEach-Object { Remove-SmbMapping -RemotePath $_.RemotePath -Force -ErrorAction SilentlyContinue }
}

# The files a persona touches on a day: a stable pick, so the same day touches the same files.
function Select-DayFiles {
    param([string]$Folder, [string]$Who, [string]$Key, [int]$Count)
    $rolled = foreach ($file in @(Get-ChildItem -LiteralPath $Folder -File)) {
        [pscustomobject]@{ file = $file; roll = Get-LabUsageRoll -Date $Date -Upn $Who -ActionKey "$Key|$($file.Name)" }
    }
    $files = @($rolled | Sort-Object roll | Select-Object -First $Count | ForEach-Object { $_.file })
    # Nothing to read or change is a plan that no longer fits the share, not a quiet success.
    if ($files.Count -eq 0) { throw "no files in $Folder" }
    return $files
}

function Invoke-ShareAction {
    param($Action, [string]$Account)
    $a = $Action.action
    $folder = "\\$Server\$($a.share)" + $(if ($a.folder) { "\$($a.folder)" })
    $key = Get-LabUsageActionKey -Action $a
    $short = $Account.Split('\')[-1]
    switch ($Action.do) {
        'read' {
            $files = Select-DayFiles -Folder $folder -Who $Action.upn -Key $key -Count $Action.count
            foreach ($f in $files) { $null = [System.IO.File]::ReadAllBytes($f.FullName) }
            return @($files.Name)
        }
        'edit' {
            $files = Select-DayFiles -Folder $folder -Who $Action.upn -Key $key -Count $Action.count
            foreach ($f in $files) {
                $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
                # The lab's seeded files are empty: storing nothing writes nothing, so store a placeholder.
                if ($bytes.Length -eq 0) { $bytes = [System.Text.Encoding]::UTF8.GetBytes('placeholder') }
                if (Test-LabUsageTextFile -Name $f.Name) { $bytes = $bytes + [System.Text.Encoding]::UTF8.GetBytes("`r`n$Date reviewed by $short") }
                [System.IO.File]::WriteAllBytes($f.FullName, $bytes)
            }
            return @($files.Name)
        }
        'create' {
            $name = "$Date note ($short).txt"
            [System.IO.File]::WriteAllText((Join-Path $folder $name), "$Date note by $short.")
            return @($name)
        }
    }
}

# One action as one persona: connect to its share, act, and file the result under done or failed.
# An action the plan marks as denied is done when it was refused, and failed when it was not.
function Invoke-PersonaAction {
    param([string]$Who, [string]$Account, $Action)
    $a = $Action.action
    $entry = [ordered]@{ at = [datetime]::UtcNow.ToString('o'); who = $Who; account = $Account; do = $Action.do; share = $a.share; folder = $a.folder }
    try {
        # One connection per share: a persona may have no right to connect to another one.
        Disconnect-Server
        $null = New-SmbMapping -RemotePath "\\$Server\$($a.share)" -UserName $Account -Password $password
        $entry.touched = @(Invoke-ShareAction -Action $Action -Account $Account)
        if (-not $a.denied) { $done.Add([pscustomobject]$entry); return }
        $entry.error = 'was expected to be refused, but succeeded'
    }
    catch {
        $refused = $_.Exception.GetBaseException() -is [System.UnauthorizedAccessException] -or "$($_.Exception.Message)" -match 'denied'
        if ($a.denied -and $refused) { $entry.refused = $true; $done.Add([pscustomobject]$entry); return }
        $entry.error = "$($_.Exception.Message)"
    }
    $failed.Add([pscustomobject]$entry)
    Write-Warning "$Who $($Action.do) $($a.share)\$($a.folder) failed: $($entry.error)"
}

Disconnect-Server
try {
    foreach ($group in ($actions | Group-Object upn)) {
        $who = $group.Name
        $account = $accounts[$who]
        if (-not $account) { $failed.Add([pscustomobject]@{ who = $who; do = 'sign-in'; error = 'no enabled account for this persona in fileshare-personas.json' }); continue }
        foreach ($action in $group.Group) { Invoke-PersonaAction -Who $who -Account $account -Action $action }
    }
}
finally { Disconnect-Server }

$runs = Join-Path $StatePath 'runs'
$null = New-Item -ItemType Directory -Force -Path $runs
$log = Join-Path $runs "fileshare-$Date.json"
$earlier = if (Test-Path -LiteralPath $log) { @((Get-Content -LiteralPath $log -Raw | ConvertFrom-Json).done) } else { @() }
@{ date = $Date; done = @($earlier) + $done.ToArray(); failed = $failed.ToArray() } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $log -Encoding utf8
Write-Host "$($done.Count) actions done, $($failed.Count) failed. Log: $log"
