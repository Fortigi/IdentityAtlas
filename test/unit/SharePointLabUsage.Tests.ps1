#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester tests for the pure part of the SharePoint usage simulator
    (tools/crawlers/sharepoint/dev/SharePointLabUsage.Functions.ps1): which actions a day
    holds, what makes a usage plan invalid, and that the shipped plan fits the lab plan.
#>

BeforeAll {
    $script:dev = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'tools' 'crawlers' 'sharepoint' 'dev'
    . (Join-Path $script:dev 'SharePointLabUsage.Functions.ps1')

    $script:lab = [pscustomobject]@{ sites = @(
            [pscustomobject]@{ url = '/sites/a'; lists = @([pscustomobject]@{ title = 'Docs' }, [pscustomobject]@{ title = "Q'A" }) },
            [pscustomobject]@{ url = '/sites/quiet'; lists = @([pscustomobject]@{ title = 'Old' }) }
        )
    }
    function script:New-Action([string]$Do, [string]$Site, [string]$List, $Chance = 1, $Count) {
        $a = [ordered]@{ do = $Do; site = $Site }
        if ($List) { $a.list = $List }
        if ($null -ne $Chance) { $a.chance = $Chance }
        if ($Count) { $a.count = $Count }
        [pscustomobject]$a
    }
    function script:New-Plan($Personas, $Everyone = @(), $Idle = @()) {
        [pscustomobject]@{ personas = @($Personas); everyone = [pscustomobject]@{ actions = @($Everyone) }; idle = @($Idle) }
    }
    function script:New-Persona([string]$Upn, $Actions = @()) { [pscustomobject]@{ upn = $Upn; actions = @($Actions) } }
}

Describe 'Get-LabUsageRoll' {
    It 'is the same for the same day, persona and action' {
        (Get-LabUsageRoll -Date '2026-12-15' -Upn 'a@lab' -ActionKey 'read|/sites/a|Docs') |
            Should -Be (Get-LabUsageRoll -Date '2026-12-15' -Upn 'a@lab' -ActionKey 'read|/sites/a|Docs')
    }
    It 'does not depend on the case of the UPN' {
        (Get-LabUsageRoll -Date '2026-12-15' -Upn 'A@LAB' -ActionKey 'k') | Should -Be (Get-LabUsageRoll -Date '2026-12-15' -Upn 'a@lab' -ActionKey 'k')
    }
    It 'differs by day, by persona and by action' {
        $base = Get-LabUsageRoll -Date '2026-12-15' -Upn 'a@lab' -ActionKey 'k'
        (Get-LabUsageRoll -Date '2026-12-16' -Upn 'a@lab' -ActionKey 'k') | Should -Not -Be $base
        (Get-LabUsageRoll -Date '2026-12-15' -Upn 'b@lab' -ActionKey 'k') | Should -Not -Be $base
        (Get-LabUsageRoll -Date '2026-12-15' -Upn 'a@lab' -ActionKey 'k2') | Should -Not -Be $base
    }
    It 'stays in [0, 1) and spreads over it' {
        $rolls = 1..400 | ForEach-Object { Get-LabUsageRoll -Date "day-$_" -Upn 'a@lab' -ActionKey 'k' }
        ($rolls | Measure-Object -Minimum).Minimum | Should -BeGreaterOrEqual 0
        ($rolls | Measure-Object -Maximum).Maximum | Should -BeLessThan 1
        $below = @($rolls | Where-Object { $_ -lt 0.25 }).Count
        $below | Should -BeGreaterThan 60      # 100 expected
        $below | Should -BeLessThan 140
    }
}

