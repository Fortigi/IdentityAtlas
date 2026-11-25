#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the CSV crawler helper functions.

.DESCRIPTION
    Tests the six functions extracted into
    tools/crawlers/csv/CSVCrawler.Functions.ps1:
        Send-IngestBatch, Read-CsvFile, Read-CsvFast, Assert-Columns,
        Resolve-SystemId, Send-GroupedBySystem.

    The functions read script-scope variables ($CsvFolder, $Delimiter,
    $SystemType, $fallbackSystemId, $systemLookup) from the caller's scope,
    exactly as they do when dot-sourced into Start-CSVCrawler.ps1. These
    tests set those vars and exercise the functions against real CSV files
    written to $TestDrive, mocking only the Ingest API (Invoke-IngestAPI).

.USAGE
    Install-Module Pester -MinimumVersion 5.0.0 -Force -Scope CurrentUser
    Invoke-Pester -Path test/unit/CSVCrawlerFunctions.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent

    # Pull in Invoke-IngestAPI so Mock has a command to intercept (the dedup/
    # batching tests mock it rather than hitting the real API).
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'csv' 'CSVCrawler.Functions.ps1')
    # Read-CsvFile / Open-CsvFastReader resolve a per-file delimiter and apply a
    # per-file column mapping through these.
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'csv' 'CSVCrawler.Mapping.ps1')

    # Scope variables the functions resolve at call time — mimics a crawler entry point.
    $script:CsvFolder        = $TestDrive
    $script:Delimiter        = ';'
    $script:SystemType       = 'CSV'
    $script:fallbackSystemId = 2
    $script:systemLookup     = @{}
}

Describe 'Read-CsvFile' {

    It 'returns $null when the file does not exist' {
        Read-CsvFile 'DoesNotExist.csv' | Should -BeNullOrEmpty
    }

    It 'parses a delimited file into PSCustomObject rows, stripping surrounding quotes' {
        Set-Content -Path (Join-Path $TestDrive 'Slow.csv') -Value @(
            'ExternalId;DisplayName'
            'u1;Alice'
            '"u2";"Bob"'
        ) -Encoding utf8
        $rows = Read-CsvFile 'Slow.csv'
        $rows.Count | Should -Be 2
        $rows[0].ExternalId | Should -Be 'u1'
        $rows[0].DisplayName | Should -Be 'Alice'
        # Slow-path quote stripping (Read-CsvDataRows) — the fast path had this
        # covered, the slow path did not (surfaced by a broad mutation run).
        $rows[1].ExternalId  | Should -Be 'u2'
        $rows[1].DisplayName | Should -Be 'Bob'
    }
}

