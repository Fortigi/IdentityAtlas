<#
.SYNOPSIS
    Access-review records for the Entra ID crawler: campaign, reviewers, decisions.

.DESCRIPTION
    Pure record shaping for Sync-EntraGovernanceReviews
    (EntraIDCrawler.AccessReviews.ps1): one review round as a campaign, the
    reviewers Entra contacted for it, and its decisions. Own file so
    EntraIDCrawler.Transform.ps1 stays under the file-length ratchet.
#>

# The outcome translation is shared by every crawler that uploads decisions.
. (Join-Path $PSScriptRoot '..' 'shared' 'ConvertTo-CertificationOutcome.ps1')

# Entra's words for a decision that are not an Identity Atlas outcome already
# (ConvertTo-CertificationOutcome, tools/crawlers/shared). NotNotified: the
# reviewer was never told, so nobody reviewed.
$script:EntraReviewOutcomeMap = @{ NotNotified = 'NotReviewed' }

# Shape one access-review decision into a CertificationDecisions ingest record.
#
# The round it was taken in (name, status, dates, the "if reviewers don't
# respond" setting) is on the campaign record, and who was asked is in the
# reviewer records: the decision only names its campaign. extendedAttributes
# carries what belongs to this one decision and tells a PERSON's decision from
# the platform's: who applied it, when, and with what result.
function ConvertTo-EntraCertificationDecisionRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $Decision,
        [Parameter(Mandatory)] $Instance,
        [string]$ApId
    )
    $rec = New-EntraCertificationDecisionCore -Decision $Decision -Instance $Instance -ApId $ApId
    $rec['extendedAttributes'] = ConvertTo-EntraReviewDecisionExtras -Decision $Decision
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
    param($Decision)
    $ext = [ordered]@{}
    if ($Decision.appliedBy) {
        $ext['appliedBy'] = $Decision.appliedBy.id
        $ext['appliedByDisplayName'] = $Decision.appliedBy.displayName
    }
    if ($Decision.appliedDateTime) { $ext['appliedDateTime'] = $Decision.appliedDateTime }
    if ($Decision.applyResult) { $ext['applyResult'] = $Decision.applyResult }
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

# The core columns of one decision record.
function New-EntraCertificationDecisionCore {
    [CmdletBinding()]
    param($Decision, $Instance, [string]$ApId)
    $d = $Decision
    $outcome = ConvertTo-CertificationOutcome -Word $d.decision -Map $script:EntraReviewOutcomeMap
    return @{
        id                          = $d.id
        resourceId                  = $ApId
        principalId                 = if ($d.principal) { $d.principal.id } else { $null }
        principalDisplayName        = if ($d.principal) { $d.principal.displayName } else { $null }
        decision                    = $outcome.decision
        decisionDetail              = $outcome.decisionDetail
        recommendation              = $d.recommendation
        justification               = $d.justification
        reviewedByPrincipalId       = if ($d.reviewedBy) { $d.reviewedBy.id } else { $null }
        reviewedByDisplayName       = if ($d.reviewedBy) { $d.reviewedBy.displayName } else { $null }
        reviewedDateTime            = $d.reviewedDateTime
        certificationCampaignId     = $Instance.id
    }
}
