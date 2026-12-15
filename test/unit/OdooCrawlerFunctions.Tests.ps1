#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/odoo/OdooCrawler.Functions.ps1: the JSON-2
    client, paging, config resolution and the ingest adapter.

.DESCRIPTION
    The HTTP boundary (Invoke-RestMethod) and the SSRF guard (Assert-FGPublicUrl,
    which resolves DNS) are mocked; every test asserts on what was SENT — the URI,
    the headers, the JSON body, the offsets of successive pages — not merely that a
    call happened.

.USAGE
    Invoke-Pester -Path test/unit/OdooCrawlerFunctions.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:odooDir  = Join-Path $script:repoRoot 'tools' 'crawlers' 'odoo'
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:odooDir 'OdooCrawler.Functions.ps1')

    function Connect-TestSession {
        param([string]$Database = '')
        Mock -CommandName Assert-FGPublicUrl -MockWith { }
        Connect-OdooAPI -BaseUrl 'https://hr.example.com/odoo/employees' -ApiKey ' key-123 ' -Database $Database 6>$null
    }

    # An HTTP error the way Invoke-RestMethod throws it: an exception carrying a
    # Response whose StatusCode.value__ is the status.
    function New-HttpError {
        param([int]$Status)
        $ex = [System.Exception]::new("HTTP $Status")
        $ex | Add-Member -NotePropertyName Response -NotePropertyValue ([pscustomobject]@{ StatusCode = [pscustomobject]@{ value__ = $Status } }) -Force
        return $ex
    }
}

Describe 'Get-OdooBaseUrl' {
    It 'strips trailing slashes and a pasted UI path' {
        Get-OdooBaseUrl -BaseUrl 'https://hr.example.com/' | Should -Be 'https://hr.example.com'
        Get-OdooBaseUrl -BaseUrl 'https://hr.example.com/odoo/employees?view_type=list' | Should -Be 'https://hr.example.com'
        Get-OdooBaseUrl -BaseUrl 'https://hr.example.com/web#action=1' | Should -Be 'https://hr.example.com'
    }

    It 'keeps a path that is not an Odoo UI path (Odoo behind a reverse-proxy prefix)' {
        Get-OdooBaseUrl -BaseUrl 'https://proxy.example.com/hr/' | Should -Be 'https://proxy.example.com/hr'
    }
}

Describe 'Connect-OdooAPI / Get-OdooHeaders' {
    It 'stores a bearer header with the trimmed key, and no database header by default' {
        Connect-TestSession
        $script:OdooSession.BaseUrl | Should -Be 'https://hr.example.com'
        $h = Get-OdooHeaders
        $h.Authorization | Should -Be 'bearer key-123'
        $h.ContainsKey('X-Odoo-Database') | Should -BeFalse
    }

    It 'names the database in X-Odoo-Database when one is configured' {
        Connect-TestSession -Database 'iidemos'
        (Get-OdooHeaders)['X-Odoo-Database'] | Should -Be 'iidemos'
    }

    It 'refuses an empty API key' {
        Mock -CommandName Assert-FGPublicUrl -MockWith { }
        { Connect-OdooAPI -BaseUrl 'https://hr.example.com' -ApiKey '   ' } | Should -Throw '*apiKey is required*'
    }

    It 'passes the network opt-ins to the URL guard' {
        Mock -CommandName Assert-FGPublicUrl -MockWith { }
        Connect-OdooAPI -BaseUrl 'https://10.0.0.5' -ApiKey 'k' -AllowPrivateNetwork 6>$null
        Should -Invoke Assert-FGPublicUrl -Times 1 -Exactly -ParameterFilter { $AllowPrivateNetwork -eq $true -and -not $AllowInsecureHttp }
    }

    It 'throws when used before connecting' {
        $script:OdooSession = $null
        { Get-OdooHeaders } | Should -Throw '*not connected*'
    }
}

