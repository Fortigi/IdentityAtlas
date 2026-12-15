<#
.SYNOPSIS
    Sync phases for the Odoo HR crawler.

.DESCRIPTION
    Read phases pull hr.employee and hr.department through the mockable
    Get-OdooRecords boundary; send phases shape them with the pure functions in
    OdooCrawler.Transform.ps1 and write them through Send-OdooBatch.

      hr.employee (grouped per person)  → Identities (the HR system is the source of persons)
      hr.department                     → Contexts (synced, Department / OrganizationalUnit, over Identities)
      employee.department_id            → ContextMembers (active employments only)
      hr.version                        → EmploymentPeriods (a person's earlier departments, jobs and managers)

    No IdentityMembers are written: an HR system holds no accounts. Accounts from
    Entra ID, Active Directory and other systems are attached to these persons by
    Account Linking, which matches on the employee number first.

    Dot-sourced into Start-OdooCrawler.ps1's own scope, so $ApiBaseUrl / $ApiKey /
    $JobId (read by the shared ingest helpers) and $Script:phaseErrors resolve from
    the caller at call time. Cross-phase state travels through parameters and
    return values, never shared script variables.
#>

function Add-OdooPhaseError {
    [CmdletBinding()]
    param([string]$Phase, [string]$Msg)
    Write-Host "  $Phase failed: $Msg" -ForegroundColor Red
    $Script:phaseErrors.Add("${Phase}: $Msg")
}

# ─── Phase: System registration ──────────────────────────────────
# The Odoo database becomes one Identity Atlas system, keyed on its URL (and
# database name, when one server hosts several) so a re-run resolves to the same
# row. Critical: nothing downstream can be scoped without the id, so this re-throws.
function Register-OdooSystem {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$BaseUrl, [string]$Database = '', [Parameter(Mandatory)][string]$SystemName)
    Write-Host "`nSystem:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Registering system' -Pct 5
    $tenant = if ($Database) { "$BaseUrl#$Database" } else { $BaseUrl }
    $result = Invoke-IngestAPI -Endpoint 'ingest/systems' -Body @{
        syncMode = 'delta'
        records  = ConvertTo-JsonArray @(@{ systemType = 'Odoo'; displayName = $SystemName; tenantId = $tenant; enabled = $true; syncEnabled = $true })
    }
    $id = if ($result.systemIds) { [int]$result.systemIds[0] } elseif ($result.systemId) { [int]$result.systemId } else { 0 }
    if ($id -le 0) { throw "Could not resolve the Odoo system id after registration" }
    Write-Host "  Odoo system id: $id ($SystemName)" -ForegroundColor Green
    return $id
}

# The wanted fields of one model that this server has (fields_get), so a field
# an Odoo version lacks is skipped instead of failing the whole read.
function Get-OdooReadableFields {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Model, [Parameter(Mandatory)][string[]]$Wanted)
    $available = Invoke-OdooRequest -Model $Model -Method 'fields_get' -Body @{ attributes = @('type') }
    return (Select-OdooFields -Wanted $Wanted -Available $available)
}

# ─── Phase: read employees ───────────────────────────────────────
# RETURNS @{ persons; succeeded }. Former employees (archived records) are read
# only when the formerEmployees toggle is on.
function Read-OdooEmployees {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$OdooCfg)
    Write-Host "`nEmployees:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Reading employees' -Pct 15
    try {
        $wanted = @($script:OdooEmployeeFields) + @($OdooCfg.employeeIdField) | Select-Object -Unique
        $fields = Get-OdooReadableFields -Model 'hr.employee' -Wanted $wanted
        $rows = Get-OdooRecords -Model 'hr.employee' -Fields $fields -PageSize $OdooCfg.pageSize `
            -IncludeArchived:([bool]$OdooCfg.sync.formerEmployees)
        $persons = Group-OdooEmployees -Employees $rows -EmployeeIdField $OdooCfg.employeeIdField
        Write-Host "  $($rows.Count) employee record(s) → $($persons.Count) person(s)" -ForegroundColor Green
        return @{ persons = $persons; succeeded = $true }
    } catch {
        Add-OdooPhaseError 'Employees' $_.Exception.Message
        return @{ persons = @(); succeeded = $false }
    }
}

# ─── Phase: read departments ─────────────────────────────────────
function Read-OdooDepartments {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$OdooCfg)
    Write-Host "`nDepartments:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Reading departments' -Pct 30
    try {
        $fields = Get-OdooReadableFields -Model 'hr.department' -Wanted $script:OdooDepartmentFields
        $rows = Get-OdooRecords -Model 'hr.department' -Fields $fields -PageSize $OdooCfg.pageSize
        Write-Host "  $($rows.Count) department(s)" -ForegroundColor Green
        return @{ departments = $rows; succeeded = $true }
    } catch {
        Add-OdooPhaseError 'Departments' $_.Exception.Message
        return @{ departments = @(); succeeded = $false }
    }
}

