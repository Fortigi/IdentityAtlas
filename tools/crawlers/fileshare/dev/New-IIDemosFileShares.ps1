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
  Password to set on svc-fileshare-reader. Required the first time (when the account is
  created); omit it later to leave the existing password alone.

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
. (Join-Path $PSScriptRoot 'FileShareLab.Functions.ps1')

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
function New-LabGroup($name, $desc, [string]$scope = 'DomainLocal') {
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
  $t = Split-LabTrusteeSpec $spec
  $rest = $t.Value
  switch ($t.Kind) {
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
function Initialize-LabGroups {
  Say 'Groups:'
  foreach ($name in $codes.Keys) {
    $c = $codes[$name]
    $mod = New-LabGroup "SHR-$c-Modify" "\\LAB-DC-01\$name (modify)"
    $read = New-LabGroup "SHR-$c-Read" "\\LAB-DC-01\$name (read)"
    $own = New-LabGroup "SHR-$c-Owner" "\\LAB-DC-01\$name (full control - data owner)"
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
      @('FS-Kafka-Platform-RW', '\\LAB-DC-01\Projects\PRJ-24023 Kafka (modify)'))) { New-LabGroup $g[0] $g[1] | Out-Null }
  Add-Members 'SHR-Company-Modify' @(Dep 'MKT')
  Add-Members 'SHR-Templates-Modify' @(Dep 'MKT')
  Add-Members 'SHR-Board-Modify' @(DeptMembers 'MGT' | Select-Object -First 4)
  Add-Members 'SHR-Audit-Read' @(Dep 'FIN')
  Add-Members 'SHR-Software-Read' @(Get-ADGroup 'Domain Computers')
  Add-Members 'SHR-Archive-Read' @(Dep 'MGT')
  # Most of each project's team (the project list), as in its Entra group, plus a few others.
  Add-Members 'FS-PRJ-25026-RW' @('E0111', 'E0312', 'E0328', 'E0397', 'E0405', 'E0417', 'E0445', 'E0578', 'E0606', 'E0643', 'E0952', 'E1052', 'E1335' | ForEach-Object { Emp $_ })
  Add-Members 'FS-PRJ25028-Team' @('E0061', 'E0096', 'E0131', 'E0420', 'E0469', 'E0558', 'E0574', 'E0745', 'E1294', 'E1320' | ForEach-Object { Emp $_ })
  Add-Members 'FS-Kafka-Platform-RW' @('E0095', 'E0138', 'E0403', 'E0416', 'E0595', 'E0857', 'E0938', 'E0990', 'E1002', 'E1072', 'E1091', 'E1335' | ForEach-Object { Emp $_ })
}

# The crawler's read account (Server Operators: share permissions are only readable by an
# administrator, on a DC that is Server Operators). Returns its SID.
function Initialize-LabReader([securestring]$Password) {
  $reader = Get-ADUser -Filter "SamAccountName -eq 'svc-fileshare-reader'" -ErrorAction SilentlyContinue
  if (-not $reader) {
    if (-not $Password) { throw 'svc-fileshare-reader does not exist yet: pass -ReaderPassword to create it' }
    $reader = New-ADUser -Name 'svc-fileshare-reader' -SamAccountName 'svc-fileshare-reader' -UserPrincipalName "svc-fileshare-reader@$($domain.DNSRoot)" `
      -Path $ouSvc -AccountPassword $Password -Enabled $true -PasswordNeverExpires $true -Description 'Identity Atlas file-share crawler (reads share + NTFS permissions)' -PassThru
    Say '  + svc-fileshare-reader'
  }
  elseif ($Password) { Set-ADAccountPassword $reader -NewPassword $Password -Reset; Say '  svc-fileshare-reader password reset' }
  Add-Members 'Server Operators' @($reader)
  (Get-ADUser 'svc-fileshare-reader').SID.Value
}

# A stable orphaned SID: an account that had access and was deleted. Created once, its SID
# remembered, the account removed -- the ACE stays behind as "Account Unknown".
function Initialize-LabOrphan {
  $orphanFile = 'C:\lab\fileshare-orphan-sid.txt'
  if (Test-Path $orphanFile) { return (Get-Content $orphanFile -Raw).Trim() }
  $tmp = New-ADUser -Name 'jan.devries.old' -SamAccountName 'jan.devries.old' -Path $ouLeave -Enabled $false -PassThru
  $sid = $tmp.SID.Value
  Remove-ADUser $tmp -Confirm:$false
  New-Item -ItemType Directory -Force (Split-Path $orphanFile) | Out-Null
  Set-Content $orphanFile $sid
  $sid
}
#endregion Accounts and groups

#region NTFS
# A rule spec (Get-LabRuleSpecs) as a FileSystemAccessRule with the trustee resolved to a SID.
# A trustee AD does not know is reported and skipped, so one bad name never costs a share.
function New-Rule([hashtable]$spec) {
  $id = Who $spec.Who
  if ($id -is [System.Security.Principal.NTAccount]) {
    try { $id = $id.Translate([System.Security.Principal.SecurityIdentifier]) }
    catch { $id = $null }
  }
  if (-not $id) { Say "  ! could not resolve $($spec.Who)"; return $null }
  New-Object System.Security.AccessControl.FileSystemAccessRule($id, [System.Security.AccessControl.FileSystemRights]$script:LabRights[$spec.Right], $spec.Inherit, $spec.Propagation, $spec.Type)
}

# Rebuild a folder's ACL: drop every explicit ACE, set protection, add the declared rules.
function Set-FolderAcl([string]$path, [object[]]$aces = @(), [bool]$protected = $false, [bool]$noAdmins = $false) {
  $acl = Get-Acl -LiteralPath $path
  foreach ($r in @($acl.Access | Where-Object { -not $_.IsInherited })) { [void]$acl.RemoveAccessRuleSpecific($r) }
  $acl.SetAccessRuleProtection($protected, $false)
  foreach ($spec in (Get-LabRuleSpecs -Aces $aces -Protected $protected -NoAdmins $noAdmins -ReaderSid $script:readerSid)) {
    $rule = New-Rule $spec
    if ($rule) { $acl.AddAccessRule($rule) }
  }
  Set-Acl -LiteralPath $path -AclObject $acl
}
#endregion NTFS

#region Declaration
# Each share: Name, Desc, Code (SHR-<code>-* groups at the root), Share (share permissions
# override), Root (extra root ACEs), Folders: @{ Path; Aces; Protected; NoAdmins; Files }.
function Get-LabShares([string]$orphanSid) {
  $std = @('Plan.docx', 'Notes.txt')
  $shares = @(
    (New-LabDeptShare $codes 'Finance' @(
      @{ Path = 'Budgets\2025'; Files = @('Budget 2025.xlsx', 'Forecast Q4.xlsx') }
      @{ Path = 'Budgets\2026'; Files = @('Budget 2026 draft.xlsx') }
      @{ Path = 'Invoices'; Aces = @((New-LabAce 'grp:Domain Users' Modify)); Files = @('INV-2026-0001.pdf', 'INV-2026-0002.pdf') }
      @{ Path = 'Audit 2025'; Aces = @((New-LabAce 'grp:SHR-Audit-Read' RX)); Files = @('Trial balance.xlsx') }
      @{ Path = 'Treasury'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-FIN-Owner' FullControl), (New-LabAce 'head:FIN' Modify)); Files = @('Bank mandates.pdf') })),
    (New-LabDeptShare $codes 'HR' @(
      @{ Path = 'Policies'; Aces = @((New-LabAce 'grp:SHR-Company-Modify' RX)); Files = @('Leave policy.pdf', 'Code of conduct.pdf') }
      @{ Path = 'Recruitment'; Files = @('Open roles.xlsx') }
      @{ Path = 'Personnel'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-HR-Modify' Modify), (New-LabAce 'grp:SHR-HR-Owner' FullControl)); Files = @('Personnel index.xlsx') }
      @{ Path = 'Payroll'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-HR-Payroll-Modify' Modify), (New-LabAce 'dept:FIN:5' Modify), (New-LabAce 'leaver:0' RX)); Files = @('Salaries 2026.xlsx', 'Payroll run 2026-11.csv') })),
    (New-LabDeptShare $codes 'Legal' @(
      @{ Path = 'Contracts'; Aces = @((New-LabAce 'contractor:2' Modify 'Deny')); Files = @('MSA template.docx') }
      @{ Path = 'Contracts\Vendors'; Aces = @((New-LabAce 'contractor:2' FullControl)); Files = @('Vendor A.pdf', 'Vendor B.pdf') }
      @{ Path = 'Litigation'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-LGL-Owner' FullControl), (New-LabAce 'grp:SHR-LGL-Modify' Modify)); Files = @('Case 2026-01.docx') })),
    (New-LabDeptShare $codes 'Sales' @(
      @{ Path = 'Pipeline'; Files = @('Pipeline Q4.xlsx') }
      @{ Path = 'Commission'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-FIN-Modify' Modify), (New-LabAce 'head:SLS' Modify)); Files = @('Commission 2026.xlsx') }
      @{ Path = 'Proposals'; Files = $std })),
    (New-LabDeptShare $codes 'Marketing' @(@{ Path = 'Campaigns\2026'; Files = $std }, @{ Path = 'Brand'; Files = @('Logo.png', 'Brand book.pdf') })),
    (New-LabDeptShare $codes 'IT' @(
      @{ Path = 'Scripts'; Aces = @((New-LabAce 'sam:svc-legacy-ftp' FullControl), (New-LabAce "sid:$orphanSid" Modify)); Files = @('Cleanup.ps1', 'Backup.ps1') }
      @{ Path = 'Runbooks'; Files = $std }
      @{ Path = 'Licenses'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-IT-Owner' FullControl), (New-LabAce 'grp:SHR-IT-Modify' RX)); Files = @('License keys.xlsx') })),
    (New-LabDeptShare $codes 'Development' @(
      @{ Path = 'Source'; Protected = $true; NoAdmins = $true; Aces = @((New-LabAce 'grp:SHR-DEV-Modify' Modify)); Files = @('README.md') }
      @{ Path = 'Releases'; Aces = @((New-LabAce 'grp:SHR-QA-Modify' Modify)); Files = @('Release notes 6.2.md') })),
    (New-LabDeptShare $codes 'Data' @(@{ Path = 'Exports'; Files = @('customers.csv') }, @{ Path = 'Models'; Files = $std })),
    (New-LabDeptShare $codes 'Support' @(@{ Path = 'Knowledge base'; Files = $std }, @{ Path = 'Escalations'; Files = @('Escalation log.xlsx') })),
    (New-LabDeptShare $codes 'Procurement' @(@{ Path = 'Purchase orders'; Files = @('PO-2026-001.pdf') }, @{ Path = 'Suppliers'; Files = @('Supplier list.xlsx') })),
    (New-LabDeptShare $codes 'Facilities' @(@{ Path = 'Floor plans'; Files = @('Amsterdam.pdf', 'Utrecht.pdf') })),
    (New-LabDeptShare $codes 'Management' @(
      @{ Path = 'Board'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-Board-Modify' Modify), (New-LabAce 'dept:MGT:4' FullControl), (New-LabAce 'dept:MGT:5' FullControl)); Files = @('Board pack 2026-11.pdf') }
      @{ Path = 'Board\Minutes'; Aces = @((New-LabAce 'well:Everyone' RX)); Files = @('Minutes 2026-10.docx', 'Minutes 2026-11.docx') }
      @{ Path = 'Strategy'; Files = @('Strategy 2027.pptx') })),
    (New-LabDeptShare $codes 'Engineering' @(@{ Path = 'Designs'; Files = $std }, @{ Path = 'Test reports'; Files = @('Report.pdf') })),
    (New-LabDeptShare $codes 'Product' @(@{ Path = 'Roadmap'; Files = @('Roadmap 2027.xlsx') }, @{ Path = 'Research'; Files = $std })),
    (New-LabDeptShare $codes 'CustomerSuccess' @(@{ Path = 'Accounts'; Files = @('Health scores.xlsx') })),
    (New-LabDeptShare $codes 'Partnerships' @(@{ Path = 'Agreements'; Files = @('Partner agreement.pdf') })),
    (New-LabDeptShare $codes 'QualityAssurance' @(@{ Path = 'Test plans'; Files = $std })),
    (New-LabDeptShare $codes 'Security' @(
      @{ Path = 'Incidents'; Protected = $true; Aces = @((New-LabAce 'grp:SHR-SEC-Owner' FullControl), (New-LabAce 'grp:SHR-SEC-Modify' Modify)); Files = @('IR-2026-004.docx') }
      @{ Path = 'Policies'; Aces = @((New-LabAce 'grp:SHR-IT-Read' RX)); Files = @('Password policy.pdf') })),
    (New-LabDeptShare $codes 'Platform' @(@{ Path = 'Terraform'; Files = @('main.tf') }, @{ Path = 'On-call'; Files = @('Rota.xlsx') })),
    @{ Name = 'Company'; Desc = 'Company-wide documents'; Root = @((New-LabAce 'grp:SHR-Company-Read' RX), (New-LabAce 'grp:SHR-Company-Modify' Modify))
       Folders = @(@{ Path = 'News'; Files = @('Newsletter 2026-11.pdf') }, @{ Path = 'Handbook'; Files = @('Employee handbook.pdf') }) },
    @{ Name = 'Templates'; Desc = 'Document templates'; Root = @((New-LabAce 'grp:SHR-Company-Read' RX), (New-LabAce 'grp:SHR-Templates-Modify' Modify), (New-LabAce 'dept:MKT:9' FullControl))
       Folders = @(@{ Path = 'Word'; Files = @('Letter.dotx') }, @{ Path = 'PowerPoint'; Files = @('Deck.potx') }) },
    @{ Name = 'Public'; Desc = 'Public drop folder'; Share = @{ Full = @('Everyone') }; Root = @((New-LabAce 'well:Everyone' Modify))
       Folders = @(@{ Path = 'Drop'; Files = @('Copy of salaries.xlsx', 'passwords.txt') }) },
    @{ Name = 'Scans'; Desc = 'Scan to folder'; Root = @((New-LabAce 'well:NT AUTHORITY\Authenticated Users' Modify), (New-LabAce 'sam:svc-scan2folder' FullControl))
       Folders = @(@{ Path = 'Inbox'; Files = @('scan0001.pdf', 'scan0002.pdf') }) },
    @{ Name = 'Audit'; Desc = 'External audit exchange'; Root = @((New-LabAce 'grp:SHR-Audit-Read' RX), (New-LabAce 'grp:SHR-FIN-Modify' Modify), (New-LabAce 'contractor:5' Modify))
       Folders = @(@{ Path = '2025'; Files = @('Management letter.pdf') }) },
    @{ Name = 'Board'; Desc = 'Board portal'; Share = @{ Change = @("$nb\SHR-Board-Modify") }; Root = @((New-LabAce 'grp:SHR-Board-Modify' Modify))
       Folders = @(@{ Path = 'Packs'; Files = @('Board pack 2026-12.pdf') }) },
    @{ Name = 'Archive'; Desc = 'Closed projects and old data'; Root = @((New-LabAce 'grp:SHR-Archive-Read' RX))
       Folders = @(@{ Path = 'Migration2023'; Aces = @((New-LabAce 'grp:SHR-PRJ-Migration2023-Modify' Modify)); Files = @('Cutover plan.xlsx') }, @{ Path = 'Finance 2019'; Files = @('Ledger 2019.xlsx') }) },
    @{ Name = 'Software$'; Desc = 'Software deployment (hidden)'; Share = @{ Read = @('Everyone') }; Root = @((New-LabAce 'grp:SHR-Software-Read' RX), (New-LabAce 'grp:SHR-IT-Modify' Modify))
       Folders = @(@{ Path = 'Office'; Files = @('setup.exe') }, @{ Path = 'Drivers'; Files = @('drivers.zip') }) },
    @{ Name = 'Home$'; Desc = 'Home drives (hidden)'; Root = @((New-LabAce 'grp:SHR-HomeDrives-Admins' FullControl), (New-LabAce 'well:NT AUTHORITY\Authenticated Users' List -ThisFolderOnly))
       Folders = @(
         @{ Path = 'dept-fin-0'; Protected = $true; Aces = @((New-LabAce 'dept:FIN:0' FullControl), (New-LabAce 'grp:SHR-HomeDrives-Admins' FullControl)); Files = @('notes.txt') }
         @{ Path = 'dept-sls-0'; Protected = $true; Aces = @((New-LabAce 'dept:SLS:0' FullControl), (New-LabAce 'grp:SHR-HomeDrives-Admins' FullControl)); Files = @('notes.txt') }
         @{ Path = 'leaver-0'; Protected = $true; Aces = @((New-LabAce 'leaver:0' FullControl), (New-LabAce 'grp:SHR-HomeDrives-Admins' FullControl)); Files = @('old.pst') }) },
    @{ Name = 'Projects'; Desc = 'Project folders'; Root = @()
       Folders = @(
         @{ Path = 'PRJ-25026 Identity Governance'; Aces = @((New-LabAce 'grp:FS-PRJ-25026-RW' Modify), (New-LabAce 'grp:DEP-IT' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
         @{ Path = 'prj_25027_cdp'; Aces = @((New-LabAce 'emp:E0595' Modify), (New-LabAce 'emp:E0420' Modify), (New-LabAce 'grp:DEP-DAT' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
         @{ Path = '25028-Billing-Portal'; Aces = @((New-LabAce 'grp:FS-PRJ25028-Team' Modify), (New-LabAce 'grp:DEP-DEV' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
         @{ Path = 'PRJ25029 ZTNA'; Aces = @((New-LabAce 'emp:E1347' Modify), (New-LabAce 'emp:E0605' Modify), (New-LabAce 'emp:E0622' Modify), (New-LabAce 'grp:DEP-SEC' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
         @{ Path = 'PRJ-24023 Kafka'; Aces = @((New-LabAce 'grp:FS-Kafka-Platform-RW' Modify), (New-LabAce 'grp:DEP-PLT' RX)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
         @{ Path = 'Archive'; Files = @() }
         @{ Path = 'Archive\PRJ-23008 Okta migration'; Aces = @((New-LabAce 'grp:Domain Users' Modify), (New-LabAce 'emp:E1354' FullControl)); Files = @('Plan.docx', 'Notes.txt') }
         @{ Path = 'PRJ-26011 PAM'; Aces = @((New-LabAce 'emp:E0377' Modify), (New-LabAce 'emp:E0639' Modify), (New-LabAce 'emp:E0005' FullControl)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
         @{ Path = 'PRJ-25O33 Observability'; Aces = @((New-LabAce 'emp:E0992' Modify), (New-LabAce 'emp:E0304' Modify), (New-LabAce 'emp:E0863' Modify)); Files = @('Plan.docx', 'Budget.xlsx', 'Notes.txt') }
         @{ Path = 'PRJ-25062 Old stuff'; Aces = @((New-LabAce 'grp:DEP-IT' RX)); Files = @('Notes.txt') }
         @{ Path = 'Atlas'; Aces = @((New-LabAce 'grp:SHR-PRJ-Atlas-Modify' Modify)); Files = $std }
         @{ Path = 'Orion'; Aces = @((New-LabAce 'grp:SHR-PRJ-Orion-Modify' Modify)); Files = $std }
         @{ Path = 'Nebula'; Aces = @((New-LabAce 'grp:SHR-PRJ-Nebula-Modify' Modify)); Files = $std }) }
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
  $shares
}
#endregion Declaration

#region Build
# An empty file, once. On a re-run a locked-out folder (NoAdmins) hides its files from this
# session: that file was made on the first run, so access denied is fine here.
function Add-LabFile([string]$path) {
  try { if (-not (Test-Path -LiteralPath $path)) { New-Item -ItemType File -Path $path | Out-Null } }
  catch [System.UnauthorizedAccessException] { return }
}

function New-LabShare($s, [string]$shareRoot) {
  $path = Join-Path $shareRoot ($s.Name.TrimEnd('$'))
  New-Item -ItemType Directory -Force $path | Out-Null
  Set-FolderAcl $path (Get-LabRootAces $s) $true
  foreach ($f in $s.Folders) {
    $fp = Join-Path $path $f.Path
    New-Item -ItemType Directory -Force $fp | Out-Null
    # Files first: a NoAdmins folder locks this (admin) session out once its ACL is set.
    foreach ($file in @($f.Files)) { Add-LabFile (Join-Path $fp $file) }
    Set-FolderAcl $fp @($f.Aces | Where-Object { $_ }) ([bool]$f.Protected) ([bool]$f.NoAdmins)
  }
  if (Get-SmbShare -Name $s.Name -ErrorAction SilentlyContinue) { Remove-SmbShare -Name $s.Name -Force }
  $p = Get-LabShareParameters -Share $s -Path $path -Reader "$nb\svc-fileshare-reader"
  New-SmbShare @p | Out-Null
}

function Invoke-LabBuild($shares, [string]$shareRoot) {
  Say "`nShares under $shareRoot :"
  New-Item -ItemType Directory -Force $shareRoot | Out-Null
  foreach ($s in $shares) {
    try { New-LabShare $s $shareRoot; Say "  \\$env:COMPUTERNAME\$($s.Name) ($(@($s.Folders).Count) folders)" }
    catch { Say "  ! $($s.Name): $($_.Exception.Message)" }
  }
}
#endregion Build

Initialize-LabGroups
$script:readerSid = Initialize-LabReader $ReaderPassword
$orphanSid = Initialize-LabOrphan
$shares = Get-LabShares $orphanSid
Invoke-LabBuild $shares $ShareRoot

Say "`nDone: $($shares.Count) shares."
Say "Crawler account: $nb\svc-fileshare-reader  SID $script:readerSid  (put this SID in 'Exclude trustee SIDs')"
Say "Orphaned SID planted: $orphanSid"
Say "`nPlanted findings:"
$script:Findings | ForEach-Object { Say "  - $_" }
$script:log | Set-Content 'C:\lab\fileshare-build.log'
[pscustomobject]@{ shares = $shares.Count; readerSid = $script:readerSid; orphanSid = $orphanSid }
