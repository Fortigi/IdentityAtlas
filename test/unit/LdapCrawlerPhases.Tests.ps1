#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/ldap/LdapCrawler.Functions.ps1 and
    LdapCrawler.Phases.ps1.

.DESCRIPTION
    The LDAP wire (Invoke-LdapSearchStream) and the ingest send (Send-LdapBatch /
    Invoke-IngestAPI) are the only things mocked; settings, TLS trust, model
    building and the phase decisions run for real. The orchestration tests assert
    WHICH scopes are sent, because the dangerous failure here is a full-sync batch
    for a scope this run did not read — that would delete it.

.USAGE
    Invoke-Pester -Path test/unit/LdapCrawlerPhases.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $crawler = Join-Path $script:repoRoot 'tools' 'crawlers' 'ldap'
    $ApiBaseUrl = 'http://test/api'
    $ApiKey = 'k'
    $JobId = 0
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $crawler 'LdapCrawler.Functions.ps1')
    . (Join-Path $crawler 'LdapCrawler.Transform.ps1')
    . (Join-Path $crawler 'LdapCrawler.Phases.ps1')
    . (Join-Path $crawler 'Test-LdapFixtures.ps1')

    function New-GuidBytes { param([string]$Guid) return ,([guid]$Guid).ToByteArray() }

    # A small directory: Ann (manager Bob), Bob, a computer, a gMSA; Domain Users
    # (primary group, RID 513), SHR-Finance owned by Ann, ROLE-Helpdesk nested in
    # Account Operators.
    $script:ids = @{
        ann = '10000000-0000-0000-0000-000000000001'; bob = '10000000-0000-0000-0000-000000000002'
        srv = '10000000-0000-0000-0000-000000000003'; gmsa = '10000000-0000-0000-0000-000000000004'
        du = '20000000-0000-0000-0000-000000000001'; shr = '20000000-0000-0000-0000-000000000002'
        role = '20000000-0000-0000-0000-000000000003'; ao = '20000000-0000-0000-0000-000000000004'
    }
    $script:userBags = @(
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.ann)); objectClass = @('user'); distinguishedName = 'CN=Ann,OU=Legal,DC=x'
            sAMAccountName = 'ann'; manager = 'cn=bob,ou=legal,dc=x'; primaryGroupID = '513'
            memberOf = @('CN=SHR-Finance,DC=x', 'CN=ROLE-Helpdesk,DC=x'); userAccountControl = '512' }),
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.bob)); objectClass = @('user'); distinguishedName = 'CN=Bob,OU=Legal,DC=x'
            sAMAccountName = 'bob'; primaryGroupID = '513'; userAccountControl = '514' })
    )
    $script:computerBags = @(
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.srv)); objectClass = @('user', 'computer'); distinguishedName = 'CN=SRV01,DC=x'; cn = 'SRV01' }),
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.gmsa)); objectClass = @('user', 'computer', 'msDS-GroupManagedServiceAccount'); distinguishedName = 'CN=gmsa-sql,DC=x'; cn = 'gmsa-sql'
            memberOf = @('CN=SHR-Finance,DC=x') })
    )
    $script:groupBags = @(
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.du)); objectSid = @(, (New-SidBytes 21, 1, 2, 3, 513)); cn = 'Domain Users'; distinguishedName = 'CN=Domain Users,DC=x'; groupType = '-2147483646' }),
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.shr)); objectSid = @(, (New-SidBytes 21, 1, 2, 3, 1200)); cn = 'SHR-Finance'; distinguishedName = 'CN=SHR-Finance,DC=x'; groupType = '-2147483644'; managedBy = 'CN=Ann,OU=Legal,DC=x' }),
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.role)); objectSid = @(, (New-SidBytes 21, 1, 2, 3, 1201)); cn = 'ROLE-Helpdesk'; distinguishedName = 'CN=ROLE-Helpdesk,DC=x'; groupType = '-2147483646'; memberOf = @('CN=Account Operators,DC=x') }),
        (New-Bag @{ objectGUID = @(, (New-GuidBytes $script:ids.ao)); objectSid = @(, (New-SidBytes 32, 548)); cn = 'Account Operators'; distinguishedName = 'CN=Account Operators,DC=x'; groupType = '-2147483643' })
    )

    function New-Settings {
        param([hashtable]$Sync = @{})
        $s = ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = 'dc01'; baseDn = 'DC=x' })
        foreach ($k in $Sync.Keys) { $s.sync[$k] = $Sync[$k] }
        return $s
    }
}

