<#
.SYNOPSIS
    Pure record-shaping functions for the Odoo HR crawler.

.DESCRIPTION
    Each function maps Odoo HR objects (hr.employee, hr.department) to the record
    shape the Ingest API expects. They are PURE: no HTTP, no script-scope state,
    every input an explicit parameter — unit-tested with in-memory fixtures in
    test/unit/OdooCrawlerTransform.Tests.ps1.

    Odoo field conventions handled here: an empty field is the JSON value `false`
    (never null or ''), and a many2one is a two-element array [id, "display name"].

    A PERSON can hold more than one hr.employee record — one per company they are
    employed by (a second, part-time contract at a sister company). Those records
    share a work e-mail, so records are grouped into one person per work e-mail and
    become ONE Identity; the other employments are kept in extendedAttributes.
#>

# The fields read from each model. The crawler intersects these with what the
# server actually has (Select-OdooFields), so a field a given Odoo version lacks
# (employee_type vs employee_type_id) is skipped rather than failing the read.
$script:OdooEmployeeFields = @(
    'id', 'name', 'active', 'work_email', 'job_title', 'job_id', 'department_id', 'parent_id', 'company_id',
    'employee_type', 'employee_type_id', 'first_contract_date', 'contract_date_start', 'contract_date_end',
    'departure_date', 'departure_reason_id', 'work_location_id'
)
$script:OdooDepartmentFields = @('id', 'name', 'complete_name', 'parent_id', 'manager_id', 'company_id')

# Odoo's "empty" is the JSON value false. Returns a trimmed string, or ''.
function Get-OdooString {
    [CmdletBinding()]
    param($Value)
    if ($null -eq $Value -or $Value -is [bool]) { return '' }
    return ([string]$Value).Trim()
}

# A many2one is [id, "display name"] or false. Returns the id (int) or $null.
function Get-OdooRefId {
    [CmdletBinding()]
    param($Value)
    $items = @($Value)
    if ($Value -is [bool] -or $items.Count -lt 1 -or $null -eq $items[0]) { return $null }
    return [int]$items[0]
}

# The display name half of a many2one, or ''.
function Get-OdooRefName {
    [CmdletBinding()]
    param($Value)
    $items = @($Value)
    if ($Value -is [bool] -or $items.Count -lt 2) { return '' }
    return (Get-OdooString $items[1])
}

# The last segment of a hierarchical display name ("IIDemos / Technology / Development" → "Development").
function Get-OdooLeafName {
    [CmdletBinding()]
    param([string]$Name)
    if (-not $Name) { return '' }
    return ($Name -split '\s*/\s*')[-1].Trim()
}

# Keep only the wanted fields the server reports (the keys of a fields_get result).
function Select-OdooFields {
    [CmdletBinding()]
    param([string[]]$Wanted, $Available)
    $have = if ($Available -is [System.Collections.IDictionary]) { @($Available.Keys) } else { @($Available.PSObject.Properties.Name) }
    return , @($Wanted | Where-Object { $have -contains $_ })
}

# The key that says two employee records are the same person: the work e-mail,
# else the record itself. Lower-cased so case differences don't split a person.
function Get-OdooPersonGroupKey {
    [CmdletBinding()]
    param([Parameter(Mandatory)] $Employee)
    $mail = Get-OdooString $Employee.work_email
    if ($mail) { return "mail:$($mail.ToLowerInvariant())" }
    return "employee:$([int]$Employee.id)"
}