Describe 'Invoke-OdooRequest' {
    BeforeEach { Connect-TestSession }

    It 'POSTs the keyword arguments as JSON to /json/2/<model>/<method>' {
        Mock -CommandName Invoke-RestMethod -MockWith { @(@{ id = 1 }) }
        Invoke-OdooRequest -Model 'hr.employee' -Method 'search_read' -Body @{ limit = 5; fields = @('id') } | Out-Null
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly -ParameterFilter {
            $Uri -eq 'https://hr.example.com/json/2/hr.employee/search_read' -and $Method -eq 'Post' -and
            ($Body | ConvertFrom-Json).limit -eq 5 -and $Headers.Authorization -eq 'bearer key-123'
        }
    }

    It 'retries a transient failure and returns the later success' {
        $script:calls = 0
        Mock -CommandName Start-Sleep -MockWith { }
        Mock -CommandName Invoke-RestMethod -MockWith {
            $script:calls++
            if ($script:calls -lt 3) { throw (New-HttpError -Status 503) }
            'ok'
        }
        Invoke-OdooRequest -Model 'hr.department' -Method 'search_read' 6>$null | Should -Be 'ok'
        $script:calls | Should -Be 3
        Should -Invoke Start-Sleep -Times 2 -Exactly
    }

    It 'gives up after the retry budget on a transient failure' {
        Mock -CommandName Start-Sleep -MockWith { }
        Mock -CommandName Invoke-RestMethod -MockWith { throw (New-HttpError -Status 429) }
        { Invoke-OdooRequest -Model 'hr.employee' -Method 'search_read' -MaxRetries 2 6>$null } | Should -Throw '*HTTP 429*'
        Should -Invoke Invoke-RestMethod -Times 3 -Exactly
    }

    It 'fails at once on a non-transient status, naming model.method but never the key' {
        Mock -CommandName Start-Sleep -MockWith { }
        Mock -CommandName Invoke-RestMethod -MockWith { throw (New-HttpError -Status 401) }
        $err = $null
        try { Invoke-OdooRequest -Model 'hr.employee' -Method 'fields_get' } catch { $err = $_.Exception.Message }
        $err | Should -BeLike '*HTTP 401*hr.employee.fields_get*'
        $err | Should -Not -BeLike '*key-123*'
        Should -Invoke Start-Sleep -Times 0 -Exactly
    }
}

Describe 'Get-OdooPageState' {
    It 'continues after a full page and stops after a short or empty one' {
        (Get-OdooPageState -Rows @(1, 2, 3) -Offset 6 -PageSize 3).nextOffset | Should -Be 9
        (Get-OdooPageState -Rows @(1, 2) -Offset 6 -PageSize 3).nextOffset | Should -Be -1
        $empty = Get-OdooPageState -Rows @() -Offset 0 -PageSize 3
        $empty.nextOffset | Should -Be -1
        @($empty.items).Count | Should -Be 0
    }
}

Describe 'Get-OdooRecords' {
    It 'walks the pages in id order until a short page, and asks for archived rows only when told to' {
        $script:bodies = [System.Collections.Generic.List[object]]::new()
        Mock -CommandName Invoke-OdooRequest -MockWith {
            $script:bodies.Add($Body)
            if ($Body.offset -eq 0) { @(@{ id = 1 }, @{ id = 2 }) } else { @(@{ id = 3 }) }
        }
        $rows = Get-OdooRecords -Model 'hr.employee' -Fields @('id') -PageSize 2 -IncludeArchived
        $rows.Count | Should -Be 3
        $script:bodies.offset | Should -Be @(0, 2)
        $script:bodies[0].order | Should -Be 'id'
        $script:bodies[0].context.active_test | Should -BeFalse

        $script:bodies.Clear()
        Get-OdooRecords -Model 'hr.department' -Fields @('id') -PageSize 2 | Out-Null
        $script:bodies[0].ContainsKey('context') | Should -BeFalse
    }
}

