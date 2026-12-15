#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the CSV crawler's nested-access expansion
    (CSVCrawler.Nesting.ps1).

.DESCRIPTION
    The graph build, the holder collection and the expansion are pure functions
    over in-memory records, so they are tested directly; the phase is tested
    with only the HTTP boundary (Invoke-IngestAPI / Get-CrawlerServerTime /
    Invoke-CrawlerReconcile) mocked, so the real streams and the real reconcile
    scope are exercised.

    Inputs are chosen to DISCRIMINATE, per
    docs/contributing/writing-tests-that-assert.md — each case below fails for a
    different defect rather than re-proving the same happy path:

      * the depth-3 chain fails an expansion that walks the edges the WRONG WAY
        (Parents[parent] += child), which a single hop cannot tell apart, and
        one that stops after the first hop;
      * the diamond fails an expansion that emits a row per path instead of per
        user;
      * the cycle fails one without the walk's visited set (it hangs) AND one
        that lets an inherited row shadow a direct one;
      * Contains + Eligible fixtures fail an expansion that treats every stored
        relationship, or every stored assignment, as nesting;
      * the two-system fixture fails one that stamps the fallback system on
        every computed row, one that merges two systems' holders of the same
        externalId, and one that takes a resource's system from the first edge
        that mentioned its id;
      * the 10,000-edge chain fails one that re-walks the ancestors of every
        resource instead of computing each holder set once — it does not fail
        slowly, it fails by not finishing.

.USAGE
    Invoke-Pester -Path test/unit/CSVCrawlerNesting.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:csvDir   = Join-Path $script:repoRoot 'tools/crawlers/csv'

    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngestStream.ps1')
    . (Join-Path $script:csvDir 'CSVCrawler.Functions.ps1')
    . (Join-Path $script:csvDir 'CSVCrawler.Mapping.ps1')
    . (Join-Path $script:csvDir 'CSVCrawler.Transform.ps1')
    . (Join-Path $script:csvDir 'CSVCrawler.Phases.ps1')
    . (Join-Path $script:csvDir 'CSVCrawler.Nesting.ps1')

    # Scope state the nesting phase resolves at call time.
    $script:SystemType       = 'CSV'
    $script:SystemName       = 'CSV Import'
    $script:fallbackSystemId = 2
    $script:JobId            = 0

    # One shaped ResourceRelationships.csv record, as ConvertTo-CsvRelationshipRecord emits it.
    function New-Rel {
        param([string]$Parent, [string]$Child, [string]$Type = 'GrantsAccessTo', [int]$SystemId = 2)
        @{ _systemId = $SystemId; parentExternalId = $Parent; childExternalId = $Child; relationshipType = $Type }
    }
    # One shaped Assignments.csv record, as ConvertTo-CsvAssignmentRecordSet emits it (no _systemId).
    function New-Assign {
        param([string]$Resource, [string]$User, [string]$Type = 'Direct')
        @{ resourceExternalId = $Resource; principalExternalId = $User; assignmentType = $Type }
    }
    # A graph loaded with edges and Direct holders in one call, as a run builds it
    # — including the reconcile bound the run's stream hook reads before step 6's
    # first row. It is an hour earlier than the clock the phase tests mock, so a
    # phase that reads the clock again instead of using it cannot pass.
    $script:FixtureBefore = '2026-11-24T09:00:00.0000000Z'
    function New-Fixture {
        param($Edges, $Assignments, [int]$SystemId = 2)
        $g = New-CsvNestingGraph
        $g.Before = $script:FixtureBefore
        Add-CsvNestingEdges -Graph $g -Records $Edges
        Add-CsvNestingHolders -Graph $g -SystemId $SystemId -Records $Assignments
        return $g
    }
    # The computed rows as "<resource>/<principal>" strings, sorted — so an
    # assertion names the pairs it expects rather than counting them. Unrolled
    # deliberately: the caller compares it with Should -Be.
    function Get-Pairs {
        param($Records)
        @($Records) | ForEach-Object { "$($_.resourceExternalId)/$($_.principalExternalId)" } | Sort-Object
    }
    # The same, with the system of each row, for the multi-system cases.
    function Get-SystemPairs {
        param($Records)
        @($Records) | ForEach-Object { "$($_._systemId)/$($_.resourceExternalId)/$($_.principalExternalId)" } | Sort-Object
    }
    # Get-CsvNestingAssignments streams its rows into the pipeline, so a caller
    # that wants to index or count them has to collect them first.
    function Get-Rows {
        param($Graph)
        , @(Get-CsvNestingAssignments -Graph $Graph)
    }
}

Describe 'Get-CsvNestingKey' {

    It 'tells two resources apart that a system id and an externalId could spell the same way' {
        # "1" + "2|B" and "12" + "B" are the pair of inputs a key format without a
        # separator ("$SystemId$ExternalId") maps onto one node — which is the one
        # way a (system, externalId) key can still merge two resources.
        (Get-CsvNestingKey -SystemId 1 -ExternalId '2|B') |
            Should -Not -Be (Get-CsvNestingKey -SystemId 12 -ExternalId 'B')
    }

    It 'gives every externalId of one system the same prefix' {
        $prefix = Get-CsvNestingKey -SystemId 7 -ExternalId ''
        (Get-CsvNestingKey -SystemId 7 -ExternalId 'G1') | Should -Be ($prefix + 'G1')
    }
}

