<#
.SYNOPSIS
  Build the IIDemos file-share estate on the lab domain controller (LAB-DC-01): ~30 SMB
  shares with folders, files, share permissions and NTFS permissions -- tidy AGDLP for the
  most part, with planted mistakes for Identity Atlas to find.

.DESCRIPTION
  Runs ON the domain controller (Windows PowerShell 5.1, ActiveDirectory + SmbShare
  modules), after C:\lab\build-iidemos-ad.ps1 built the IIDemos AD. Idempotent:

    * groups and accounts are created once and kept (memberships are added, never removed);
    * every share is dropped and re-created, so its share permissions are exactly what is
      declared below;
    * every folder named below gets its ACL rebuilt from the declaration (explicit ACEs
      replaced, protection set or cleared), so a re-run converges instead of piling up;
    * files are created if missing.

  Model (AGDLP): DEP-<dept> (global, the people) -> SHR-<code>-Modify / -Read / -Owner
  (domain local, the access) -> NTFS on \\LAB-DC-01\<Share>. Share permission:
  Authenticated Users Change + Administrators Full, NTFS does the real work.

  Planted findings (see $Findings at the end of the run):
    Public: Everyone Full on the share AND Everyone Modify on NTFS
    Finance\Invoices: Domain Users Modify
    HR\Payroll: inheritance off; a Finance person directly + a leaver still has Read
    Legal\Contracts: contractor DENY, but the same contractor Full Control on Contracts\Vendors
    Management\Board: two people directly Full Control; Board\Minutes Everyone Read
    IT\Scripts: svc-legacy-ftp (a Domain Admin) Full Control; an account deleted since (orphaned SID)
    Development\Source: inheritance off WITHOUT Administrators (admins locked out)
    Archive: SHR-PRJ-Migration2023-Modify still Modify on a closed project
    Scans: Authenticated Users Modify + svc-scan2folder Full Control
    Audit: an external contractor directly Modify on the whole share
    Templates: one person directly Full Control
    Home$: a home folder of a leaver nobody removed
    Projects: the project tree specified by the project-matching session (irregular names on purpose)

  The crawler's own read account (svc-fileshare-reader) is created, put in Server Operators
  (share permissions are only readable by an administrator; on a DC that is Server
  Operators), and given Read permissions + List folder on every share root and protected
  folder. Exclude its SID in the crawler config; the script prints it.

.PARAMETER ShareRoot
  Local folder that holds the shares. Default C:\Shares.

.PARAMETER ReaderPassword
  Password to set on svc-fileshare-reader. Omit to leave an existing password alone
  (a new account then gets a random one, printed once).

.EXAMPLE
  # on LAB-DC-01, elevated
  .\New-IIDemosFileShares.ps1 -ReaderPassword (Read-Host -AsSecureString)
#>
[CmdletBinding()]
param(
  [string] $ShareRoot = 'C:\Shares',
  [securestring] $ReaderPassword
)
$ErrorActionPreference = 'Stop'
Import-Module ActiveDirectory
Import-Module SmbShare

$domain = Get-ADDomain
$dn = $domain.DistinguishedName
$nb = $domain.NetBIOSName
$root = "OU=IIDemos,$dn"
$ouGShr = "OU=FileShares,OU=Groups,$root"
$ouSvc = "OU=ServiceAccounts,$root"
$ouLeave = "OU=Leavers,$root"
$script:log = New-Object System.Collections.Generic.List[string]
$script:Findings = New-Object System.Collections.Generic.List[string]
function Say($m) { Write-Host $m; $script:log.Add($m) }
function Finding($m) { $script:Findings.Add($m) }

