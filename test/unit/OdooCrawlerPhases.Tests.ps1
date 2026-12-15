#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the Odoo HR crawler sync phases
    (tools/crawlers/odoo/OdooCrawler.Phases.ps1).

.DESCRIPTION
    The Odoo read boundary (Invoke-OdooRequest for fields_get, Get-OdooRecords for
    search_read) and the ingest boundary (Invoke-CrawlerIngestBatch,
    Invoke-IngestAPI) are mocked. Tests assert on the RECORDS and SCOPES that were
    sent: which persons, which org units, which memberships, and what is held back
    when a read fails.

.USAGE
    Invoke-Pester -Path test/unit/OdooCrawlerPhases.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:odooDir  = Join-Path $script:repoRoot 'tools' 'crawlers' 'odoo'
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:odooDir 'OdooCrawler.Transform.ps1')
    . (Join-Path $script:odooDir 'OdooCrawler.History.ps1')
    . (Join-Path $script:odooDir 'OdooCrawler.Functions.ps1')
    . (Join-Path $script:odooDir 'OdooCrawler.Phases.ps1')

    # Progress reporting needs $JobId from the crawler scope; 0 = standalone (no-op).
    $JobId = 0

    $script:employees = @(
        [pscustomobject]@{ id = 1; name = 'Alice Heron'; active = $true; work_email = 'alice@x.com'; barcode = 'E0001'; first_contract_date = '2014-03-01'
            department_id = @(10, 'Management'); parent_id = $false; company_id = @(2, 'IIDemos NL'); job_title = 'CEO'; job_id = $false }
        [pscustomobject]@{ id = 2; name = 'Tessa Hoekstra'; active = $true; work_email = 'tessa@x.com'; barcode = 'E0880'; first_contract_date = '2023-09-01'
            department_id = @(11, 'Management / IT'); parent_id = @(1, 'Alice'); company_id = @(2, 'IIDemos NL'); job_title = 'IAM Engineer'; job_id = $false }
        [pscustomobject]@{ id = 3; name = 'Priya Willems'; active = $false; work_email = 'priya@x.com'; barcode = 'E1527'; first_contract_date = '2022-12-01'
            department_id = @(11, 'Management / IT'); parent_id = @(1, 'Alice'); company_id = @(3, 'IIDemos DE'); job_title = 'Analyst'; job_id = $false
            departure_date = '2026-09-29'; departure_reason_id = @(1, 'Fired') }
    )
    $script:departments = @(
        [pscustomobject]@{ id = 11; name = 'IT'; complete_name = 'Management / IT'; parent_id = @(10, 'Management'); manager_id = @(2, 'Tessa'); company_id = $false }
        [pscustomobject]@{ id = 10; name = 'Management'; complete_name = 'Management'; parent_id = $false; manager_id = @(1, 'Alice'); company_id = $false }
    )

    # Tessa moved from Management to IT on 2025-01-01; her first version names its manager, the newest does not.
    $script:versions = @(
        [pscustomobject]@{ id = 100; employee_id = @(1, 'Alice Heron'); name = 'Founder'; date_version = '2014-03-01'; department_id = @(10, 'Management')
            job_title = 'CEO'; contract_date_end = $false; departure_date = $false; x_manager_id = $false }
        [pscustomobject]@{ id = 201; employee_id = @(2, 'Tessa Hoekstra'); name = 'Transfer'; date_version = '2025-01-01'; department_id = @(11, 'Management / IT')
            job_title = 'IAM Engineer'; contract_date_end = $false; departure_date = $false; x_manager_id = $false }
        [pscustomobject]@{ id = 200; employee_id = @(2, 'Tessa Hoekstra'); name = 'Hired'; date_version = '2023-09-01'; department_id = @(10, 'Management')
            job_title = 'Trainee'; contract_date_end = $false; departure_date = $false; x_manager_id = @(1, 'Alice Heron') }
        [pscustomobject]@{ id = 300; employee_id = @(3, 'Priya Willems'); name = 'Hired'; date_version = '2022-12-01'; department_id = @(11, 'Management / IT')
            job_title = 'Analyst'; contract_date_end = $false; departure_date = '2026-09-29'; x_manager_id = @(1, 'Alice Heron') }
    )

    function Initialize-OdooPhaseTest {
        $script:phaseErrors = [System.Collections.Generic.List[string]]::new()
        $script:batches     = [System.Collections.Generic.List[object]]::new()
        $script:reads       = [System.Collections.Generic.List[object]]::new()
        Mock -CommandName Invoke-CrawlerIngestBatch -MockWith {
            $script:batches.Add([pscustomobject]@{ endpoint = $Endpoint; systemId = $SystemId; scope = $Scope; records = @($Records) })
            @{ inserted = 0; updated = 0; deleted = 0 }
        }
        Mock -CommandName Invoke-IngestAPI -MockWith {
            $script:batches.Add([pscustomobject]@{ endpoint = $Endpoint; systemId = $Body.systemId; scope = $Body.scope
                records = @($Body.records); syncMode = $Body.syncMode; idPrefix = $Body.idPrefix })
            @{ inserted = 2; removed = 0 }
        }
        Mock -CommandName Invoke-OdooRequest -MockWith { @{ id = @{}; name = @{}; barcode = @{}; work_email = @{}; active = @{}; department_id = @{}; parent_id = @{} } }
        Mock -CommandName Get-OdooRecords -MockWith {
            $script:reads.Add([pscustomobject]@{ model = $Model; fields = $Fields; archived = [bool]$IncludeArchived })
            switch ($Model) { 'hr.employee' { $script:employees } 'hr.version' { $script:versions } default { $script:departments } }
        }
    }

    function New-OdooCfg {
        param([hashtable]$Selected = @{})
        ConvertFrom-OdooConfigMap -Raw @{ baseUrl = 'https://hr.example.com'; selectedObjects = $Selected }
    }

    function Get-Batch { param([string]$Endpoint) $script:batches | Where-Object endpoint -eq $Endpoint }
}

