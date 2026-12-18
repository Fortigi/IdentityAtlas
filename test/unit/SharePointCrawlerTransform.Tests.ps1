#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the pure SharePoint Online record-shapers
    (tools/crawlers/sharepoint/SharePointCrawler.Transform.ps1).
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:dir = Join-Path $script:repoRoot 'tools' 'crawlers' 'sharepoint'
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Get-CapabilityId.ps1')
    . (Join-Path $script:dir 'SharePointCrawler.Transform.ps1')
    $script:gid = '7f3c2a10-0b1e-4c4d-9a55-1e2f3a4b5c6d'
}

Describe 'Resolve-SpoMember' {
    It 'reads a SharePoint group by its id, whatever its login name' {
        $r = Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 8; Id = 12; Title = 'HR Owners'; LoginName = 'HR Owners' })
        $r.kind | Should -Be 'spgroup'
        $r.spGroupId | Should -Be 12
    }

    It 'reads an Entra security group from the tenant claim, lower-cased' {
        $r = Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 4; Title = 'DEP-HR'; LoginName = "c:0t.c|tenant|$($script:gid.ToUpper())" })
        $r.kind | Should -Be 'group'
        $r.objectId | Should -Be $script:gid
        $r.ownersClaim | Should -BeFalse
    }

    It 'reads a Microsoft 365 group members claim and flags the owners claim' {
        (Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 4; LoginName = "c:0o.c|federateddirectoryclaimprovider|$script:gid" })).ownersClaim | Should -BeFalse
        $o = Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 4; LoginName = "c:0o.c|federateddirectoryclaimprovider|$($script:gid)_o" })
        $o.objectId | Should -Be $script:gid
        $o.ownersClaim | Should -BeTrue
    }

    It 'reads a user from the membership claim and prefers UserPrincipalName' {
        $a = Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 1; LoginName = 'i:0#.f|membership|Ann@Contoso.com' })
        $a.kind | Should -Be 'user'
        $a.upn | Should -Be 'ann@contoso.com'
        (Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 1; LoginName = 'i:0#.f|membership|old@contoso.com'; UserPrincipalName = 'New@contoso.com' })).upn | Should -Be 'new@contoso.com'
    }

    It 'names the tenant-wide claims' {
        (Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 4; LoginName = 'c:0-.f|rolemanager|spo-grid-all-users/abc' })).key | Should -Be 'everyoneExceptExternalUsers'
        (Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 4; LoginName = 'c:0(.s|true' })).title | Should -Be 'Everyone'
    }

    It 'skips system and app accounts' {
        Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 1; LoginName = 'SHAREPOINT\system' }) | Should -BeNullOrEmpty
        Resolve-SpoMember -Member ([pscustomobject]@{ PrincipalType = 1; LoginName = 'i:0i.t|ms.sp.ext|app@tenant' }) | Should -BeNullOrEmpty
    }
}

Describe 'New-SpoNodeRecord' {
    It 'lower-cases the id, keeps url and inheritance, and drops empty extras' {
        $n = New-SpoNodeRecord -Id 'ABC' -ResourceType 'SharePointWeb' -DisplayName 'Payroll' -Url 'https://c/sites/hr/payroll' -HasUniqueRoleAssignments $true -Extra @{ depth = 1; blank = ''; none = $null }
        $n.id | Should -Be 'abc'
        $n.resourceType | Should -Be 'SharePointWeb'
        $n.externalId | Should -Be 'https://c/sites/hr/payroll'
        $n.extendedAttributes.hasUniqueRoleAssignments | Should -BeTrue
        $n.extendedAttributes.depth | Should -Be 1
        $n.extendedAttributes.ContainsKey('blank') | Should -BeFalse
        $n.extendedAttributes.ContainsKey('none') | Should -BeFalse
    }

    It 'refuses a type that is not a SharePoint container' {
        { New-SpoNodeRecord -Id 'x' -ResourceType 'Group' -DisplayName 'x' } | Should -Throw
    }
}

Describe 'New-SpoContainsEdge' {
    It 'propagates into a child that inherits' {
        (New-SpoContainsEdge -ParentId 'P' -ChildId 'C' -ChildHasUniqueRoleAssignments $false).extendedAttributes.propagates | Should -BeTrue
    }

    It 'stops at a child that breaks inheritance' {
        $e = New-SpoContainsEdge -ParentId 'P' -ChildId 'C' -ChildHasUniqueRoleAssignments $true
        $e.extendedAttributes.propagates | Should -BeFalse
        $e.relationshipType | Should -Be 'Contains'
        $e.parentResourceId | Should -Be 'p'
        $e.childResourceId | Should -Be 'c'
    }
}

