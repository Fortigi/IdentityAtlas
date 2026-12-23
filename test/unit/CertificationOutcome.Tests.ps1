#Requires -Modules Pester
<#
.SYNOPSIS
    Unit tests for tools/crawlers/shared/ConvertTo-CertificationOutcome.ps1: a
    source's word for an access-review outcome becomes one of the closed list.
#>

BeforeAll {
    $script:shared = Join-Path $PSScriptRoot '..' '..' 'tools' 'crawlers' 'shared'
    . (Join-Path $script:shared 'ConvertTo-CertificationOutcome.ps1')
    $script:vocabulary = @((Get-Content -LiteralPath (Join-Path $PSScriptRoot '..' '..' 'model' 'vocabularies' 'certification-decision-outcomes.json') -Raw | ConvertFrom-Json).values.value)
}

Describe 'Get-CertificationOutcomes' {
    It 'is the vocabulary file, in its order' {
        @(Get-CertificationOutcomes) | Should -Be $script:vocabulary
        $script:vocabulary | Should -Be @('Approve', 'Deny', 'DontKnow', 'NotReviewed')
    }
}

Describe 'ConvertTo-CertificationOutcome' {
    It 'passes an outcome through without a detail' -ForEach @(
        @{ word = 'Approve' }, @{ word = 'Deny' }, @{ word = 'DontKnow' }, @{ word = 'NotReviewed' }
    ) {
        $r = ConvertTo-CertificationOutcome -Word $word
        $r.decision | Should -BeExactly $word
        $r.decisionDetail | Should -BeNullOrEmpty
    }

    It 'gives an outcome its own casing and keeps how the source wrote it' {
        $r = ConvertTo-CertificationOutcome -Word 'notreviewed'
        $r.decision | Should -BeExactly 'NotReviewed'
        $r.decisionDetail | Should -BeExactly 'notreviewed'
    }

    It 'translates a mapped word and keeps it as the detail' {
        $r = ConvertTo-CertificationOutcome -Word 'revoke' -Map @{ revoke = 'Deny'; accept = 'Approve' }
        $r.decision | Should -BeExactly 'Deny'
        $r.decisionDetail | Should -BeExactly 'revoke'
    }

    It 'matches the map without regard to case, and ignores surrounding blanks' {
        $r = ConvertTo-CertificationOutcome -Word ' ACCEPT ' -Map @{ accept = 'Approve' }
        $r.decision | Should -BeExactly 'Approve'
        $r.decisionDetail | Should -BeExactly 'ACCEPT'
    }

    It 'leaves the decision empty for a word nobody knows, and keeps the word' {
        $r = ConvertTo-CertificationOutcome -Word 'Remediated' -Map @{ accept = 'Approve' }
        $r.decision | Should -BeNullOrEmpty
        $r.decisionDetail | Should -BeExactly 'Remediated'
    }

    It 'says nothing when the source says nothing' -ForEach @(@{ word = '' }, @{ word = '   ' }, @{ word = $null }) {
        $r = ConvertTo-CertificationOutcome -Word $word -Map @{ accept = 'Approve' }
        $r.decision | Should -BeNullOrEmpty
        $r.decisionDetail | Should -BeNullOrEmpty
    }

    It 'refuses a map that points at something that is not an outcome' {
        { ConvertTo-CertificationOutcome -Word 'accept' -Map @{ accept = 'Certify' } } | Should -Throw "*'accept' is mapped to 'Certify'*"
    }
}
