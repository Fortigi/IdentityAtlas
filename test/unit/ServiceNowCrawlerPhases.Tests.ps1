#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/servicenow/ServiceNowCrawler.Functions.ps1 and
    ServiceNowCrawler.Phases.ps1.

.DESCRIPTION
    Only the wires are mocked: Invoke-RestMethod (the instance), Read-ServiceNowTable
    (a page reader over it), Send-ServiceNowBatch / Invoke-IngestAPI (Identity Atlas).
    The orchestration tests assert WHICH scopes are sent for a selection, because a
    full-sync batch for a scope the run did not read would delete it.

.USAGE
    Invoke-Pester -Path test/unit/ServiceNowCrawlerPhases.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $crawler = Join-Path $script:repoRoot 'tools' 'crawlers' 'servicenow'
    $ApiBaseUrl = 'http://test/api'
    $ApiKey = 'k'
    $JobId = 0
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $crawler 'ServiceNowCrawler.Functions.ps1')
    . (Join-Path $crawler 'ServiceNowCrawler.Transform.ps1')
    . (Join-Path $crawler 'ServiceNowCrawler.Phases.ps1')

    function New-Sync {
        param([string[]]$Off = @())
        $s = Get-ServiceNowObjectSelection -Selected $null
        foreach ($k in $Off) { $s[$k] = $false }
        return $s
    }

    function New-HttpError {
        param([int]$Status)
        $resp = [System.Net.Http.HttpResponseMessage]::new([System.Net.HttpStatusCode]$Status)
        return [Microsoft.PowerShell.Commands.HttpResponseException]::new("HTTP $Status", $resp)
    }
}

Describe 'Settings' {
    It 'turns a bare instance name into its https URL and strips paths' {
        Get-ServiceNowBaseUrl 'dev12345' | Should -Be 'https://dev12345.service-now.com'
        Get-ServiceNowBaseUrl 'https://acme.service-now.com/now/nav/ui/' | Should -Be 'https://acme.service-now.com'
        Get-ServiceNowBaseUrl 'acme.example.org' | Should -Be 'https://acme.example.org'
        { Get-ServiceNowBaseUrl '  ' } | Should -Throw '*baseUrl is required*'
    }

    It 'defaults the anchor field when it is not configured, and keeps an explicit blank as "no linking"' {
        (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1' })).anchorField | Should -Be 'u_entra_object_id'
        (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1'; entraAnchorField = '' })).anchorField | Should -Be ''
        (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1'; entraAnchorField = 'u_aad_id' })).anchorField | Should -Be 'u_aad_id'
        { ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1'; entraAnchorField = 'u_x^ORactive=false' }) } | Should -Throw '*field name*'
    }

    It 'clamps the page size, rejects an unknown auth method and reads the sync mode' {
        (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1'; pageSize = 20 })).pageSize | Should -Be 100
        (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1'; pageSize = 50000 })).pageSize | Should -Be 10000
        (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1'; _syncMode = 'delta' })).requestedMode | Should -Be 'delta'
        { ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'dev1'; authMethod = 'NTLM' }) } | Should -Throw '*authMethod*'
    }

    It 'treats a missing object toggle as on and an explicit false as off' {
        $s = Get-ServiceNowObjectSelection -Selected ([pscustomobject]@{ roles = $false })
        $s.roles | Should -BeFalse
        $s.users | Should -BeTrue
        $s.entraLinks | Should -BeTrue
    }
}

Describe 'Connection' {
    It 'builds a basic-auth header and refuses a private instance without the opt-in' {
        $s = ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'https://acme.service-now.com'; username = 'u'; password = 'p:w' })
        Mock Assert-FGPublicUrl {}
        $session = Connect-ServiceNowInstance -Settings $s
        $session.headers.Authorization | Should -Be ('Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('u:p:w')))
        $session.baseUrl | Should -Be 'https://acme.service-now.com'
    }

    It 'gets an OAuth2 client-credentials token from oauth_token.do' {
        $s = ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'acme'; authMethod = 'OAuth2CC'; clientId = 'cid'; clientSecret = 'sec' })
        Mock Assert-FGPublicUrl {}
        Mock Invoke-RestMethod { [pscustomobject]@{ access_token = 'tok' } }
        (Connect-ServiceNowInstance -Settings $s).headers.Authorization | Should -Be 'Bearer tok'
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly -ParameterFilter { $Uri -eq 'https://acme.service-now.com/oauth_token.do' -and $Body.grant_type -eq 'client_credentials' -and $Body.client_secret -eq 'sec' }
    }

    It 'fails clearly without credentials' {
        Mock Assert-FGPublicUrl {}
        { Connect-ServiceNowInstance -Settings (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'acme'; username = 'u' })) } | Should -Throw '*username and password*'
        { Connect-ServiceNowInstance -Settings (ConvertTo-ServiceNowSettings -Cfg ([pscustomobject]@{ baseUrl = 'acme'; authMethod = 'OAuth2CC'; clientId = 'c' })) } | Should -Throw '*clientId and clientSecret*'
    }

    It 'explains a 401 as the Brazil basic-auth restriction and a 403 as missing read rights' {
        Get-ServiceNowFailureMessage -Status 401 -Path '/api/now/table/sys_user' | Should -BeLike '*snc_basic_auth_api_access*'
        Get-ServiceNowFailureMessage -Status 403 -Path '/x' | Should -BeLike '*read access*'
        Get-ServiceNowFailureMessage -Status 418 -Path '/x' | Should -Be 'HTTP 418 on /x'
    }

    It 'retries only rate limits and transient server errors' {
        Test-ServiceNowRetryable 429 | Should -BeTrue
        Test-ServiceNowRetryable 503 | Should -BeTrue
        Test-ServiceNowRetryable 500 | Should -BeTrue
        Test-ServiceNowRetryable 505 | Should -BeFalse
        Test-ServiceNowRetryable 401 | Should -BeFalse
        Test-ServiceNowRetryable 0 | Should -BeFalse
    }
}

