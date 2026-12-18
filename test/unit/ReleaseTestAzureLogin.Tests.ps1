#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    The Azure release test keeps a valid login through deployments that outlast one.

.DESCRIPTION
    Run 49652340923: five main.json deployments succeeded after 55 minutes, and
    all five variants failed, because az could not renew its token (the GitHub
    OIDC assertion azure/login signed in with is valid for five minutes), and
    for the same reason none of them deleted its resource group. Checked here:

      1. Invoke-Az signs in again, with a new OIDC token, on a process's first
         call and whenever the login is older than the limit, and only in a job
         that can (a workstation keeps its own login);
      2. a deployment is started without waiting and then polled, so every poll
         is a new az call that gets the renewed login;
      3. a failed deployment is thrown in the shape Test-SkuNotAvailable reads,
         so the region fallback still works.

.USAGE
    Invoke-Pester -Path test/unit/ReleaseTestAzureLogin.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:Root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    . (Join-Path $script:Root 'tools/release/ReleaseTest.Functions.ps1')
    . (Join-Path $script:Root 'tools/release/ReleaseTest.Azure.ps1')
    $script:Group = 'ia-reltest-49652340923-1-v6-2-0-beta-5-main'
    $script:EnvNames = 'ACTIONS_ID_TOKEN_REQUEST_URL', 'AZURE_CLIENT_ID', 'AZURE_TENANT_ID', 'AZURE_SUBSCRIPTION_ID'

    function Set-JobEnv([hashtable] $Override = @{}) {
        $values = @{
            ACTIONS_ID_TOKEN_REQUEST_URL = 'https://token.example/oidc?x=1'
            AZURE_CLIENT_ID              = 'client-1'
            AZURE_TENANT_ID              = 'tenant-1'
            AZURE_SUBSCRIPTION_ID        = 'sub-1'
        }
        foreach ($k in $Override.Keys) { $values[$k] = $Override[$k] }
        foreach ($k in $values.Keys) { [Environment]::SetEnvironmentVariable($k, $values[$k]) }
    }
    function New-Deployment([string] $State, $ErrorBody = $null, $Outputs = $null) {
        [pscustomobject]@{ properties = [pscustomobject]@{ provisioningState = $State; error = $ErrorBody; outputs = $Outputs } }
    }
}