Describe 'Add-CsvNestingEdges' {

    It 'records a GrantsAccessTo edge reversed, as "the resources that grant this one"' {
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'A' 'B'))
        @($g.Parents.Keys) | Should -Be @('2|B')
        @($g.Parents['2|B']) | Should -Be @('2|A')
        @($g.Nodes.Keys | Sort-Object) | Should -Be @('2|A', '2|B')
    }

    It 'ignores Contains — a business role''s resource grants are not nesting' {
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'BR1' 'G1' 'Contains'))
        $g.Parents.Count | Should -Be 0
        $g.Nodes.Count   | Should -Be 0
    }

    It 'keeps every parent of a resource granted by two different ones' {
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'A' 'C'), (New-Rel 'B' 'C'))
        @($g.Parents['2|C'] | Sort-Object) | Should -Be @('2|A', '2|B')
    }

    It 'drops a self-loop and a row missing either end' {
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'A' 'A'), (New-Rel 'A' ''), (New-Rel '' 'B'))
        $g.Parents.Count | Should -Be 0
    }

    It 'keeps the same externalId in two systems apart, both ends of the edge' {
        # Not one node with two systems' parents merged into it: two resources,
        # each granted only by its own system's resource.
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @(
            (New-Rel 'G1' 'G2' 'GrantsAccessTo' 7), (New-Rel 'G1' 'G2' 'GrantsAccessTo' 8))
        @($g.Parents.Keys | Sort-Object) | Should -Be @('7|G2', '8|G2')
        @($g.Parents['7|G2']) | Should -Be @('7|G1')
        @($g.Parents['8|G2']) | Should -Be @('8|G1')
        @($g.Nodes.Keys | Sort-Object) | Should -Be @('7|G1', '7|G2', '8|G1', '8|G2')
    }

    It 'remembers each node''s own system and externalId, not just its key' {
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'A' 'B' 'GrantsAccessTo' 7))
        $g.Nodes['7|B'].SystemId   | Should -Be 7
        $g.Nodes['7|B'].ExternalId | Should -Be 'B'
    }

    It 'falls back to the crawler''s own system for a row with no system' {
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'A' 'B' 'GrantsAccessTo' 0))
        @($g.Parents.Keys) | Should -Be @("$script:fallbackSystemId|B")
    }

    It 'treats two externalIds differing only in case as two resources' {
        # PowerShell's own hashtables would merge these; the ingest does not.
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'a' 'B'), (New-Rel 'A' 'b'))
        $g.Parents.Count | Should -Be 2
        @($g.Nodes.Keys | Sort-Object) | Should -Be @('2|a', '2|A', '2|b', '2|B')
    }

    It 'does nothing at all without a graph (no run in progress)' {
        { Add-CsvNestingEdges -Graph $null -Records @((New-Rel 'A' 'B')) } | Should -Not -Throw
    }
}

Describe 'Add-CsvNestingHolders' {

    It 'collects the Direct holders of a node and nothing else' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @(
            (New-Assign 'A' 'u1'),
            (New-Assign 'A' 'u2'),
            (New-Assign 'unrelated' 'u3')
        )
        @($g.Holders.Keys) | Should -Be @('2|A')
        @($g.Holders['2|A'] | Sort-Object) | Should -Be @('u1', 'u2')
    }

    It 'keeps the holders of one externalId apart per system' {
        # Both systems nest G1 in G2 and both have their own holder of G1. Keyed
        # by the externalId alone the two sets merged, and each system's G2 then
        # inherited the other system's user.
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @(
            (New-Rel 'G1' 'G2' 'GrantsAccessTo' 7), (New-Rel 'G1' 'G2' 'GrantsAccessTo' 8))
        Add-CsvNestingHolders -Graph $g -SystemId 7 -Records @((New-Assign 'G1' 'seven'))
        Add-CsvNestingHolders -Graph $g -SystemId 8 -Records @((New-Assign 'G1' 'eight'))
        @($g.Holders['7|G1']) | Should -Be @('seven')
        @($g.Holders['8|G1']) | Should -Be @('eight')
    }

    It 'notes a resource whose nesting and whose holders name different systems' {
        # It inherits nothing — which looks exactly like an export with no
        # nesting in it, so the run says so instead.
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'G1' 'G2' 'GrantsAccessTo' 7))
        Add-CsvNestingHolders -Graph $g -SystemId 8 -Records @((New-Assign 'G1' 'u1'), (New-Assign 'elsewhere' 'u2'))
        $g.Holders.Count | Should -Be 0
        @($g.Mixed) | Should -Be @('G1')
    }

    It 'ignores an Eligible holder — eligibility is not active access' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u2' 'Eligible'))
        $g.Holders.Count | Should -Be 0
    }

    It 'ignores a supplied Indirect holder, so one does not seed another hop' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u3' 'Indirect'))
        $g.Holders.Count | Should -Be 0
    }

    It 'records the system a batch fed even when the file has no nesting at all' {
        # The Indirect reconcile needs this: it is what clears rows inherited
        # through nesting that has since been removed from the file.
        $g = New-Fixture -Edges @() -Assignments @((New-Assign 'X' 'u1')) -SystemId 5
        $g.Holders.Count | Should -Be 0
        @($g.Systems) | Should -Be @(5)
    }

    It 'collects across batches of one system without duplicating a holder' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u1'))
        Add-CsvNestingHolders -Graph $g -SystemId 2 -Records @((New-Assign 'A' 'u1'), (New-Assign 'A' 'u4'))
        @($g.Holders['2|A'] | Sort-Object) | Should -Be @('u1', 'u4')
        @($g.Systems)                      | Should -Be @(2)
    }

    It 'records every system a batch fed, whether or not its rows matched a node' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u1'))
        Add-CsvNestingHolders -Graph $g -SystemId 9 -Records @((New-Assign 'A' 'u4'))
        @($g.Systems | Sort-Object) | Should -Be @(2, 9)
    }
}