Describe 'Invoke-ServiceNowRequest' {
    BeforeEach {
        $script:session = @{ baseUrl = 'https://acme.service-now.com'; headers = @{} }
        Mock Start-Sleep {}
    }

    It 'retries a 429 with doubling back-off and returns the eventual answer' {
        $script:calls = 0
        Mock Invoke-RestMethod { $script:calls++; if ($script:calls -lt 3) { throw (New-HttpError 429) }; [pscustomobject]@{ result = @(1) } }
        (Invoke-ServiceNowRequest -Session $session -Path '/api/now/table/sys_user' -BaseDelaySeconds 3).result | Should -Be @(1)
        $script:calls | Should -Be 3
        Should -Invoke Start-Sleep -Times 1 -Exactly -ParameterFilter { $Seconds -eq 3 }
        Should -Invoke Start-Sleep -Times 1 -Exactly -ParameterFilter { $Seconds -eq 6 }
    }

    It 'gives up after the last attempt with the status message' {
        Mock Invoke-RestMethod { throw (New-HttpError 503) }
        { Invoke-ServiceNowRequest -Session $session -Path '/api/now/table/sys_user?sysparm_limit=1' -MaxAttempts 2 } | Should -Throw 'HTTP 503 on /api/now/table/sys_user'
        Should -Invoke Invoke-RestMethod -Times 2 -Exactly
    }

    It 'does not retry a 401 and says why' {
        Mock Invoke-RestMethod { throw (New-HttpError 401) }
        { Invoke-ServiceNowRequest -Session $session -Path '/api/now/table/sys_user' } | Should -Throw '*snc_basic_auth_api_access*'
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly
    }
}