Describe 'Register-OdooSystem' {
    It 'registers an Odoo system keyed on the URL and database and returns its id' {
        $script:sent = $null
        Mock -CommandName Invoke-IngestAPI -MockWith { $script:sent = $Body; [pscustomobject]@{ systemIds = @(42) } }
        Register-OdooSystem -BaseUrl 'https://hr.example.com' -Database 'iidemos' -SystemName 'HR' 6>$null | Should -Be 42
        $rec = @($script:sent.records)[0]
        $rec.systemType | Should -Be 'Odoo'
        $rec.tenantId | Should -Be 'https://hr.example.com#iidemos'
        $rec.displayName | Should -Be 'HR'
    }

    It 'keys on the URL alone when no database is named' {
        $script:sent = $null
        Mock -CommandName Invoke-IngestAPI -MockWith { $script:sent = $Body; [pscustomobject]@{ systemId = 5 } }
        Register-OdooSystem -BaseUrl 'https://hr.example.com' -SystemName 'HR' 6>$null | Should -Be 5
        @($script:sent.records)[0].tenantId | Should -Be 'https://hr.example.com'
    }

    It 'throws when the system id cannot be resolved' {
        Mock -CommandName Invoke-IngestAPI -MockWith { [pscustomobject]@{} }
        { Register-OdooSystem -BaseUrl 'https://hr.example.com' -SystemName 'HR' 6>$null } | Should -Throw '*system id*'
    }
}

