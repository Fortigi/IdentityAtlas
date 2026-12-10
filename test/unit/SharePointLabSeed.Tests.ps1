#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester tests for the SharePoint lab seeder
    (tools/crawlers/sharepoint/dev/Invoke-SharePointLabSeed.ps1): which writes a plan
    turns into, what a second run skips, and how failures are handled.
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:seed = Join-Path $script:repoRoot 'tools' 'crawlers' 'sharepoint' 'dev' 'Invoke-SharePointLabSeed.ps1'
    $script:planPath = Join-Path ([IO.Path]::GetTempPath()) "spo-lab-plan-$([guid]::NewGuid()).json"
    @{
        tenantName = 'lab'
        sites = @(@{
            url = '/sites/a'; title = 'A'; template = 'team'; owner = 'o@lab'
            customRoles = @(@{ name = 'Contribute no delete'; base = 'Contribute'; removeDelete = $true; addApprove = $true; description = 'd' })
            groups = @(@{ name = 'A Owners'; members = @('user:x@lab', 'group:G1'); role = 'Full Control' })
            permissions = @(@{ member = 'user:y@lab'; role = 'Read' })
            admins = @('adm@lab')
            lists = @(
                @{ title = 'Docs'; template = 101; unique = $true; permissions = @(@{ member = 'user:z@lab'; role = 'Edit' }); files = @('a.docx') },
                @{ title = 'Tasks'; template = 100 }
            )
            subsites = @(@{ url = 'sub'; title = 'Sub'; unique = $false })
        })
    } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $script:planPath
    . $script:seed -PlanPath $script:planPath -TenantId 'tid-1' -DryRun
    $script:site = $script:Plan.sites[0]
    $script:Session = @{ tenantId = 'tid-1' }   # what the real run signs in with; the I/O below is mocked
    $script:root = 'https://lab.sharepoint.com'

    function script:Reset-Lab { $script:Log.Clear(); $script:Warnings.Clear(); $script:GroupIds = @{} }
    function script:New-HttpError([int]$Status) {
        $resp = [System.Net.Http.HttpResponseMessage]::new([System.Net.HttpStatusCode]$Status)
        return [Microsoft.PowerShell.Commands.HttpResponseException]::new("HTTP $Status", $resp)
    }
}

AfterAll { Remove-Item -LiteralPath $script:planPath -ErrorAction SilentlyContinue }

Describe 'Dry run of a site' {
    BeforeAll {
        Reset-Lab
        $DryRun = $true
        $IncludeSubsites = $true
        Invoke-LabSite -Site $script:site 6>$null
        $script:dry = @($script:Log)
    }

    It 'creates the site collection, its permission level, group, admin and lists' {
        $script:dry | Should -Contain "POST $script:root/_api/SPSiteManager/create"
        $script:dry | Should -Contain '  permission level Contribute no delete'
        $script:dry | Should -Contain "POST $script:root/sites/a/_api/web/sitegroups"
        $script:dry | Should -Contain '    member user:x@lab'
        $script:dry | Should -Contain '    member group:G1'
        $script:dry | Should -Contain '  grant Full Control to spgroup:A Owners'
        $script:dry | Should -Contain '  grant Read to user:y@lab'
        $script:dry | Should -Contain '  site collection admin adm@lab'
        $script:dry | Should -Contain '  list Docs'
        $script:dry | Should -Contain '  list Tasks'
    }

    It 'breaks inheritance and grants only where the plan says unique' {
        $breaks = @($script:dry | Where-Object { $_ -like '*breakroleinheritance*' })
        $breaks | Should -Be @("POST $script:root/sites/a/_api/web/lists/getbytitle('Docs')/breakroleinheritance(copyRoleAssignments=false,clearSubscopes=true)")
        $script:dry | Should -Contain '  grant Edit to user:z@lab'
        $script:dry | Should -Contain "POST $script:root/sites/a/_api/web/webinfos/add"
        $script:dry | Should -Contain "  subsite $script:root/sites/a/sub"
    }

    It 'adds files only to document libraries' {
        $files = @($script:dry | Where-Object { $_ -like '*/Files/add*' })
        $files.Count | Should -Be 1
        $files[0] | Should -BeLike "*GetFolderByServerRelativeUrl('/x/Docs')/Files/add(url='a.docx',overwrite=false)"
    }
}

