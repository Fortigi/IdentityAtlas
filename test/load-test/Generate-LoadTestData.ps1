<#
.SYNOPSIS
    Generates a large synthetic CSV dataset for load testing the Identity Atlas
    Ingest API and CSV crawler.

.DESCRIPTION
    Produces a full set of Identity Atlas canonical-schema CSV files sized for
    stress testing:

        - 20 systems
        - 80,000 users
        - 80,000 resources
        - 15,000 contexts (departments)
        - 1,500,000 user/resource assignments
        - 100,000 resource relationships (parent/child role nesting), of which
          2,000 chains of 5 GrantsAccessTo edges, each with a Direct holder on
          its head, so the import's nested-access expansion is walked at depth
          and yields ~10,000 inherited rows (the other 90,000 are Contains)
        - 25,000 identities
        - ~76,000 identity members (95% of users linked to an identity)
        - 300,000 certification decisions

    Files are semicolon-delimited, UTF-8 with BOM, matching the canonical schema
    in docs/architecture/csv-import-schema.md.

    Uses System.IO.StreamWriter for throughput (Export-Csv would take much
    longer for 1.5M rows). A fixed random seed makes output reproducible.

.PARAMETER OutputFolder
    Where to write the CSV files. Default: .\data next to the script.

.PARAMETER UserCount
    Number of users to generate. Default: 80000.

.PARAMETER ResourceCount
    Number of resources to generate. Default: 80000.

.PARAMETER SystemCount
    Number of source systems. Default: 20.

.PARAMETER ContextCount
    Number of department contexts. Default: 15000.

.PARAMETER IdentityCount
    Number of identities (real people). Default: 25000.

.PARAMETER AssignmentCount
    Number of user→resource assignments. Default: 1500000.

.PARAMETER RelationshipCount
    Number of parent/child resource relationships. Default: 100000.

.PARAMETER NestedChainCount
    Number of deliberate GrantsAccessTo nesting chains, counted within
    RelationshipCount — and, for their one seeded holder each, within
    AssignmentCount. Default: 2000.

.PARAMETER NestedChainDepth
    Edges per nesting chain, i.e. how deep inherited access has to be walked.
    Default: 5.

.PARAMETER CertificationCount
    Number of certification decisions. Default: 300000.

.PARAMETER IdentityMemberRatio
    Fraction of users linked to an identity. Default: 0.95 (95%).

.PARAMETER Seed
    Random seed for reproducibility. Default: 20260411.

.EXAMPLE
    .\Generate-LoadTestData.ps1
    # Full load test dataset in .\data

.EXAMPLE
    .\Generate-LoadTestData.ps1 -UserCount 1000 -ResourceCount 1000 -AssignmentCount 10000
    # Small dataset for quick sanity checks
#>

[CmdletBinding()]
Param(
    [string]$OutputFolder = (Join-Path $PSScriptRoot 'data'),
    [int]$UserCount = 80000,
    [int]$ResourceCount = 80000,
    [int]$SystemCount = 20,
    [int]$ContextCount = 15000,
    [int]$IdentityCount = 25000,
    [int]$AssignmentCount = 1500000,
    [int]$RelationshipCount = 100000,
    [int]$NestedChainCount = 2000,
    [int]$NestedChainDepth = 5,
    [int]$CertificationCount = 300000,
    [double]$IdentityMemberRatio = 0.95,
    [int]$Seed = 20260411
)

# The closed value lists come from the shared vocabularies, so a generated file
# can never carry a value the import rejects.
. (Join-Path $PSScriptRoot '..' '..' 'tools' 'crawlers' 'shared' 'Get-CrawlerVocabulary.ps1')

function New-Writer {
    param([string]$FileName)
    $path = Join-Path $OutputFolder $FileName
    # FileStream + StreamWriter with 1 MB buffer — fastest safe option for large files
    $fs = [System.IO.FileStream]::new($path, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::Read, 1048576)
    $sw = [System.IO.StreamWriter]::new($fs, $encoding, 1048576)
    return $sw
}

# ─── 1. Systems.csv ──────────────────────────────────────────────
function New-SystemsFile {
    Write-Host "[1/9] Generating Systems.csv ($SystemCount rows)..." -ForegroundColor Cyan
    $sw = New-Writer 'Systems.csv'
    try {
        $sw.WriteLine('ExternalId;DisplayName;SystemType;Description')
        for ($i = 1; $i -le $SystemCount; $i++) {
            $type = $systemTypes[$rng.Next(0, $systemTypes.Count)]
            $sw.WriteLine(("SYS{0};System {0};{1};Load test system {0}" -f $i, $type))
        }
    } finally { $sw.Close() }
}

