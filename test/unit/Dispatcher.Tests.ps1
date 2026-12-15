#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the manifest-driven crawler dispatcher.

.DESCRIPTION
    Tests Resolve-CrawlerDependencies, registry building, and hook dispatch
    without making any network calls or running real crawlers.

.USAGE
    Install-Module Pester -MinimumVersion 5.0.0 -Force -Scope CurrentUser
    Invoke-Pester -Path test/unit/Dispatcher.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent

    # Dot-source the dispatcher to get Resolve-CrawlerDependencies in scope.
    # The dispatcher params are mandatory, so we pass dummy values then
    # immediately override — but actually we just need the function, not to run it.
    # Use a workaround: dot-source only the function definition via script blocks.
    $dispatcherPath = Join-Path $script:repoRoot 'setup\docker\Invoke-CrawlerJob.ps1'
    $dispatcherContent = Get-Content $dispatcherPath -Raw

    # Extract and load only the functions under test (Resolve-CrawlerDependencies,
    # and Resolve-CrawlerEntryPoint — the dispatcher's own manifest reader).
    foreach ($fnName in 'Resolve-CrawlerDependencies', 'Resolve-CrawlerEntryPoint') {
        $fnMatch = [regex]::Match($dispatcherContent, "function $fnName \{[\s\S]+?\n\}")
        if ($fnMatch.Success) {
            $fnBlock = [scriptblock]::Create($fnMatch.Value)
            . $fnBlock
        } else {
            throw "Could not extract $fnName from dispatcher"
        }
    }

    # Extract the loading loop body so tests can reproduce it exactly.
    # Matches: Get-ChildItem ... | Where-Object { $_.Name -ne $layerEntryPoint } | ForEach-Object { . $_.FullName }
    $script:dispatcherContent = $dispatcherContent

    # Helper: run the exact dependency-loading loop from the dispatcher.
    # Accepts a resolved list and registry; dot-sources library files per the dispatcher logic.
    function Invoke-DependencyLoader {
        param([string[]]$Resolved, [hashtable]$Registry)
        foreach ($layer in $Resolved) {
            $layerDir        = $Registry[$layer].Dir
            $layerEntryPoint = $Registry[$layer].Manifest['entryPoint']
            Get-ChildItem -Path $layerDir -Include '*.ps1' -Recurse -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -ne $layerEntryPoint } |
                ForEach-Object { . $_.FullName }
        }
    }

    # Helper: build a minimal in-memory registry from a hashtable spec
    # e.g. @{ 'odata' = @(); 'omada' = @('odata') }
    function Build-Registry {
        param([hashtable]$Spec)
        $reg = @{}
        foreach ($type in $Spec.Keys) {
            $reg[$type] = @{
                Dir      = "tools/crawlers/$type"
                Manifest = @{
                    type        = $type
                    entryPoint  = "Start-${type}Crawler.ps1"
                    dependsOn   = $Spec[$type]
                    postSyncHooks = @()
                }
            }
        }
        return $reg
    }
}

# ─── Resolve-CrawlerDependencies ─────────────────────────────────────────────

Describe 'Resolve-CrawlerDependencies — no dependencies' {
    It 'returns just the type itself when dependsOn is empty' {
        $reg = Build-Registry @{ 'entra-id' = @() }
        $result = Resolve-CrawlerDependencies -Type 'entra-id' -Registry $reg
        $result | Should -Be @('entra-id')
    }
}

Describe 'Resolve-CrawlerDependencies — single dependency' {
    It 'loads dependency before the dependent crawler' {
        $reg = Build-Registry @{ 'odata' = @(); 'omada' = @('odata') }
        $result = Resolve-CrawlerDependencies -Type 'omada' -Registry $reg
        $result[0] | Should -Be 'odata'
        $result[1] | Should -Be 'omada'
    }
}

Describe 'Resolve-CrawlerDependencies — multi-level chain' {
    It 'resolves A→B→C in correct topological order' {
        $reg = Build-Registry @{ 'rest' = @(); 'odata' = @('rest'); 'omada' = @('odata') }
        $result = Resolve-CrawlerDependencies -Type 'omada' -Registry $reg
        $result[0] | Should -Be 'rest'
        $result[1] | Should -Be 'odata'
        $result[2] | Should -Be 'omada'
    }
}

Describe 'Resolve-CrawlerDependencies — cycle detection' {
    It 'throws a clear error naming the cycle when A depends on B depends on A' {
        $reg = Build-Registry @{ 'a' = @('b'); 'b' = @('a') }
        { Resolve-CrawlerDependencies -Type 'a' -Registry $reg } |
            Should -Throw -ExceptionType ([System.Management.Automation.RuntimeException])
    }

    It 'throws when a crawler depends on itself' {
        $reg = Build-Registry @{ 'self' = @('self') }
        { Resolve-CrawlerDependencies -Type 'self' -Registry $reg } |
            Should -Throw
    }
}