#region Accounts and groups
function Ensure-Group($name, $desc, [string]$scope = 'DomainLocal') {
  $g = Get-ADGroup -Filter "SamAccountName -eq '$name'" -ErrorAction SilentlyContinue
  if (-not $g) { $g = New-ADGroup -Name $name -SamAccountName $name -Path $ouGShr -GroupScope $scope -GroupCategory Security -Description $desc -PassThru; Say "  + group $name" }
  $g
}
function Add-Members($group, $members) {
  $members = @($members | Where-Object { $_ })
  if (-not $members.Count) { return }
  $g = Get-ADGroup $group -Properties member
  $have = @{}; foreach ($m in $g.member) { $have[$m] = 1 }
  $new = @($members | Where-Object { -not $have.ContainsKey($_.DistinguishedName) })
  if ($new.Count) { Add-ADGroupMember -Identity $g -Members $new }
}
function Dep($code) { Get-ADGroup -Filter "SamAccountName -eq 'DEP-$code'" -Properties managedBy -ErrorAction SilentlyContinue }
function DeptMembers($code) {
  $g = Dep $code
  if (-not $g) { return @() }
  @(Get-ADGroupMember $g | Where-Object objectClass -eq 'user' | Sort-Object SamAccountName | ForEach-Object { Get-ADUser $_ -Properties employeeID })
}
function Emp($id) {
  $u = Get-ADUser -Filter "employeeID -eq '$id'" -SearchBase "OU=IIDemos,$dn" -Properties employeeID |
    Where-Object { $_.SamAccountName -notmatch '^(adm|t0|cadm)-' } | Select-Object -First 1
  if (-not $u) { Say "  ! no AD user with employeeID $id"; return $null }
  $u
}

# Resolve a declared trustee to an IdentityReference.
#   grp:<sam>  emp:<employeeID>  sam:<sam>  head:<DEP code>  dept:<code>:<n>
#   leaver:<n>  contractor:<n>  sid:<SID>  well:<NT AUTHORITY / BUILTIN / Everyone name>
function Who([string]$spec) {
  $kind, $rest = $spec.Split(':', 2)
  switch ($kind) {
    'grp'  { return New-Object System.Security.Principal.NTAccount($nb, $rest) }
    'sam'  { return New-Object System.Security.Principal.NTAccount($nb, $rest) }
    'well' { return New-Object System.Security.Principal.NTAccount($rest) }
    'sid'  { return New-Object System.Security.Principal.SecurityIdentifier($rest) }
    'emp'  { $u = Emp $rest; if ($u) { return $u.SID } else { return $null } }
    'head' { $g = Dep $rest; if ($g -and $g.managedBy) { return (Get-ADUser $g.managedBy).SID } else { return $null } }
    'dept' { $c, $n = $rest.Split(':'); $m = DeptMembers $c; if ($m.Count -gt [int]$n) { return $m[[int]$n].SID } else { return $null } }
    'leaver' { $l = @(Get-ADUser -SearchBase $ouLeave -Filter * | Sort-Object SamAccountName); return $l[[int]$rest].SID }
    'contractor' { $l = @(Get-ADUser -SearchBase "OU=Contractors,$root" -Filter * | Sort-Object SamAccountName); return $l[[int]$rest].SID }
  }
  throw "Unknown trustee spec $spec"
}

