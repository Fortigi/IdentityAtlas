#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the Odoo employment-history shapers
    (tools/crawlers/odoo/OdooCrawler.History.ps1).

.DESCRIPTION
    Pure functions, in-memory fixtures. The fixtures are built so that a wrong
    rule gives a different answer: ends that differ by exactly one day, a
    contract end that comes before the next version, versions delivered out of
    order, a manager field that disagrees with today's manager.

.USAGE
    Invoke-Pester -Path test/unit/OdooCrawlerHistory.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:odooDir  = Join-Path $script:repoRoot 'tools' 'crawlers' 'odoo'
    . (Join-Path $script:odooDir 'OdooCrawler.Transform.ps1')
    . (Join-Path $script:odooDir 'OdooCrawler.History.ps1')

    function New-Version {
        param([int]$Id, [int]$Employee = 5, [string]$From, $Department = @(7, 'IIDemos / Finance & Operations / Support'),
            $Manager = $false, $ContractEnd = $false, $Departure = $false, $Name = 'Hired', [string]$JobTitle = 'Support Engineer')
        [pscustomobject]@{ id = $Id; employee_id = @($Employee, 'Aisha Chen'); name = $Name; date_version = $From
            department_id = $Department; job_id = @(31, 'Support Engineer (job)'); job_title = $JobTitle
            employee_type_id = @(7, 'Employee'); company_id = @(5, 'IIDemos Inc.'); work_location_id = @(6, 'Austin')
            contract_date_start = '2015-01-01'; contract_date_end = $ContractEnd; departure_date = $Departure; x_manager_id = $Manager }
    }

    # Aisha (record 5, E0817) reports to Tim (record 64, E0064) today; Samantha (record 9, E0009) managed her before.
    $script:persons = @(
        [pscustomobject]@{ externalId = 'E0817'; records = @([pscustomobject]@{ id = 5; parent_id = @(64, 'Tim Redmond') }) }
        [pscustomobject]@{ externalId = 'E0064'; records = @([pscustomobject]@{ id = 64; parent_id = $false }) }
        [pscustomobject]@{ externalId = 'E0009'; records = @([pscustomobject]@{ id = 9; parent_id = $false }) }
    )
    $script:keys = @{ 5 = 'E0817'; 64 = 'E0064'; 9 = 'E0009' }
}

Describe 'Get-OdooDayAfter' {
    It 'gives the next day, across a month end and a leap day' {
        Get-OdooDayAfter '2017-01-31' | Should -Be '2017-02-01'
        Get-OdooDayAfter '2024-02-28' | Should -Be '2024-02-29'
        Get-OdooDayAfter '2023-12-31' | Should -Be '2024-01-01'
    }

    It 'gives nothing for Odoo''s empty value, an empty string or something that is not a date' {
        Get-OdooDayAfter $false | Should -Be ''
        Get-OdooDayAfter '' | Should -Be ''
        Get-OdooDayAfter '31-01-2017' | Should -Be ''
        Get-OdooDayAfter '2017-02-30' | Should -Be ''
    }
}