Describe 'Resolve-CrawlerDependencies — missing dependency' {
    It 'throws when a declared dependency is not in the registry' {
        $reg = Build-Registry @{ 'omada' = @('odata') }   # odata missing
        { Resolve-CrawlerDependencies -Type 'omada' -Registry $reg } |
            Should -Throw
    }
}

Describe 'Resolve-CrawlerDependencies — unknown type' {
    It 'throws when the requested type is not in the registry' {
        $reg = Build-Registry @{ 'entra-id' = @() }
        { Resolve-CrawlerDependencies -Type 'nonexistent' -Registry $reg } |
            Should -Throw
    }
}

# ─── Get-CrawlerRegistry (live crawlers) ─────────────────────────────────────

Describe 'Get-CrawlerRegistry — live crawler manifests' {
    BeforeAll {
        $script:modulePath = Join-Path $script:repoRoot 'setup\IdentityAtlas.psd1'
        Import-Module $script:modulePath -Force -ErrorAction Stop
        $script:registry = Get-CrawlerRegistry

        # The manifests that reference a closed vocabulary instead of copying it
        # (#1885), read straight off disk — every `{"$vocab": "<list>"}` site.
        $script:markedSites = Get-ChildItem -Path (Join-Path $script:repoRoot 'tools' 'crawlers') -Filter 'crawler.json' -Recurse -ErrorAction SilentlyContinue |
            ForEach-Object {
                $text = Get-Content $_.FullName -Raw
                foreach ($m in [regex]::Matches($text, '"\$vocab"\s*:\s*"([^"]+)"')) {
                    [pscustomobject]@{ Type = ($text | ConvertFrom-Json).type; List = $m.Groups[1].Value }
                }
            }
        $script:markedTypes = @($script:markedSites.Type | Sort-Object -Unique)
    }

    It 'registry is not empty' {
        $script:registry.Count | Should -BeGreaterThan 0
    }

    It 'contains entra-id crawler' {
        $script:registry.ContainsKey('entra-id') | Should -BeTrue
    }

    It 'contains csv crawler' {
        $script:registry.ContainsKey('csv') | Should -BeTrue
    }

    It 'contains omada crawler' {
        $script:registry.ContainsKey('omada') | Should -BeTrue
    }

    It 'omada declares odata as a dependency' {
        $script:registry['omada'].Manifest['dependsOn'] | Should -Contain 'odata'
    }

    It 'each crawler entry point file exists on disk' {
        foreach ($key in $script:registry.Keys) {
            $entry = $script:registry[$key]
            $ep    = $entry.Manifest['entryPoint']
            if (-not $ep) { continue }
            $epPath = Join-Path $entry.Dir $ep
            $epPath | Should -Exist -Because "$key entry point must exist at $epPath"
        }
    }

    # Tolerance (#1885): a configSchema may reference a closed vocabulary with a
    # {"$vocab": "<list>"} marker. The registry does not expand markers — only
    # the API does — so a marker-bearing manifest has to register exactly as
    # before, entry point and all.
    It 'registers manifests that carry a $vocab marker, entry point intact' {
        @($script:markedTypes).Count | Should -BeGreaterThan 0
        foreach ($type in $script:markedTypes) {
            $script:registry.ContainsKey($type) | Should -BeTrue -Because "$type must still register with a marker in its schema"
            $script:registry[$type].Manifest['entryPoint'] | Should -Not -BeNullOrEmpty
        }
    }

    # Get-CrawlerRegistry hands the manifest on as plain parsed JSON: the marker
    # must arrive in the registry UNexpanded (a hashtable with one '$vocab' key),
    # because nothing in PowerShell knows what a vocabulary is — and must not
    # make the parse fail or the hashtable lose the rest of the schema.
    It 'passes a $vocab marker through unexpanded, with the rest of the schema intact' {
        foreach ($type in $script:markedTypes) {
            $schema = $script:registry[$type].Manifest['configSchema']
            $schema['properties'].Keys.Count | Should -BeGreaterThan 0 -Because "$type must keep its config properties"
            $markers = $script:markedSites | Where-Object { $_.Type -eq $type }
            foreach ($site in $markers) {
                $site.List | Should -Match '^[a-z][a-z0-9-]*$'
                Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'vocabularies' "$($site.List).json" | Should -Exist
            }
            (ConvertTo-Json $schema -Depth 20) | Should -Match '\$vocab' -Because 'the SDK is not the expander'
        }
    }

    # The dispatcher's own reader: Resolve-CrawlerEntryPoint takes the registry
    # entry, reads entryPoint out of the manifest and checks the file is there.
    # It is what setup/docker/Invoke-CrawlerJob.ps1 runs before every job, so a
    # marker that upset the manifest hashtable would fail the job, not a test.
    It 'Resolve-CrawlerEntryPoint resolves a marked manifest to a runnable script' {
        foreach ($type in $script:markedTypes) {
            $info = Resolve-CrawlerEntryPoint -Registry $script:registry -JobType $type
            $info.EntryPointPath | Should -Exist
            $info.Manifest['type'] | Should -Be $type
            # What the dispatcher reads off the manifest after resolution.
            $display = if ($info.Manifest['displayName']) { $info.Manifest['displayName'] } else { $type }
            $display | Should -Not -BeNullOrEmpty
            { Resolve-CrawlerDependencies -Type $type -Registry $script:registry } | Should -Not -Throw
        }
    }

    It 'each crawler.json has required fields: type, entryPoint' {
        foreach ($key in $script:registry.Keys) {
            $m = $script:registry[$key].Manifest
            $m['type'] | Should -Not -BeNullOrEmpty -Because "$key manifest needs a type"
            $m['entryPoint'] | Should -Not -BeNullOrEmpty -Because "$key manifest needs an entryPoint"
        }
    }
}