Describe 'Get-SpoEnabledActivities' {
    # The masks are the ones SharePoint Online gives these levels (read from a real tenant).
    It 'reads <Name> as <Expected>' -ForEach @(
        @{ Name = 'Full Control'; High = '2147483647'; Low = '4294967295'; Expected = @('Read', 'Write', 'Delete', 'Administer') }
        @{ Name = 'Design'; High = '432'; Low = '1012866047'; Expected = @('Read', 'Write', 'Delete') }
        @{ Name = 'Edit'; High = '432'; Low = '1011030767'; Expected = @('Read', 'Write', 'Delete') }
        @{ Name = 'Contribute'; High = '432'; Low = '1011028719'; Expected = @('Read', 'Write', 'Delete') }
        @{ Name = 'Contribute without delete'; High = '432'; Low = '1011028711'; Expected = @('Read', 'Write') }
        @{ Name = 'Read'; High = '176'; Low = '138612833'; Expected = @('Read') }
        @{ Name = 'add only (a drop box)'; High = '0'; Low = '2'; Expected = @('Write') }
        @{ Name = 'edit only'; High = '0'; Low = '4'; Expected = @('Write') }
        @{ Name = 'manage permissions only'; High = '0'; Low = '33554432'; Expected = @('Administer') }
        @{ Name = 'manage web only'; High = '0'; Low = '1073741824'; Expected = @('Administer') }
    ) {
        $r = Get-SpoEnabledActivities -BasePermissions ([pscustomobject]@{ High = $High; Low = $Low })
        $r | Should -Be $Expected
    }
    It 'reads Limited Access as a level that allows no activity: an empty list, not nothing' {
        $r = Get-SpoEnabledActivities -BasePermissions ([pscustomobject]@{ High = '48'; Low = '134287360' })
        , $r | Should -BeOfType [array]
        $r.Count | Should -Be 0
    }
    It 'claims nothing for a level that came without a mask' -ForEach @(
        @{ Mask = $null }, @{ Mask = [pscustomobject]@{ High = '1' } }, @{ Mask = [pscustomobject]@{ High = '1'; Low = '' } }
    ) {
        Get-SpoEnabledActivities -BasePermissions $Mask | Should -Be $null
    }
    It 'only names activity types of the shared vocabulary' {
        $vocabulary = (Get-Content (Join-Path $PSScriptRoot '..' '..' 'tools' 'crawlers' 'shared' 'vocabularies' 'activity-types.json') -Raw | ConvertFrom-Json).values.value
        $all = Get-SpoEnabledActivities -BasePermissions ([pscustomobject]@{ High = '2147483647'; Low = '4294967295' })
        $all | Where-Object { $_ -notin $vocabulary } | Should -BeNullOrEmpty
    }
}

Describe 'New-SpoRoleAtNodeRecord' {
    It 'says what the level allows, as a list also when it is one thing, and null when unknown' {
        $read = New-SpoRoleAtNodeRecord -NodeId 'n1' -NodeName 'x' -RoleName 'Read' -BasePermissions ([pscustomobject]@{ High = '176'; Low = '138612833' })
        ($read | ConvertTo-Json -Depth 4 -Compress) | Should -Match '"enabledActivities":\["Read"\]'
        $limited = New-SpoRoleAtNodeRecord -NodeId 'n1' -NodeName 'x' -RoleName 'Limited Access' -BasePermissions ([pscustomobject]@{ High = '48'; Low = '134287360' })
        ($limited | ConvertTo-Json -Depth 4 -Compress) | Should -Match '"enabledActivities":\[\]'
        $unknown = New-SpoRoleAtNodeRecord -NodeId 'n1' -NodeName 'x' -RoleName 'Read'
        $unknown.ContainsKey('enabledActivities') | Should -BeTrue
        ($unknown | ConvertTo-Json -Depth 4 -Compress) | Should -Match '"enabledActivities":null'
    }

    It 'uses the engine id for (node, permission level) and records the target' {
        $r = New-SpoRoleAtNodeRecord -NodeId 'NODE-1' -NodeName 'HR Portal' -RoleName 'Full Control' -IsCustom $false
        $r.id | Should -Be (Get-CapabilityId -TargetNodeId 'node-1' -CapabilityId 'Full Control')
        $r.displayName | Should -Be 'Full Control @ HR Portal'
        $r.resourceType | Should -Be 'SharePointRoleAssignment'
        $r.extendedAttributes.targetNodeId | Should -Be 'node-1'
        $r.extendedAttributes.capabilityId | Should -Be 'Full Control'
        $r.extendedAttributes.isCustom | Should -BeFalse
    }

    It 'gives a different id per node and per level' {
        $a = (New-SpoRoleAtNodeRecord -NodeId 'n1' -NodeName 'x' -RoleName 'Read').id
        $a | Should -Not -Be (New-SpoRoleAtNodeRecord -NodeId 'n2' -NodeName 'x' -RoleName 'Read').id
        $a | Should -Not -Be (New-SpoRoleAtNodeRecord -NodeId 'n1' -NodeName 'x' -RoleName 'Edit').id
    }
}

