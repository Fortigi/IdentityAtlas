<#
.SYNOPSIS
    Sync phases for the file-share crawler: walk, resolve, build, write.

.DESCRIPTION
    READ everything first, then WRITE. Every trustee SID has to be resolved against
    the Active Directory before a single grant can be shaped, and a full-sync batch
    built from a half-read server would delete live rows.

    Dot-sourced into Start-FileShareCrawler.ps1's scope, so $ApiBaseUrl / $ApiKey /
    $JobId (read by the shared ingest helpers) resolve from the caller.
#>

# ─── Walk ────────────────────────────────────────────────────────

function New-FsWalkState {
    [CmdletBinding()]
    param()
    return @{
        nodes = [System.Collections.Generic.List[object]]::new()
        edges = [System.Collections.Generic.List[object]]::new()
        acls = [System.Collections.Generic.List[object]]::new()
        sids = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        warnings = [System.Collections.Generic.List[string]]::new()
        folders = 0; files = 0; truncated = $false
    }
}

# Remember an ACL to turn into grants later, and the SIDs it names.
function Add-FsAcl {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$State, [Parameter(Mandatory)][string]$NodeId, [Parameter(Mandatory)][string]$NodePath, [string]$Layer, $Aces = @(), [bool]$KeepInherited = $false)
    $State.acls.Add(@{ nodeId = $NodeId; path = $NodePath; layer = $Layer; aces = @($Aces); keepInherited = $KeepInherited })
    foreach ($a in @($Aces)) { [void]$State.sids.Add($a.sid) }
}

# One share: its node, its share permissions, its root ACL, then the folders below.
function Read-FsShare {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$State, [Parameter(Mandatory)]$Share, [Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$ServerId)
    $h = $Settings.host
    $unc = Get-FsUncPath -HostName $h -Share $Share.name
    $info = Get-FsShareInfo -HostName $h -AuthFile $AuthFile -Share $Share.name
    $rootAcl = Get-FsFolderAcl -HostName $h -AuthFile $AuthFile -Share $Share.name
    $ext = @{ shareName = $Share.name; comment = $Share.comment; localPath = $info.path }
    if (-not $info) { $State.warnings.Add("$unc`: share permissions not readable (needs local admin / Server Operators)"); $ext['sharePermissionsRead'] = $false }
    if (-not $rootAcl) { $State.warnings.Add("$unc`: NTFS permissions not readable"); $ext['ntfsRead'] = $false }
    if ($rootAcl) { $ext['ownerSid'] = $rootAcl.owner }
    $node = New-FsNodeRecord -UncPath $unc -ResourceType 'FileShare' -DisplayName $unc -Extended $ext
    $State.nodes.Add($node)
    $State.edges.Add((New-FsContainsEdge -ParentId $ServerId -ChildId $node.id))
    if ($info -and $info.hasDacl) { Add-FsAcl -State $State -NodeId $node.id -NodePath $unc -Layer 'share' -Aces $info.aces -KeepInherited $true }
    if ($info -and -not $info.hasDacl) { $State.warnings.Add("$unc`: share has no permission list (Everyone: Full Control)") }
    if (-not $rootAcl) { return }
    # The share root has no crawled parent, so what it inherits from the volume is declared here.
    Add-FsAcl -State $State -NodeId $node.id -NodePath $unc -Layer 'ntfs' -Aces $rootAcl.aces -KeepInherited $true
    Read-FsFolderTree -State $State -Settings $Settings -AuthFile $AuthFile -Share $Share.name -RootId $node.id
}

# Breadth-first below the share root, to maxDepth / maxFolders.
function Read-FsFolderTree {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$State, [Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$Share, [Parameter(Mandatory)][string]$RootId)
    $queue = [System.Collections.Generic.Queue[object]]::new()
    $queue.Enqueue(@{ rel = ''; depth = 0; id = $RootId })
    while ($queue.Count -gt 0) {
        $cur = $queue.Dequeue()
        $listing = Get-FsSubfolders -HostName $Settings.host -AuthFile $AuthFile -Share $Share -RelativePath $cur.rel
        if (-not $listing) { $State.warnings.Add("$(Get-FsUncPath -HostName $Settings.host -Share $Share -RelativePath $cur.rel): folder not listable"); continue }
        $State.files += $listing.fileCount
        if ($cur.depth -ge $Settings.maxDepth) { continue }
        foreach ($name in $listing.folders) {
            if ($State.folders -ge $Settings.maxFolders) { $State.truncated = $true; return }
            $rel = if ($cur.rel) { "$($cur.rel)/$name" } else { $name }
            $child = Read-FsFolder -State $State -Settings $Settings -AuthFile $AuthFile -Share $Share -RelativePath $rel -ParentId $cur.id
            $queue.Enqueue(@{ rel = $rel; depth = $cur.depth + 1; id = $child })
        }
    }
}