Describe 'ConvertTo-LdapSettings' {
    It 'defaults to LDAPS on 636, every object type, 500 per page' {
        $s = ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = ' dc01 '; baseDn = 'DC=x' })
        $s.security | Should -Be 'ldaps'
        $s.port | Should -Be 636
        $s.host | Should -Be 'dc01'
        $s.pageSize | Should -Be 500
        $s.timeout | Should -Be 120
        $s.requestedMode | Should -Be 'full'
        $s.sync.users | Should -BeTrue
        $s.sync.groupOwners | Should -BeTrue
    }

    It 'uses 389 for StartTLS and unencrypted, and an explicit port over both defaults' {
        (ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = 'h'; baseDn = 'b'; security = 'StartTLS' })).port | Should -Be 389
        (ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = 'h'; baseDn = 'b'; security = 'none' })).port | Should -Be 389
        (ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = 'h'; baseDn = 'b'; port = 3269 })).port | Should -Be 3269
    }

    It 'honours a switched-off object type and keeps the rest on' {
        $s = ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = 'h'; baseDn = 'b'; pageSize = 200; _syncMode = 'delta'
                selectedObjects = [pscustomobject]@{ computers = $false } })
        $s.sync.computers | Should -BeFalse
        $s.sync.users | Should -BeTrue
        $s.pageSize | Should -Be 200
        $s.requestedMode | Should -Be 'delta'
    }

    It 'refuses an unknown security mode' {
        { ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = 'h'; baseDn = 'b'; security = 'ssl' }) } | Should -Throw '*ldaps, starttls or none*'
    }

    It 'Resolve-LdapConfig reads the dispatcher file' {
        $path = Join-Path $TestDrive 'cfg.json'
        '{"host":"dc02","baseDn":"DC=y","security":"starttls"}' | Set-Content $path
        $s = Resolve-LdapConfig -ConfigPath $path
        $s.host | Should -Be 'dc02'
        $s.port | Should -Be 389
    }
}

Describe 'New-LdapCredential' {
    It 'builds a credential that hands the exact password to the bind' {
        $c = New-LdapCredential -Cfg ([pscustomobject]@{ username = ' reader@corp.local '; password = 'p@ss wörd' })
        $c.UserName | Should -Be 'reader@corp.local'
        $c.GetNetworkCredential().Password | Should -Be 'p@ss wörd'
        $c.Password.IsReadOnly() | Should -BeTrue
    }

    It 'refuses a missing username or password' {
        { New-LdapCredential -Cfg ([pscustomobject]@{ username = ''; password = 'x' }) } | Should -Throw '*username*'
        { New-LdapCredential -Cfg ([pscustomobject]@{ username = 'u' }) } | Should -Throw '*password*'
    }
}

Describe 'Get-LdapBindFailureMessage' {
    It 'points at the certificate name when an IP address was entered for LDAPS' {
        $m = Get-LdapBindFailureMessage -Settings @{ host = '10.1.2.3'; port = 636; security = 'ldaps' } -Message 'The LDAP server is unavailable.'
        $m | Should -BeLike 'Could not connect to 10.1.2.3:636 (The LDAP server is unavailable.)*'
        $m | Should -BeLike '*certificate is trusted*'
        $m | Should -BeLike '*10.1.2.3 is an IP address*'
    }
    It 'treats an IPv6 literal as an address too' {
        Get-LdapBindFailureMessage -Settings @{ host = 'fd00::5'; port = 636; security = 'starttls' } -Message 'The LDAP server is unavailable.' |
            Should -BeLike '*fd00::5 is an IP address*'
    }
    It 'leaves the name hint out for a DNS name' {
        $m = Get-LdapBindFailureMessage -Settings @{ host = 'dc01.corp.example'; port = 636; security = 'ldaps' } -Message 'The LDAP server is unavailable.'
        $m | Should -BeLike '*certificate is trusted*'
        $m | Should -Not -BeLike '*IP address*'
    }
    It 'mentions no certificate when the connection is unencrypted' {
        $m = Get-LdapBindFailureMessage -Settings @{ host = '10.1.2.3'; port = 389; security = 'none' } -Message 'The LDAP server is unavailable.'
        $m | Should -Be 'Could not connect to 10.1.2.3:389 (The LDAP server is unavailable.). Check that the host is reachable on that port.'
    }
    It 'passes other bind errors through with the address' {
        Get-LdapBindFailureMessage -Settings @{ host = '10.1.2.3'; port = 636; security = 'ldaps' } -Message 'The supplied credential is invalid.' |
            Should -Be 'Could not bind to 10.1.2.3:636: The supplied credential is invalid.'
    }
}

