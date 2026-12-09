<#
.SYNOPSIS
    Integration test for the LDAP (Active Directory) crawler against the LIVE ingest API.

.DESCRIPTION
    CI has no domain controller, so the LDAP wire — and only that — is replaced:
    Invoke-LdapSearchStream replays canned attribute bags (exactly what
    ConvertFrom-LdapSearchEntry builds from a SearchResultEntry). Everything
    downstream is the real thing: the crawler's own phases, the shared ingest
    helpers and the running API with its validation, id handling and full-sync
    reconcile.

    Run 1 writes a small directory: users with a manager, a disabled user, a
    computer, a gMSA, a primary group, nested groups (including a cycle) and an
    owned group. Run 2 drops one user and one membership and checks that the
    full-sync reconcile removes exactly those rows — the property that makes it
    safe to schedule. The system is left in place, as with the other crawler
    tests: there is no API that deletes a system, and the base DN carries a
    per-run tag so repeated runs never share one.
#>
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'ApiKey', Justification = 'Read by Invoke-Api.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseDeclaredVarsMoreThanAssignments', 'JobId', Justification = 'Read by the shared ingest helpers (Update-CrawlerProgress).')]
[CmdletBinding()]
Param(
    [Parameter(Mandatory)] [string]$ApiBaseUrl,
    [Parameter(Mandatory)] [string]$ApiKey
)

$ErrorActionPreference = 'Stop'
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')
$JobId = 0

. (Join-Path $PSScriptRoot '..' 'shared' 'Invoke-CrawlerIngest.ps1')
. (Join-Path $PSScriptRoot 'LdapCrawler.Functions.ps1')
. (Join-Path $PSScriptRoot 'LdapCrawler.Transform.ps1')
. (Join-Path $PSScriptRoot 'LdapCrawler.Phases.ps1')

$script:failures = [System.Collections.Generic.List[string]]::new()

function Write-Result {
    param([string]$Name, [bool]$Pass, [string]$Detail = '')
    if ($Pass) { Write-Host "  PASS  $Name" -ForegroundColor Green }
    else {
        Write-Host "  FAIL  $Name $Detail" -ForegroundColor Red
        $script:failures.Add("$Name $Detail")
    }
}

function Invoke-Api {
    param([string]$Path, [string]$Method = 'Get', $Body)
    $p = @{ Uri = "$ApiBaseUrl$Path"; Method = $Method; Headers = @{ Authorization = "Bearer $ApiKey" }; ContentType = 'application/json' }
    if ($null -ne $Body) { $p.Body = ($Body | ConvertTo-Json -Depth 10) }
    return Invoke-RestMethod @p
}

function Get-ScopeCount {
    param([string]$Entity, [int]$SystemId, [hashtable]$Scope)
    [int](Invoke-Api -Path '/ingest/count' -Method Post -Body @{ entity = $Entity; systemId = $SystemId; scope = $Scope; before = '1970-01-01T00:00:00.000Z' }).count
}

function Test-Count {
    param([string]$Name, [string]$Entity, [int]$SystemId, [hashtable]$Scope, [int]$Expected)
    $n = Get-ScopeCount -Entity $Entity -SystemId $SystemId -Scope $Scope
    Write-Result $Name ($n -eq $Expected) "(expected $Expected, got $n)"
}

#region Fixture
function New-Guid16 { return ,([guid]::NewGuid()).ToByteArray() }

function New-SidBytes {
    param([uint32[]]$SubAuthorities)
    $bytes = [System.Collections.Generic.List[byte]]::new()
    $bytes.Add(1); $bytes.Add([byte]$SubAuthorities.Count)
    foreach ($b in 0, 0, 0, 0, 0, 5) { $bytes.Add([byte]$b) }
    foreach ($s in $SubAuthorities) { $bytes.AddRange([BitConverter]::GetBytes([uint32]$s)) }
    return ,$bytes.ToArray()
}

function New-Bag {
    param([hashtable]$Attrs)
    $bag = @{}
    foreach ($k in $Attrs.Keys) { $bag[$k.ToLowerInvariant()] = @($Attrs[$k]) }
    return $bag
}

$runTag = ([guid]::NewGuid().ToString('N')).Substring(0, 8)
$base = "DC=ldaptest$runTag,DC=local"
$g = @{}
foreach ($k in 'ann', 'bob', 'carol', 'srv', 'gmsa', 'du', 'outer', 'inner', 'cycA', 'cycB', 'owned') { $g[$k] = New-Guid16 }

