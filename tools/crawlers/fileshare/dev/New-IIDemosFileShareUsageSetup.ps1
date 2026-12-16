<#
.SYNOPSIS
  Prepare the lab file server (LAB-DC-01) for usage: give the usage personas a password,
  switch on file auditing on the shares, and schedule the hourly usage export.

.DESCRIPTION
  Runs ON the domain controller (Windows PowerShell 5.1, elevated), after
  New-IIDemosFileShares.ps1 built the shares. Idempotent. It does four things:

    1. Personas. Finds the account behind every persona of fileshare-usage-plan.json
       (the same 'dept:FIN:5' lookups the share build uses) and, when -PersonaPassword is
       given, sets that password on it. Nothing else about the account changes.
    2. Auditing. Switches on File System auditing and puts an audit rule on every share
       root: Everyone, success and failure, for reading, writing, deleting and changing
       permissions of FILES (not folder listings, which would drown the log). Raises the
       Security log to 512 MB.
    3. Export. Shares -UsageDir read-only as IAUsage$ for svc-fileshare-reader and schedules
       Export-FileShareUsage.ps1 hourly as SYSTEM (task "IIDemos file share usage export").
    4. Reports the personas it found (returned as objects) and what it could not do.

  -Remove takes 2 and 3 away again (audit rules, task, share). Passwords and exported
  files stay.

.EXAMPLE
  .\New-IIDemosFileShareUsageSetup.ps1 -PersonaPassword (Read-Host -AsSecureString)
#>
[CmdletBinding()]
param(
  [securestring]$PersonaPassword,
  [string]$PlanPath = (Join-Path $PSScriptRoot 'fileshare-usage-plan.json'),
  [string]$ShareRoot = 'C:\Shares',
  [string]$UsageDir = 'C:\lab\usage',
  [switch]$Remove
)
$ErrorActionPreference = 'Stop'
Import-Module ActiveDirectory
Import-Module SmbShare
. (Join-Path $PSScriptRoot 'FileShareUsage.Functions.ps1')
. (Join-Path $PSScriptRoot 'FileShareLab.Directory.ps1')