Describe 'Azure login renewal' {
    BeforeEach {
        $script:Saved = @{}
        foreach ($n in $script:EnvNames) { $script:Saved[$n] = [Environment]::GetEnvironmentVariable($n) }
        Set-JobEnv
        $script:AzLoginAt = $null
        $script:Calls = [System.Collections.Generic.List[string]]::new()
        $script:Tokens = 0
        Mock Get-GitHubOidcToken { $script:Tokens++; "jwt-$($script:Tokens)" }
        Mock Invoke-AzCommand { $script:Calls.Add($Arguments -join ' '); 'az-result' }
        Mock Write-Host {}
        $script:T0 = [datetime]'2026-12-15T21:44:00Z'
    }
    AfterEach {
        foreach ($n in $script:EnvNames) { [Environment]::SetEnvironmentVariable($n, $script:Saved[$n]) }
        $script:AzLoginAt = $null
    }

    Context 'Test-AzLoginRenewable' {
        It 'is true with the OIDC endpoint, the client and the tenant' { Test-AzLoginRenewable | Should -BeTrue }
        It 'does not need a subscription' {
            Set-JobEnv @{ AZURE_SUBSCRIPTION_ID = $null }
            Test-AzLoginRenewable | Should -BeTrue
        }
        It 'is false without <_>' -ForEach 'ACTIONS_ID_TOKEN_REQUEST_URL', 'AZURE_CLIENT_ID', 'AZURE_TENANT_ID' {
            Set-JobEnv @{ $_ = $null }
            Test-AzLoginRenewable | Should -BeFalse
        }
    }

    Context 'Invoke-Az' {
        It 'signs in with a new OIDC token and selects the subscription before the first command, and returns the command''s result' {
            Invoke-Az group list --tag x | Should -Be 'az-result'
            @($script:Calls) | Should -Be @(
                'login --service-principal --username client-1 --tenant tenant-1 --federated-token jwt-1 --allow-no-subscriptions'
                'account set --subscription sub-1'
                'group list --tag x'
            )
        }
        It 'does not sign in again for the next command' {
            Invoke-Az group list | Out-Null
            Invoke-Az group exists --name $script:Group | Out-Null
            @($script:Calls | Where-Object { $_ -like 'login *' }).Count | Should -Be 1
            $script:Calls[-1] | Should -Be "group exists --name $($script:Group)"
            $script:Tokens | Should -Be 1
        }
        It 'leaves the login alone where it cannot renew it (a workstation)' {
            Set-JobEnv @{ ACTIONS_ID_TOKEN_REQUEST_URL = $null }
            Invoke-Az group list | Should -Be 'az-result'
            @($script:Calls) | Should -Be @('group list')
            $script:Tokens | Should -Be 0
        }
        It 'does not run the command when the sign-in fails, and tries again on the next call' {
            Mock Invoke-AzCommand { throw 'az login failed: AADSTS70021' } -ParameterFilter { $Arguments[0] -eq 'login' }
            { Invoke-Az group list } | Should -Throw '*AADSTS70021*'
            @($script:Calls) | Should -BeNullOrEmpty
            $script:AzLoginAt | Should -BeNullOrEmpty
            { Invoke-Az group list } | Should -Throw '*AADSTS70021*'
            $script:Tokens | Should -Be 2
        }
    }

    Context 'Update-AzLogin' {
        It 'keeps a login younger than the limit and renews one that reached it' {
            $script:AzLoginMaxAgeMinutes | Should -Be 30
            Update-AzLogin -Now $script:T0
            Update-AzLogin -Now $script:T0.AddMinutes(29).AddSeconds(59)
            $script:Tokens | Should -Be 1
            Update-AzLogin -Now $script:T0.AddMinutes(30)
            $script:Tokens | Should -Be 2
            $script:Calls[-2] | Should -Be 'login --service-principal --username client-1 --tenant tenant-1 --federated-token jwt-2 --allow-no-subscriptions'
            # The limit counts from the renewal, not from the first login.
            Update-AzLogin -Now $script:T0.AddMinutes(59)
            $script:Tokens | Should -Be 2
            Update-AzLogin -Now $script:T0.AddMinutes(60)
            $script:Tokens | Should -Be 3
        }
        It 'covers two 55-minute deployments in a row: a login is never older than the limit' {
            # One poll every 30 seconds for 110 minutes, as an upgrade variant does.
            for ($s = 0; $s -le 110 * 60; $s += 30) { Update-AzLogin -Now $script:T0.AddSeconds($s) }
            $script:Tokens | Should -Be 4   # at 0, 30, 60 and 90 minutes
        }
        It 'masks the OIDC token in the job log' {
            Update-AzLogin -Now $script:T0
            Should -Invoke Write-Host -Times 1 -Exactly -ParameterFilter { $Object -eq '::add-mask::jwt-1' }
        }
        It 'skips the subscription when the job names none' {
            Set-JobEnv @{ AZURE_SUBSCRIPTION_ID = $null }
            Update-AzLogin -Now $script:T0
            @($script:Calls).Count | Should -Be 1
            $script:Calls[0] | Should -BeLike 'login *'
        }
        It 'does nothing under -WhatIf' {
            Update-AzLogin -Now $script:T0 -WhatIf
            @($script:Calls) | Should -BeNullOrEmpty
            $script:Tokens | Should -Be 0
            $script:AzLoginAt | Should -BeNullOrEmpty
        }
    }
}

Describe 'Invoke-AzCommand' {
    BeforeAll {
        # Stands in for the az executable: records its arguments, prints
        # $script:AzOut and sets the exit code.
        function az { $script:AzArgs = $args; $global:LASTEXITCODE = $script:AzExit; $script:AzOut }
    }
    BeforeEach { $script:AzArgs = $null; $script:AzExit = 0; $script:AzOut = '{"name":"g1","count":2}' }

    It 'adds the output flags and parses the JSON' {
        $r = Invoke-AzCommand group show --name g1
        ($script:AzArgs -join ' ') | Should -Be 'group show --name g1 --only-show-errors -o json'
        $r.name | Should -Be 'g1'
        $r.count | Should -Be 2
    }
    It 'returns nothing for empty output' {
        $script:AzOut = '  '
        Invoke-AzCommand group delete --name g1 | Should -BeNullOrEmpty
    }
    It 'throws az''s own output, named after the command, on a non-zero exit' {
        $script:AzExit = 1
        $script:AzOut = 'ERROR: AADSTS700024: Client assertion is not within its valid time range.'
        { Invoke-AzCommand deployment group create --name n } | Should -Throw "az deployment group failed:*AADSTS700024*"
    }
}

