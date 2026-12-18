#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the pure record-shaping functions extracted into
    tools/crawlers/entra-id/EntraIDCrawler.Transform.ps1.

.DESCRIPTION
    Covers ConvertTo-EntraPrincipalRecord and ConvertTo-EntraSignInActivityRecord —
    the per-user mapping logic moved verbatim out of Start-EntraIDCrawler.ps1's
    Main body. These are pure (no HTTP, no script-scope writes), so they run
    against in-memory Graph fixtures with no mocks.

    This is the characterization test for the Principals-phase refactor: it pins
    the principal/activity record shape so the extraction can be proven behaviour-
    preserving. Get-UserAttrValue comes from EntraIDCrawler.Functions.ps1;
    Add-FGEntraCalculatedAttributes (a Graph SDK helper with its own tests) is
    stubbed so this unit stays hermetic.

.USAGE
    Invoke-Pester -Path test/unit/EntraIDCrawlerTransform.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:entraDir = Join-Path $script:repoRoot 'tools' 'crawlers' 'entra-id'

    # Get-UserAttrValue (used by ConvertTo-EntraPrincipalRecord for custom attrs).
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerDeltaToken.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.Functions.ps1')
    # The unit under test.
    . (Join-Path $script:entraDir 'EntraIDCrawler.Transform.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.GovernanceOrigin.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.ReviewRecords.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.GovernanceParticipants.ps1')
    # App-role record shapers live here now (extracted for the file-length ratchet).
    . (Join-Path $script:entraDir 'EntraIDCrawler.AppRoles.ps1')
    # ConvertTo-EntraAppOwnershipGraph lives here now (extracted for the file-length ratchet).
    . (Join-Path $script:entraDir 'EntraIDCrawler.AppOwners.ps1')
    # Add-EntraAppSecurityAttributes — called by ConvertTo-EntraServicePrincipalRecord.
    . (Join-Path $script:entraDir 'EntraIDCrawler.AppSecurity.ps1')

    # Get-FGServicePrincipalType (pure SDK classifier) — used by
    # ConvertTo-EntraServicePrincipalRecord.
    . (Join-Path $script:repoRoot 'tools' 'powershell-sdk' 'helpers' 'Get-FGServicePrincipalType.ps1')

    # Add-FGEntraCalculatedAttributes is a Graph SDK helper with its own tests.
    # Stub it so the transform unit stays hermetic; the stub stamps a marker key
    # when the user has a DN, so we can assert the calculated-attrs merge wiring.
    function Add-FGEntraCalculatedAttributes {
        param($Object, $Ext, $Type)
        if ($Object.onPremisesDistinguishedName) { $Ext['_calc'] = $Type }
    }
}

Describe 'ConvertTo-EntraPrincipalRecord — manager@delta (delta runs, #1627)' {
    # /users/delta cannot $expand=manager; with manager in the primed $select it
    # reports the relationship as a manager@delta annotation instead. Three
    # outcomes must stay distinguishable: set, cleared, and "not reported".

    It 'maps a manager@delta entry to managerId (manager set or changed)' {
        $u = [pscustomobject]@{
            id = 'u1'; displayName = 'U1'
            'manager@delta' = @([pscustomobject]@{ '@odata.type' = '#microsoft.graph.directoryObject'; id = 'mgr-9' })
        }
        (ConvertTo-EntraPrincipalRecord -User $u)['managerId'] | Should -Be 'mgr-9'
    }

    It 'maps an @removed manager@delta entry to an EXPLICIT null managerId (manager cleared)' {
        $u = [pscustomobject]@{
            id = 'u2'; displayName = 'U2'
            'manager@delta' = @([pscustomobject]@{ id = 'mgr-9'; '@removed' = [pscustomobject]@{ reason = 'changed' } })
        }
        $rec = ConvertTo-EntraPrincipalRecord -User $u
        $rec.ContainsKey('managerId') | Should -BeTrue     # key present …
        $rec['managerId'] | Should -Be $null                # … with null = "clear", not "unknown"
    }

    It 'takes the new manager when the annotation carries both the removed old one and the new one' {
        # A change A -> B can arrive as [A @removed, B]. Reading "any @removed"
        # as a clear would drop B; reading the first entry would keep A.
        $u = [pscustomobject]@{
            id = 'u4'; displayName = 'U4'
            'manager@delta' = @(
                [pscustomobject]@{ id = 'old-mgr'; '@removed' = [pscustomobject]@{ reason = 'changed' } }
                [pscustomobject]@{ id = 'new-mgr' }
            )
        }
        (ConvertTo-EntraPrincipalRecord -User $u)['managerId'] | Should -Be 'new-mgr'
    }

    It 'leaves managerId out entirely when there is no manager annotation (no change)' {
        # Discriminates "clear" from "unchanged": an absent key must stay absent so the
        # delta COALESCE upsert keeps the stored manager.
        (ConvertTo-EntraPrincipalRecord -User ([pscustomobject]@{ id = 'u3'; displayName = 'U3' })).ContainsKey('managerId') |
            Should -BeFalse
    }

    It 'leaves managerId out for an empty annotation or an entry with neither id nor @removed' {
        # Neither says anything about the manager, so neither may clear it.
        (ConvertTo-EntraPrincipalRecord -User ([pscustomobject]@{ id = 'u5'; displayName = 'U5'; 'manager@delta' = @() })).ContainsKey('managerId') |
            Should -BeFalse
        $odd = [pscustomobject]@{ id = 'u6'; displayName = 'U6'; 'manager@delta' = @([pscustomobject]@{ '@odata.type' = '#microsoft.graph.user' }) }
        (ConvertTo-EntraPrincipalRecord -User $odd).ContainsKey('managerId') | Should -BeFalse
    }

    It 'prefers the full-fetch $expand manager when both shapes are present' {
        $u = [pscustomobject]@{
            id = 'u7'; displayName = 'U7'
            manager = [pscustomobject]@{ id = 'expanded-mgr' }
            'manager@delta' = @([pscustomobject]@{ id = 'x'; '@removed' = [pscustomobject]@{ reason = 'changed' } })
        }
        (ConvertTo-EntraPrincipalRecord -User $u)['managerId'] | Should -Be 'expanded-mgr'
    }
}

Describe 'ConvertTo-EntraPrincipalRecord' {

    It 'mutation kills: manager-without-id adds no managerId; a single custom attr is still read' {
        # line 44 -and->-or — a manager object lacking .id must NOT stamp managerId.
        (ConvertTo-EntraPrincipalRecord -User ([pscustomobject]@{ id = 'u'; displayName = 'U'; manager = [pscustomobject]@{ displayName = 'M' } })).ContainsKey('managerId') | Should -BeFalse
        # line 54 0->1 — exactly one custom attribute (Count -eq 1) must still be pulled.
        $u = [pscustomobject]@{ id = 'u'; displayName = 'U'; officeLocation = 'HQ' }
        (ConvertTo-EntraPrincipalRecord -User $u -CustomUserAttributes @('officeLocation'))['extendedAttributes']['officeLocation'] | Should -Be 'HQ'
    }

    It 'maps core attributes and stamps principalType = User' {
        $user = [pscustomobject]@{
            id = 'u1'; displayName = 'Alice'; mail = 'alice@contoso.com'
            accountEnabled = $true; givenName = 'Alice'; surname = 'A'
            department = 'IT'; jobTitle = 'Eng'; companyName = 'Contoso'
            employeeId = 'E1'; createdDateTime = '2020-01-01T00:00:00Z'
        }
        $rec = ConvertTo-EntraPrincipalRecord -User $user
        $rec['id']             | Should -Be 'u1'
        $rec['displayName']    | Should -Be 'Alice'
        $rec['email']          | Should -Be 'alice@contoso.com'
        $rec['principalType']  | Should -Be 'User'
        $rec['accountEnabled'] | Should -BeTrue
        $rec['department']     | Should -Be 'IT'
        $rec['employeeId']     | Should -Be 'E1'
    }

    It 'keeps the on-premises anchors of a synced account' {
        $user = [pscustomobject]@{
            id = 'u3'; displayName = 'Carol'; onPremisesSyncEnabled = $true
            onPremisesImmutableId = 'q83vEjRWeJA='; onPremisesSecurityIdentifier = 'S-1-5-21-1-2-3-1104'
            onPremisesSamAccountName = 'carol'; onPremisesDomainName = 'corp.local'
        }
        $ext = (ConvertTo-EntraPrincipalRecord -User $user)['extendedAttributes']
        $ext['onPremisesSyncEnabled'] | Should -BeTrue
        $ext['onPremisesImmutableId'] | Should -Be 'q83vEjRWeJA='
        $ext['onPremisesSecurityIdentifier'] | Should -Be 'S-1-5-21-1-2-3-1104'
        $ext['onPremisesSamAccountName'] | Should -Be 'carol'
        $ext['onPremisesDomainName'] | Should -Be 'corp.local'
    }

    It 'keeps no anchors for a cloud-only account, even when Graph returns leftovers' {
        # A once-synced account converted to cloud-only keeps its immutableId in Graph;
        # it is no longer a copy of anything, so nothing may tie it to the old AD account.
        $user = [pscustomobject]@{ id = 'u4'; displayName = 'Dave'; onPremisesSyncEnabled = $null; onPremisesImmutableId = 'leftover' }
        $rec = ConvertTo-EntraPrincipalRecord -User $user
        $rec.ContainsKey('extendedAttributes') | Should -BeFalse
    }

    It 'falls back to userPrincipalName when mail is absent' {
        $user = [pscustomobject]@{ id = 'u2'; displayName = 'Bob'; userPrincipalName = 'bob@contoso.com' }
        $rec = ConvertTo-EntraPrincipalRecord -User $user
        $rec['email'] | Should -Be 'bob@contoso.com'
    }

    It 'coerces accountEnabled to a real boolean' {
        $user = [pscustomobject]@{ id = 'u3'; displayName = 'C'; accountEnabled = $false }
        $rec = ConvertTo-EntraPrincipalRecord -User $user
        $rec['accountEnabled'] | Should -BeOfType [bool]
        $rec['accountEnabled'] | Should -BeFalse
    }

    It 'adds managerId only when the expanded manager has an id' {
        $withMgr = [pscustomobject]@{ id = 'u4'; displayName = 'D'; manager = [pscustomobject]@{ id = 'm1' } }
        (ConvertTo-EntraPrincipalRecord -User $withMgr)['managerId'] | Should -Be 'm1'

        $noMgr = [pscustomobject]@{ id = 'u5'; displayName = 'E' }
        (ConvertTo-EntraPrincipalRecord -User $noMgr).ContainsKey('managerId') | Should -BeFalse
    }

    It 'puts userType and externalUserState into extendedAttributes when present' {
        $user = [pscustomobject]@{ id = 'u6'; displayName = 'F'; userType = 'Guest'; externalUserState = 'Accepted' }
        $rec = ConvertTo-EntraPrincipalRecord -User $user
        $rec['extendedAttributes']['userType']          | Should -Be 'Guest'
        $rec['extendedAttributes']['externalUserState'] | Should -Be 'Accepted'
    }

    It 'omits extendedAttributes entirely when there is nothing to add' {
        $user = [pscustomobject]@{ id = 'u7'; displayName = 'G' }
        (ConvertTo-EntraPrincipalRecord -User $user).ContainsKey('extendedAttributes') | Should -BeFalse
    }

    It 'pulls non-empty custom attributes via Get-UserAttrValue, skipping blanks' {
        $user = [pscustomobject]@{ id = 'u8'; displayName = 'H'; officeLocation = 'Bldg 1'; costCenter = '' }
        $rec = ConvertTo-EntraPrincipalRecord -User $user -CustomUserAttributes @('officeLocation','costCenter')
        $rec['extendedAttributes']['officeLocation'] | Should -Be 'Bldg 1'
        $rec['extendedAttributes'].ContainsKey('costCenter') | Should -BeFalse
    }

    It 'merges Add-FGEntraCalculatedAttributes output into extendedAttributes' {
        $user = [pscustomobject]@{ id = 'u9'; displayName = 'I'; onPremisesDistinguishedName = 'CN=I,OU=Staff,DC=x' }
        $rec = ConvertTo-EntraPrincipalRecord -User $user
        $rec['extendedAttributes']['_calc'] | Should -Be 'User'
    }
}