Describe 'ConvertTo-LabLoginName' {
    BeforeEach { Reset-Lab }

    It 'builds the claim SharePoint resolves for each kind of member' {
        $DryRun = $true
        ConvertTo-LabLoginName -Spec 'user:x@lab' | Should -Be 'i:0#.f|membership|x@lab'
        ConvertTo-LabLoginName -Spec 'everyoneExceptExternal' | Should -Be 'c:0-.f|rolemanager|spo-grid-all-users/tid-1'
        ConvertTo-LabLoginName -Spec 'everyone' | Should -Be 'c:0(.s|true'
        { ConvertTo-LabLoginName -Spec 'spgroup:X' } | Should -Throw '*Not a login member*'
    }

    It 'looks an Entra group up once by display name, escaping quotes' {
        $DryRun = $false
        Mock Invoke-SpoGraph { [pscustomobject]@{ value = @(@{ id = 'g-1' }) } }
        ConvertTo-LabLoginName -Spec "group:O'Neil team" | Should -Be 'c:0t.c|tenant|g-1'
        ConvertTo-LabLoginName -Spec "group:O'Neil team" | Should -Be 'c:0t.c|tenant|g-1'
        Should -Invoke Invoke-SpoGraph -Times 1 -Exactly -ParameterFilter { $Path -like "*$([uri]::EscapeDataString("displayName eq 'O''Neil team'"))*" }
    }

    It 'refuses a group the directory does not know' {
        $DryRun = $false
        Mock Invoke-SpoGraph { [pscustomobject]@{ value = @() } }
        { Get-LabGroupId -Name 'Ghosts' } | Should -Throw "*'Ghosts' not found*"
    }
}

Describe 'Add-LabCustomRoles' {
    BeforeEach {
        Reset-Lab
        $DryRun = $false
        Mock Invoke-LabSpo {
            if ($Method -eq 'POST') { return }
            if ($Url -like "*getbytype(3)") { return [pscustomobject]@{ BasePermissions = @{ High = '432'; Low = '47' } } }
            if ($Url -like '*roledefinitions?$select=Name') { return [pscustomobject]@{ value = @([pscustomobject]@{ Name = 'Bewerken' }, [pscustomobject]@{ Name = 'Already there' }) } }
            return $null
        }
    }

    It 'derives the level from its base: drop delete (0x8), add approve (0x10), keep the high word' {
        Add-LabCustomRoles -Url 'https://lab/s' -Roles @([pscustomobject]@{ name = 'Both'; base = 'Contribute'; removeDelete = $true; addApprove = $true; description = 'd' })
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter { $Method -eq 'POST' -and $Body.Name -eq 'Both' -and $Body.BasePermissions.Low -eq '55' -and $Body.BasePermissions.High -eq '432' }
    }

    It 'changes only the bit it is told to' {
        Add-LabCustomRoles -Url 'https://lab/s' -Roles @([pscustomobject]@{ name = 'NoDelete'; base = 'Contribute'; removeDelete = $true })
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter { $Method -eq 'POST' -and $Body.BasePermissions.Low -eq '39' }
    }

    It 'leaves a level that already exists alone' {
        Add-LabCustomRoles -Url 'https://lab/s' -Roles @([pscustomobject]@{ name = 'Already there'; base = 'Contribute'; addApprove = $true })
        Should -Invoke Invoke-LabSpo -Times 0 -Exactly -ParameterFilter { $Method -eq 'POST' }
        $script:Log.Count | Should -Be 0
    }
}