Describe 'Get-CsvNestingOrder' {

    It 'puts every resource after the resources that grant it' {
        # The whole point of the order: a fold along it never needs a set that is
        # not finished yet. D is granted by both B and C, so it must come after
        # both, not merely after one of them.
        $g = New-Fixture -Edges @(
            (New-Rel 'A' 'B'), (New-Rel 'A' 'C'), (New-Rel 'B' 'D'), (New-Rel 'C' 'D')
        ) -Assignments @()
        $order = Get-CsvNestingOrder -Graph $g
        @($order).Count | Should -Be 4
        foreach ($key in $order) {
            foreach ($parent in @($g.Parents[$key])) {
                $order.IndexOf($parent) | Should -BeLessThan $order.IndexOf($key)
            }
        }
    }

    It 'leaves out a cycle and whatever only a cycle grants, and nothing else' {
        # X ∈ Y ∈ X with Z below them: no order can satisfy those three, and the
        # caller recognises exactly them by their absence and walks them instead.
        # The A → B → C chain beside them must still be ordered — a sort that
        # gave up on the whole graph would make every resource pay for one cycle.
        $g = New-Fixture -Edges @(
            (New-Rel 'A' 'B'), (New-Rel 'B' 'C'),
            (New-Rel 'X' 'Y'), (New-Rel 'Y' 'X'), (New-Rel 'Y' 'Z')
        ) -Assignments @()
        $order = Get-CsvNestingOrder -Graph $g
        @($order) | Should -Be @('2|A', '2|B', '2|C')
    }

    It 'counts a repeated nesting row once per row, so the order still completes' {
        # Pending is a count of EDGES, not of distinct parents: a file that lists
        # A → B twice decrements twice, and a sort that decremented once would
        # never release B and would report it as part of a cycle.
        $g = New-Fixture -Edges @((New-Rel 'A' 'B'), (New-Rel 'A' 'B')) -Assignments @()
        $order = Get-CsvNestingOrder -Graph $g
        @($order) | Should -Be @('2|A', '2|B')
    }
}