# Order a person's records so the first is the one that represents them: active
# before archived, then the longest-running employment, then the lowest id.
function Get-OdooPrimaryOrder {
    [CmdletBinding()]
    param($Records)
    return , @($Records | Sort-Object `
        @{ Expression = { if ($_.active -eq $false) { 1 } else { 0 } } },
        @{ Expression = { $d = Get-OdooString $_.first_contract_date; if ($d) { $d } else { '9999-12-31' } } },
        @{ Expression = { [int]$_.id } })
}

# Group employee records into persons. Returns a list of @{ key; externalId;
# primary; records } where externalId is the identity's stable source key: the
# primary record's employee number, else "employee:<odoo id>".
function Group-OdooEmployees {
    [CmdletBinding()]
    param($Employees, [string]$EmployeeIdField = 'barcode')
    $byKey = [ordered]@{}
    foreach ($e in @($Employees)) {
        if ($null -eq $e) { continue }
        $k = Get-OdooPersonGroupKey -Employee $e
        if (-not $byKey.Contains($k)) { $byKey[$k] = [System.Collections.Generic.List[object]]::new() }
        $byKey[$k].Add($e)
    }
    $persons = [System.Collections.Generic.List[object]]::new()
    foreach ($k in $byKey.Keys) {
        $ordered = Get-OdooPrimaryOrder -Records $byKey[$k]
        $primary = $ordered[0]
        $number  = Get-OdooString $primary.$EmployeeIdField
        $persons.Add([pscustomobject]@{
            key        = $k
            externalId = if ($number) { $number } else { "employee:$([int]$primary.id)" }
            primary    = $primary
            records    = $ordered
        })
    }
    return , $persons.ToArray()
}

# odoo employee id → the identity externalId of the person holding that record,
# for resolving managers (parent_id / manager_id point at an employee record).
function Get-OdooPersonKeyByEmployeeId {
    [CmdletBinding()]
    param($Persons)
    $map = @{}
    foreach ($p in @($Persons)) {
        foreach ($r in $p.records) { $map[[int]$r.id] = $p.externalId }
    }
    return $map
}

# The employee type in words: employee_type_id (Odoo 19+) or the older selection.
function Get-OdooEmployeeType {
    [CmdletBinding()]
    param($Employee)
    $t = Get-OdooRefName $Employee.employee_type_id
    if ($t) { return $t }
    return (Get-OdooString $Employee.employee_type)
}

# One employment (an hr.employee record) as a plain summary for extendedAttributes.
function ConvertTo-OdooEmploymentSummary {
    [CmdletBinding()]
    param([Parameter(Mandatory)] $Employee, [string]$EmployeeIdField = 'barcode')
    return [ordered]@{
        odooEmployeeId = [int]$Employee.id
        employeeNumber = Get-OdooString $Employee.$EmployeeIdField
        company        = Get-OdooRefName $Employee.company_id
        jobTitle       = Get-OdooString $Employee.job_title
        department     = Get-OdooLeafName (Get-OdooRefName $Employee.department_id)
        employeeType   = Get-OdooEmployeeType $Employee
        contractStart  = Get-OdooString $Employee.contract_date_start
        contractEnd    = Get-OdooString $Employee.contract_date_end
        active         = -not ($Employee.active -eq $false)
    }
}

# A person → one ingest/identities record. The primary employment fills the core
# columns; the employment state and every other employment go to extendedAttributes.
function ConvertTo-OdooIdentityRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $Person,
        [hashtable]$PersonKeyByEmployeeId = @{},
        [string]$EmployeeIdField = 'barcode'
    )
    $e = $Person.primary
    $jobTitle = Get-OdooString $e.job_title
    if (-not $jobTitle) { $jobTitle = Get-OdooRefName $e.job_id }
    $isActive = @($Person.records | Where-Object { $_.active -ne $false }).Count -gt 0
    $ext = [ordered]@{
        odooEmployeeIds   = @($Person.records | ForEach-Object { [int]$_.id })
        employmentStatus  = if ($isActive) { 'Active' } else { 'Former' }
        employeeType      = Get-OdooEmployeeType $e
        firstContractDate = Get-OdooString $e.first_contract_date
        contractStart     = Get-OdooString $e.contract_date_start
        contractEnd       = Get-OdooString $e.contract_date_end
        workLocation      = Get-OdooRefName $e.work_location_id
        departmentPath    = Get-OdooRefName $e.department_id
    }
    if (-not $isActive) {
        $ext['departureDate']   = Get-OdooString $e.departure_date
        $ext['departureReason'] = Get-OdooRefName $e.departure_reason_id
    }
    $others = @($Person.records | Select-Object -Skip 1 | ForEach-Object { ConvertTo-OdooEmploymentSummary -Employee $_ -EmployeeIdField $EmployeeIdField })
    if ($others.Count -gt 0) { $ext['otherEmployments'] = $others }

    $rec = [ordered]@{
        externalId         = $Person.externalId
        displayName        = Get-OdooString $e.name
        email              = Get-OdooString $e.work_email
        employeeId         = Get-OdooString $e.$EmployeeIdField
        jobTitle           = $jobTitle
        department         = Get-OdooLeafName (Get-OdooRefName $e.department_id)
        companyName        = Get-OdooRefName $e.company_id
        extendedAttributes = $ext
    }
    $mgrId = Get-OdooRefId $e.parent_id
    if ($null -ne $mgrId -and $PersonKeyByEmployeeId.ContainsKey($mgrId) -and $PersonKeyByEmployeeId[$mgrId] -ne $Person.externalId) {
        $rec['managerIdentityExternalId'] = $PersonKeyByEmployeeId[$mgrId]
    }
    return $rec
}

function Get-OdooDepartmentExternalId {
    [CmdletBinding()]
    param([int]$Id)
    return "department:$Id"
}

# One hr.department → a synced OrganizationalUnit context over Identities. The
# parent link is kept only when the parent was read too (an archived parent would
# otherwise point at a context that is never written).
function ConvertTo-OdooDepartmentRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $Department,
        [int]$SystemId,
        [hashtable]$PersonKeyByEmployeeId = @{},
        $PresentIds = @()
    )
    $rec = [ordered]@{
        externalId         = Get-OdooDepartmentExternalId -Id ([int]$Department.id)
        displayName        = Get-OdooString $Department.name
        description        = Get-OdooString $Department.complete_name
        variant            = 'synced'
        targetType         = 'Identity'
        contextType        = 'Department'
        contextCategory    = 'OrganizationalUnit'
        scopeSystemId      = $SystemId
        extendedAttributes = [ordered]@{
            odooDepartmentId = [int]$Department.id
            company          = Get-OdooRefName $Department.company_id
        }
    }
    $parentId = Get-OdooRefId $Department.parent_id
    if ($null -ne $parentId -and @($PresentIds) -contains $parentId) {
        $rec['parentExternalId'] = Get-OdooDepartmentExternalId -Id $parentId
    }
    $mgrId = Get-OdooRefId $Department.manager_id
    if ($null -ne $mgrId -and $PersonKeyByEmployeeId.ContainsKey($mgrId)) {
        $rec['managerIdentityExternalId'] = $PersonKeyByEmployeeId[$mgrId]
    }
    return $rec
}

# The department's manager answers for it: one Accountable role per department
# that has a manager, holder named by the person's externalId. The ingest
# resolves both external ids to the ids the contexts and identities loads made.
function ConvertTo-OdooDepartmentRoleRecords {
    [CmdletBinding()]
    param($DepartmentRecords = @())
    return , @($DepartmentRecords | Where-Object { $_ -and $_['managerIdentityExternalId'] } | ForEach-Object {
        [ordered]@{
            contextExternalId  = $_['externalId']
            role               = 'Accountable'
            identityExternalId = $_['managerIdentityExternalId']
        }
    })
}

# Parents before children, so no batch ever references a parent context that is
# not stored yet. Sorts by depth in the tree; a cycle or a missing parent counts
# as a root.
function Get-OdooDepartmentsParentFirst {
    [CmdletBinding()]
    param($Departments)
    $parentOf = @{}
    foreach ($d in @($Departments)) { $parentOf[[int]$d.id] = Get-OdooRefId $d.parent_id }
    $depthOf = {
        param([int]$Id)
        $depth = 0; $seen = @{}; $cur = $parentOf[$Id]
        while ($null -ne $cur -and $parentOf.ContainsKey($cur) -and -not $seen.ContainsKey($cur)) {
            $seen[$cur] = $true; $depth++; $cur = $parentOf[$cur]
        }
        return $depth
    }
    return , @(@($Departments) | Sort-Object @{ Expression = { & $depthOf ([int]$_.id) } }, @{ Expression = { [int]$_.id } })
}

# Department membership: each ACTIVE employment puts its person in that
# department's context. Former employees are no longer members of any unit.
function ConvertTo-OdooDepartmentMemberRecords {
    [CmdletBinding()]
    param($Persons, $PresentDepartmentIds = @())
    $seen = [System.Collections.Generic.HashSet[string]]::new()
    $out  = [System.Collections.Generic.List[object]]::new()
    foreach ($p in @($Persons)) {
        foreach ($r in $p.records) {
            if ($r.active -eq $false) { continue }
            $deptId = Get-OdooRefId $r.department_id
            if ($null -eq $deptId -or @($PresentDepartmentIds) -notcontains $deptId) { continue }
            $ctx = Get-OdooDepartmentExternalId -Id $deptId
            if (-not $seen.Add("$ctx|$($p.externalId)")) { continue }
            $out.Add([ordered]@{ contextExternalId = $ctx; memberExternalId = $p.externalId; memberType = 'Identity'; addedBy = 'sync' })
        }
    }
    return , $out.ToArray()
}
