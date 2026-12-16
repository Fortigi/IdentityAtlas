<#
.SYNOPSIS
    A canned SharePoint Online tenant for tests: built from a lab plan (dev/lab-plan.json),
    answering the exact REST and Graph requests the crawler makes.

.DESCRIPTION
    Not loaded at runtime (the dispatcher skips Test-*.ps1). Used by
    test/unit/SharePointCrawler*.Tests.ps1 and Test-SharePointCrawler.ps1.

    New-SpoFixtureTenant -Plan $plan -Directory @{ users = @{ upn = id }; groups = @{ name = id } }
    then replace Invoke-SpoHttp:
        function Invoke-SpoHttp { param($Method = 'GET', $Uri, $Headers, $Form, $Body, $MaxRetries)
            Invoke-SpoFixtureRequest -Tenant $fixture -Method $Method -Uri $Uri -Body $Body }

    Every made-up id is salted with -TenantId, so two lab tenants never share a node
    (as on real SharePoint, where every site and list id is unique).

    A name the -Directory does not know gets a stable made-up id (groups) or is unknown
    to Graph (users), which is how a deleted account looks.
#>
[CmdletBinding()]
param()

$script:SpoFixtureRoleKinds = @{ 'Full Control' = 5; 'Design' = 4; 'Edit' = 6; 'Contribute' = 3; 'Read' = 2; 'Limited Access' = 1 }
# The masks SharePoint Online gives these levels (read from a real tenant, December 2026).
$script:SpoFixtureRoleMasks = @{
    'Full Control' = @('2147483647', '4294967295'); 'Design' = @('432', '1012866047'); 'Edit' = @('432', '1011030767')
    'Contribute' = @('432', '1011028719'); 'Read' = @('176', '138612833'); 'Limited Access' = @('48', '134287360')
}
# A custom level in the fixture: read and add or edit, no delete.
$script:SpoFixtureCustomMask = @('432', '1011028711')

function New-SpoFixtureGuid {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Seed)
    $md5 = [System.Security.Cryptography.MD5]::Create()
    try { return ([guid]::new($md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Seed)))).ToString() } finally { $md5.Dispose() }
}

function ConvertTo-SpoFixtureMember {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Spec, [Parameter(Mandatory)][hashtable]$Ctx, [hashtable]$SpGroups = @{})
    $kind, $value = $Spec -split ':', 2
    switch ($kind) {
        'user' { return [pscustomobject]@{ Id = 1000 + ($value.GetHashCode() -band 0xffff); PrincipalType = 1; LoginName = "i:0#.f|membership|$value"; Title = $value; UserPrincipalName = $value; Email = $value } }
        'group' {
            $id = if ($Ctx.directory.groups[$value]) { $Ctx.directory.groups[$value] } else { New-SpoFixtureGuid "$($Ctx.tenantId)|group:$value" }
            return [pscustomobject]@{ Id = 2000 + ($value.GetHashCode() -band 0xffff); PrincipalType = 4; LoginName = "c:0t.c|tenant|$id"; Title = $value }
        }
        'spgroup' { $g = $SpGroups[$value]; if (-not $g) { throw "lab plan names SharePoint group '$value' that the site does not define" }; return [pscustomobject]@{ Id = $g.Id; PrincipalType = 8; LoginName = $value; Title = $value } }
        'everyoneExceptExternal' { return [pscustomobject]@{ Id = 3; PrincipalType = 4; LoginName = "c:0-.f|rolemanager|spo-grid-all-users/$($Ctx.tenantId)"; Title = 'Everyone except external users' } }
        'everyone' { return [pscustomobject]@{ Id = 4; PrincipalType = 4; LoginName = 'c:0(.s|true'; Title = 'Everyone' } }
        default { throw "Unknown lab plan member '$Spec'" }
    }
}

function New-SpoFixtureBinding {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Role, [hashtable]$CustomRoles = @{})
    $kind = if ($script:SpoFixtureRoleKinds.ContainsKey($Role)) { $script:SpoFixtureRoleKinds[$Role] } elseif ($CustomRoles.ContainsKey($Role)) { 0 } else { throw "Unknown role '$Role'" }
    $mask = if ($script:SpoFixtureRoleMasks.ContainsKey($Role)) { $script:SpoFixtureRoleMasks[$Role] } else { $script:SpoFixtureCustomMask }
    return [pscustomobject]@{ Id = 1073741820 + $kind; Name = $Role; Description = $CustomRoles[$Role]; RoleTypeKind = $kind; Hidden = $false
                              BasePermissions = [pscustomobject]@{ High = $mask[0]; Low = $mask[1] } }
}