Describe 'Get-CsvNestingAssignments' {

    It 'gives a resource the holders of the resource that grants it (AC 1)' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u1'))
        $rows = Get-Rows $g
        Get-Pairs $rows | Should -Be @('B/u1')
        $rows[0].assignmentType | Should -Be 'Indirect'
    }

    It 'reaches the far end of a three-deep chain, not just the first hop (AC 2)' {
        # A→B→C: u1 is Direct on A only. An expansion that walked the edges the
        # other way round would return nothing here; one that stopped after a
        # single hop would return B and miss C.
        $g = New-Fixture -Edges @((New-Rel 'A' 'B'), (New-Rel 'B' 'C')) -Assignments @((New-Assign 'A' 'u1'))
        Get-Pairs (Get-CsvNestingAssignments -Graph $g) | Should -Be @('B/u1', 'C/u1')
    }

    It 'adds the holders a resource picks up part-way down a chain' {
        # A→B→C with holders on A AND B. C inherits both — an expansion that
        # reused its grantor's inherited set without folding that grantor's own
        # Direct holders into it would give C only u1.
        $g = New-Fixture -Edges @((New-Rel 'A' 'B'), (New-Rel 'B' 'C')) -Assignments @(
            (New-Assign 'A' 'u1'), (New-Assign 'B' 'u2')
        )
        Get-Pairs (Get-Rows $g) | Should -Be @('B/u1', 'C/u1', 'C/u2')
    }

    It 'carries access into a cycle from the acyclic part above it' {
        # A→B→X with X ∈ Y ∈ X. A and B can be ordered, X and Y cannot, so the
        # two halves are computed by different machinery and have to meet: u1,
        # who holds only A, must still reach both resources of the cycle.
        $g = New-Fixture -Edges @(
            (New-Rel 'A' 'B'), (New-Rel 'B' 'X'), (New-Rel 'X' 'Y'), (New-Rel 'Y' 'X')
        ) -Assignments @((New-Assign 'A' 'u1'))
        Get-Pairs (Get-Rows $g) | Should -Be @('B/u1', 'X/u1', 'Y/u1')
    }

    It 'terminates on a cycle and leaves the direct row the stronger one (AC 3)' {
        # A ∈ B ∈ A. Without the walk's visited set this hangs rather than fails.
        $g = New-Fixture -Edges @((New-Rel 'A' 'B'), (New-Rel 'B' 'A')) -Assignments @((New-Assign 'A' 'u1'))
        Get-Pairs (Get-CsvNestingAssignments -Graph $g) | Should -Be @('B/u1')
    }

    It 'emits one row per gained resource across a diamond, not one per path (AC 4)' {
        # A→B, A→C, B→D, C→D: u1 reaches D by two paths.
        $g = New-Fixture -Edges @(
            (New-Rel 'A' 'B'), (New-Rel 'A' 'C'), (New-Rel 'B' 'D'), (New-Rel 'C' 'D')
        ) -Assignments @((New-Assign 'A' 'u1'))
        Get-Pairs (Get-CsvNestingAssignments -Graph $g) | Should -Be @('B/u1', 'C/u1', 'D/u1')
    }

    It 'says nothing about a user who already holds the resource directly (AC 5)' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @(
            (New-Assign 'A' 'u1'), (New-Assign 'B' 'u1'), (New-Assign 'A' 'u2')
        )
        Get-Pairs (Get-CsvNestingAssignments -Graph $g) | Should -Be @('B/u2')
    }

    It 'expands nothing from a Contains relationship (AC 6)' {
        $g = New-Fixture -Edges @((New-Rel 'BR1' 'G1' 'Contains')) -Assignments @((New-Assign 'BR1' 'u1'))
        (Get-Rows $g).Count | Should -Be 0
    }

    It 'does not propagate an Eligible holder (AC 9)' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @(
            (New-Assign 'A' 'u2' 'Eligible'), (New-Assign 'A' 'u1')
        )
        Get-Pairs (Get-CsvNestingAssignments -Graph $g) | Should -Be @('B/u1')
    }

    It 'never turns a resource''s own Direct holder into an inherited row for itself' {
        # A grants B and has no holders; u1 holds B Direct. A holder set is
        # computed as "own holders plus everything above", because that is what
        # the resources BELOW inherit — so for B itself its own holders have to
        # come back out again, or every Direct row would grow an Indirect twin.
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'B' 'u1'))
        (Get-Rows $g).Count | Should -Be 0
    }

    It 'expands nothing when the nesting involves no holders at all' {
        $g = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'other' 'u1'))
        (Get-Rows $g).Count | Should -Be 0
    }

    It 'expands any resource type, not only groups' {
        $g = New-Fixture -Edges @((New-Rel 'SAP-SINGLE' 'SAP-COMPOSITE')) -Assignments @((New-Assign 'SAP-SINGLE' 'u1'))
        Get-Pairs (Get-Rows $g) | Should -Be @('SAP-COMPOSITE/u1')
    }

    It 'stamps each row with the system of the resource it grants, not of an edge elsewhere (D7)' {
        # A grants B in system 7 and C in system 8. The resource a row is ABOUT
        # decides its system; taking it from the first edge seen for that resource
        # put both rows on system 7.
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @((New-Rel 'A' 'B' 'GrantsAccessTo' 7), (New-Rel 'A' 'C' 'GrantsAccessTo' 8))
        Add-CsvNestingHolders -Graph $g -SystemId 7 -Records @((New-Assign 'A' 'u1'))
        Add-CsvNestingHolders -Graph $g -SystemId 8 -Records @((New-Assign 'A' 'u2'))
        Get-SystemPairs (Get-Rows $g) | Should -Be @('7/B/u1', '8/C/u2')
    }

    # The two-systems-in-one-import case, end to end through the expansion: both
    # systems nest G1 in G2 and each has its own Direct holder of G1.
    It 'expands each system''s nesting over that system''s holders only' {
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @(
            (New-Rel 'G1' 'G2' 'GrantsAccessTo' 7), (New-Rel 'G1' 'G2' 'GrantsAccessTo' 8))
        Add-CsvNestingHolders -Graph $g -SystemId 7 -Records @((New-Assign 'G1' 'seven'))
        Add-CsvNestingHolders -Graph $g -SystemId 8 -Records @((New-Assign 'G1' 'eight'))
        Get-SystemPairs (Get-Rows $g) | Should -Be @('7/G2/seven', '8/G2/eight')
    }

    It 'does not carry a chain across a system that shares its ids' {
        # System 7 nests G1 → G2 → G3; system 8 has its own G2 with its own
        # holder. Keyed by externalId alone, u8 reached G3 through system 7's
        # second hop.
        $g = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $g -Records @(
            (New-Rel 'G1' 'G2' 'GrantsAccessTo' 7),
            (New-Rel 'G2' 'G3' 'GrantsAccessTo' 7),
            (New-Rel 'X' 'G2' 'GrantsAccessTo' 8))
        Add-CsvNestingHolders -Graph $g -SystemId 7 -Records @((New-Assign 'G1' 'u7'))
        Add-CsvNestingHolders -Graph $g -SystemId 8 -Records @((New-Assign 'X' 'u8'))
        Get-SystemPairs (Get-Rows $g) | Should -Be @('7/G2/u7', '7/G3/u7', '8/G2/u8')
    }

    It 'returns an empty, enumerable result for an empty graph (AC 10)' {
        (Get-Rows (New-CsvNestingGraph)).Count | Should -Be 0
    }

    It 'returns nothing at all without a graph' {
        @(Get-CsvNestingAssignments -Graph $null).Count | Should -Be 0
    }
}

