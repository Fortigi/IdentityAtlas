#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/shared/Get-CrawlerVocabulary.ps1 — the one
    PowerShell reader of the shared closed value lists.

.DESCRIPTION
    Two halves, and the second is the point. Against the SHIPPED folder the loader
    must return the lists the rest of the product validates against, including the
    value a hand-kept copy was most likely to be missing (MachineAccount). Against
    FIXTURE folders — whose values are deliberately nothing like the shipped ones,
    so a loader that quietly answered from somewhere else would be caught — it must
    fail loudly, naming the full path, for every way a vocabulary file can be
    unusable. There is no code path that returns a default list.

.USAGE
    Invoke-Pester -Path test/unit/CrawlerVocabulary.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:sharedDir = Join-Path $script:repoRoot 'tools' 'crawlers' 'shared'
    . (Join-Path $script:sharedDir 'Get-CrawlerVocabulary.ps1')

    # A fixture vocabulary folder holding exactly $Files (name -> raw text).
    function New-VocabularyFolder {
        param([hashtable]$Files)
        $dir = Join-Path $TestDrive ([guid]::NewGuid().ToString('N'))
        $null = New-Item -ItemType Directory -Path $dir
        foreach ($name in $Files.Keys) {
            Set-Content -LiteralPath (Join-Path $dir $name) -Value $Files[$name] -Encoding UTF8
        }
        return $dir
    }

    # The shipped file, read independently of the loader.
    function Get-ShippedValues {
        param([string]$Name)
        $file = Join-Path $script:sharedDir 'vocabularies' "$Name.json"
        return @((Get-Content -LiteralPath $file -Raw | ConvertFrom-Json).values.value)
    }
}

Describe 'Get-CrawlerVocabulary — the shipped lists' {
    It 'returns every principal type, MachineAccount included' {
        $values = Get-CrawlerVocabulary -Name 'principal-types'
        # Pinned by value, not just against the file: the whole slice exists
        # because a copy of this list silently lost MachineAccount.
        $values | Should -Be @('User', 'ServicePrincipal', 'ManagedIdentity', 'WorkloadIdentity',
            'AIAgent', 'ExternalUser', 'SharedMailbox', 'MachineAccount')
        $values | Should -Be (Get-ShippedValues -Name 'principal-types')
    }

    It 'returns the assignment types in the file order, which is strength-ranked' {
        Get-CrawlerVocabulary -Name 'assignment-types' | Should -Be @('Direct', 'Indirect', 'Eligible')
    }

    It 'returns the outcomes the certification helper is built on' {
        Get-CrawlerVocabulary -Name 'certification-decision-outcomes' |
            Should -Be @('Approve', 'Deny', 'DontKnow', 'NotReviewed')
    }

    It 'gives back strings, so a caller can compare and join them' {
        $values = Get-CrawlerVocabulary -Name 'relationship-types'
        @($values)[0] | Should -BeOfType ([string])
        $values | Should -Be (Get-ShippedValues -Name 'relationship-types')
    }

    It 'resolves the folder relative to its own file, from any working directory' {
        # The worker image copies tools/crawlers/ wholesale
        # (setup/docker/Dockerfile.powershell), so "relative to the loader" is what
        # makes the repo checkout and the image the same layout. A job runs from
        # whatever directory the dispatcher happens to be in.
        Push-Location $TestDrive
        try {
            Get-CrawlerVocabulary -Name 'principal-types' | Should -Be (Get-ShippedValues -Name 'principal-types')
        }
        finally { Pop-Location }
    }
}

Describe 'Get-CrawlerVocabulary — an unusable vocabulary file' {
    It 'throws naming the full path when the list does not exist' {
        $dir = New-VocabularyFolder -Files @{ 'other-list.json' = '{ "values": [ { "value": "Zebra" } ] }' }
        { Get-CrawlerVocabulary -Name 'principal-types' -Directory $dir } |
            Should -Throw "*$(Join-Path $dir 'principal-types.json')*"
    }

    It 'never answers a missing list with a default, so the job fails instead of importing junk' {
        $dir = New-VocabularyFolder -Files @{}
        # Should -Throw already fails on a non-throwing call; this also pins that
        # nothing was emitted before it (a fallback that logged and returned).
        $out = $null
        { $out = Get-CrawlerVocabulary -Name 'assignment-types' -Directory $dir } | Should -Throw '*no vocabulary*'
        $out | Should -BeNullOrEmpty
    }

    It 'throws naming the file when the JSON is malformed' {
        $dir = New-VocabularyFolder -Files @{ 'principal-types.json' = '{ "values": [ { "value": "Zebra" } ' }
        { Get-CrawlerVocabulary -Name 'principal-types' -Directory $dir } |
            Should -Throw "*$(Join-Path $dir 'principal-types.json')*"
    }

    It 'throws when the file parses but lists no values' -ForEach @(
        @{ body = '{ "name": "principal-types", "values": [] }' }
        @{ body = '{ "name": "principal-types" }' }
        @{ body = '{ "values": [ { "value": "   " } ] }' }
    ) {
        $dir = New-VocabularyFolder -Files @{ 'principal-types.json' = $body }
        { Get-CrawlerVocabulary -Name 'principal-types' -Directory $dir } | Should -Throw '*holds no values*'
    }
}