# ─── 2. Contexts.csv ─────────────────────────────────────────────
function New-ContextsFile {
    Write-Host "[2/9] Generating Contexts.csv ($ContextCount rows)..." -ForegroundColor Cyan
    $sw = New-Writer 'Contexts.csv'
    try {
        $sw.WriteLine('ExternalId;DisplayName;ContextType;Description;ParentExternalId;SystemName')
        for ($i = 1; $i -le $ContextCount; $i++) {
            $type = $contextTypes[$rng.Next(0, $contextTypes.Count)]
            # ~30% of contexts are children of another context (hierarchy)
            $parent = ''
            if ($i -gt 100 -and $rng.NextDouble() -lt 0.3) {
                $parent = "CTX{0}" -f $rng.Next(1, [Math]::Min($i, 100) + 1)
            }
            $sw.WriteLine(("CTX{0};Department{0};{1};Load test department {0};{2};" -f $i, $type, $parent))
        }
    } finally { $sw.Close() }
}

# ─── 3. Resources.csv ────────────────────────────────────────────
function New-ResourcesFile {
    Write-Host "[3/9] Generating Resources.csv ($ResourceCount rows)..." -ForegroundColor Cyan
    $sw = New-Writer 'Resources.csv'
    try {
        $sw.WriteLine('ExternalId;DisplayName;ResourceType;Description;SystemName;Enabled')
        for ($i = 1; $i -le $ResourceCount; $i++) {
            $rtype = $resourceTypes[$rng.Next(0, $resourceTypes.Count)]
            $sysIdx = $rng.Next(1, $SystemCount + 1)
            $enabled = if ($rng.NextDouble() -lt 0.95) { 'true' } else { 'false' }
            $sw.WriteLine(("RES{0};Resource {0};{1};Load test {1} resource {0};System {2};{3}" -f $i, $rtype, $sysIdx, $enabled))
            if ($i % 20000 -eq 0) { Write-Host "      $i / $ResourceCount" -ForegroundColor DarkGray }
        }
    } finally { $sw.Close() }
}

# The deliberate nesting chains, as (Base, SystemName, HolderIndex). Read by
# BOTH ResourceRelationships.csv — which writes each chain's GrantsAccessTo
# edges — and Assignments.csv, which gives every chain head a Direct holder.
#
# The two files have to agree on the chain's system, because the import keys its
# nesting graph by (system, externalId): a holder recorded under another system
# inherits nothing. So the system is derived from the chain index rather than
# drawn from $rng, which no second reader could reproduce. For the same reason
# the chain head's holder is written here and not left to the random rows, whose
# chance of landing on a chain head in the chain's own system is ~1 in
# (ResourceCount x SystemCount).
#
# Each chain walks a contiguous block of resources: RES n grants RES n+1 grants
# RES n+2 … so every holder of the first is an inherited holder of all the rest.
# A chain of D edges spans D+1 resources, so the stride is D+1: with a stride of
# D the last resource of one chain was the first of the next, and the 2,000
# chains fused into ONE chain 10,000 deep — a closure the import spent the whole
# job timeout expanding.
function Get-LoadTestNestingChain {
    $chains = [System.Collections.Generic.List[object]]::new()
    for ($c = 0; $c -lt $NestedChainCount; $c++) {
        $base = 1 + ($c * ($NestedChainDepth + 1))
        if (($base + $NestedChainDepth) -gt $ResourceCount) { break }
        $chains.Add([pscustomobject]@{
            Base        = $base
            SystemName  = "System $(1 + ($c % $SystemCount))"
            HolderIndex = 1 + ($c % $UserCount)
        })
    }
    return , $chains
}

