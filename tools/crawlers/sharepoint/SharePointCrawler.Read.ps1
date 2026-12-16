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

# Is the URL the pattern itself or below it (whole path segments)? Patterns are lower-case, no trailing slash.
function Test-SpoUrlUnder {
    [CmdletBinding()]
    [OutputType([bool])]
    param([Parameter(Mandatory)][string]$Url, [string[]]$Patterns = @())
    $u = $Url.TrimEnd('/').ToLowerInvariant()
    foreach ($p in $Patterns) { if ($u -eq $p -or $u.StartsWith("$p/")) { return $true } }
    return $false
}

# Personal (OneDrive) and plumbing site collections are not sites anyone is given access to.
function Test-SpoSiteWanted {
    [CmdletBinding()]
    [OutputType([bool])]
    param([Parameter(Mandatory)][string]$Url, [string[]]$Include = @(), [string[]]$Exclude = @())
    $u = $Url.TrimEnd('/').ToLowerInvariant()
    if ($u -match '-my\.sharepoint\.com' -or $u -match '/(portals|contentstorage)(/|$)' -or $u -match '/sites/appcatalog$') { return $false }
    if (Test-SpoUrlUnder -Url $u -Patterns $Exclude) { return $false }
    return $Include.Count -eq 0 -or (Test-SpoUrlUnder -Url $u -Patterns $Include)
}

# How far one web is in scope:
#   'full' — it is included (or nothing is): read it, its lists and the subsites below it;
#   'path' — only an included subsite lies below it: read its node and own permissions
#            (an included subsite inherits from it), not its lists or other subsites;
#   'skip' — excluded (an exclude wins over an include), or nothing included is at or below it.
function Get-SpoWebScope {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][string]$Url, [string[]]$Include = @(), [string[]]$Exclude = @())
    if (Test-SpoUrlUnder -Url $Url -Patterns $Exclude) { return 'skip' }
    if ($Include.Count -eq 0 -or (Test-SpoUrlUnder -Url $Url -Patterns $Include)) { return 'full' }
    $u = $Url.TrimEnd('/').ToLowerInvariant()
    if (@($Include | Where-Object { $_.StartsWith("$u/") }).Count -gt 0) { return 'path' }
    return 'skip'
}

# The site collection that holds a URL: the longest collection URL it is at or below.
function Get-SpoOwningCollection {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][string]$Url, [string[]]$Collections = @())
    $owner = ''
    foreach ($c in $Collections) { if ($c.Length -gt $owner.Length -and (Test-SpoUrlUnder -Url $Url -Patterns @($c))) { $owner = $c } }
    return $owner
}

# Which site collections to read, and how much of each (pure). RETURNS a list of
# @{ url; include } where an empty include means the whole collection, and otherwise
# holds the included subsite URLs inside it.
function New-SpoSitePlans {
    [CmdletBinding()]
    param([string[]]$Collections = @(), [string[]]$Include = @(), [string[]]$Exclude = @())
    $all = @($Collections | ForEach-Object { ([string]$_).TrimEnd('/').ToLowerInvariant() } | Sort-Object -Unique)
    $plans = [System.Collections.Generic.List[object]]::new()
    foreach ($c in $all) {
        if (-not (Test-SpoSiteWanted -Url $c -Exclude $Exclude)) { continue }
        if ($Include.Count -eq 0 -or (Test-SpoUrlUnder -Url $c -Patterns $Include)) { $plans.Add(@{ url = $c; include = @() }); continue }
        $inside = @($Include | Where-Object { (Get-SpoOwningCollection -Url $_ -Collections $all) -eq $c })
        if ($inside.Count -gt 0) { $plans.Add(@{ url = $c; include = $inside }) }
    }

    return ,$plans
}

# The site collection URL of each configured URL (a site collection or a subsite), from SharePoint.
function Resolve-SpoCollectionUrls {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [string[]]$Urls = @())
    return ,@($Urls | Where-Object { Test-SpoSiteWanted -Url $_ } | ForEach-Object { ([string](Invoke-SpoRest -Session $Session -Url "$_/_api/site?`$select=Id,Url").Url).TrimEnd('/') })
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