Describe 'Get-LabUsageActions' {
    It 'keeps an action with chance 1 and gives it count 1 by default' {
        $got = @(Get-LabUsageActions -Plan (New-Plan (New-Persona 'a@lab' (New-Action read /sites/a Docs))) -Date '2026-12-15')
        $got.Count | Should -Be 1
        $got[0].upn | Should -Be 'a@lab'
        $got[0].do | Should -Be 'read'
        $got[0].site | Should -Be '/sites/a'
        $got[0].list | Should -Be 'Docs'
        $got[0].count | Should -Be 1
    }
    It 'treats a missing chance as every run' {
        @(Get-LabUsageActions -Plan (New-Plan (New-Persona 'a@lab' (New-Action read /sites/a Docs $null))) -Date '2026-12-15').Count | Should -Be 1
    }
    It 'carries the count of the action' {
        @(Get-LabUsageActions -Plan (New-Plan (New-Persona 'a@lab' (New-Action read /sites/a Docs 1 3))) -Date '2026-12-15')[0].count | Should -Be 3
    }
    It 'keeps an action only on the days its roll is below its chance' {
        $plan = New-Plan (New-Persona 'a@lab' (New-Action read /sites/a Docs 0.5))
        foreach ($day in 1..40 | ForEach-Object { "2026-01-{0:d2}" -f $_ }) {
            $expected = (Get-LabUsageRoll -Date $day -Upn 'a@lab' -ActionKey 'read|/sites/a|Docs') -lt 0.5
            (@(Get-LabUsageActions -Plan $plan -Date $day).Count -eq 1) | Should -Be $expected -Because $day
        }
    }
    It 'gives every persona the shared actions, rolled per persona' {
        $plan = New-Plan @((New-Persona 'a@lab'), (New-Persona 'b@lab')) -Everyone (New-Action comment /sites/a $null 1)
        $got = @(Get-LabUsageActions -Plan $plan -Date '2026-12-15')
        @($got.upn) | Should -Be @('a@lab', 'b@lab')
        @($got.do | Select-Object -Unique) | Should -Be @('comment')
    }
    It 'returns only the personas asked for' {
        $plan = New-Plan @((New-Persona 'a@lab' (New-Action read /sites/a Docs)), (New-Persona 'b@lab' (New-Action read /sites/a Docs)))
        @(Get-LabUsageActions -Plan $plan -Date '2026-12-15' -Only 'b@lab').upn | Should -Be @('b@lab')
    }
    It 'does not reshuffle a day when the actions are reordered' {
        $one = New-Action read /sites/a Docs 0.5
        $two = New-Action edit /sites/a Docs 0.5
        $forward = Get-LabUsageActions -Plan (New-Plan (New-Persona 'a@lab' @($one, $two))) -Date '2026-12-15' | ForEach-Object do | Sort-Object
        $backward = Get-LabUsageActions -Plan (New-Plan (New-Persona 'a@lab' @($two, $one))) -Date '2026-12-15' | ForEach-Object do | Sort-Object
        @($forward) | Should -Be @($backward)
    }
}