# One folder: node, edge (blocked when its DACL is protected), explicit ACEs.
function Read-FsFolder {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$State, [Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$Share, [Parameter(Mandatory)][string]$RelativePath, [Parameter(Mandatory)][string]$ParentId)
    $unc = Get-FsUncPath -HostName $Settings.host -Share $Share -RelativePath $RelativePath
    $acl = Get-FsFolderAcl -HostName $Settings.host -AuthFile $AuthFile -Share $Share -RelativePath $RelativePath
    $protected = $acl -and (Test-FsDaclProtected $acl.control)
    $ext = @{ shareName = $Share; relativePath = ($RelativePath -replace '/', '\'); inheritanceDisabled = [bool]$protected }
    if ($acl) { $ext['ownerSid'] = $acl.owner } else { $ext['ntfsRead'] = $false; $State.warnings.Add("$unc`: NTFS permissions not readable") }
    $node = New-FsNodeRecord -UncPath $unc -ResourceType 'Folder' -DisplayName $unc -Extended $ext
    $State.nodes.Add($node)
    $State.edges.Add((New-FsContainsEdge -ParentId $ParentId -ChildId $node.id -Propagates (-not $protected)))
    $State.folders++
    if ($acl) { Add-FsAcl -State $State -NodeId $node.id -NodePath $unc -Layer 'ntfs' -Aces $acl.aces -KeepInherited $false }
    return $node.id
}

function Read-FsServer {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$AuthFile)
    $state = New-FsWalkState
    $server = New-FsNodeRecord -UncPath (Get-FsUncPath -HostName $Settings.host) -ResourceType 'FileServer' -DisplayName $Settings.host -Extended @{ host = $Settings.host }
    $state.nodes.Add($server)
    $all = Get-FsShareList -HostName $Settings.host -AuthFile $AuthFile
    $shares = Select-FsShares -Shares $all -Include $Settings.includeShares -Exclude $Settings.excludeShares -IncludeHidden $Settings.includeHidden
    Write-Host "  $($all.Count) disk share(s), $($shares.Count) selected" -ForegroundColor Green
    $i = 0
    foreach ($s in $shares) {
        $i++
        Update-CrawlerProgress -Step "Reading share $i of $($shares.Count): $($s.name)" -Pct ([int](10 + 50 * $i / [Math]::Max($shares.Count, 1)))
        Read-FsShare -State $state -Share $s -Settings $Settings -AuthFile $AuthFile -ServerId $server.id
    }
    $state['shareCount'] = $shares.Count
    return $state
}

# ─── Build ───────────────────────────────────────────────────────
# Pure apart from Write-Host; unit-tested.

function Build-FsModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$State, [Parameter(Mandatory)][hashtable]$Trustees, [string[]]$ExcludeSids = @())
    $caps = @{}
    $grants = @{}
    foreach ($acl in $State.acls) {
        foreach ($ace in $acl.aces) {
            if ($ExcludeSids -contains $ace.sid.ToUpperInvariant()) { continue }
            $c = ConvertTo-FsAceGrant -Ace $ace -NodeId $acl.nodeId -NodePath $acl.path -Layer $acl.layer -TrusteeBySid $Trustees.bySid -KeepInherited $acl.keepInherited
            Add-FsGrant -Capabilities $caps -Grants $grants -Converted $c
        }
    }
    return @{
        nodes = $State.nodes.ToArray(); edges = $State.edges.ToArray()
        capabilities = @($caps.Values); grants = @($grants.Values)
        stubGroups = $Trustees.groups; stubPrincipals = $Trustees.principals
    }
}

# ─── Write ───────────────────────────────────────────────────────

$script:FsNodeTypes = @('FileServer', 'FileShare', 'Folder')
$script:FsCapabilityTypes = @('SharePermission', 'NtfsPermission')