# The tenant admin site: https://contoso.sharepoint.com → https://contoso-admin.sharepoint.com.
function Get-SpoAdminUrl {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][string]$RootUrl)
    return $RootUrl -replace '^https://([^./]+)\.sharepoint\.com', 'https://$1-admin.sharepoint.com'
}

# Redirect sites (left behind by a site rename) and the app catalog hold no access of their own.
$script:SpoSkippedTemplates = @('RedirectSite#0', 'APPCATALOG#0', 'SRCHCEN#0', 'SPSMSITEHOST#0')

# Every site collection the SharePoint admin API lists, following NextStartIndexFromSharePoint.
# Unlike Graph's search-backed getAllSites it sees a new site at once. Needs the admin site
# to accept the app (Sites.FullControl.All does); throws when it does not.
function Get-SpoAdminSiteUrls {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session)
    $admin = Get-SpoAdminUrl -RootUrl $Session.rootUrl
    $headers = @{ Authorization = "Bearer $(Get-SpoAccessToken -Session $Session -Resource $admin)"; Accept = 'application/json;odata=nometadata' }
    $urls = [System.Collections.Generic.List[string]]::new()
    $start = $null
    do {
        $Session.calls++
        $body = @{ speFilter = @{ IncludePersonalSite = 0; IncludeDetail = $false; StartIndex = $start; Filter = $null } }
        $r = Invoke-SpoHttp -Method POST -Uri "$admin/_api/SPO.Tenant/GetSitePropertiesFromSharePointByFilters" -Headers $headers -Body $body
        foreach ($s in @($r.value | Where-Object { $_.Url -and [string]$_.Template -notin $script:SpoSkippedTemplates })) { $urls.Add(([string]$s.Url).TrimEnd('/')) }
        $previous = $start
        $start = [string]$r.NextStartIndexFromSharePoint
    } while ($start -and $start -ne $previous -and @($r.value).Count -gt 0)
    return ,$urls
}

# Every site collection: from the admin API, or from Graph when the admin site refuses the
# app or lists nothing (an empty list must never reach a full sync as "no sites").
function Get-SpoSiteCollectionUrls {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session)
    $why = 'it listed no sites'
    try {
        $urls = Get-SpoAdminSiteUrls -Session $Session
        if ($urls.Count -gt 0) { return ,$urls }
    }
    catch { $why = $_.Exception.Message }
    Write-Host "  The SharePoint admin site did not list the sites ($why); asking Microsoft Graph, which can miss sites created in the last hours" -ForegroundColor Yellow
    return Get-SpoAllSiteUrls -Session $Session
}

# The site collections to read and how much of each. Configured URLs (site collections
# or subsites) are looked up in SharePoint; with no list, or one holding a wildcard,
# every site collection is a candidate and the plain entries filter them.
function Get-SpoSitePlans {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings)
    $include = @($Settings.siteUrls | Where-Object { $_ -notmatch '\*' })
    $explicit = $include.Count -gt 0 -and $include.Count -eq @($Settings.siteUrls).Count
    $collections = if ($explicit) { Resolve-SpoCollectionUrls -Session $Session -Urls $include } else { Get-SpoSiteCollectionUrls -Session $Session }
    return New-SpoSitePlans -Collections $collections -Include $include -Exclude $Settings.excludeUrls
}

function Read-SpoRoleAssignments {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][string]$Url)
    return ,@(Invoke-SpoRest -Session $Session -Url "$Url/roleassignments$script:SpoRoleAssignmentQuery")
}

