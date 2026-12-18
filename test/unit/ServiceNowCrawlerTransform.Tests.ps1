#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/servicenow/ServiceNowCrawler.Transform.ps1.

.DESCRIPTION
    Pure shapers, no mocks. Inputs are chosen so a wrong decision gives a different
    answer: a locked-out but active account, a role held both directly and through two
    groups, a granted_by placeholder, references to rows the run did not read, an
    anchor value that is not a GUID.

.USAGE
    Invoke-Pester -Path test/unit/ServiceNowCrawlerTransform.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'servicenow' 'ServiceNowCrawler.Transform.ps1')
    $script:U1 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1'
    $script:U2 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa2'
    $script:G1 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1'
    $script:G2 = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2'
    $script:R1 = 'ccccccccccccccccccccccccccccccc1'
    $script:R2 = 'ccccccccccccccccccccccccccccccc2'
}

Describe 'Value helpers' {
    It 'reads ServiceNow boolean strings and real booleans' {
        ConvertFrom-ServiceNowBool 'true' | Should -BeTrue
        ConvertFrom-ServiceNowBool ' TRUE ' | Should -BeTrue
        ConvertFrom-ServiceNowBool 'false' | Should -BeFalse
        ConvertFrom-ServiceNowBool '' | Should -BeFalse
        ConvertFrom-ServiceNowBool $true | Should -BeTrue
    }

    It 'turns the stored UTC date-time into ISO 8601 and rejects anything else' {
        ConvertFrom-ServiceNowDateTime '2024-03-14 09:12:05' | Should -Be '2024-03-14T09:12:05Z'
        ConvertFrom-ServiceNowDateTime '14-03-2024 09:12' | Should -BeNullOrEmpty
        ConvertFrom-ServiceNowDateTime '' | Should -BeNullOrEmpty
    }

    It 'accepts only a 32-hex sys_id as a reference, lower-cased' {
        Get-ServiceNowSysId 'ABCDEFABCDEFABCDEFABCDEFABCDEF12' | Should -Be 'abcdefabcdefabcdefabcdefabcdef12'
        Get-ServiceNowSysId 'not-applicable' | Should -BeNullOrEmpty
        Get-ServiceNowSysId 'abcdefabcdefabcdefabcdefabcdef1' | Should -BeNullOrEmpty
    }

    It 'reads the Entra anchor only when it is a GUID, normalised' {
        $row = [pscustomobject]@{ u_entra_object_id = 'F428D622-9798-4214-9C1E-6A12FE8E783B'; other = 'x' }
        Get-ServiceNowEntraObjectId -Row $row -AnchorField 'u_entra_object_id' | Should -Be 'f428d622-9798-4214-9c1e-6a12fe8e783b'
        Get-ServiceNowEntraObjectId -Row $row -AnchorField 'other' | Should -BeNullOrEmpty
        Get-ServiceNowEntraObjectId -Row $row -AnchorField '' | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-ServiceNowPrincipalRecord' {
    It 'maps an Entra-provisioned person and marks where the account comes from' {
        $row = [pscustomobject]@{
            sys_id = $U1; user_name = 'eva.bakker@iidemos.com'; name = 'Eva Bakker'; first_name = 'Eva'; last_name = 'Bakker'
            email = 'eva.bakker@iidemos.com'; active = 'true'; locked_out = 'false'; web_service_access_only = 'false'
            manager = $U2; 'department.name' = 'Engineering'; title = 'Head of Engineering'; employee_number = 'E0042'
            last_login_time = '2026-12-01 08:00:00'; sys_created_on = '2026-12-10 09:37:59'; sso_source = 'sso:abc'
            u_entra_object_id = 'b418d1b4-2ad3-46e4-967e-40835e3f119b'
        }
        $rec = ConvertTo-ServiceNowPrincipalRecord -Row $row -AnchorField 'u_entra_object_id'
        $rec.externalId | Should -Be $U1
        $rec.principalType | Should -Be 'User'
        $rec.displayName | Should -Be 'Eva Bakker'
        $rec.accountEnabled | Should -BeTrue
        $rec.managerExternalId | Should -Be $U2
        $rec.department | Should -Be 'Engineering'
        $rec.employeeId | Should -Be 'E0042'
        $rec.createdDateTime | Should -Be '2026-12-10T09:37:59Z'
        $rec.extendedAttributes.entraObjectId | Should -Be 'b418d1b4-2ad3-46e4-967e-40835e3f119b'
        $rec.extendedAttributes.accountOrigin | Should -Be 'Entra ID'
        $rec.extendedAttributes.singleSignOn | Should -BeTrue
        $rec.extendedAttributes.lastLoginTime | Should -Be '2026-12-01T08:00:00Z'
    }

    It 'disables an active account that is locked out, and keeps a local integration account a User flagged as web-service-only' {
        $row = [pscustomobject]@{ sys_id = $U2; user_name = 'svc_monitoring'; name = ''; active = 'true'; locked_out = 'true'; web_service_access_only = 'true' }
        $rec = ConvertTo-ServiceNowPrincipalRecord -Row $row -AnchorField 'u_entra_object_id'
        $rec.accountEnabled | Should -BeFalse
        $rec.displayName | Should -Be 'svc_monitoring'
        $rec.principalType | Should -Be 'User'
        $rec.extendedAttributes.webServiceAccessOnly | Should -BeTrue
        $rec.extendedAttributes.accountOrigin | Should -Be 'Local'
        $rec.extendedAttributes.ContainsKey('entraObjectId') | Should -BeFalse
        $rec.ContainsKey('email') | Should -BeFalse
    }

    It 'disables an inactive account that is not locked' {
        $rec = ConvertTo-ServiceNowPrincipalRecord -Row ([pscustomobject]@{ sys_id = $U1; user_name = 'x'; active = 'false'; locked_out = 'false' })
        $rec.accountEnabled | Should -BeFalse
    }

    It 'skips a row without sys_id' {
        ConvertTo-ServiceNowPrincipalRecord -Row ([pscustomobject]@{ user_name = 'x' }) | Should -BeNullOrEmpty
    }
}

Describe 'Group and role records' {
    It 'maps a group, keeping whether it has a manager and its parent' {
        $rec = ConvertTo-ServiceNowGroupRecord -Row ([pscustomobject]@{ sys_id = $G2; name = 'Major Incident Management'; active = 'false'; parent = $G1; manager = '' })
        $rec.resourceType | Should -Be 'Group'
        $rec.enabled | Should -BeFalse
        $rec.extendedAttributes.parentGroupSysId | Should -Be $G1
        $rec.extendedAttributes.hasManager | Should -BeFalse
        $rec.extendedAttributes.ContainsKey('entraObjectId') | Should -BeFalse
    }

    It 'keeps the Entra group object id a provisioned group carries in the anchor field' {
        $row = [pscustomobject]@{ sys_id = $G1; name = 'APP-ServiceNow-Requester'; active = 'true'; u_entra_object_id = 'E911CC1A-96D3-4955-BF67-8B557ABCC6EF' }
        (ConvertTo-ServiceNowGroupRecord -Row $row -AnchorField 'u_entra_object_id').extendedAttributes.entraObjectId | Should -Be 'e911cc1a-96d3-4955-bf67-8b557abcc6ef'
        (ConvertTo-ServiceNowGroupRecord -Row $row).extendedAttributes.ContainsKey('entraObjectId') | Should -BeFalse
    }

    It 'maps a role and skips one without a name' {
        $rec = ConvertTo-ServiceNowRoleRecord -Row ([pscustomobject]@{ sys_id = $R1; name = 'security_admin'; elevated_privilege = 'true'; 'sys_scope.scope' = 'global' })
        $rec.resourceType | Should -Be 'ServiceNowRole'
        $rec.displayName | Should -Be 'security_admin'
        $rec.extendedAttributes.elevatedPrivilege | Should -BeTrue
        $rec.extendedAttributes.scope | Should -Be 'global'
        ConvertTo-ServiceNowRoleRecord -Row ([pscustomobject]@{ sys_id = $R2; name = '' }) | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-ServiceNowMemberships' {
    It 'writes one Direct row per member, drops duplicates and counts rows that point outside the run' {
        $rows = @(
            [pscustomobject]@{ user = $U1; group = $G1 },
            [pscustomobject]@{ user = $U1; group = $G1 },
            [pscustomobject]@{ user = $U2; group = $G1 },
            [pscustomobject]@{ user = $U1; group = $G2 }
        )
        $r = ConvertTo-ServiceNowMemberships -Rows $rows -UserIds @{ $U1 = $true } -GroupIds @{ $G1 = $true }
        @($r.assignments).Count | Should -Be 1
        $r.assignments[0].resourceExternalId | Should -Be $G1
        $r.assignments[0].principalExternalId | Should -Be $U1
        $r.assignments[0].assignmentType | Should -Be 'Direct'
        $r.skipped | Should -Be 2
    }
}

Describe 'ConvertTo-ServiceNowRoleAssignments' {
    BeforeAll {
        $script:rows = @(
            [pscustomobject]@{ user = $U1; role = $R1; inherited = 'false'; granted_by = ''; state = 'active' },
            [pscustomobject]@{ user = $U1; role = $R1; inherited = 'true'; granted_by = $G1; state = 'active' },
            [pscustomobject]@{ user = $U1; role = $R1; inherited = 'true'; granted_by = $G2; state = '' },
            [pscustomobject]@{ user = $U1; role = $R2; inherited = 'true'; granted_by = 'not-applicable'; included_in_role = $R1; state = 'active' },
            [pscustomobject]@{ user = $U2; role = $R1; inherited = 'false'; state = 'requested' },
            [pscustomobject]@{ user = $U1; role = 'ddddddddddddddddddddddddddddddd9'; inherited = 'false'; state = 'active' }
        )
        $script:res = ConvertTo-ServiceNowRoleAssignments -Rows $rows -UserIds @{ $U1 = $true; $U2 = $true } -RoleIds @{ $R1 = $true; $R2 = $true }
        $script:byKey = @{}
        foreach ($a in $res.assignments) { $byKey["$($a.resourceExternalId)|$($a.assignmentType)"] = $a }
    }

    It 'keeps a direct grant and an inherited grant of the same role as two rows' {
        @($res.assignments).Count | Should -Be 3
        $byKey["$R1|Direct"] | Should -Not -BeNullOrEmpty
        $byKey["$R1|Indirect"] | Should -Not -BeNullOrEmpty
    }

    It 'collapses several groups into one Indirect row that lists all of them, as an array' {
        $ind = $byKey["$R1|Indirect"]
        $ind.extendedAttributes.grantedByGroupSysIds | Should -Be @($G1, $G2)
        $byKey["$R1|Direct"].ContainsKey('extendedAttributes') | Should -BeFalse
    }

    It 'records a role that came through a containing role, and ignores the not-applicable placeholder' {
        $ind = $byKey["$R2|Indirect"]
        , $ind.extendedAttributes.includedInRoleSysIds | Should -BeOfType [array]
        $ind.extendedAttributes.includedInRoleSysIds | Should -Be @($R1)
        $ind.extendedAttributes.ContainsKey('grantedByGroupSysIds') | Should -BeFalse
    }

    It 'leaves out requested grants and counts a role the run did not read' {
        @($res.assignments | Where-Object principalExternalId -EQ $U2).Count | Should -Be 0
        $res.skipped | Should -Be 1
    }
}

Describe 'ConvertTo-ServiceNowRelationships' {
    It 'links group to role and role to role with GrantsAccessTo, parent to child group with Contains, and drops self and unknown links' {
        $r = ConvertTo-ServiceNowRelationships `
            -GroupRoleRows @([pscustomobject]@{ group = $G1; role = $R1 }, [pscustomobject]@{ group = $G1; role = $R1 }, [pscustomobject]@{ group = 'unknown'; role = $R1 }) `
            -RoleContainsRows @([pscustomobject]@{ role = $R1; contains = $R2 }, [pscustomobject]@{ role = $R2; contains = $R2 }) `
            -GroupRows @([pscustomobject]@{ sys_id = $G2; parent = $G1 }, [pscustomobject]@{ sys_id = $G1; parent = '' }) `
            -GroupIds @{ $G1 = $true; $G2 = $true } -RoleIds @{ $R1 = $true; $R2 = $true }
        @($r.grants).Count | Should -Be 2
        ($r.grants | Where-Object { $_.parentExternalId -eq $G1 }).childExternalId | Should -Be $R1
        ($r.grants | Where-Object { $_.parentExternalId -eq $R1 }).childExternalId | Should -Be $R2
        @($r.grants | ForEach-Object relationshipType | Sort-Object -Unique) | Should -Be @('GrantsAccessTo')
        @($r.contains).Count | Should -Be 1
        $r.contains[0].parentExternalId | Should -Be $G1
        $r.contains[0].childExternalId | Should -Be $G2
        $r.contains[0].relationshipType | Should -Be 'Contains'
    }
}

Describe 'ConvertTo-ServiceNowGroupOwnership' {
    It 'makes the manager the owner of a managed group, and counts a manager the run did not read' {
        $r = ConvertTo-ServiceNowGroupOwnership -GroupRows @(
            [pscustomobject]@{ sys_id = $G1; name = 'Service Desk L1'; manager = $U1 },
            [pscustomobject]@{ sys_id = $G2; name = 'Citrix Beheer'; manager = '' },
            [pscustomobject]@{ sys_id = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb3'; name = 'Gone'; manager = $U2 }
        ) -UserIds @{ $U1 = $true }
        @($r.resources).Count | Should -Be 1
        $r.resources[0].externalId | Should -Be "ownership:$G1"
        $r.resources[0].resourceType | Should -Be 'GroupOwnership'
        $r.relationships[0].parentExternalId | Should -Be $G1
        $r.relationships[0].childExternalId | Should -Be "ownership:$G1"
        $r.relationships[0].relationshipType | Should -Be 'HasOwnership'
        $r.assignments[0].principalExternalId | Should -Be $U1
        $r.assignments[0].resourceExternalId | Should -Be "ownership:$G1"
        $r.skipped | Should -Be 1
    }
}

Describe 'ConvertTo-ServiceNowSyncedFrom' {
    It 'links only accounts whose Entra account Identity Atlas has, case-insensitively, and returns the rest as missing' {
        $principals = @(
            @{ externalId = $U1; extendedAttributes = @{ entraObjectId = 'b418d1b4-2ad3-46e4-967e-40835e3f119b' } },
            @{ externalId = $U2; extendedAttributes = @{ entraObjectId = '11111111-2222-3333-4444-555555555555' } },
            @{ externalId = 'local'; extendedAttributes = @{} }
        )
        $r = ConvertTo-ServiceNowSyncedFrom -Principals $principals -AnchorField 'u_entra_object_id' -PresentIds @('B418D1B4-2AD3-46E4-967E-40835E3F119B')
        @($r.links).Count | Should -Be 1
        $r.links[0].principalExternalId | Should -Be $U1
        $r.links[0].relatedPrincipalId | Should -Be 'b418d1b4-2ad3-46e4-967e-40835e3f119b'
        $r.links[0].relationshipType | Should -Be 'SyncedFrom'
        $r.links[0].extendedAttributes.matchedOn | Should -Be 'u_entra_object_id'
        $r.missing | Should -Be @('11111111-2222-3333-4444-555555555555')
    }
}

Describe 'ConvertTo-ServiceNowGroupSyncedFrom' {
    It 'links only groups whose Entra group Identity Atlas has: the ServiceNow group is the child, the Entra group the parent' {
        $groups = @(
            @{ externalId = $G1; extendedAttributes = @{ entraObjectId = 'e911cc1a-96d3-4955-bf67-8b557abcc6ef' } },
            @{ externalId = $G2; extendedAttributes = @{ entraObjectId = '22222222-2222-3333-4444-555555555555' } },
            @{ externalId = 'local'; extendedAttributes = @{ hasManager = $true } }
        )
        $r = ConvertTo-ServiceNowGroupSyncedFrom -Groups $groups -AnchorField 'u_entra_object_id' -PresentIds @('E911CC1A-96D3-4955-BF67-8B557ABCC6EF')
        @($r.links).Count | Should -Be 1
        $r.links[0].childExternalId | Should -Be $G1
        $r.links[0].parentResourceId | Should -Be 'e911cc1a-96d3-4955-bf67-8b557abcc6ef'
        $r.links[0].relationshipType | Should -Be 'SyncedFrom'
        $r.links[0].extendedAttributes.matchedOn | Should -Be 'u_entra_object_id'
        $r.missing | Should -Be @('22222222-2222-3333-4444-555555555555')
    }

    It 'links nothing when no group names an Entra group' {
        $r = ConvertTo-ServiceNowGroupSyncedFrom -Groups @(@{ externalId = $G1; extendedAttributes = @{} }) -AnchorField 'u_x' -PresentIds @('x')
        @($r.links).Count | Should -Be 0
        @($r.missing).Count | Should -Be 0
    }
}

Describe 'Get-ServiceNowUnreadRoleIds' {
    It 'lists each referenced role the role read did not return, once, with where to read its name' {
        $known = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
        $hidA = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
        $hidB = 'cccccccccccccccccccccccccccccccc'
        $hidC = 'dddddddddddddddddddddddddddddddd'
        $r = Get-ServiceNowUnreadRoleIds `
            -Roles @([pscustomobject]@{ sys_id = $known.ToUpper() }) `
            -UserRoles @([pscustomobject]@{ role = $known }, [pscustomobject]@{ role = $hidA }, [pscustomobject]@{ role = $hidA.ToUpper() }, [pscustomobject]@{ role = 'not-applicable' }) `
            -GroupRoles @([pscustomobject]@{ role = $hidB }, [pscustomobject]@{ role = $hidA }) `
            -RoleContains @([pscustomobject]@{ role = $known; contains = $hidC })
        @($r).Count | Should -Be 3
        $r[0].sysId | Should -Be $hidA
        $r[0].table | Should -Be 'sys_user_has_role'
        $r[1].sysId | Should -Be $hidB
        $r[1].table | Should -Be 'sys_group_has_role'
        $r[2].sysId | Should -Be $hidC
        $r[2].table | Should -Be 'sys_user_role_contains'
        $r[2].field | Should -Be 'contains'
    }

    It 'returns nothing when every referenced role was read' {
        $id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
        @(Get-ServiceNowUnreadRoleIds -Roles @([pscustomobject]@{ sys_id = $id }) -UserRoles @([pscustomobject]@{ role = $id })).Count | Should -Be 0
    }
}

Describe 'ConvertTo-ServiceNowHiddenRoleRecord' {
    It 'keeps the role by name and marks its details hidden; without a name the sys_id stands in' {
        $r = ConvertTo-ServiceNowHiddenRoleRecord -SysId 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' -Name 'admin'
        $r.displayName | Should -Be 'admin'
        $r.resourceType | Should -Be 'ServiceNowRole'
        $r.extendedAttributes.detailsHidden | Should -BeTrue
        $r.extendedAttributes.roleName | Should -Be 'admin'
        $n = ConvertTo-ServiceNowHiddenRoleRecord -SysId 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
        $n.displayName | Should -Be 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
        $n.extendedAttributes.ContainsKey('roleName') | Should -BeFalse
    }
}