Describe 'Paging' {
    It 'orders by sys_id after the query and asks for plain reference values' {
        $p = Get-ServiceNowTablePath -Table 'sys_user_has_role' -Fields @('user', 'role') -Query 'state=active' -Limit 500 -Offset 1000
        $p | Should -BeLike '/api/now/table/sys_user_has_role?sysparm_query=state%3Dactive%5EORDERBYsys_id&*'
        $p | Should -BeLike '*sysparm_fields=user%2Crole*'
        $p | Should -BeLike '*sysparm_limit=500&sysparm_offset=1000&sysparm_exclude_reference_link=true&sysparm_display_value=false*'
    }

    It 'reads pages until a short page and moves the offset by the page size' {
        $script:offsets = [System.Collections.Generic.List[int]]::new()
        Mock Invoke-ServiceNowRequest {
            $o = [int]([regex]::Match($Path, 'sysparm_offset=(\d+)').Groups[1].Value)
            $script:offsets.Add($o)
            $n = if ($o -lt 200) { 100 } else { 7 }
            [pscustomobject]@{ result = @(1..$n | ForEach-Object { [pscustomobject]@{ sys_id = "$o-$_" } }) }
        }
        $rows = Read-ServiceNowTable -Session @{} -Table 'sys_user' -Fields @('sys_id') -PageSize 100
        $rows.Count | Should -Be 207
        @($script:offsets) | Should -Be @(0, 100, 200)
    }
}

Describe 'Get-ServiceNowEntraPresence' {
    It 'asks in chunks for the tenant and gathers what is present' {
        $script:bodies = [System.Collections.Generic.List[object]]::new()
        Mock Invoke-IngestAPI { $script:bodies.Add($Body); [pscustomobject]@{ crawlerDataAvailable = $true; present = @($Body.ids[0]) } }
        $p = Get-ServiceNowEntraPresence -TenantId 'tid' -ObjectIds @('a', 'b', 'c', 'd', 'e') -ChunkSize 2
        @($p) | Should -Be @('a', 'c', 'e')
        $script:bodies.Count | Should -Be 3
        $script:bodies[0].tenantId | Should -Be 'tid'
        @($script:bodies[2].ids) | Should -Be @('e')
        Should -Invoke Invoke-IngestAPI -ParameterFilter { $Endpoint -eq 'ingest/principals-presence' }
    }

    It 'returns $null when Identity Atlas has no Entra data for the tenant' {
        Mock Invoke-IngestAPI { [pscustomobject]@{ crawlerDataAvailable = $false; present = @() } }
        Get-ServiceNowEntraPresence -TenantId 'tid' -ObjectIds @('a') | Should -BeNullOrEmpty
    }
}

Describe 'Register-ServiceNowSystem' {
    It 'registers the instance under its host, never under a tenant id, and returns the id' {
        Mock Update-CrawlerProgress {}
        Mock Invoke-IngestAPI { [pscustomobject]@{ systemIds = @(42) } }
        Register-ServiceNowSystem -BaseUrl 'https://Acme.service-now.com' -SystemName 'ServiceNow prod' | Should -Be 42
        Should -Invoke Invoke-IngestAPI -Times 1 -Exactly -ParameterFilter {
            $r = @($Body.records)[0]
            $Endpoint -eq 'ingest/systems' -and $r.systemType -eq 'ServiceNow' -and $r.tenantId -eq 'acme.service-now.com' -and $r.displayName -eq 'ServiceNow prod'
        }
    }

    It 'throws when no system id comes back' {
        Mock Update-CrawlerProgress {}
        Mock Invoke-IngestAPI { [pscustomobject]@{} }
        { Register-ServiceNowSystem -BaseUrl 'https://acme.service-now.com' -SystemName 'x' } | Should -Throw '*system id*'
    }
}

