<#
.SYNOPSIS
    Translate a source's word for an access-review outcome into Identity Atlas' own.

.DESCRIPTION
    CertificationDecisions.decision holds one of a closed list of outcomes (the
    certification-decision-outcomes vocabulary: Approve, Deny, DontKnow,
    NotReviewed), the same for every source, so no screen or report has to know
    what midPoint or a CSV file calls an approval. The source's own word is kept
    beside it in decisionDetail.

    The list is READ from the vocabulary file, never repeated here: a crawler
    only supplies the map from its source's words to those outcomes.

    Dot-sourced by the crawlers that upload certification decisions.
#>

$script:CertificationOutcomes = $null

# The accepted outcomes, read once from the vocabulary file.
function Get-CertificationOutcomes {
    [CmdletBinding()]
    param()
    if (-not $script:CertificationOutcomes) {
        $file = Join-Path $PSScriptRoot 'vocabularies' 'certification-decision-outcomes.json'
        $script:CertificationOutcomes = @((Get-Content -LiteralPath $file -Raw | ConvertFrom-Json).values.value)
    }
    return $script:CertificationOutcomes
}

# One source word as @{ decision; decisionDetail }. Pure apart from the list.
#
#   -Word  what the source says. Empty: both stay empty (the source does not say).
#   -Map   the source's words that are not already an outcome -> the outcome.
#          Matched without regard to case, like the outcomes themselves.
#
# A word that is neither an outcome nor in the map leaves the decision empty and
# is kept as the detail: better "we do not know what this means" than a guess.
# decisionDetail is only set when the source's word is not the outcome itself.
function ConvertTo-CertificationOutcome {
    [CmdletBinding()]
    param([string]$Word, [hashtable]$Map = @{})
    $result = @{ decision = $null; decisionDetail = $null }
    $said = "$Word".Trim()
    if (-not $said) { return $result }
    $outcomes = Get-CertificationOutcomes
    $mapped = if ($Map.ContainsKey($said)) { [string]$Map[$said] } else { $said }
    $result.decision = $outcomes | Where-Object { $_ -eq $mapped } | Select-Object -First 1
    if ($Map.ContainsKey($said) -and -not $result.decision) {
        throw "ConvertTo-CertificationOutcome: '$said' is mapped to '$mapped', which is not an outcome ($($outcomes -join ', '))."
    }
    if ($result.decision -cne $said) { $result.decisionDetail = $said }
    return $result
}
