<#
.SYNOPSIS
    A canned file server for the file-share crawler's tests: what smbclient,
    smbcacls and rpcclient print for it, in the exact formats captured from the
    real tools (Samba 4.17 against a Samba server; same wire format as Windows).

.DESCRIPTION
    Get-FsFixtureToolOutput answers one Invoke-FsSmbTool call. Unit tests
    (test/unit/FileShareCrawler*.Tests.ps1) and the integration test
    (Test-FileShareCrawler.ps1) mock Invoke-FsSmbTool with it, so everything above
    the tool boundary runs for real.

        \\fs01.corp.local
          Finance   share: Everyone Read, FS-Finance-RW Change, Admins Full
            (root)    inherits Admins Full from the volume; FS-Finance-RW Modify; FS-Finance-RO Read&Execute
            Budgets   inherits; adds Bob Modify (direct), CREATOR OWNER (ignored)
              2026    inherits only
            Payroll   inheritance DISABLED: Admins Full, FS-Payroll Modify, Carol DENY Modify,
                      a deleted account (unresolved SID) Read
          HR        share: Authenticated Users Change; root: Domain Users Modify (too broad)
          NETLOGON  excluded by default
          Hidden$   skipped (hidden)
#>
[CmdletBinding()]
param()

$script:FsFixtureDomain = 'S-1-5-21-1000-2000-3000'
$script:FsFixtureSid = @{
    admins = 'S-1-5-32-544'; financeRw = "$script:FsFixtureDomain-2101"; financeRo = "$script:FsFixtureDomain-2102"
    payroll = "$script:FsFixtureDomain-2103"; domainUsers = "$script:FsFixtureDomain-513"
    bob = "$script:FsFixtureDomain-1105"; carol = "$script:FsFixtureDomain-1106"; deleted = "$script:FsFixtureDomain-1999"
    crawler = "$script:FsFixtureDomain-1500"
}

# What the directory knows (the answer /ingest/directory-sids gives).
function Get-FsFixtureDirectory {
    [CmdletBinding()]
    param()
    $s = $script:FsFixtureSid
    return @{
        $s.admins      = @{ id = 'a0000000-0000-0000-0000-000000000544'; kind = 'resource'; type = 'Group' }
        $s.financeRw   = @{ id = 'a0000000-0000-0000-0000-000000002101'; kind = 'resource'; type = 'Group' }
        $s.financeRo   = @{ id = 'a0000000-0000-0000-0000-000000002102'; kind = 'resource'; type = 'Group' }
        $s.payroll     = @{ id = 'a0000000-0000-0000-0000-000000002103'; kind = 'resource'; type = 'Group' }
        $s.domainUsers = @{ id = 'a0000000-0000-0000-0000-000000000513'; kind = 'resource'; type = 'Group' }
        $s.bob         = @{ id = 'b0000000-0000-0000-0000-000000001105'; kind = 'principal'; type = 'User' }
        $s.carol       = @{ id = 'b0000000-0000-0000-0000-000000001106'; kind = 'principal'; type = 'User' }
        $s.crawler     = @{ id = 'b0000000-0000-0000-0000-000000001500'; kind = 'principal'; type = 'User' }
    }
}

function Get-FsFixtureCacls {
    [CmdletBinding()]
    param([string]$Share, [string]$Path)
    $s = $script:FsFixtureSid
    $head = @('REVISION:1', 'CONTROL:0x8404', "OWNER:$($s.admins)", 'GROUP:S-1-5-18')
    $acls = @{
        'Finance|/' = @("ACL:$($s.admins):0/0x13/0x001f01ff", 'ACL:S-1-5-18:0/0x13/0x001f01ff', "ACL:$($s.financeRw):0/0x3/0x001301bf", "ACL:$($s.financeRo):0/0x3/0x001200a9", "ACL:$($s.crawler):0/0x2/0x00120080")
        'Finance|Budgets' = @("ACL:$($s.bob):0/0x3/0x001301bf", 'ACL:S-1-3-0:0/0xb/0x10000000', "ACL:$($s.admins):0/0x13/0x001f01ff", "ACL:$($s.financeRw):0/0x13/0x001301bf", "ACL:$($s.financeRo):0/0x13/0x001200a9")
        'Finance|Budgets/2026' = @("ACL:$($s.bob):0/0x13/0x001301bf", "ACL:$($s.financeRw):0/0x13/0x001301bf")
        'Finance|Payroll' = @("ACL:$($s.carol):1/0x3/0x001301bf", "ACL:$($s.admins):0/0x3/0x001f01ff", "ACL:$($s.payroll):0/0x3/0x001301bf", "ACL:$($s.deleted):0/0x0/0x001200a9")
        'HR|/' = @("ACL:$($s.admins):0/0x13/0x001f01ff", "ACL:$($s.domainUsers):0/0x3/0x001301bf")
    }
    $key = "$Share|$Path"
    if (-not $acls.ContainsKey($key)) { return $null }
    if ($key -eq 'Finance|Payroll') { $head[1] = 'CONTROL:0x9404' }
    return @($head + $acls[$key])
}