function Get-Users {
    param([switch]$WithoutCarol, [switch]$AnnLeavesInner)
    $annGroups = @("CN=G-Owned,$base")
    if (-not $AnnLeavesInner) { $annGroups += "CN=G-Inner,$base" }
    $users = @(
        (New-Bag @{ objectGUID = @(, $g.ann); objectClass = @('top', 'person', 'organizationalPerson', 'user'); distinguishedName = "CN=Ann,OU=Staff,$base"
            sAMAccountName = 'ann'; userPrincipalName = "ann@$runTag.test"; displayName = "Ann $runTag"; givenName = 'Ann'; sn = 'Tester'
            employeeID = "E-$runTag-1"; manager = "cn=bob,ou=staff,$($base.ToLowerInvariant())"; primaryGroupID = '513'
            memberOf = $annGroups; userAccountControl = '512' }),
        (New-Bag @{ objectGUID = @(, $g.bob); objectClass = @('top', 'person', 'user'); distinguishedName = "CN=Bob,OU=Staff,$base"
            sAMAccountName = 'bob'; displayName = "Bob $runTag"; primaryGroupID = '513'; memberOf = @("CN=G-Cycle-A,$base"); userAccountControl = '512' })
    )
    if (-not $WithoutCarol) {
        $users += New-Bag @{ objectGUID = @(, $g.carol); objectClass = @('top', 'person', 'user'); distinguishedName = "CN=Carol,OU=Staff,$base"
            sAMAccountName = 'carol'; displayName = "Carol $runTag"; primaryGroupID = '513'; userAccountControl = '514' }
    }

    return $users
}

$script:computers = @(
    (New-Bag @{ objectGUID = @(, $g.srv); objectClass = @('top', 'user', 'computer'); distinguishedName = "CN=SRV01,OU=Servers,$base"; cn = 'SRV01'; primaryGroupID = '515' }),
    (New-Bag @{ objectGUID = @(, $g.gmsa); objectClass = @('top', 'user', 'computer', 'msDS-GroupManagedServiceAccount'); distinguishedName = "CN=gmsa-sql,$base"; cn = 'gmsa-sql'
        memberOf = @("CN=G-Inner,$base") })
)
$script:groups = @(
    (New-Bag @{ objectGUID = @(, $g.du); objectSid = @(, (New-SidBytes 21, 9, 9, 9, 513)); cn = 'Domain Users'; distinguishedName = "CN=Domain Users,$base"; groupType = '-2147483646' }),
    (New-Bag @{ objectGUID = @(, $g.outer); objectSid = @(, (New-SidBytes 21, 9, 9, 9, 1100)); cn = 'G-Outer'; distinguishedName = "CN=G-Outer,$base"; groupType = '-2147483646' }),
    (New-Bag @{ objectGUID = @(, $g.inner); objectSid = @(, (New-SidBytes 21, 9, 9, 9, 1101)); cn = 'G-Inner'; distinguishedName = "CN=G-Inner,$base"; groupType = '-2147483646'; memberOf = @("CN=G-Outer,$base") }),
    (New-Bag @{ objectGUID = @(, $g.cycA); objectSid = @(, (New-SidBytes 21, 9, 9, 9, 1102)); cn = 'G-Cycle-A'; distinguishedName = "CN=G-Cycle-A,$base"; groupType = '-2147483646'; memberOf = @("CN=G-Cycle-B,$base") }),
    (New-Bag @{ objectGUID = @(, $g.cycB); objectSid = @(, (New-SidBytes 21, 9, 9, 9, 1103)); cn = 'G-Cycle-B'; distinguishedName = "CN=G-Cycle-B,$base"; groupType = '-2147483646'; memberOf = @("CN=G-Cycle-A,$base") }),
    (New-Bag @{ objectGUID = @(, $g.owned); objectSid = @(, (New-SidBytes 21, 9, 9, 9, 1104)); cn = 'G-Owned'; distinguishedName = "CN=G-Owned,$base"; groupType = '-2147483644'; managedBy = "CN=Bob,OU=Staff,$base" })
)
$script:users = Get-Users