# ─── Cost: each resource's holder set is computed once ───────────
#
# The reason this is a test and not a comment: computing it per target, by
# re-walking every ancestor, is quadratic, and the load fixture's accidental
# 10,000-deep chain showed what that costs — the import spent its whole job
# timeout expanding it. The budget below is deliberately loose (the fold does
# this in well under a second); it is not a benchmark, it is the line between
# "linear" and "does not finish".
Describe 'Get-CsvNestingAssignments — a 10,000-edge chain' {
    BeforeAll {
        $script:chainDepth = 10000
        $script:chainGraph = New-CsvNestingGraph
        $edges = [System.Collections.Generic.List[object]]::new($script:chainDepth)
        for ($i = 0; $i -lt $script:chainDepth; $i++) {
            $edges.Add(@{
                _systemId        = 2
                parentExternalId = "R$i"
                childExternalId  = "R$($i + 1)"
                relationshipType = 'GrantsAccessTo'
            })
        }
        Add-CsvNestingEdges -Graph $script:chainGraph -Records $edges
        # One Direct holder, at the top of the chain: every resource below it
        # inherits exactly that user, so the closure is one row per edge.
        Add-CsvNestingHolders -Graph $script:chainGraph -SystemId 2 -Records @((New-Assign 'R0' 'u1'))
    }

    It "expands the whole closure within the time budget" {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $rows = @(Get-CsvNestingAssignments -Graph $script:chainGraph)
        $sw.Stop()
        # One row per resource below the head — the closure, not a row per path.
        $rows.Count | Should -Be $script:chainDepth
        @($rows | Where-Object { $_.principalExternalId -ne 'u1' }).Count | Should -Be 0
        @($rows.resourceExternalId | Sort-Object -Unique).Count | Should -Be $script:chainDepth
        $sw.Elapsed.TotalSeconds | Should -BeLessThan 30
    }
}