Describe 'TLS trust' {
    BeforeAll {
        # A throw-away CA and a server certificate it signed, plus an unrelated CA.
        function New-TestCa {
            param([string]$Name)
            $key = [System.Security.Cryptography.RSA]::Create(2048)
            $req = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new("CN=$Name", $key, 'SHA256', [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
            $req.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $false, 0, $true))
            return $req.CreateSelfSigned([DateTimeOffset]::UtcNow.AddDays(-1), [DateTimeOffset]::UtcNow.AddDays(30))
        }
        $script:ca = New-TestCa 'Test Root CA'
        $script:otherCa = New-TestCa 'Other Root CA'
        $leafKey = [System.Security.Cryptography.RSA]::Create(2048)
        $leafReq = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=dc01.corp.local', $leafKey, 'SHA256', [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $script:leaf = $leafReq.Create($script:ca, [DateTimeOffset]::UtcNow.AddDays(-1), [DateTimeOffset]::UtcNow.AddDays(10), [byte[]](1, 2, 3, 4))
        $script:pem = "-----BEGIN CERTIFICATE-----`n" + [Convert]::ToBase64String($script:ca.RawData, 'InsertLineBreaks') + "`n-----END CERTIFICATE-----`n"
    }

    It 'ConvertFrom-LdapPem reads every certificate in a bundle' {
        $other = "-----BEGIN CERTIFICATE-----`n" + [Convert]::ToBase64String($script:otherCa.RawData) + "`n-----END CERTIFICATE-----"
        $certs = ConvertFrom-LdapPem -Pem ($script:pem + $other)
        $certs.Count | Should -Be 2
        $certs[0].Subject | Should -Be 'CN=Test Root CA'
        $certs[1].Subject | Should -Be 'CN=Other Root CA'
    }

    It 'ConvertFrom-LdapPem refuses text without a certificate, and returns nothing for no text' {
        { ConvertFrom-LdapPem -Pem 'hello' } | Should -Throw '*no PEM certificate*'
        (ConvertFrom-LdapPem -Pem '').Count | Should -Be 0
    }

    It 'Test-LdapServerCertificate accepts a server certificate signed by the configured CA' {
        Test-LdapServerCertificate -Certificate $script:leaf -TrustedCas @($script:ca) | Should -BeTrue
    }

    It 'Test-LdapServerCertificate rejects it against an unrelated CA' {
        Test-LdapServerCertificate -Certificate $script:leaf -TrustedCas @($script:otherCa) | Should -BeFalse
    }

    Context 'Set-LdapOpenLdapTrust' {
        # The variables must reach the NATIVE environment (libldap's getenv), so the
        # trust function is checked against the setter that does that, not $env:.
        BeforeEach {
            $script:setVars = @{}
            Mock Set-LdapNativeEnvironment { $script:setVars[$Name] = $Value }
        }

        It 'writes the CA to a temp file and points OpenLDAP at it with verification demanded' {
            $path = Set-LdapOpenLdapTrust -CaPem $script:pem -SkipValidation $false
            try {
                $script:setVars['LDAPTLS_CACERT'] | Should -Be $path
                $script:setVars['LDAPTLS_REQCERT'] | Should -Be 'demand'
                (Get-Content $path -Raw) | Should -Be $script:pem
            }
            finally { Remove-Item $path -ErrorAction SilentlyContinue }
        }

        It 'switches verification off for skipCertificateValidation and writes no file' {
            Set-LdapOpenLdapTrust -CaPem $script:pem -SkipValidation $true | Should -BeNullOrEmpty
            $script:setVars['LDAPTLS_REQCERT'] | Should -Be 'never'
            $script:setVars.ContainsKey('LDAPTLS_CACERT') | Should -BeFalse
        }

        It 'leaves OpenLDAP on the system trust store when no CA is given' {
            Set-LdapOpenLdapTrust -CaPem '' -SkipValidation $false | Should -BeNullOrEmpty
            $script:setVars.Count | Should -Be 0
        }

        It 'refuses a CA that is not a certificate before touching the environment' {
            { Set-LdapOpenLdapTrust -CaPem 'junk' -SkipValidation $false } | Should -Throw
            $script:setVars.Count | Should -Be 0
        }
    }

    Context 'Set-LdapNativeEnvironment' {
        AfterEach { $env:IA_LDAP_TEST_VAR = $null }

        It 'sets the variable for PowerShell' {
            Set-LdapNativeEnvironment -Name IA_LDAP_TEST_VAR -Value 'one'
            $env:IA_LDAP_TEST_VAR | Should -Be 'one'
        }

        It 'sets it in the native environment, where libldap reads it' -Skip:$IsWindows {
            Set-LdapNativeEnvironment -Name IA_LDAP_TEST_VAR -Value 'native-two'
            [Runtime.InteropServices.Marshal]::PtrToStringAnsi([IaLdap.Native]::getenv('IA_LDAP_TEST_VAR')) | Should -Be 'native-two'
        }
    }
}