Describe 'Invoke-OdooSyncPhases' {
    BeforeEach { Initialize-OdooPhaseTest }

    It 'writes persons, then org units and their Accountables, then memberships, all scoped to the system' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        ($script:phaseErrors -join " ; ") | Should -Be ""
        $script:batches.endpoint | Should -Be @('ingest/identities', 'ingest/contexts', 'ingest/context-roles', 'ingest/employment-periods', 'ingest/context-members')
        $script:batches.systemId | Should -Be @(7, 7, 7, 7, 7)
        $script:phaseErrors.Count | Should -Be 0
    }

    It 'sends every person, the former employee marked as such, with managers resolved to persons' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $ids = (Get-Batch 'ingest/identities').records
        $ids.externalId | Should -Be @('E0001', 'E0880', 'E1527')
        ($ids | Where-Object externalId -eq 'E0880').managerIdentityExternalId | Should -Be 'E0001'
        ($ids | Where-Object externalId -eq 'E1527').extendedAttributes.employmentStatus | Should -Be 'Former'
    }

    It 'sends the org units parent first, as Department contexts of this system, with their manager' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $ctx = Get-Batch 'ingest/contexts'
        $ctx.records.externalId | Should -Be @('department:10', 'department:11')
        $ctx.records[1].parentExternalId | Should -Be 'department:10'
        $ctx.records[1].managerIdentityExternalId | Should -Be 'E0880'
        $ctx.scope.variant | Should -Be 'synced'
        $ctx.scope.contextType | Should -Be 'Department'
        $ctx.scope.scopeSystemId | Should -Be 7
    }

    It 'makes each department manager its Accountable, as a full sync of the Department roles named by external ids' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $roles = Get-Batch 'ingest/context-roles'
        ($roles.records | ForEach-Object { "$($_.contextExternalId)|$($_.role)|$($_.identityExternalId)" }) |
            Should -Be @('department:10|Accountable|E0001', 'department:11|Accountable|E0880')
        $roles.syncMode | Should -Be 'full'
        $roles.scope.contextType | Should -Be 'Department'
        $roles.idPrefix | Should -Be 'odoo-sys7-context-roles'
    }

    It 'sends no roles when the org units could not be written' {
        Mock -CommandName Invoke-CrawlerIngestBatch -MockWith {
            $script:batches.Add([pscustomobject]@{ endpoint = $Endpoint })
            if ($Endpoint -eq 'ingest/contexts') { throw 'contexts down' }
            @{}
        }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:batches.endpoint | Should -Not -Contain 'ingest/context-roles'
        $script:phaseErrors | Should -Contain 'Departments: contexts down'
    }

    It 'records a failed role write and still writes the memberships' {
        Mock -CommandName Invoke-IngestAPI -MockWith { throw 'roles down' }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:phaseErrors | Should -Contain 'DepartmentRoles: roles down'
        $script:batches.endpoint | Should -Contain 'ingest/context-members'
    }

    It 'makes active employees members of their department, and leaves the former employee out' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $m = (Get-Batch 'ingest/context-members').records
        ($m | ForEach-Object { "$($_.contextExternalId)|$($_.memberExternalId)" }) | Should -Be @('department:10|E0001', 'department:11|E0880')
    }

    It 'reads archived employees only while former employees are selected' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        ($script:reads | Where-Object model -eq 'hr.employee').archived | Should -BeTrue
        $script:reads.Clear()
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg -Selected @{ formerEmployees = $false }) 6>$null
        ($script:reads | Where-Object model -eq 'hr.employee').archived | Should -BeFalse
    }

    It 'asks only for the fields the server reports, plus the configured employee number field' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $fields = ($script:reads | Where-Object model -eq 'hr.employee').fields
        $fields | Should -Contain 'barcode'
        $fields | Should -Not -Contain 'employee_type_id'
    }

    It 'with departments off, writes persons only and no memberships' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg -Selected @{ departments = $false }) 6>$null
        $script:batches.endpoint | Should -Be @('ingest/identities', 'ingest/employment-periods')
        $script:phaseErrors.Count | Should -Be 0
    }

    It 'when reading employees fails, writes the org units but neither persons nor memberships, and records the error' {
        Mock -CommandName Get-OdooRecords -MockWith {
            if ($Model -eq 'hr.employee') { throw 'Odoo request failed (HTTP 403) for hr.employee.search_read' }
            $script:departments
        }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:batches.endpoint | Should -Be @('ingest/contexts')
        $script:phaseErrors | Should -Contain 'Employees: Odoo request failed (HTTP 403) for hr.employee.search_read'
        ($script:phaseErrors -join ';') | Should -BeLike '*DepartmentMembers: skipped*'
    }

    It 'when reading departments fails, still writes the persons but no memberships' {
        Mock -CommandName Get-OdooRecords -MockWith {
            if ($Model -eq 'hr.department') { throw 'boom' }
            $script:employees
        }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:batches.endpoint | Should -Be @('ingest/identities')
        $script:phaseErrors | Should -Contain 'Departments: boom'
    }

    It 'records a failed write without stopping the next phase' {
        Mock -CommandName Invoke-CrawlerIngestBatch -MockWith {
            $script:batches.Add([pscustomobject]@{ endpoint = $Endpoint })
            if ($Endpoint -eq 'ingest/identities') { throw 'ingest down' }
            @{}
        }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:phaseErrors | Should -Contain 'Identities: ingest down'
        $script:batches.endpoint | Should -Contain 'ingest/contexts'
    }
}

