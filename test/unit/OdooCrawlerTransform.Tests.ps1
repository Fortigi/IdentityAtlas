#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the pure record-shapers in
    tools/crawlers/odoo/OdooCrawler.Transform.ps1.

.DESCRIPTION
    Every function under test is pure, so these run against in-memory Odoo
    fixtures with zero mocks. The fixtures DISCRIMINATE: the primary employment of
    a person is neither the first record nor the lowest id, two records share an
    e-mail in different case, a manager points at the person themselves, a parent
    department is listed after its child — so a shaper that ignored the rule under
    test would produce a visibly different record rather than the same one by luck.

.USAGE
    Invoke-Pester -Path test/unit/OdooCrawlerTransform.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'odoo' 'OdooCrawler.Transform.ps1')

    # An hr.employee record as the JSON-2 API returns it: empty fields are $false,
    # many2one fields are @(id, 'name').
    function New-Employee {
        param([int]$Id, [string]$Name = "Person $Id", $Mail = $false, $Badge = $false, [bool]$Active = $true,
              $First = $false, $Dept = $false, $Parent = $false, $Company = @(2, 'IIDemos NL'), $Job = $false,
              $JobTitle = $false, $Departure = $false, $Reason = $false, $Type = @(7, 'Employee'))
        [pscustomobject]@{
            id = $Id; name = $Name; active = $Active; work_email = $Mail; barcode = $Badge
            first_contract_date = $First; department_id = $Dept; parent_id = $Parent; company_id = $Company
            job_id = $Job; job_title = $JobTitle; departure_date = $Departure; departure_reason_id = $Reason
            employee_type_id = $Type; contract_date_start = $First; contract_date_end = $false; work_location_id = $false
        }
    }
}

Describe 'Get-OdooString / Get-OdooRefId / Get-OdooRefName / Get-OdooLeafName' {
    It 'reads Odoo''s false as empty and trims real values' {
        Get-OdooString $false | Should -Be ''
        Get-OdooString $null  | Should -Be ''
        Get-OdooString '  E0880 ' | Should -Be 'E0880'
        Get-OdooString 0 | Should -Be '0'
    }

    It 'takes the id and the name from a many2one pair, and nothing from false' {
        Get-OdooRefId @(12, 'IT') | Should -Be 12
        Get-OdooRefId $false | Should -BeNullOrEmpty
        Get-OdooRefName @(12, 'IIDemos / Finance & Operations / IT') | Should -Be 'IIDemos / Finance & Operations / IT'
        Get-OdooRefName $false | Should -Be ''
    }

    It 'keeps the last segment of a hierarchical name' {
        Get-OdooLeafName 'IIDemos / Technology / Development' | Should -Be 'Development'
        Get-OdooLeafName 'Sales' | Should -Be 'Sales'
        Get-OdooLeafName '' | Should -Be ''
    }
}

Describe 'Select-OdooFields' {
    It 'keeps only the wanted fields the server has, from a hashtable or an object' {
        $wanted = @('id', 'employee_type', 'employee_type_id')
        $fromTable = Select-OdooFields -Wanted $wanted -Available @{ id = @{}; employee_type_id = @{} }
        $fromTable | Should -Be @('id', 'employee_type_id')
        $fromObject = Select-OdooFields -Wanted $wanted -Available ([pscustomobject]@{ id = 1; employee_type = 1 })
        $fromObject | Should -Be @('id', 'employee_type')
    }
}