Describe 'Sync-CsvNestedAccess' {
    BeforeEach {
        $script:posted = [System.Collections.Generic.List[object]]::new()
        $script:reconciled = [System.Collections.Generic.List[object]]::new()
        Mock Update-CrawlerProgress { }
        Mock Get-CrawlerServerTime { '2026-11-24T10:00:00.0000000Z' }
        Mock Invoke-IngestAPI {
            $script:posted.Add([pscustomobject]@{ Endpoint = $Endpoint; Body = $Body })
            @{ inserted = @($Body.records).Count; updated = 0 }
        }
        Mock Invoke-CrawlerReconcile {
            $script:reconciled.Add([pscustomobject]@{ Endpoint = $Endpoint; SystemId = $SystemId; Scope = $Scope; Before = $Before })
            0
        }
    }

    It 'streams the inherited rows as Indirect and reconciles that scope afterwards' {
        $script:CsvNesting = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u1'))
        Sync-CsvNestedAccess

        $script:posted.Count | Should -Be 1
        $script:posted[0].Endpoint          | Should -Be 'ingest/resource-assignments'
        $script:posted[0].Body.systemId     | Should -Be 2
        $script:posted[0].Body.syncMode     | Should -Be 'delta'
        $script:posted[0].Body.scope.assignmentType | Should -Be 'Indirect'
        $script:posted[0].Body.idPrefix     | Should -Be 'CSV-resource-assignments'
        @($script:posted[0].Body.records).Count | Should -Be 1
        $rec = @($script:posted[0].Body.records)[0]
        $rec.resourceExternalId  | Should -Be 'B'
        $rec.principalExternalId | Should -Be 'u1'
        $rec.assignmentType      | Should -Be 'Indirect'
        # _systemId is the envelope's job — sent on the record it would be stored
        # as an extended attribute.
        $rec.ContainsKey('_systemId') | Should -BeFalse

        $script:reconciled.Count | Should -Be 1
        $script:reconciled[0].Endpoint | Should -Be 'ingest/resource-assignments'
        $script:reconciled[0].SystemId | Should -Be 2
        $script:reconciled[0].Scope.assignmentType | Should -Be 'Indirect'
        # The bound read before step 6 wrote anything — not a clock read here,
        # after it, which made every user-supplied Indirect row step 6 had just
        # written look stale and reconciled it away (AC 8).
        $script:reconciled[0].Before | Should -Be $script:FixtureBefore
        Should -Invoke Get-CrawlerServerTime -Exactly 0
    }

    It 'still reconciles when the nesting is gone, so inherited rows do not linger (AC 7)' {
        $script:CsvNesting = New-Fixture -Edges @() -Assignments @((New-Assign 'A' 'u1'))
        Sync-CsvNestedAccess
        $script:posted.Count | Should -Be 0
        $script:reconciled.Count | Should -Be 1
        $script:reconciled[0].SystemId | Should -Be 2
        $script:reconciled[0].Scope.assignmentType | Should -Be 'Indirect'
    }

    It 'reconciles a system named only by an edge as well as the ones assignments fed' {
        # The nesting is system 7's; system 2 has assignment rows and no nesting
        # of its own. Both have an Indirect scope to reconcile — 7's computed
        # this run, 2's left over from a run when it still had nesting.
        $script:CsvNesting = New-CsvNestingGraph
        $script:CsvNesting.Before = $script:FixtureBefore
        Add-CsvNestingEdges -Graph $script:CsvNesting -Records @((New-Rel 'A' 'B' 'GrantsAccessTo' 7))
        Add-CsvNestingHolders -Graph $script:CsvNesting -SystemId 7 -Records @((New-Assign 'A' 'u1'))
        Add-CsvNestingHolders -Graph $script:CsvNesting -SystemId 2 -Records @((New-Assign 'elsewhere' 'u9'))
        Sync-CsvNestedAccess
        @($script:posted).Count | Should -Be 1
        $script:posted[0].Body.systemId | Should -Be 7
        @($script:reconciled.SystemId | Sort-Object) | Should -Be @(2, 7)
    }

    It 'reconciles a system whose nesting produced no row at all this run' {
        # The edge names system 7, but the Direct holders of A were read for
        # system 2 — so system 7 inherits nothing now, and last run's inherited
        # rows for it still have to go. Reconciling only the systems rows were
        # SENT to leaves them behind forever.
        $script:CsvNesting = New-CsvNestingGraph
        $script:CsvNesting.Before = $script:FixtureBefore
        Add-CsvNestingEdges -Graph $script:CsvNesting -Records @((New-Rel 'A' 'B' 'GrantsAccessTo' 7))
        Add-CsvNestingHolders -Graph $script:CsvNesting -SystemId 2 -Records @((New-Assign 'A' 'u1'))
        Sync-CsvNestedAccess
        @($script:posted).Count | Should -Be 0
        @($script:reconciled.SystemId | Sort-Object) | Should -Be @(2, 7)
    }

    It 'warns about a resource nested in one system and held in another' {
        $script:written = [System.Collections.Generic.List[string]]::new()
        Mock Write-Host { $script:written.Add([string]$Object) }
        $script:CsvNesting = New-CsvNestingGraph
        $script:CsvNesting.Before = $script:FixtureBefore
        Add-CsvNestingEdges -Graph $script:CsvNesting -Records @((New-Rel 'A' 'B' 'GrantsAccessTo' 7))
        Add-CsvNestingHolders -Graph $script:CsvNesting -SystemId 2 -Records @((New-Assign 'A' 'u1'))
        Sync-CsvNestedAccess
        @($script:written) -join "`n" | Should -Match 'WARNING: 1 resource\(s\).*\(e\.g\. A\)'
    }

    It 'says nothing of the sort when every holder is in its resource''s own system' {
        $script:written = [System.Collections.Generic.List[string]]::new()
        Mock Write-Host { $script:written.Add([string]$Object) }
        $script:CsvNesting = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u1'))
        Sync-CsvNestedAccess
        @($script:written) -join "`n" | Should -Not -Match 'WARNING'
    }

    It 'does nothing when the assignments run fed no system — a run that read nothing never deletes' {
        $script:CsvNesting = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @()
        $script:CsvNesting.Systems.Clear()
        Sync-CsvNestedAccess
        $script:posted.Count     | Should -Be 0
        $script:reconciled.Count | Should -Be 0
        Should -Invoke Get-CrawlerServerTime -Exactly 0
    }

    It 'does nothing without a bound — it never reconciles against a clock read after step 6' {
        $script:CsvNesting = New-Fixture -Edges @((New-Rel 'A' 'B')) -Assignments @((New-Assign 'A' 'u1'))
        $script:CsvNesting.Before = $null
        Sync-CsvNestedAccess
        $script:posted.Count     | Should -Be 0
        $script:reconciled.Count | Should -Be 0
        Should -Invoke Get-CrawlerServerTime -Exactly 0
    }

    It 'does nothing when no run is in progress' {
        $script:CsvNesting = $null
        { Sync-CsvNestedAccess } | Should -Not -Throw
        $script:reconciled.Count | Should -Be 0
    }
}