Describe 'New-SpoGrantRecord' {
    It 'makes a permission grant Direct, allow, reaching descendants' {
        $g = New-SpoGrantRecord -ResourceId 'cap' -PrincipalId 'ABC' -PrincipalType 'User' -ResourceType 'SharePointRoleAssignment' -Extra @{ siteCollectionAdmin = $true }
        $g.assignmentType | Should -Be 'Direct'
        $g.effect | Should -Be 'allow'
        $g.propagationScope | Should -Be 'selfAndDescendants'
        $g.principalId | Should -Be 'abc'
        $g.extendedAttributes.siteCollectionAdmin | Should -BeTrue
    }

    It 'makes a group membership a plain Direct row without effect or extras' {
        $m = New-SpoGrantRecord -ResourceId 'grp' -PrincipalId 'u' -PrincipalType 'User' -ResourceType 'SharePointGroup'
        $m.assignmentType | Should -Be 'Direct'
        $m.ContainsKey('effect') | Should -BeFalse
        $m.ContainsKey('propagationScope') | Should -BeFalse
        $m.ContainsKey('extendedAttributes') | Should -BeFalse
    }
}

Describe 'Group, claim and unknown-user records' {
    It 'scopes a SharePoint group id to its site' {
        $g = [pscustomobject]@{ Id = 5; Title = 'Owners'; Description = 'd'; OwnerTitle = 'o' }
        $a = New-SpoGroupRecord -SiteId 'SITE-A' -SiteTitle 'A' -Group $g
        $b = New-SpoGroupRecord -SiteId 'site-b' -SiteTitle 'B' -Group $g
        $a.id | Should -Not -Be $b.id
        $a.id | Should -Be (New-SpoSyntheticId -Scope 'site-a' -Key 'spo-group:5')
        $a.resourceType | Should -Be 'SharePointGroup'
        $a.extendedAttributes.spGroupId | Should -Be 5
    }

    It 'makes one Group-shaped resource per claim per tenant' {
        $ref = @{ key = 'everyone'; title = 'Everyone'; login = 'c:0(.s|true' }
        $c = New-SpoClaimRecord -TenantId 'T' -Ref $ref
        $c.resourceType | Should -Be 'Group'
        $c.id | Should -Be (New-SpoClaimRecord -TenantId 't' -Ref $ref).id
        $c.extendedAttributes.wellKnownClaim | Should -Be 'everyone'
    }

    It 'derives an orphaned user from the login name' {
        $s = New-SpoUnknownUserStub -TenantId 't' -Ref @{ upn = 'gone@c.com'; title = ''; login = 'i:0#.f|membership|gone@c.com' }
        $s.displayName | Should -Be 'gone@c.com'
        $s.principalType | Should -Be 'User'
        $s.extendedAttributes.orphaned | Should -BeTrue
    }

    It 'never lets a pipe reach the engine id' {
        New-SpoSyntheticId -Scope 'a|b' -Key 'c|d' | Should -Be (Get-CapabilityId -TargetNodeId 'a/b' -CapabilityId 'c/d')
    }
}

Describe 'Test-SpoRoleCounts' {
    It 'leaves SharePoint plumbing out unless asked' {
        Test-SpoRoleCounts -RoleName 'Limited Access' -IncludeLimitedAccess $false | Should -BeFalse
        Test-SpoRoleCounts -RoleName 'Web-Only Limited Access' -IncludeLimitedAccess $false | Should -BeFalse
        Test-SpoRoleCounts -RoleName 'Limited Access' -IncludeLimitedAccess $true | Should -BeTrue
        Test-SpoRoleCounts -RoleName 'Read' -IncludeLimitedAccess $false | Should -BeTrue
        Test-SpoRoleCounts -RoleName '' -IncludeLimitedAccess $true | Should -BeFalse
    }

    It 'recognises Limited Access in another language by its kind or by being hidden' {
        Test-SpoRoleCounts -RoleName 'Beperkte toegang' -RoleTypeKind 1 -IncludeLimitedAccess $false | Should -BeFalse
        Test-SpoRoleCounts -RoleName 'Beperkte toegang tot alleen web' -Hidden $true -IncludeLimitedAccess $false | Should -BeFalse
        Test-SpoRoleCounts -RoleName 'Beperkte toegang' -RoleTypeKind 1 -IncludeLimitedAccess $true | Should -BeTrue
        Test-SpoRoleCounts -RoleName 'Lezen' -RoleTypeKind 2 -IncludeLimitedAccess $false | Should -BeTrue
        Test-SpoRoleCounts -RoleName 'Bijdragen zonder verwijderen' -RoleTypeKind 0 -IncludeLimitedAccess $false | Should -BeTrue
    }
}

Describe 'Get-SpoWebName' {
    It 'uses the title, trimmed' {
        Get-SpoWebName -Web ([pscustomobject]@{ Title = ' HR Portal '; Url = 'https://t.sharepoint.com/sites/hr' }) | Should -Be 'HR Portal'
    }
    It 'falls back to the URL when the web has no title (the root site of a fresh tenant)' {
        Get-SpoWebName -Web ([pscustomobject]@{ Title = ''; Url = 'https://t.sharepoint.com/' }) | Should -Be 'https://t.sharepoint.com'
        Get-SpoWebName -Web ([pscustomobject]@{ Title = $null; Url = 'https://t.sharepoint.com/sites/x' }) | Should -Be 'https://t.sharepoint.com/sites/x'
    }
}