Describe 'Group-OdooEmployees' {
    It 'makes one person of two records that share a work e-mail in different case' {
        $persons = Group-OdooEmployees -Employees @(
            (New-Employee -Id 10 -Mail 'Tessa.Hoekstra@iidemos.com' -Badge 'E0880' -First '2023-09-01')
            (New-Employee -Id 11 -Mail 'tessa.hoekstra@iidemos.com' -Badge 'E0880-2' -First '2025-05-01' -Company @(3, 'IIDemos DE'))
        )
        $persons.Count | Should -Be 1
        $persons[0].externalId | Should -Be 'E0880'
        @($persons[0].records).Count | Should -Be 2
    }

    It 'chooses the longest-running employment as primary, not the lowest id or the first listed' {
        $persons = Group-OdooEmployees -Employees @(
            (New-Employee -Id 5 -Mail 'a@x.com' -Badge 'NEW' -First '2025-01-01')
            (New-Employee -Id 9 -Mail 'a@x.com' -Badge 'OLD' -First '2019-01-01')
        )
        $persons[0].externalId | Should -Be 'OLD'
        $persons[0].primary.id | Should -Be 9
    }

    It 'prefers an active employment over an archived one that started earlier' {
        $persons = Group-OdooEmployees -Employees @(
            (New-Employee -Id 1 -Mail 'b@x.com' -Badge 'GONE' -First '2015-01-01' -Active $false)
            (New-Employee -Id 2 -Mail 'b@x.com' -Badge 'HERE' -First '2020-01-01')
        )
        $persons[0].externalId | Should -Be 'HERE'
    }

    It 'keys a person without an employee number on the Odoo record, and keeps people without e-mail apart' {
        $persons = Group-OdooEmployees -Employees @((New-Employee -Id 41), (New-Employee -Id 42))
        $persons.Count | Should -Be 2
        $persons.externalId | Should -Be @('employee:41', 'employee:42')
    }

    It 'reads the employee number from the configured field' {
        $e = New-Employee -Id 3 -Mail 'c@x.com' -Badge 'B-1'
        $e | Add-Member -NotePropertyName identification_id -NotePropertyValue 'N-77'
        (Group-OdooEmployees -Employees @($e) -EmployeeIdField 'identification_id')[0].externalId | Should -Be 'N-77'
    }
}

