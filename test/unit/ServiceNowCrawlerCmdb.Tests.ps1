#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/servicenow/ServiceNowCrawler.Cmdb.ps1 — CMDB business
    applications as LogicalApplication contexts.

.USAGE
    Invoke-Pester -Path test/unit/ServiceNowCrawlerCmdb.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $crawler = Join-Path $script:repoRoot 'tools' 'crawlers' 'servicenow'
    $ApiBaseUrl = 'http://test/api'
    $ApiKey = 'k'
    $JobId = 0
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Get-IngestDeterministicId.ps1')
    foreach ($part in 'Functions', 'Transform', 'Phases', 'Cmdb') { . (Join-Path $crawler "ServiceNowCrawler.$part.ps1") }

    # A display_value=all field.
    function F { param($Value, $Label) [pscustomobject]@{ value = $Value; display_value = $(if ($null -ne $Label) { $Label } else { $Value }) } }

    $script:AppId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    $script:OWNER = '11111111111111111111111111111111'
    $script:ITOWNER = '22222222222222222222222222222222'
    $script:SUPPORT = '33333333333333333333333333333333'
    $script:appRow = [pscustomobject]@{
        sys_id = (F $AppId); name = (F 'Personio'); short_description = (F 'HR system of record')
        owned_by = (F $OWNER 'Pieter Mulder'); it_application_owner = (F $ITOWNER 'Matthew Patel')
        application_manager = (F $ITOWNER 'Matthew Patel'); managed_by = (F $SUPPORT 'Joshua Scott')
        support_group = (F '44444444444444444444444444444444' 'Application Management HR')
        emergency_tier = (F 'mission_critical' 'Mission critical'); data_classification = (F 'highly_sensitive' 'Highly Sensitive')
        install_date = (F '2024-01-08 08:00:00' '2024-01-08 00:00:00'); contract_end_date = (F '2027-12-31')
        active_user_count = (F '1475' '1,475'); cost = (F '98000' '98,000'); url = (F 'https://iidemos.personio.de')
        number = (F 'APM0001003'); vendor = (F '' ''); comments = (F ('x' * 5000))
    }
}