Describe 'ConvertFrom-OdooConfigMap' {
    It 'defaults everything on, a 500-row page, the barcode field and a full sync' {
        $c = ConvertFrom-OdooConfigMap -Raw @{ baseUrl = 'https://x' }
        $c.sync.employees | Should -BeTrue
        $c.sync.formerEmployees | Should -BeTrue
        $c.sync.employmentHistory | Should -BeTrue
        $c.versionManagerField | Should -Be 'x_manager_id'
        $c.sync.departments | Should -BeTrue
        $c.pageSize | Should -Be 500
        $c.employeeIdField | Should -Be 'barcode'
        $c.requestedMode | Should -Be 'full'
    }

    It 'honours explicit toggles, field, page size and requested mode, and repairs a non-positive page size' {
        $c = ConvertFrom-OdooConfigMap -Raw @{ selectedObjects = @{ formerEmployees = $false }; employeeIdField = 'identification_id'; pageSize = 50; _syncMode = 'delta' }
        $c.sync.formerEmployees | Should -BeFalse
        $c.sync.employees | Should -BeTrue
        $c.employeeIdField | Should -Be 'identification_id'
        $c.pageSize | Should -Be 50
        $c.requestedMode | Should -Be 'delta'
        (ConvertFrom-OdooConfigMap -Raw @{ pageSize = -3 }).pageSize | Should -Be 500
        (ConvertFrom-OdooConfigMap -Raw @{ selectedObjects = @{ employmentHistory = $false } }).sync.employmentHistory | Should -BeFalse
    }

    It 'takes the configured manager field on versions, trimmed; an empty one means there is none' {
        (ConvertFrom-OdooConfigMap -Raw @{ versionManagerField = ' x_studio_manager ' }).versionManagerField | Should -Be 'x_studio_manager'
        (ConvertFrom-OdooConfigMap -Raw @{ versionManagerField = '' }).versionManagerField | Should -Be ''
    }

    It 'names the system after the override, else the crawler, else Odoo' {
        (ConvertFrom-OdooConfigMap -Raw @{ systemName = 'HR' }).systemName | Should -Be 'HR'
        (ConvertFrom-OdooConfigMap -Raw @{ _configName = 'IIDemos HR' }).systemName | Should -Be 'IIDemos HR'
        (ConvertFrom-OdooConfigMap -Raw $null).systemName | Should -Be 'Odoo'
    }
}

Describe 'Resolve-OdooConfig' {
    It 'reads the dispatcher''s JSON file' {
        $path = Join-Path $TestDrive 'cfg.json'
        '{"baseUrl":"https://x","pageSize":25}' | Set-Content -Path $path
        (Resolve-OdooConfig -ConfigPath $path).pageSize | Should -Be 25
    }
}

Describe 'Send-OdooBatch' {
    It 'sends a full, deterministic-id batch namespaced on the system' {
        Mock -CommandName Invoke-CrawlerIngestBatch -MockWith { @{} }
        Send-OdooBatch -Endpoint 'ingest/identities' -SystemId 12 -Records @(@{ externalId = 'E1' })
        Should -Invoke Invoke-CrawlerIngestBatch -Times 1 -Exactly -ParameterFilter {
            $SyncMode -eq 'full' -and $IdGeneration -eq 'deterministic' -and $IdPrefix -eq 'odoo-sys12' -and $SystemId -eq 12 -and $Records.Count -eq 1
        }
    }

    It 'still sends an empty batch, so a full sync can reconcile rows the source dropped' {
        Mock -CommandName Invoke-CrawlerIngestBatch -MockWith { @{} }
        Send-OdooBatch -Endpoint 'ingest/context-members' -SystemId 12 -Records @()
        Should -Invoke Invoke-CrawlerIngestBatch -Times 1 -Exactly -ParameterFilter { -not $SkipWhenEmpty -and $Records.Count -eq 0 }
    }
}