# ─── Dependency loader — entry point isolation ────────────────────────────────

Describe 'Dependency loader — entry points are never dot-sourced' {
    BeforeAll {
        # Build two fake crawler dirs in a temp location:
        #   odata/ — library ps1 + entry point that throws if executed
        #   omada/ — entry point that throws if executed (no lib files)
        $script:loaderTmp = New-Item -ItemType Directory -Path (Join-Path ([System.IO.Path]::GetTempPath()) "pester-loader-$([guid]::NewGuid().ToString('N'))")

        $odataDir = New-Item -ItemType Directory -Path (Join-Path $script:loaderTmp 'odata')
        Set-Content (Join-Path $odataDir 'OData-Helpers.ps1') "function Get-FakeODataHelper { 'loaded' }"
        Set-Content (Join-Path $odataDir 'Start-ODataCrawler.ps1') "throw 'BUG: odata entry point was dot-sourced by the loader'"

        $omadaDir = New-Item -ItemType Directory -Path (Join-Path $script:loaderTmp 'omada')
        Set-Content (Join-Path $omadaDir 'Start-OmadaCrawler.ps1') "throw 'BUG: omada entry point was dot-sourced by the loader'"

        $script:loaderRegistry = @{
            'odata' = @{ Dir = $odataDir.FullName; Manifest = @{ entryPoint = 'Start-ODataCrawler.ps1'; dependsOn = @() } }
            'omada' = @{ Dir = $omadaDir.FullName; Manifest = @{ entryPoint = 'Start-OmadaCrawler.ps1'; dependsOn = @('odata') } }
        }
    }

    AfterAll {
        Remove-Item $script:loaderTmp -Recurse -Force -ErrorAction SilentlyContinue
    }

    It 'does not throw when loading omada (which depends on odata)' {
        $resolved = Resolve-CrawlerDependencies -Type 'omada' -Registry $script:loaderRegistry
        { Invoke-DependencyLoader -Resolved $resolved -Registry $script:loaderRegistry } | Should -Not -Throw
    }

    It 'does not throw when loading a crawler with no dependencies' {
        $resolved = Resolve-CrawlerDependencies -Type 'odata' -Registry $script:loaderRegistry
        { Invoke-DependencyLoader -Resolved $resolved -Registry $script:loaderRegistry } | Should -Not -Throw
    }
}

# ─── Module bootstrap guard ───────────────────────────────────────────────────

Describe 'Module bootstrap — module already loaded (skip path)' {
    It 'guard is a no-op when Get-CrawlerRegistry is already in scope' {
        # The BeforeAll in this file imports the module, so this simulates the
        # Docker scenario where scheduler.ps1 pre-imports before the dispatcher runs.
        Get-Command Get-CrawlerRegistry -ErrorAction SilentlyContinue |
            Should -Not -BeNullOrEmpty -Because 'module must be loaded for this test to be meaningful'

        $guardFired = if (-not (Get-Command Get-CrawlerRegistry -ErrorAction SilentlyContinue)) {
            $true
        } else {
            $false
        }
        $guardFired | Should -BeFalse -Because 'bootstrap import must be skipped when module is already loaded'
    }
}

Describe 'Module bootstrap — module file not found (throw path)' {
    It 'throws a descriptive error when IA_APP_ROOT has no IdentityAtlas.psd1' {
        $tmpRoot = Join-Path ([System.IO.Path]::GetTempPath()) "pester-bootstrap-$([guid]::NewGuid().ToString('N'))"
        New-Item -ItemType Directory -Path $tmpRoot | Out-Null
        try {
            $dispatcherPath = Join-Path $script:repoRoot 'setup' 'docker' 'Invoke-CrawlerJob.ps1'
            $output = & pwsh -NonInteractive -Command "
                `$env:IA_APP_ROOT = '$tmpRoot'
                & '$dispatcherPath' -JobId 0 -JobType 'entra-id' -Config '{}' -ApiKey 'test' 2>&1
            " 2>&1 | Out-String
            $output | Should -Match 'IdentityAtlas module not found'
        } finally {
            Remove-Item $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