Describe 'Register-LdapSystem' {
    BeforeAll { Mock Update-CrawlerProgress { } }

    It 'registers an ActiveDirectory system keyed on the given tenant key and returns its id' {
        Mock Invoke-IngestAPI { @{ systemIds = @(42) } }
        Register-LdapSystem -TenantKey 'dc=x' -SystemName 'Corp AD' | Should -Be 42
        Should -Invoke Invoke-IngestAPI -Times 1 -Exactly -ParameterFilter {
            $Endpoint -eq 'ingest/systems' -and $Body.records[0].systemType -eq 'ActiveDirectory' -and
            $Body.records[0].tenantId -eq 'dc=x' -and $Body.records[0].displayName -eq 'Corp AD' -and $Body.syncMode -eq 'delta'
        }
    }

    It 'throws when the API returns no system id' {
        Mock Invoke-IngestAPI { @{} }
        { Register-LdapSystem -TenantKey 'dc=x' -SystemName 'n' } | Should -Throw '*system id*'
    }
}

Describe 'Send-LdapBatch' {
    It 'sends a full-sync batch scoped to the system, even when empty' {
        Mock Invoke-CrawlerIngestBatch { @{} }
        Send-LdapBatch -Endpoint 'ingest/resources' -SystemId 7 -Scope @{ resourceType = 'Group' } -Records @()
        Should -Invoke Invoke-CrawlerIngestBatch -Times 1 -Exactly -ParameterFilter {
            $Endpoint -eq 'ingest/resources' -and $SystemId -eq 7 -and $SyncMode -eq 'full' -and
            $Scope.resourceType -eq 'Group' -and $Records.Count -eq 0 -and -not $SkipWhenEmpty
        }
    }
}