Describe 'Field values' {
    It 'takes the value from a display_value=all field, and a plain string as is' {
        Get-ServiceNowFieldValue $appRow 'emergency_tier' | Should -Be 'mission_critical'
        Get-ServiceNowFieldLabel $appRow 'emergency_tier' | Should -Be 'Mission critical'
        Get-ServiceNowFieldValue ([pscustomobject]@{ a = ' x ' }) 'a' | Should -Be 'x'
        Get-ServiceNowFieldLabel $appRow 'missing' | Should -BeNullOrEmpty
    }

    It 'keeps the date part of a date or date-time and reads numbers invariantly' {
        ConvertTo-ServiceNowDate '2024-01-08 08:00:00' | Should -Be '2024-01-08'
        ConvertTo-ServiceNowDate '31-12-2027' | Should -BeNullOrEmpty
        ConvertTo-ServiceNowNumber '98000.5' | Should -Be 98000.5
        ConvertTo-ServiceNowNumber '1,475' | Should -BeNullOrEmpty
        ConvertTo-ServiceNowNumber '' | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-ServiceNowTagMap' {
    It 'groups tags per application, sorted, once each, and skips rows without app or tag' {
        $rows = @(
            [pscustomobject]@{ table_key = (F $AppId.ToUpper()); label = (F 'l1' 'Mission critical') }
            [pscustomobject]@{ table_key = (F $AppId); label = (F 'l2' 'GDPR') }
            [pscustomobject]@{ table_key = (F $AppId); label = (F 'l2' 'gdpr') }
            [pscustomobject]@{ table_key = (F 'not-a-sys-id'); label = (F 'l3' 'Retired') }
            [pscustomobject]@{ table_key = (F $OWNER); label = (F '' '') }
        )
        $m = ConvertTo-ServiceNowTagMap -Rows $rows
        @($m.Keys) | Should -Be @($AppId)
        $m[$AppId] | Should -Be @('GDPR', 'Mission critical')
    }
}

Describe 'ConvertTo-ServiceNowAppContextRecord' {
    BeforeAll { $script:rec = ConvertTo-ServiceNowAppContextRecord -Row $appRow -SystemId 7 -TagMap @{ $AppId = [string[]]@('NIS2') } }

    It 'is a synced LogicalApplication context of this system, owned by the business owner' {
        $rec.externalId | Should -Be $AppId
        $rec.variant | Should -Be 'synced'
        $rec.targetType | Should -Be 'Resource'
        $rec.contextType | Should -Be 'LogicalApplication'
        $rec.contextCategory | Should -Be 'LogicalApplication'
        $rec.scopeSystemId | Should -Be 7
        $rec.ownerUserId | Should -Be $OWNER
        $rec.displayName | Should -Be 'Personio'
        $rec.description | Should -Be 'HR system of record'
        $rec.ContainsKey('id') | Should -BeFalse
    }

    It 'keeps labels for choices and references, values for dates and numbers, and drops empties' {
        $e = $rec.extendedAttributes
        $e.emergencyTier | Should -Be 'Mission critical'
        $e.dataClassification | Should -Be 'Highly Sensitive'
        $e.businessOwner | Should -Be 'Pieter Mulder'
        $e.supportGroup | Should -Be 'Application Management HR'
        $e.goLive | Should -Be '2024-01-08'
        $e.contractEnd | Should -Be '2027-12-31'
        $e.activeUsers | Should -Be 1475
        $e.annualCost | Should -Be 98000
        $e.number | Should -Be 'APM0001003'
        $e.ContainsKey('vendor') | Should -BeFalse
        $e.source | Should -Be 'ServiceNow CMDB'
    }

    It 'keeps one tag as a list and cuts long notes' {
        $rec.extendedAttributes.tags.GetType().IsArray | Should -BeTrue
        @($rec.extendedAttributes.tags) | Should -Be @('NIS2')
        $rec.extendedAttributes.notes.Length | Should -Be 4003
    }

    It 'has no tags key without tags, and no record without a name' {
        (ConvertTo-ServiceNowAppContextRecord -Row $appRow -SystemId 7).extendedAttributes.ContainsKey('tags') | Should -BeFalse
        ConvertTo-ServiceNowAppContextRecord -Row ([pscustomobject]@{ sys_id = (F $AppId); name = (F '') }) -SystemId 7 | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-ServiceNowAppRoleRecords' {
    It 'names IT owner and support manager once each as Responsible, by the ids the ingest gives' {
        $r = ConvertTo-ServiceNowAppRoleRecords -Rows @($appRow) -UserIds @{ $OWNER = $true; $ITOWNER = $true; $SUPPORT = $true } -IdPrefix 'servicenow-sys7'
        @($r).Count | Should -Be 2
        @($r | ForEach-Object { $_.role } | Select-Object -Unique) | Should -Be @('Responsible')
        $r[0].contextId | Should -Be (Get-IngestDeterministicId -IdPrefix 'servicenow-sys7' -Entity 'contexts' -ExternalId $AppId)
        $r[0].principalId | Should -Be (Get-IngestDeterministicId -IdPrefix 'servicenow-sys7' -Entity 'principals' -ExternalId $ITOWNER)
        $r[1].principalId | Should -Be (Get-IngestDeterministicId -IdPrefix 'servicenow-sys7' -Entity 'principals' -ExternalId $SUPPORT)
    }

    It 'leaves out the business owner and accounts that were not read' {
        $row = [pscustomobject]@{ sys_id = (F $AppId); name = (F 'X'); owned_by = (F $OWNER); it_application_owner = (F $OWNER); managed_by = (F $SUPPORT) }
        $r = ConvertTo-ServiceNowAppRoleRecords -Rows @($row) -UserIds @{ $OWNER = $true } -IdPrefix 'p'
        $r.Count | Should -Be 0
        $r.GetType().IsArray | Should -BeTrue
    }
}

Describe 'Read-ServiceNowCmdb' {
    BeforeEach { Mock Update-CrawlerProgress {} }

    It 'reads the applications and their tags with display values' {
        Mock Read-ServiceNowTable { , @([pscustomobject]@{ t = $Table }) }
        $c = Read-ServiceNowCmdb -Session @{} -Settings @{ pageSize = 500 }
        $c.apps[0].t | Should -Be 'cmdb_ci_business_app'
        $c.tags[0].t | Should -Be 'label_entry'
        Should -Invoke Read-ServiceNowTable -Times 2 -Exactly -ParameterFilter { $DisplayValue -eq 'all' -and $PageSize -eq 500 }
        Should -Invoke Read-ServiceNowTable -Times 1 -Exactly -ParameterFilter { $Table -eq 'label_entry' -and $Query -eq 'table=cmdb_ci_business_app' }
        Should -Invoke Read-ServiceNowTable -Times 1 -Exactly -ParameterFilter { $Table -eq 'cmdb_ci_business_app' -and $Fields -contains 'owned_by' -and $Fields -contains 'emergency_tier' }
    }

    It 'returns $null (skip, do not empty) when the table cannot be read' {
        Mock Read-ServiceNowTable { throw 'HTTP 400 on /api/now/table/cmdb_ci_business_app' }
        Read-ServiceNowCmdb -Session @{} -Settings @{ pageSize = 500 } | Should -BeNullOrEmpty
    }
}

Describe 'Send-ServiceNowCmdb' {
    BeforeEach {
        Mock Update-CrawlerProgress {}
        Mock Send-ServiceNowBatch {}
        Mock Invoke-IngestAPI { [pscustomobject]@{ inserted = 1; removed = 0 } }
        $script:cmdb = @{ apps = @($appRow); tags = @() }
    }

    It 'sends the applications as a full sync of this system''s LogicalApplication contexts, then the roles' {
        Send-ServiceNowCmdb -SystemId 7 -Cmdb $cmdb -UserIds @{ $ITOWNER = $true } -UsersRead $true
        Should -Invoke Send-ServiceNowBatch -Times 1 -Exactly -ParameterFilter {
            $Endpoint -eq 'ingest/contexts' -and $SystemId -eq 7 -and $Scope.variant -eq 'synced' -and $Scope.contextType -eq 'LogicalApplication' -and @($Records).Count -eq 1
        }
        Should -Invoke Invoke-IngestAPI -Times 1 -Exactly -ParameterFilter {
            $Endpoint -eq 'ingest/context-roles' -and $Body.syncMode -eq 'full' -and $Body.scope.contextType -eq 'LogicalApplication' -and $Body.systemId -eq 7 -and @($Body.records).Count -eq 1
        }
    }

    It 'sends no roles when users were not read (a full sync would remove them all)' {
        Send-ServiceNowCmdb -SystemId 7 -Cmdb $cmdb -UserIds @{} -UsersRead $false
        Should -Invoke Send-ServiceNowBatch -Times 1 -Exactly
        Should -Invoke Invoke-IngestAPI -Times 0 -Exactly
    }

    It 'sends no roles when they do not fit one call' {
        $script:ServiceNowContextRoleMax = 0
        try { Send-ServiceNowCmdb -SystemId 7 -Cmdb $cmdb -UserIds @{ $ITOWNER = $true } -UsersRead $true }
        finally { $script:ServiceNowContextRoleMax = 5000 }
        Should -Invoke Invoke-IngestAPI -Times 0 -Exactly
    }
}

Describe 'Invoke-ServiceNowSyncPhases with business applications' {
    BeforeEach {
        Mock Read-ServiceNowData { @{} }
        Mock Build-ServiceNowModel { @{ principals = @(@{ externalId = $ITOWNER }) } }
        Mock Send-ServiceNowModel {}
        Mock Send-ServiceNowEntraLinks {}
        Mock Send-ServiceNowCmdb {}
    }

    It 'reads and sends the CMDB with the accounts this run read' {
        Mock Read-ServiceNowCmdb { @{ apps = @(); tags = @() } }
        $sync = Get-ServiceNowObjectSelection -Selected $null
        Invoke-ServiceNowSyncPhases -SystemId 7 -Session @{} -Settings @{ sync = $sync; anchorField = '' } | Out-Null
        Should -Invoke Send-ServiceNowCmdb -Times 1 -Exactly -ParameterFilter { $UserIds.ContainsKey($ITOWNER) -and $UsersRead }
    }

    It 'skips the CMDB when it is switched off or cannot be read' {
        Mock Read-ServiceNowCmdb { $null }
        Invoke-ServiceNowSyncPhases -SystemId 7 -Session @{} -Settings @{ sync = (Get-ServiceNowObjectSelection -Selected $null); anchorField = '' } | Out-Null
        Invoke-ServiceNowSyncPhases -SystemId 7 -Session @{} -Settings @{ sync = (Get-ServiceNowObjectSelection -Selected @{ businessApps = $false }); anchorField = '' } | Out-Null
        Should -Invoke Read-ServiceNowCmdb -Times 1 -Exactly
        Should -Invoke Send-ServiceNowCmdb -Times 0 -Exactly
    }
}