Describe 'Read-CsvFast' {

    It 'returns $null when the file does not exist' {
        Read-CsvFast 'Nope.csv' | Should -BeNullOrEmpty
    }

    It 'returns rows + colIdx map for a basic file' {
        Set-Content -Path (Join-Path $TestDrive 'Fast.csv') -Value @(
            'ExternalId;DisplayName;ResourceType'
            'r1;Group One;EntraGroup'
            'r2;Group Two;EntraGroup'
        ) -Encoding utf8
        $result = Read-CsvFast 'Fast.csv'
        $result.colIdx['ExternalId'] | Should -Be 0
        $result.colIdx['DisplayName'] | Should -Be 1
        $result.colIdx['ResourceType'] | Should -Be 2
        $result.rows.Count | Should -Be 2
        $result.rows[0][0] | Should -Be 'r1'
        $result.rows[1][1] | Should -Be 'Group Two'
    }

    It 'strips surrounding double quotes from headers and cells' {
        Set-Content -Path (Join-Path $TestDrive 'Quoted.csv') -Value @(
            '"ExternalId";"DisplayName"'
            '"r1";"Quoted Name"'
        ) -Encoding utf8
        $result = Read-CsvFast 'Quoted.csv'
        $result.colIdx.ContainsKey('ExternalId') | Should -BeTrue
        $result.colIdx.ContainsKey('DisplayName') | Should -BeTrue
        $result.rows[0][0] | Should -Be 'r1'
        $result.rows[0][1] | Should -Be 'Quoted Name'
    }

    It 'strips a UTF-8 BOM from the first header' {
        $path = Join-Path $TestDrive 'Bom.csv'
        $bom = [char]0xFEFF
        Set-Content -Path $path -Value @(
            "${bom}ExternalId;DisplayName"
            'r1;Name'
        ) -Encoding utf8
        $result = Read-CsvFast 'Bom.csv'
        $result.colIdx.ContainsKey('ExternalId') | Should -BeTrue
        $result.colIdx['ExternalId'] | Should -Be 0
    }

    It 'strips a second BOM that StreamReader leaves behind' {
        # The test above does not actually reach the BOM guard in Read-CsvFast:
        # StreamReader(path, UTF8) has detectEncodingFromByteOrderMarks = true, so it
        # consumes a single leading BOM before the code ever sees the line. The guard
        # earns its keep on files carrying TWO BOMs — which some exporters emit when a
        # BOM-prefixed string is written through a BOM-emitting encoder. StreamReader
        # eats the first, the guard has to eat the second, or every lookup against the
        # first column silently misses.
        $path  = Join-Path $TestDrive 'DoubleBom.csv'
        $bom   = [byte[]](0xEF, 0xBB, 0xBF)
        $bytes = $bom + $bom + [System.Text.Encoding]::UTF8.GetBytes("ExternalId;DisplayName`nr1;Name`n")
        [System.IO.File]::WriteAllBytes($path, $bytes)

        $result = Read-CsvFast 'DoubleBom.csv'
        $result.colIdx.ContainsKey('ExternalId') | Should -BeTrue
        $result.colIdx['ExternalId'] | Should -Be 0
        # And the key must be clean, not "<BOM>ExternalId". Compared ordinally on
        # purpose: PowerShell's -contains / -eq use linguistic comparison, under
        # which U+FEFF is an ignorable character — so "<BOM>ExternalId" -eq
        # "ExternalId" is TRUE and the obvious assertion here cannot fail.
        $bomPrefixed = @($result.colIdx.Keys | Where-Object {
            $_.StartsWith([string][char]0xFEFF, [System.StringComparison]::Ordinal)
        })
        $bomPrefixed | Should -BeNullOrEmpty
    }

    # The quote-stripping guard is `Length -ge 2 -and first -eq quote -and last -eq quote`.
    # Each conjunct matters: relax any one of them and half-quoted or one-character
    # cells get mangled (or throw on a negative Substring length).
    # These two used to pin the fast path's documented LIMITATION — a quoted field
    # holding the delimiter was cut in two ('"lead' / 'trail"'). The reader now
    # follows RFC 4180, so the same inputs assert the correct parse instead.
    It 'keeps a delimiter that sits inside a quoted cell (RFC 4180)' {
        $path = Join-Path $TestDrive 'HalfQuoted.csv'
        [System.IO.File]::WriteAllText($path, "A;B`n`"lead;trail`";x`n", [System.Text.Encoding]::UTF8)
        $result = Read-CsvFast 'HalfQuoted.csv'
        $result.rows[0].Count | Should -Be 2
        $result.rows[0][0] | Should -Be 'lead;trail'
        $result.rows[0][1] | Should -Be 'x'
    }

    It 'fails, naming file and line, when a quote is left open at end of file' {
        # Length 1: stripping would ask for Substring(1, -1). An open quote cannot
        # be resolved into columns, so the row is refused rather than guessed at.
        $path = Join-Path $TestDrive 'LoneQuote.csv'
        [System.IO.File]::WriteAllText($path, "A;B`n`";x`n", [System.Text.Encoding]::UTF8)
        { Read-CsvFast 'LoneQuote.csv' } | Should -Throw '*LoneQuote.csv line 2 is not valid CSV*'
    }

    It 'fails when text follows a closing quote' {
        [System.IO.File]::WriteAllText((Join-Path $TestDrive 'AfterQuote.csv'), "A;B`nok;row`n`"ab`"cd;e`n", [System.Text.Encoding]::UTF8)
        { Read-CsvFast 'AfterQuote.csv' } | Should -Throw '*AfterQuote.csv line 3*text after a closing quote*"ab"cd;e*'
    }
    It 'treats a quote inside an unquoted cell as an ordinary character' {
        # Only a quote at the START of a field opens one. Were ab"c to open a quote
        # here, the row would swallow the next line as well.
        $path = Join-Path $TestDrive 'MidQuote.csv'
        [System.IO.File]::WriteAllText($path, "A;B`nab`"c;d`nnext;row`n", [System.Text.Encoding]::UTF8)
        $result = Read-CsvFast 'MidQuote.csv'
        $result.rows.Count | Should -Be 2
        $result.rows[0] | Should -Be @('ab"c', 'd')
        $result.rows[1] | Should -Be @('next', 'row')
    }

    It 'unescapes a doubled quote inside a quoted cell' {
        # Each field is wholly wrapped, so the cheap strip runs first — and must
        # hand the line to the full parser because a quote survives the strip.
        $path = Join-Path $TestDrive 'Escaped.csv'
        [System.IO.File]::WriteAllText($path, "A;B`n`"say `"`"hi`"`"`";`"b`"`n", [System.Text.Encoding]::UTF8)
        (Read-CsvFast 'Escaped.csv').rows[0] | Should -Be @('say "hi"', 'b')
    }

    It 'joins a quoted cell that spans lines into one value, and keeps reading after it' {
        $path = Join-Path $TestDrive 'MultiLine.csv'
        [System.IO.File]::WriteAllText($path, "A;B`nr1;`"first`r`nsecond`"`nr2;plain`n", [System.Text.Encoding]::UTF8)
        $result = Read-CsvFast 'MultiLine.csv'
        $result.rows.Count | Should -Be 2
        $result.rows[0] | Should -Be @('r1', "first`r`nsecond")   # the line break is data, kept as written
        $result.rows[1] | Should -Be @('r2', 'plain')
    }

    It 'fails, rather than swallowing the file, when a quote never closes' {
        # One stray opening quote in a 40M-row file must not turn the rest of it
        # into a single cell: that loses every later row silently, and a full sync
        # would then reconcile them all away.
        $lines = @('A;B', '"never closed;x') + @(1..1005 | ForEach-Object { "r$_;v" })
        [System.IO.File]::WriteAllLines((Join-Path $TestDrive 'Runaway.csv'), $lines)
        { Read-CsvFast 'Runaway.csv' } | Should -Throw '*Runaway.csv line 2 is not valid CSV*never closed*'
    }
    It 'reduces an empty quoted cell to an empty string' {
        # Length exactly 2 — the boundary of the -ge 2 check.
        $path = Join-Path $TestDrive 'EmptyQuoted.csv'
        [System.IO.File]::WriteAllText($path, "A;B`n`"`";x`n", [System.Text.Encoding]::UTF8)
        $result = Read-CsvFast 'EmptyQuoted.csv'
        $result.rows[0][0] | Should -Be ''
    }

    It 'parses headers by the same quoting rules, and trims the names' {
        $path = Join-Path $TestDrive 'HeaderQuotes.csv'
        [System.IO.File]::WriteAllText($path, "`"lead;trail`"; ExternalId ;`"`"`nr1;r2;r3`n", [System.Text.Encoding]::UTF8)
        $result = Read-CsvFast 'HeaderQuotes.csv'
        $result.columns | Should -Be @('lead;trail', 'ExternalId', '')
        $result.colIdx['lead;trail'] | Should -Be 0
        $result.colIdx['ExternalId'] | Should -Be 1
        $result.rows[0] | Should -Be @('r1', 'r2', 'r3')
    }

    It 'skips blank lines in the body' {
        $path = Join-Path $TestDrive 'Blank.csv'
        # Write raw so we control the empty line exactly
        [System.IO.File]::WriteAllText($path, "ExternalId;DisplayName`nr1;A`n`nr2;B`n", [System.Text.Encoding]::UTF8)
        $result = Read-CsvFast 'Blank.csv'
        $result.rows.Count | Should -Be 2
    }

    It 'returns $null for an empty file (no header line)' {
        $path = Join-Path $TestDrive 'Empty.csv'
        [System.IO.File]::WriteAllText($path, '', [System.Text.Encoding]::UTF8)
        Read-CsvFast 'Empty.csv' | Should -BeNullOrEmpty
    }
}

Describe 'Per-file -Delimiter threading' {
    # The readers used to take the crawler's single $Delimiter from scope. A
    # config can now give each file its own; these pin that an explicit value
    # wins and that omitting it still falls back to the config-level one, so a
    # pre-mapping config reads byte-identically.
    BeforeAll {
        Set-Content -Path (Join-Path $TestDrive 'Comma.csv') -Value @(
            'ExternalId,DisplayName'
            'u1,Alice'
        ) -Encoding utf8
        Set-Content -Path (Join-Path $TestDrive 'Tabbed.csv') -Value @(
            "ExternalId`tDisplayName"
            "u2`tBob"
        ) -Encoding utf8
    }

    It 'Read-CsvFile reads a comma file when told to, and only then' {
        $rows = Read-CsvFile 'Comma.csv' -Delimiter ','
        $rows[0].DisplayName | Should -Be 'Alice'
        # With the semicolon from scope the whole line is one column — the
        # assertion that discriminates: without threading, both calls agree.
        $wrong = Read-CsvFile 'Comma.csv'
        $wrong[0].PSObject.Properties.Name.Count | Should -Be 1
    }

    It 'Open-CsvFastReader reads a TAB file when told to' {
        $f = Open-CsvFastReader -FileName 'Tabbed.csv' -Delimiter "`t"
        try {
            $f.ColIdx['DisplayName'] | Should -Be 1
            (Read-CsvDataRows -Parser $f.Parser -FileName 'Tabbed.csv')[0][1] | Should -Be 'Bob'
        } finally { $f.Parser.Dispose() }
    }

    It 'Open-CsvFastReader normalizes the legacy two-character \t form' {
        $f = Open-CsvFastReader -FileName 'Tabbed.csv' -Delimiter '\t'
        try { $f.ColIdx['DisplayName'] | Should -Be 1 } finally { $f.Parser.Dispose() }
    }

    It 'Read-CsvFast threads both the delimiter and the mapping through' {
        $fast = Read-CsvFast -FileName 'Comma.csv' -Delimiter ',' -Mapping @{ UserId = 'ExternalId' }
        $fast.colIdx['UserId'] | Should -Be 0
        $fast.colIdx.ContainsKey('ExternalId') | Should -BeFalse
        $fast.rows[0][0] | Should -Be 'u1'
    }
}

Describe 'Assert-Columns' {

    It 'does nothing for empty / null row sets' {
        { Assert-Columns 'X.csv' @() @('ExternalId') } | Should -Not -Throw
        { Assert-Columns 'X.csv' $null @('ExternalId') } | Should -Not -Throw
    }

    It 'passes when all required columns are present' {
        $rows = @([PSCustomObject]@{ ExternalId = 'a'; DisplayName = 'b' })
        { Assert-Columns 'Users.csv' $rows @('ExternalId', 'DisplayName') } | Should -Not -Throw
    }

    It 'throws naming the missing column(s)' {
        $rows = @([PSCustomObject]@{ ExternalId = 'a' })
        { Assert-Columns 'Users.csv' $rows @('ExternalId', 'DisplayName') } |
            Should -Throw '*missing*DisplayName*'
    }
}

Describe 'Resolve-SystemId' {

    It 'falls back to $fallbackSystemId when there is no SystemName column' {
        $row = [PSCustomObject]@{ ExternalId = 'x' }
        Resolve-SystemId $row | Should -Be 2
    }

    It 'falls back when SystemName is not in the lookup' {
        $script:systemLookup = @{ 'Known' = 7 }
        $row = [PSCustomObject]@{ ExternalId = 'x'; SystemName = 'Unknown' }
        Resolve-SystemId $row | Should -Be 2
        $script:systemLookup = @{}
    }

    It 'resolves SystemName to its mapped systemId' {
        $script:systemLookup = @{ 'Omada' = 9 }
        $row = [PSCustomObject]@{ ExternalId = 'x'; SystemName = 'Omada' }
        Resolve-SystemId $row | Should -Be 9
        $script:systemLookup = @{}
    }
}

Describe 'Send-IngestBatch' {

    BeforeEach {
        Mock Invoke-IngestAPI { @{ inserted = 0; updated = 0; deleted = 0; syncId = 'sync-1' } }
    }

    It 'sends nothing for an empty record set' {
        Send-IngestBatch -Endpoint 'ingest/resources' -SystemId 2 -Records @()
        Should -Invoke Invoke-IngestAPI -Exactly 0
    }

    # The opposite of the skip above, and the only way a scope is reconciled down
    # to zero rows: an empty FULL body carrying the scope. Asserted on the body
    # (empty records + the scope + syncMode), because a call that sent the empty
    # batch UNSCOPED would pass a call-count assertion and then reconcile nothing
    # — an absent scope means "nothing to say" to the ingest, by design.
    It 'posts the empty full sync when -SendWhenEmpty is set, with its scope intact' {
        Send-IngestBatch -Endpoint 'ingest/resource-relationships' -SystemId 7 `
            -Scope @{ relationshipType = 'GrantsAccessTo' } -Records @() -SendWhenEmpty
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter {
            $Body.systemId -eq 7 -and
            $Body.syncMode -eq 'full' -and
            @($Body.records).Count -eq 0 -and
            $Body.scope.relationshipType -eq 'GrantsAccessTo'
        }
    }

    It 'sends a single batch when count <= BatchSize' {
        $records = 1..5 | ForEach-Object { @{ externalId = "r$_" } }
        Send-IngestBatch -Endpoint 'ingest/resources' -SystemId 2 -Records $records -BatchSize 10
        Should -Invoke Invoke-IngestAPI -Exactly 1
    }

    It 'includes systemId, syncMode and a deterministic idPrefix in the body' {
        $records = @(@{ externalId = 'r1' })
        Send-IngestBatch -Endpoint 'ingest/resources' -SystemId 5 -SyncMode 'full' -Records $records -BatchSize 100
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter {
            $Body.systemId -eq 5 -and
            $Body.syncMode -eq 'full' -and
            $Body.idPrefix -eq 'CSV-resources'
        }
    }

    It 'chunks into multiple batches when count > BatchSize' {
        $records = 1..25 | ForEach-Object { @{ externalId = "r$_" } }
        Send-IngestBatch -Endpoint 'ingest/resources' -SystemId 2 -Records $records -BatchSize 10
        # 25 records / batch of 10 => 3 calls
        Should -Invoke Invoke-IngestAPI -Exactly 3
    }

    It 'marks the first chunk with syncSession=start and the last with end' {
        $records = 1..25 | ForEach-Object { @{ externalId = "r$_" } }
        Send-IngestBatch -Endpoint 'ingest/resources' -SystemId 2 -Records $records -BatchSize 10
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.syncSession -eq 'start' }
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.syncSession -eq 'continue' }
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.syncSession -eq 'end' }
    }
}

Describe 'Send-GroupedBySystem' {

    BeforeEach {
        Mock Invoke-IngestAPI { @{ inserted = 0; updated = 0; deleted = 0; syncId = 'sync-1' } }
    }

    It 'groups records by _systemId and sends one batch per system' {
        $records = @(
            @{ _systemId = 2; externalId = 'a' }
            @{ _systemId = 2; externalId = 'b' }
            @{ _systemId = 3; externalId = 'c' }
        )
        Send-GroupedBySystem -Endpoint 'ingest/resources' -Records $records
        # Two distinct systems => two API calls (each system's batch fits one chunk)
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 2 }
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 3 }
    }

    It 'strips the _systemId key from records before sending' {
        $records = @(@{ _systemId = 2; externalId = 'a' })
        Send-GroupedBySystem -Endpoint 'ingest/resources' -Records $records
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter {
            -not $Body.records[0].ContainsKey('_systemId')
        }
    }

    It 'falls back to $fallbackSystemId when _systemId is missing/zero' {
        $records = @(@{ externalId = 'a' })
        Send-GroupedBySystem -Endpoint 'ingest/resources' -Records $records
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 2 }
    }

    It 'dedups records with the same externalId before sending' {
        $records = @(
            @{ _systemId = 2; externalId = 'dup' }
            @{ _systemId = 2; externalId = 'dup' }
            @{ _systemId = 2; externalId = 'unique' }
        )
        Send-GroupedBySystem -Endpoint 'ingest/resources' -Records $records
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.records.Count -eq 2 }
    }

    It 'dedups assignment rows on the composite key when externalId is absent' {
        $records = @(
            @{ _systemId = 2; resourceExternalId = 'r1'; principalExternalId = 'u1' }
            @{ _systemId = 2; resourceExternalId = 'r1'; principalExternalId = 'u1' }
            @{ _systemId = 2; resourceExternalId = 'r1'; principalExternalId = 'u2' }
        )
        Send-GroupedBySystem -Endpoint 'ingest/resource-assignments' -Records $records
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.records.Count -eq 2 }
    }

    It 'keeps all rows when -SkipDedup is set' {
        $records = @(
            @{ _systemId = 2; externalId = 'dup' }
            @{ _systemId = 2; externalId = 'dup' }
        )
        Send-GroupedBySystem -Endpoint 'ingest/resources' -Records $records -SkipDedup
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.records.Count -eq 2 }
    }

    # -EmptyForSystems: a scope with no rows is still reconciled, per system.
    It 'sends an empty full sync for a system named by -EmptyForSystems with no records' {
        Send-GroupedBySystem -Endpoint 'ingest/resource-relationships' `
            -Scope @{ relationshipType = 'GrantsAccessTo' } -Records @() -EmptyForSystems @(4, 9)
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 4 -and @($Body.records).Count -eq 0 }
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 9 -and @($Body.records).Count -eq 0 }
    }

    # The records are what matters where there are some: a seeded system must not
    # turn a real batch into an empty one, and a system with rows must not be sent
    # twice (once empty, once full) — either way round the file's own rows would be
    # reconciled away by the run that just loaded them.
    It 'sends each seeded system its own records when it has them, exactly once' {
        $records = @(
            @{ _systemId = 4; parentExternalId = 'p1'; childExternalId = 'c1' }
            @{ _systemId = 4; parentExternalId = 'p2'; childExternalId = 'c2' }
        )
        Send-GroupedBySystem -Endpoint 'ingest/resource-relationships' `
            -Scope @{ relationshipType = 'Contains' } -Records $records -EmptyForSystems @(4, 9)
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 4 }
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 4 -and @($Body.records).Count -eq 2 }
        Should -Invoke Invoke-IngestAPI -Exactly 1 -ParameterFilter { $Body.systemId -eq 9 -and @($Body.records).Count -eq 0 }
    }

    It 'sends nothing at all when -EmptyForSystems is empty and there are no records' {
        Send-GroupedBySystem -Endpoint 'ingest/resource-relationships' `
            -Scope @{ relationshipType = 'GrantsAccessTo' } -Records @()
        Should -Invoke Invoke-IngestAPI -Exactly 0
    }
}