Describe 'Read-ServiceNowData' {
    BeforeEach {
        Mock Update-CrawlerProgress {}
        Mock Read-ServiceNowTable { , @([pscustomobject]@{ sys_id = $Table }) }
    }

    It 'reads every table when everything is selected and asks for the anchor field on users' {
        $d = Read-ServiceNowData -Session @{} -Settings @{ sync = (New-Sync); pageSize = 100; anchorField = 'u_aad' }
        $d.userRoles[0].sys_id | Should -Be 'sys_user_has_role'
        $d.roleContains[0].sys_id | Should -Be 'sys_user_role_contains'
        Should -Invoke Read-ServiceNowTable -Times 7 -Exactly
        Should -Invoke Read-ServiceNowTable -Times 1 -Exactly -ParameterFilter { $Table -eq 'sys_user' -and $Fields -contains 'u_aad' }
    }

    It 'does not read memberships or role grants when one side is not read' {
        $d = Read-ServiceNowData -Session @{} -Settings @{ sync = (New-Sync -Off 'roles'); pageSize = 100; anchorField = '' }
        @($d.userRoles).Count | Should -Be 0
        @($d.groupRoles).Count | Should -Be 0
        Should -Invoke Read-ServiceNowTable -Times 0 -Exactly -ParameterFilter { $Table -in 'sys_user_role', 'sys_user_has_role', 'sys_group_has_role', 'sys_user_role_contains' }
        Should -Invoke Read-ServiceNowTable -Times 1 -Exactly -ParameterFilter { $Table -eq 'sys_user_grmember' }
        Should -Invoke Read-ServiceNowTable -Times 1 -Exactly -ParameterFilter { $Table -eq 'sys_user' -and $Fields -notcontains '' }
    }
}

Describe 'Send-ServiceNowModel' {
    BeforeAll {
        $script:model = @{
            principals = @(@{ externalId = 'u' }); groups = @(@{ externalId = 'g' }); roles = @(@{ externalId = 'r' })
            members = @{ assignments = @(@{ x = 1 }) }
            roleGrants = @{ assignments = @(@{ assignmentType = 'Direct' }, @{ assignmentType = 'Indirect' }) }
            relationships = @{ grants = @(@{ a = 1 }); contains = @() }
            ownership = @{ resources = @(@{}); relationships = @(@{}); assignments = @(@{}) }
        }
    }
    BeforeEach {
        Mock Update-CrawlerProgress {}
        $script:sent = [System.Collections.Generic.List[string]]::new()
        Mock Send-ServiceNowBatch { $script:sent.Add("$Endpoint $(@($Scope.Values)[0])") }
    }

    It 'sends every scope once when everything was read' {
        Send-ServiceNowModel -SystemId 7 -Model $model -Sync (New-Sync)
        @($script:sent | Sort-Object) | Should -Be @(
            'ingest/principals User',
            'ingest/resource-assignments Group', 'ingest/resource-assignments GroupOwnership', 'ingest/resource-assignments ServiceNowRole',
            'ingest/resource-relationships Contains', 'ingest/resource-relationships GrantsAccessTo', 'ingest/resource-relationships HasOwnership',
            'ingest/resources Group', 'ingest/resources GroupOwnership', 'ingest/resources ServiceNowRole'
        )
        Should -Invoke Send-ServiceNowBatch -ParameterFilter { $SystemId -eq 7 } -Times 10 -Exactly
    }

    It 'without roles it sends no role, role-grant or role-link scope (they would be emptied)' {
        Send-ServiceNowModel -SystemId 7 -Model $model -Sync (New-Sync -Off 'roles')
        $script:sent | Should -Not -Contain 'ingest/resources ServiceNowRole'
        $script:sent | Should -Not -Contain 'ingest/resource-assignments ServiceNowRole'
        $script:sent | Should -Not -Contain 'ingest/resource-relationships GrantsAccessTo'
        $script:sent | Should -Contain 'ingest/resource-assignments Group'
    }

    It 'without users it sends no account, membership or ownership scope' {
        Send-ServiceNowModel -SystemId 7 -Model $model -Sync (New-Sync -Off 'users')
        @($script:sent | Where-Object { $_ -match 'principals|assignments' }) | Should -BeNullOrEmpty
        $script:sent | Should -Contain 'ingest/resources Group'
        $script:sent | Should -Contain 'ingest/resources ServiceNowRole'
    }
}

