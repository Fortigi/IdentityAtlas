<#
.SYNOPSIS
    Inherited access through nested resources, for the CSV crawler.

.DESCRIPTION
    The CSV crawler stores nesting (ResourceRelationships.csv) but nothing used
    to turn it into access: the matrix reads a declared-only matview and never
    walks nesting itself, so someone who held group B only through membership of
    group A simply did not appear on B. An Active Directory export — where
    nested groups are the norm — therefore under-reported who has access, which
    is the worst failure an access-review tool has. The Entra ID and SCIM
    crawlers already materialise the inherited rows at crawl time; this is the
    same capability for any CSV source (AD, LDAP, SAP composite roles).

    WHICH ROWS COUNT AS NESTING. Only `GrantsAccessTo`, whose documented meaning
    IS the expansion rule — "holding the parent implies access to the child".
    `Contains` is never expanded: in a CSV it also means a business role's
    resource grants, and `ResourceType` is free-form, so the two uses cannot be
    told apart. Direction: PARENT is the resource held, CHILD is the resource its
    holders gain — for AD nesting, parent = the member group, child = the
    containing group.

    Only `Direct` holders propagate (an `Eligible`, PIM-style membership is not
    active access), and a user-supplied `Indirect` row never seeds another hop —
    both mirroring ConvertTo-EntraNestedGroupIndirectAssignments. Someone who
    holds a resource both directly and by inheritance keeps the one `Direct` row:
    it is the stronger statement.

    A RESOURCE IS (systemId, externalId), NEVER externalId ALONE. One CSV import
    can feed several systems and nothing stops two of them using the same id, so
    every dictionary here is keyed by the pair: an edge connects resources of its
    own system only, holders are collected per system, and each computed row
    carries the system of the resource it grants. Keyed by the id alone, two
    systems' Direct holders merged into one set and system A's users were handed
    access to system B's resource, while every computed row for an id took the
    system of the FIRST edge that happened to mention it.

    ONE PASS, NOT ONE WALK PER RESOURCE. Every resource with an incoming edge
    needs its inherited holder set, and computing them one at a time re-walks
    every ancestor per resource — quadratic, and a chain deep enough (the load
    fixture once fused its 2,000 chains into one 10,000 deep) spends a whole job
    timeout on it. So the sets are computed ONCE each, folded along a topological
    order of the graph (Get-CsvNestingOrder → Get-CsvNestingHolderSets): every
    resource is reached after the resources that grant it, so its set is a union
    of sets already finished.

    A cycle has no topological order, so the resources inside one — and only
    those, plus the ones reachable only through them — are left out of that fold
    and fall back to Get-NestedGroupUserSet (tools/crawlers/shared/), the
    cycle-safe closure walk every crawler materialises from. It takes a "walk
    into these next" adjacency, so the graph here is built REVERSED — per edge,
    Parents[child] += parent — and the walk from a target climbs to everything
    that grants it. The fallback is handed the finished sets as its direct users
    and only the unordered part of the graph to climb, so it stops at the first
    resource the fold already settled.

    WHAT IT COSTS. The graph comes from ResourceRelationships.csv (small). During
    the existing Assignments.csv stream, holder sets are collected only for
    resources that are nodes of that graph, so an export with no `GrantsAccessTo`
    row collects nothing at all and the 40M-row case is untouched. There is no
    second pass over Assignments.csv, and the computed rows are handed to the
    ingest streams as they are produced rather than collected into one list
    first.

    Dot-sourced into Start-CSVCrawler.ps1's scope like the other CSVCrawler.*
    files, and reads the crawler's state at call time:
      $script:CsvNesting       → the graph, created once per run
      $SystemType              → the deterministic idPrefix
      $fallbackSystemId        → the system a row without one belongs to
      $script:CsvStreamBatchSize → the streamed batch size (CSVCrawler.Phases.ps1)
      $script:CsvNestingRelationshipType → the expanded type (CSVCrawler.Transform.ps1)
#>

