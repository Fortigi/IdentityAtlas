#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester tests that enforce the manifest-based crawler plugin contract.

.DESCRIPTION
    Every user-facing crawler must have a CrawlerMeta.js alongside its crawler.json.
    Crawlers pending migration are listed in $pendingMigration — those tests are
    marked as Skipped with a clear reason. Remove a crawler from the list once its
    CrawlerMeta.js is in place.

    Library crawlers (used only as dependsOn, never run as a standalone job, e.g.
    the generic OData library) are excluded from the CrawlerMeta.js requirement.

.USAGE
    Install-Module Pester -MinimumVersion 5.0.0 -Force -Scope CurrentUser
    Invoke-Pester -Path test/unit/CrawlerManifest.Tests.ps1 -Output Detailed
#>

BeforeDiscovery {
    $libraryCrawlers  = @('odata')

    $repoRoot     = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $crawlersRoot = Join-Path $repoRoot 'tools' 'crawlers'

    $script:CrawlerList = Get-ChildItem -Path $crawlersRoot -Filter 'crawler.json' -Recurse -ErrorAction SilentlyContinue |
        Where-Object { $_.DirectoryName -notmatch '[\\/]dev[\\/]|[\\/]node_modules[\\/]' } |
        ForEach-Object {
            $obj = Get-Content $_.FullName -Raw | ConvertFrom-Json
            @{
                Type      = $obj.type
                Dir       = $_.DirectoryName
                IsLibrary = ($libraryCrawlers  -contains $obj.type)
            }
        }
}

Describe 'Crawler manifest completeness' {

    BeforeAll {
        # Re-compute count at execution time (BeforeDiscovery scope is separate).
        $repoRoot     = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
        $crawlersRoot = Join-Path $repoRoot 'tools' 'crawlers'
        $script:ManifestCount = (Get-ChildItem -Path $crawlersRoot -Filter 'crawler.json' -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.DirectoryName -notmatch '[\\/]dev[\\/]|[\\/]node_modules[\\/]' }).Count
    }

    It 'discovers at least one crawler manifest' {
        $script:ManifestCount | Should -BeGreaterThan 0
    }

    Context '<Type> crawler' -ForEach $script:CrawlerList {

        It 'has CrawlerMeta.js for UI type-picker registration' {
            if ($IsLibrary) {
                Set-ItResult -Skipped -Because "'$Type' is a library crawler (dependsOn only) — CrawlerMeta.js not required"
                return
            }
            Join-Path $Dir 'CrawlerMeta.js' | Should -Exist
        }

        It 'CrawlerMeta.js has a default export (when present)' {
            $metaPath = Join-Path $Dir 'CrawlerMeta.js'
            if (-not (Test-Path $metaPath)) {
                Set-ItResult -Skipped -Because 'no CrawlerMeta.js'
                return
            }
            Get-Content $metaPath -Raw | Should -Match 'export\s+default'
        }

        It 'CrawlerMeta.js exports id, name, and description (when present)' {
            $metaPath = Join-Path $Dir 'CrawlerMeta.js'
            if (-not (Test-Path $metaPath)) {
                Set-ItResult -Skipped -Because 'no CrawlerMeta.js'
                return
            }
            $content = Get-Content $metaPath -Raw
            $content | Should -Match "id\s*:"
            $content | Should -Match "name\s*:"
            $content | Should -Match "description\s*:"
        }

        It 'ConfigWizard.jsx has a default export (when present)' {
            $wizardPath = Join-Path $Dir 'ConfigWizard.jsx'
            if (-not (Test-Path $wizardPath)) {
                Set-ItResult -Skipped -Because 'no ConfigWizard.jsx'
                return
            }
            Get-Content $wizardPath -Raw | Should -Match 'export\s+default\s+(function|class|[a-zA-Z_$])'
        }

        It 'discover.js has a default export (when present)' {
            $discPath = Join-Path $Dir 'discover.js'
            if (-not (Test-Path $discPath)) {
                Set-ItResult -Skipped -Because 'no discover.js'
                return
            }
            Get-Content $discPath -Raw | Should -Match 'export\s+default'
        }
    }
}

# ─── Closed-vocabulary markers (#1885) ───────────────────────────────────────
# A crawler's configSchema may reference a closed vocabulary with
# {"$vocab": "<list>"} instead of copying the list. Only the API's manifest
# registry expands it; every other reader — this file, the SDK's
# Get-CrawlerRegistry, the dispatcher — must keep working with the marker in
# place, which it does because a marker is ordinary JSON.
Describe 'Crawler manifests with a $vocab marker' {

    BeforeAll {
        $script:repoRoot      = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
        $script:crawlersRoot  = Join-Path $script:repoRoot 'tools' 'crawlers'
        $script:vocabDir      = Join-Path $script:crawlersRoot 'shared' 'vocabularies'
        $script:ManifestFiles = Get-ChildItem -Path $script:crawlersRoot -Filter 'crawler.json' -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.DirectoryName -notmatch '[\\/]dev[\\/]|[\\/]node_modules[\\/]' }
        $script:MarkedFiles   = $script:ManifestFiles |
            Where-Object { (Get-Content $_.FullName -Raw) -match '"\$vocab"' }
    }

    It 'at least one manifest references a vocabulary instead of copying it' {
        @($script:MarkedFiles).Count | Should -BeGreaterThan 0 -Because 'the enum copies were converted to markers'
    }

    It 'every marker names a vocabulary file that ships in tools/crawlers/shared/vocabularies' {
        foreach ($file in $script:MarkedFiles) {
            foreach ($m in [regex]::Matches((Get-Content $file.FullName -Raw), '"\$vocab"\s*:\s*"([^"]+)"')) {
                Join-Path $script:vocabDir "$($m.Groups[1].Value).json" | Should -Exist
            }
        }
    }

    It 'still parses with ConvertFrom-Json, as every PowerShell reader does' {
        foreach ($file in $script:MarkedFiles) {
            $m = Get-Content $file.FullName -Raw | ConvertFrom-Json
            $m.type       | Should -Not -BeNullOrEmpty
            $m.entryPoint | Should -Not -BeNullOrEmpty
        }
    }

    It 'still parses with ConvertFrom-Json -AsHashtable, as the SDK registry does' {
        foreach ($file in $script:MarkedFiles) {
            $m = Get-Content $file.FullName -Raw | ConvertFrom-Json -AsHashtable
            $m['type']       | Should -Not -BeNullOrEmpty
            $m['entryPoint'] | Should -Not -BeNullOrEmpty
        }
    }
}
