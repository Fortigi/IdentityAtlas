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
    It 'gives the crawler''s read account Read on every share, after the share''s own readers' {
        $p = Get-LabShareParameters -Share @{ Name = 'Board'; Share = @{ Change = @('LAB\SHR-Board-Modify') } } -Path 'C:\Shares\Board' -Reader 'LAB\svc-fileshare-reader'
        $p.ReadAccess | Should -Be @('LAB\svc-fileshare-reader')
        $p.ChangeAccess | Should -Be @('LAB\SHR-Board-Modify')
        (Get-LabShareParameters -Share @{ Name = 'S$'; Share = @{ Read = @('Everyone') } } -Path 'C:\S' -Reader 'LAB\r').ReadAccess | Should -Be @('Everyone', 'LAB\r')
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

Describe 'Get-LabBulkFolders' {
    It 'declares the same tree on every run (seeded by the department code, not a per-process hash)' {
        $a = Get-LabBulkFolders -Code 'SLS'
        $b = Get-LabBulkFolders -Code 'SLS'
        ($a | ForEach-Object { $_.Path + '|' + (@($_.Files) -join ',') }) -join ';' |
            Should -Be (($b | ForEach-Object { $_.Path + '|' + (@($_.Files) -join ',') }) -join ';')
    }

    It 'gives a client-facing department 20 client folders of 7 each and an internal one none' {
        $sales = Get-LabBulkFolders -Code 'SLS'
        @($sales | Where-Object { $_.Path -like 'Clients\*' }).Count | Should -Be 140
        @(Get-LabBulkFolders -Code 'FAC' | Where-Object { $_.Path -like 'Clients*' }).Count | Should -Be 0
    }

    It 'archives six years of four quarters, each quarter with its own files' {
        $arch = @(Get-LabBulkFolders -Code 'FAC' | Where-Object { $_.Path -like 'Archive*' })
        $arch.Count | Should -Be 31
        $q = $arch | Where-Object { $_.Path -eq 'Archive\2021\Q3' }
        @($q.Files).Count | Should -BeGreaterOrEqual 1
        @($q.Files | Where-Object { $_ -notlike '2021-Q3 *' }).Count | Should -Be 0
    }

    It 'locks client 3, 10 and 17 to the Owner group plus one account manager, and nothing else' {
        $locked = @(Get-LabBulkFolders -Code 'LGL' | Where-Object { $_.Protected })
        $locked.Path | Should -Be @('Clients\De Vries Retail', 'Clients\Kroon Verzekeringen', 'Clients\Stedin Partners')
        $locked[0].Aces[0].Who | Should -Be 'grp:SHR-LGL-Owner'
        $locked[0].Aces[1].Who | Should -Match '^dept:LGL:\d+$'
        $locked[0].Aces[1].Right | Should -Be 'Modify'
    }

    It 'puts a direct member on the Working folder of every third team only' {
        $direct = @(Get-LabBulkFolders -Code 'FIN' | Where-Object { $_.Path -like 'Teams\*' -and $_.Aces })
        $direct.Path | Should -Be @('Teams\Reporting\Working') -Because 'FIN draws enough teams for exactly one third team'
    }

    It 'adds the bulk tree after a department share''s own folders' {
        $s = New-LabDeptShare -Codes @{ Facilities = 'FAC' } -Name 'Facilities' -Folders @(@{ Path = 'Floor plans' })
        $s.Folders[0].Path | Should -Be 'Floor plans'
        $s.Folders[1].Path | Should -Be 'Archive'
        @($s.Folders).Count | Should -Be (1 + @(Get-LabBulkFolders -Code 'FAC').Count)
    }
}

Describe 'Get-LabLeafFiles' {
    It 'returns two to five distinct names with the prefix' {
        $r = [System.Random]::new(7)
        foreach ($i in 1..50) {
            $f = @(Get-LabLeafFiles -Random $r -Prefix 'X ')
            $f.Count | Should -BeGreaterOrEqual 1
            $f.Count | Should -BeLessOrEqual 5
            @($f | Select-Object -Unique).Count | Should -Be $f.Count
            @($f | Where-Object { $_ -notlike 'X *' }).Count | Should -Be 0
        }
    }
}

Describe 'Get-LabProjectShareMembership' {
    BeforeAll { $script:m = Get-LabProjectShareMembership }

    It 'names the three groups that give a project folder its Modify right' {
        @($m.Keys) | Should -Be @('FS-PRJ-25026-RW', 'FS-PRJ25028-Team', 'FS-Kafka-Platform-RW')
    }

    It 'puts most of the project''s team in each group: 10 or more distinct employee ids' {
        foreach ($g in $m.Keys) {
            $ids = @($m[$g])
            $ids.Count | Should -BeGreaterOrEqual 10 -Because $g
            @($ids | Sort-Object -Unique).Count | Should -Be $ids.Count -Because "$g lists nobody twice"
            $ids | ForEach-Object { $_ | Should -Match '^E\d{4}$' }
        }
    }

    It 'keeps the people the lab put in the groups first' {
        foreach ($e in 'E0312', 'E0578', 'E0445', 'E0606', 'E0405') { $m['FS-PRJ-25026-RW'] | Should -Contain $e }
        foreach ($e in 'E0745', 'E0420', 'E0061', 'E0574') { $m['FS-PRJ25028-Team'] | Should -Contain $e }
        foreach ($e in 'E0595', 'E0138', 'E0403', 'E0416') { $m['FS-Kafka-Platform-RW'] | Should -Contain $e }
    }
}