Describe 'Get-CsvColIndex' {
    It 'returns the column index when the column is present' {
        Get-CsvColIndex @{ 'ExternalId' = 0; 'DisplayName' = 2 } 'DisplayName' | Should -Be 2
    }
    It 'returns -1 when the column is absent' {
        Get-CsvColIndex @{ 'ExternalId' = 0 } 'Missing' | Should -Be -1
    }
}

Describe 'Get-CsvDedupedBatch' {
    It 'dedups records that share an externalId, keeping one per key' {
        $batch = [System.Collections.Generic.List[object]]::new()
        $batch.Add(@{ externalId = 'a'; v = 1 }); $batch.Add(@{ externalId = 'b'; v = 2 }); $batch.Add(@{ externalId = 'a'; v = 3 })
        $out = Get-CsvDedupedBatch -Batch $batch
        $out.Count | Should -Be 2
    }
    It 'returns the batch unchanged when there are no duplicates' {
        $batch = [System.Collections.Generic.List[object]]::new()
        $batch.Add(@{ externalId = 'a' }); $batch.Add(@{ externalId = 'b' })
        $out = Get-CsvDedupedBatch -Batch $batch
        $out.Count | Should -Be 2
    }
    It 'falls back to a composite key for keyless (relationship-style) rows' {
        $batch = [System.Collections.Generic.List[object]]::new()
        $batch.Add(@{ parentExternalId = 'p'; childExternalId = 'c' })
        $batch.Add(@{ parentExternalId = 'p'; childExternalId = 'c' })   # duplicate composite
        $batch.Add(@{ parentExternalId = 'p'; childExternalId = 'd' })
        $out = Get-CsvDedupedBatch -Batch $batch
        $out.Count | Should -Be 2
    }
}
