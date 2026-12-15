<#
.SYNOPSIS
    Pure record-shaping functions for a person's employment history (hr.version).

.DESCRIPTION
    Odoo keeps an employee's history as VERSIONS (hr.version): each one starts on
    its effective date (date_version) and holds the department, job, employee type
    and contract of that period. A version has no end date of its own: it runs
    until the next version of the same employee record starts, or until its
    contract ends or the employee leaves, whichever comes first.

    Each version becomes one ingest/employment-periods record. validTo is the
    first day the period no longer held, so Odoo's own end dates, which name the
    LAST day, move one day on. A date in the future (a fixed-term contract's end)
    is sent as the source states it.

    THE MANAGER. Odoo does not version the manager: hr.employee.parent_id is only
    today's. A deployment that wants earlier managers adds a many2one field to
    hr.employee on hr.version and names it in the config (versionManagerField,
    'x_manager_id' by default). Without that field, or where it is empty, only
    the newest period of an employee record names a manager: today's.

    PURE: no HTTP, no script-scope state. Unit-tested with in-memory fixtures in
    test/unit/OdooCrawlerHistory.Tests.ps1. Uses the Get-Odoo* readers of
    OdooCrawler.Transform.ps1.
#>

$script:OdooVersionFields = @(
    'id', 'employee_id', 'name', 'date_version', 'department_id', 'job_id', 'job_title', 'employee_type_id',
    'company_id', 'work_location_id', 'contract_date_start', 'contract_date_end', 'departure_date'
)

# The day after an Odoo date ('yyyy-MM-dd'), or '' when it is empty or not a date.
function Get-OdooDayAfter {
    [CmdletBinding()]
    param($Date)
    $text   = Get-OdooString $Date
    $parsed = [datetime]::MinValue
    $ok = [datetime]::TryParseExact($text, 'yyyy-MM-dd', [cultureinfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::None, [ref]$parsed)
    if (-not $ok) { return '' }
    return $parsed.AddDays(1).ToString('yyyy-MM-dd', [cultureinfo]::InvariantCulture)
}

# The first day a version no longer held: the earliest of the next version's
# start, the day after its contract ended and the day after the employee left.
# '' when none of them is known: the period still runs.
#
# A contract end or departure on or before the version's own start cannot be
# the end of THIS version: it is a date left over from an earlier contract (a
# version added to an employee whose contract dates were never renewed). It is
# ignored, so the version is not cut off by it, or lost.
function Get-OdooPeriodEnd {
    [CmdletBinding()]
    param([Parameter(Mandatory)] $Version, $Next)
    $from = Get-OdooString $Version.date_version
    $own  = @((Get-OdooDayAfter $Version.contract_date_end), (Get-OdooDayAfter $Version.departure_date)) | Where-Object { $_ -and $_ -gt $from }
    $ends = @($(if ($Next) { Get-OdooString $Next.date_version })) + @($own) | Where-Object { $_ }
    if (-not $ends) { return '' }
    return @($ends | Sort-Object)[0]
}

# Versions per employee record, oldest first. Versions without an employee or
# an effective date cannot be placed on a timeline and are left out.
function Group-OdooVersions {
    [CmdletBinding()]
    param($Versions)
    $byEmployee = @{}
    foreach ($v in @($Versions)) {
        if ($null -eq $v) { continue }
        $employeeId = Get-OdooRefId $v.employee_id
        if ($null -eq $employeeId -or -not (Get-OdooString $v.date_version)) { continue }
        if (-not $byEmployee.ContainsKey($employeeId)) { $byEmployee[$employeeId] = [System.Collections.Generic.List[object]]::new() }
        $byEmployee[$employeeId].Add($v)
    }
    $sorted = @{}
    foreach ($employeeId in $byEmployee.Keys) {
        $sorted[$employeeId] = @($byEmployee[$employeeId] | Sort-Object @{ Expression = { Get-OdooString $_.date_version } }, @{ Expression = { [int]$_.id } })
    }
    return $sorted
}

# The manager of one version as an hr.employee id, or $null: the version's own
# manager field, else (newest version only) the employee's manager of today.
function Get-OdooVersionManagerId {
    [CmdletBinding()]
    param([Parameter(Mandatory)] $Version, [string]$ManagerField = '', $Employee, [bool]$IsNewest)
    if ($ManagerField) {
        $own = Get-OdooRefId $Version.$ManagerField
        if ($null -ne $own) { return $own }
    }
    if ($IsNewest -and $Employee) { return (Get-OdooRefId $Employee.parent_id) }
    return $null
}

# One version → one ingest/employment-periods record.
function ConvertTo-OdooEmploymentPeriodRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $Version,
        [Parameter(Mandatory)][string]$PersonExternalId,
        [string]$ValidTo = '',
        $ManagerEmployeeId,
        [hashtable]$PersonKeyByEmployeeId = @{},
        $PresentDepartmentIds = @()
    )
    $jobTitle = Get-OdooString $Version.job_title
    if (-not $jobTitle) { $jobTitle = Get-OdooRefName $Version.job_id }
    $label = Get-OdooString $Version.name
    $rec = [ordered]@{
        externalId         = "version:$([int]$Version.id)"
        identityExternalId = $PersonExternalId
        displayName        = if ($label) { $label } else { $jobTitle }
        validFrom          = Get-OdooString $Version.date_version
        department         = Get-OdooLeafName (Get-OdooRefName $Version.department_id)
        jobTitle           = $jobTitle
        employeeType       = Get-OdooRefName $Version.employee_type_id
        companyName        = Get-OdooRefName $Version.company_id
        extendedAttributes = [ordered]@{
            odooVersionId  = [int]$Version.id
            odooEmployeeId = Get-OdooRefId $Version.employee_id
            departmentPath = Get-OdooRefName $Version.department_id
            workLocation   = Get-OdooRefName $Version.work_location_id
            contractStart  = Get-OdooString $Version.contract_date_start
            contractEnd    = Get-OdooString $Version.contract_date_end
        }
    }
    if ($ValidTo) { $rec['validTo'] = $ValidTo }
    $deptId = Get-OdooRefId $Version.department_id
    if ($null -ne $deptId -and @($PresentDepartmentIds) -contains $deptId) {
        $rec['contextExternalId'] = Get-OdooDepartmentExternalId -Id $deptId
    }
    # A manager who is not among the persons read (left before former employees
    # were kept, or not selected) cannot be linked; and nobody manages themselves.
    if ($null -ne $ManagerEmployeeId -and $PersonKeyByEmployeeId.ContainsKey($ManagerEmployeeId) -and
        $PersonKeyByEmployeeId[$ManagerEmployeeId] -ne $PersonExternalId) {
        $rec['managerIdentityExternalId'] = $PersonKeyByEmployeeId[$ManagerEmployeeId]
    }
    return $rec
}