Describe 'Connection helpers' {
    BeforeAll {
        function New-FakeConnection {
            $opts = [pscustomobject]@{ SecureSocketLayer = $false; StartedTls = $false; VerifyServerCertificate = $null }
            $opts | Add-Member -MemberType ScriptMethod -Name StartTransportLayerSecurity -Value { param($c) $this.StartedTls = $true }
            $conn = [pscustomobject]@{ SessionOptions = $opts; Disposed = $false; Bound = $false; Fail = $null }
            $conn | Add-Member -MemberType ScriptMethod -Name Dispose -Value { $this.Disposed = $true }
            $conn | Add-Member -MemberType ScriptMethod -Name Bind -Value { if ($this.Fail) { throw $this.Fail }; $this.Bound = $true }
            return $conn
        }
    }

    It 'Set-LdapTransportSecurity: LDAPS sets SSL, StartTLS starts TLS, none does neither' {
        $a = New-FakeConnection; Set-LdapTransportSecurity -Connection $a -Security 'ldaps'
        $a.SessionOptions.SecureSocketLayer | Should -BeTrue; $a.SessionOptions.StartedTls | Should -BeFalse
        $b = New-FakeConnection; Set-LdapTransportSecurity -Connection $b -Security 'starttls'
        $b.SessionOptions.SecureSocketLayer | Should -BeFalse; $b.SessionOptions.StartedTls | Should -BeTrue
        $c = New-FakeConnection; Set-LdapTransportSecurity -Connection $c -Security 'none' 6>$null
        $c.SessionOptions.SecureSocketLayer | Should -BeFalse; $c.SessionOptions.StartedTls | Should -BeFalse
    }

    It 'Invoke-LdapBind binds and keeps the connection open when the bind succeeds' {
        $conn = New-FakeConnection
        Invoke-LdapBind -Connection $conn -Settings @{ host = 'dc01'; port = 636; security = 'ldaps' }
        $conn.Bound | Should -BeTrue
        $conn.Disposed | Should -BeFalse
    }

    It 'Invoke-LdapBind disposes, removes the CA file and throws the actionable message on a failed bind' {
        $conn = New-FakeConnection
        $conn.Fail = 'The LDAP server is unavailable.'
        $ca = New-TemporaryFile
        { Invoke-LdapBind -Connection $conn -Settings @{ host = 'dc01'; port = 636; security = 'ldaps' } -CaFile $ca.FullName } |
            Should -Throw 'Could not connect to dc01:636 (The LDAP server is unavailable.)*certificate is trusted*'
        $conn.Disposed | Should -BeTrue
        Test-Path $ca.FullName | Should -BeFalse
    }

    It 'Set-LdapWindowsCertificateCheck leaves the OS check alone without a CA or skip, and accepts anything with skip' {
        $none = New-FakeConnection
        Set-LdapWindowsCertificateCheck -Connection $none -CaPem '' -SkipValidation $false
        $none.SessionOptions.VerifyServerCertificate | Should -BeNullOrEmpty
        $skip = New-FakeConnection
        Set-LdapWindowsCertificateCheck -Connection $skip -CaPem '' -SkipValidation $true
        (& $skip.SessionOptions.VerifyServerCertificate $null $null) | Should -BeTrue
    }
}

Describe 'Settings helpers' {
    It 'Get-LdapSecurityMode defaults to ldaps, lower-cases, and refuses anything else' {
        Get-LdapSecurityMode $null | Should -Be 'ldaps'
        Get-LdapSecurityMode 'StartTLS' | Should -Be 'starttls'
        { Get-LdapSecurityMode 'ssl' } | Should -Throw "*'ssl'*"
    }
    It 'Get-LdapIntSetting uses the default for unset and 0, and the value otherwise' {
        Get-LdapIntSetting $null 500 | Should -Be 500
        Get-LdapIntSetting 0 500 | Should -Be 500
        Get-LdapIntSetting '250' 500 | Should -Be 250
    }
    It 'Get-LdapObjectSelection reads every kind unless the selection says false' {
        $all = Get-LdapObjectSelection $null
        @($all.Values | Where-Object { -not $_ }).Count | Should -Be 0
        $s = Get-LdapObjectSelection ([pscustomobject]@{ computers = $false; groupOwners = $null })
        $s.computers | Should -BeFalse
        $s.groupOwners | Should -BeTrue
        $s.users | Should -BeTrue
    }
}