Describe 'Add-LabGroups' {
    BeforeEach {
        Reset-Lab
        $DryRun = $false
        Mock Add-LabPermission { }
        Mock ConvertTo-LabLoginName { if ($Spec -eq 'user:gone@lab') { throw 'user not found' }; "login:$Spec" }
    }

    It 'reuses a group that exists and keeps going past a member that cannot be added' {
        Mock Invoke-LabSpo { if ($Method -ne 'POST') { [pscustomobject]@{ Id = 7 } } }
        Add-LabGroups -Url 'https://lab/s' -Groups @([pscustomobject]@{ name = 'Old'; members = @('user:gone@lab', 'user:x@lab'); role = 'Read' })
        Should -Invoke Invoke-LabSpo -Times 0 -Exactly -ParameterFilter { $Url -eq 'https://lab/s/_api/web/sitegroups' }
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter { $Url -eq 'https://lab/s/_api/web/sitegroups/getbyid(7)/users' -and $Body.LoginName -eq 'login:user:x@lab' }
        $script:Warnings.Count | Should -Be 1
        $script:Warnings[0] | Should -BeLike '*group Old: user:gone@lab : user not found'
        $script:Log | Should -Contain '    member user:x@lab'
        $script:Log | Should -Not -Contain '    member user:gone@lab'
        Should -Invoke Add-LabPermission -Times 1 -Exactly -ParameterFilter { $Spec -eq 'spgroup:Old' -and $Role -eq 'Read' }
    }

    It 'creates a missing group and adds members to the new id; no level when the plan gives none' {
        Mock Invoke-LabSpo { if ($Method -eq 'POST' -and $Url -like '*/sitegroups') { [pscustomobject]@{ Id = 42 } } }
        Add-LabGroups -Url 'https://lab/s' -Groups @([pscustomobject]@{ name = 'New'; finding = 'why'; members = @('user:x@lab') })
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter { $Url -eq 'https://lab/s/_api/web/sitegroups' -and $Body.Title -eq 'New' -and $Body.Description -eq 'why' }
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter { $Url -eq 'https://lab/s/_api/web/sitegroups/getbyid(42)/users' }
        Should -Invoke Add-LabPermission -Times 0 -Exactly
    }
}

Describe 'Set-LabUniquePermissions' {
    BeforeEach {
        Mock Invoke-LabSpo { }
        Mock Add-LabPermission { }
    }

    It 'breaks inheritance on a new scope and grants each planned member' {
        Set-LabUniquePermissions -WebUrl 'https://lab/s' -ScopeApi 'https://lab/s/_api/web' -Existing $null -Permissions @(@{ member = 'user:a'; role = 'Read' }, @{ member = 'user:b'; role = 'Edit' })
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter { $Url -eq 'https://lab/s/_api/web/breakroleinheritance(copyRoleAssignments=false,clearSubscopes=true)' }
        Should -Invoke Add-LabPermission -Times 2 -Exactly
        Should -Invoke Add-LabPermission -Times 1 -Exactly -ParameterFilter { $Spec -eq 'user:b' -and $Role -eq 'Edit' -and $ScopeApi -eq 'https://lab/s/_api/web' }
    }

    It 'does not break inheritance again on a scope that already has its own, and copes with no grants' {
        Set-LabUniquePermissions -WebUrl 'https://lab/s' -ScopeApi 'https://lab/s/_api/web' -Existing ([pscustomobject]@{ HasUniqueRoleAssignments = $true }) -Permissions $null
        Should -Invoke Invoke-LabSpo -Times 0 -Exactly
        Should -Invoke Add-LabPermission -Times 0 -Exactly
    }
}

Describe 'Invoke-LabSpo' {
    BeforeEach {
        $DryRun = $false
        Mock Get-SpoAccessToken { 'tok' }
    }

    It 'sends the bearer token and returns the answer' {
        Mock Invoke-SpoHttp { [pscustomobject]@{ Id = 5 } }
        (Invoke-LabSpo -Url 'https://lab/x').Id | Should -Be 5
        Should -Invoke Invoke-SpoHttp -Times 1 -Exactly -ParameterFilter { $Headers.Authorization -eq 'Bearer tok' -and $Method -eq 'GET' }
    }

    It 'turns 404 into nothing only when asked, and tolerates the listed statuses' {
        Mock Invoke-SpoHttp { throw (New-HttpError 404) }
        Invoke-LabSpo -Url 'https://lab/x' -AllowNotFound | Should -BeNullOrEmpty
        { Invoke-LabSpo -Url 'https://lab/x' } | Should -Throw '*HTTP 404*'
        Mock Invoke-SpoHttp { throw (New-HttpError 409) }
        Invoke-LabSpo -Method POST -Url 'https://lab/x' -Tolerate 400, 409 | Should -BeNullOrEmpty
        { Invoke-LabSpo -Method POST -Url 'https://lab/x' -AllowNotFound } | Should -Throw '*HTTP 409*'
    }

    It 'in a dry run logs writes, skips reads and sends nothing' {
        $DryRun = $true
        Reset-Lab
        Mock Invoke-SpoHttp { throw 'must not be called' }
        Invoke-LabSpo -Url 'https://lab/read' | Should -BeNullOrEmpty
        Invoke-LabSpo -Method POST -Url 'https://lab/write' | Should -BeNullOrEmpty
        @($script:Log) | Should -Be @('POST https://lab/write')
    }
}