# ─── Phase: persons → Identities ─────────────────────────────────
function Send-OdooIdentities {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, $Persons, [hashtable]$PersonKeys, [string]$EmployeeIdField)
    Update-CrawlerProgress -Step 'Writing persons' -Pct 50
    try {
        $records = @($Persons | ForEach-Object {
            ConvertTo-OdooIdentityRecord -Person $_ -PersonKeyByEmployeeId $PersonKeys -EmployeeIdField $EmployeeIdField
        })
        Send-OdooBatch -Endpoint 'ingest/identities' -SystemId $SystemId -Records $records
        Write-Host "  $($records.Count) person(s) written" -ForegroundColor Green
    } catch { Add-OdooPhaseError 'Identities' $_.Exception.Message }
}

# ─── Phase: departments → Contexts ───────────────────────────────
function Send-OdooDepartments {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, $Departments, [hashtable]$PersonKeys)
    Update-CrawlerProgress -Step 'Writing org units' -Pct 70
    try {
        $present = @($Departments | ForEach-Object { [int]$_.id })
        # Assigned first: the sort returns its list as ONE object, and piping the
        # call straight into ForEach-Object would hand that whole list over as $_.
        $sorted  = Get-OdooDepartmentsParentFirst -Departments $Departments
        $records = @($sorted | ForEach-Object {
            ConvertTo-OdooDepartmentRecord -Department $_ -SystemId $SystemId -PersonKeyByEmployeeId $PersonKeys -PresentIds $present
        })
        Send-OdooBatch -Endpoint 'ingest/contexts' -SystemId $SystemId -Records $records `
            -Scope @{ variant = 'synced'; contextType = 'Department'; scopeSystemId = $SystemId }
        Write-Host "  $($records.Count) org unit(s) written" -ForegroundColor Green
    } catch { Add-OdooPhaseError 'Departments' $_.Exception.Message; return }
    # Without the persons no manager resolves, and a full role sync of nothing
    # would take every department's Accountable away.
    if ($PersonKeys -and $PersonKeys.Count -gt 0) { Send-OdooDepartmentRoles -SystemId $SystemId -DepartmentRecords $records }
}

# ─── Phase: department manager → Accountable (ContextRoles) ──────
# A full sync of the Department contexts' crawler roles: a manager who changes
# in Odoo moves the Accountable with them. An analyst's own Accountable stays
# (the ingest only replaces rows it wrote as 'sync').
function Send-OdooDepartmentRoles {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, $DepartmentRecords)
    try {
        $roles = ConvertTo-OdooDepartmentRoleRecords -DepartmentRecords $DepartmentRecords
        $result = Invoke-IngestAPI -Endpoint 'ingest/context-roles' -Body @{
            systemId = $SystemId; syncMode = 'full'; scope = @{ contextType = 'Department' }
            idPrefix = "$(Get-OdooIdPrefix -SystemId $SystemId)-context-roles"
            records  = [object[]]$roles
        }
        Write-Host "  $($roles.Count) department manager(s) as Accountable (+$($result.inserted) -$($result.removed))" -ForegroundColor Green
    } catch { Add-OdooPhaseError 'DepartmentRoles' $_.Exception.Message }
}

# ─── Phase: department membership → ContextMembers ───────────────
function Send-OdooDepartmentMembers {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, $Persons, $Departments)
    Update-CrawlerProgress -Step 'Writing org unit members' -Pct 85
    try {
        $present = @($Departments | ForEach-Object { [int]$_.id })
        $records = ConvertTo-OdooDepartmentMemberRecords -Persons $Persons -PresentDepartmentIds $present
        Send-OdooBatch -Endpoint 'ingest/context-members' -SystemId $SystemId -Records $records
        Write-Host "  $($records.Count) membership(s) written" -ForegroundColor Green
    } catch { Add-OdooPhaseError 'DepartmentMembers' $_.Exception.Message }
}

# ─── Phase: read versions (employment history) ───────────────────
# RETURNS @{ versions; succeeded }. Versions of archived employees are read only
# while former employees are: their persons are not written otherwise.
function Read-OdooVersions {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$OdooCfg)
    Write-Host "`nEmployment history:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Reading employment history' -Pct 75
    try {
        $wanted = @(@($script:OdooVersionFields) + @($OdooCfg.versionManagerField) | Where-Object { $_ } | Select-Object -Unique)
        $fields = Get-OdooReadableFields -Model 'hr.version' -Wanted $wanted
        $rows = Get-OdooRecords -Model 'hr.version' -Fields $fields -PageSize $OdooCfg.pageSize `
            -IncludeArchived:([bool]$OdooCfg.sync.formerEmployees)
        Write-Host "  $($rows.Count) version(s)" -ForegroundColor Green
        return @{ versions = $rows; succeeded = $true }
    } catch {
        Add-OdooPhaseError 'EmploymentHistory' $_.Exception.Message
        return @{ versions = @(); succeeded = $false }
    }
}

# ─── Phase: versions → EmploymentPeriods ─────────────────────────
function Send-OdooEmploymentPeriods {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, $Persons, $Versions, [hashtable]$PersonKeys, $PresentDepartmentIds = @(), [string]$ManagerField = '')
    Update-CrawlerProgress -Step 'Writing employment history' -Pct 80
    try {
        $records = ConvertTo-OdooEmploymentPeriodRecords -Persons $Persons -Versions $Versions -PersonKeyByEmployeeId $PersonKeys `
            -PresentDepartmentIds $PresentDepartmentIds -ManagerField $ManagerField
        Send-OdooBatch -Endpoint 'ingest/employment-periods' -SystemId $SystemId -Records $records
        Write-Host "  $($records.Count) employment period(s) written" -ForegroundColor Green
    } catch { Add-OdooPhaseError 'EmploymentHistory' $_.Exception.Message }
}