Describe 'ConvertTo-OdooIdentityRecord' {
    BeforeAll {
        $script:mgr  = New-Employee -Id 100 -Mail 'boss@x.com' -Badge 'E0001'
        $script:main = New-Employee -Id 10 -Name 'Tessa Hoekstra' -Mail 'tessa@x.com' -Badge 'E0880' -First '2023-09-01' `
            -Dept @(12, 'IIDemos / Finance & Operations / IT') -Parent @(100, 'Boss') -JobTitle 'IAM Engineer'
        $script:side = New-Employee -Id 11 -Name 'Tessa Hoekstra' -Mail 'tessa@x.com' -Badge 'E0880-2' -First '2025-05-01' `
            -Company @(3, 'IIDemos DE') -Dept @(12, 'IIDemos / Finance & Operations / IT') -JobTitle 'IAM Engineer'
        $script:persons = Group-OdooEmployees -Employees @($script:side, $script:main, $script:mgr)
        $script:keys = Get-OdooPersonKeyByEmployeeId -Persons $script:persons
    }

    It 'fills the core columns from the primary employment' {
        $rec = ConvertTo-OdooIdentityRecord -Person ($script:persons | Where-Object externalId -eq 'E0880') -PersonKeyByEmployeeId $script:keys
        $rec.externalId  | Should -Be 'E0880'
        $rec.employeeId  | Should -Be 'E0880'
        $rec.displayName | Should -Be 'Tessa Hoekstra'
        $rec.email       | Should -Be 'tessa@x.com'
        $rec.department  | Should -Be 'IT'
        $rec.companyName | Should -Be 'IIDemos NL'
        $rec.jobTitle    | Should -Be 'IAM Engineer'
        $rec.extendedAttributes.departmentPath | Should -Be 'IIDemos / Finance & Operations / IT'
    }

    It 'links the manager as a person, through the manager''s employee record' {
        $rec = ConvertTo-OdooIdentityRecord -Person ($script:persons | Where-Object externalId -eq 'E0880') -PersonKeyByEmployeeId $script:keys
        $rec.managerIdentityExternalId | Should -Be 'E0001'
    }

    It 'keeps the second employment in extendedAttributes' {
        $rec = ConvertTo-OdooIdentityRecord -Person ($script:persons | Where-Object externalId -eq 'E0880') -PersonKeyByEmployeeId $script:keys
        $rec.extendedAttributes.odooEmployeeIds | Should -Be @(10, 11)
        @($rec.extendedAttributes.otherEmployments).Count | Should -Be 1
        $rec.extendedAttributes.otherEmployments[0].company | Should -Be 'IIDemos DE'
        $rec.extendedAttributes.otherEmployments[0].employeeNumber | Should -Be 'E0880-2'
    }

    It 'falls back to the job position name when the job title is empty' {
        $p = Group-OdooEmployees -Employees @(New-Employee -Id 7 -Mail 'j@x.com' -Job @(4, 'Buyer'))
        (ConvertTo-OdooIdentityRecord -Person $p[0]).jobTitle | Should -Be 'Buyer'
    }

    It 'does not make a person their own manager when their manager is a second record of theirs' {
        $a = New-Employee -Id 20 -Mail 'self@x.com' -Badge 'S1' -First '2020-01-01' -Parent @(21, 'Self')
        $b = New-Employee -Id 21 -Mail 'self@x.com' -Badge 'S1-2' -First '2021-01-01'
        $p = Group-OdooEmployees -Employees @($a, $b)
        $rec = ConvertTo-OdooIdentityRecord -Person $p[0] -PersonKeyByEmployeeId (Get-OdooPersonKeyByEmployeeId -Persons $p)
        $rec.Contains('managerIdentityExternalId') | Should -BeFalse
    }

    It 'leaves the manager out when the manager was not read' {
        $p = Group-OdooEmployees -Employees @(New-Employee -Id 30 -Mail 'm@x.com' -Parent @(999, 'Unknown'))
        (ConvertTo-OdooIdentityRecord -Person $p[0] -PersonKeyByEmployeeId @{}).Contains('managerIdentityExternalId') | Should -BeFalse
    }

    It 'marks a person whose every employment is archived as former, with the departure' {
        $p = Group-OdooEmployees -Employees @(New-Employee -Id 40 -Mail 'gone@x.com' -Badge 'E1527' -Active $false -Departure '2026-09-29' -Reason @(1, 'Fired'))
        $rec = ConvertTo-OdooIdentityRecord -Person $p[0]
        $rec.extendedAttributes.employmentStatus | Should -Be 'Former'
        $rec.extendedAttributes.departureDate    | Should -Be '2026-09-29'
        $rec.extendedAttributes.departureReason  | Should -Be 'Fired'
    }

    It 'marks a person active, without departure keys, when one employment is still active' {
        $p = Group-OdooEmployees -Employees @(
            (New-Employee -Id 50 -Mail 'half@x.com' -Badge 'H1' -First '2018-01-01' -Active $false -Departure '2024-01-01')
            (New-Employee -Id 51 -Mail 'half@x.com' -Badge 'H2' -First '2024-02-01')
        )
        $rec = ConvertTo-OdooIdentityRecord -Person $p[0]
        $rec.extendedAttributes.employmentStatus | Should -Be 'Active'
        $rec.extendedAttributes.Contains('departureDate') | Should -BeFalse
        $rec.externalId | Should -Be 'H2'
    }

    It 'reads the employee type from the older selection field when the many2one is absent' {
        $e = New-Employee -Id 60 -Mail 't@x.com' -Type $false
        $e | Add-Member -NotePropertyName employee_type -NotePropertyValue 'contractor'
        (ConvertTo-OdooIdentityRecord -Person (Group-OdooEmployees -Employees @($e))[0]).extendedAttributes.employeeType | Should -Be 'contractor'
    }
}

Describe 'ConvertTo-OdooDepartmentRoleRecords' {
    It 'makes the manager of each department that has one its Accountable, and skips the rest' {
        $records = @(
            [ordered]@{ externalId = 'department:1'; managerIdentityExternalId = 'E0003' }
            [ordered]@{ externalId = 'department:2' }
            [ordered]@{ externalId = 'department:3'; managerIdentityExternalId = 'E0880' }
        )
        $roles = ConvertTo-OdooDepartmentRoleRecords -DepartmentRecords $records
        $roles.Count | Should -Be 2
        ($roles | ForEach-Object { "$($_.contextExternalId)|$($_.role)|$($_.identityExternalId)" }) |
            Should -Be @('department:1|Accountable|E0003', 'department:3|Accountable|E0880')
    }

    It 'returns an empty list, not null, when no department has a manager' {
        $roles = ConvertTo-OdooDepartmentRoleRecords -DepartmentRecords @([ordered]@{ externalId = 'department:2' })
        ,$roles | Should -BeOfType [object[]]
        $roles.Count | Should -Be 0
    }
}