function New-SpoFixtureAssignments {
    [CmdletBinding()]
    param($Permissions = @(), [Parameter(Mandatory)][hashtable]$Ctx, [hashtable]$SpGroups = @{}, [hashtable]$CustomRoles = @{})
    return ,@(@($Permissions) | Where-Object { $_ } | ForEach-Object {
        [pscustomobject]@{ Member = ConvertTo-SpoFixtureMember -Spec $_.member -Ctx $Ctx -SpGroups $SpGroups; RoleDefinitionBindings = @(New-SpoFixtureBinding -Role $_.role -CustomRoles $CustomRoles) }
    })
}

function New-SpoFixtureLists {
    [CmdletBinding()]
    param($Lists = @(), [Parameter(Mandatory)][string]$WebUrl, [Parameter(Mandatory)][string]$ServerRelative, [Parameter(Mandatory)][hashtable]$Ctx, [hashtable]$SpGroups, [hashtable]$CustomRoles)
    return ,@(@($Lists) | Where-Object { $_ } | ForEach-Object {
        @{
            obj = [pscustomobject]@{ Id = New-SpoFixtureGuid "$($Ctx.tenantId)|list:$WebUrl/$($_.title)"; Title = $_.title; BaseTemplate = [int]$_.template; Hidden = $false
                HasUniqueRoleAssignments = [bool]$_.unique; ItemCount = @($_.files).Count; RootFolder = [pscustomobject]@{ ServerRelativeUrl = "$ServerRelative/$($_.title -replace ' ', '')" } }
            roleAssignments = New-SpoFixtureAssignments -Permissions $_.permissions -Ctx $Ctx -SpGroups $SpGroups -CustomRoles $CustomRoles
        }
    })
}

# One web (and its subwebs) into $Ctx.webs, keyed by lower-case URL.
function Add-SpoFixtureWeb {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Plan, [Parameter(Mandatory)][string]$Url, [Parameter(Mandatory)][hashtable]$Ctx, [Parameter(Mandatory)][hashtable]$Site, [bool]$IsRoot)
    $rel = $Url -replace '^https://[^/]+', ''
    $unique = $IsRoot -or [bool]$Plan.unique
    $web = @{
        site = $Site; url = $Url
        obj = [pscustomobject]@{ Id = New-SpoFixtureGuid "$($Ctx.tenantId)|web:$Url"; Title = $Plan.title; Url = $Url; ServerRelativeUrl = $rel; HasUniqueRoleAssignments = $unique; WebTemplate = if ($Plan.template -eq 'communication') { 'SITEPAGEPUBLISHING' } else { 'STS' } }
        roleAssignments = if ($unique) { New-SpoFixtureAssignments -Permissions $Plan.permissions -Ctx $Ctx -SpGroups $Site.groupsByName -CustomRoles $Site.customRoles } else { @() }
        lists = New-SpoFixtureLists -Lists $Plan.lists -WebUrl $Url -ServerRelative $rel -Ctx $Ctx -SpGroups $Site.groupsByName -CustomRoles $Site.customRoles
        subwebs = [System.Collections.Generic.List[object]]::new()
    }
    $Ctx.webs[$Url.ToLowerInvariant()] = $web
    foreach ($s in @($Plan.subsites) | Where-Object { $_ }) {
        $child = Add-SpoFixtureWeb -Plan $s -Url "$Url/$($s.url)" -Ctx $Ctx -Site $Site
        $web.subwebs.Add($child.obj)
    }

    return $web
}