$codes = [ordered]@{
  Finance = 'FIN'; HR = 'HR'; Legal = 'LGL'; Sales = 'SLS'; Marketing = 'MKT'; IT = 'IT'; Development = 'DEV'; Data = 'DAT'
  Support = 'SUP'; Procurement = 'PRC'; Facilities = 'FAC'; Management = 'MGT'; Engineering = 'ENG'; Product = 'PRD'
  CustomerSuccess = 'CS'; Partnerships = 'PTN'; QualityAssurance = 'QA'; Security = 'SEC'; Platform = 'PLT'
}
# Who may READ another department's share (AGDLP: the reader's DEP- group into SHR-<code>-Read).
$readers = @{
  FIN = @('PRC', 'MGT'); LGL = @('MGT'); SLS = @('MKT', 'CS', 'PTN'); MKT = @('SLS', 'PRD'); IT = @('SEC', 'PLT')
  DEV = @('QA', 'PLT', 'PRD'); DAT = @('PRD', 'MGT'); SUP = @('CS', 'DEV'); ENG = @('DEV', 'PLT'); PRD = @('DEV', 'MKT', 'SLS')
  CS = @('SUP', 'SLS'); SEC = @('IT'); PLT = @('DEV', 'ENG'); QA = @('DEV'); PTN = @('SLS'); MGT = @(); FAC = @('MGT'); PRC = @('FIN'); HR = @('MGT')
}
Say 'Groups:'
foreach ($name in $codes.Keys) {
  $c = $codes[$name]
  $mod = Ensure-Group "SHR-$c-Modify" "\\LAB-DC-01\$name (modify)"
  $read = Ensure-Group "SHR-$c-Read" "\\LAB-DC-01\$name (read)"
  $own = Ensure-Group "SHR-$c-Owner" "\\LAB-DC-01\$name (full control - data owner)"
  $dep = Dep $c
  if ($dep) {
    Add-Members $mod @($dep)
    if ($dep.managedBy) { Add-Members $own @(Get-ADUser $dep.managedBy) }
  }
  foreach ($r in $readers[$c]) { $rd = Dep $r; if ($rd) { Add-Members $read @($rd) } }
}
foreach ($g in @(
    @('SHR-Company-Modify', '\\LAB-DC-01\Company (modify) - internal comms'),
    @('SHR-Templates-Modify', '\\LAB-DC-01\Templates (modify)'),
    @('SHR-Board-Modify', '\\LAB-DC-01\Board (modify) - board members and secretary'),
    @('SHR-Audit-Read', '\\LAB-DC-01\Audit (read) - external auditors'),
    @('SHR-Software-Read', '\\LAB-DC-01\Software$ (read) - deployment'),
    @('SHR-Archive-Read', '\\LAB-DC-01\Archive (read)'),
    @('FS-PRJ-25026-RW', '\\LAB-DC-01\Projects\PRJ-25026 Identity Governance (modify)'),
    @('FS-PRJ25028-Team', '\\LAB-DC-01\Projects\25028-Billing-Portal (modify)'),
    @('FS-Kafka-Platform-RW', '\\LAB-DC-01\Projects\PRJ-24023 Kafka (modify)'))) { Ensure-Group $g[0] $g[1] | Out-Null }
Add-Members 'SHR-Company-Modify' @(Dep 'MKT')
Add-Members 'SHR-Templates-Modify' @(Dep 'MKT')
Add-Members 'SHR-Board-Modify' @(DeptMembers 'MGT' | Select-Object -First 4)
Add-Members 'SHR-Audit-Read' @(Dep 'FIN')
Add-Members 'SHR-Software-Read' @(Get-ADGroup 'Domain Computers')
Add-Members 'SHR-Archive-Read' @(Dep 'MGT')
Add-Members 'FS-PRJ-25026-RW' @('E0312', 'E0578', 'E0445', 'E0606', 'E0405' | ForEach-Object { Emp $_ })
Add-Members 'FS-PRJ25028-Team' @('E0745', 'E0420', 'E0061', 'E0574' | ForEach-Object { Emp $_ })
Add-Members 'FS-Kafka-Platform-RW' @('E0595', 'E0138', 'E0403', 'E0416' | ForEach-Object { Emp $_ })