# The periods of ONE employee, from their versions oldest first. A version that
# ends on or before its own start is left out.
function ConvertTo-OdooEmployeePeriodRecords {
    [CmdletBinding()]
    param(
        $VersionList, $Employee, [string]$PersonExternalId,
        [hashtable]$PersonKeyByEmployeeId = @{},
        $PresentDepartmentIds = @(),
        [string]$ManagerField = 'x_manager_id'
    )
    $list = @($VersionList)
    $out  = [System.Collections.Generic.List[object]]::new()
    for ($i = 0; $i -lt $list.Count; $i++) {
        $version  = $list[$i]
        $isNewest = ($i -eq $list.Count - 1)
        $next     = if ($isNewest) { $null } else { $list[$i + 1] }
        $validTo  = Get-OdooPeriodEnd -Version $version -Next $next
        if ($validTo -and $validTo -le (Get-OdooString $version.date_version)) { continue }
        $managerId = Get-OdooVersionManagerId -Version $version -ManagerField $ManagerField -Employee $Employee -IsNewest $isNewest
        $out.Add((ConvertTo-OdooEmploymentPeriodRecord -Version $version -PersonExternalId $PersonExternalId `
            -ValidTo $validTo -ManagerEmployeeId $managerId -PersonKeyByEmployeeId $PersonKeyByEmployeeId -PresentDepartmentIds $PresentDepartmentIds))
    }
    return , $out.ToArray()
}

# Every version of every person read → employment-period records. Versions of an
# employee record that is not one of the persons (an archived employee while
# former employees are off) are left out: their person is not written either.
# A version that ends on or before the day it starts (two versions on one day)
# held for no time at all and is left out.
function ConvertTo-OdooEmploymentPeriodRecords {
    [CmdletBinding()]
    param(
        $Persons, $Versions,
        [hashtable]$PersonKeyByEmployeeId = @{},
        $PresentDepartmentIds = @(),
        [string]$ManagerField = 'x_manager_id'
    )
    $employeeById = @{}
    foreach ($p in @($Persons)) { foreach ($r in $p.records) { $employeeById[[int]$r.id] = $r } }
    $grouped = Group-OdooVersions -Versions $Versions
    $out = [System.Collections.Generic.List[object]]::new()
    foreach ($employeeId in ($grouped.Keys | Sort-Object)) {
        if (-not $PersonKeyByEmployeeId.ContainsKey($employeeId)) { continue }
        $records = ConvertTo-OdooEmployeePeriodRecords -VersionList $grouped[$employeeId] -Employee $employeeById[$employeeId] `
            -PersonExternalId $PersonKeyByEmployeeId[$employeeId] -PersonKeyByEmployeeId $PersonKeyByEmployeeId `
            -PresentDepartmentIds $PresentDepartmentIds -ManagerField $ManagerField
        foreach ($r in $records) { $out.Add($r) }
    }
    return , $out.ToArray()
}