function Add-SpoFixtureSite {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Plan, [Parameter(Mandatory)][hashtable]$Ctx)
    $url = "$($Ctx.rootUrl)$($Plan.url)"
    $customRoles = @{}
    foreach ($r in @($Plan.customRoles) | Where-Object { $_ }) { $customRoles[$r.name] = $r.description }
    $site = @{ obj = [pscustomobject]@{ Id = New-SpoFixtureGuid "$($Ctx.tenantId)|site:$url"; Url = $url }; customRoles = $customRoles; groupsByName = @{}; groups = @(); admins = @() }
    $n = 10
    foreach ($g in @($Plan.groups)) {
        $n++
        $site.groupsByName[$g.name] = [pscustomobject]@{ Id = $n; Title = $g.name; Description = [string]$g.finding; OwnerTitle = "$($Plan.title) Owners"; Users = @() }
    }

    foreach ($g in @($Plan.groups)) {
        $site.groupsByName[$g.name].Users = @(@($g.members) | Where-Object { $_ } | ForEach-Object { ConvertTo-SpoFixtureMember -Spec $_ -Ctx $Ctx })
    }

    $site.groups = @($Plan.groups | ForEach-Object { $site.groupsByName[$_.name] })
    $site.admins = @(@($Plan.admins) | ForEach-Object { ConvertTo-SpoFixtureMember -Spec "user:$_" -Ctx $Ctx })
    # The root web carries each group's own role plus any direct permissions.
    $rootPerms = @(@($Plan.groups) | Where-Object { $_.role } | ForEach-Object { @{ member = "spgroup:$($_.name)"; role = $_.role } }) + @($Plan.permissions | Where-Object { $_ })
    $rootPlan = [pscustomobject]@{ title = $Plan.title; template = $Plan.template; permissions = $rootPerms; lists = $Plan.lists; subsites = $Plan.subsites }
    Add-SpoFixtureWeb -Plan $rootPlan -Url $url -Ctx $Ctx -Site $site -IsRoot $true | Out-Null
    $Ctx.sites.Add($site)
}

function New-SpoFixtureTenant {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Plan, [hashtable]$Directory = @{}, [string]$TenantId = '00000000-0000-0000-0000-0000000000aa', [int]$PageSize = 0)
    $dir = @{ users = @{}; groups = @{} }
    foreach ($k in 'users', 'groups') { if ($Directory[$k]) { foreach ($e in $Directory[$k].GetEnumerator()) { $dir[$k][$e.Key.ToLowerInvariant()] = $e.Value } } }
    $ctx = @{ tenantId = $TenantId; rootUrl = "https://$($Plan.tenantName).sharepoint.com"; directory = $dir; sites = [System.Collections.Generic.List[object]]::new(); webs = @{}; pageSize = $PageSize; requests = [System.Collections.Generic.List[string]]::new() }
    foreach ($s in @($Plan.sites)) { Add-SpoFixtureSite -Plan $s -Ctx $ctx }
    return $ctx
}

# Every node the crawler should produce, from the plan's side.
function Get-SpoFixtureInventory {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Tenant)
    $webs = @($Tenant.webs.Values)
    return @{
        siteIds = @($Tenant.sites | ForEach-Object { $_.obj.Id })
        subwebIds = @($webs | Where-Object { $_.url -ne $_.site.obj.Url } | ForEach-Object { $_.obj.Id })
        listIds = @($webs | ForEach-Object { $_.lists } | ForEach-Object { $_.obj.Id })
        groups = @($Tenant.sites | ForEach-Object { $_.groups }).Count
        brokenInheritance = @($webs | Where-Object { $_.url -ne $_.site.obj.Url -and $_.obj.HasUniqueRoleAssignments }).Count + @($webs | ForEach-Object { $_.lists } | Where-Object { $_.obj.HasUniqueRoleAssignments }).Count
    }
}

function Get-SpoFixturePage {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Tenant, [Parameter(Mandatory)][string]$Uri, $Rows = @())
    $rows = @($Rows)
    if ($Tenant.pageSize -le 0 -or $rows.Count -le $Tenant.pageSize) { return [pscustomobject]@{ value = $rows } }
    $skip = if ($Uri -match '[?&]\$skiptoken=(\d+)') { [int]$Matches[1] } else { 0 }
    $page = @($rows | Select-Object -Skip $skip -First $Tenant.pageSize)
    $next = if ($skip + $Tenant.pageSize -lt $rows.Count) { ($Uri -replace '[?&]\$skiptoken=\d+', '') + "&`$skiptoken=$($skip + $Tenant.pageSize)" } else { $null }
    return [pscustomobject]@{ value = $page; 'odata.nextLink' = $next }
}