# A person's periods name the person, and their department's context when the
# org units are synced. So the history is written only after both were read: a
# full sync built without the persons would reconcile every period away, and one
# built after a failed department read would drop every department link.
function Invoke-OdooEmploymentHistory {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$OdooCfg, $Emp, $Dept, [hashtable]$PersonKeys = @{})
    if (-not ($OdooCfg.sync.employmentHistory -and $Emp)) { return }
    if (-not $Emp.succeeded -or ($Dept -and -not $Dept.succeeded)) {
        $Script:phaseErrors.Add('EmploymentHistory: skipped because reading employees or departments failed')
        return
    }
    $read = Read-OdooVersions -OdooCfg $OdooCfg
    if (-not $read.succeeded) { return }
    $present = if ($Dept) { @($Dept.departments | ForEach-Object { [int]$_.id }) } else { @() }
    Send-OdooEmploymentPeriods -SystemId $SystemId -Persons $Emp.persons -Versions $read.versions -PersonKeys $PersonKeys `
        -PresentDepartmentIds $present -ManagerField $OdooCfg.versionManagerField
}

# ─── Orchestration: run the enabled phases in order ──────────────
# Persons are written before the org units (a unit names its manager as a person)
# and memberships last. A write phase whose read failed is skipped: a full-sync
# batch built from a partial read would reconcile away rows the source still has.
function Invoke-OdooSyncPhases {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$OdooCfg)
    $sync  = $OdooCfg.sync
    $emp   = if ($sync.employees)   { Read-OdooEmployees -OdooCfg $OdooCfg }   else { $null }
    $dept  = if ($sync.departments) { Read-OdooDepartments -OdooCfg $OdooCfg } else { $null }
    $keys  = if ($emp) { Get-OdooPersonKeyByEmployeeId -Persons $emp.persons } else { @{} }

    if ($emp -and $emp.succeeded) {
        Send-OdooIdentities -SystemId $SystemId -Persons $emp.persons -PersonKeys $keys -EmployeeIdField $OdooCfg.employeeIdField
    }

    if ($dept -and $dept.succeeded) {
        Send-OdooDepartments -SystemId $SystemId -Departments $dept.departments -PersonKeys $keys
    }

    Invoke-OdooEmploymentHistory -SystemId $SystemId -OdooCfg $OdooCfg -Emp $emp -Dept $dept -PersonKeys $keys

    if (-not ($emp -and $dept)) { return }
    if (-not ($emp.succeeded -and $dept.succeeded)) {
        $Script:phaseErrors.Add('DepartmentMembers: skipped because reading employees or departments failed')
        return
    }

    Send-OdooDepartmentMembers -SystemId $SystemId -Persons $emp.persons -Departments $dept.departments
}

# ─── Finalise: refresh views, report phase failures ──────────────
function Complete-OdooRun {
    [CmdletBinding()]
    param()
    Update-CrawlerProgress -Step 'Refreshing views' -Pct 95
    try {
        Invoke-IngestAPI -Endpoint 'ingest/refresh-views' -Body @{} | Out-Null
        Write-Host "  Views refreshed" -ForegroundColor Green
    } catch {
        Write-Host "  View refresh failed (non-critical): $($_.Exception.Message)" -ForegroundColor Yellow
    }
    Update-CrawlerProgress -Step 'Completed' -Pct 100
    if ($Script:phaseErrors.Count -gt 0) {
        throw "Odoo sync completed with errors: $($Script:phaseErrors -join '; ')"
    }
    Write-Host "`n=== Odoo Sync Complete ===" -ForegroundColor Green
}