Describe 'Get-OdooPeriodEnd' {
    It 'ends on the day the next version starts' {
        Get-OdooPeriodEnd -Version (New-Version -Id 1 -From '2015-01-01') -Next (New-Version -Id 2 -From '2018-01-01') | Should -Be '2018-01-01'
    }

    It 'still runs when there is no next version, no contract end and no departure' {
        Get-OdooPeriodEnd -Version (New-Version -Id 1 -From '2015-01-01') -Next $null | Should -Be ''
    }

    It 'ends the day after the contract''s last day when that comes before the next version (a gap before a rehire)' {
        $v = New-Version -Id 1 -From '2015-01-01' -ContractEnd '2019-05-31'
        Get-OdooPeriodEnd -Version $v -Next (New-Version -Id 2 -From '2021-01-01') | Should -Be '2019-06-01'
    }

    It 'ends on the next version when the contract runs on past it' {
        $v = New-Version -Id 1 -From '2015-01-01' -ContractEnd '2027-09-01'
        Get-OdooPeriodEnd -Version $v -Next (New-Version -Id 2 -From '2018-01-01') | Should -Be '2018-01-01'
    }

    It 'ends the day after the employee left when that is the earliest' {
        $v = New-Version -Id 1 -From '2015-01-01' -ContractEnd '2026-12-31' -Departure '2026-09-06'
        Get-OdooPeriodEnd -Version $v -Next $null | Should -Be '2026-09-07'
    }

    It 'ignores a contract end or departure that lies on or before the version''s own start: it belongs to an earlier contract' {
        $v = New-Version -Id 543 -From '2026-11-02' -ContractEnd '2024-11-30' -Departure '2026-11-01'
        Get-OdooPeriodEnd -Version $v -Next $null | Should -Be ''
        Get-OdooPeriodEnd -Version $v -Next (New-Version -Id 544 -From '2027-01-01') | Should -Be '2027-01-01'
    }

    It 'takes a contract that ends on the version''s first day as one day long, and one that ended the day before as stale' {
        Get-OdooPeriodEnd -Version (New-Version -Id 1 -From '2026-11-02' -ContractEnd '2026-11-02') -Next $null | Should -Be '2026-11-03'
        Get-OdooPeriodEnd -Version (New-Version -Id 1 -From '2026-11-02' -ContractEnd '2026-11-01') -Next $null | Should -Be ''
    }

    It 'states a contract end in the future as the source gives it' {
        Get-OdooPeriodEnd -Version (New-Version -Id 1 -From '2026-09-01' -ContractEnd '2027-08-31') -Next $null | Should -Be '2027-09-01'
    }
}

Describe 'Group-OdooVersions' {
    It 'groups per employee record and orders by effective date, then id, whatever order they arrive in' {
        $g = Group-OdooVersions -Versions @(
            (New-Version -Id 30 -From '2021-06-01'), (New-Version -Id 10 -From '2015-01-01'),
            (New-Version -Id 21 -Employee 64 -From '2018-01-01'), (New-Version -Id 20 -From '2018-01-01'), (New-Version -Id 19 -From '2018-01-01'))
        $g.Keys | Sort-Object | Should -Be @(5, 64)
        $g[5].id | Should -Be @(10, 19, 20, 30)
        $g[64].id | Should -Be @(21)
    }

    It 'leaves out a version without an employee or without an effective date, and a null entry' {
        $noEmployee = New-Version -Id 1 -From '2015-01-01'; $noEmployee.employee_id = $false
        $noDate     = New-Version -Id 2 -From ''; $noDate.date_version = $false
        $g = Group-OdooVersions -Versions @($noEmployee, $noDate, $null, (New-Version -Id 3 -From '2016-01-01'))
        $g.Keys | Should -Be @(5)
        $g[5].id | Should -Be @(3)
    }
}