# ─── 4. ResourceRelationships.csv ────────────────────────────────
# The random pairs below are Contains rows (see $relationshipTypes), which the
# import never expands — and a random graph of 100,000 edges over 80,000
# resources would barely nest more than one level deep anyway, so it could not
# exercise the nested-access expansion (the transitive closure of the
# GrantsAccessTo edges) at any depth. The deliberate chains from
# Get-LoadTestNestingChain are written first for that — a chain's holders have
# to be carried the whole way down, which is where a closure walk gets
# expensive.
function New-ResourceRelationshipsFile {
    Write-Host "[4/9] Generating ResourceRelationships.csv ($RelationshipCount rows, incl. $NestedChainCount nested chains of depth $NestedChainDepth)..." -ForegroundColor Cyan
    $sw = New-Writer 'ResourceRelationships.csv'
    try {
        $sw.WriteLine('ParentExternalId;ChildExternalId;RelationshipType;SystemName')
        $chainRows = 0
        $chains = Get-LoadTestNestingChain
        foreach ($chain in $chains) {
            for ($d = 0; $d -lt $NestedChainDepth; $d++) {
                $sw.WriteLine(("RES{0};RES{1};GrantsAccessTo;{2}" -f ($chain.Base + $d), ($chain.Base + $d + 1), $chain.SystemName))
                $chainRows++
            }
        }
        for ($i = 1; $i -le ($RelationshipCount - $chainRows); $i++) {
            # Pick two distinct resources — parent != child, no self-loops
            $parentIdx = $rng.Next(1, $ResourceCount + 1)
            $childIdx = $rng.Next(1, $ResourceCount + 1)
            if ($childIdx -eq $parentIdx) {
                $childIdx = ($childIdx % $ResourceCount) + 1
            }
            $rtype = $relationshipTypes[$rng.Next(0, $relationshipTypes.Count)]
            $sysIdx = $rng.Next(1, $SystemCount + 1)
            $sw.WriteLine(("RES{0};RES{1};{2};System {3}" -f $parentIdx, $childIdx, $rtype, $sysIdx))
            if ($i % 20000 -eq 0) { Write-Host "      $($i + $chainRows) / $RelationshipCount" -ForegroundColor DarkGray }
        }
    } finally { $sw.Close() }
}

# ─── 5. Users.csv ────────────────────────────────────────────────
function New-UsersFile {
    Write-Host "[5/9] Generating Users.csv ($UserCount rows)..." -ForegroundColor Cyan
    $sw = New-Writer 'Users.csv'
    try {
        $sw.WriteLine('ExternalId;DisplayName;Email;PrincipalType;JobTitle;Department;ManagerExternalId;SystemName;Enabled')
        for ($i = 1; $i -le $UserCount; $i++) {
            $ptype = $principalTypes[$rng.Next(0, $principalTypes.Count)]
            $job = $jobTitles[$rng.Next(0, $jobTitles.Count)]
            $deptIdx = $rng.Next(1, $ContextCount + 1)
            $sysIdx = $rng.Next(1, $SystemCount + 1)
            $enabled = if ($rng.NextDouble() -lt 0.97) { 'true' } else { 'false' }
            # 80% of users have a manager (another user with a lower index)
            $mgr = ''
            if ($i -gt 50 -and $rng.NextDouble() -lt 0.8) {
                $mgr = "USR{0}" -f $rng.Next(1, [Math]::Min($i, 50) + 1)
            }
            $sw.WriteLine(("USR{0};User {0};user{0}@loadtest.local;{1};{2};Department{3};{4};System {5};{6}" -f $i, $ptype, $job, $deptIdx, $mgr, $sysIdx, $enabled))
            if ($i % 20000 -eq 0) { Write-Host "      $i / $UserCount" -ForegroundColor DarkGray }
        }
    } finally { $sw.Close() }
}

# ─── 6. Assignments.csv ──────────────────────────────────────────
function New-AssignmentsFile {
    Write-Host "[6/9] Generating Assignments.csv ($AssignmentCount rows)..." -ForegroundColor Cyan
    $sw = New-Writer 'Assignments.csv'
    try {
        $sw.WriteLine('ResourceExternalId;UserExternalId;AssignmentType;SystemName')
        # One Direct holder per nesting chain, on the chain head and in the
        # chain's own system, so the import really does carry it down all
        # NestedChainDepth levels — see Get-LoadTestNestingChain. Counted within
        # AssignmentCount, like the chain's relationship rows are.
        $chains = Get-LoadTestNestingChain
        foreach ($chain in $chains) {
            $sw.WriteLine(("RES{0};USR{1};Direct;{2}" -f $chain.Base, $chain.HolderIndex, $chain.SystemName))
        }
        for ($i = 1; $i -le ($AssignmentCount - $chains.Count); $i++) {
            $resIdx = $rng.Next(1, $ResourceCount + 1)
            $usrIdx = $rng.Next(1, $UserCount + 1)
            $atype = $assignmentTypes[$rng.Next(0, $assignmentTypes.Count)]
            $sysIdx = $rng.Next(1, $SystemCount + 1)
            $sw.WriteLine(("RES{0};USR{1};{2};System {3}" -f $resIdx, $usrIdx, $atype, $sysIdx))
            if ($i % 100000 -eq 0) { Write-Host "      $i / $AssignmentCount" -ForegroundColor DarkGray }
        }
    } finally { $sw.Close() }
}