# ─── Two consecutive full syncs, against a stand-in row store ────
#
# Step 6 (Assignments.csv) and step 6b (the expansion) both write assignments,
# and between them they reconcile every assignment type exactly once. Nothing
# below asserts "which scope did you pass" — the earlier Describes do that. These
# assert the OUTCOME over two runs, which is the only level at which the bug
# this exists for is visible: with step 6 reconciling unscoped (#1717 as merged),
# every assertion about scopes still passed while each run deleted and re-created
# every computed row.
#
# $script:store stands in for the server's rows and models the two rules the
# reconcile contract rests on — a write stamps `updatedAt`, and a reconcile
# deletes the rows of its (system, scope) whose `updatedAt` predates its `before`
# (tools/crawlers/shared/Invoke-CrawlerIngestStream.ps1 → Invoke-CrawlerReconcile,
# app/api/src/ingest/reconcile). `Created` is kept per row so "survived" can be
# told apart from "deleted and written again", which is the whole point.
Describe 'CSV crawler — a second full sync of unchanged nesting' {
    BeforeAll {
        $script:csvRoot = Join-Path $TestDrive 'twosync'
        New-Item -ItemType Directory -Path $script:csvRoot -Force | Out-Null

        function Write-RunFiles {
            param([string[]]$Assignments, [string[]]$Relationships)
            Set-Content -Path (Join-Path $script:csvRoot 'Assignments.csv') -Encoding utf8 -Value (
                @('ResourceExternalId;UserExternalId;AssignmentType') + $Assignments)
            Set-Content -Path (Join-Path $script:csvRoot 'ResourceRelationships.csv') -Encoding utf8 -Value (
                @('ParentExternalId;ChildExternalId;RelationshipType') + $Relationships)
        }
        # The declared fixture: one system holding a Direct row, an Eligible row,
        # a SUPPLIED Indirect row, and a nested group (A grants B) that makes the
        # Direct holder of A an inherited holder of B.
        function Write-BaselineFiles {
            Write-RunFiles -Assignments @('A;u1;Direct', 'A;u2;Eligible', 'B;u9;Indirect') -Relationships @('A;B;GrantsAccessTo')
        }
        # One full crawl of steps 4, 6 and 6b, with a fresh graph as the entry
        # point builds one per run. Users/Resources are left out: the store models
        # resource-assignments only, and no phase between them touches that table.
        function Invoke-CsvFullSync {
            $script:CsvNesting = New-CsvNestingGraph
            Sync-CsvRelationships
            Sync-CsvAssignments
            Sync-CsvNestedAccess
        }
        # "<resource>/<principal>/<type>" for every stored row, sorted.
        function Get-StoredRows {
            @($script:store) | ForEach-Object { "$($_.Resource)/$($_.Principal)/$($_.Type)" } | Sort-Object
        }
        function Get-StoredRow {
            param([string]$Key)
            @($script:store | Where-Object { "$($_.Resource)/$($_.Principal)/$($_.Type)" -eq $Key })[0]
        }
    }

    BeforeEach {
        $script:CsvFolder        = $script:csvRoot
        $script:Delimiter        = ';'
        $script:CsvFileSettings  = @{}
        $script:systemLookup     = @{}
        $script:store   = [System.Collections.Generic.List[object]]::new()
        $script:deleted = [System.Collections.Generic.List[string]]::new()
        $script:clock   = 0
        Mock Update-CrawlerProgress { }
        Mock Write-Host { }
        # Every clock read advances time, so a bound read at the wrong moment
        # orders differently against the writes and the outcome changes.
        Mock Get-CrawlerServerTime { $script:clock++; [string]$script:clock }
        Mock Invoke-IngestAPI {
            if ($Endpoint -ne 'ingest/resource-assignments') { return @{ inserted = 0; updated = 0 } }
            $script:clock++
            $inserted = 0
            foreach ($rec in @($Body.records)) {
                $row = @($script:store | Where-Object {
                    $_.SystemId -eq $Body.systemId -and $_.Resource -ceq $rec.resourceExternalId -and
                    $_.Principal -ceq $rec.principalExternalId -and $_.Type -ceq $rec.assignmentType
                })[0]
                if ($row) { $row.Updated = $script:clock }
                else {
                    $script:store.Add([pscustomobject]@{
                        SystemId = $Body.systemId; Resource = $rec.resourceExternalId
                        Principal = $rec.principalExternalId; Type = $rec.assignmentType
                        Created = $script:clock; Updated = $script:clock
                    })
                    $inserted++
                }
            }
            @{ inserted = $inserted; updated = @($Body.records).Count - $inserted }
        }
        Mock Invoke-CrawlerReconcile {
            $bound = [int]$Before
            $stale = @($script:store | Where-Object {
                $_.SystemId -eq $SystemId -and $_.Updated -lt $bound -and
                (-not $Scope.assignmentType -or $_.Type -ceq $Scope.assignmentType)
            })
            foreach ($r in $stale) {
                $script:deleted.Add("$($r.Resource)/$($r.Principal)/$($r.Type)")
                [void]$script:store.Remove($r)
            }
            $stale.Count
        }
    }

    It 'stores the declared rows plus the computed one on the first run' {
        Write-BaselineFiles
        Invoke-CsvFullSync
        Get-StoredRows | Should -Be @('A/u1/Direct', 'A/u2/Eligible', 'B/u1/Indirect', 'B/u9/Indirect')
        $script:deleted.Count | Should -Be 0
    }

    # The regression this whole change exists for. Step 6 reconciling the Indirect
    # scope — its bound is its own, and it runs before step 6b writes anything —
    # finds last run's computed B/u1 untouched (Assignments.csv does not contain
    # it) and deletes it; step 6b then re-creates it. Every full sync would delete
    # and re-create all inherited access.
    It 'deletes nothing on a second, identical run — and does not re-create the computed row' {
        Write-BaselineFiles
        Invoke-CsvFullSync
        $firstCreated = @{}
        foreach ($k in Get-StoredRows) { $firstCreated[$k] = (Get-StoredRow $k).Created }

        Invoke-CsvFullSync

        @($script:deleted) | Should -Be @()
        Get-StoredRows | Should -Be @('A/u1/Direct', 'A/u2/Eligible', 'B/u1/Indirect', 'B/u9/Indirect')
        # Same rows, not replacements: a delete-and-re-create loses the history
        # the matrix shows and makes the access read as removed in between.
        foreach ($k in Get-StoredRows) { (Get-StoredRow $k).Created | Should -Be $firstCreated[$k] }
        # It was still touched — a run that stopped writing it would also pass the
        # assertions above, and then lose it to the first run that did reconcile.
        (Get-StoredRow 'B/u1/Indirect').Updated | Should -BeGreaterThan $firstCreated['B/u1/Indirect']
    }

    It 'removes a supplied Indirect row dropped from Assignments.csv' {
        Write-BaselineFiles
        Invoke-CsvFullSync
        Write-RunFiles -Assignments @('A;u1;Direct', 'A;u2;Eligible') -Relationships @('A;B;GrantsAccessTo')
        Invoke-CsvFullSync
        @($script:deleted) | Should -Be @('B/u9/Indirect')
        Get-StoredRows | Should -Be @('A/u1/Direct', 'A/u2/Eligible', 'B/u1/Indirect')
    }

    It 'removes a computed row once its nesting edge is gone' {
        Write-BaselineFiles
        Invoke-CsvFullSync
        Write-RunFiles -Assignments @('A;u1;Direct', 'A;u2;Eligible', 'B;u9;Indirect') -Relationships @()
        Invoke-CsvFullSync
        @($script:deleted) | Should -Be @('B/u1/Indirect')
        Get-StoredRows | Should -Be @('A/u1/Direct', 'A/u2/Eligible', 'B/u9/Indirect')
    }

    It 'removes an Eligible row that vanished from Assignments.csv (#1687)' {
        Write-BaselineFiles
        Invoke-CsvFullSync
        Write-RunFiles -Assignments @('A;u1;Direct', 'B;u9;Indirect') -Relationships @('A;B;GrantsAccessTo')
        Invoke-CsvFullSync
        @($script:deleted) | Should -Be @('A/u2/Eligible')
        Get-StoredRows | Should -Be @('A/u1/Direct', 'B/u1/Indirect', 'B/u9/Indirect')
    }

    It 'removes a Direct row that vanished, and the access it was inheriting' {
        Write-BaselineFiles
        Invoke-CsvFullSync
        Write-RunFiles -Assignments @('A;u2;Eligible', 'B;u9;Indirect') -Relationships @('A;B;GrantsAccessTo')
        Invoke-CsvFullSync
        @($script:deleted | Sort-Object) | Should -Be @('A/u1/Direct', 'B/u1/Indirect')
        Get-StoredRows | Should -Be @('A/u2/Eligible', 'B/u9/Indirect')
    }

    # The fail-safe, end to end: an Assignments.csv that yields nothing feeds no
    # system, so neither step reconciles and a run that read nothing deletes
    # nothing — including the computed rows only step 6b knows about.
    It 'deletes nothing at all when Assignments.csv reads empty' {
        Write-BaselineFiles
        Invoke-CsvFullSync
        Write-RunFiles -Assignments @() -Relationships @('A;B;GrantsAccessTo')
        Invoke-CsvFullSync
        @($script:deleted) | Should -Be @()
        Get-StoredRows | Should -Be @('A/u1/Direct', 'A/u2/Eligible', 'B/u1/Indirect', 'B/u9/Indirect')
    }
}