Describe 'Invoke-OdooSyncPhases — employment history' {
    BeforeEach { Initialize-OdooPhaseTest }

    It 'sends every version of the persons read as a period, oldest first per employee, named by external ids' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $p = (Get-Batch 'ingest/employment-periods').records
        ($p | ForEach-Object { "$($_.externalId)|$($_.identityExternalId)|$($_.validFrom)|$($_.validTo)|$($_.department)|$($_.contextExternalId)" }) | Should -Be @(
            'version:100|E0001|2014-03-01||Management|department:10'
            'version:200|E0880|2023-09-01|2025-01-01|Management|department:10'
            'version:201|E0880|2025-01-01||IT|department:11'
            'version:300|E1527|2022-12-01|2026-09-30|IT|department:11')
    }

    It 'names the manager from the version''s own field, and today''s manager on the newest version without one' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $p = (Get-Batch 'ingest/employment-periods').records
        ($p | Where-Object externalId -eq 'version:200').managerIdentityExternalId | Should -Be 'E0001'
        ($p | Where-Object externalId -eq 'version:201').managerIdentityExternalId | Should -Be 'E0001'
        ($p | Where-Object externalId -eq 'version:100').Contains('managerIdentityExternalId') | Should -BeFalse
    }

    It 'asks Odoo for the configured manager field, and for archived versions only while former employees are selected' {
        Mock -CommandName Invoke-OdooRequest -MockWith { @{ id = @{}; date_version = @{}; employee_id = @{}; manager_then = @{}; x_manager_id = @{} } }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (ConvertFrom-OdooConfigMap -Raw @{ baseUrl = 'https://hr.example.com'; versionManagerField = 'manager_then' }) 6>$null
        $read = $script:reads | Where-Object model -eq 'hr.version'
        $read.fields | Should -Be @('id', 'employee_id', 'date_version', 'manager_then')
        $read.archived | Should -BeTrue
        $script:reads.Clear()
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg -Selected @{ formerEmployees = $false }) 6>$null
        ($script:reads | Where-Object model -eq 'hr.version').archived | Should -BeFalse
    }

    It 'with employment history off, reads no versions and writes no periods' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg -Selected @{ employmentHistory = $false }) 6>$null
        $script:reads.model | Should -Not -Contain 'hr.version'
        $script:batches.endpoint | Should -Be @('ingest/identities', 'ingest/contexts', 'ingest/context-roles', 'ingest/context-members')
    }

    It 'with employees off, reads no versions, writes no periods and records no error' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg -Selected @{ employees = $false }) 6>$null
        $script:reads.model | Should -Not -Contain 'hr.version'
        $script:batches.endpoint | Should -Not -Contain 'ingest/employment-periods'
        $script:phaseErrors.Count | Should -Be 0
    }

    It 'with departments off, keeps the department names but links no context' {
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg -Selected @{ departments = $false }) 6>$null
        $p = (Get-Batch 'ingest/employment-periods').records
        $p.department | Should -Be @('Management', 'Management', 'IT', 'IT')
        ($p | Where-Object { $_.Contains('contextExternalId') }).Count | Should -Be 0
    }

    It 'when reading employees or departments fails, writes no periods and says it skipped them' -ForEach @(
        @{ Failing = 'hr.employee' }, @{ Failing = 'hr.department' }
    ) {
        Mock -CommandName Get-OdooRecords -MockWith {
            $script:reads.Add([pscustomobject]@{ model = $Model })
            if ($Model -eq $Failing) { throw 'boom' }
            switch ($Model) { 'hr.employee' { $script:employees } default { $script:departments } }
        }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:reads.model | Should -Not -Contain 'hr.version'
        $script:batches.endpoint | Should -Not -Contain 'ingest/employment-periods'
        $script:phaseErrors | Should -Contain 'EmploymentHistory: skipped because reading employees or departments failed'
    }

    It 'when reading versions fails, writes no periods (an empty full sync would remove them all) and records the error' {
        Mock -CommandName Get-OdooRecords -MockWith {
            if ($Model -eq 'hr.version') { throw 'Odoo request failed (HTTP 404) for hr.version.search_read' }
            switch ($Model) { 'hr.employee' { $script:employees } default { $script:departments } }
        }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:batches.endpoint | Should -Not -Contain 'ingest/employment-periods'
        $script:phaseErrors | Should -Contain 'EmploymentHistory: Odoo request failed (HTTP 404) for hr.version.search_read'
        $script:batches.endpoint | Should -Contain 'ingest/context-members'
    }

    It 'records a failed write of the periods and still writes the memberships' {
        Mock -CommandName Invoke-CrawlerIngestBatch -MockWith {
            $script:batches.Add([pscustomobject]@{ endpoint = $Endpoint })
            if ($Endpoint -eq 'ingest/employment-periods') { throw 'ingest down' }
            @{}
        }
        Invoke-OdooSyncPhases -SystemId 7 -OdooCfg (New-OdooCfg) 6>$null
        $script:phaseErrors | Should -Contain 'EmploymentHistory: ingest down'
        $script:batches.endpoint | Should -Contain 'ingest/context-members'
    }
}

Describe 'Complete-OdooRun' {
    BeforeEach {
        $script:phaseErrors = [System.Collections.Generic.List[string]]::new()
        Mock -CommandName Invoke-IngestAPI -MockWith { @{} }
    }

    It 'refreshes the views and finishes quietly when every phase succeeded' {
        { Complete-OdooRun 6>$null } | Should -Not -Throw
        Should -Invoke Invoke-IngestAPI -Times 1 -Exactly -ParameterFilter { $Endpoint -eq 'ingest/refresh-views' }
    }

    It 'fails the job, listing the phase errors, when a phase failed' {
        $script:phaseErrors.Add('Employees: boom')
        { Complete-OdooRun 6>$null } | Should -Throw '*Employees: boom*'
    }

    It 'does not fail the job when only the view refresh fails' {
        Mock -CommandName Invoke-IngestAPI -MockWith { throw 'refresh failed' }
        { Complete-OdooRun 6>$null } | Should -Not -Throw
    }
}
