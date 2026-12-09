<#
.SYNOPSIS
    Shared helpers for crawler integration test scripts.

.DESCRIPTION
    Dot-source this file from any Test-*.ps1 script that needs the
    Write-Result helper. Expects $WriteResult (scriptblock or $null) and
    $script:standaloneFailures to be defined in the caller's scope.

    Usage:
        . (Join-Path (Split-Path $PSScriptRoot -Parent) 'shared' 'Test-Helpers.ps1')
#>

[CmdletBinding()]
param()

function Write-Result {
    param([string]$Name, [bool]$Passed, [string]$Detail = '')
    $color  = if ($Passed) { 'Green' } else { 'Red' }
    $status = if ($Passed) { 'PASS' } else { 'FAIL' }
    Write-Host "    $status  $Name  $Detail" -ForegroundColor $color
    if ($WriteResult) { & $WriteResult $Name $Passed $Detail }
    elseif (-not $Passed) { $script:standaloneFailures++ }
}

# Poll one crawler job until it reaches a terminal state, or give up.
#
# Reads $ApiBaseUrl / $ApiKey from the calling test script — this file is
# dot-sourced, so those resolve from the caller at call time, the same way
# Write-Result above is used. Returns the finished job object, or $null on
# timeout so the caller can report a timeout distinctly from a failure.
#
# The timeout covers QUEUEING as well as running. The crawler integration tests
# of one depth run in parallel, but the worker takes jobs one at a time and
# polls for the next one every 30 s, so a job can sit behind an Entra sync
# (minutes on its own) and two or three others. A crawler whose own run takes
# 13 s timed out at 120 s because it was third in line (midPoint, PR #1790);
# SCIM had hit the same wall at 180 s. Hence one budget for every caller,
# declared here: $CrawlerJobWaitSec. Pass -TimeoutSec only to wait LONGER.
$CrawlerJobWaitSec = 420
$CrawlerJobPollSec = 3

function Wait-JobComplete {
    param([int]$JobId, [int]$TimeoutSec = $CrawlerJobWaitSec)
    # Counted in polls rather than read off the clock, so a test can replay a
    # long queue without waiting for it (test/unit/CrawlerJobWait.Tests.ps1).
    $polls = [math]::Ceiling($TimeoutSec / $CrawlerJobPollSec)
    for ($i = 0; $i -lt $polls; $i++) {
        Start-Sleep -Seconds $CrawlerJobPollSec
        $j = Invoke-RestMethod -Uri "$ApiBaseUrl/admin/crawler-jobs/$JobId" `
            -Headers @{ Authorization = "Bearer $ApiKey" } -ErrorAction SilentlyContinue
        if ($j.status -in @('completed', 'failed')) { return $j }
    }
    return $null
}

# One call to the Identity Atlas API with the test's crawler key. Like
# Wait-JobComplete, reads $ApiBaseUrl / $ApiKey from the calling test script.
function Invoke-TestApi {
    param([string]$Path, [string]$Method = 'Get', $Body)
    $p = @{ Uri = "$ApiBaseUrl$Path"; Method = $Method; Headers = @{ Authorization = "Bearer $ApiKey" }; ContentType = 'application/json' }
    if ($null -ne $Body) { $p.Body = ($Body | ConvertTo-Json -Depth 10) }
    return Invoke-RestMethod @p
}