Describe 'Wait-ReleaseTestDeployment' {
    BeforeAll {
        # What a failed deployment carries in properties.error: the code four
        # levels down, as in run 44172793802.
        $script:SkuErrorBody = '{"code":"DeploymentFailed","message":"At least one resource deployment operation failed.","details":[{"code":"ResourceDeploymentFailure","details":[{"code":"DeploymentFailed","details":[{"code":"ResourceDeploymentFailure","details":[{"code":"SkuNotAvailable","message":"Specified SKU is not supported in this region."}]}]}]}]}' | ConvertFrom-Json
        $script:OtherErrorBody = '{"code":"DeploymentFailed","details":[{"code":"InvalidTemplateDeployment","message":"not SkuNotAvailable"}]}' | ConvertFrom-Json
    }
    BeforeEach {
        $script:States = [System.Collections.Generic.Queue[object]]::new()
        $script:Shows = [System.Collections.Generic.List[string]]::new()
        Mock Invoke-Az { $script:Shows.Add($Arguments -join ' '); $script:States.Dequeue() }
        Mock Start-Sleep {}
    }

    It 'polls until the deployment succeeded and returns it' {
        'Accepted', 'Running' | ForEach-Object { $script:States.Enqueue((New-Deployment $_)) }
        $script:States.Enqueue((New-Deployment 'Succeeded' -Outputs ([pscustomobject]@{ appHostname = 'x' })))
        $d = Wait-ReleaseTestDeployment -Group $script:Group -Name fresh-main -PollSeconds 7
        $d.properties.outputs.appHostname | Should -Be 'x'
        @($script:Shows) | Should -Be (@("deployment group show --resource-group $($script:Group) --name fresh-main") * 3)
        Should -Invoke Start-Sleep -Times 2 -Exactly -ParameterFilter { $Seconds -eq 7 }
    }
    It 'waits 30 seconds between polls by default' {
        $script:States.Enqueue((New-Deployment 'Running'))
        $script:States.Enqueue((New-Deployment 'Succeeded'))
        Wait-ReleaseTestDeployment -Group $script:Group -Name n | Out-Null
        Should -Invoke Start-Sleep -Times 1 -Exactly -ParameterFilter { $Seconds -eq 30 }
    }
    It 'returns at once, without waiting, when it already succeeded' {
        $script:States.Enqueue((New-Deployment 'Succeeded'))
        Wait-ReleaseTestDeployment -Group $script:Group -Name n | Out-Null
        Should -Invoke Start-Sleep -Times 0 -Exactly
    }
    It 'throws a failed deployment''s error so that the region fallback recognises SkuNotAvailable' {
        $script:States.Enqueue((New-Deployment 'Running'))
        $script:States.Enqueue((New-Deployment 'Failed' -ErrorBody $script:SkuErrorBody))
        $message = try { Wait-ReleaseTestDeployment -Group $script:Group -Name n; 'no throw' } catch { "$_" }
        $message | Should -BeLike 'az deployment group failed:*"status":"Failed"*SkuNotAvailable*'
        Test-SkuNotAvailable $message | Should -BeTrue
        $script:Shows.Count | Should -Be 2
    }
    It 'throws another failure without making it look like SkuNotAvailable' {
        $script:States.Enqueue((New-Deployment 'Failed' -ErrorBody $script:OtherErrorBody))
        $message = try { Wait-ReleaseTestDeployment -Group $script:Group -Name n; 'no throw' } catch { "$_" }
        $message | Should -BeLike 'az deployment group failed:*InvalidTemplateDeployment*'
        Test-SkuNotAvailable $message | Should -BeFalse
    }
    It 'throws when the deployment was canceled' {
        $script:States.Enqueue((New-Deployment 'Canceled'))
        { Wait-ReleaseTestDeployment -Group $script:Group -Name n } | Should -Throw '*"status":"Canceled"*'
        Should -Invoke Start-Sleep -Times 0 -Exactly
    }
    It 'refuses a foreign group before calling az' {
        { Wait-ReleaseTestDeployment -Group 'HRSystem' -Name n } | Should -Throw '*Refusing to touch resource group*'
        $script:Shows.Count | Should -Be 0
    }
}

Describe 'Invoke-ReleaseTestDeployment' {
    BeforeEach {
        $script:Order = [System.Collections.Generic.List[string]]::new()
        Mock Invoke-Az { $script:Order.Add($Arguments -join ' ') }
        Mock Wait-ReleaseTestDeployment {
            $script:Order.Add("wait $Group $Name")
            New-Deployment 'Succeeded' -Outputs ([pscustomobject]@{ appHostname = [pscustomobject]@{ value = 'app.example' } })
        }
    }

    It 'starts the deployment without waiting, then polls it, and returns its outputs' {
        $outputs = Invoke-ReleaseTestDeployment -Group $script:Group -TemplateFile 't/main.json' -ParametersJson '{"parameters":{}}' -Name 'fresh-main'
        $outputs.appHostname.value | Should -Be 'app.example'
        $script:Order.Count | Should -Be 2
        $script:Order[0] | Should -BeLike "deployment group create --resource-group $($script:Group) --name fresh-main --template-file t/main.json --parameters @*fresh-main.parameters.json --no-wait"
        $script:Order[1] | Should -Be "wait $($script:Group) fresh-main"
    }
    It 'does not poll when the deployment could not be started' {
        Mock Invoke-Az { throw 'az deployment group failed: InvalidTemplate' }
        { Invoke-ReleaseTestDeployment -Group $script:Group -TemplateFile x -ParametersJson '{}' -Name n } | Should -Throw '*InvalidTemplate*'
        Should -Invoke Wait-ReleaseTestDeployment -Times 0 -Exactly
    }
}
