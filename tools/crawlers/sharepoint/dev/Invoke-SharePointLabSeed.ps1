<#
.SYNOPSIS
    Builds the SharePoint lab (lab-plan.json) in a real SharePoint Online tenant.

.DESCRIPTION
    Idempotent: every step looks first and only creates or adds what is missing, so a
    second run after a failure (or a throttled first run) finishes the job. Nothing is
    ever removed.

    Uses the crawler's own certificate login (SharePointCrawler.Functions.ps1), so the
    app needs SharePoint Sites.FullControl.All and Graph Group.Read.All / User.Read.All.

    For each site collection: create it (communication or team site, no Microsoft 365
    group), custom permission levels, SharePoint groups with their members and level,
    site collection administrators, subsites (breaking inheritance where the plan says
    so), lists and libraries with their own permissions, and empty files.

    -DryRun prints every step without signing in, so the plan can be checked offline.

.EXAMPLE
    ./Invoke-SharePointLabSeed.ps1 -TenantId <guid> -ClientId <appId> -CertificatePath ./lab.pfx -CertificatePassword (Read-Host -AsSecureString)
#>
[CmdletBinding()]
param(
    [string]$PlanPath = (Join-Path $PSScriptRoot 'lab-plan.json'),
    [string]$TenantId,
    [string]$ClientId,
    [string]$CertificatePath,
    [securestring]$CertificatePassword = [securestring]::new(),
    # Also build the plan's subsites. Off by default: a tenant created since 2024 has subsite
    # creation turned off, and the lab does without them.
    [switch]$IncludeSubsites,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..' 'SharePointCrawler.Functions.ps1')

$script:Plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
$script:Root = "https://$($script:Plan.tenantName).sharepoint.com"
$script:Log = [System.Collections.Generic.List[string]]::new()
$script:Warnings = [System.Collections.Generic.List[string]]::new()
$script:GroupIds = @{}

#region Requests
function Invoke-LabSpo {
    [CmdletBinding()]
    param([string]$Method = 'GET', [Parameter(Mandatory)][string]$Url, $Body, [switch]$AllowNotFound, [int[]]$Tolerate = @(), [switch]$EmptyBody, [hashtable]$ExtraHeaders = @{})
    if ($DryRun) {
        if ($Method -ne 'GET') { $script:Log.Add("$Method $Url") }
        return $null
    }

    $headers = @{ Authorization = "Bearer $(Get-SpoAccessToken -Session $script:Session -Resource $script:Root)"; Accept = 'application/json;odata=nometadata' }
    try {
        foreach ($k in $ExtraHeaders.Keys) { $headers[$k] = $ExtraHeaders[$k] }
        if ($EmptyBody) {
            return Invoke-RestMethod -Method POST -Uri $Url -Headers $headers -Body ([byte[]]@()) -ContentType 'application/octet-stream'
        }

        return Invoke-SpoHttp -Method $Method -Uri $Url -Headers $headers -Body $Body
    }
    catch {
        $status = [int]$_.Exception.Response.StatusCode
        if (($AllowNotFound -and $status -eq 404) -or $status -in $Tolerate) { return $null }
        throw
    }
}

function Get-LabGroupId {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Name)
    if ($script:GroupIds.ContainsKey($Name)) { return $script:GroupIds[$Name] }
    if ($DryRun) { return '00000000-0000-0000-0000-000000000000' }
    $f = [uri]::EscapeDataString("displayName eq '$($Name.Replace("'", "''"))'")
    $r = Invoke-SpoGraph -Session $script:Session -Path "/groups?`$filter=$f&`$select=id"
    $id = @($r.value)[0].id
    if (-not $id) { throw "Entra group '$Name' not found" }
    $script:GroupIds[$Name] = $id
    return $id
}

# A plan member → the login name SharePoint resolves (ensureuser).
function ConvertTo-LabLoginName {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Spec)
    $kind, $value = $Spec -split ':', 2
    switch ($kind) {
        'user' { return "i:0#.f|membership|$value" }
        'group' { return "c:0t.c|tenant|$(Get-LabGroupId -Name $value)" }
        'everyoneExceptExternal' { return "c:0-.f|rolemanager|spo-grid-all-users/$TenantId" }
        'everyone' { return 'c:0(.s|true' }
        default { throw "Not a login member: $Spec" }
    }
}

# The plan names built-in permission levels in English; a site in another language calls
# them something else ("Bewerken", "Lezen"), so those are found by kind instead of by name.
$script:LabBuiltInRoleKinds = @{ 'Limited Access' = 1; 'Read' = 2; 'Contribute' = 3; 'Design' = 4; 'Full Control' = 5; 'Edit' = 6 }

