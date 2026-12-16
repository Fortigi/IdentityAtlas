<#
.SYNOPSIS
  On the file server, every hour: count the file audit events since the last run into usage
  rows per day, account, folder and activity, and write them where the crawler can read them.

.DESCRIPTION
  Installed and scheduled by New-IIDemosFileShareUsageSetup.ps1 (runs as SYSTEM). Reads the
  Security log (4663 = a file was accessed, 4656 with audit failure = access was refused) and
  keeps, in -OutDir (shared read-only as IAUsage$):

    usage-<yyyy-MM-dd>.csv   date, sid, account, share, folder, activity, outcome, count, first, last
    coverage.json            since when auditing is on, up to when events were exported,
                             which shares are audited, and any stretch the log lost

  Only counts leave the server: no file names, no single events. Each event is counted once
  (state.json remembers the last record read). Windows PowerShell 5.1.
#>
[CmdletBinding()]
param(
  [string]$OutDir = 'C:\lab\usage',
  [string]$ShareRoot = 'C:\Shares',
  [string[]]$ExcludeSids = @()
)
$ErrorActionPreference = 'Stop'
# A scheduled task passes several SIDs as one comma-separated word.
$ExcludeSids = @($ExcludeSids | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
# A failed run must be findable: the task itself shows only an exit code.
trap { "$([datetime]::UtcNow.ToString('o')) $_ | $($_.ScriptStackTrace)" | Add-Content -LiteralPath (Join-Path $OutDir 'export-errors.log'); exit 1 }
. (Join-Path $PSScriptRoot 'FileShareUsage.Functions.ps1')

# File System auditing, by its fixed GUID (the name is localised). A domain controller's
# policy refresh can switch it off again, so every run switches it back on.
$null = & auditpol.exe /set /subcategory:'{0CCE921D-69AE-11D9-BED3-505054503030}' /success:enable /failure:enable
# Handle Manipulation, failures only: without it a refused access (4656) is not logged at all.
$null = & auditpol.exe /set /subcategory:'{0CCE9223-69AE-11D9-BED3-505054503030}' /failure:enable

$null = New-Item -ItemType Directory -Force -Path $OutDir
$statePath = Join-Path $OutDir 'state.json'
$now = [datetime]::UtcNow
$state = if (Test-Path -LiteralPath $statePath) { Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json } else { $null }
if (-not $state) { $state = [pscustomobject]@{ lastRecordId = 0; auditingSince = $now.ToString('o'); exportedThrough = $now.ToString('o'); gaps = @() } }
$gaps = @($state.gaps | Where-Object { $_ })

$sharePaths = @{}
foreach ($s in (Get-SmbShare | Where-Object { $_.Path -and $_.Path.StartsWith("$ShareRoot\", [System.StringComparison]::OrdinalIgnoreCase) })) { $sharePaths[$s.Name] = $s.Path }

# The log lost events when its oldest record is newer than the one after the last we read.
$oldest = Get-WinEvent -LogName Security -MaxEvents 1 -Oldest
if ([long]$state.lastRecordId -gt 0 -and $oldest.RecordId -gt ([long]$state.lastRecordId + 1)) {
  $gaps += [pscustomobject]@{ from = $state.exportedThrough; to = $oldest.TimeCreated.ToUniversalTime().ToString('o'); reason = 'the Security log overwrote events before they were exported' }
}

$xpath = "*[System[(EventID=4663 or EventID=4656) and EventRecordID > $([long]$state.lastRecordId)]]"
$events = @()
try { $events = @(Get-WinEvent -LogName Security -FilterXPath $xpath -Oldest -ErrorAction Stop) }
catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { throw } }

$auditFailure = 0x10000000000000
$rowsByDay = @{}
$folders = @{}
$last = [long]$state.lastRecordId
foreach ($e in $events) {
  if ($e.RecordId -gt $last) { $last = $e.RecordId }
  $failure = [bool]($e.Keywords -band $auditFailure)
  if ($e.Id -eq 4656 -and -not $failure) { continue }
  $data = @{}
  foreach ($d in ([xml]$e.ToXml()).Event.EventData.Data) { $data[$d.Name] = $d.'#text' }
  if ($data['ObjectType'] -ne 'File') { continue }
  $name = [string]$data['ObjectName']
  if ($name -and -not $folders.ContainsKey($name)) { $folders[$name] = [System.IO.Directory]::Exists($name) }
  $audit = [pscustomobject]@{
    Time = $e.TimeCreated.ToUniversalTime(); Sid = $data['SubjectUserSid']; Account = $data['SubjectUserName']
    ObjectName = $data['ObjectName']; AccessMask = [Convert]::ToInt64($data['AccessMask'], 16); Failure = $failure
    IsFolder = [bool]($name -and $folders[$name])
  }
  foreach ($row in (ConvertTo-FsUsageRows -AuditEvent $audit -SharePaths $sharePaths -ExcludeSids $ExcludeSids)) {
    if (-not $rowsByDay.ContainsKey($row.date)) { $rowsByDay[$row.date] = New-Object System.Collections.Generic.List[object] }
    $rowsByDay[$row.date].Add($row)
  }
}

foreach ($day in $rowsByDay.Keys) {
  $file = Join-Path $OutDir "usage-$day.csv"
  $existing = if (Test-Path -LiteralPath $file) { @(Import-Csv -LiteralPath $file) } else { @() }
  Merge-FsUsageRows -Existing $existing -New $rowsByDay[$day].ToArray() | Export-Csv -LiteralPath $file -NoTypeInformation -Encoding UTF8
}

$state = [pscustomobject]@{ lastRecordId = $last; auditingSince = $state.auditingSince; exportedThrough = $now.ToString('o'); gaps = $gaps }
$state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding UTF8
[pscustomobject]@{
  server = $env:COMPUTERNAME; auditingSince = $state.auditingSince; exportedThrough = $state.exportedThrough
  shares = @($sharePaths.Keys | Sort-Object); excludedSids = $ExcludeSids; gaps = $gaps
  note = 'Counts of file reads, writes, deletes and permission changes per account and folder, from Windows file auditing. Adding a file counts as a write in its folder. Folder listings and local system activity are not counted; a read of an empty file leaves no trace.'
} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $OutDir 'coverage.json') -Encoding UTF8
"$($events.Count) events read, $(@($rowsByDay.Keys).Count) day file(s) updated."