# Replace ONLY the LDAP boundary.
function Invoke-LdapSearchStream {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', '', Justification = 'Stub keeps the real signature.')]
    param($Connection, [string]$BaseDn, [string]$Filter, [string[]]$Attributes, [int]$PageSize, [scriptblock]$OnPage)
    $bags = switch ($Filter) {
        $script:LdapUserFilter { $script:users }
        $script:LdapComputerFilter { $script:computers }
        $script:LdapGroupFilter { $script:groups }
        default { throw "unexpected filter $Filter" }
    }
    # Two pages, to exercise the page loop's accumulation.
    $all = @($bags)
    $half = [Math]::Ceiling($all.Count / 2)
    if ($half -gt 0) { & $OnPage @($all[0..($half - 1)]) }
    if ($all.Count -gt $half) { & $OnPage @($all[$half..($all.Count - 1)]) }
    return $all.Count
}
#endregion Fixture

$settings = ConvertTo-LdapSettings -Cfg ([pscustomobject]@{ host = 'replay'; baseDn = $base })
$systemId = 0
try {
    Write-Host "`n=== LDAP crawler integration test ($runTag) ===" -ForegroundColor Cyan
    $systemId = Register-LdapSystem -TenantKey $base.ToLowerInvariant() -SystemName "LDAP test $runTag"
    Write-Result 'system registered' ($systemId -gt 0)

    # ── Run 1 ──
    $model = Invoke-LdapSyncPhases -SystemId $systemId -Connection 'replay' -Settings $settings
    Write-Result 'manager resolved from a differently-cased DN' ((@($model.principals | Where-Object { $_.displayName -eq "Ann $runTag" })[0].managerId) -eq ([guid]::new($g.bob)).ToString())

    Test-Count 'users' 'principals' $systemId @{ principalType = 'User' } 3
    Test-Count 'computer accounts' 'principals' $systemId @{ principalType = 'MachineAccount' } 1
    Test-Count 'managed service accounts' 'principals' $systemId @{ principalType = 'ManagedIdentity' } 1
    Test-Count 'groups' 'resources' $systemId @{ resourceType = 'Group' } 6
    # Direct: ann, bob, carol in Domain Users (primary group 513); ann + gmsa in G-Inner; ann in G-Owned; bob in G-Cycle-A.
    # The computer's primary group (515) is not among the groups, so it has none.
    Test-Count 'direct memberships' 'resource-assignments' $systemId @{ resourceType = 'Group'; assignmentType = 'Direct' } 7
    # Indirect: ann + gmsa in G-Outer through G-Inner; bob in G-Cycle-B through the A<->B cycle.
    Test-Count 'memberships through nesting' 'resource-assignments' $systemId @{ resourceType = 'Group'; assignmentType = 'Indirect' } 3
    Test-Count 'nested groups' 'resource-relationships' $systemId @{ relationshipType = 'Contains' } 3
    Test-Count 'group ownership resources' 'resources' $systemId @{ resourceType = 'GroupOwnership' } 1
    Test-Count 'group owner assignments' 'resource-assignments' $systemId @{ resourceType = 'GroupOwnership' } 1
    Test-Count 'ownership links' 'resource-relationships' $systemId @{ relationshipType = 'HasOwnership' } 1

    # ── Run 2: Carol is gone and Ann left G-Inner ──
    $script:users = Get-Users -WithoutCarol -AnnLeavesInner
    Invoke-LdapSyncPhases -SystemId $systemId -Connection 'replay' -Settings $settings | Out-Null
    Complete-LdapRun

    Test-Count 'a removed user is reconciled away' 'principals' $systemId @{ principalType = 'User' } 2
    # Direct now: ann, bob in Domain Users; gmsa in G-Inner; ann in G-Owned; bob in G-Cycle-A.
    Test-Count 'removed memberships are reconciled away' 'resource-assignments' $systemId @{ resourceType = 'Group'; assignmentType = 'Direct' } 5
    # Indirect now: gmsa in G-Outer; bob in G-Cycle-B.
    Test-Count 'inherited membership follows the nesting change' 'resource-assignments' $systemId @{ resourceType = 'Group'; assignmentType = 'Indirect' } 2
    Test-Count 'other scopes untouched' 'principals' $systemId @{ principalType = 'MachineAccount' } 1
}
catch {
    Write-Result 'run completed' $false "($($_.Exception.Message))"
}

if ($script:failures.Count -gt 0) {
    Write-Host "`n$($script:failures.Count) check(s) failed" -ForegroundColor Red
    exit 1
}

Write-Host "`nAll LDAP crawler checks passed" -ForegroundColor Green