# The REST path of a permission level: by kind for a built-in one, by name for a custom one.
function Get-LabRoleDefPath {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][string]$Role)
    if ($script:LabBuiltInRoleKinds.ContainsKey($Role)) { return "roledefinitions/getbytype($($script:LabBuiltInRoleKinds[$Role]))" }
    return "roledefinitions/getbyname('$([uri]::EscapeDataString($Role.Replace("'", "''")))')"
}

function Get-LabRoleDefId {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$WebUrl, [Parameter(Mandatory)][string]$Role)
    if ($DryRun) { return 0 }
    return (Invoke-LabSpo -Url "$WebUrl/_api/web/$(Get-LabRoleDefPath -Role $Role)?`$select=Id").Id
}

# The principal id of a member in this web: a SharePoint group by name, anything else via ensureuser.
function Get-LabPrincipalId {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$WebUrl, [Parameter(Mandatory)][string]$Spec)
    if ($DryRun) { return 0 }
    if ($Spec -like 'spgroup:*') {
        $name = $Spec.Substring(8)
        return (Invoke-LabSpo -Url "$WebUrl/_api/web/sitegroups/getbyname('$([uri]::EscapeDataString($name.Replace("'", "''")))')?`$select=Id").Id
    }

    return (Invoke-LabSpo -Method POST -Url "$WebUrl/_api/web/ensureuser" -Body @{ logonName = (ConvertTo-LabLoginName -Spec $Spec) }).Id
}

# Give one member one level at a scope (web or list); skip (with a warning) a member that cannot be resolved.
function Add-LabPermission {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$WebUrl, [Parameter(Mandatory)][string]$ScopeApi, [Parameter(Mandatory)][string]$Spec, [Parameter(Mandatory)][string]$Role)
    try {
        $principalId = Get-LabPrincipalId -WebUrl $WebUrl -Spec $Spec
        $rid = Get-LabRoleDefId -WebUrl $WebUrl -Role $Role
        Invoke-LabSpo -Method POST -Url "$ScopeApi/roleassignments/addroleassignment(principalid=$principalId,roledefid=$rid)" | Out-Null
        $script:Log.Add("  grant $Role to $Spec")
    }
    catch { $script:Warnings.Add("$ScopeApi : $Spec ($Role): $($_.Exception.Message)") }
}
#endregion Requests

#region Steps
function New-LabSiteCollection {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Site)
    $url = "$script:Root$($Site.url)"
    if (-not $DryRun -and (Invoke-LabSpo -Url "$url/_api/web?`$select=Id" -AllowNotFound)) { Write-Host "  exists: $url" -ForegroundColor Gray; return $url }
    $template = if ($Site.template -eq 'communication') { 'SITEPAGEPUBLISHING#0' } else { 'STS#3' }
    $r = Invoke-LabSpo -Method POST -Url "$script:Root/_api/SPSiteManager/create" -Body @{ request = @{ Title = $Site.title; Url = $url; Lcid = 1033; ShareByEmailEnabled = $false; WebTemplate = $template; Owner = $Site.owner } }
    if (-not $DryRun) {
        for ($i = 0; $i -lt 30 -and [int]$r.SiteStatus -ne 2; $i++) {
            Start-Sleep -Seconds 5
            $r = Invoke-LabSpo -Url "$script:Root/_api/SPSiteManager/status?url='$([uri]::EscapeDataString($url))'"
        }

        if ([int]$r.SiteStatus -ne 2) { throw "Site $url was not ready after 150 s (status $($r.SiteStatus))" }
    }

    Write-Host "  created: $url" -ForegroundColor Green
    return $url
}

# SharePoint's base permission bits (SP.PermissionKind), low word.
$script:PermDeleteListItems = 0x8
$script:PermApproveItems = 0x10

# Does the site have a permission level of this name? Listed rather than fetched by name:
# SharePoint answers getbyname for a missing level with HTTP 500, not 404.
function Test-LabRoleExists {
    [CmdletBinding()]
    [OutputType([bool])]
    param([Parameter(Mandatory)][string]$Url, [Parameter(Mandatory)][string]$Name)
    $defs = Invoke-LabSpo -Url "$Url/_api/web/roledefinitions?`$select=Name"
    return @($defs.value | Where-Object { $_.Name -eq $Name }).Count -gt 0
}

