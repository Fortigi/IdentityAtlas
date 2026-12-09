<#
.SYNOPSIS
    Read phase of the SharePoint Online crawler: which sites, and everything about
    each one that decides who has access.

.DESCRIPTION
    All reads go through Invoke-SpoRest / Invoke-SpoGraph (SharePointCrawler.Functions.ps1),
    so a test swaps in a canned tenant by replacing Invoke-SpoHttp.

    A site read RETURNS a plain hashtable (no records yet):
      @{ url; site; groups; admins; webs = @( @{ web; parentId; depth; roleAssignments; lists } ) }
    Building records from it is the model step (SharePointCrawler.Model.ps1).
#>

$script:SpoRoleAssignmentQuery = '?$expand=Member,RoleDefinitionBindings'
$script:SpoWebSelect = '$select=Id,Title,Url,ServerRelativeUrl,HasUniqueRoleAssignments,WebTemplate,Created'
$script:SpoUserSelect = 'Id,Title,LoginName,PrincipalType,Email,UserPrincipalName'

# Personal (OneDrive) and plumbing site collections are not sites anyone is given access to.
function Test-SpoSiteWanted {
    [CmdletBinding()]
    [OutputType([bool])]
    param([Parameter(Mandatory)][string]$Url, [string[]]$Include = @(), [string[]]$Exclude = @())
    $u = $Url.TrimEnd('/').ToLowerInvariant()
    if ($u -match '-my\.sharepoint\.com' -or $u -match '/(portals|contentstorage)(/|$)' -or $u -match '/sites/appcatalog$') { return $false }
    foreach ($x in $Exclude) { if ($u -eq $x -or $u.StartsWith("$x/")) { return $false } }
    if ($Include.Count -eq 0) { return $true }
    foreach ($i in $Include) { if ($u -eq $i -or $u.StartsWith("$i/")) { return $true } }
    return $false
}

# Every site collection Graph knows, following its paging.
function Get-SpoAllSiteUrls {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session)
    $urls = [System.Collections.Generic.List[string]]::new()
    $path = '/sites/getAllSites?$select=id,webUrl,displayName&$top=999'
    while ($path) {
        $r = Invoke-SpoGraph -Session $Session -Path $path
        foreach ($s in @($r.value | Where-Object { $_.webUrl })) { $urls.Add(([string]$s.webUrl).TrimEnd('/')) }
        $path = ([string]$r.'@odata.nextLink') -replace '^https://graph\.microsoft\.com/v1\.0', ''
    }
    return ,$urls
}

# The site collections to read: the configured list, or every site Graph knows when
# there is no list or it holds a wildcard.
function Get-SpoSiteUrls {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings)
    $include = @($Settings.siteUrls | Where-Object { $_ -notmatch '\*' })
    $explicit = $include.Count -gt 0 -and $include.Count -eq @($Settings.siteUrls).Count
    $urls = if ($explicit) { $include } else { Get-SpoAllSiteUrls -Session $Session }
    return ,@($urls | Sort-Object -Unique | Where-Object { Test-SpoSiteWanted -Url $_ -Include $include -Exclude $Settings.excludeUrls })
}

function Read-SpoRoleAssignments {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][string]$Url)
    return ,@(Invoke-SpoRest -Session $Session -Url "$Url/roleassignments$script:SpoRoleAssignmentQuery")
}

# Lists and libraries of one web; role assignments only for those with their own.
function Read-SpoLists {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][string]$WebUrl)
    $q = '$select=Id,Title,BaseTemplate,Hidden,HasUniqueRoleAssignments,ItemCount,RootFolder/ServerRelativeUrl&$expand=RootFolder&$filter=Hidden eq false'
    $out = [System.Collections.Generic.List[object]]::new()
    foreach ($l in @(Invoke-SpoRest -Session $Session -Url "$WebUrl/_api/web/lists?$q")) {
        $ra = if ($l.HasUniqueRoleAssignments) { Read-SpoRoleAssignments -Session $Session -Url "$WebUrl/_api/web/lists(guid'$($l.Id)')" } else { @() }
        $out.Add(@{ list = $l; roleAssignments = $ra })
    }
    return ,$out
}

# One web and (depth-first) the subsites below it, appended to -Webs.
function Read-SpoWebTree {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings,
        [Parameter(Mandatory)]$Web, [string]$ParentId, [int]$Depth, [Parameter(Mandatory)]$Webs
    )
    $url = ([string]$Web.Url).TrimEnd('/')
    $entry = @{ web = $Web; parentId = $ParentId; depth = $Depth; roleAssignments = @(); lists = @() }
    if ($Web.HasUniqueRoleAssignments) { $entry.roleAssignments = Read-SpoRoleAssignments -Session $Session -Url "$url/_api/web" }
    if ($Settings.includeLists) { $entry.lists = Read-SpoLists -Session $Session -WebUrl $url }
    $Webs.Add($entry)
    if (-not $Settings.includeSubsites -or $Depth -ge $Settings.maxSubsiteDepth) { return }
    foreach ($sub in @(Invoke-SpoRest -Session $Session -Url "$url/_api/web/webs?$script:SpoWebSelect")) {
        Read-SpoWebTree -Session $Session -Settings $Settings -Web $sub -ParentId ([string]$Web.Id) -Depth ($Depth + 1) -Webs $Webs
    }
}

# Everything about one site collection that decides who has access.
function Read-SpoSite {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings, [Parameter(Mandatory)][string]$SiteUrl)
    $site = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/site?`$select=Id,Url"
    $root = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/web?$script:SpoWebSelect"
    $groups = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/web/sitegroups?`$select=Id,Title,Description,OwnerTitle&`$expand=Users"
    $admins = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/web/siteusers?`$filter=IsSiteAdmin eq true&`$select=$script:SpoUserSelect"
    $webs = [System.Collections.Generic.List[object]]::new()
    Read-SpoWebTree -Session $Session -Settings $Settings -Web $root -ParentId $null -Depth 0 -Webs $webs
    return @{ url = $SiteUrl; site = $site; groups = @($groups); admins = @($admins); webs = $webs }
}

# UPN → Entra objectId, 20 per Graph $batch. A UPN Graph does not know maps to $null.
function Resolve-SpoUserIds {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [string[]]$Upns = @())
    $map = @{}
    $todo = @($Upns | Where-Object { $_ } | Sort-Object -Unique)
    for ($i = 0; $i -lt $todo.Count; $i += 20) {
        $chunk = $todo[$i..([Math]::Min($i + 19, $todo.Count - 1))]
        $n = 0
        $requests = @($chunk | ForEach-Object { $n++; @{ id = "$n"; method = 'GET'; url = "/users/$([uri]::EscapeDataString($_))?`$select=id,userPrincipalName" } })
        $r = Invoke-SpoGraph -Session $Session -Method POST -Path '/$batch' -Body @{ requests = $requests }
        foreach ($resp in @($r.responses)) {
            $upn = $chunk[[int]$resp.id - 1]
            $map[$upn] = if ([int]$resp.status -eq 200) { ([string]$resp.body.id).ToLowerInvariant() } else { $null }
        }
    }
    return $map
}