Describe 'Get-OdooVersionManagerId' {
    BeforeAll { $script:employee = [pscustomobject]@{ id = 5; parent_id = @(64, 'Tim Redmond') } }

    It 'takes the version''s own manager field, also on the newest version' {
        Get-OdooVersionManagerId -Version (New-Version -Id 1 -From '2015-01-01' -Manager @(9, 'Samantha Allen')) -ManagerField 'x_manager_id' -Employee $script:employee -IsNewest $true | Should -Be 9
    }

    It 'falls back to today''s manager on the newest version only' {
        $v = New-Version -Id 1 -From '2015-01-01'
        Get-OdooVersionManagerId -Version $v -ManagerField 'x_manager_id' -Employee $script:employee -IsNewest $true | Should -Be 64
        Get-OdooVersionManagerId -Version $v -ManagerField 'x_manager_id' -Employee $script:employee -IsNewest $false | Should -BeNullOrEmpty
    }

    It 'ignores the version field when no manager field is configured' {
        $v = New-Version -Id 1 -From '2015-01-01' -Manager @(9, 'Samantha Allen')
        Get-OdooVersionManagerId -Version $v -ManagerField '' -Employee $script:employee -IsNewest $false | Should -BeNullOrEmpty
        Get-OdooVersionManagerId -Version $v -ManagerField '' -Employee $script:employee -IsNewest $true | Should -Be 64
    }

    It 'gives nothing on the newest version when the employee has no manager or is unknown' {
        $v = New-Version -Id 1 -From '2015-01-01'
        Get-OdooVersionManagerId -Version $v -ManagerField 'x_manager_id' -Employee ([pscustomobject]@{ id = 5; parent_id = $false }) -IsNewest $true | Should -BeNullOrEmpty
        Get-OdooVersionManagerId -Version $v -ManagerField 'x_manager_id' -Employee $null -IsNewest $true | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-OdooEmploymentPeriodRecord' {
    It 'maps a version onto a period: keys, dates, department leaf, job, type, company and the Odoo details' {
        $v = New-Version -Id 1490 -From '2021-06-01' -Name 'Promotion · IIDemos Inc.' -ContractEnd '2027-08-31'
        $r = ConvertTo-OdooEmploymentPeriodRecord -Version $v -PersonExternalId 'E0817' -ValidTo '2026-12-10' -ManagerEmployeeId 64 `
            -PersonKeyByEmployeeId $script:keys -PresentDepartmentIds @(7)
        $r.externalId | Should -Be 'version:1490'
        $r.identityExternalId | Should -Be 'E0817'
        $r.displayName | Should -Be 'Promotion · IIDemos Inc.'
        $r.validFrom | Should -Be '2021-06-01'
        $r.validTo | Should -Be '2026-12-10'
        $r.department | Should -Be 'Support'
        $r.contextExternalId | Should -Be 'department:7'
        $r.jobTitle | Should -Be 'Support Engineer'
        $r.employeeType | Should -Be 'Employee'
        $r.companyName | Should -Be 'IIDemos Inc.'
        $r.managerIdentityExternalId | Should -Be 'E0064'
        $r.extendedAttributes.odooVersionId | Should -Be 1490
        $r.extendedAttributes.odooEmployeeId | Should -Be 5
        $r.extendedAttributes.departmentPath | Should -Be 'IIDemos / Finance & Operations / Support'
        $r.extendedAttributes.workLocation | Should -Be 'Austin'
        $r.extendedAttributes.contractStart | Should -Be '2015-01-01'
        $r.extendedAttributes.contractEnd | Should -Be '2027-08-31'
    }

    It 'sends no validTo for a period that still runs' {
        $r = ConvertTo-OdooEmploymentPeriodRecord -Version (New-Version -Id 1 -From '2021-06-01') -PersonExternalId 'E0817'
        $r.Contains('validTo') | Should -BeFalse
    }

    It 'falls back to the job''s name for the job title, and to the job title for the label' {
        $v = New-Version -Id 1 -From '2021-06-01' -Name $false -JobTitle ''
        $r = ConvertTo-OdooEmploymentPeriodRecord -Version $v -PersonExternalId 'E0817'
        $r.jobTitle | Should -Be 'Support Engineer (job)'
        $r.displayName | Should -Be 'Support Engineer (job)'
    }

    It 'keeps the department name but no context link for a department that was not read' {
        $r = ConvertTo-OdooEmploymentPeriodRecord -Version (New-Version -Id 1 -From '2021-06-01') -PersonExternalId 'E0817' -PresentDepartmentIds @(8, 9)
        $r.department | Should -Be 'Support'
        $r.Contains('contextExternalId') | Should -BeFalse
    }

    It 'has no department at all when the version has none' {
        $r = ConvertTo-OdooEmploymentPeriodRecord -Version (New-Version -Id 1 -From '2021-06-01' -Department $false) -PersonExternalId 'E0817' -PresentDepartmentIds @(7)
        $r.department | Should -Be ''
        $r.Contains('contextExternalId') | Should -BeFalse
    }

    It 'links no manager who was not read, and never the person themselves' {
        $v = New-Version -Id 1 -From '2021-06-01'
        (ConvertTo-OdooEmploymentPeriodRecord -Version $v -PersonExternalId 'E0817' -ManagerEmployeeId 999 -PersonKeyByEmployeeId $script:keys).Contains('managerIdentityExternalId') | Should -BeFalse
        (ConvertTo-OdooEmploymentPeriodRecord -Version $v -PersonExternalId 'E0817' -ManagerEmployeeId 5 -PersonKeyByEmployeeId $script:keys).Contains('managerIdentityExternalId') | Should -BeFalse
        (ConvertTo-OdooEmploymentPeriodRecord -Version $v -PersonExternalId 'E0817' -PersonKeyByEmployeeId $script:keys).Contains('managerIdentityExternalId') | Should -BeFalse
    }
}

Describe 'ConvertTo-OdooEmploymentPeriodRecords' {
    BeforeAll {
        $script:versions = @(
            (New-Version -Id 1490 -From '2021-06-01' -Manager @(9, 'Samantha Allen'))
            (New-Version -Id 1488 -From '2015-01-01' -Department @(13, 'IIDemos / Commercial / Customer Success') -Manager @(9, 'Samantha Allen'))
            (New-Version -Id 3323 -From '2026-12-10')
        )
    }

    It 'gives one person''s history as consecutive periods: each ends where the next starts, the newest stays open' {
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $script:persons -Versions $script:versions -PersonKeyByEmployeeId $script:keys -PresentDepartmentIds @(7, 13)
        $r.externalId | Should -Be @('version:1488', 'version:1490', 'version:3323')
        $r.validFrom | Should -Be @('2015-01-01', '2021-06-01', '2026-12-10')
        $r[0].validTo | Should -Be '2021-06-01'
        $r[1].validTo | Should -Be '2026-12-10'
        $r[2].Contains('validTo') | Should -BeFalse
        $r.department | Should -Be @('Customer Success', 'Support', 'Support')
        $r.contextExternalId | Should -Be @('department:13', 'department:7', 'department:7')
    }

    It 'names the manager of each period: the version''s own, and today''s for the newest without one' {
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $script:persons -Versions $script:versions -PersonKeyByEmployeeId $script:keys
        $r.managerIdentityExternalId | Should -Be @('E0009', 'E0009', 'E0064')
    }

    It 'without a manager field, only the newest period names a manager' {
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $script:persons -Versions $script:versions -PersonKeyByEmployeeId $script:keys -ManagerField ''
        $r[0].Contains('managerIdentityExternalId') | Should -BeFalse
        $r[1].Contains('managerIdentityExternalId') | Should -BeFalse
        $r[2].managerIdentityExternalId | Should -Be 'E0064'
    }

    It 'leaves out the versions of an employee record that is not one of the persons' {
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $script:persons -PersonKeyByEmployeeId $script:keys `
            -Versions (@($script:versions) + (New-Version -Id 77 -Employee 400 -From '2019-01-01'))
        $r.externalId | Should -Not -Contain 'version:77'
        $r.Count | Should -Be 3
    }

    It 'leaves out a version that held for no time: a second version on the same day replaces it' {
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $script:persons -PersonKeyByEmployeeId $script:keys -Versions @(
            (New-Version -Id 1 -From '2015-01-01'), (New-Version -Id 2 -From '2018-01-01'), (New-Version -Id 3 -From '2018-01-01'))
        $r.externalId | Should -Be @('version:1', 'version:3')
        $r[0].validTo | Should -Be '2018-01-01'
    }

    It 'keeps the periods of a second employee record of the same person, so they may overlap' {
        $persons = @([pscustomobject]@{ externalId = 'E0817'; records = @([pscustomobject]@{ id = 5; parent_id = $false }, [pscustomobject]@{ id = 6; parent_id = $false }) })
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $persons -PersonKeyByEmployeeId @{ 5 = 'E0817'; 6 = 'E0817' } -Versions @(
            (New-Version -Id 1 -Employee 5 -From '2015-01-01'), (New-Version -Id 2 -Employee 6 -From '2020-01-01'))
        $r.identityExternalId | Should -Be @('E0817', 'E0817')
        $r.externalId | Should -Be @('version:1', 'version:2')
        ($r | Where-Object { $_.Contains('validTo') }).Count | Should -Be 0
    }

    It 'keeps the current version of someone whose contract dates were never renewed' {
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $script:persons -PersonKeyByEmployeeId $script:keys -Versions @(
            (New-Version -Id 542 -From '2024-07-01' -ContractEnd '2024-11-30'), (New-Version -Id 543 -From '2026-11-02' -ContractEnd '2024-11-30'))
        $r.externalId | Should -Be @('version:542', 'version:543')
        $r[0].validTo | Should -Be '2024-12-01'
        $r[1].Contains('validTo') | Should -BeFalse
    }

    It 'gives an empty list, not null, when there are no versions' {
        $r = ConvertTo-OdooEmploymentPeriodRecords -Persons $script:persons -Versions @() -PersonKeyByEmployeeId $script:keys
        , $r | Should -BeOfType [array]
        $r.Count | Should -Be 0
    }
}