Describe 'Build-LdapModel' {
    It 'resolves managers, primary groups, nesting and owners across the read objects' {
        $m = Build-LdapModel -PrincipalBags ($script:userBags + $script:computerBags) -GroupBags $script:groupBags
        $m.principals.Count | Should -Be 4
        ($m.principals | Where-Object id -eq $script:ids.ann).managerId | Should -Be $script:ids.bob
        $m.principalTypeById[$script:ids.gmsa] | Should -Be 'ManagedIdentity'
        $m.principalTypeById[$script:ids.srv] | Should -Be 'MachineAccount'
        $m.groupIdByRid[[int64]513] | Should -Be $script:ids.du
        $m.groupIdByDn['cn=shr-finance,dc=x'] | Should -Be $script:ids.shr
        $m.owned.Count | Should -Be 1
        $m.owned[0].id | Should -Be $script:ids.shr
        @($m.members | Where-Object kind -eq 'group').Count | Should -Be 4
    }

    It 'skips bags without an objectGUID' {
        $m = Build-LdapModel -PrincipalBags @((New-Bag @{ cn = 'ghost' })) -GroupBags @((New-Bag @{ cn = 'ghost group' }))
        $m.principals.Count | Should -Be 0
        $m.groups.Count | Should -Be 0
    }
}

Describe 'Get-LdapPrincipalBuckets' {
    It 'owns User for users and both machine types for computers' {
        $users = Get-LdapPrincipalBuckets -Sync @{ users = $true; computers = $false }
        $users | Should -Be @('User')
        $machines = Get-LdapPrincipalBuckets -Sync @{ users = $false; computers = $true }
        $machines | Should -Be @('MachineAccount', 'ManagedIdentity')
        (Get-LdapPrincipalBuckets -Sync @{ users = $false; computers = $false }).Count | Should -Be 0
    }
}

Describe 'Read-LdapObjects' {
    It 'collects every page the search hands back' {
        Mock Invoke-LdapSearchStream { & $OnPage @(@{ a = 1 }, @{ a = 2 }); & $OnPage @(@{ a = 3 }); 3 }
        $bags = Read-LdapObjects -Connection 'c' -Settings (New-Settings) -Filter '(x)' -Attributes @('cn') -Label 'things'
        $bags.Count | Should -Be 3
        $bags[2].a | Should -Be 3
    }
}