Describe 'Send-ServiceNowEntraLinks' {
    BeforeAll {
        $script:model = @{ principals = @(
            @{ externalId = 'u1'; extendedAttributes = @{ entraObjectId = 'aaaaaaaa-0000-0000-0000-000000000001' } },
            @{ externalId = 'u2'; extendedAttributes = @{ entraObjectId = 'aaaaaaaa-0000-0000-0000-000000000002' } },
            @{ externalId = 'u3'; extendedAttributes = @{} }
        ) }
    }
    BeforeEach { Mock Send-ServiceNowBatch {} }

    It 'skips without anchor field or tenant, so an earlier run''s links are not wiped' {
        Mock Get-ServiceNowEntraPresence { throw 'must not be called' }
        Send-ServiceNowEntraLinks -SystemId 7 -Model $model -Settings @{ anchorField = 'u_x'; entraTenantId = '' }
        Send-ServiceNowEntraLinks -SystemId 7 -Model $model -Settings @{ anchorField = ''; entraTenantId = 't' }
        Should -Invoke Send-ServiceNowBatch -Times 0 -Exactly
    }

    It 'skips when Identity Atlas has no Entra data for the tenant yet' {
        Mock Get-ServiceNowEntraPresence { $null }
        Send-ServiceNowEntraLinks -SystemId 7 -Model $model -Settings @{ anchorField = 'u_x'; entraTenantId = 't' }
        Should -Invoke Send-ServiceNowBatch -Times 0 -Exactly
    }

    It 'asks once for the distinct object ids and sends a SyncedFrom batch with only the present ones' {
        Mock Get-ServiceNowEntraPresence { , @('aaaaaaaa-0000-0000-0000-000000000002') }
        Send-ServiceNowEntraLinks -SystemId 7 -Model $model -Settings @{ anchorField = 'u_x'; entraTenantId = 't' }
        Should -Invoke Get-ServiceNowEntraPresence -Times 1 -Exactly -ParameterFilter { $TenantId -eq 't' -and @($ObjectIds).Count -eq 2 }
        Should -Invoke Send-ServiceNowBatch -Times 1 -Exactly -ParameterFilter {
            $Endpoint -eq 'ingest/principal-relationships' -and $Scope.relationshipType -eq 'SyncedFrom' -and @($Records).Count -eq 1 -and @($Records)[0].principalExternalId -eq 'u2'
        }
    }

    It 'with groups read, links provisioned groups too, in their own SyncedFrom batch' {
        $withGroups = @{ principals = $model.principals; groups = @(
                @{ externalId = 'g1'; extendedAttributes = @{ entraObjectId = 'bbbbbbbb-0000-0000-0000-000000000001' } },
                @{ externalId = 'g2'; extendedAttributes = @{} }
            ) }
        Mock Get-ServiceNowEntraPresence { , @('aaaaaaaa-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000001') }
        Send-ServiceNowEntraLinks -SystemId 7 -Model $withGroups -Settings @{ anchorField = 'u_x'; entraTenantId = 't'; sync = @{ users = $true; groups = $true } }
        Should -Invoke Get-ServiceNowEntraPresence -Times 1 -Exactly -ParameterFilter { @($ObjectIds).Count -eq 1 -and @($ObjectIds)[0] -eq 'bbbbbbbb-0000-0000-0000-000000000001' }
        Should -Invoke Send-ServiceNowBatch -Times 1 -Exactly -ParameterFilter {
            $Endpoint -eq 'ingest/resource-relationships' -and $Scope.relationshipType -eq 'SyncedFrom' -and @($Records).Count -eq 1 -and @($Records)[0].childExternalId -eq 'g1' -and @($Records)[0].parentResourceId -eq 'bbbbbbbb-0000-0000-0000-000000000001'
        }
        Should -Invoke Send-ServiceNowBatch -Times 1 -Exactly -ParameterFilter { $Endpoint -eq 'ingest/principal-relationships' }
    }

    It 'groups only: no account links, so the accounts scope is not wiped' {
        Mock Get-ServiceNowEntraPresence { , @() }
        Send-ServiceNowEntraLinks -SystemId 7 -Model @{ principals = @(); groups = @() } -Settings @{ anchorField = 'u_x'; entraTenantId = 't'; sync = @{ users = $false; groups = $true } }
        Should -Invoke Send-ServiceNowBatch -Times 0 -Exactly -ParameterFilter { $Endpoint -eq 'ingest/principal-relationships' }
        Should -Invoke Send-ServiceNowBatch -Times 1 -Exactly -ParameterFilter { $Endpoint -eq 'ingest/resource-relationships' }
    }
}

