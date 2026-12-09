#Requires -Modules Pester
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/fileshare/dev/FileShareLab.Functions.ps1 — the
    pure part of the IIDemos file-share lab: root ACEs, folder rule specs, share permissions
    and trustee specs. The AD/NTFS half runs only on the lab domain controller.
#>

BeforeAll {
    . (Join-Path $PSScriptRoot '..' '..' 'tools' 'crawlers' 'fileshare' 'dev' 'FileShareLab.Functions.ps1')
}

Describe 'Get-LabRootAces' {
    It 'puts a department share''s Owner / Modify / Read groups first, then its own extras' {
        $codes = @{ Finance = 'FIN' }
        $s = New-LabDeptShare -Codes $codes -Name 'Finance' -Folders @() -ExtraRoot @((New-LabAce 'well:Everyone' RX))
        $aces = Get-LabRootAces $s
        $aces.Who | Should -Be @('grp:SHR-FIN-Owner', 'grp:SHR-FIN-Modify', 'grp:SHR-FIN-Read', 'well:Everyone')
        $aces.Right | Should -Be @('FullControl', 'Modify', 'RX', 'RX')
    }

    It 'gives a share without a department code only its own ACEs' {
        $aces = @(Get-LabRootAces @{ Name = 'Public'; Root = @((New-LabAce 'well:Everyone' Modify)) })
        @($aces).Count | Should -Be 1
        $aces[0].Who | Should -Be 'well:Everyone'
    }
}

Describe 'Get-LabRuleSpecs' {
    It 'adds admins, SYSTEM, CREATOR OWNER (inherit-only) and the reader to a protected folder' {
        $specs = Get-LabRuleSpecs -Aces @((New-LabAce 'grp:G' Modify)) -Protected $true -ReaderSid 'S-1-5-21-1-2-3-4'
        $specs.Who | Should -Be @('well:BUILTIN\Administrators', 'well:NT AUTHORITY\SYSTEM', 'well:CREATOR OWNER', 'sid:S-1-5-21-1-2-3-4', 'grp:G')
        ($specs | Where-Object Who -eq 'well:CREATOR OWNER').Propagation | Should -Be 'InheritOnly'
        $reader = $specs | Where-Object Who -eq 'sid:S-1-5-21-1-2-3-4'
        $reader.Right | Should -Be 'List'
        $reader.Inherit | Should -Be 'ContainerInherit'
    }

    It 'leaves admins out when NoAdmins is set (the planted lock-out), but keeps the reader' {
        $specs = Get-LabRuleSpecs -Aces @() -Protected $true -NoAdmins $true -ReaderSid 'S-1-5-21-9'
        $specs.Who | Should -Be @('sid:S-1-5-21-9')
    }

    It 'adds nothing extra to a folder that inherits' {
        $specs = Get-LabRuleSpecs -Aces @((New-LabAce 'grp:G' Modify)) -Protected $false -ReaderSid 'S-1-5-21-9'
        $specs.Who | Should -Be @('grp:G')
    }

    It 'keeps a deny, and stops a this-folder-only ACE from inheriting' {
        $specs = Get-LabRuleSpecs -Aces @((New-LabAce 'contractor:2' Modify 'Deny'), (New-LabAce 'well:Everyone' List -ThisFolderOnly), $null)
        @($specs).Count | Should -Be 2
        $specs[0].Type | Should -Be 'Deny'
        $specs[0].Inherit | Should -Be 'ContainerInherit, ObjectInherit'
        $specs[1].Type | Should -Be 'Allow'
        $specs[1].Inherit | Should -Be 'None'
    }
}

Describe 'Get-LabShareParameters' {
    It 'defaults to Authenticated Users Change + Administrators Full, with access-based enumeration' {
        $p = Get-LabShareParameters -Share @{ Name = 'HR'; Desc = 'HR department' } -Path 'C:\Shares\HR'
        $p.FullAccess | Should -Be @('BUILTIN\Administrators')
        $p.ChangeAccess | Should -Be @('NT AUTHORITY\Authenticated Users')
        $p.ContainsKey('ReadAccess') | Should -BeFalse
        $p.FolderEnumerationMode | Should -Be 'AccessBased'
        $p.Path | Should -Be 'C:\Shares\HR'
    }

    It 'adds a share''s own Full list to Administrators and replaces the default Change' {
        $p = Get-LabShareParameters -Share @{ Name = 'Public'; Share = @{ Full = @('Everyone') } } -Path 'C:\Shares\Public'
        $p.FullAccess | Should -Be @('BUILTIN\Administrators', 'Everyone')
        $p.ContainsKey('ChangeAccess') | Should -BeFalse
    }

    It 'passes a Read-only override through' {
        $p = Get-LabShareParameters -Share @{ Name = 'Software$'; Share = @{ Read = @('Everyone') } } -Path 'C:\Shares\Software'
        $p.ReadAccess | Should -Be @('Everyone')
        $p.ContainsKey('ChangeAccess') | Should -BeFalse
    }
}

Describe 'Split-LabTrusteeSpec' {
    It 'splits on the first colon only' {
        $t = Split-LabTrusteeSpec 'dept:FIN:5'
        $t.Kind | Should -Be 'dept'
        $t.Value | Should -Be 'FIN:5'
        (Split-LabTrusteeSpec 'well:NT AUTHORITY\SYSTEM').Value | Should -Be 'NT AUTHORITY\SYSTEM'
    }

    It 'refuses an unknown kind and a spec without a value' {
        { Split-LabTrusteeSpec 'group:X' } | Should -Throw '*Unknown trustee spec group:X*'
        { Split-LabTrusteeSpec 'grp:' } | Should -Throw '*Unknown trustee spec*'
        { Split-LabTrusteeSpec 'Everyone' } | Should -Throw '*Unknown trustee spec*'
    }
}