Describe 'Invoke-LdapSyncPhases' {
    BeforeAll {
        Mock Update-CrawlerProgress { }
        Mock Invoke-LdapSearchStream {
            $pages = switch ($Filter) {
                '(&(objectCategory=person)(objectClass=user))' { $script:userBags }
                '(objectClass=computer)' { $script:computerBags }
                '(objectClass=group)' { $script:groupBags }
            }
            & $OnPage @($pages)
            return @($pages).Count
        }
    }

    BeforeEach {
        $script:sent = [System.Collections.Generic.List[object]]::new()
        Mock Send-LdapBatch { $script:sent.Add(@{ endpoint = $Endpoint; scope = $Scope; records = @($Records) }) }
    }

    It 'sends every scope once with the shaped records' {
        Invoke-LdapSyncPhases -SystemId 5 -Connection 'c' -Settings (New-Settings) | Out-Null
        $keys = @($script:sent | ForEach-Object { "$($_.endpoint)|$(@($_.scope.Values) -join ',')" })
        $keys | Should -Be @(
            'ingest/principals|User', 'ingest/principals|MachineAccount', 'ingest/principals|ManagedIdentity',
            'ingest/resources|Group',
            'ingest/resource-assignments|Group', 'ingest/resource-relationships|Contains',
            'ingest/resources|GroupOwnership', 'ingest/resource-relationships|HasOwnership', 'ingest/resource-assignments|GroupOwnership')

        $assign = ($script:sent | Where-Object { $_.endpoint -eq 'ingest/resource-assignments' -and $_.scope.resourceType -eq 'Group' }).records
        # Ann and Bob in Domain Users (primary group), Ann + gMSA in SHR-Finance, Ann in ROLE-Helpdesk,
        # and Ann indirectly in Account Operators through ROLE-Helpdesk.
        @($assign | Where-Object { $_.resourceId -eq $script:ids.du }).Count | Should -Be 2
        @($assign | Where-Object { $_.resourceId -eq $script:ids.shr }).Count | Should -Be 2
        $indirect = @($assign | Where-Object assignmentType -eq 'Indirect')
        $indirect.Count | Should -Be 1
        $indirect[0].resourceId | Should -Be $script:ids.ao
        $indirect[0].principalId | Should -Be $script:ids.ann
        ($script:sent | Where-Object { $_.scope.relationshipType -eq 'Contains' }).records[0].parentResourceId | Should -Be $script:ids.ao
        ($script:sent | Where-Object { $_.scope.resourceType -eq 'GroupOwnership' -and $_.endpoint -eq 'ingest/resource-assignments' }).records[0].principalId | Should -Be $script:ids.ann
        ($script:sent | Where-Object { $_.scope.principalType -eq 'User' }).records.Count | Should -Be 2
    }

    It 'never sends a principal scope whose objects it did not read' {
        Invoke-LdapSyncPhases -SystemId 5 -Connection 'c' -Settings (New-Settings -Sync @{ computers = $false }) | Out-Null
        @($script:sent | Where-Object { $_.scope.principalType -in 'MachineAccount', 'ManagedIdentity' }).Count | Should -Be 0
        Should -Invoke Invoke-LdapSearchStream -Times 0 -Exactly -Scope It -ParameterFilter { $Filter -eq '(objectClass=computer)' }
    }

    It 'skips memberships and owners, and sends no group scope, when groups are not read' {
        Invoke-LdapSyncPhases -SystemId 5 -Connection 'c' -Settings (New-Settings -Sync @{ groups = $false }) | Out-Null
        @($script:sent | Where-Object { $_.endpoint -ne 'ingest/principals' }).Count | Should -Be 0
    }

    It 'skips memberships and owners when no accounts are read' {
        Invoke-LdapSyncPhases -SystemId 5 -Connection 'c' -Settings (New-Settings -Sync @{ users = $false; computers = $false }) | Out-Null
        @($script:sent | ForEach-Object endpoint) | Should -Be @('ingest/resources')
    }

    It 'honours groupMembers and groupOwners being switched off on their own' {
        Invoke-LdapSyncPhases -SystemId 5 -Connection 'c' -Settings (New-Settings -Sync @{ groupMembers = $false }) | Out-Null
        @($script:sent | Where-Object { $_.scope.relationshipType -eq 'Contains' }).Count | Should -Be 0
        @($script:sent | Where-Object { $_.scope.resourceType -eq 'GroupOwnership' }).Count | Should -Be 2
        @($script:sent | Where-Object { $_.scope.relationshipType -eq 'HasOwnership' }).Count | Should -Be 1
        $script:sent.Clear()
        Invoke-LdapSyncPhases -SystemId 5 -Connection 'c' -Settings (New-Settings -Sync @{ groupOwners = $false }) | Out-Null
        @($script:sent | Where-Object { $_.scope.resourceType -eq 'GroupOwnership' }).Count | Should -Be 0
        @($script:sent | Where-Object { $_.scope.relationshipType -eq 'Contains' }).Count | Should -Be 1
    }

    It 'lets a failed read stop the run before anything is sent' {
        Mock Invoke-LdapSearchStream { throw 'LDAP server unavailable' } -ParameterFilter { $Filter -eq '(objectClass=group)' }
        { Invoke-LdapSyncPhases -SystemId 5 -Connection 'c' -Settings (New-Settings) } | Should -Throw '*unavailable*'
        $script:sent.Count | Should -Be 0
    }
}

Describe 'Complete-LdapRun' {
    It 'refreshes views and reports completion' {
        Mock Update-CrawlerProgress { }
        Mock Invoke-IngestAPI { @{} }
        Complete-LdapRun
        Should -Invoke Invoke-IngestAPI -Times 1 -Exactly -ParameterFilter { $Endpoint -eq 'ingest/refresh-views' }
        Should -Invoke Update-CrawlerProgress -Times 1 -Exactly -ParameterFilter { $Pct -eq 100 }
    }

    It 'treats a failed view refresh as non-critical' {
        Mock Update-CrawlerProgress { }
        Mock Invoke-IngestAPI { throw 'boom' }
        { Complete-LdapRun } | Should -Not -Throw
    }
}
