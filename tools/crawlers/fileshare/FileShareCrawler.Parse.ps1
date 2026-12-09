<#
.SYNOPSIS
    Pure parsers for the Samba client tools the file-share crawler runs.

.DESCRIPTION
    Each function takes the text lines a tool printed and returns plain objects.
    No I/O, no script scope — so they unit-test against captured tool output.

        smbclient -L <host> -g          → ConvertFrom-SmbShareList
        rpcclient -c 'netsharegetinfo'  → ConvertFrom-RpcShareInfo
        smbcacls --numeric              → ConvertFrom-SmbCaclsNumeric
        smbclient -c 'ls'               → ConvertFrom-SmbClientListing

    The formats are Samba's, captured from smbclient 4.17 against a Windows
    Server 2025 domain controller and a Samba file server (see
    test/unit/fixtures/fileshare/).
#>

# `smbclient -L host -g` prints one "Type|Name|Comment" line per share. Only disk
# shares can hold folders; IPC$ and printers are dropped here.
function ConvertFrom-SmbShareList {
    [CmdletBinding()]
    param([string[]]$Lines = @())
    $shares = [System.Collections.Generic.List[object]]::new()
    foreach ($line in $Lines) {
        $parts = ([string]$line).Split('|')
        if ($parts.Count -lt 2 -or $parts[0] -ne 'Disk') { continue }
        $comment = if ($parts.Count -gt 2) { ($parts[2..($parts.Count - 1)] -join '|') } else { '' }
        $shares.Add([pscustomobject]@{ name = $parts[1]; comment = $comment })
    }
    return ,$shares.ToArray()
}

# `rpcclient -c "netsharegetinfo <share> 502"`: the share's local path and the ACEs
# of its share-level security descriptor. A descriptor without a DACL (no "ACE"
# blocks) means Everyone: Full Control, which Windows shows as no share ACL at all.
function ConvertFrom-RpcShareInfo {
    [CmdletBinding()]
    param([string[]]$Lines = @())
    $info = [ordered]@{ path = $null; remark = $null; aces = [System.Collections.Generic.List[object]]::new(); hasDacl = $false }
    $current = $null
    foreach ($raw in $Lines) {
        $line = ([string]$raw).Trim()
        if ($line -match '^path:\s*(.*)$' -and $null -eq $info.path) { $info.path = $Matches[1].Trim(); continue }
        if ($line -match '^remark:\s*(.*)$' -and $null -eq $info.remark) { $info.remark = $Matches[1].Trim(); continue }
        if ($line -eq 'DACL') { $info.hasDacl = $true; continue }
        if ($line -eq 'ACE') { $current = [ordered]@{ type = $null; mask = $null; sid = $null }; continue }
        if (-not $current) { continue }
        if ($line -match '^type:\s*ACCESS (ALLOWED|DENIED)') { $current.type = $Matches[1].ToLowerInvariant(); continue }
        if ($line -match '^Permissions:\s*0x([0-9a-fA-F]+)') { $current.mask = [Convert]::ToInt64($Matches[1], 16); continue }
        if ($line -match '^SID:\s*(S-[\d-]+)') {
            $current.sid = $Matches[1]
            if ($current.type -and $null -ne $current.mask) { $info.aces.Add([pscustomobject]$current) }
            $current = $null
        }
    }
    $info.aces = $info.aces.ToArray()
    return [pscustomobject]$info
}

# `smbcacls --numeric`: CONTROL is the descriptor's control word in hex, OWNER the
# owner SID, and each ACL line "SID:type/flags/mask" with type 0 = allow, 1 = deny
# (other types — object and audit ACEs — are not access and are skipped).
function ConvertFrom-SmbCaclsNumeric {
    [CmdletBinding()]
    param([string[]]$Lines = @())
    $acl = [ordered]@{ control = 0; owner = $null; aces = [System.Collections.Generic.List[object]]::new() }
    foreach ($raw in $Lines) {
        $line = ([string]$raw).Trim()
        if ($line -match '^CONTROL:0x([0-9a-fA-F]+)$') { $acl.control = [Convert]::ToInt32($Matches[1], 16); continue }
        if ($line -match '^OWNER:(S-[\d-]+)$') { $acl.owner = $Matches[1]; continue }
        if ($line -notmatch '^ACL:(S-[\d-]+):(\d+)/0x([0-9a-fA-F]+)/0x([0-9a-fA-F]+)$') { continue }
        $type = [int]$Matches[2]
        if ($type -gt 1) { continue }
        $acl.aces.Add([pscustomobject]@{
            sid   = $Matches[1]
            type  = if ($type -eq 1) { 'denied' } else { 'allowed' }
            flags = [Convert]::ToInt32($Matches[3], 16)
            mask  = [Convert]::ToInt64($Matches[4], 16)
        })
    }
    $acl.aces = $acl.aces.ToArray()
    return [pscustomobject]$acl
}

# `smbclient -c 'ls'`: "  <name>  <attributes>  <size>  <date>". Names may hold
# spaces, so the line is read from the right: the date is the last five fields,
# the size and attribute letters come before it. Returns the sub-folders and the
# number of files (files are counted, not modelled).
function ConvertFrom-SmbClientListing {
    [CmdletBinding()]
    param([string[]]$Lines = @())
    $folders = [System.Collections.Generic.List[string]]::new()
    $files = 0
    $pattern = '^\s{2}(?<name>.+?)\s+(?<attr>[ADHNRSI]+)\s+(?<size>\d+)\s+\w{3}\s+\w{3}\s+\d{1,2}\s+\d{1,2}:\d{2}:\d{2}\s+\d{4}$'
    foreach ($raw in $Lines) {
        $m = [regex]::Match([string]$raw, $pattern)
        if (-not $m.Success) { continue }
        $name = $m.Groups['name'].Value
        if ($name -eq '.' -or $name -eq '..') { continue }
        if ($m.Groups['attr'].Value.Contains('D')) { $folders.Add($name) } else { $files++ }
    }
    return [pscustomobject]@{ folders = $folders.ToArray(); fileCount = $files }
}