Describe 'Add-CsvNestingStreamBatch' {
    BeforeEach {
        $script:tick = 0
        Mock Get-CrawlerServerTime { $script:tick++; "2026-11-24T10:00:0$($script:tick).0000000Z" }
    }

    It 'reads the reconcile bound on the first batch only, and still collects every batch' {
        $script:CsvNesting = New-CsvNestingGraph
        Add-CsvNestingEdges -Graph $script:CsvNesting -Records @((New-Rel 'A' 'B'))
        Add-CsvNestingStreamBatch -SystemId 2 -Records @((New-Assign 'A' 'u1'))
        Add-CsvNestingStreamBatch -SystemId 2 -Records @((New-Assign 'A' 'u4'))
        Add-CsvNestingStreamBatch -SystemId 9 -Records @((New-Assign 'other' 'u5'))
        # the FIRST reading: a later one would be newer than rows already sent
        $script:CsvNesting.Before | Should -Be '2026-11-24T10:00:01.0000000Z'
        Should -Invoke Get-CrawlerServerTime -Exactly 1
        @($script:CsvNesting.Holders['2|A'] | Sort-Object) | Should -Be @('u1', 'u4')
        @($script:CsvNesting.Systems | Sort-Object)        | Should -Be @(2, 9)
    }

    It 'does nothing, and reads no clock, when no run is in progress' {
        $script:CsvNesting = $null
        { Add-CsvNestingStreamBatch -SystemId 2 -Records @((New-Assign 'A' 'u1')) } | Should -Not -Throw
        Should -Invoke Get-CrawlerServerTime -Exactly 0
    }
}