Describe 'Get-LabRoleDefPath' {
    It 'finds a built-in level by kind, so a site in another language still resolves it' {
        Get-LabRoleDefPath -Role 'Full Control' | Should -Be 'roledefinitions/getbytype(5)'
        Get-LabRoleDefPath -Role 'Edit' | Should -Be 'roledefinitions/getbytype(6)'
        Get-LabRoleDefPath -Role 'Contribute' | Should -Be 'roledefinitions/getbytype(3)'
        Get-LabRoleDefPath -Role 'Read' | Should -Be 'roledefinitions/getbytype(2)'
    }

    It 'finds a custom level by its (escaped) name' {
        Get-LabRoleDefPath -Role "Contribute no delete" | Should -Be "roledefinitions/getbyname('Contribute%20no%20delete')"
        Get-LabRoleDefPath -Role "Owner's read" | Should -Be "roledefinitions/getbyname('Owner%27%27s%20read')"
    }
}

Describe 'Add-LabWeb' {
    BeforeEach {
        Reset-Lab
        $DryRun = $false
        Mock Invoke-LabSpo { return $null }
        Mock Set-LabUniquePermissions {}
        Mock Add-LabLists {}
    }

    It 'creates a missing subsite through webinfos/add with the creation-information properties SharePoint knows' {
        Add-LabWeb -ParentUrl 'https://lab/sites/a' -Web ([pscustomobject]@{ url = 'sub'; title = 'Sub'; unique = $true })
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter {
            $Method -eq 'POST' -and $Url -eq 'https://lab/sites/a/_api/web/webinfos/add' -and
            $Body.parameters.UseUniquePermissions -eq $true -and -not $Body.parameters.ContainsKey('UseSamePermissionsAsParentSite') -and
            $Body.parameters.Url -eq 'sub' -and $Body.parameters.WebTemplate -eq 'STS#3'
        }
        Should -Invoke Set-LabUniquePermissions -Times 1 -Exactly
    }

    It 'inherits permissions when the plan does not ask for unique ones' {
        Add-LabWeb -ParentUrl 'https://lab/sites/a' -Web ([pscustomobject]@{ url = 'sub'; title = 'Sub' })
        Should -Invoke Invoke-LabSpo -Times 1 -Exactly -ParameterFilter { $Method -eq 'POST' -and $Body.parameters.UseUniquePermissions -eq $false }
        Should -Invoke Set-LabUniquePermissions -Times 0 -Exactly
    }
}

Describe 'Add-LabWeb on a tenant with subsite creation off' {
    BeforeEach {
        Reset-Lab
        $DryRun = $false
        Mock Set-LabUniquePermissions {}
        Mock Add-LabLists {}
    }

    It 'warns and skips the subsite (and what is below it) instead of failing the whole seed' {
        Mock Invoke-LabSpo { if ($Method -eq 'POST') { throw 'New subsites are not available for your organization. Create a new site instead.' } }
        Add-LabWeb -ParentUrl 'https://lab/sites/a' -Web ([pscustomobject]@{ url = 'sub'; title = 'Sub'; unique = $true })
        $script:Warnings.Count | Should -Be 1
        $script:Warnings[0] | Should -BeLike 'subsite https://lab/sites/a/sub skipped*'
        Should -Invoke Add-LabLists -Times 0 -Exactly
        $script:Log.Count | Should -Be 0
    }

    It 'still fails on any other error' {
        Mock Invoke-LabSpo { if ($Method -eq 'POST') { throw 'Access denied' } }
        { Add-LabWeb -ParentUrl 'https://lab/sites/a' -Web ([pscustomobject]@{ url = 'sub'; title = 'Sub' }) } | Should -Throw '*Access denied*'
    }
}

Describe 'Dry run of a site without -IncludeSubsites (the default)' {
    It 'builds the site collection but leaves its subsites out, without a warning' {
        Reset-Lab
        $DryRun = $true
        $IncludeSubsites = $false
        Invoke-LabSite -Site $script:site 6>$null
        @($script:Log) | Should -Contain '  list Docs'
        @($script:Log | Where-Object { $_ -like '*webinfos/add*' -or $_ -like '  subsite *' }).Count | Should -Be 0
        $script:Warnings.Count | Should -Be 0
    }
}