Describe 'Get-CrawlerVocabulary — the fixture folder really is what it reads' {
    It 'answers from the directory it was given, not from the shipped folder' {
        # The discriminating case: a fixture list that shares no value with the
        # shipped one. A loader that ignored -Directory, or that fell back to a
        # baked-in list, returns the eight shipped types here.
        $dir = New-VocabularyFolder -Files @{
            'principal-types.json' = '{ "values": [ { "value": "Zebra" }, { "value": "Quagga" } ] }'
        }
        Get-CrawlerVocabulary -Name 'principal-types' -Directory $dir | Should -Be @('Zebra', 'Quagga')
        Get-CrawlerVocabulary -Name 'principal-types' | Should -Contain 'MachineAccount'
    }

    It 'caches per directory and name, so one folder cannot answer for another' {
        $first = New-VocabularyFolder -Files @{ 'assignment-types.json' = '{ "values": [ { "value": "Alpha" } ] }' }
        $second = New-VocabularyFolder -Files @{ 'assignment-types.json' = '{ "values": [ { "value": "Beta" } ] }' }
        Get-CrawlerVocabulary -Name 'assignment-types' -Directory $first | Should -Be @('Alpha')
        Get-CrawlerVocabulary -Name 'assignment-types' -Directory $second | Should -Be @('Beta')
        Get-CrawlerVocabulary -Name 'assignment-types' -Directory $first | Should -Be @('Alpha')
    }

    It 'serves a second call from the cache rather than the file' {
        $dir = New-VocabularyFolder -Files @{ 'context-variants.json' = '{ "values": [ { "value": "Alpha" } ] }' }
        Get-CrawlerVocabulary -Name 'context-variants' -Directory $dir | Should -Be @('Alpha')
        Remove-Item -LiteralPath (Join-Path $dir 'context-variants.json')
        Get-CrawlerVocabulary -Name 'context-variants' -Directory $dir | Should -Be @('Alpha')
    }
}

Describe 'Get-CrawlerVocabularyCacheKey' {
    It 'records the directory and name of every list this session read' {
        $dir = New-VocabularyFolder -Files @{ 'context-categories.json' = '{ "values": [ { "value": "Alpha" } ] }' }
        $null = Get-CrawlerVocabulary -Name 'context-categories' -Directory $dir
        Get-CrawlerVocabularyCacheKey | Should -Contain "$dir|context-categories"
    }

    It 'does not record a list that could not be read' {
        $dir = New-VocabularyFolder -Files @{}
        { Get-CrawlerVocabulary -Name 'context-role-types' -Directory $dir } | Should -Throw
        Get-CrawlerVocabularyCacheKey | Should -Not -Contain "$dir|context-role-types"
    }
}

# The second layout the loader has to work in. It resolves everything from its
# own file, so the only thing that can break the image is the image not shipping
# the tree intact — which is exactly what this asserts, rather than assuming it.
Describe 'The worker image ships the loader and the lists it reads' {
    BeforeAll {
        $script:dockerfile = Get-Content -LiteralPath (Join-Path $script:repoRoot 'setup' 'docker' 'Dockerfile.powershell') -Raw
    }

    It 'stages the whole crawler tree, so shared/vocabularies/ travels with it' {
        $script:dockerfile | Should -Match '(?m)^COPY tools/crawlers/ \./tools/crawlers/\s*$'
    }

    It 'keeps the loader and its folder beside each other in the repo, which is what the image copies' {
        $loader = Join-Path $script:sharedDir 'Get-CrawlerVocabulary.ps1'
        Test-Path -LiteralPath $loader -PathType Leaf | Should -BeTrue
        # Same parent: the loader's default -Directory is $PSScriptRoot/vocabularies,
        # so moving either one apart from the other breaks both layouts at once.
        Test-Path -LiteralPath (Join-Path (Split-Path $loader -Parent) 'vocabularies') -PathType Container | Should -BeTrue
    }
}

Describe 'Get-CertificationOutcomes delegates to the loader' {
    BeforeAll {
        . (Join-Path $script:sharedDir 'ConvertTo-CertificationOutcome.ps1')
    }

    It 'is the vocabulary, read through the one reader of the folder' {
        Get-CertificationOutcomes | Should -Be (Get-CrawlerVocabulary -Name 'certification-decision-outcomes')
        Get-CrawlerVocabularyCacheKey |
            Should -Contain "$(Join-Path $script:sharedDir 'vocabularies')|certification-decision-outcomes"
    }

    It 'keeps resolving a source word against it' {
        (ConvertTo-CertificationOutcome -Word 'notreviewed').decision | Should -BeExactly 'NotReviewed'
    }
}