# The nested-group closure walk is shared with every other crawler that
# materialises Indirect assignments — see tools/crawlers/shared/. Used here only
# for the resources a cycle leaves out of the topological fold.
. (Join-Path $PSScriptRoot '..' 'shared' 'Get-NestedGroupUserSet.ps1')

# The one relationshipType that means "holding the parent grants the child" is
# $script:CsvNestingRelationshipType, declared with the rest of the relationship
# vocabulary in CSVCrawler.Transform.ps1 (dot-sourced before this file) so the
# type this file expands and the types the phase reconciles cannot drift apart.

# The reconcile + full-sync scope of every row this file computes. Built from
# $script:CsvAssignmentTypeInherited (the assignment vocabulary in
# CSVCrawler.Transform.ps1, dot-sourced before this file) so the type this step
# emits, the scope it reconciles, and the type step 6 deliberately leaves alone
# cannot drift apart.
$script:CsvIndirectScope = @{ assignmentType = $script:CsvAssignmentTypeInherited }

# ─── The graph ───────────────────────────────────────────────────
# The key of one resource in the graph: its system AND its externalId. The first
# `|` ends the system id, which is an integer, so two different pairs can never
# produce the same key.
#
# Declared once and used for every dictionary below. The per-record loops build
# the prefix of a whole batch with it (-ExternalId '') and concatenate, so the
# format still lives in exactly one place while a 40M-row stream pays no
# per-record function call.
function Get-CsvNestingKey {
    [CmdletBinding()]
    [OutputType([string])]
    param([int]$SystemId, [string]$ExternalId)
    return "$SystemId|$ExternalId"
}

# Ordinal dictionaries, not @{}: PowerShell's hashtables compare keys
# case-INsensitively, which would merge two resources whose externalIds differ
# only in case into one node — the ingest keys them apart, so the expansion must
# too (the same reason Get-CsvDedupedBatch uses an ordinal Dictionary).
function New-CsvNestingGraph {
    [CmdletBinding()]
    param()
    return [pscustomobject]@{
        # child key → the resource keys whose holders gain it
        Parents = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
        # every key on either side of an edge → { SystemId; ExternalId }: the only
        # resources whose holders are worth collecting, and what turns a key back
        # into the row it produces
        Nodes   = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
        # node key → its Direct holders, collected during the stream
        Holders = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
        # the externalIds of Nodes, system stripped — only to tell "this resource
        # is nested nowhere" apart from "it is nested in another system", which
        # is a mistake in the files worth a warning (see Add-CsvNestingHolders)
        Ids     = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
        # the externalIds that really are in that state this run
        Mixed   = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
        # the systems the assignments phase fed; empty means it read nothing,
        # and nothing may then be reconciled away
        Systems = [System.Collections.Generic.HashSet[int]]::new()
        # the systems a nesting edge named. Reconciled too, even when this run
        # computed no row for one: a system whose holders moved elsewhere has
        # last run's inherited rows to clear and no row of its own to send
        EdgeSystems = [System.Collections.Generic.HashSet[int]]::new()
        # the API clock read before the assignments phase sent its first row —
        # the bound of the Indirect reconcile (see Sync-CsvNestedAccess)
        Before  = $null
    }
}