function Add-LabCustomRoles {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Url, $Roles = @())
    foreach ($r in @($Roles) | Where-Object { $_ }) {
        if (-not $DryRun -and (Test-LabRoleExists -Url $Url -Name $r.name)) { continue }
        $base = if ($DryRun) { @{ BasePermissions = @{ High = '0'; Low = '0' } } } else { Invoke-LabSpo -Url "$Url/_api/web/$(Get-LabRoleDefPath -Role $r.base)" }
        $low = [int64]$base.BasePermissions.Low
        if ($r.removeDelete) { $low = $low -band (-bnot $script:PermDeleteListItems) }
        if ($r.addApprove) { $low = $low -bor $script:PermApproveItems }
        Invoke-LabSpo -Method POST -Url "$Url/_api/web/roledefinitions" -Body @{ Name = $r.name; Description = $r.description; BasePermissions = @{ High = [string]$base.BasePermissions.High; Low = [string]$low } } | Out-Null
        $script:Log.Add("  permission level $($r.name)")
    }
}

# The id of a SharePoint group in this site, created when it is not there yet.
function Get-LabSiteGroupId {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Url, [Parameter(Mandatory)]$Group)
    $existing = if ($DryRun) { $null } else { Invoke-LabSpo -Url "$Url/_api/web/sitegroups/getbyname('$([uri]::EscapeDataString($Group.name.Replace("'", "''")))')?`$select=Id" -AllowNotFound }
    if ($existing) { return $existing.Id }
    return (Invoke-LabSpo -Method POST -Url "$Url/_api/web/sitegroups" -Body @{ Title = $Group.name; Description = [string]$Group.finding }).Id
}

# Add each member to a SharePoint group; a member that cannot be added is a warning, not a stop.
function Add-LabGroupMembers {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Url, [Parameter(Mandatory)]$Group, $GroupId)
    foreach ($m in @($Group.members) | Where-Object { $_ }) {
        try {
            Invoke-LabSpo -Method POST -Url "$Url/_api/web/sitegroups/getbyid($GroupId)/users" -Body @{ LoginName = (ConvertTo-LabLoginName -Spec $m) } | Out-Null
            $script:Log.Add("    member $m")
        }
        catch { $script:Warnings.Add("$Url group $($Group.name): $m : $($_.Exception.Message)") }
    }
}

function Add-LabGroups {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Url, $Groups = @())
    foreach ($g in @($Groups)) {
        $gid = Get-LabSiteGroupId -Url $Url -Group $g
        $script:Log.Add("  group $($g.name)")
        Add-LabGroupMembers -Url $Url -Group $g -GroupId $gid
        if ($g.role) { Add-LabPermission -WebUrl $Url -ScopeApi "$Url/_api/web" -Spec "spgroup:$($g.name)" -Role $g.role }
    }
}

# A web or list that the plan gives its own permissions: break inheritance (unless it
# already has), then grant each planned member its level.
function Set-LabUniquePermissions {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$WebUrl, [Parameter(Mandatory)][string]$ScopeApi, $Existing, $Permissions = @())
    if (-not $Existing.HasUniqueRoleAssignments) { Invoke-LabSpo -Method POST -Url "$ScopeApi/breakroleinheritance(copyRoleAssignments=false,clearSubscopes=true)" | Out-Null }
    foreach ($p in @($Permissions) | Where-Object { $_ }) { Add-LabPermission -WebUrl $WebUrl -ScopeApi $ScopeApi -Spec $p.member -Role $p.role }
}

function Add-LabAdmins {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Url, $Admins = @())
    foreach ($a in @($Admins)) {
        try {
            $uid = Get-LabPrincipalId -WebUrl $Url -Spec "user:$a"
            Invoke-LabSpo -Method POST -Url "$Url/_api/web/getuserbyid($uid)" -Body @{ IsSiteAdmin = $true } -ExtraHeaders @{ "X-HTTP-Method" = "MERGE"; "IF-MATCH" = "*" } | Out-Null
            $script:Log.Add("  site collection admin $a")
        }
        catch { $script:Warnings.Add("$Url admin $a : $($_.Exception.Message)") }
    }
}

function Add-LabFiles {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$WebUrl, [Parameter(Mandatory)]$List)
    if ([int]$List.template -ne 101) { return }
    $root = if ($DryRun) { "/x/$($List.title)" } else { (Invoke-LabSpo -Url "$WebUrl/_api/web/lists/getbytitle('$([uri]::EscapeDataString($List.title))')/RootFolder?`$select=ServerRelativeUrl").ServerRelativeUrl }
    foreach ($f in @($List.files) | Where-Object { $_ }) {
        $name = [uri]::EscapeDataString($f.Replace("'", "''"))
        Invoke-LabSpo -Method POST -Url "$WebUrl/_api/web/GetFolderByServerRelativeUrl('$root')/Files/add(url='$name',overwrite=false)" -EmptyBody -Tolerate 400, 409 | Out-Null
    }
}