Describe 'ConvertTo-EntraSignInActivityRecord' {

    It 'mutation kills: a single timestamp is enough to emit the record (Count -eq 4)' {
        # line 88 3->4 — 3 base keys + exactly one timestamp must still return the record.
        $rec = ConvertTo-EntraSignInActivityRecord -User ([pscustomobject]@{ id = 'u1'; signInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-05-01T00:00:00Z' } })
        $rec | Should -Not -BeNullOrEmpty
        $rec['lastSignInDateTime'] | Should -Be '2026-05-01T00:00:00Z'
    }

    It 'returns $null when the user has no signInActivity' {
        $user = [pscustomobject]@{ id = 'u1'; displayName = 'Alice' }
        ConvertTo-EntraSignInActivityRecord -User $user | Should -BeNullOrEmpty
    }

    It 'returns $null when signInActivity carries no timestamps' {
        $user = [pscustomobject]@{ id = 'u1'; signInActivity = [pscustomobject]@{} }
        ConvertTo-EntraSignInActivityRecord -User $user | Should -BeNullOrEmpty
    }

    It 'builds an aggregate SignIn record with the timestamps that are present' {
        $user = [pscustomobject]@{
            id = 'u1'
            signInActivity = [pscustomobject]@{
                lastSignInDateTime = '2026-01-01T00:00:00Z'
                lastSuccessfulSignInDateTime = '2026-01-02T00:00:00Z'
            }
        }
        $rec = ConvertTo-EntraSignInActivityRecord -User $user
        $rec['principalId']                  | Should -Be 'u1'
        $rec['activityType']                 | Should -Be 'SignIn'
        $rec['resourceId']                   | Should -Be '00000000-0000-0000-0000-000000000000'
        $rec['lastSignInDateTime']           | Should -Be '2026-01-01T00:00:00Z'
        $rec['lastSuccessfulSignInDateTime'] | Should -Be '2026-01-02T00:00:00Z'
        $rec.ContainsKey('lastNonInteractiveSignInDateTime') | Should -BeFalse
    }
}

Describe 'ConvertTo-EntraServicePrincipalRecord' {

    It 'mutation kills: single-element tags/spn and a single ext key are still emitted' {
        # line 121/124 0->1 — a one-element tags / servicePrincipalNames array must still join.
        $sp = [pscustomobject]@{ id = 'sp'; displayName = 'One'; tags = @('solo'); servicePrincipalNames = @('spn1') }
        $rec = ConvertTo-EntraServicePrincipalRecord -ServicePrincipal $sp
        $rec['extendedAttributes']['tags']                  | Should -Be 'solo'
        $rec['extendedAttributes']['servicePrincipalNames'] | Should -Be 'spn1'
        # line 128 0->1 — exactly one ext key (Count -eq 1) must still attach extendedAttributes.
        (ConvertTo-EntraServicePrincipalRecord -ServicePrincipal ([pscustomobject]@{ id = 'sp2'; displayName = 'Pub'; publisherName = 'Contoso' })).ContainsKey('extendedAttributes') | Should -BeTrue
    }

    It 'maps core fields and classifies a plain SP as ServicePrincipal' {
        $sp = [pscustomobject]@{
            id = 'sp1'; displayName = 'Contoso CRM'; accountEnabled = $true
            servicePrincipalType = 'Application'; createdDateTime = '2021-05-05T00:00:00Z'
        }
        $rec = ConvertTo-EntraServicePrincipalRecord -ServicePrincipal $sp
        $rec['id']              | Should -Be 'sp1'
        $rec['principalType']   | Should -Be 'ServicePrincipal'
        $rec['accountEnabled']  | Should -BeOfType [bool]
        $rec['createdDateTime'] | Should -Be '2021-05-05T00:00:00Z'
    }

    It 'classifies servicePrincipalType=ManagedIdentity as ManagedIdentity' {
        $sp = [pscustomobject]@{ id = 'sp2'; displayName = 'mi-app'; servicePrincipalType = 'ManagedIdentity' }
        (ConvertTo-EntraServicePrincipalRecord -ServicePrincipal $sp)['principalType'] | Should -Be 'ManagedIdentity'
    }

    It 'classifies a caller-supplied AI name pattern as AIAgent' {
        $sp = [pscustomobject]@{ id = 'sp3'; displayName = 'svc_ai_helper'; servicePrincipalType = 'Application' }
        (ConvertTo-EntraServicePrincipalRecord -ServicePrincipal $sp -AINamePatterns @('svc_ai_'))['principalType'] | Should -Be 'AIAgent'
    }

    It 'joins tags and servicePrincipalNames arrays into comma strings in extendedAttributes' {
        $sp = [pscustomobject]@{
            id = 'sp4'; displayName = 'Plain App'; servicePrincipalType = 'Application'
            appId = 'app-4'; publisherName = 'Contoso'
            tags = @('foo','bar'); servicePrincipalNames = @('https://a','https://b')
        }
        $rec = ConvertTo-EntraServicePrincipalRecord -ServicePrincipal $sp
        $rec['extendedAttributes']['appId']                 | Should -Be 'app-4'
        $rec['extendedAttributes']['publisherName']         | Should -Be 'Contoso'
        $rec['extendedAttributes']['tags']                  | Should -Be 'foo,bar'
        $rec['extendedAttributes']['servicePrincipalNames'] | Should -Be 'https://a,https://b'
    }

    It 'carries the SP''s own credentials, verified publisher, audience and assignment requirement' {
        # A secret added to the SP object itself (not its app registration) is the
        # persistence trick the risk view must see; appRoleAssignmentRequired=$false is a
        # fact (anyone may sign in), distinct from "not read".
        $sp = [pscustomobject]@{
            id = 'sp6'; displayName = 'Third Party'; servicePrincipalType = 'Application'
            signInAudience = 'AzureADMultipleOrgs'; appRoleAssignmentRequired = $false
            verifiedPublisher = [pscustomobject]@{ displayName = 'Contoso Ltd'; verifiedPublisherId = '123' }
            replyUrls = @('https://a.example/cb', 'http://localhost:8080')
            passwordCredentials = @([pscustomobject]@{ keyId = 'k1'; displayName = 'backdoor'; hint = 'abc'
                startDateTime = '2026-01-01T00:00:00Z'; endDateTime = '2299-12-31T00:00:00Z' })
            keyCredentials = @()
        }
        $ext = (ConvertTo-EntraServicePrincipalRecord -ServicePrincipal $sp)['extendedAttributes']
        $ext['signInAudience']            | Should -Be 'AzureADMultipleOrgs'
        $ext['appRoleAssignmentRequired'] | Should -BeFalse
        $ext.ContainsKey('appRoleAssignmentRequired') | Should -BeTrue
        $ext['verifiedPublisherName']     | Should -Be 'Contoso Ltd'
        $ext['replyUrls']                 | Should -Be 'https://a.example/cb,http://localhost:8080'
        $ext['secretCount']               | Should -Be 1
        $ext['certificateCount']          | Should -Be 0
        $ext['secretLatestEndDateTime']   | Should -Be '2299-12-31T00:00:00Z'
        $ext['credentials'][0].displayName | Should -Be 'backdoor'
        $ext['credentials'][0].Contains('hint') | Should -BeFalse
    }

    It 'omits extendedAttributes when there is nothing to add' {
        # No servicePrincipalType/appId/tags/etc. → classifier defaults to
        # ServicePrincipal and the ext bag stays empty.
        $sp = [pscustomobject]@{ id = 'sp5'; displayName = 'Bare' }
        (ConvertTo-EntraServicePrincipalRecord -ServicePrincipal $sp).ContainsKey('extendedAttributes') | Should -BeFalse
    }
}

Describe 'ConvertTo-EntraSpActivityRecord' {

    It 'mutation kills: a single client-variant timestamp still attaches extendedAttributes' {
        # line 164 0->1 — one ext key (Count -eq 1) must still attach + emit the record.
        $act = [pscustomobject]@{ applicationAuthenticationClientSignInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-04-01T00:00:00Z' } }
        $rec = ConvertTo-EntraSpActivityRecord -ServicePrincipal ([pscustomobject]@{ id = 'sp1' }) -Activity $act
        $rec['extendedAttributes']['lastApplicationAuthSignInDateTime'] | Should -Be '2026-04-01T00:00:00Z'
    }

    It 'returns $null when there is no matched activity row' {
        $sp = [pscustomobject]@{ id = 'sp1' }
        ConvertTo-EntraSpActivityRecord -ServicePrincipal $sp -Activity $null | Should -BeNullOrEmpty
    }

    It 'builds a ServicePrincipalSignIn record from primary timestamps' {
        $sp = [pscustomobject]@{ id = 'sp1' }
        $act = [pscustomobject]@{
            lastSignInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-02-01T00:00:00Z' }
            lastNonInteractiveSignInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-02-02T00:00:00Z' }
        }
        $rec = ConvertTo-EntraSpActivityRecord -ServicePrincipal $sp -Activity $act -AggregateResourceId 'agg'
        $rec['principalId']                     | Should -Be 'sp1'
        $rec['activityType']                    | Should -Be 'ServicePrincipalSignIn'
        $rec['resourceId']                      | Should -Be 'agg'
        $rec['lastSignInDateTime']              | Should -Be '2026-02-01T00:00:00Z'
        $rec['lastNonInteractiveSignInDateTime']| Should -Be '2026-02-02T00:00:00Z'
    }

    It 'emits only the client-variant timestamps into extendedAttributes when no primary timestamps exist' {
        $sp = [pscustomobject]@{ id = 'sp1' }
        $act = [pscustomobject]@{
            applicationAuthenticationClientSignInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-03-01T00:00:00Z' }
            delegatedClientSignInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-03-02T00:00:00Z' }
        }
        $rec = ConvertTo-EntraSpActivityRecord -ServicePrincipal $sp -Activity $act
        $rec.ContainsKey('lastSignInDateTime') | Should -BeFalse
        $rec['extendedAttributes']['lastApplicationAuthSignInDateTime'] | Should -Be '2026-03-01T00:00:00Z'
        $rec['extendedAttributes']['lastDelegatedClientSignInDateTime'] | Should -Be '2026-03-02T00:00:00Z'
    }

    It 'returns $null when the activity row carries no usable timestamp' {
        $sp = [pscustomobject]@{ id = 'sp1' }
        ConvertTo-EntraSpActivityRecord -ServicePrincipal $sp -Activity ([pscustomobject]@{}) | Should -BeNullOrEmpty
    }
}

Describe 'Get-EntraGroupClassification' {

    It 'mutation kills: a group with neither mail nor security enabled is a SecurityGroup' {
        # line 201 -and->-or — mail=false, security=false must fall through to SecurityGroup,
        # not DistributionList (which -or would wrongly select).
        (Get-EntraGroupClassification -Group ([pscustomobject]@{ groupTypes = @(); securityEnabled = $false; mailEnabled = $false; resourceProvisioningOptions = @() }))['groupCategory'] | Should -Be 'SecurityGroup'
    }

    It 'classifies an assigned cloud security group and marks it access-package eligible' {
        $g = [pscustomobject]@{ groupTypes = @(); securityEnabled = $true; mailEnabled = $false }
        $c = Get-EntraGroupClassification -Group $g
        $c['groupCategory']         | Should -Be 'SecurityGroup'
        $c['membershipType']        | Should -Be 'Assigned'
        $c['sourceOfAuthority']     | Should -Be 'Cloud'
        $c['accessPackageEligible'] | Should -BeTrue
    }

    It 'folds dynamic into the label and blocks access-package eligibility' {
        $g = [pscustomobject]@{ groupTypes = @('DynamicMembership'); securityEnabled = $true; mailEnabled = $false }
        $c = Get-EntraGroupClassification -Group $g
        $c['groupCategory']         | Should -Be 'DynamicSecurityGroup'
        $c['membershipType']        | Should -Be 'Dynamic'
        $c['accessPackageEligible'] | Should -BeFalse
    }

    It 'classifies a Microsoft 365 group (no team) as Microsoft365, eligible' {
        $g = [pscustomobject]@{ groupTypes = @('Unified'); securityEnabled = $false; mailEnabled = $true }
        $c = Get-EntraGroupClassification -Group $g
        $c['groupCategory']         | Should -Be 'Microsoft365'
        $c['accessPackageEligible'] | Should -BeTrue
    }

    It 'classifies a dynamic Microsoft 365 group as DynamicMicrosoft365' {
        $g = [pscustomobject]@{ groupTypes = @('Unified','DynamicMembership'); securityEnabled = $false; mailEnabled = $true }
        (Get-EntraGroupClassification -Group $g)['groupCategory'] | Should -Be 'DynamicMicrosoft365'
    }

    It 'classifies a teamified Microsoft 365 group as Team' {
        $g = [pscustomobject]@{ groupTypes = @('Unified'); securityEnabled = $false; mailEnabled = $true; resourceProvisioningOptions = @('Team') }
        $c = Get-EntraGroupClassification -Group $g
        $c['groupCategory']         | Should -Be 'Team'
        $c['accessPackageEligible'] | Should -BeTrue
    }

    It 'classifies a dynamic team as DynamicTeam' {
        $g = [pscustomobject]@{ groupTypes = @('Unified','DynamicMembership'); securityEnabled = $false; mailEnabled = $true; resourceProvisioningOptions = @('Team') }
        (Get-EntraGroupClassification -Group $g)['groupCategory'] | Should -Be 'DynamicTeam'
    }

    It 'classifies a distribution list and never marks it dynamic or eligible' {
        $g = [pscustomobject]@{ groupTypes = @(); securityEnabled = $false; mailEnabled = $true }
        $c = Get-EntraGroupClassification -Group $g
        $c['groupCategory']         | Should -Be 'DistributionList'
        $c['accessPackageEligible'] | Should -BeFalse
    }

    It 'classifies a mail-enabled security group' {
        $g = [pscustomobject]@{ groupTypes = @(); securityEnabled = $true; mailEnabled = $true }
        $c = Get-EntraGroupClassification -Group $g
        $c['groupCategory']         | Should -Be 'MailEnabledSecurity'
        $c['accessPackageEligible'] | Should -BeFalse
    }

    It 'reports on-prem-synced source of authority and blocks eligibility' {
        $g = [pscustomobject]@{ groupTypes = @(); securityEnabled = $true; mailEnabled = $false; onPremisesSyncEnabled = $true }
        $c = Get-EntraGroupClassification -Group $g
        $c['sourceOfAuthority']     | Should -Be 'OnPremises'
        $c['accessPackageEligible'] | Should -BeFalse
    }

    It 'treats a group as assigned when only a stale membershipRule lingers (groupTypes has no DynamicMembership)' {
        # membershipRule is left behind after a dynamic→assigned conversion;
        # groupTypes is authoritative, so this must NOT classify as dynamic.
        $g = [pscustomobject]@{ groupTypes = @(); securityEnabled = $true; mailEnabled = $false; membershipRule = 'user.department -eq "IT"' }
        $c = Get-EntraGroupClassification -Group $g
        $c['groupCategory']  | Should -Be 'SecurityGroup'
        $c['membershipType'] | Should -Be 'Assigned'
    }
}

Describe 'ConvertTo-EntraGroupResourceRecord' {

    It 'mutation kills: a set onPremisesSyncEnabled is copied into extendedAttributes' {
        # line 245 -ne->-eq — a present onPremisesSyncEnabled must be carried into ext.
        $ext = (ConvertTo-EntraGroupResourceRecord -Group ([pscustomobject]@{ id = 'g'; displayName = 'G'; onPremisesSyncEnabled = $true }))['extendedAttributes']
        $ext['onPremisesSyncEnabled'] | Should -BeTrue
    }

    It 'maps a group to a Group resource with joined groupTypes' {
        $group = [pscustomobject]@{
            id = 'g1'; displayName = 'Sales'; description = 'Sales team'; mail = 'sales@contoso.com'
            visibility = 'Private'; createdDateTime = '2019-01-01T00:00:00Z'
            groupTypes = @('Unified'); securityEnabled = $false; mailEnabled = $true
        }
        $rec = ConvertTo-EntraGroupResourceRecord -Group $group
        $rec['id']                            | Should -Be 'g1'
        $rec['resourceType']                  | Should -Be 'Group'
        $rec['enabled']                       | Should -BeTrue
        $rec['mail']                          | Should -Be 'sales@contoso.com'
        $rec['extendedAttributes']['groupTypes']      | Should -Be 'Unified'
        $rec['extendedAttributes']['securityEnabled'] | Should -BeFalse
        $rec['extendedAttributes']['mailEnabled']     | Should -BeTrue
    }

    It 'stamps the derived groupCategory + facets into extendedAttributes' {
        $group = [pscustomobject]@{
            id = 'g1t'; displayName = 'Project Team'
            groupTypes = @('Unified'); securityEnabled = $false; mailEnabled = $true
            resourceProvisioningOptions = @('Team')
        }
        $ext = (ConvertTo-EntraGroupResourceRecord -Group $group)['extendedAttributes']
        $ext['groupCategory']               | Should -Be 'Team'
        $ext['membershipType']              | Should -Be 'Assigned'
        $ext['sourceOfAuthority']           | Should -Be 'Cloud'
        $ext['accessPackageEligible']       | Should -BeTrue
        $ext['resourceProvisioningOptions'] | Should -Be 'Team'
    }

    It 'carries a lingering membershipRule into ext for display without classifying dynamic' {
        $group = [pscustomobject]@{
            id = 'g1r'; displayName = 'Ex-Dynamic'
            groupTypes = @(); securityEnabled = $true; mailEnabled = $false
            membershipRule = 'user.department -eq "IT"'; membershipRuleProcessingState = 'Paused'
        }
        $ext = (ConvertTo-EntraGroupResourceRecord -Group $group)['extendedAttributes']
        $ext['membershipRule']                | Should -Be 'user.department -eq "IT"'
        $ext['membershipRuleProcessingState'] | Should -Be 'Paused'
        $ext['groupCategory']                 | Should -Be 'SecurityGroup'
        $ext['membershipType']                | Should -Be 'Assigned'
    }

    It 'joins multiple groupTypes into a comma string' {
        $group = [pscustomobject]@{ id = 'g2'; displayName = 'X'; groupTypes = @('Unified','DynamicMembership') }
        (ConvertTo-EntraGroupResourceRecord -Group $group)['extendedAttributes']['groupTypes'] | Should -Be 'Unified,DynamicMembership'
    }

    It 'copies non-null custom group attributes into extendedAttributes' {
        $group = [pscustomobject]@{ id = 'g3'; displayName = 'Y'; fgGroupDN = 'CN=Y,OU=Groups'; emptyAttr = $null }
        $rec = ConvertTo-EntraGroupResourceRecord -Group $group -CustomGroupAttributes @('fgGroupDN','emptyAttr')
        $rec['extendedAttributes']['fgGroupDN'] | Should -Be 'CN=Y,OU=Groups'
        $rec['extendedAttributes'].ContainsKey('emptyAttr') | Should -BeFalse
    }
}

Describe 'ConvertTo-EntraGroupOwnership' {

    It 'emits one GroupOwnership resource + HasOwnership relationship per owned group, and a Direct assignment per owner' {
        $rawOwners = @(
            @{ groupId = 'g1'; principalId = 'u1' }
            @{ groupId = 'g1'; principalId = 'u2' }   # second owner of the same group
            @{ groupId = 'g2'; principalId = 'u1' }
        )
        $out = ConvertTo-EntraGroupOwnership -RawOwners $rawOwners -GroupNameById @{ g1 = 'Sales'; g2 = 'Eng' }

        # One resource and one relationship per distinct owned group (g1, g2).
        $out.resources.Count     | Should -Be 2
        $out.relationships.Count | Should -Be 2
        # One assignment per owner pair (3).
        $out.assignments.Count   | Should -Be 3

        $out.resources | ForEach-Object { $_.resourceType | Should -Be 'GroupOwnership' }
        ($out.resources | Where-Object { $_.displayName -eq 'Sales' }) | Should -Not -BeNullOrEmpty
        $out.relationships | ForEach-Object { $_.relationshipType | Should -Be 'HasOwnership' }
        $out.assignments | ForEach-Object {
            $_.assignmentType | Should -Be 'Direct'
            $_.resourceType   | Should -Be 'GroupOwnership'
        }
    }

    It 'falls back to "(group)" when the group name is unknown' {
        $out = ConvertTo-EntraGroupOwnership -RawOwners @(@{ groupId = 'gX'; principalId = 'u1' }) -GroupNameById @{}
        $out.resources[0].displayName | Should -Be '(group)'
        $out.resources[0].externalId  | Should -Be 'entraid-ownership:gX'
    }

    It 'returns empty collections for no owners' {
        $out = ConvertTo-EntraGroupOwnership -RawOwners @() -GroupNameById @{}
        $out.resources.Count     | Should -Be 0
        $out.relationships.Count | Should -Be 0
        $out.assignments.Count   | Should -Be 0
    }
}

Describe 'ConvertTo-EntraAppOwnershipGraph' {

    It 'maps SP owners to a ServicePrincipalOwnership resource, HasAppOwnership rel, and Direct assignments' {
        $owners = @(
            @{ appResourceId = 'sp1'; principalId = 'u1' },
            @{ appResourceId = 'sp1'; principalId = 'u2' }
        )
        $out = ConvertTo-EntraAppOwnershipGraph -RawOwners $owners -AppNameById @{ sp1 = 'Payroll App' } `
            -ResourceType 'ServicePrincipalOwnership' -SeedPrefix 'entraid-sp-ownership'

        # One ownership resource per app (both owners aggregate onto it), two assignments.
        $out.resources.Count     | Should -Be 1
        $out.relationships.Count | Should -Be 1
        $out.assignments.Count   | Should -Be 2

        $res = $out.resources[0]
        $res.displayName        | Should -Be 'Payroll App'
        $res.resourceType       | Should -Be 'ServicePrincipalOwnership'
        $res.externalId         | Should -Be 'entraid-sp-ownership:sp1'
        $res.extendedAttributes.ownedResourceId | Should -Be 'sp1'

        $out.relationships[0].parentResourceId | Should -Be 'sp1'
        $out.relationships[0].childResourceId  | Should -Be $res.id
        $out.relationships[0].relationshipType | Should -Be 'HasAppOwnership'

        $out.assignments | ForEach-Object {
            $_.assignmentType | Should -Be 'Direct'
            $_.resourceType   | Should -Be 'ServicePrincipalOwnership'
            $_.resourceId     | Should -Be $res.id
        }
        $out.assignments.principalId | Should -Contain 'u1'
        $out.assignments.principalId | Should -Contain 'u2'
    }

    It 'maps app-registration owners to an ApplicationOwnership resource with a distinct id from the SP variant' {
        $spOut  = ConvertTo-EntraAppOwnershipGraph -RawOwners @(@{ appResourceId = 'sp1'; principalId = 'u1' }) `
            -AppNameById @{ sp1 = 'Payroll App' } -ResourceType 'ServicePrincipalOwnership' -SeedPrefix 'entraid-sp-ownership'
        $appOut = ConvertTo-EntraAppOwnershipGraph -RawOwners @(@{ appResourceId = 'sp1'; principalId = 'u1' }) `
            -AppNameById @{ sp1 = 'Payroll App' } -ResourceType 'ApplicationOwnership' -SeedPrefix 'entraid-app-ownership'

        $appOut.resources[0].resourceType | Should -Be 'ApplicationOwnership'
        $appOut.resources[0].externalId   | Should -Be 'entraid-app-ownership:sp1'
        # Same parent app, but the two ownership kinds are distinct resources.
        $appOut.resources[0].id           | Should -Not -Be $spOut.resources[0].id
        $appOut.relationships[0].parentResourceId | Should -Be 'sp1'
    }

    It 'is deterministic — the same app yields the same ownership id across runs' {
        $a = ConvertTo-EntraAppOwnershipGraph -RawOwners @(@{ appResourceId = 'sp9'; principalId = 'u1' }) -ResourceType 'ServicePrincipalOwnership' -SeedPrefix 'entraid-sp-ownership'
        $b = ConvertTo-EntraAppOwnershipGraph -RawOwners @(@{ appResourceId = 'sp9'; principalId = 'u2' }) -ResourceType 'ServicePrincipalOwnership' -SeedPrefix 'entraid-sp-ownership'
        $a.resources[0].id | Should -Be $b.resources[0].id
    }

    It 'falls back to "(app)" when the app name is unknown' {
        $out = ConvertTo-EntraAppOwnershipGraph -RawOwners @(@{ appResourceId = 'spX'; principalId = 'u1' }) -ResourceType 'ApplicationOwnership' -SeedPrefix 'entraid-app-ownership'
        $out.resources[0].displayName | Should -Be '(app)'
    }

    It 'skips owner rows missing appResourceId or principalId' {
        $owners = @(
            @{ appResourceId = 'sp1'; principalId = 'u1' },
            @{ appResourceId = '';    principalId = 'u2' },
            @{ appResourceId = 'sp2'; principalId = '' }
        )
        $out = ConvertTo-EntraAppOwnershipGraph -RawOwners $owners -ResourceType 'ServicePrincipalOwnership' -SeedPrefix 'entraid-sp-ownership'
        $out.assignments.Count | Should -Be 1
        $out.resources.Count   | Should -Be 1
        $out.resources[0].extendedAttributes.ownedResourceId | Should -Be 'sp1'
    }

    It 'returns empty collections for no owners' {
        $out = ConvertTo-EntraAppOwnershipGraph -RawOwners @() -ResourceType 'ApplicationOwnership' -SeedPrefix 'entraid-app-ownership'
        $out.resources.Count     | Should -Be 0
        $out.relationships.Count | Should -Be 0
        $out.assignments.Count   | Should -Be 0
    }
}

Describe 'Add-EntraSignInEventToAggregate' {

    It 'returns $false and leaves the aggregate untouched when userId/appId is missing' {
        $agg = @{}
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ appId = 'a1' }) -Aggregate $agg -AppIdToSpId @{ a1 = 'sp1' } | Should -BeFalse
        $agg.Count | Should -Be 0
    }

    It 'returns $false when the appId is not in the SP index' {
        $agg = @{}
        $ev = [pscustomobject]@{ userId = 'u1'; appId = 'unknown'; createdDateTime = '2026-01-01T00:00:00Z' }
        Add-EntraSignInEventToAggregate -SignInEvent $ev -Aggregate $agg -AppIdToSpId @{ a1 = 'sp1' } | Should -BeFalse
        $agg.Count | Should -Be 0
    }

    It 'creates a per-(user, app) entry keyed by userId|spId and counts the sign-in' {
        $agg = @{}
        $ev = [pscustomobject]@{ userId = 'u1'; appId = 'a1'; createdDateTime = '2026-01-01T00:00:00Z'; status = [pscustomobject]@{ errorCode = 0 } }
        Add-EntraSignInEventToAggregate -SignInEvent $ev -Aggregate $agg -AppIdToSpId @{ a1 = 'sp1' } | Should -BeTrue
        $agg['u1|sp1'].principalId  | Should -Be 'u1'
        $agg['u1|sp1'].resourceId   | Should -Be 'sp1'
        $agg['u1|sp1'].activityType | Should -Be 'SignInPerApp'
        $agg['u1|sp1'].signInCount  | Should -Be 1
        $agg['u1|sp1'].lastSuccessfulSignInDateTime | Should -Be '2026-01-01T00:00:00Z'
    }

    It 'accumulates a second event into the same entry and advances lastSignInDateTime' {
        $agg = @{}
        $map = @{ a1 = 'sp1' }
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-01-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=0 } }) -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-02-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=0 } }) -Aggregate $agg -AppIdToSpId $map | Out-Null
        $agg['u1|sp1'].signInCount        | Should -Be 2
        $agg['u1|sp1'].lastSignInDateTime | Should -Be '2026-02-01T00:00:00Z'
    }

    It 'records a non-zero errorCode as a failed sign-in, not a successful one' {
        $agg = @{}
        $ev = [pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-03-01T00:00:00Z'; status=[pscustomobject]@{ errorCode = 50126 } }
        Add-EntraSignInEventToAggregate -SignInEvent $ev -Aggregate $agg -AppIdToSpId @{ a1 = 'sp1' } | Should -BeTrue
        $agg['u1|sp1'].lastFailedSignInDateTime     | Should -Be '2026-03-01T00:00:00Z'
        $agg['u1|sp1'].lastSuccessfulSignInDateTime | Should -BeNullOrEmpty
    }

    It 'advances lastSuccessful/lastFailed when a newer event arrives' {
        $agg = @{}; $map = @{ a1 = 'sp1' }
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-01-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=0 } })     -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-02-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=0 } })     -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-04-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=50126 } }) -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-05-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=50126 } }) -Aggregate $agg -AppIdToSpId $map | Out-Null
        $agg['u1|sp1'].lastSuccessfulSignInDateTime | Should -Be '2026-02-01T00:00:00Z'
        $agg['u1|sp1'].lastFailedSignInDateTime     | Should -Be '2026-05-01T00:00:00Z'
    }

    It 'does not downgrade lastSuccessful/lastFailed when an older event arrives' {
        $agg = @{}; $map = @{ a1 = 'sp1' }
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-02-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=0 } })     -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-01-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=0 } })     -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-05-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=50126 } }) -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId='u1'; appId='a1'; createdDateTime='2026-04-01T00:00:00Z'; status=[pscustomobject]@{ errorCode=50126 } }) -Aggregate $agg -AppIdToSpId $map | Out-Null
        $agg['u1|sp1'].lastSuccessfulSignInDateTime | Should -Be '2026-02-01T00:00:00Z'
        $agg['u1|sp1'].lastFailedSignInDateTime     | Should -Be '2026-05-01T00:00:00Z'
    }
}

Describe 'ConvertTo-EntraPimRecord' {

    It 'maps an eligibility row to an Eligible Group assignment, carrying state/expiry' {
        $row = [pscustomobject]@{
            resourceId = 'g1'; principalId = 'u1'; principalType = 'User'
            assignmentType = 'Eligible'; state = 'Provisioned'; expirationDateTime = '2026-12-31T00:00:00Z'
        }
        $rec = ConvertTo-EntraPimRecord -EligibilityRow $row
        $rec['resourceId']         | Should -Be 'g1'
        $rec['principalId']        | Should -Be 'u1'
        $rec['assignmentType']     | Should -Be 'Eligible'
        $rec['resourceType']       | Should -Be 'Group'
        $rec['state']              | Should -Be 'Provisioned'
        $rec['expirationDateTime'] | Should -Be '2026-12-31T00:00:00Z'
    }
}

Describe 'ConvertTo-EntraAccessPackageRecord' {

    It 'maps an access package to a governance BusinessRole resource' {
        $ap = [pscustomobject]@{ id = 'ap1'; displayName = 'Finance Access'; description = 'd'; catalogId = 'c1'; isHidden = $false; createdDateTime = '2022-01-01T00:00:00Z'; modifiedDateTime = '2022-06-01T00:00:00Z' }
        $rec = ConvertTo-EntraAccessPackageRecord -AccessPackage $ap
        $rec['resourceType']       | Should -Be 'BusinessRole'
        $rec['governanceResource'] | Should -BeTrue
        $rec['enabled']            | Should -BeTrue
        # The catalog is a context membership now, not a field on the role.
        $rec.ContainsKey('catalogId') | Should -BeFalse
        $rec['isHidden']           | Should -BeFalse
    }
}

Describe 'ConvertTo-EntraCertificationDecisionRecord' {
    BeforeAll {
        $script:inst = [pscustomobject]@{ id = 'i1'; status = 'Completed'; startDateTime = '2026-01-01'; endDateTime = '2026-01-15' }
    }

    It 'keeps the core columns, points at its campaign and adds who applied it' {
        $dec = [pscustomobject]@{
            id = 'd1'; decision = 'Deny'
            principal = [pscustomobject]@{ id = 'u1'; displayName = 'Uma' }
            reviewedBy = [pscustomobject]@{ id = '00000000-0000-0000-0000-000000000000'; displayName = 'AAD Access Reviews' }
            appliedBy = [pscustomobject]@{ id = 'sys'; displayName = 'Access Reviews' }
            appliedDateTime = '2026-01-16T00:00:00Z'; applyResult = 'AppliedSuccessfully'
        }
        $rec = ConvertTo-EntraCertificationDecisionRecord -Decision $dec -Instance $script:inst -ApId 'ap1'

        $rec.id | Should -Be 'd1'
        $rec.resourceId | Should -Be 'ap1'
        $rec.principalId | Should -Be 'u1'
        $rec.principalDisplayName | Should -Be 'Uma'
        $rec.decision | Should -Be 'Deny'
        $rec.decisionDetail | Should -BeNullOrEmpty
        $rec.reviewedByPrincipalId | Should -Be '00000000-0000-0000-0000-000000000000'
        $rec.ContainsKey('reviewedBy') | Should -BeFalse
        $rec.reviewedByDisplayName | Should -Be 'AAD Access Reviews'
        $rec.certificationCampaignId | Should -Be 'i1'
        $ext = $rec.extendedAttributes
        $ext.appliedBy | Should -Be 'sys'
        $ext.appliedByDisplayName | Should -Be 'Access Reviews'
        $ext.appliedDateTime | Should -Be '2026-01-16T00:00:00Z'
        $ext.applyResult | Should -Be 'AppliedSuccessfully'
    }

    It 'carries nothing about the round itself: that is on the campaign' {
        $rec = ConvertTo-EntraCertificationDecisionRecord -Decision ([pscustomobject]@{ id = 'd' }) -Instance $script:inst -ApId 'ap1'
        foreach ($gone in 'reviewDefinitionId', 'reviewInstanceId', 'reviewInstanceStatus', 'reviewInstanceStartDateTime', 'reviewInstanceEndDateTime') {
            $rec.ContainsKey($gone) | Should -BeFalse -Because "$gone moved to the campaign"
        }
        $rec.extendedAttributes.Count | Should -Be 0
        $rec.principalId | Should -BeNullOrEmpty
        $rec.reviewedByPrincipalId | Should -BeNullOrEmpty
        $rec.decision | Should -BeNullOrEmpty
    }

    It 'stores <word> as <decision>, with Entra''s word beside it when it differs' -ForEach @(
        @{ word = 'Approve';     decision = 'Approve';     detail = $null }
        @{ word = 'DontKnow';    decision = 'DontKnow';    detail = $null }
        @{ word = 'NotReviewed'; decision = 'NotReviewed'; detail = $null }
        @{ word = 'NotNotified'; decision = 'NotReviewed'; detail = 'NotNotified' }
        @{ word = 'SomethingNew'; decision = $null;        detail = 'SomethingNew' }
    ) {
        $rec = ConvertTo-EntraCertificationDecisionRecord -Decision ([pscustomobject]@{ id = 'd'; decision = $word }) -Instance $script:inst -ApId 'ap1'
        $rec.decision | Should -BeExactly $decision
        $rec.decisionDetail | Should -BeExactly $detail
    }
}

Describe 'ConvertTo-EntraCertificationCampaignRecord' {
    BeforeAll {
        $script:inst = [pscustomobject]@{ id = 'i1'; status = 'Completed'; startDateTime = '2026-01-01'; endDateTime = '2026-01-15' }
    }

    It 'makes the round the campaign and the review definition its series' {
        $def = [pscustomobject]@{ id = 'def1'; displayName = 'Quarterly AP review'
            settings = [pscustomobject]@{ defaultDecisionEnabled = $true; defaultDecision = 'Deny'; autoApplyDecisionsEnabled = $false } }
        $c = ConvertTo-EntraCertificationCampaignRecord -Definition $def -Instance $script:inst
        $c.id | Should -Be 'i1'
        $c.externalId | Should -Be 'i1'
        $c.displayName | Should -Be 'Quarterly AP review'
        $c.seriesId | Should -Be 'def1'
        $c.seriesDisplayName | Should -Be 'Quarterly AP review'
        $c.campaignType | Should -Be 'AccessPackageAssignment'
        $c.campaignStatus | Should -Be 'Completed'
        $c.startDateTime | Should -Be '2026-01-01'
        $c.endDateTime | Should -Be '2026-01-15'
        $c.extendedAttributes.defaultDecision | Should -Be 'Deny'
        $c.extendedAttributes.autoApplyDecisions | Should -BeFalse
        $c.extendedAttributes.Contains('autoApplyDecisions') | Should -BeTrue
    }

    It "records 'None' when the definition applies no default, and nothing when it has no settings" {
        $off = [pscustomobject]@{ id = 'def1'; settings = [pscustomobject]@{ defaultDecisionEnabled = $false; defaultDecision = 'Approve' } }
        $c = ConvertTo-EntraCertificationCampaignRecord -Definition $off -Instance $script:inst
        $c.extendedAttributes.defaultDecision | Should -Be 'None'
        $c.extendedAttributes.Contains('autoApplyDecisions') | Should -BeFalse

        $none = ConvertTo-EntraCertificationCampaignRecord -Definition ([pscustomobject]@{ id = 'def1' }) -Instance $script:inst
        $none.extendedAttributes.Count | Should -Be 0
    }
}

Describe 'ConvertTo-EntraCertificationReviewerRecords' {
    It 'keeps who each contacted reviewer is, and drops entries without an id' {
        $reviewers = @(
            [pscustomobject]@{ id = 'r1'; displayName = 'Ann'; userPrincipalName = 'ann@x'; createdDateTime = '2026-01-01' }
            [pscustomobject]@{ displayName = 'No id' }
            $null
            [pscustomobject]@{ id = 'r2'; displayName = 'Bob' }
        )
        $list = @(ConvertTo-EntraCertificationReviewerRecords -Instance ([pscustomobject]@{ id = 'i1' }) -Reviewers $reviewers)
        $list.Count | Should -Be 2
        $list[0].principalId | Should -Be 'r1'
        $list[0].principalDisplayName | Should -Be 'Ann'
        $list[0].certificationCampaignId | Should -Be 'i1'
        $list[0].extendedAttributes.userPrincipalName | Should -Be 'ann@x'
        $list[0].extendedAttributes.Count | Should -Be 1
        $list[1].principalId | Should -Be 'r2'
        $list[1].ContainsKey('extendedAttributes') | Should -BeFalse
    }

    It 'returns nothing when nobody was contacted' {
        @(ConvertTo-EntraCertificationReviewerRecords -Instance ([pscustomobject]@{ id = 'i1' }) -Reviewers @()).Count | Should -Be 0
    }
}

Describe 'ConvertTo-EntraAssignmentPolicyRecord' {

    It 'resolves apId from the expanded accessPackage and reads auto/review flags' {
        $pol = [pscustomobject]@{
            id = 'p1'; displayName = 'Auto policy'; description = 'd'; allowedTargetScope = 'allMemberUsers'
            accessPackage = [pscustomobject]@{ id = 'ap1' }
            automaticRequestSettings = [pscustomobject]@{ requestAccessForAllowedTargets = $true; removeAccessWhenTargetLeavesAllowedTargets = $true }
            reviewSettings = [pscustomobject]@{ isEnabled = $true }
        }
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy $pol
        $rec['resourceId']        | Should -Be 'ap1'
        $rec['hasAutoAddRule']    | Should -BeTrue
        $rec['hasAutoRemoveRule'] | Should -BeTrue
        $rec['hasAccessReview']   | Should -BeTrue
    }

    It 'falls back to accessPackageId and defaults flags to $false when settings are absent' {
        $pol = [pscustomobject]@{ id = 'p2'; accessPackageId = 'ap2' }
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy $pol
        $rec['resourceId']        | Should -Be 'ap2'
        $rec['hasAutoAddRule']    | Should -BeFalse
        $rec['hasAutoRemoveRule'] | Should -BeFalse   # line 430 $false->$true — default must stay false
        $rec['hasAccessReview']   | Should -BeFalse
    }

    It 'returns $null when no access-package id can be resolved' {
        ConvertTo-EntraAssignmentPolicyRecord -Policy ([pscustomobject]@{ id = 'p3' }) | Should -BeNullOrEmpty
    }

    It 'stores the rule, the approval and the expiry of a rule-based policy' {
        $pol = [pscustomobject]@{
            id = 'p4'; accessPackageId = 'ap4'; allowedTargetScope = 'specificDirectoryUsers'
            specificAllowedTargets = @(
                [pscustomobject]@{ '@odata.type' = '#microsoft.graph.attributeRuleMembers'; membershipRule = '(user.department -eq "IT")' }
                [pscustomobject]@{ '@odata.type' = '#microsoft.graph.groupMembers'; groupId = 'g1' }
            )
            requestApprovalSettings = [pscustomobject]@{ isApprovalRequiredForAdd = $true }
            expiration = [pscustomobject]@{ type = 'afterDuration'; duration = 'P365D' }
        }
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy $pol
        $rec['targetRule']             | Should -Be '(user.department -eq "IT")'
        $rec['requiresApproval']       | Should -BeTrue
        $rec['hasExpiration']          | Should -BeTrue
        $rec['allowsDirectAssignment'] | Should -BeFalse
        @($rec['extendedAttributes'].specificAllowedTargets).Count | Should -Be 2
    }

    It 'leaves a setting Graph did not return out of the record (NULL, not "no")' {
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy ([pscustomobject]@{ id = 'p5'; accessPackageId = 'ap5' })
        foreach ($key in 'allowsRequest', 'allowsRemovalRequest', 'allowsDirectAssignment', 'requiresApproval', 'hasExpiration', 'targetRule') {
            $rec.ContainsKey($key) | Should -BeFalse -Because "$key was not in the Graph response"
        }
    }

    It 'reads <name> as allowsRequest=<add> and allowsRemovalRequest=<remove>' -ForEach @(
        @{ name = 'self add only'; s = @{ enableTargetsToSelfAddAccess = $true }; add = $true; remove = $false }
        @{ name = 'on-behalf add only'; s = @{ enableOnBehalfRequestorsToAddAccess = $true }; add = $true; remove = $false }
        @{ name = 'self remove only'; s = @{ enableTargetsToSelfRemoveAccess = $true }; add = $false; remove = $true }
        @{ name = 'on-behalf remove only'; s = @{ enableOnBehalfRequestorsToRemoveAccess = $true }; add = $false; remove = $true }
        @{ name = 'nothing enabled'; s = @{ enableTargetsToSelfAddAccess = $false }; add = $false; remove = $false }
    ) {
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy ([pscustomobject]@{ id = 'p6'; accessPackageId = 'ap6'; requestorSettings = [pscustomobject]$s })
        $rec['allowsRequest']        | Should -Be $add
        $rec['allowsRemovalRequest'] | Should -Be $remove
    }

    It 'reads expiry type <type> as hasExpiration=<expected>' -ForEach @(
        @{ type = 'afterDateTime'; expected = $true }
        @{ type = 'afterDuration'; expected = $true }
        @{ type = 'noExpiration'; expected = $false }
        @{ type = 'notSpecified'; expected = $false }
    ) {
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy ([pscustomobject]@{ id = 'p7'; accessPackageId = 'ap7'; expiration = [pscustomobject]@{ type = $type } })
        $rec['hasExpiration'] | Should -Be $expected
    }

    It 'stores the participants as one flat list, also for a single participant' {
        $one = [pscustomobject]@{
            id = 'p10'; accessPackageId = 'a'
            reviewSettings = [pscustomobject]@{ isEnabled = $true; primaryReviewers = @([pscustomobject]@{ '@odata.type' = '#microsoft.graph.targetManager'; managerLevel = 1 }) }
        }
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy $one
        $json = @{ participants = $rec['participants'] } | ConvertTo-Json -Depth 6 | ConvertFrom-Json -NoEnumerate
        @($json.participants).Count | Should -Be 1
        @($json.participants)[0].participation | Should -Be 'Reviewer'
    }

    It 'sends an empty list for a policy that names nobody' {
        $rec = ConvertTo-EntraAssignmentPolicyRecord -Policy ([pscustomobject]@{ id = 'p11'; accessPackageId = 'a' })
        $rec.ContainsKey('participants') | Should -BeTrue
        (@{ participants = $rec['participants'] } | ConvertTo-Json -Compress) | Should -Be '{"participants":[]}'
    }

    It 'marks only the notSpecified scope as handed out by an administrator' {
        (ConvertTo-EntraAssignmentPolicyRecord -Policy ([pscustomobject]@{ id = 'p8'; accessPackageId = 'a'; allowedTargetScope = 'notSpecified' }))['allowsDirectAssignment'] | Should -BeTrue
        (ConvertTo-EntraAssignmentPolicyRecord -Policy ([pscustomobject]@{ id = 'p9'; accessPackageId = 'a'; allowedTargetScope = 'allMemberUsers' }))['allowsDirectAssignment'] | Should -BeFalse
    }
}

Describe 'Get-EntraPolicyTargetRule' {

    It 'joins several attribute rules and ignores group targets' {
        $targets = @(
            [pscustomobject]@{ '@odata.type' = '#microsoft.graph.attributeRuleMembers'; membershipRule = 'rule-a' }
            [pscustomobject]@{ '@odata.type' = '#microsoft.graph.groupMembers'; membershipRule = 'not-a-rule' }
            [pscustomobject]@{ '@odata.type' = '#microsoft.graph.attributeRuleMembers'; membershipRule = 'rule-b' }
        )
        Get-EntraPolicyTargetRule -Targets $targets | Should -Be "rule-a`nrule-b"
    }

    It 'returns $null when no target is a rule' {
        Get-EntraPolicyTargetRule -Targets @([pscustomobject]@{ '@odata.type' = '#microsoft.graph.groupMembers' }) | Should -BeNullOrEmpty
        Get-EntraPolicyTargetRule -Targets $null | Should -BeNullOrEmpty
    }
}

Describe 'Add-EntraAccessPackageAssignment with several policies' {

    It 'lists every policy behind one person, and keeps the rule policy as the main one' {
        $records = [System.Collections.Generic.List[hashtable]]::new()
        $seen = @{}
        $req  = @{ resourceId = 'ap1'; principalId = 'u1'; origin = 'Requested'; policyId = 'pol-req'; extendedAttributes = @{ assignmentPolicyIds = @('pol-req') } }
        $auto = @{ resourceId = 'ap1'; principalId = 'u1'; origin = 'Automatic'; policyId = 'pol-auto'; extendedAttributes = @{ assignmentPolicyIds = @('pol-auto') } }
        Add-EntraAccessPackageAssignment -Records $records -Seen $seen -Record $req
        Add-EntraAccessPackageAssignment -Records $records -Seen $seen -Record $auto

        $records.Count | Should -Be 1
        $records[0].policyId | Should -Be 'pol-auto'
        @($records[0].extendedAttributes.assignmentPolicyIds) | Should -Be @('pol-req', 'pol-auto')
    }

    It 'does not list the same policy twice and keeps the stronger policy as main' {
        $records = [System.Collections.Generic.List[hashtable]]::new()
        $seen = @{}
        $auto = @{ resourceId = 'ap1'; principalId = 'u1'; origin = 'Automatic'; policyId = 'pol-auto'; extendedAttributes = @{ assignmentPolicyIds = @('pol-auto') } }
        $again = @{ resourceId = 'ap1'; principalId = 'u1'; origin = 'Automatic'; policyId = 'pol-auto'; extendedAttributes = @{ assignmentPolicyIds = @('pol-auto') } }
        $req  = @{ resourceId = 'ap1'; principalId = 'u1'; origin = 'Requested'; policyId = 'pol-req'; extendedAttributes = @{ assignmentPolicyIds = @('pol-req') } }
        Add-EntraAccessPackageAssignment -Records $records -Seen $seen -Record $auto
        Add-EntraAccessPackageAssignment -Records $records -Seen $seen -Record $again
        Add-EntraAccessPackageAssignment -Records $records -Seen $seen -Record $req

        $records[0].policyId | Should -Be 'pol-auto'
        @($records[0].extendedAttributes.assignmentPolicyIds) | Should -Be @('pol-auto', 'pol-req')
    }
}

Describe 'ConvertTo-EntraAssignmentRequestRecord' {

    BeforeAll {
        . (Join-Path $script:entraDir 'EntraIDCrawler.GovernanceRequests.ps1')
    }

    It 'keeps an open request with its requestor' {
        $r = [pscustomobject]@{
            id = 'r1'; state = 'pendingApproval'; status = 'PendingApproval'; requestType = 'userAdd'; justification = 'need it'
            accessPackage = [pscustomobject]@{ id = 'ap1' }
            requestor = [pscustomobject]@{ objectId = 'u1'; displayName = 'Ann'; email = 'ann@example.test' }
        }
        $rec = ConvertTo-EntraAssignmentRequestRecord -Request $r
        $rec['resourceId']   | Should -Be 'ap1'
        $rec['requestState'] | Should -Be 'pendingApproval'
        # Entra's finer status word goes to requestStateDetail (migration 139), not the old requestStatus.
        $rec['requestStateDetail'] | Should -Be 'PendingApproval'
        $rec.ContainsKey('requestStatus') | Should -BeFalse
        $rec['requestorId']  | Should -Be 'u1'
        $rec['requestor'].displayName | Should -Be 'Ann'
    }

    It 'treats state <state> as open=<open>' -ForEach @(
        @{ state = 'submitted'; open = $true }
        @{ state = 'pendingApproval'; open = $true }
        @{ state = 'delivering'; open = $true }
        @{ state = 'scheduled'; open = $true }
        @{ state = 'delivered'; open = $false }
        @{ state = 'denied'; open = $false }
        @{ state = 'canceled'; open = $false }
        @{ state = 'deliveryFailed'; open = $false }
    ) {
        $r = [pscustomobject]@{ id = 'r2'; state = $state; accessPackage = [pscustomobject]@{ id = 'ap1' } }
        [bool](ConvertTo-EntraAssignmentRequestRecord -Request $r) | Should -Be $open
    }

    It 'skips a request that names no access package' {
        ConvertTo-EntraAssignmentRequestRecord -Request ([pscustomobject]@{ id = 'r3'; state = 'pendingApproval' }) | Should -BeNullOrEmpty
    }

    It 'keeps a request without a requestor, leaving the requestor out' {
        $rec = ConvertTo-EntraAssignmentRequestRecord -Request ([pscustomobject]@{ id = 'r4'; state = 'submitted'; accessPackage = [pscustomobject]@{ id = 'ap1' } })
        $rec.ContainsKey('requestorId') | Should -BeFalse
        $rec.ContainsKey('requestor')   | Should -BeFalse
    }
}

Describe 'ConvertTo-EntraAccessPackageScopeRelationship' {

    It 'maps a role scope to a Contains relationship with role name/origin' {
        $rrs = [pscustomobject]@{
            accessPackageResourceScope = [pscustomobject]@{ originId = 'g1' }
            accessPackageResourceRole  = [pscustomobject]@{ displayName = 'Owner'; originSystem = 'AadGroup' }
        }
        $rel = ConvertTo-EntraAccessPackageScopeRelationship -RoleScope $rrs -AccessPackageId 'ap1'
        $rel['parentResourceId'] | Should -Be 'ap1'
        $rel['childResourceId']  | Should -Be 'g1'
        $rel['relationshipType'] | Should -Be 'Contains'
        $rel['roleName']         | Should -Be 'Owner'
    }

    It 'defaults roleName/roleOriginSystem when the role is absent' {
        $rrs = [pscustomobject]@{ accessPackageResourceScope = [pscustomobject]@{ originId = 'g2' } }
        $rel = ConvertTo-EntraAccessPackageScopeRelationship -RoleScope $rrs -AccessPackageId 'ap1'
        $rel['roleName']         | Should -Be 'Member'
        $rel['roleOriginSystem'] | Should -Be 'AadGroup'
    }

    It 'returns $null when the scope has no originId' {
        $rrs = [pscustomobject]@{ accessPackageResourceScope = [pscustomobject]@{} }
        ConvertTo-EntraAccessPackageScopeRelationship -RoleScope $rrs -AccessPackageId 'ap1' | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-EntraAccessPackageAssignmentRecord' {

    It 'maps an active assignment to a governed Direct BusinessRole assignment' {
        $a = [pscustomobject]@{
            accessPackage = [pscustomobject]@{ id = 'ap1' }
            target = [pscustomobject]@{ objectId = 'u1' }
            assignmentState = 'Delivered'; assignmentStatus = 'Delivered'; expiredDateTime = $null
        }
        $rec = ConvertTo-EntraAccessPackageAssignmentRecord -Assignment $a
        $rec['resourceId']     | Should -Be 'ap1'
        $rec['principalId']    | Should -Be 'u1'
        $rec['assignmentType'] | Should -Be 'Direct'
        $rec['resourceType']   | Should -Be 'BusinessRole'
        $rec['governed']       | Should -BeTrue
    }

    It 'returns $null for an inactive assignment state' {
        $a = [pscustomobject]@{ accessPackage = [pscustomobject]@{ id = 'ap1' }; target = [pscustomobject]@{ objectId = 'u1' }; assignmentState = 'Expired' }
        ConvertTo-EntraAccessPackageAssignmentRecord -Assignment $a | Should -BeNullOrEmpty
    }

    It 'returns $null when the package or target is missing' {
        ConvertTo-EntraAccessPackageAssignmentRecord -Assignment ([pscustomobject]@{ target = [pscustomobject]@{ objectId = 'u1' } }) | Should -BeNullOrEmpty
        ConvertTo-EntraAccessPackageAssignmentRecord -Assignment ([pscustomobject]@{ accessPackage = [pscustomobject]@{ id = 'ap1' } }) | Should -BeNullOrEmpty
    }

    It 'takes the origin from the policy behind the assignment' {
        $a = [pscustomobject]@{ accessPackage = [pscustomobject]@{ id = 'ap1' }; target = [pscustomobject]@{ objectId = 'u1' }; assignmentState = 'Delivered'; assignmentPolicyId = 'pol-auto' }
        $map = @{ 'pol-auto' = @{ origin = 'Automatic'; originDetail = 'AutoAssign: All' }; 'pol-req' = @{ origin = 'Requested'; originDetail = 'Request' } }
        $rec = ConvertTo-EntraAccessPackageAssignmentRecord -Assignment $a -PolicyOrigins $map
        $rec['origin']       | Should -Be 'Automatic'
        $rec['originDetail'] | Should -Be 'AutoAssign: All'
    }

    It 'sends no origin at all for an unknown or absent policy' {
        $known = @{ 'pol-auto' = @{ origin = 'Automatic'; originDetail = 'x' } }
        foreach ($policy in @('pol-other', $null)) {
            $a = [pscustomobject]@{ accessPackage = [pscustomobject]@{ id = 'ap1' }; target = [pscustomobject]@{ objectId = 'u1' }; assignmentState = 'Delivered'; assignmentPolicyId = $policy }
            $rec = ConvertTo-EntraAccessPackageAssignmentRecord -Assignment $a -PolicyOrigins $known
            $rec.ContainsKey('origin')       | Should -BeFalse
            $rec.ContainsKey('originDetail') | Should -BeFalse
        }
    }
}

Describe 'ConvertTo-EntraPolicyOriginMap' {

    It 'reads a rule as Automatic, and a policy without one, or with the rule off, as Requested' {
        $map = ConvertTo-EntraPolicyOriginMap -Policies @(
            [pscustomobject]@{ id = 'p1'; displayName = 'Auto'; automaticRequestSettings = [pscustomobject]@{ requestAccessForAllowedTargets = $true } }
            [pscustomobject]@{ id = 'p2'; displayName = 'Off'; automaticRequestSettings = [pscustomobject]@{ requestAccessForAllowedTargets = $false } }
            [pscustomobject]@{ id = 'p3'; displayName = 'Request'; automaticRequestSettings = $null }
        )
        $map['p1'].origin | Should -Be 'Automatic'
        $map['p2'].origin | Should -Be 'Requested'
        $map['p3'].origin | Should -Be 'Requested'
        $map['p3'].originDetail | Should -Be 'Request'
    }

    It 'cuts the name at exactly the ingest limit of 100 and skips a policy without an id' {
        $map = ConvertTo-EntraPolicyOriginMap -Policies @(
            [pscustomobject]@{ id = 'long'; displayName = ('x' * 101) }
            [pscustomobject]@{ id = 'fits'; displayName = ('y' * 100) }
            [pscustomobject]@{ id = $null; displayName = 'none' }
        )
        $map['long'].originDetail.Length | Should -Be 100
        $map['fits'].originDetail.Length | Should -Be 100
        $map.Count | Should -Be 2
    }
}

Describe 'Get-EntraPolicyOriginMap' {

    It 'returns an empty map when Graph refuses, so the assignments still sync' {
        function Invoke-FGGetRequest { param($URI) throw 'forbidden' }
        (Get-EntraPolicyOriginMap).Count | Should -Be 0
    }

    It 'maps what Graph returns' {
        function Invoke-FGGetRequest { param($URI) [pscustomobject]@{ id = 'p1'; displayName = 'Request' } }
        (Get-EntraPolicyOriginMap)['p1'].origin | Should -Be 'Requested'
    }
}

Describe 'Add-EntraAccessPackageAssignment' {

    BeforeEach {
        $script:records = [System.Collections.Generic.List[hashtable]]::new()
        $script:seen = @{}
    }

    It 'keeps one record per package and person, and separate ones otherwise' {
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record @{ resourceId = 'a'; principalId = 'u1' }
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record @{ resourceId = 'a'; principalId = 'u1' }
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record @{ resourceId = 'a'; principalId = 'u2' }
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record @{ resourceId = 'b'; principalId = 'u1' }
        $script:records.Count | Should -Be 3
    }

    It 'lets Automatic win in either order, with its own detail' {
        $auto = @{ resourceId = 'a'; principalId = 'u1'; origin = 'Automatic'; originDetail = 'rule' }
        $req = @{ resourceId = 'a'; principalId = 'u1'; origin = 'Requested'; originDetail = 'request' }
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record $req.Clone()
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record $auto.Clone()
        $script:records[0].origin | Should -Be 'Automatic'
        $script:records[0].originDetail | Should -Be 'rule'
        $script:records.Clear(); $script:seen.Clear()
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record $auto.Clone()
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record $req.Clone()
        $script:records[0].origin | Should -Be 'Automatic'
        $script:records[0].originDetail | Should -Be 'rule'
    }

    It 'fills in an origin when the first record had none' {
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record @{ resourceId = 'a'; principalId = 'u1' }
        Add-EntraAccessPackageAssignment -Records $script:records -Seen $script:seen -Record @{ resourceId = 'a'; principalId = 'u1'; origin = 'Requested'; originDetail = 'request' }
        $script:records[0].origin | Should -Be 'Requested'
    }
}

Describe 'ConvertTo-EntraOAuth2ClientResource' {

    It 'mutation kills: a single ext key still attaches extendedAttributes' {
        # line 516 0->1 — exactly one ext key (only appId) must still attach.
        (ConvertTo-EntraOAuth2ClientResource -ClientId 'c9' -SpInfo @{ displayName = 'One'; appId = 'app-x' }).ContainsKey('extendedAttributes') | Should -BeTrue
    }

    It 'maps a client SP to an Application resource with appId/publisher in extendedAttributes' {
        $rec = ConvertTo-EntraOAuth2ClientResource -ClientId 'c1' -SpInfo @{ displayName = 'My App'; appId = 'app-1'; publisherName = 'Contoso' }
        $rec['id']           | Should -Be 'c1'
        $rec['displayName']  | Should -Be 'My App'
        $rec['resourceType'] | Should -Be 'Application'
        $rec['enabled']      | Should -BeTrue
        $rec['extendedAttributes']['appId']         | Should -Be 'app-1'
        $rec['extendedAttributes']['publisherName'] | Should -Be 'Contoso'
    }

    It 'omits extendedAttributes when appId and publisher are absent' {
        $rec = ConvertTo-EntraOAuth2ClientResource -ClientId 'c2' -SpInfo @{ displayName = 'Bare' }
        $rec.ContainsKey('extendedAttributes') | Should -BeFalse
    }
}

Describe 'ConvertTo-EntraOAuth2ScopeGraph' {

    It 'mutation kills: a grant missing only the client id is skipped; emitted resources are enabled' {
        # line 555 first -or->-and — clientId missing (only) must still skip the grant.
        (ConvertTo-EntraOAuth2ScopeGraph -UserGrants @([pscustomobject]@{ id = 'g'; clientId = $null; resourceId = 'api1'; principalId = 'u1'; scope = 'Mail.Read' }) -SpInfo @{}).resources.Count | Should -Be 0
        # line 568 $true->$false — the emitted DelegatedPermission resource must be enabled.
        $ok = ConvertTo-EntraOAuth2ScopeGraph -UserGrants @([pscustomobject]@{ id = 'g2'; clientId = 'c1'; resourceId = 'api1'; principalId = 'u1'; scope = 'Mail.Read' }) -SpInfo @{}
        $ok.resources[0].enabled | Should -BeTrue
    }

    It 'splits a multi-scope grant into one resource/relationship/assignment per scope' {
        $grant = [pscustomobject]@{ id = 'gr1'; clientId = 'c1'; resourceId = 'api1'; principalId = 'u1'; scope = 'Mail.Read User.Read' }
        $out = ConvertTo-EntraOAuth2ScopeGraph -UserGrants @($grant) -SpInfo @{ c1 = @{ displayName = 'Client' }; api1 = @{ displayName = 'Graph' } }
        $out.resources.Count     | Should -Be 2
        $out.relationships.Count | Should -Be 2
        $out.assignments.Count   | Should -Be 2
        $out.resources     | ForEach-Object { $_.resourceType | Should -Be 'DelegatedPermission' }
        $out.relationships | ForEach-Object { $_.relationshipType | Should -Be 'DelegatesScope'; $_.parentResourceId | Should -Be 'c1' }
        $out.assignments   | ForEach-Object { $_.assignmentType | Should -Be 'Direct'; $_.principalId | Should -Be 'u1' }
        ($out.assignments.extendedAttributes.scope | Sort-Object) -join ',' | Should -Be 'Mail.Read,User.Read'
    }

    It 'dedups the resource/relationship across users but keeps one assignment per user' {
        $grants = @(
            [pscustomobject]@{ id = 'g1'; clientId = 'c1'; resourceId = 'api1'; principalId = 'u1'; scope = 'Mail.Read' }
            [pscustomobject]@{ id = 'g2'; clientId = 'c1'; resourceId = 'api1'; principalId = 'u2'; scope = 'Mail.Read' }
        )
        $out = ConvertTo-EntraOAuth2ScopeGraph -UserGrants $grants -SpInfo @{ c1 = @{ displayName = 'Client' }; api1 = @{ displayName = 'Graph' } }
        $out.resources.Count     | Should -Be 1
        $out.relationships.Count | Should -Be 1
        $out.assignments.Count   | Should -Be 2
    }

    It 'skips grants missing client/target/user, and grants with no scope' {
        $grants = @(
            [pscustomobject]@{ id = 'g1'; clientId = 'c1'; resourceId = 'api1'; principalId = $null; scope = 'Mail.Read' }   # no user
            [pscustomobject]@{ id = 'g2'; clientId = 'c1'; resourceId = 'api1'; principalId = 'u1'; scope = '' }              # no scope
        )
        $out = ConvertTo-EntraOAuth2ScopeGraph -UserGrants $grants -SpInfo @{}
        $out.resources.Count   | Should -Be 0
        $out.assignments.Count | Should -Be 0
    }

    It 'marks an admin-consented scope on the resource and adds no assignment for it' {
        $admin = [pscustomobject]@{ id = 'adm1'; consentType = 'AllPrincipals'; clientId = 'c1'; resourceId = 'api1'; principalId = $null; scope = 'Mail.Read Files.Read.All' }
        $out = ConvertTo-EntraOAuth2ScopeGraph -UserGrants @() -AdminGrants @($admin) -SpInfo @{ c1 = @{ displayName = 'Client' }; api1 = @{ displayName = 'Graph' } }
        $out.resources.Count     | Should -Be 2
        $out.relationships.Count | Should -Be 2
        $out.assignments.Count   | Should -Be 0
        $out.resources | ForEach-Object {
            $_.extendedAttributes.adminConsented      | Should -BeTrue
            $_.extendedAttributes.adminConsentGrantId | Should -Be 'adm1'
            $_.extendedAttributes.clientDisplayName   | Should -Be 'Client'
        }
    }

    It 'shares one scope resource between an admin consent and a user consent for the same scope' {
        $admin = [pscustomobject]@{ id = 'adm1'; clientId = 'c1'; resourceId = 'api1'; scope = 'Mail.Read' }
        $user  = [pscustomobject]@{ id = 'u-g'; clientId = 'c1'; resourceId = 'api1'; principalId = 'u1'; scope = 'Mail.Read User.Read' }
        $out = ConvertTo-EntraOAuth2ScopeGraph -UserGrants @($user) -AdminGrants @($admin) -SpInfo @{}
        $out.resources.Count   | Should -Be 2
        $out.assignments.Count | Should -Be 2
        $mail = $out.resources | Where-Object { $_.extendedAttributes.scope -eq 'Mail.Read' }
        $mail.extendedAttributes.adminConsented | Should -BeTrue
        ($out.resources | Where-Object { $_.extendedAttributes.scope -eq 'User.Read' }).extendedAttributes.ContainsKey('adminConsented') | Should -BeFalse
        # The user's assignment points at the same (shared) resource and keeps the names.
        ($out.assignments | Where-Object { $_.extendedAttributes.scope -eq 'Mail.Read' }).resourceId | Should -Be $mail.id
        $out.assignments | ForEach-Object { $_.extendedAttributes.targetApiDisplayName | Should -Be 'api1' }
    }

    It 'skips an admin consent missing its client or target' {
        $out = ConvertTo-EntraOAuth2ScopeGraph -UserGrants @() -SpInfo @{} -AdminGrants @(
            [pscustomobject]@{ id = 'a'; clientId = $null; resourceId = 'api1'; scope = 'Mail.Read' }
            [pscustomobject]@{ id = 'b'; clientId = 'c1'; resourceId = $null; scope = 'Mail.Read' })
        $out.resources.Count | Should -Be 0
    }
}

Describe 'ConvertTo-EntraAppRoleApplicationResource' {

    It 'mutation kills: a single ext key still attaches extendedAttributes' {
        # line 602 0->1 — exactly one ext key (only appId) must still attach.
        (ConvertTo-EntraAppRoleApplicationResource -ServicePrincipal ([pscustomobject]@{ id = 'sp'; displayName = 'X'; appId = 'app-9' })).ContainsKey('extendedAttributes') | Should -BeTrue
    }

    It 'maps an enterprise app SP to an Application resource with flags in ext' {
        $sp = [pscustomobject]@{ id = 'sp1'; displayName = 'CRM'; appId = 'app-1'; appRoleAssignmentRequired = $true; servicePrincipalType = 'Application' }
        $rec = ConvertTo-EntraAppRoleApplicationResource -ServicePrincipal $sp
        $rec['resourceType'] | Should -Be 'Application'
        $rec['enabled']      | Should -BeTrue
        $rec['extendedAttributes']['appId']                     | Should -Be 'app-1'
        $rec['extendedAttributes']['appRoleAssignmentRequired'] | Should -BeTrue
    }

    It 'keeps the publisher, so the reconciling batch does not wipe what the OAuth2 record set' {
        $with    = ConvertTo-EntraAppRoleApplicationResource -ServicePrincipal ([pscustomobject]@{ id = 'sp1'; publisherName = 'Contoso' })
        $without = ConvertTo-EntraAppRoleApplicationResource -ServicePrincipal ([pscustomobject]@{ id = 'sp2'; appId = 'app-2' })
        $with['extendedAttributes']['publisherName'] | Should -Be 'Contoso'
        $without['extendedAttributes'].ContainsKey('publisherName') | Should -BeFalse
    }
}

Describe 'Get-EntraAppRoleCatalog' {

    It 'mutation kills: an appRole lacking an id is skipped (not indexed under a null key)' {
        # line 617 -and->-or — a role object without .id must NOT be added to the catalog.
        $cat = Get-EntraAppRoleCatalog -ServicePrincipal ([pscustomobject]@{ appRoles = @([pscustomobject]@{ displayName = 'NoId' }) }) -DefaultRoleId '0000'
        $cat.Count | Should -Be 1
        $cat.ContainsKey('0000') | Should -BeTrue
    }

    It 'indexes appRoles by id and always adds the Default Access role' {
        $sp = [pscustomobject]@{ appRoles = @([pscustomobject]@{ id = 'r1'; displayName = 'Reader' }) }
        $cat = Get-EntraAppRoleCatalog -ServicePrincipal $sp -DefaultRoleId '0000'
        $cat['r1'].displayName   | Should -Be 'Reader'
        $cat['0000'].displayName | Should -Be 'Default Access'
    }

    It 'synthesizes only the default role for an SP with no appRoles' {
        $cat = Get-EntraAppRoleCatalog -ServicePrincipal ([pscustomobject]@{ appRoles = @() }) -DefaultRoleId '0000'
        $cat.Count | Should -Be 1
        $cat.ContainsKey('0000') | Should -BeTrue
    }
}

Describe 'New-EntraAppRoleResourceRecord' {

    It 'builds an AppRole resource named "<role> on <app>" with role detail in ext' {
        $sp   = [pscustomobject]@{ id = 'sp1'; displayName = 'CRM' }
        $role = [pscustomobject]@{ id = 'r1'; displayName = 'Reader'; value = 'Reader.Role' }
        $rec  = New-EntraAppRoleResourceRecord -ServicePrincipal $sp -Role $role -RoleResourceId 'res-1'
        $rec['id']           | Should -Be 'res-1'
        $rec['displayName']  | Should -Be 'Reader on CRM'
        $rec['resourceType'] | Should -Be 'AppRole'
        $rec['enabled']      | Should -BeTrue
        $rec['extendedAttributes']['appRoleId']    | Should -Be 'r1'
        $rec['extendedAttributes']['appRoleValue'] | Should -Be 'Reader.Role'
    }

    It 'falls back to "Default Access" when the role has no displayName' {
        $rec = New-EntraAppRoleResourceRecord -ServicePrincipal ([pscustomobject]@{ id = 'sp1'; displayName = 'CRM' }) -Role ([pscustomobject]@{ id = '0000' }) -RoleResourceId 'res-0'
        $rec['displayName'] | Should -Be 'Default Access on CRM'
    }
}

Describe 'New-EntraAppRoleRelationshipRecord' {

    It 'builds a HasAppRole relationship from app to role' {
        $rec = New-EntraAppRoleRelationshipRecord -ServicePrincipal ([pscustomobject]@{ id = 'sp1' }) -RoleResourceId 'res-1' -RoleName 'Reader'
        $rec['parentResourceId'] | Should -Be 'sp1'
        $rec['childResourceId']  | Should -Be 'res-1'
        $rec['relationshipType'] | Should -Be 'HasAppRole'
        $rec['roleOriginSystem'] | Should -Be 'EntraID'
    }
}

Describe 'New-EntraAppRoleAssignmentRecord' {

    It 'builds a Direct AppRole assignment carrying the requested principalType' {
        $a = [pscustomobject]@{ id = 'asn1'; principalId = 'u1'; createdDateTime = '2026-01-01T00:00:00Z' }
        $rec = New-EntraAppRoleAssignmentRecord -RoleResourceId 'res-1' -Assignment $a -RoleId 'r1' -PrincipalType 'User' -AppDisplayName 'CRM'
        $rec['resourceId']     | Should -Be 'res-1'
        $rec['principalId']    | Should -Be 'u1'
        $rec['principalType']  | Should -Be 'User'
        $rec['assignmentType'] | Should -Be 'Direct'
        $rec['resourceType']   | Should -Be 'AppRole'
        $rec['extendedAttributes']['appRoleAssignmentId'] | Should -Be 'asn1'
        $rec['extendedAttributes']['resourceDisplayName'] | Should -Be 'CRM'
    }

    It 'stamps principalType Group when asked' {
        $a = [pscustomobject]@{ id = 'asn2'; principalId = 'g1' }
        (New-EntraAppRoleAssignmentRecord -RoleResourceId 'res-1' -Assignment $a -RoleId 'r1' -PrincipalType 'Group')['principalType'] | Should -Be 'Group'
    }
}

Describe 'ConvertTo-EntraAppRoleIndirectAssignments' {

    It 'produces one Indirect row per (role assignment x member user)' {
        $roleAssns = @(
            @{ roleResId = 'res-1'; roleId = 'r1'; sourceAssignmentId = 's1'; appName = 'CRM' }
            @{ roleResId = 'res-2'; roleId = 'r2'; sourceAssignmentId = 's2'; appName = 'CRM' }
        )
        $rows = ConvertTo-EntraAppRoleIndirectAssignments -RoleAssignments $roleAssns -UserIds @('u1','u2','u3') -GroupId 'g1'
        @($rows).Count | Should -Be 6   # 2 roles x 3 users
        $rows | ForEach-Object {
            $_.assignmentType | Should -Be 'Indirect'
            $_.resourceType   | Should -Be 'AppRole'
            $_.extendedAttributes.viaGroupId | Should -Be 'g1'
        }
    }

    It 'produces nothing when the group has no transitive users' {
        $rows = ConvertTo-EntraAppRoleIndirectAssignments -RoleAssignments @(@{ roleResId = 'res-1'; roleId = 'r1' }) -UserIds @() -GroupId 'g1'
        @($rows).Count | Should -Be 0
    }
}

Describe 'ConvertTo-EntraRoleResourceRecord' {

    It 'maps a roleDefinition to an EntraDirectoryRole and flattens + dedups allowedResourceActions' {
        $rd = [pscustomobject]@{
            id = 'rd1'; displayName = 'Global Administrator'; description = 'd'; isEnabled = $true
            templateId = 't1'; isBuiltIn = $true; version = '1'
            rolePermissions = @(
                [pscustomobject]@{ allowedResourceActions = @('a/read', 'a/write') }
                [pscustomobject]@{ allowedResourceActions = @('a/read', 'b/read') }   # a/read duplicated
            )
        }
        $rec = ConvertTo-EntraRoleResourceRecord -RoleDefinition $rd
        $rec['resourceType'] | Should -Be 'EntraDirectoryRole'
        $rec['enabled']      | Should -BeTrue
        @($rec['extendedAttributes']['allowedResourceActions']).Count | Should -Be 3
        $rec['extendedAttributes']['permissionCount'] | Should -Be 3
        $rec['extendedAttributes']['isBuiltIn']       | Should -BeTrue
    }
}

Describe 'ConvertTo-EntraDirectoryRoleAssignment' {

    It 'maps an active assignment to a Direct EntraDirectoryRole assignment with resolved principalType' {
        $ra = [pscustomobject]@{ id = 'ra1'; roleDefinitionId = 'rd1'; principalId = 'u1'; directoryScopeId = '/'; principal = [pscustomobject]@{ '@odata.type' = '#microsoft.graph.user' } }
        $rec = ConvertTo-EntraDirectoryRoleAssignment -RoleAssignment $ra
        $rec['resourceId']     | Should -Be 'rd1'
        $rec['assignmentType'] | Should -Be 'Direct'
        $rec['resourceType']   | Should -Be 'EntraDirectoryRole'
        $rec['principalType']  | Should -Be 'User'
        $rec['extendedAttributes']['roleAssignmentId'] | Should -Be 'ra1'
    }

    It 'resolves a servicePrincipal principal type' {
        $ra = [pscustomobject]@{ id = 'ra2'; roleDefinitionId = 'rd1'; principalId = 'sp1'; principal = [pscustomobject]@{ '@odata.type' = '#microsoft.graph.servicePrincipal' } }
        (ConvertTo-EntraDirectoryRoleAssignment -RoleAssignment $ra)['principalType'] | Should -Be 'ServicePrincipal'
    }

    It 'returns $null when principal or role is missing' {
        ConvertTo-EntraDirectoryRoleAssignment -RoleAssignment ([pscustomobject]@{ roleDefinitionId = 'rd1' }) | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-EntraDirectoryRoleEligibility' {

    It 'maps an eligibility instance to an Eligible EntraDirectoryRole assignment carrying expiry' {
        $e = [pscustomobject]@{ roleDefinitionId = 'rd1'; principalId = 'u1'; endDateTime = '2026-12-31T00:00:00Z'; memberType = 'Direct'; directoryScopeId = '/'; principal = [pscustomobject]@{ '@odata.type' = '#microsoft.graph.user' } }
        $rec = ConvertTo-EntraDirectoryRoleEligibility -Eligibility $e
        $rec['assignmentType']     | Should -Be 'Eligible'
        $rec['resourceType']       | Should -Be 'EntraDirectoryRole'
        $rec['expirationDateTime'] | Should -Be '2026-12-31T00:00:00Z'
        $rec['extendedAttributes']['memberType'] | Should -Be 'Direct'
    }

    It 'returns $null when principal or role is missing' {
        ConvertTo-EntraDirectoryRoleEligibility -Eligibility ([pscustomobject]@{ principalId = 'u1' }) | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-EntraNestedGroupIndirectAssignments' {

    BeforeAll {
        # Helper: one direct-membership edge in the shape the members phase builds.
        # Defined in BeforeAll so it's available during the Pester v5 run phase.
        function New-Edge {
            param([string]$Group, [string]$Principal, [string]$Type)
            @{ resourceId = $Group; principalId = $Principal; principalType = $Type }
        }
    }

    It 'expands a single level of nesting into an Indirect row for the child group user' {
        # G contains group A; A contains user u1.
        $edges = @(
            (New-Edge -Group 'G' -Principal 'A'  -Type 'Group'),
            (New-Edge -Group 'A' -Principal 'u1' -Type 'User')
        )
        $out = @(ConvertTo-EntraNestedGroupIndirectAssignments -DirectMembers $edges)
        $gRows = @($out | Where-Object { $_.resourceId -eq 'G' })
        $gRows.Count               | Should -Be 1
        $gRows[0].principalId      | Should -Be 'u1'
        $gRows[0].assignmentType   | Should -Be 'Indirect'
        $gRows[0].resourceType     | Should -Be 'Group'
        $gRows[0].principalType    | Should -Be 'User'
    }

    It 'expands multiple levels of nesting (G > A > B > user)' {
        $edges = @(
            (New-Edge -Group 'G' -Principal 'A'  -Type 'Group'),
            (New-Edge -Group 'A' -Principal 'B'  -Type 'Group'),
            (New-Edge -Group 'B' -Principal 'u2' -Type 'User')
        )
        $out = @(ConvertTo-EntraNestedGroupIndirectAssignments -DirectMembers $edges)
        # u2 is indirect on both G (two levels up) and A (one level up).
        (@($out | Where-Object { $_.resourceId -eq 'G' -and $_.principalId -eq 'u2' })).Count | Should -Be 1
        (@($out | Where-Object { $_.resourceId -eq 'A' -and $_.principalId -eq 'u2' })).Count | Should -Be 1
    }

    It 'does not emit an Indirect row for a user who is already a Direct member of the group' {
        # u3 is both a direct member of G and a member of nested A. Direct wins.
        $edges = @(
            (New-Edge -Group 'G' -Principal 'A'  -Type 'Group'),
            (New-Edge -Group 'G' -Principal 'u3' -Type 'User'),
            (New-Edge -Group 'A' -Principal 'u3' -Type 'User'),
            (New-Edge -Group 'A' -Principal 'u4' -Type 'User')
        )
        $out = @(ConvertTo-EntraNestedGroupIndirectAssignments -DirectMembers $edges)
        (@($out | Where-Object { $_.resourceId -eq 'G' -and $_.principalId -eq 'u3' })).Count | Should -Be 0
        (@($out | Where-Object { $_.resourceId -eq 'G' -and $_.principalId -eq 'u4' })).Count | Should -Be 1
    }

    It 'is cycle-safe (A contains B, B contains A) and still collects users' {
        $edges = @(
            (New-Edge -Group 'A' -Principal 'B'  -Type 'Group'),
            (New-Edge -Group 'B' -Principal 'A'  -Type 'Group'),
            (New-Edge -Group 'A' -Principal 'u5' -Type 'User'),
            (New-Edge -Group 'B' -Principal 'u6' -Type 'User')
        )
        $out = @(ConvertTo-EntraNestedGroupIndirectAssignments -DirectMembers $edges)
        # A reaches u6 via B; B reaches u5 via A. No infinite loop.
        (@($out | Where-Object { $_.resourceId -eq 'A' -and $_.principalId -eq 'u6' })).Count | Should -Be 1
        (@($out | Where-Object { $_.resourceId -eq 'B' -and $_.principalId -eq 'u5' })).Count | Should -Be 1
    }

    It 'dedupes a user reachable via two nested paths (diamond) into one row' {
        # G contains A and B; both A and B contain u7.
        $edges = @(
            (New-Edge -Group 'G' -Principal 'A'  -Type 'Group'),
            (New-Edge -Group 'G' -Principal 'B'  -Type 'Group'),
            (New-Edge -Group 'A' -Principal 'u7' -Type 'User'),
            (New-Edge -Group 'B' -Principal 'u7' -Type 'User')
        )
        $out = @(ConvertTo-EntraNestedGroupIndirectAssignments -DirectMembers $edges)
        (@($out | Where-Object { $_.resourceId -eq 'G' -and $_.principalId -eq 'u7' })).Count | Should -Be 1
    }

    It 'returns nothing when there is no group-in-group nesting' {
        $edges = @(
            (New-Edge -Group 'G' -Principal 'u1' -Type 'User'),
            (New-Edge -Group 'G' -Principal 'u2' -Type 'User')
        )
        $out = @(ConvertTo-EntraNestedGroupIndirectAssignments -DirectMembers $edges)
        $out.Count | Should -Be 0
    }

    It 'returns nothing for an empty edge list' {
        $out = @(ConvertTo-EntraNestedGroupIndirectAssignments -DirectMembers @())
        $out.Count | Should -Be 0
    }
}
