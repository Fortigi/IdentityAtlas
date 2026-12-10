#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Get-IngestDeterministicId must give the id the API gives (normalization.js deterministicGuid).
    The golden vector is a real ServiceNow account id the ingest wrote; the same vector is
    asserted in app/api/src/ingest/normalization.test.js.
#>
BeforeAll {
    . (Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'tools' 'crawlers' 'shared' 'Get-IngestDeterministicId.ps1')
}

Describe 'Get-IngestDeterministicId' {
    It 'matches the id the ingest API derived for a ServiceNow account' {
        Get-IngestDeterministicId -IdPrefix 'servicenow-sys10922' -Entity 'principals' -ExternalId '00312886c3c91310693d9e1d0501313d' |
            Should -Be 'e075a9ed-f860-794b-26c4-eae2d76f13c8'
    }

    It 'puts the entity into the namespace, so one external id gives a different id per entity' {
        $p = Get-IngestDeterministicId -IdPrefix 'servicenow-sys10922' -Entity 'principals' -ExternalId 'x'
        $c = Get-IngestDeterministicId -IdPrefix 'servicenow-sys10922' -Entity 'contexts' -ExternalId 'x'
        $p | Should -Not -Be $c
        $p | Should -Match '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    }
}