# The crawler's read account.
$reader = Get-ADUser -Filter "SamAccountName -eq 'svc-fileshare-reader'" -ErrorAction SilentlyContinue
if (-not $reader) {
  $pw = $ReaderPassword
  if (-not $pw) {
    Add-Type -AssemblyName System.Web
    $plain = [System.Web.Security.Membership]::GeneratePassword(24, 4) + 'aA1!'
    $pw = ConvertTo-SecureString $plain -AsPlainText -Force
    Say "  svc-fileshare-reader password (shown once): $plain"
  }
  $reader = New-ADUser -Name 'svc-fileshare-reader' -SamAccountName 'svc-fileshare-reader' -UserPrincipalName "svc-fileshare-reader@$($domain.DNSRoot)" `
    -Path $ouSvc -AccountPassword $pw -Enabled $true -PasswordNeverExpires $true -Description 'Identity Atlas file-share crawler (reads share + NTFS permissions)' -PassThru
  Say '  + svc-fileshare-reader'
}
elseif ($ReaderPassword) { Set-ADAccountPassword $reader -NewPassword $ReaderPassword -Reset; Say '  svc-fileshare-reader password reset' }
Add-Members 'Server Operators' @($reader)
$readerSid = (Get-ADUser 'svc-fileshare-reader').SID.Value

# A stable orphaned SID: an account that had access and was deleted. Created once, its SID
# remembered, the account removed -- the ACE stays behind as "Account Unknown".
$orphanFile = 'C:\lab\fileshare-orphan-sid.txt'
if (Test-Path $orphanFile) { $orphanSid = (Get-Content $orphanFile -Raw).Trim() }
else {
  $tmp = New-ADUser -Name 'jan.devries.old' -SamAccountName 'jan.devries.old' -Path $ouLeave -Enabled $false -PassThru
  $orphanSid = $tmp.SID.Value
  Remove-ADUser $tmp -Confirm:$false
  New-Item -ItemType Directory -Force (Split-Path $orphanFile) | Out-Null
  Set-Content $orphanFile $orphanSid
}
#endregion Accounts and groups

#region NTFS helpers
$Rights = @{
  FullControl = 'FullControl'; Modify = 'Modify'; RX = 'ReadAndExecute'; Read = 'Read'; Write = 'Write'
  List = 'ReadPermissions, ListDirectory, Traverse, ReadAttributes, Synchronize'
}
function New-Rule($who, [string]$right, [string]$type = 'Allow', [string]$inherit = 'ContainerInherit, ObjectInherit', [string]$prop = 'None') {
  $id = Who $who
  if (-not $id) { Say "  ! could not resolve $who"; return $null }
  New-Object System.Security.AccessControl.FileSystemAccessRule($id, [System.Security.AccessControl.FileSystemRights]$Rights[$right], $inherit, $prop, $type)
}
# Rebuild a folder's ACL: drop every explicit ACE, set protection, add the declared rules.
# Protected folders get Administrators + SYSTEM + the reader unless NoAdmins (a finding).
function Set-FolderAcl([string]$path, [object[]]$aces = @(), [bool]$protected = $false, [bool]$noAdmins = $false) {
  $acl = Get-Acl -LiteralPath $path
  foreach ($r in @($acl.Access | Where-Object { -not $_.IsInherited })) { [void]$acl.RemoveAccessRuleSpecific($r) }
  $acl.SetAccessRuleProtection($protected, $false)
  $rules = @()
  if ($protected -and -not $noAdmins) {
    $rules += New-Rule 'well:BUILTIN\Administrators' FullControl
    $rules += New-Rule 'well:NT AUTHORITY\SYSTEM' FullControl
    $rules += New-Rule 'well:CREATOR OWNER' FullControl 'Allow' 'ContainerInherit, ObjectInherit' 'InheritOnly'
  }
  if ($protected) { $rules += New-Rule "sid:$readerSid" List 'Allow' 'ContainerInherit' }
  foreach ($a in $aces) {
    $t = if ($a.Type) { $a.Type } else { 'Allow' }
    $inh = if ($a.ThisFolderOnly) { 'None' } else { 'ContainerInherit, ObjectInherit' }
    $rules += New-Rule $a.Who $a.Right $t $inh
  }
  foreach ($r in ($rules | Where-Object { $_ })) { $acl.AddAccessRule($r) }
  Set-Acl -LiteralPath $path -AclObject $acl
}
function A($who, $right, [string]$type = 'Allow', [switch]$ThisFolderOnly) { @{ Who = $who; Right = $right; Type = $type; ThisFolderOnly = [bool]$ThisFolderOnly } }
#endregion NTFS helpers

#region Declaration
# Each share: Name, Desc, Code (SHR-<code>-* groups at the root), Share (share permissions
# override), Root (extra root ACEs), Folders: @{ Path; Aces; Protected; NoAdmins; Files }.
$std = @('Plan.docx', 'Notes.txt')
function DeptShare($name, $folders, $extraRoot = @()) {
  $c = $codes[$name]
  @{ Name = $name; Desc = "$name department"; Code = $c; Root = $extraRoot; Folders = $folders }
}
$shares = @(
  (DeptShare 'Finance' @(
    @{ Path = 'Budgets\2025'; Files = @('Budget 2025.xlsx', 'Forecast Q4.xlsx') }
    @{ Path = 'Budgets\2026'; Files = @('Budget 2026 draft.xlsx') }
    @{ Path = 'Invoices'; Aces = @((A 'grp:Domain Users' Modify)); Files = @('INV-2026-0001.pdf', 'INV-2026-0002.pdf') }
    @{ Path = 'Audit 2025'; Aces = @((A 'grp:SHR-Audit-Read' RX)); Files = @('Trial balance.xlsx') }
    @{ Path = 'Treasury'; Protected = $true; Aces = @((A 'grp:SHR-FIN-Owner' FullControl), (A 'head:FIN' Modify)); Files = @('Bank mandates.pdf') })),
  (DeptShare 'HR' @(
    @{ Path = 'Policies'; Aces = @((A 'grp:SHR-Company-Modify' RX)); Files = @('Leave policy.pdf', 'Code of conduct.pdf') }
    @{ Path = 'Recruitment'; Files = @('Open roles.xlsx') }
    @{ Path = 'Personnel'; Protected = $true; Aces = @((A 'grp:SHR-HR-Modify' Modify), (A 'grp:SHR-HR-Owner' FullControl)); Files = @('Personnel index.xlsx') }
    @{ Path = 'Payroll'; Protected = $true; Aces = @((A 'grp:SHR-HR-Payroll-Modify' Modify), (A 'dept:FIN:5' Modify), (A 'leaver:0' RX)); Files = @('Salaries 2026.xlsx', 'Payroll run 2026-11.csv') })),
  (DeptShare 'Legal' @(
    @{ Path = 'Contracts'; Aces = @((A 'contractor:2' Modify 'Deny')); Files = @('MSA template.docx') }
    @{ Path = 'Contracts\Vendors'; Aces = @((A 'contractor:2' FullControl)); Files = @('Vendor A.pdf', 'Vendor B.pdf') }
    @{ Path = 'Litigation'; Protected = $true; Aces = @((A 'grp:SHR-LGL-Owner' FullControl), (A 'grp:SHR-LGL-Modify' Modify)); Files = @('Case 2026-01.docx') })),
  (DeptShare 'Sales' @(
    @{ Path = 'Pipeline'; Files = @('Pipeline Q4.xlsx') }
    @{ Path = 'Commission'; Protected = $true; Aces = @((A 'grp:SHR-FIN-Modify' Modify), (A 'head:SLS' Modify)); Files = @('Commission 2026.xlsx') }
    @{ Path = 'Proposals'; Files = $std })),
  (DeptShare 'Marketing' @(@{ Path = 'Campaigns\2026'; Files = $std }, @{ Path = 'Brand'; Files = @('Logo.png', 'Brand book.pdf') })),
  (DeptShare 'IT' @(
    @{ Path = 'Scripts'; Aces = @((A 'sam:svc-legacy-ftp' FullControl), (A "sid:$orphanSid" Modify)); Files = @('Cleanup.ps1', 'Backup.ps1') }
    @{ Path = 'Runbooks'; Files = $std }
    @{ Path = 'Licenses'; Protected = $true; Aces = @((A 'grp:SHR-IT-Owner' FullControl), (A 'grp:SHR-IT-Modify' RX)); Files = @('License keys.xlsx') })),
  (DeptShare 'Development' @(
    @{ Path = 'Source'; Protected = $true; NoAdmins = $true; Aces = @((A 'grp:SHR-DEV-Modify' Modify)); Files = @('README.md') }
    @{ Path = 'Releases'; Aces = @((A 'grp:SHR-QA-Modify' Modify)); Files = @('Release notes 6.2.md') })),
  (DeptShare 'Data' @(@{ Path = 'Exports'; Files = @('customers.csv') }, @{ Path = 'Models'; Files = $std })),
  (DeptShare 'Support' @(@{ Path = 'Knowledge base'; Files = $std }, @{ Path = 'Escalations'; Files = @('Escalation log.xlsx') })),
  (DeptShare 'Procurement' @(@{ Path = 'Purchase orders'; Files = @('PO-2026-001.pdf') }, @{ Path = 'Suppliers'; Files = @('Supplier list.xlsx') })),
  (DeptShare 'Facilities' @(@{ Path = 'Floor plans'; Files = @('Amsterdam.pdf', 'Utrecht.pdf') })),
  (DeptShare 'Management' @(
    @{ Path = 'Board'; Protected = $true; Aces = @((A 'grp:SHR-Board-Modify' Modify), (A 'dept:MGT:6' FullControl), (A 'dept:MGT:7' FullControl)); Files = @('Board pack 2026-11.pdf') }
    @{ Path = 'Board\Minutes'; Aces = @((A 'well:Everyone' RX)); Files = @('Minutes 2026-10.docx', 'Minutes 2026-11.docx') }
    @{ Path = 'Strategy'; Files = @('Strategy 2027.pptx') })),
  (DeptShare 'Engineering' @(@{ Path = 'Designs'; Files = $std }, @{ Path = 'Test reports'; Files = @('Report.pdf') })),
  (DeptShare 'Product' @(@{ Path = 'Roadmap'; Files = @('Roadmap 2027.xlsx') }, @{ Path = 'Research'; Files = $std })),
  (DeptShare 'CustomerSuccess' @(@{ Path = 'Accounts'; Files = @('Health scores.xlsx') })),
  (DeptShare 'Partnerships' @(@{ Path = 'Agreements'; Files = @('Partner agreement.pdf') })),
  (DeptShare 'QualityAssurance' @(@{ Path = 'Test plans'; Files = $std })),
  (DeptShare 'Security' @(
    @{ Path = 'Incidents'; Protected = $true; Aces = @((A 'grp:SHR-SEC-Owner' FullControl), (A 'grp:SHR-SEC-Modify' Modify)); Files = @('IR-2026-004.docx') }
    @{ Path = 'Policies'; Aces = @((A 'grp:SHR-IT-Read' RX)); Files = @('Password policy.pdf') })),
  (DeptShare 'Platform' @(@{ Path = 'Terraform'; Files = @('main.tf') }, @{ Path = 'On-call'; Files = @('Rota.xlsx') })),
  @{ Name = 'Company'; Desc = 'Company-wide documents'; Root = @((A 'grp:SHR-Company-Read' RX), (A 'grp:SHR-Company-Modify' Modify))
     Folders = @(@{ Path = 'News'; Files = @('Newsletter 2026-11.pdf') }, @{ Path = 'Handbook'; Files = @('Employee handbook.pdf') }) },
  @{ Name = 'Templates'; Desc = 'Document templates'; Root = @((A 'grp:SHR-Company-Read' RX), (A 'grp:SHR-Templates-Modify' Modify), (A 'dept:MKT:9' FullControl))
     Folders = @(@{ Path = 'Word'; Files = @('Letter.dotx') }, @{ Path = 'PowerPoint'; Files = @('Deck.potx') }) },
  @{ Name = 'Public'; Desc = 'Public drop folder'; Share = @{ Full = @('Everyone') }; Root = @((A 'well:Everyone' Modify))
     Folders = @(@{ Path = 'Drop'; Files = @('Copy of salaries.xlsx', 'passwords.txt') }) },
  @{ Name = 'Scans'; Desc = 'Scan to folder'; Root = @((A 'well:NT AUTHORITY\Authenticated Users' Modify), (A 'sam:svc-scan2folder' FullControl))
     Folders = @(@{ Path = 'Inbox'; Files = @('scan0001.pdf', 'scan0002.pdf') }) },
  @{ Name = 'Audit'; Desc = 'External audit exchange'; Root = @((A 'grp:SHR-Audit-Read' RX), (A 'grp:SHR-FIN-Modify' Modify), (A 'contractor:5' Modify))
     Folders = @(@{ Path = '2025'; Files = @('Management letter.pdf') }) },
  @{ Name = 'Board'; Desc = 'Board portal'; Share = @{ Change = @("$nb\SHR-Board-Modify") }; Root = @((A 'grp:SHR-Board-Modify' Modify))
     Folders = @(@{ Path = 'Packs'; Files = @('Board pack 2026-12.pdf') }) },
  @{ Name = 'Archive'; Desc = 'Closed projects and old data'; Root = @((A 'grp:SHR-Archive-Read' RX))
     Folders = @(@{ Path = 'Migration2023'; Aces = @((A 'grp:SHR-PRJ-Migration2023-Modify' Modify)); Files = @('Cutover plan.xlsx') }, @{ Path = 'Finance 2019'; Files = @('Ledger 2019.xlsx') }) },
  @{ Name = 'Software$'; Desc = 'Software deployment (hidden)'; Share = @{ Read = @('Everyone') }; Root = @((A 'grp:SHR-Software-Read' RX), (A 'grp:SHR-IT-Modify' Modify))
     Folders = @(@{ Path = 'Office'; Files = @('setup.exe') }, @{ Path = 'Drivers'; Files = @('drivers.zip') }) },
  @{ Name = 'Home$'; Desc = 'Home drives (hidden)'; Root = @((A 'grp:SHR-HomeDrives-Admins' FullControl), (A 'well:NT AUTHORITY\Authenticated Users' List -ThisFolderOnly))
     Folders = @(
       @{ Path = 'dept-fin-0'; Protected = $true; Aces = @((A 'dept:FIN:0' FullControl), (A 'grp:SHR-HomeDrives-Admins' FullControl)); Files = @('notes.txt') }
       @{ Path = 'dept-sls-0'; Protected = $true; Aces = @((A 'dept:SLS:0' FullControl), (A 'grp:SHR-HomeDrives-Admins' FullControl)); Files = @('notes.txt') }
       @{ Path = 'leaver-0'; Protected = $true; Aces = @((A 'leaver:0' FullControl), (A 'grp:SHR-HomeDrives-Admins' FullControl)); Files = @('old.pst') }) },
  @{ Name = 'Projects'; Desc = 'Project folders'; Root = @()
     Folders = @(
       @{ Path = 'PRJ-25026 Identity Governance'; Aces = @((A 'grp:FS-PRJ-25026-RW' Modify), (A 'grp:DEP-IT' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
       @{ Path = 'prj_25027_cdp'; Aces = @((A 'emp:E0595' Modify), (A 'emp:E0420' Modify), (A 'grp:DEP-DAT' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
       @{ Path = '25028-Billing-Portal'; Aces = @((A 'grp:FS-PRJ25028-Team' Modify), (A 'grp:DEP-DEV' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
       @{ Path = 'PRJ25029 ZTNA'; Aces = @((A 'emp:E1347' Modify), (A 'emp:E0605' Modify), (A 'emp:E0622' Modify), (A 'grp:DEP-SEC' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
       @{ Path = 'PRJ-24023 Kafka'; Aces = @((A 'grp:FS-Kafka-Platform-RW' Modify), (A 'grp:DEP-PLT' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
       @{ Path = 'Archive'; Files = @() }
       @{ Path = 'Archive\PRJ-23008 Okta migration'; Aces = @((A 'grp:Domain Users' Modify), (A 'emp:E1354' FullControl)); Files = @('Plan.docx', 'Notes.txt') }
       @{ Path = 'PRJ-26011 PAM'; Aces = @((A 'emp:E0377' Modify), (A 'emp:E0639' Modify), (A 'emp:E0005' FullControl)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
       @{ Path = 'PRJ-25O33 Observability'; Aces = @((A 'emp:E0992' Modify), (A 'emp:E0304' Modify), (A 'emp:E0863' Modify)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
       @{ Path = 'PRJ-25062 Old stuff'; Aces = @((A 'grp:DEP-IT' RX)); Files = @('Notes.txt') }
       @{ Path = 'Atlas'; Aces = @((A 'grp:SHR-PRJ-Atlas-Modify' Modify)); Files = $std }
       @{ Path = 'Orion'; Aces = @((A 'grp:SHR-PRJ-Orion-Modify' Modify)); Files = $std }
       @{ Path = 'Nebula'; Aces = @((A 'grp:SHR-PRJ-Nebula-Modify' Modify)); Files = $std }) }
)
Finding 'Public: Everyone Full Control on the share and Everyone Modify on NTFS'
Finding 'Finance\Invoices: Domain Users Modify'
Finding 'HR\Payroll: a Finance person directly Modify; a leaver still Read'
Finding 'Legal\Contracts: contractor denied, but Full Control on Contracts\Vendors'
Finding 'Management\Board: two people directly Full Control; Board\Minutes readable by Everyone'
Finding "IT\Scripts: svc-legacy-ftp (Domain Admin) Full Control; deleted account $orphanSid Modify"
Finding 'Development\Source: inheritance disabled without Administrators'
Finding 'Archive\Migration2023: closed project group still Modify'
Finding 'Scans: Authenticated Users Modify; svc-scan2folder Full Control'
Finding 'Audit: an external contractor directly Modify'
Finding 'Templates: one person directly Full Control'
Finding 'Home$\leaver-0: home folder of a leaver'
Finding 'Software$: Everyone Read on the share'
Finding 'Projects\Archive\PRJ-23008 Okta migration: Domain Users Modify on a closed project; PRJ-26011 PAM: a Sales person Full Control'
#endregion Declaration

#region Build
function New-LabShare($s) {
  $path = Join-Path $ShareRoot ($s.Name.TrimEnd('$'))
  New-Item -ItemType Directory -Force $path | Out-Null
  # Root: inheritance off, admins + reader + the share's groups (Read / Modify / Owner).
  $rootAces = @()
  if ($s.Code) {
    $rootAces += (A "grp:SHR-$($s.Code)-Owner" FullControl), (A "grp:SHR-$($s.Code)-Modify" Modify), (A "grp:SHR-$($s.Code)-Read" RX)
  }
  $rootAces += @($s.Root)
  Set-FolderAcl $path $rootAces $true
  foreach ($f in $s.Folders) {
    $fp = Join-Path $path $f.Path
    New-Item -ItemType Directory -Force $fp | Out-Null
    Set-FolderAcl $fp @($f.Aces | Where-Object { $_ }) ([bool]$f.Protected) ([bool]$f.NoAdmins)
    foreach ($file in @($f.Files)) { $fn = Join-Path $fp $file; if (-not (Test-Path -LiteralPath $fn)) { New-Item -ItemType File -Path $fn | Out-Null } }
  }
  if (Get-SmbShare -Name $s.Name -ErrorAction SilentlyContinue) { Remove-SmbShare -Name $s.Name -Force }
  $p = @{ Name = $s.Name; Path = $path; Description = $s.Desc; FullAccess = @('BUILTIN\Administrators'); FolderEnumerationMode = 'AccessBased' }
  $share = $s.Share
  if (-not $share) { $share = @{ Change = @('NT AUTHORITY\Authenticated Users') } }
  if ($share.Full) { $p.FullAccess = @($p.FullAccess) + @($share.Full) }
  if ($share.Change) { $p.ChangeAccess = @($share.Change) }
  if ($share.Read) { $p.ReadAccess = @($share.Read) }
  New-SmbShare @p | Out-Null
}

Say "`nShares under $ShareRoot :"
New-Item -ItemType Directory -Force $ShareRoot | Out-Null
foreach ($s in $shares) {
  try { New-LabShare $s; Say "  \\$env:COMPUTERNAME\$($s.Name) ($(@($s.Folders).Count) folders)" }
  catch { Say "  ! $($s.Name): $($_.Exception.Message)" }
}
#endregion Build

Say "`nDone: $($shares.Count) shares."
Say "Crawler account: $nb\svc-fileshare-reader  SID $readerSid  (put this SID in 'Ignore these accounts')"
Say "Orphaned SID planted: $orphanSid"
Say "`nPlanted findings:"
$script:Findings | ForEach-Object { Say "  - $_" }
$script:log | Set-Content 'C:\lab\fileshare-build.log'
[pscustomobject]@{ shares = $shares.Count; readerSid = $readerSid; orphanSid = $orphanSid }