# ─── 7. Identities.csv ───────────────────────────────────────────
function New-IdentitiesFile {
    Write-Host "[7/9] Generating Identities.csv ($IdentityCount rows)..." -ForegroundColor Cyan
    $sw = New-Writer 'Identities.csv'
    try {
        $sw.WriteLine('ExternalId;DisplayName;Email;EmployeeId;Department;JobTitle')
        for ($i = 1; $i -le $IdentityCount; $i++) {
            $job = $jobTitles[$rng.Next(0, $jobTitles.Count)]
            $deptIdx = $rng.Next(1, $ContextCount + 1)
            $sw.WriteLine(("IDN{0};Identity {0};identity{0}@loadtest.local;EMP{0};Department{1};{2}" -f $i, $deptIdx, $job))
            if ($i % 10000 -eq 0) { Write-Host "      $i / $IdentityCount" -ForegroundColor DarkGray }
        }
    } finally { $sw.Close() }
}

# ─── 8. IdentityMembers.csv ──────────────────────────────────────
# Link 95% of users to a random identity. Shuffle user indices so the
# sample is spread across the whole user range.
function New-IdentityMembersFile {
    $memberCount = [int]($UserCount * $IdentityMemberRatio)
    Write-Host "[8/9] Generating IdentityMembers.csv ($memberCount rows, $([Math]::Round($IdentityMemberRatio*100))% of users)..." -ForegroundColor Cyan

    # Fisher–Yates shuffle of [1..UserCount] — allocate as an int[] for speed
    $userIdxArray = [int[]]::new($UserCount)
    for ($i = 0; $i -lt $UserCount; $i++) { $userIdxArray[$i] = $i + 1 }
    for ($i = $UserCount - 1; $i -gt 0; $i--) {
        $j = $rng.Next(0, $i + 1)
        $tmp = $userIdxArray[$i]
        $userIdxArray[$i] = $userIdxArray[$j]
        $userIdxArray[$j] = $tmp
    }

    $sw = New-Writer 'IdentityMembers.csv'
    try {
        $sw.WriteLine('IdentityExternalId;UserExternalId;AccountType')
        for ($i = 0; $i -lt $memberCount; $i++) {
            $usr = $userIdxArray[$i]
            $idn = $rng.Next(1, $IdentityCount + 1)
            $acct = $accountTypes[$rng.Next(0, $accountTypes.Count)]
            $sw.WriteLine(("IDN{0};USR{1};{2}" -f $idn, $usr, $acct))
            if (($i + 1) % 20000 -eq 0) { Write-Host "      $($i + 1) / $memberCount" -ForegroundColor DarkGray }
        }
    } finally { $sw.Close() }
}

# ─── 9. Certifications.csv ───────────────────────────────────────
# Access review decisions spread over the past 12 months. Each decision
# references a random (resource, user) pair — these do NOT need to match
# a real assignment; the schema allows loose references.
function New-CertificationsFile {
    Write-Host "[9/9] Generating Certifications.csv ($CertificationCount rows)..." -ForegroundColor Cyan
    $reviewWindowDays = 365
    $nowTicks = [DateTime]::UtcNow.Ticks
    $ticksPerDay = [TimeSpan]::TicksPerDay
    $sw = New-Writer 'Certifications.csv'
    try {
        $sw.WriteLine('ExternalId;ResourceExternalId;UserDisplayName;Decision;ReviewerDisplayName;ReviewedDateTime')
        for ($i = 1; $i -le $CertificationCount; $i++) {
            $resIdx = $rng.Next(1, $ResourceCount + 1)
            $usrIdx = $rng.Next(1, $UserCount + 1)
            $rvrIdx = $rng.Next(1, $UserCount + 1)
            $decision = $decisions[$rng.Next(0, $decisions.Count)]
            $daysBack = $rng.Next(0, $reviewWindowDays)
            $reviewed = [DateTime]::new($nowTicks - ($daysBack * $ticksPerDay)).ToString('o')
            $sw.WriteLine(("CERT{0};RES{1};User {2};{3};User {4};{5}" -f $i, $resIdx, $usrIdx, $decision, $rvrIdx, $reviewed))
            if ($i % 50000 -eq 0) { Write-Host "      $i / $CertificationCount" -ForegroundColor DarkGray }
        }
    } finally { $sw.Close() }
}

