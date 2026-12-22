<#
.SYNOPSIS
    Read one closed vocabulary — the accepted values of a field the database
    closes — from the shared vocabulary files.

.DESCRIPTION
    Every closed value list (principal types, assignment types, the context
    lists, the certification outcomes) is declared ONCE, as a JSON file under
    tools/crawlers/shared/vocabularies/. PowerShell cannot import the JavaScript
    readers, which is why the crawlers used to keep private copies of those
    lists; this is what replaces them. A crawler asks for a list by name and
    gets the values the rest of the product validates against.

    The folder is resolved HERE and nowhere else, so moving the shared model data
    out of the crawler tree is a change to one default parameter.

    It never falls back to a baked-in list: a missing, unreadable or empty
    vocabulary file throws, naming the full path, because a fallback would be the
    exact private copy this file exists to remove.

    Dot-sourced by the crawlers (and dev tools) that need a closed list.
#>

#region Vocabulary loader

# Keyed "<directory>|<name>", so a test reading a fixture folder never collides
# with the shipped one. Guarded rather than assigned, so dot-sourcing this file
# again — which several crawlers do, through different dependency chains — keeps
# whatever the session already read.
if (-not $script:CrawlerVocabularyCache) {
    $script:CrawlerVocabularyCache = @{}
}

# The accepted values of one vocabulary, in the file's own order (which some of
# them, such as assignment-types, make meaningful).
#
#   -Name       the file's base name, e.g. 'principal-types'.
#   -Directory  which folder to read it from. Defaults to the shipped one; only
#               the loader's own tests pass it.
function Get-CrawlerVocabulary {
    [CmdletBinding()]
    [OutputType([string[]])]
    param(
        [Parameter(Mandatory)] [string]$Name,
        [string]$Directory
    )
    $folder = if ($Directory) { $Directory } else { Join-Path $PSScriptRoot 'vocabularies' }
    $key = "$folder|$Name"
    if ($script:CrawlerVocabularyCache.ContainsKey($key)) {
        return $script:CrawlerVocabularyCache[$key]
    }
    $file = Join-Path $folder "$Name.json"
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        throw "Get-CrawlerVocabulary: no vocabulary '$Name' at $file. The shared vocabularies are the one source of the closed value lists — add the list there rather than a copy here."
    }
    try {
        $json = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    }
    catch {
        throw "Get-CrawlerVocabulary: $file is not readable JSON ($($_.Exception.Message))."
    }

    $values = @($json.values.value | Where-Object { "$_".Trim() })
    if ($values.Count -eq 0) {
        throw "Get-CrawlerVocabulary: $file holds no values. A vocabulary file lists its accepted values under `"values`", each with a `"value`"."
    }
    $script:CrawlerVocabularyCache[$key] = [string[]]$values
    return $script:CrawlerVocabularyCache[$key]
}

# Which vocabularies this session has read, as their "<directory>|<name>" keys.
#
# It exists for the consumers' tests: a crawler that reads its list through the
# loader leaves its key here, and a resurrected private literal cannot fake that.
# Asserting the VALUES alone would pass against a hand-kept copy that happens to
# still agree, which is the drift this slice removes.
function Get-CrawlerVocabularyCacheKey {
    [CmdletBinding()]
    [OutputType([string[]])]
    param()
    return [string[]]@($script:CrawlerVocabularyCache.Keys)
}

#endregion Vocabulary loader