# Record the GrantsAccessTo edges of one ResourceRelationships.csv in the graph.
# Records are the shaped relationship records, so they still carry _systemId.
# A self-loop is dropped: it grants its own holders nothing, and would only make
# the walk's visited set do the work.
#
# BOTH ENDS BELONG TO THE EDGE'S OWN SYSTEM — the row names one system, and the
# resources it links are that system's. An id a second system also uses is a
# second resource, with its own holders and its own computed rows.
function Add-CsvNestingEdges {
    [CmdletBinding()]
    param($Graph, $Records)
    if (-not $Graph) { return }
    foreach ($r in $Records) {
        if ($r['relationshipType'] -ne $script:CsvNestingRelationshipType) { continue }
        $parent = [string]$r['parentExternalId']
        $child  = [string]$r['childExternalId']
        if (-not $parent -or -not $child -or $parent -ceq $child) { continue }
        # The same resolution Send-GroupedBySystem applies to the rows themselves.
        $sid = [int]$r['_systemId']
        if ($sid -le 0) { $sid = $fallbackSystemId }
        $parentKey = Get-CsvNestingKey -SystemId $sid -ExternalId $parent
        $childKey  = Get-CsvNestingKey -SystemId $sid -ExternalId $child
        $parents = $null
        if (-not $Graph.Parents.TryGetValue($childKey, [ref]$parents)) {
            $parents = [System.Collections.Generic.List[string]]::new()
            $Graph.Parents[$childKey] = $parents
        }
        $parents.Add($parentKey)
        $Graph.Nodes[$parentKey] = [pscustomobject]@{ SystemId = $sid; ExternalId = $parent }
        $Graph.Nodes[$childKey]  = [pscustomobject]@{ SystemId = $sid; ExternalId = $child }
        [void]$Graph.Ids.Add($parent)
        [void]$Graph.Ids.Add($child)
        [void]$Graph.EdgeSystems.Add($sid)
    }
}

# Collect the Direct holders of the graph's nodes out of one shaped
# Assignments.csv batch, and note the system that batch fed. A batch is one
# system's rows (ConvertTo-CsvStreamBatch groups them), so its key prefix is
# built once and every lookup is a concatenation.
#
# The system is recorded whatever the graph holds, because the Indirect
# reconcile needs it even when the file has no nesting at all — that is what
# clears rows inherited through nesting that has since been removed. The
# per-record pass is skipped entirely when there are no nodes, so a file without
# a single GrantsAccessTo row pays one hashtable write per system per batch.
function Add-CsvNestingHolders {
    [CmdletBinding()]
    param($Graph, [int]$SystemId, $Records)
    if (-not $Graph) { return }
    [void]$Graph.Systems.Add($SystemId)
    if ($Graph.Nodes.Count -eq 0) { return }
    $nodes      = $Graph.Nodes
    $holders    = $Graph.Holders
    $ids        = $Graph.Ids
    $directType = $script:CsvAssignmentTypeDefault
    $prefix     = Get-CsvNestingKey -SystemId $SystemId -ExternalId ''
    foreach ($rec in $Records) {
        if ($rec['assignmentType'] -ne $directType) { continue }
        $res = [string]$rec['resourceExternalId']
        $key = $prefix + $res
        if (-not $nodes.ContainsKey($key)) {
            # Nested in ANOTHER system. Worth recording: a SystemName that
            # differs between the two files inherits nothing at all, silently,
            # and that looks exactly like an export with no nesting in it.
            if ($ids.Contains($res)) { [void]$Graph.Mixed.Add($res) }
            continue
        }
        $set = $null
        if (-not $holders.TryGetValue($key, [ref]$set)) {
            $set = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
            $holders[$key] = $set
        }
        [void]$set.Add([string]$rec['principalExternalId'])
    }
}

# The Assignments.csv stream's collect hook (Sync-CsvStreamedFile -Spec.Collect).
# Takes the graph from the crawler's scope so the stream spec stays a plain
# data table, and does nothing when no run is in progress — which is what keeps
# every other phase, and every test that drives one, unchanged.
#
# The first call also reads the API clock into the graph. The hook runs on each
# shaped batch BEFORE that batch is handed to its stream, so the first call is
# earlier than any row step 6 writes: every Indirect row Assignments.csv still
# declares is touched after this bound, and survives the step 6b reconcile.
function Add-CsvNestingStreamBatch {
    [CmdletBinding()]
    param([int]$SystemId, $Records)
    $graph = $script:CsvNesting
    if (-not $graph) { return }
    if (-not $graph.Before) { $graph.Before = Get-CrawlerServerTime }
    Add-CsvNestingHolders -Graph $graph -SystemId $SystemId -Records $Records
}