function Send-FsModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Model)
    Update-CrawlerProgress -Step 'Writing shares and folders' -Pct 75
    foreach ($t in $script:FsNodeTypes) {
        Send-FsBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = $t } -Records @($Model.nodes | Where-Object { $_.resourceType -eq $t })
    }
    Send-FsBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = 'Group' } -Records @($Model.stubGroups)
    Send-FsBatch -Endpoint 'ingest/principals' -SystemId $SystemId -Scope @{ principalType = 'User' } -Records @($Model.stubPrincipals)
    Send-FsBatch -Endpoint 'ingest/resource-relationships' -SystemId $SystemId -Scope @{ relationshipType = 'Contains' } -Records @($Model.edges)
    Update-CrawlerProgress -Step 'Writing permissions' -Pct 85
    foreach ($t in $script:FsCapabilityTypes) {
        $caps = @($Model.capabilities | Where-Object { $_.resourceType -eq $t })
        $ids = [System.Collections.Generic.HashSet[string]]::new([string[]]@($caps | ForEach-Object { $_.id }))
        Send-FsBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = $t } -Records $caps
        Send-FsBatch -Endpoint 'ingest/resource-assignments' -SystemId $SystemId -Scope @{ resourceType = $t } -Records @($Model.grants | Where-Object { $ids.Contains($_.resourceId) })
    }
}

function Write-FsSummary {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$State, [Parameter(Mandatory)]$Model)
    $deny = @($Model.grants | Where-Object { $_.effect -eq 'deny' }).Count
    $blocked = @($Model.edges | Where-Object { -not $_.extendedAttributes.propagates }).Count
    Write-Host "`n  $($State.shareCount) share(s), $($State.folders) folder(s), $($State.files) file(s) seen" -ForegroundColor Green
    Write-Host "  $($Model.capabilities.Count) permission(s) on $(@($Model.capabilities | ForEach-Object { $_.extendedAttributes.targetNodeId } | Select-Object -Unique).Count) node(s), $($Model.grants.Count) grant(s) ($deny deny)" -ForegroundColor Green
    Write-Host "  $blocked folder(s) with inheritance disabled; $($Model.stubGroups.Count) well-known trustee(s), $($Model.stubPrincipals.Count) unresolved SID(s)" -ForegroundColor Green
    if ($State.truncated) { Write-Host "  Stopped at maxFolders — raise it to read the rest" -ForegroundColor Yellow }
    foreach ($w in ($State.warnings | Select-Object -First 25)) { Write-Host "  ! $w" -ForegroundColor Yellow }
    if ($State.warnings.Count -gt 25) { Write-Host "  … and $($State.warnings.Count - 25) more" -ForegroundColor Yellow }
}

# ─── Orchestration ───────────────────────────────────────────────

function Invoke-FsSyncPhases {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$AuthFile)
    Write-Host "`nReading the file server:" -ForegroundColor Cyan
    $state = Read-FsServer -Settings $Settings -AuthFile $AuthFile
    if ($state.truncated) { throw "More than maxFolders ($($Settings.maxFolders)) folders: a partial read would delete live rows. Raise maxFolders or narrow the shares." }
    Write-Host "`nResolving $($state.sids.Count) trustee SID(s) against Active Directory:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Resolving trustees' -Pct 65
    $dir = Get-FsDirectoryMatches -SystemId $SystemId -Sids @($state.sids)
    if (-not $dir.linked) {
        throw "This file server is not linked to an Active Directory system. Run the Active Directory (LDAP) crawler first, and set directoryBaseDn to its base DN if the host name does not carry the domain."
    }
    $trustees = Resolve-FsTrustees -Sids @($state.sids) -DirectoryMatches $dir.matches -HostName $Settings.host
    Write-Host "  $($dir.matches.Count) resolved in the directory" -ForegroundColor Green
    $model = Build-FsModel -State $state -Trustees $trustees -ExcludeSids $Settings.excludeSids
    Send-FsModel -SystemId $SystemId -Model $model
    Write-FsSummary -State $state -Model $model
    if ($Settings.usageShare) { Sync-FsUsage -SystemId $SystemId -Settings $Settings -AuthFile $AuthFile -Nodes $model.nodes | Out-Null }
    return $model
}

function Complete-FsRun {
    [CmdletBinding()]
    param()
    Invoke-CrawlerViewRefresh | Out-Null
    Update-CrawlerProgress -Step 'Completed' -Pct 100
    Write-Host "`n=== File Share Sync Complete ===" -ForegroundColor Green
}