function Add-LabLists {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$WebUrl, $Lists = @())
    foreach ($l in @($Lists) | Where-Object { $_ }) {
        $api = "$WebUrl/_api/web/lists/getbytitle('$([uri]::EscapeDataString($l.title.Replace("'", "''")))')"
        $exists = if ($DryRun) { $null } else { Invoke-LabSpo -Url "$api`?`$select=Id,HasUniqueRoleAssignments" -AllowNotFound }
        if (-not $exists) { Invoke-LabSpo -Method POST -Url "$WebUrl/_api/web/lists" -Body @{ Title = $l.title; BaseTemplate = [int]$l.template; AllowContentTypes = $true } | Out-Null }
        $script:Log.Add("  list $($l.title)")
        if ($l.unique) { Set-LabUniquePermissions -WebUrl $WebUrl -ScopeApi $api -Existing $exists -Permissions $l.permissions }
        Add-LabFiles -WebUrl $WebUrl -List $l
    }
}

function Add-LabWeb {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ParentUrl, [Parameter(Mandatory)]$Web)
    $url = "$ParentUrl/$($Web.url)"
    $exists = if ($DryRun) { $null } else { Invoke-LabSpo -Url "$url/_api/web?`$select=Id,HasUniqueRoleAssignments" -AllowNotFound }
    if (-not $exists) {
        try {
            Invoke-LabSpo -Method POST -Url "$ParentUrl/_api/web/webinfos/add" -Body @{ parameters = @{ Url = $Web.url; Title = $Web.title; WebTemplate = 'STS#3'; UseUniquePermissions = [bool]$Web.unique; Language = 1033 } } | Out-Null
        } catch {
            # A tenant created since 2024 has subsite creation off; only an admin can turn it on
            # (SharePoint admin center → classic settings → Subsite creation). Skip, rerun later.
            if ("$_" -notmatch 'subsites are not available') { throw }
            $script:Warnings.Add("subsite $url skipped: subsite creation is off for this tenant (SharePoint admin center, classic settings page, Subsite creation: enable for all sites; then run the seeder again)")
            return
        }
    }

    $script:Log.Add("  subsite $url")
    if ($Web.unique) { Set-LabUniquePermissions -WebUrl $url -ScopeApi "$url/_api/web" -Existing $exists -Permissions $Web.permissions }
    Add-LabLists -WebUrl $url -Lists $Web.lists
    foreach ($s in @($Web.subsites) | Where-Object { $_ }) { Add-LabWeb -ParentUrl $url -Web $s }
}

function Invoke-LabSite {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Site, [switch]$IncludeSubsites)
    Write-Host "`n$($Site.title) ($($Site.url))" -ForegroundColor Cyan
    $url = New-LabSiteCollection -Site $Site
    Add-LabCustomRoles -Url $url -Roles $Site.customRoles
    Add-LabGroups -Url $url -Groups $Site.groups
    foreach ($p in @($Site.permissions) | Where-Object { $_ }) { Add-LabPermission -WebUrl $url -ScopeApi "$url/_api/web" -Spec $p.member -Role $p.role }
    Add-LabAdmins -Url $url -Admins $Site.admins
    Add-LabLists -WebUrl $url -Lists $Site.lists
    if ($IncludeSubsites) { foreach ($s in @($Site.subsites) | Where-Object { $_ }) { Add-LabWeb -ParentUrl $url -Web $s } }
}
#endregion Steps

#region Main
# Dot-sourced (the Pester tests): the functions only, nothing runs.
if ($MyInvocation.InvocationName -eq '.') { return }

if (-not $DryRun) {
    if (-not $TenantId -or -not $ClientId -or -not $CertificatePath) { throw 'TenantId, ClientId and CertificatePath are required (or use -DryRun)' }
    $raw = [IO.File]::ReadAllBytes((Resolve-Path $CertificatePath))
    $cert = if ($CertificatePath -match '\.pem$') { [Text.Encoding]::UTF8.GetString($raw) } else { [Convert]::ToBase64String($raw) }
    $password = [System.Net.NetworkCredential]::new('', $CertificatePassword).Password
    $script:Session = New-SpoSession -Settings @{ tenantId = $TenantId; clientId = $ClientId; rootUrl = $script:Root; certificate = $cert; password = $password }
}

foreach ($s in @($script:Plan.sites)) { Invoke-LabSite -Site $s -IncludeSubsites:$IncludeSubsites }
Write-Host "`n$($script:Log.Count) step(s)." -ForegroundColor Green
if ($DryRun) { $script:Log | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray } }
if ($script:Warnings.Count -gt 0) {
    Write-Host "$($script:Warnings.Count) warning(s):" -ForegroundColor Yellow
    $script:Warnings | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
}
#endregion Main