# ─── Summary ─────────────────────────────────────────────────────
function Write-GeneratorSummary {
    $swatch.Stop()
    Write-Host ""
    Write-Host "=== Done in $([Math]::Round($swatch.Elapsed.TotalSeconds, 1))s ===" -ForegroundColor Green
    Write-Host ""
    Write-Host "Generated files:" -ForegroundColor Cyan
    Get-ChildItem $OutputFolder -Filter *.csv | Sort-Object Name | ForEach-Object {
        $sizeMb = [Math]::Round($_.Length / 1MB, 2)
        Write-Host ("  {0,-28} {1,10:N0} bytes  ({2} MB)" -f $_.Name, $_.Length, $sizeMb) -ForegroundColor Gray
    }
    Write-Host ""
    Write-Host "Next steps:" -ForegroundColor Cyan
    Write-Host "  1. Start the Identity Atlas API" -ForegroundColor Gray
    Write-Host "  2. Create a crawler API key via Admin -> Crawlers" -ForegroundColor Gray
    Write-Host "  3. Run:" -ForegroundColor Gray
    Write-Host "     tools\crawlers\csv\Start-CSVCrawler.ps1 ``" -ForegroundColor DarkGray
    Write-Host "       -ApiBaseUrl http://localhost:3001/api ``" -ForegroundColor DarkGray
    Write-Host "       -ApiKey fgc_... ``" -ForegroundColor DarkGray
    Write-Host "       -CsvFolder $OutputFolder" -ForegroundColor DarkGray
    Write-Host ""
}

$ErrorActionPreference = 'Stop'
$swatch = [System.Diagnostics.Stopwatch]::StartNew()

if (-not (Test-Path $OutputFolder)) {
    New-Item -ItemType Directory -Path $OutputFolder -Force | Out-Null
}

Write-Host "`n=== Identity Atlas load test dataset generator ===" -ForegroundColor Cyan
Write-Host "Output folder: $OutputFolder" -ForegroundColor Gray
Write-Host "Seed: $Seed" -ForegroundColor Gray
Write-Host ""

$rng = [System.Random]::new($Seed)
$encoding = [System.Text.UTF8Encoding]::new($true)  # with BOM — matches schema

# ─── Reference data pools ────────────────────────────────────────
$systemTypes       = @('EntraID','ActiveDirectory','SAP','Omada','ServiceNow','CSV','Custom')
$resourceTypes     = @('Group','SAPRole','BusinessRole','AppRole','DirectoryRole','ApplicationRole')
$assignmentTypes   = Get-CrawlerVocabulary -Name 'assignment-types'   # the universal types, read from the shared vocabulary
# The random pairs are Contains only. GrantsAccessTo is nesting the import
# expands (#1684), so it comes from the deliberate chains, whose inherited volume
# is bounded; 25% random GrantsAccessTo pairs added ~440,000 more inherited rows
# (2.13M stored assignments) and pushed the matrix view refresh past its limit.
$relationshipTypes = @('Contains')
# A weighted draw, not a copy of the vocabulary: 80% User, matching a real
# directory. It stays a literal for that reason and is guarded as a subset by
# app/api/src/ontology/vocabularyCopies.js, so a renamed or removed type fails CI
# instead of generating rows the import refuses.
$principalTypes    = @('User','User','User','User','User','User','User','User','ServicePrincipal','ExternalUser')  # 80% User
$contextTypes      = @('Department','CostCenter','Division','Team')
$accountTypes      = @('Primary','Secondary','Service','Admin')
$decisions         = @('Approved','Approved','Approved','Approved','Denied','NotReviewed')  # 66% Approved, 16% Denied, 16% NotReviewed
$jobTitles         = @('Software Engineer','Senior Engineer','Staff Engineer','Architect','Manager','Director','Analyst','Consultant','Administrator','Specialist','Team Lead','Product Manager','Data Scientist','DevOps Engineer','Security Analyst','Business Analyst','Project Manager','Controller','Accountant','Auditor')

New-SystemsFile
New-ContextsFile
New-ResourcesFile
New-ResourceRelationshipsFile
New-UsersFile
New-AssignmentsFile
New-IdentitiesFile
New-IdentityMembersFile
New-CertificationsFile
Write-GeneratorSummary