$domain = Get-ADDomain
$dn = $domain.DistinguishedName
$nb = $domain.NetBIOSName
# One spelling of both folders, whatever was typed: the share filter compares on "$ShareRoot\".
$ShareRoot = $ShareRoot.TrimEnd('\')
$UsageDir = $UsageDir.TrimEnd('\')
$taskName = 'IIDemos file share usage export'
$shareName = 'IAUsage$'
$warnings = New-Object System.Collections.Generic.List[string]
function Say($m) { Write-Host $m; if ($m -like '  !*') { $warnings.Add($m.Trim()) } }

# The audited rights: use of a file's content and of its permissions. No attribute reads.
$auditRights = [System.Security.AccessControl.FileSystemRights]'ReadData, WriteData, AppendData, ExecuteFile, Delete, ChangePermissions, TakeOwnership'
$everyone = New-Object System.Security.Principal.SecurityIdentifier('S-1-1-0')
# Files only: inherited by files (ObjectInherit), not applied to the folders themselves (InheritOnly).
# Writing into a file made in the same breath is not audited on the file, so adding (and removing)
# is audited on the folder itself: a second rule, this folder only, without the listing right.
$folderRights = [System.Security.AccessControl.FileSystemRights]'CreateFiles, CreateDirectories, DeleteSubdirectoriesAndFiles'
$auditRule = New-Object System.Security.AccessControl.FileSystemAuditRule($everyone, $auditRights, 'ObjectInherit', 'InheritOnly', 'Success, Failure')
$folderRule = New-Object System.Security.AccessControl.FileSystemAuditRule($everyone, $folderRights, 'None', 'None', 'Success, Failure')

function Get-LabShareRoots {
  @(Get-SmbShare | Where-Object { $_.Name -ne $shareName -and $_.Path -and $_.Path.StartsWith("$ShareRoot\", [System.StringComparison]::OrdinalIgnoreCase) } | Sort-Object Name)
}

# The rule goes on the share root AND on every folder below it. The lab's folders do not pass
# audit rules down to their subfolders (their ACLs were written without the audit part), so a
# rule on the root alone audits nothing. Files do take it from their own folder.
function Set-ShareAuditing([bool]$On) {
  foreach ($s in (Get-LabShareRoots)) {
    $dirs = @(Get-Item -LiteralPath $s.Path) + @(Get-ChildItem -LiteralPath $s.Path -Directory -Recurse -Force -ErrorAction SilentlyContinue -ErrorVariable skipped)
    $failed = @($skipped).Count
    foreach ($dir in $dirs) {
      try {
        $acl = $dir.GetAccessControl([System.Security.AccessControl.AccessControlSections]::Audit)
        $acl.PurgeAuditRules($everyone)
        if ($On) { $acl.AddAuditRule($auditRule); $acl.AddAuditRule($folderRule) }
        $dir.SetAccessControl($acl)
      }
      catch { $failed++ }
    }
    Say "  $($s.Name): auditing $(if ($On) { 'on' } else { 'off' }) on $($dirs.Count) folders"
    if ($failed) { Say "  ! $($s.Name): $failed folder(s) could not be read or set (no access for administrators?)" }
  }
}

function Remove-UsageSetup {
  Say 'Removing file auditing and the usage export:'
  Set-ShareAuditing $false
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  if (Get-SmbShare -Name $shareName -ErrorAction SilentlyContinue) { Remove-SmbShare -Name $shareName -Force }
  Say "Done. Persona passwords and the files in $UsageDir were left alone."
}

#region 1. Personas
function Set-PersonaPassword($User, [string]$Who, [securestring]$Password) {
  try {
    Set-ADAccountPassword -Identity $User -NewPassword $Password -Reset
    Set-ADUser -Identity $User -ChangePasswordAtLogon $false
  }
  catch { Say "  ! $Who = $($User.SamAccountName): password not set: $($_.Exception.Message)" }
}

# One persona of the plan -> its account, or nothing when there is none. $BySam remembers
# which persona took which account, so two personas that are one person are called out.
function Resolve-UsagePersona($Persona, [hashtable]$BySam, [securestring]$Password) {
  $u = Get-LabPerson $Persona.who
  if (-not $u) { Say "  ! $($Persona.who): no such account"; return }
  $u = Get-ADUser $u -Properties Enabled, UserPrincipalName
  if ($BySam.ContainsKey($u.SamAccountName)) { Say "  ! $($Persona.who) is the same account as $($BySam[$u.SamAccountName]) ($($u.SamAccountName)): its actions will run as one person" }
  else { $BySam[$u.SamAccountName] = $Persona.who }
  if (-not $u.Enabled) { Say "  ! $($Persona.who) = $($u.SamAccountName) is disabled: it cannot sign in" }
  if ($Password) { Set-PersonaPassword -User $u -Who $Persona.who -Password $Password }
  Say "  $($Persona.who) = $nb\$($u.SamAccountName)"
  [pscustomobject]@{ who = $Persona.who; account = "$nb\$($u.SamAccountName)"; upn = $u.UserPrincipalName; sid = $u.SID.Value; enabled = [bool]$u.Enabled }
}

function Resolve-UsagePersonas($Plan, [securestring]$Password) {
  Say 'Personas:'
  $bySam = @{}
  $found = @(foreach ($p in $Plan.personas) { Resolve-UsagePersona -Persona $p -BySam $bySam -Password $Password })
  foreach ($i in @($Plan.idle | Where-Object { $_.what -match '^(head|dept|contractor|emp):' })) {
    $u = Get-LabPerson $i.what
    if ($u -and $bySam.ContainsKey($u.SamAccountName)) { Say "  ! idle $($i.what) is the same account as the persona $($bySam[$u.SamAccountName]): it will not stay idle" }
  }
  if (-not $Password) { Say '  (no -PersonaPassword: passwords left as they are)' }
  return , $found
}
#endregion

#region 2. Auditing
# The lab makes its files empty, and reading an empty file reads nothing: Windows logs no access.
# Give every empty file a line, so a read is a read. (This account is left out of the export.)
function Add-EmptyFileContent {
  $filled = 0
  foreach ($s in (Get-LabShareRoots)) {
    foreach ($f in @(Get-ChildItem -LiteralPath $s.Path -File -Recurse -Force -ErrorAction SilentlyContinue | Where-Object { $_.Length -eq 0 })) {
      try { [System.IO.File]::WriteAllText($f.FullName, 'IIDemos lab file.'); $filled++ } catch { Write-Verbose "skipped $($f.FullName): $($_.Exception.Message)" }
    }
  }
  return $filled
}

function Enable-LabAuditing {
  Say "`nAuditing:"
  $null = & auditpol.exe /set /subcategory:'{0CCE921D-69AE-11D9-BED3-505054503030}' /success:enable /failure:enable
  # Handle Manipulation, failures only: without it a refused access (4656) is not logged at all.
  $null = & auditpol.exe /set /subcategory:'{0CCE9223-69AE-11D9-BED3-505054503030}' /failure:enable
  $null = & wevtutil.exe sl Security /ms:536870912
  Say "  $(Add-EmptyFileContent) empty file(s) given content"
  Set-ShareAuditing $true
}
#endregion

#region 3. Export
# The folder the export writes to, readable by the crawler's account only, shared hidden.
function Publish-UsageShare($Reader) {
  $null = New-Item -ItemType Directory -Force -Path $UsageDir
  $acl = Get-Acl -LiteralPath $UsageDir
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($r in @($acl.Access)) { [void]$acl.RemoveAccessRuleSpecific($r) }
  foreach ($grant in @(@('S-1-5-32-544', 'FullControl'), @('S-1-5-18', 'FullControl'), @($Reader.SID.Value, 'ReadAndExecute'))) {
    $sid = New-Object System.Security.Principal.SecurityIdentifier($grant[0])
    $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($sid, $grant[1], 'ContainerInherit, ObjectInherit', 'None', 'Allow')))
  }
  Set-Acl -LiteralPath $UsageDir -AclObject $acl
  if (Get-SmbShare -Name $shareName -ErrorAction SilentlyContinue) { Remove-SmbShare -Name $shareName -Force }
  $null = New-SmbShare -Name $shareName -Path $UsageDir -Description 'Identity Atlas: counted file-share usage (read by the crawler)' -ReadAccess "$nb\svc-fileshare-reader" -FullAccess 'BUILTIN\Administrators'
  Say "  \\$env:COMPUTERNAME\$shareName -> $UsageDir (read: svc-fileshare-reader)"
}

function Install-UsageExport {
  Say "`nUsage export:"
  $reader = Get-ADUser -Filter "SamAccountName -eq 'svc-fileshare-reader'"
  if (-not $reader) { throw 'svc-fileshare-reader does not exist: run New-IIDemosFileShares.ps1 first' }
  Publish-UsageShare -Reader $reader

  $export = Join-Path $PSScriptRoot 'Export-FileShareUsage.ps1'
  # Left out of the usage: the crawler's reader and the built-in Administrator, who builds and
  # maintains this lab (its file changes are set-up, not use).
  $adminSid = "$($domain.DomainSID.Value)-500"
  $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$export`" -OutDir `"$UsageDir`" -ShareRoot `"$ShareRoot`" -ExcludeSids $($reader.SID.Value),$adminSid"
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Hours 1)
  $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $null = Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Force `
    -Description 'Counts file audit events into usage rows for Identity Atlas (Export-FileShareUsage.ps1). Lab.'
  Say "  task '$taskName': hourly, as SYSTEM"
  try { Say "  first run: $(& $export -OutDir $UsageDir -ShareRoot $ShareRoot -ExcludeSids $reader.SID.Value, $adminSid)" }
  catch { Say "  ! first export run failed: $($_.Exception.Message)" }
}
#endregion

if ($Remove) { Remove-UsageSetup; return }

$plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
$planErrors = @(Test-FsUsagePlan -Plan $plan)
if ($planErrors.Count -gt 0) { throw "fileshare-usage-plan.json is not valid:`n  $($planErrors -join "`n  ")" }
Say "Domain: $dn"
$personas = Resolve-UsagePersonas -Plan $plan -Password $PersonaPassword
Enable-LabAuditing
Install-UsageExport

$policy = (& auditpol.exe /get /subcategory:'{0CCE921D-69AE-11D9-BED3-505054503030}' /r | ConvertFrom-Csv | Select-Object -First 1).'Inclusion Setting'
Say "`nFile System audit policy now: $policy"
if ($warnings.Count) { Say "`n$($warnings.Count) thing(s) need a look (marked ! above)." }
[pscustomobject]@{ personas = $personas; shares = @((Get-LabShareRoots).Name); auditPolicy = $policy; usageShare = "\\$env:COMPUTERNAME\$shareName"; warnings = $warnings.ToArray() }
