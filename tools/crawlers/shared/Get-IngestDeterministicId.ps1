<#
.SYNOPSIS
    The id the ingest API gives a record sent with idGeneration 'deterministic' —
    PowerShell counterpart of deterministicGuid() in app/api/src/ingest/normalization.js.

.DESCRIPTION
    Invoke-CrawlerIngestBatch sends idPrefix "<IdPrefix>-<entity>" (for example
    "servicenow-sys12-principals"), and the API derives
        id = MD5 over UTF-8 "<IdPrefix>-<entity>:<externalId>", as a lowercase 8-4-4-4-12 string.
    A crawler that must name a row by id rather than by externalId (POST
    /ingest/context-roles takes contextId and principalId) computes it with this.

.NOTES
    Both implementations are pinned to one golden vector, a real id the API wrote:
    test/unit/IngestDeterministicId.Tests.ps1 and app/api/src/ingest/normalization.test.js.
#>

function Get-IngestDeterministicId {
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter(Mandatory)] [string]$IdPrefix,
        [Parameter(Mandatory)] [string]$Entity,
        [Parameter(Mandatory)] [string]$ExternalId
    )
    $md5 = [System.Security.Cryptography.MD5]::Create()
    try {
        $hex = [Convert]::ToHexString($md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes("$IdPrefix-${Entity}:$ExternalId"))).ToLowerInvariant()
    } finally {
        $md5.Dispose()
    }
    return '{0}-{1}-{2}-{3}-{4}' -f $hex.Substring(0, 8), $hex.Substring(8, 4), $hex.Substring(12, 4), $hex.Substring(16, 4), $hex.Substring(20, 12)
}