# ─── The expansion ───────────────────────────────────────────────
# A topological order of the graph: every resource comes after every resource
# that grants it, so one fold over it computes each inherited holder set from
# sets that are already finished. Kahn's algorithm, iterative — a chain 10,000
# deep must not recurse.
#
# A cycle has no topological order, so its resources (and the ones reachable only
# through them) are LEFT OUT of the result. The caller recognises them by their
# absence and falls back to the shared closure walk for those only.
function Get-CsvNestingOrder {
    [CmdletBinding()]
    param($Graph)
    $index = Get-CsvNestingChildIndex -Graph $Graph
    $pending  = $index.Pending
    $children = $index.Children
    $order = [System.Collections.Generic.List[string]]::new($Graph.Nodes.Count)
    $ready = [System.Collections.Generic.Queue[string]]::new()
    foreach ($key in $Graph.Nodes.Keys) {
        if (-not $pending.ContainsKey($key)) { $ready.Enqueue($key) }
    }
    while ($ready.Count -gt 0) {
        $key = $ready.Dequeue()
        $order.Add($key)
        $kids = $null
        if (-not $children.TryGetValue($key, [ref]$kids)) { continue }
        foreach ($kid in $kids) {
            $left = $pending[$kid] - 1
            $pending[$kid] = $left
            if ($left -eq 0) { $ready.Enqueue($kid) }
        }
    }
    return , $order
}

# The forward view of the graph, which only the topological sort needs:
#   Children → resource key → the resource keys its holders gain directly
#   Pending  → resource key → how many of its granting edges are not folded yet
# One entry per EDGE, duplicates included, so a file that repeats a nesting row
# decrements as many times as it counted.
function Get-CsvNestingChildIndex {
    [CmdletBinding()]
    param($Graph)
    $children = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
    $pending  = [System.Collections.Generic.Dictionary[string, int]]::new([System.StringComparer]::Ordinal)
    foreach ($entry in $Graph.Parents.GetEnumerator()) {
        $pending[$entry.Key] = $entry.Value.Count
        foreach ($parentKey in $entry.Value) {
            $kids = $null
            if (-not $children.TryGetValue($parentKey, [ref]$kids)) {
                $kids = [System.Collections.Generic.List[string]]::new()
                $children[$parentKey] = $kids
            }
            $kids.Add($entry.Key)
        }
    }
    return @{ Children = $children; Pending = $pending }
}

# Each ordered resource's holder set: its own Direct holders PLUS everything its
# granting resources already accumulated — computed once, in the order the sort
# gives, so no ancestor is ever walked twice.
#
# A resource's own Direct holders are part of its set because that is what the
# resources IT grants inherit. For the resource itself they are subtracted again
# when the rows are produced (whoever holds it Direct gets no Indirect row for
# it), so the set doubles as the inherited set of the resource it belongs to.
#
# Keeping every set is the memo, and the memory it costs is the point: one pass
# instead of one climb per resource. Only the sets stay — the rows they produce
# are streamed out, not collected.
function Get-CsvNestingHolderSets {
    [CmdletBinding()]
    param($Graph, $Order)
    $sets = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
    foreach ($key in $Order) {
        $own = $null
        [void]$Graph.Holders.TryGetValue($key, [ref]$own)
        $parents = $null
        [void]$Graph.Parents.TryGetValue($key, [ref]$parents)
        # A resource with one grantor and no Direct holders of its own inherits
        # exactly its grantor's set. SHARED, not copied — which is what keeps a
        # chain 10,000 deep to one set instead of 10,000 identical ones. Safe
        # because a set is never touched again once it is stored: the branch
        # below always builds a fresh one.
        if (-not $own -and $parents.Count -eq 1) { $sets[$key] = $sets[$parents[0]]; continue }
        $set = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
        if ($own) { $set.UnionWith($own) }
        if ($parents) {
            foreach ($parentKey in $parents) { $set.UnionWith($sets[$parentKey]) }
        }
        $sets[$key] = $set
    }
    return $sets
}

