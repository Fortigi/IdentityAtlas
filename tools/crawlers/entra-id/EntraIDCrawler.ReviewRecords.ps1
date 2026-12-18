<#
.SYNOPSIS
    Access-review records for the Entra ID crawler: campaign, reviewers, decisions.

.DESCRIPTION
    Pure record shaping for Sync-EntraGovernanceReviews
    (EntraIDCrawler.AccessReviews.ps1): one review round as a campaign, the
    reviewers Entra contacted for it, and its decisions. Own file so
    EntraIDCrawler.Transform.ps1 stays under the file-length ratchet.
#>

# Shape one access-review decision into a CertificationDecisions ingest record.
#
# extendedAttributes carries what tells a PERSON's decision from the platform's
# (the Access Review Adoption reports read it): the definition's
# "if reviewers don't respond" setting, who applied the decision and when, and
# the reviewers this round contacted — the only record of who SHOULD have
# decided when nobody did.
function ConvertTo-EntraCertificationDecisionRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $Decision,
        [Parameter(Mandatory)] $Definition,
        [Parameter(Mandatory)] $Instance,
        [string]$ApId,
        [object[]]$ContactedReviewers = @()
    )
    $d = $Decision
    $rec = New-EntraCertificationDecisionCore -Decision $d -Definition $Definition -Instance $Instance -ApId $ApId
    $rec['extendedAttributes'] = ConvertTo-EntraReviewDecisionExtras -Decision $d -Definition $Definition -ContactedReviewers $ContactedReviewers
    return $rec
}

# The definition's "if reviewers don't respond" action, or 'None' when it is off.
function Get-EntraReviewDefaultDecision {
    [CmdletBinding()]
    param($Settings)
    if (-not $Settings) { return $null }
    if ($Settings.defaultDecisionEnabled -eq $true -and $Settings.defaultDecision) { return [string]$Settings.defaultDecision }
    return 'None'
}

# The reviewers a round contacted, reduced to who they are (no timestamps, no Graph noise).
function ConvertTo-EntraContactedReviewerList {
    [CmdletBinding()]
    param([object[]]$Reviewers = @())
    return @(@($Reviewers) | Where-Object { $_ -and $_.id } | ForEach-Object {
        [ordered]@{ id = [string]$_.id; displayName = $_.displayName; userPrincipalName = $_.userPrincipalName }
    })
}

# The extendedAttributes of one decision record. Pure.
function ConvertTo-EntraReviewDecisionExtras {
    [CmdletBinding()]
    param($Decision, $Definition, [object[]]$ContactedReviewers = @())
    $ext = [ordered]@{ reviewName = $Definition.displayName }
    $default = Get-EntraReviewDefaultDecision -Settings $Definition.settings
    if ($default) { $ext['defaultDecision'] = $default }
    if ($null -ne $Definition.settings.autoApplyDecisionsEnabled) { $ext['autoApplyDecisions'] = [bool]$Definition.settings.autoApplyDecisionsEnabled }
    if ($Decision.appliedBy) {
        $ext['appliedBy'] = $Decision.appliedBy.id
        $ext['appliedByDisplayName'] = $Decision.appliedBy.displayName
    }
    if ($Decision.appliedDateTime) { $ext['appliedDateTime'] = $Decision.appliedDateTime }
    if ($Decision.applyResult) { $ext['applyResult'] = $Decision.applyResult }
    $contacted = ConvertTo-EntraContactedReviewerList -Reviewers $ContactedReviewers
    if ($contacted.Count -gt 0) { $ext['contactedReviewers'] = $contacted }
    return $ext
}

# One review round as a campaign record: the round is the campaign, the review
# definition it belongs to is its series. The definition's settings that hold for
# the whole round ride along in extendedAttributes. Pure.
function ConvertTo-EntraCertificationCampaignRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)] $Definition, [Parameter(Mandatory)] $Instance)
    $ext = [ordered]@{}
    $default = Get-EntraReviewDefaultDecision -Settings $Definition.settings
    if ($default) { $ext['defaultDecision'] = $default }
    if ($null -ne $Definition.settings.autoApplyDecisionsEnabled) { $ext['autoApplyDecisions'] = [bool]$Definition.settings.autoApplyDecisionsEnabled }
    return @{
        id                 = $Instance.id
        externalId         = $Instance.id
        displayName        = $Definition.displayName
        campaignType       = 'AccessPackageAssignment'
        campaignStatus     = $Instance.status
        startDateTime      = $Instance.startDateTime
        endDateTime        = $Instance.endDateTime
        seriesId           = $Definition.id
        seriesDisplayName  = $Definition.displayName
        extendedAttributes = $ext
    }
}

# Who was asked to review in one round, one record per contacted reviewer. Entra
# does not say who acted instead of whom, so the acting columns stay empty. Pure.
function ConvertTo-EntraCertificationReviewerRecords {
    [CmdletBinding()]
    param([Parameter(Mandatory)] $Instance, [object[]]$Reviewers = @())
    return @(ConvertTo-EntraContactedReviewerList -Reviewers $Reviewers | ForEach-Object {
        $rec = @{ certificationCampaignId = $Instance.id; principalId = $_.id; principalDisplayName = $_.displayName }
        if ($_.userPrincipalName) { $rec['extendedAttributes'] = @{ userPrincipalName = $_.userPrincipalName } }
        $rec
    })
}

# The core columns of one decision record. Verbatim from the inline
# `$certRecords += @{ ... }` block.
function New-EntraCertificationDecisionCore {
    [CmdletBinding()]
    param($Decision, $Definition, $Instance, [string]$ApId)
    $d = $Decision
    return @{
        id                          = $d.id
        resourceId                  = $ApId
        principalId                 = if ($d.principal) { $d.principal.id } else { $null }
        principalDisplayName        = if ($d.principal) { $d.principal.displayName } else { $null }
        decision                    = $d.decision
        recommendation              = $d.recommendation
        justification               = $d.justification
        reviewedBy                  = if ($d.reviewedBy) { $d.reviewedBy.id } else { $null }
        reviewedByDisplayName       = if ($d.reviewedBy) { $d.reviewedBy.displayName } else { $null }
        reviewedDateTime            = $d.reviewedDateTime
        reviewDefinitionId          = $Definition.id
        reviewInstanceId            = $Instance.id
        certificationCampaignId     = $Instance.id
        reviewInstanceStatus        = $Instance.status
        reviewInstanceStartDateTime = $Instance.startDateTime
        reviewInstanceEndDateTime   = $Instance.endDateTime
    }
}