Describe 'Test-LabUsagePlan' {
    It 'accepts a plan that fits' {
        $plan = New-Plan (New-Persona 'a@lab' @((New-Action read /sites/a Docs 0.5), (New-Action post /sites/a $null 1))) -Idle ([pscustomobject]@{ what = '/sites/quiet' })
        @(Test-LabUsagePlan -Plan $plan -LabPlan $script:lab).Count | Should -Be 0
    }
    It 'reports <Name>' -ForEach @(
        @{ Name = 'an unknown action'; Action = { New-Action delete /sites/a Docs }; Like = "*unknown action 'delete'*" }
        @{ Name = 'a site the lab does not have'; Action = { New-Action read /sites/nope Docs }; Like = '*no such site*' }
        @{ Name = 'a list the site does not have'; Action = { New-Action edit /sites/a Missing }; Like = "*no list 'Missing'*" }
        @{ Name = 'a file action without a list'; Action = { New-Action create /sites/a $null }; Like = "*no list ''*" }
        @{ Name = 'a list on a post'; Action = { New-Action post /sites/a Docs }; Like = "*'post' takes no list*" }
        @{ Name = 'a chance of zero'; Action = { New-Action read /sites/a Docs 0 }; Like = '*chance must be*' }
        @{ Name = 'a chance above one'; Action = { New-Action read /sites/a Docs 1.01 }; Like = '*chance must be*' }
        @{ Name = 'an action on an idle site'; Action = { New-Action read /sites/quiet Old }; Like = '*listed as idle*' }
    ) {
        $plan = New-Plan (New-Persona 'a@lab' (& $Action)) -Idle ([pscustomobject]@{ what = '/sites/quiet' })
        $errors = @(Test-LabUsagePlan -Plan $plan -LabPlan $script:lab)
        $errors.Count | Should -Be 1
        $errors[0] | Should -BeLike $Like
        $errors[0] | Should -BeLike 'a@lab *'
    }
    It 'accepts a chance of exactly one' {
        @(Test-LabUsagePlan -Plan (New-Plan (New-Persona 'a@lab' (New-Action read /sites/a Docs 1))) -LabPlan $script:lab).Count | Should -Be 0
    }
    It 'reports an idle persona that has actions, and not one that has none' {
        $idle = [pscustomobject]@{ what = 'a@lab' }
        @(Test-LabUsagePlan -Plan (New-Plan (New-Persona 'a@lab' (New-Action read /sites/a Docs)) -Idle $idle) -LabPlan $script:lab) | Should -Be @('a@lab is idle but has actions')
        @(Test-LabUsagePlan -Plan (New-Plan (New-Persona 'a@lab') -Idle $idle) -LabPlan $script:lab).Count | Should -Be 0
    }
    It 'reports a persona listed twice' {
        @(Test-LabUsagePlan -Plan (New-Plan @((New-Persona 'a@lab'), (New-Persona 'a@lab'))) -LabPlan $script:lab) | Should -Be @('a@lab is listed twice')
    }
    It 'checks the shared actions too' {
        $errors = @(Test-LabUsagePlan -Plan (New-Plan (New-Persona 'a@lab') -Everyone (New-Action read /sites/quiet Old) -Idle ([pscustomobject]@{ what = '/sites/quiet' })) -LabPlan $script:lab)
        $errors | Should -Be @('everyone read /sites/quiet: the site is listed as idle')
    }
}

Describe 'names and paths' {
    It 'takes the initials from the name part of the UPN' {
        Get-LabUsageInitials -Upn 'Tessa.Jacobs@iidemos.com' | Should -Be 'tj'
        Get-LabUsageInitials -Upn 'bob@iidemos.com' | Should -Be 'b'
    }
    It 'names a new file after the day, the list and the persona' {
        Get-LabUsageFileName -Date '2026-12-15' -Upn 'tessa.jacobs@iidemos.com' -List 'Invoices' | Should -Be '2026-12-15 Invoices note (tj).txt'
    }
    It 'appends to text files only' -ForEach @(
        @{ Name = 'a.txt'; Text = $true }, @{ Name = 'A.MD'; Text = $true }, @{ Name = 'x.csv'; Text = $true }
        @{ Name = 'a.docx'; Text = $false }, @{ Name = 'a.pdf'; Text = $false }, @{ Name = 'txt'; Text = $false }
    ) {
        Test-LabUsageTextFile -Name $Name | Should -Be $Text
    }
    It 'doubles a quote and encodes the path for a REST literal' {
        ConvertTo-LabUsagePathLiteral -Path "/sites/a/Q'A/x y.txt" | Should -Be '%2Fsites%2Fa%2FQ%27%27A%2Fx%20y.txt'
    }
}

Describe 'the shipped usage plan' {
    BeforeAll {
        $script:usagePlan = Get-Content -LiteralPath (Join-Path $script:dev 'lab-usage-plan.json') -Raw | ConvertFrom-Json
        $script:labPlan = Get-Content -LiteralPath (Join-Path $script:dev 'lab-plan.json') -Raw | ConvertFrom-Json
    }
    It 'fits lab-plan.json' {
        @(Test-LabUsagePlan -Plan $script:usagePlan -LabPlan $script:labPlan) | Should -Be @()
    }
    It 'says for every persona what it is for and what to expect' {
        foreach ($p in $script:usagePlan.personas) {
            $p.story | Should -Not -BeNullOrEmpty -Because $p.upn
            $p.expect | Should -Not -BeNullOrEmpty -Because $p.upn
        }
    }
}