Describe 'Hidden roles' {
    BeforeAll {
        $script:hid = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
        $script:usr = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
    }

    It 'reads a hidden role''s name from the display value of one referencing row' {
        Mock Invoke-ServiceNowRequest { [pscustomobject]@{ result = @([pscustomobject]@{ role = [pscustomobject]@{ display_value = 'admin'; value = $hid } }) } }
        Read-ServiceNowReferenceName -Session @{} -Table 'sys_user_has_role' -Field 'role' -SysId $hid | Should -Be 'admin'
        Should -Invoke Invoke-ServiceNowRequest -Times 1 -Exactly -ParameterFilter {
            $Path -like "/api/now/table/sys_user_has_role?sysparm_query=role%3D$hid&*" -and $Path -like '*sysparm_display_value=all*' -and $Path -like '*sysparm_limit=1*'
        }
    }

    It 'gives $null when no row comes back' {
        Mock Invoke-ServiceNowRequest { [pscustomobject]@{ result = @() } }
        Read-ServiceNowReferenceName -Session @{} -Table 't' -Field 'role' -SysId $hid | Should -BeNullOrEmpty
    }

    It 'keeps grants on a hidden role instead of dropping them' {
        Mock Read-ServiceNowReferenceName { 'admin' }
        $data = @{
            users = @([pscustomobject]@{ sys_id = $usr; user_name = 'jan'; active = 'true'; locked_out = 'false' })
            groups = @(); roles = @(); members = @(); groupRoles = @(); roleContains = @()
            userRoles = @([pscustomobject]@{ sys_id = 'ffffffffffffffffffffffffffffffff'; user = $usr; role = $hid; inherited = 'true'; state = 'active' })
        }
        $data.hiddenRoles = Read-ServiceNowHiddenRoles -Session @{} -Data $data
        Should -Invoke Read-ServiceNowReferenceName -Times 1 -Exactly -ParameterFilter { $SysId -eq $hid -and $Table -eq 'sys_user_has_role' }
        $m = Build-ServiceNowModel -Data $data
        @($m.roles).Count | Should -Be 1
        $m.roles[0].displayName | Should -Be 'admin'
        @($m.roleGrants.assignments).Count | Should -Be 1
        $m.roleGrants.assignments[0].assignmentType | Should -Be 'Indirect'
        $m.roleGrants.assignments[0].resourceExternalId | Should -Be $hid
    }

    It 'makes no lookups when every role was readable' {
        Mock Read-ServiceNowReferenceName { throw 'must not be called' }
        @(Read-ServiceNowHiddenRoles -Session @{} -Data @{ roles = @([pscustomobject]@{ sys_id = $hid }); userRoles = @([pscustomobject]@{ role = $hid }); groupRoles = @(); roleContains = @() }).Count | Should -Be 0
    }
}