# The inputs Get-NestedGroupUserSet needs for the resources a cycle left
# unordered, bounded to that part of the graph: a resource the fold DID settle
# contributes its finished set as a "direct" user set and is absent from the
# adjacency, so the walk takes its whole closure in one step and never climbs
# past it. Only the unordered resources are walked through, which is the cyclic
# region itself.
function Get-CsvNestingCycleInputs {
    [CmdletBinding()]
    param($Graph, $Sets)
    $users = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
    $climb = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::Ordinal)
    foreach ($key in $Graph.Nodes.Keys) {
        $settled = $null
        if ($Sets.TryGetValue($key, [ref]$settled)) { $users[$key] = $settled; continue }
        $own = $null
        if ($Graph.Holders.TryGetValue($key, [ref]$own)) { $users[$key] = $own }
        $parents = $null
        if ($Graph.Parents.TryGetValue($key, [ref]$parents)) { $climb[$key] = $parents }
    }
    return @{ DirectUsers = $users; ChildGroups = $climb }
}

# One Indirect assignment record per (resource gained, user), for every resource
# with at least one incoming edge: everyone who holds a resource that grants it,
# at any depth, except those who already hold it Direct. Each row carries the
# system of the resource it grants.
#
# STREAMED into the pipeline, one record at a time, so the caller can hand each
# to its ingest stream instead of holding every computed row at once (an AD
# export's inherited rows outnumber its declared ones).
#
# Cycles and diamonds: a diamond is the fold's business (a holder set is a
# HashSet, so a user reachable by two paths is in it once), a cycle the shared
# walk's (its visited set terminates A ∈ B ∈ A).
function Get-CsvNestingAssignments {
    [CmdletBinding()]
    param($Graph)
    if (-not $Graph) { return }
    $inherited = $script:CsvAssignmentTypeInherited
    $order = Get-CsvNestingOrder -Graph $Graph
    $sets  = Get-CsvNestingHolderSets -Graph $Graph -Order $order
    $cycle = $null
    if ($order.Count -lt $Graph.Nodes.Count) { $cycle = Get-CsvNestingCycleInputs -Graph $Graph -Sets $sets }
    foreach ($target in $Graph.Parents.Keys) {
        $users = $null
        if (-not $sets.TryGetValue($target, [ref]$users)) {
            $users = Get-NestedGroupUserSet -SeedGroups $Graph.Parents[$target] `
                -ChildGroups $cycle.ChildGroups -DirectUsers $cycle.DirectUsers
        }
        if ($users.Count -eq 0) { continue }
        $direct = $null
        [void]$Graph.Holders.TryGetValue($target, [ref]$direct)
        $node = $Graph.Nodes[$target]
        foreach ($u in $users) {
            if ($direct -and $direct.Contains($u)) { continue }
            @{
                _systemId           = $node.SystemId
                resourceExternalId  = $node.ExternalId
                principalExternalId = $u
                assignmentType      = $inherited
            }
        }
    }
}

# Stream the computed rows out, one delta stream per system, and answer with how
# many were sent plus every system that has to be reconciled afterwards: the ones
# the assignments phase fed and the ones a nesting edge named. A system can be in
# only one of the two — an edge may name a system no assignment row did, and a
# system that lost its nesting entirely has rows to clear and no edge left.
# Neither is "the systems rows were sent to": a system whose nesting produced
# nothing this run is exactly the one whose previous rows have to go.
function Send-CsvNestedAssignments {
    [CmdletBinding()]
    param(
        $Graph,
        [Parameter(ValueFromPipeline)] $Record
    )
    begin {
        $streams = @{}
        $sent = 0
    }
    process {
        # The system of the resource the row grants, resolved when that
        # resource's edge was recorded (Add-CsvNestingEdges), so it is always a
        # real system by the time a row carries it.
        $sid = [int]$Record['_systemId']
        $Record.Remove('_systemId')
        $stream = $streams[$sid]
        if (-not $stream) {
            $stream = New-CrawlerIngestStream -Endpoint 'ingest/resource-assignments' -SystemId $sid -IdPrefix $SystemType `
                -Scope $script:CsvIndirectScope -BatchSize $script:CsvStreamBatchSize -KeyFields $script:CsvAssignmentKeyFields
            $streams[$sid] = $stream
        }
        Add-CrawlerIngestStreamRecord -Stream $stream -Record $Record
        $sent++
    }
    end {
        foreach ($s in $streams.Values) { Complete-CrawlerIngestStream -Stream $s | Out-Null }
        $all = [System.Collections.Generic.HashSet[int]]::new()
        foreach ($sid in $Graph.Systems) { [void]$all.Add($sid) }
        foreach ($sid in $Graph.EdgeSystems) { [void]$all.Add($sid) }
        return [pscustomobject]@{ Sent = $sent; Systems = [int[]]@($all) }
    }
}