function Get-FsFixtureListing {
    [CmdletBinding()]
    param([string]$Share, [string]$Path)
    $d = 'Wed Dec  9 17:54:58 2026'
    $row = { param($n, $a) '  {0,-36}{1,1}{2,9}  {3}' -f $n, $a, 0, $d }
    $listing = @{
        'Finance|' = @((& $row 'Budgets' 'D'), (& $row 'Payroll' 'D'), (& $row 'readme.txt' 'A'))
        'Finance|Budgets' = @((& $row '2026' 'D'), (& $row 'Q1 plan.xlsx' 'A'))
        'Finance|Budgets/2026' = @((& $row 'q1.xlsx' 'A'), (& $row 'q2.xlsx' 'A'))
        'Finance|Payroll' = @((& $row 'salaries 2026.xlsx' 'A'))
        'HR|' = @((& $row 'Policies.docx' 'A'))
    }
    $key = "$Share|$Path"
    if (-not $listing.ContainsKey($key)) { return $null }
    return @((& $row '.' 'D'), (& $row '..' 'D')) + $listing[$key] + @('', "`t`t63911928 blocks of size 1024. 56069620 blocks available")
}

function Get-FsFixtureShareInfo {
    [CmdletBinding()]
    param([string]$Share)
    $s = $script:FsFixtureSid
    $aces = @{
        'Finance' = @(@('S-1-1-0', '0x1200a9'), @($s.financeRw, '0x1301bf'), @($s.admins, '0x1f01ff'))
        'HR' = @(,@('S-1-5-11', '0x1301bf'))
    }
    if (-not $aces.ContainsKey($Share)) { return $null }
    $lines = @("netname: $Share", "`tremark:`t", "`tpath:`tC:\Shares\$Share", "`tpassword:`t", 'revision: 1', 'type: 0x8004: SEC_DESC_DACL_PRESENT SEC_DESC_SELF_RELATIVE', 'DACL', "`tACL`tNum ACEs:`t$($aces[$Share].Count)`trevision:`t2", "`t---")
    foreach ($a in $aces[$Share]) {
        $lines += @("`tACE", "`t`ttype: ACCESS ALLOWED (0) flags: 0x00 ", "`t`tPermissions: $($a[1]): SYNCHRONIZE_ACCESS READ_CONTROL_ACCESS ", "`t`tSID: $($a[0])", '')
    }
    return $lines
}

# The fake Invoke-FsSmbTool.
function Get-FsFixtureToolOutput {
    [CmdletBinding()]
    param([string]$Tool, [string[]]$Arguments)
    $fail = @{ lines = @('NT_STATUS_ACCESS_DENIED'); exitCode = 1 }
    if ($Tool -eq 'smbclient' -and $Arguments[0] -eq '-L') {
        return @{ lines = @('Disk|Finance|Finance department', 'Disk|HR|', 'Disk|NETLOGON|Logon server share', 'Disk|Hidden$|', 'IPC|IPC$|IPC Service', 'SMB1 disabled -- no workgroup available'); exitCode = 0 }
    }
    if ($Tool -eq 'rpcclient') {
        $share = [regex]::Match($Arguments[-1], 'netsharegetinfo "(.+)" 502').Groups[1].Value
        $info = Get-FsFixtureShareInfo -Share $share
        if ($info) { return @{ lines = $info; exitCode = 0 } } else { return $fail }
    }
    $share = ($Arguments[0] -split '/')[-1]
    if ($Tool -eq 'smbcacls') {
        $out = Get-FsFixtureCacls -Share $share -Path $Arguments[1]
        if ($out) { return @{ lines = $out; exitCode = 0 } } else { return $fail }
    }
    $d = [array]::IndexOf($Arguments, '-D')
    $path = if ($d -ge 0) { $Arguments[$d + 1] } else { '' }
    $out = Get-FsFixtureListing -Share $share -Path $path
    if ($out) { return @{ lines = $out; exitCode = 0 } } else { return $fail }
}