Describe 'ConvertTo-OdooDepartmentRecord' {
    It 'makes a synced Department org unit over persons, with parent and manager' {
        $d = [pscustomobject]@{ id = 12; name = 'IT'; complete_name = 'IIDemos / Finance & Operations / IT'; parent_id = @(3, 'Finance & Operations'); manager_id = @(100, 'Boss'); company_id = $false }
        $rec = ConvertTo-OdooDepartmentRecord -Department $d -SystemId 9 -PersonKeyByEmployeeId @{ 100 = 'E0001' } -PresentIds @(3, 12)
        $rec.externalId | Should -Be 'department:12'
        $rec.displayName | Should -Be 'IT'
        $rec.description | Should -Be 'IIDemos / Finance & Operations / IT'
        $rec.parentExternalId | Should -Be 'department:3'
        $rec.managerIdentityExternalId | Should -Be 'E0001'
        $rec.contextType | Should -Be 'Department'
        $rec.contextCategory | Should -Be 'OrganizationalUnit'
        $rec.targetType | Should -Be 'Identity'
        $rec.variant | Should -Be 'synced'
        $rec.scopeSystemId | Should -Be 9
    }

    It 'drops a parent that was not read, and a manager who is not a known person' {
        $d = [pscustomobject]@{ id = 12; name = 'IT'; complete_name = 'IT'; parent_id = @(77, 'Archived'); manager_id = @(5, 'X'); company_id = $false }
        $rec = ConvertTo-OdooDepartmentRecord -Department $d -SystemId 9 -PersonKeyByEmployeeId @{} -PresentIds @(12)
        $rec.Contains('parentExternalId') | Should -BeFalse
        $rec.Contains('managerIdentityExternalId') | Should -BeFalse
    }
}

Describe 'Get-OdooDepartmentsParentFirst' {
    It 'puts every parent before its children, whatever order they were read in' {
        $grandchild = [pscustomobject]@{ id = 3; parent_id = @(20, 'Child') }
        $child      = [pscustomobject]@{ id = 20; parent_id = @(1, 'Root') }
        $root       = [pscustomobject]@{ id = 1; parent_id = $false }
        (Get-OdooDepartmentsParentFirst -Departments @($grandchild, $child, $root)).id | Should -Be @(1, 20, 3)
    }

    It 'terminates on a cycle' {
        $a = [pscustomobject]@{ id = 1; parent_id = @(2, 'b') }
        $b = [pscustomobject]@{ id = 2; parent_id = @(1, 'a') }
        $sorted = Get-OdooDepartmentsParentFirst -Departments @($a, $b)
        $sorted.Count | Should -Be 2
    }
}

Describe 'ConvertTo-OdooDepartmentMemberRecords' {
    It 'adds each person once per department of an active employment, and skips archived ones and unknown departments' {
        $persons = Group-OdooEmployees -Employees @(
            (New-Employee -Id 1 -Mail 'a@x.com' -Badge 'A' -First '2020-01-01' -Dept @(12, 'IT'))
            (New-Employee -Id 2 -Mail 'a@x.com' -Badge 'A-2' -First '2021-01-01' -Dept @(12, 'IT'))
            (New-Employee -Id 3 -Mail 'a@x.com' -Badge 'A-3' -First '2022-01-01' -Dept @(14, 'Legal'))
            (New-Employee -Id 4 -Mail 'b@x.com' -Badge 'B' -Dept @(14, 'Legal') -Active $false)
            (New-Employee -Id 5 -Mail 'c@x.com' -Badge 'C' -Dept @(99, 'Not read'))
        )
        $members = ConvertTo-OdooDepartmentMemberRecords -Persons $persons -PresentDepartmentIds @(12, 14)
        ($members | ForEach-Object { "$($_.contextExternalId)|$($_.memberExternalId)" }) | Should -Be @('department:12|A', 'department:14|A')
        $members[0].memberType | Should -Be 'Identity'
    }
}