# ─── Step 6b: inherited access through nesting ───────────────────
# Runs after Assignments.csv, because it is built from what that file declared.
#
# THIS STEP IS THE ONLY ONE THAT RECONCILES THE INDIRECT SCOPE. That scope has
# two writers in one run — step 6, for the Indirect rows Assignments.csv
# supplies, and this step, for the computed ones — so neither a reconcile per
# writer nor step 6's own bound can serve it:
#   • Step 6 reconciling Indirect (its bound is its own, and it runs first)
#     deleted every computed row of the previous run, because Assignments.csv
#     does not contain them; this step then re-created them all. Step 6
#     therefore reconciles its own types only, Indirect excluded
#     ($script:CsvReconciledAssignmentTypes, see Sync-CsvAssignments).
#   • A bound read HERE, after step 6, made every supplied Indirect row look
#     stale and reconciled it away.
# So the bound is the server clock read BEFORE step 6 wrote its first row
# (Add-CsvNestingStreamBatch), which precedes both writers: a row either of them
# touched this run survives, and one neither did (nesting removed, or a supplied
# row dropped from the file) does not.
#
# It is skipped when the assignments run fed no system at all (a missing, empty
# or all-skipped Assignments.csv), the same fail-safe every other full sync in
# this crawler has: a run that read nothing never deletes anything — nor when no
# bound was read, which only a graph filled outside a run can be.
function Sync-CsvNestedAccess {
    [CmdletBinding()]
    param()
    $graph = $script:CsvNesting
    if (-not $graph -or $graph.Systems.Count -eq 0 -or -not $graph.Before) { return }
    Write-Host "`n[$(Get-Date -Format 'HH:mm:ss')] Step 6b: Inherited access through nesting..." -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Expanding inherited access' -Pct 60
    $result = Get-CsvNestingAssignments -Graph $graph | Send-CsvNestedAssignments -Graph $graph
    Write-Host "  $($result.Sent) inherited assignment(s) across $($graph.Parents.Count) nested resource(s)" -ForegroundColor Gray
    Write-CsvNestingMixedSystems -Graph $graph
    foreach ($sid in $result.Systems) {
        Invoke-CrawlerReconcile -Endpoint 'ingest/resource-assignments' -SystemId $sid `
            -Scope $script:CsvIndirectScope -Before $graph.Before | Out-Null
    }
    $script:CsvNesting = $null
    [System.GC]::Collect()
}

# Warn about resources that are nested under one SystemName and hold their
# Direct members under another. Inherited access is computed per system, so
# those inherit nothing — and an import that looks like it has no nesting in it
# is worth a line in the job log rather than silence. Up to five ids are named;
# the set itself can never grow past the graph's own resources.
function Write-CsvNestingMixedSystems {
    [CmdletBinding()]
    param($Graph)
    if ($Graph.Mixed.Count -eq 0) { return }
    $sample = @($Graph.Mixed | Select-Object -First 5) -join ', '
    Write-Host "  WARNING: $($Graph.Mixed.Count) resource(s) are nested in one system but hold their Direct members in another, so they inherit nothing (e.g. $sample)" -ForegroundColor Yellow
    Write-Host "           Give the rows in ResourceRelationships.csv and Assignments.csv the same SystemName." -ForegroundColor Yellow
}