function Invoke-SpoFixtureGraph {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Tenant, [Parameter(Mandatory)][string]$Path, $Body)
    if ($Path -like '/sites/getAllSites*') {
        $sites = @($Tenant.sites | ForEach-Object { [pscustomobject]@{ webUrl = $_.obj.Url } }) + @([pscustomobject]@{ webUrl = ($Tenant.rootUrl -replace '\.sharepoint', '-my.sharepoint') + '/personal/someone' })
        return [pscustomobject]@{ value = $sites }
    }

    if ($Path -eq '/$batch') {
        $responses = foreach ($r in @($Body.requests)) {
            $upn = [uri]::UnescapeDataString(($r.url -replace '^/users/', '' -replace '\?.*$', '')).ToLowerInvariant()
            $id = $Tenant.directory.users[$upn]
            if ($id) { [pscustomobject]@{ id = $r.id; status = 200; body = [pscustomobject]@{ id = $id; userPrincipalName = $upn } } }
            else { [pscustomobject]@{ id = $r.id; status = 404; body = [pscustomobject]@{ error = @{ code = 'Request_ResourceNotFound' } } } }
        }
        return [pscustomobject]@{ responses = @($responses) }
    }

    throw "fixture: no Graph answer for $Path"
}

function Invoke-SpoFixtureRest {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Tenant, [Parameter(Mandatory)][string]$Uri)
    if ($Uri -notmatch '^(?<web>https://.+?)/_api/(?<rest>.+)$') { throw "fixture: not a SharePoint REST url: $Uri" }
    $web = $Tenant.webs[$Matches.web.ToLowerInvariant()]
    $rest = $Matches.rest
    if (-not $web) { throw "fixture: no web at $($Matches.web)" }
    switch -Regex ($rest) {
        '^site\?' { return $web.site.obj }
        '^web\?' { return $web.obj }
        '^web/sitegroups' { return Get-SpoFixturePage -Tenant $Tenant -Uri $Uri -Rows $web.site.groups }
        '^web/siteusers' { return Get-SpoFixturePage -Tenant $Tenant -Uri $Uri -Rows $web.site.admins }
        '^web/roleassignments' { return Get-SpoFixturePage -Tenant $Tenant -Uri $Uri -Rows $web.roleAssignments }
        '^web/webs' { return Get-SpoFixturePage -Tenant $Tenant -Uri $Uri -Rows $web.subwebs }
        "^web/lists\(guid'(?<id>[^']+)'\)/roleassignments" { $id = $Matches.id; return Get-SpoFixturePage -Tenant $Tenant -Uri $Uri -Rows (@($web.lists | Where-Object { $_.obj.Id -eq $id })[0].roleAssignments) }
        '^web/lists' { return Get-SpoFixturePage -Tenant $Tenant -Uri $Uri -Rows @($web.lists | ForEach-Object { $_.obj }) }
    }
    throw "fixture: no answer for $rest"
}

# The tenant admin site list (SPO.Tenant/GetSitePropertiesFromSharePointByFilters), paged by
# NextStartIndexFromSharePoint. A redirect site is in it, as on a real tenant where a site was
# renamed. $Tenant.adminRefuses = $true makes it fail, as for an app the admin site refuses.
function Invoke-SpoFixtureAdminSites {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Tenant, $Body)
    if ($Tenant.adminRefuses) { throw 'Response status code does not indicate success: 403 (Forbidden).' }
    $rows = @($Tenant.sites | ForEach-Object { [pscustomobject]@{ Url = $_.obj.Url; Template = 'STS#3' } }) + @([pscustomobject]@{ Url = "$($Tenant.rootUrl)/sites/old-name"; Template = 'RedirectSite#0' })
    $size = if ($Tenant.pageSize -gt 0) { $Tenant.pageSize } else { $rows.Count }
    $skip = [int]$Body.speFilter.StartIndex
    $next = if ($skip + $size -lt $rows.Count) { [string]($skip + $size) } else { $null }
    return [pscustomobject]@{ value = @($rows | Select-Object -Skip $skip -First $size); NextStartIndexFromSharePoint = $next }
}

# Drop-in body for Invoke-SpoHttp.
function Invoke-SpoFixtureRequest {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Tenant, [string]$Method = 'GET', [Parameter(Mandatory)][string]$Uri, $Body)
    $Tenant.requests.Add("$Method $Uri")
    if ($Uri -like 'https://login.microsoftonline.com/*') { return [pscustomobject]@{ access_token = 'fixture-token'; expires_in = 3600 } }
    if ($Uri -like '*-admin.sharepoint.com/_api/SPO.Tenant/GetSitePropertiesFromSharePointByFilters') { return Invoke-SpoFixtureAdminSites -Tenant $Tenant -Body $Body }
    if ($Uri -like 'https://graph.microsoft.com/v1.0*') { return Invoke-SpoFixtureGraph -Tenant $Tenant -Path ($Uri -replace '^https://graph\.microsoft\.com/v1\.0', '') -Body $Body }
    return Invoke-SpoFixtureRest -Tenant $Tenant -Uri $Uri
}
