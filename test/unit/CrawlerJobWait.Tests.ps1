# Tests for Wait-JobComplete (tools/crawlers/shared/Test-Helpers.ps1) — how long a
# crawler integration test waits for the job it queued.
#
# What must hold: the wait covers the QUEUE, not only the run. The crawler tests of
# one depth run in parallel, but the worker takes their jobs one at a time and polls
# every 30 s, so a job can wait minutes before it starts. midPoint's run takes 13 s
# and still timed out at 120 s in PR #1790's integration run, third in line behind
# Entra and SCIM; SCIM had hit the same wall at 180 s. A private, shorter copy of
# the wait is what let it happen, so no parallel crawler test may carry one.

BeforeDiscovery {
    # The crawler tests that run in parallel: those whose manifest depends on nothing.
    $crawlersDir = Join-Path $PSScriptRoot '..' '..' 'tools' 'crawlers'
    $ParallelTests = foreach ($manifest in Get-ChildItem $crawlersDir -Recurse -Depth 1 -Filter crawler.json) {
        $m = Get-Content $manifest.FullName -Raw | ConvertFrom-Json
        if (@($m.dependsOn).Count -gt 0) { continue }
        Get-ChildItem $manifest.Directory.FullName -Filter 'Test-*.ps1'
    }
}

BeforeAll {
    $script:RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..' '..')).Path
    $script:CrawlersDir = Join-Path $script:RepoRoot 'tools' 'crawlers'
    $ApiBaseUrl = 'http://atlas.test/api'
    $ApiKey = 'k'
    . (Join-Path $script:CrawlersDir 'shared' 'Test-Helpers.ps1')

}

Describe 'Wait-JobComplete' {
    BeforeEach {
        $script:polls = 0
        Mock Start-Sleep { }
    }

    It 'waits out a job that sits in the queue for 150 s and then finishes (the midPoint case)' {
        # 50 polls of 3 s: queued behind other crawlers' jobs, then a 13 s run.
        Mock Invoke-RestMethod {
            $script:polls++
            if ($script:polls -lt 55) { [pscustomobject]@{ status = 'queued' } } else { [pscustomobject]@{ id = 4; status = 'completed' } }
        }
        $job = Wait-JobComplete -JobId 4
        $job.status | Should -Be 'completed'
        $script:polls | Should -Be 55
    }

    It 'would have given up on that job at the old 120 s' {
        Mock Invoke-RestMethod { $script:polls++; [pscustomobject]@{ status = 'queued' } }
        Wait-JobComplete -JobId 4 -TimeoutSec 120 | Should -BeNullOrEmpty
        $script:polls | Should -Be 40
    }

    It 'gives up after the shared budget, and says so with $null' {
        Mock Invoke-RestMethod { $script:polls++; [pscustomobject]@{ status = 'running' } }
        Wait-JobComplete -JobId 4 | Should -BeNullOrEmpty
        $CrawlerJobWaitSec | Should -BeGreaterOrEqual 420
        $script:polls | Should -Be ([math]::Ceiling($CrawlerJobWaitSec / $CrawlerJobPollSec))
    }

    It 'returns a failed job as soon as it fails, from the job endpoint of the caller' {
        Mock Invoke-RestMethod { $script:polls++; [pscustomobject]@{ status = 'failed' } } -ParameterFilter {
            $Uri -eq 'http://atlas.test/api/admin/crawler-jobs/7' -and $Headers.Authorization -eq 'Bearer k'
        }
        (Wait-JobComplete -JobId 7).status | Should -Be 'failed'
        $script:polls | Should -Be 1
    }
}

Describe 'Crawler integration tests that run in parallel' -ForEach @{ Names = @($ParallelTests).Name } {
    It 'are found (the guard below is not vacuous)' {
        $Names.Count | Should -BeGreaterThan 3
        $Names | Should -Contain 'Test-MidpointCrawler.ps1'
        $Names | Should -Not -Contain 'Test-OmadaCrawler.ps1' -Because 'Omada depends on another crawler and runs alone, after the parallel depth'
    }

    It '<_.Name> does not carry its own Wait-JobComplete' -ForEach @($ParallelTests) {
        $ast = [System.Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$null, [ref]$null)
        $own = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Wait-JobComplete' }, $true)
        @($own).Count | Should -Be 0 -Because 'the shared helper allows for the queue; a private copy is how midPoint ended up with 120 s'
    }

    It '<_.Name> never shortens the wait below the shared budget' -ForEach @($ParallelTests) {
        $ast = [System.Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$null, [ref]$null)
        $calls = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Wait-JobComplete' }, $true)
        foreach ($call in $calls) {
            $els = $call.CommandElements
            for ($i = 0; $i -lt $els.Count - 1; $i++) {
                if ($els[$i] -is [System.Management.Automation.Language.CommandParameterAst] -and $els[$i].ParameterName -eq 'TimeoutSec' -and
                    $els[$i + 1] -is [System.Management.Automation.Language.ConstantExpressionAst]) {
                    [int]$els[$i + 1].Value | Should -BeGreaterOrEqual $CrawlerJobWaitSec -Because "$($_.Name) line $($call.Extent.StartLineNumber) runs in parallel with other crawlers"
                }
            }
        }
    }
}