# Lists and libraries of one web; role assignments only for those with their own.
function Read-SpoLists {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][string]$WebUrl, [switch]$WithActivity)
    $q = '$select=Id,Title,BaseTemplate,Hidden,HasUniqueRoleAssignments,ItemCount,Created,RootFolder/ServerRelativeUrl&$expand=RootFolder&$filter=Hidden eq false'
    $out = [System.Collections.Generic.List[object]]::new()
    foreach ($l in @(Invoke-SpoRest -Session $Session -Url "$WebUrl/_api/web/lists?$q")) {
        $ra = if ($l.HasUniqueRoleAssignments) { Read-SpoRoleAssignments -Session $Session -Url "$WebUrl/_api/web/lists(guid'$($l.Id)')" } else { @() }
        $entry = @{ list = $l; roleAssignments = $ra }
        # Usage evidence: who last wrote each item (SharePointCrawler.Activity.ps1).
        if ($WithActivity) { $entry.lastWriters = Read-SpoListLastWriters -Session $Session -WebUrl $WebUrl -ListId ([string]$l.Id) }
        $out.Add($entry)
    }
    return ,$out
}

# Walk on below a web? A 'path' web always leads on to the included subsite under it;
# a 'full' web only when subsites are read and the depth cap is not reached.
function Test-SpoDescend {
    [CmdletBinding()]
    [OutputType([bool])]
    param([Parameter(Mandatory)][hashtable]$Settings, [Parameter(Mandatory)][string]$Mode, [int]$Depth)
    if ($Mode -eq 'path') { return $true }
    return [bool]$Settings.includeSubsites -and $Depth -lt $Settings.maxSubsiteDepth
}

# One web and (depth-first) the subsites below it that are in scope, appended to -Webs.
# -Include holds the included subsite URLs of this site collection (empty = all of it);
# excluded subsites ($Settings.excludeUrls) are skipped with everything below them.
function Read-SpoWebTree {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings,
        [Parameter(Mandatory)]$Web, [string]$ParentId, [int]$Depth, [Parameter(Mandatory)]$Webs, [string[]]$Include = @()
    )
    $url = ([string]$Web.Url).TrimEnd('/')
    $mode = Get-SpoWebScope -Url $url -Include $Include -Exclude $Settings.excludeUrls
    if ($mode -eq 'skip') { return }
    $entry = @{ web = $Web; parentId = $ParentId; depth = $Depth; roleAssignments = @(); lists = @() }
    if ($Web.HasUniqueRoleAssignments) { $entry.roleAssignments = Read-SpoRoleAssignments -Session $Session -Url "$url/_api/web" }
    if ($Settings.includeLists -and $mode -eq 'full') { $entry.lists = Read-SpoLists -Session $Session -WebUrl $url -WithActivity:([bool]$Settings.includeActivity) }
    $Webs.Add($entry)
    if (-not (Test-SpoDescend -Settings $Settings -Mode $mode -Depth $Depth)) { return }
    foreach ($sub in @(Invoke-SpoRest -Session $Session -Url "$url/_api/web/webs?$script:SpoWebSelect")) {
        Read-SpoWebTree -Session $Session -Settings $Settings -Web $sub -ParentId ([string]$Web.Id) -Depth ($Depth + 1) -Webs $Webs -Include $Include
    }
}

# Everything about one site collection that decides who has access. -Include narrows it
# to the included subsites (see Get-SpoWebScope); the collection's groups and admins are
# always read, since they hold access to whatever is read below.
function Read-SpoSite {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings, [Parameter(Mandatory)][string]$SiteUrl, [string[]]$Include = @())
    $site = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/site?`$select=Id,Url"
    $root = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/web?$script:SpoWebSelect"
    $groups = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/web/sitegroups?`$select=Id,Title,Description,OwnerTitle&`$expand=Users"
    $admins = Invoke-SpoRest -Session $Session -Url "$SiteUrl/_api/web/siteusers?`$filter=IsSiteAdmin eq true&`$select=$script:SpoUserSelect"
    $webs = [System.Collections.Generic.List[object]]::new()
    Read-SpoWebTree -Session $Session -Settings $Settings -Web $root -ParentId $null -Depth 0 -Webs $webs -Include $Include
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
