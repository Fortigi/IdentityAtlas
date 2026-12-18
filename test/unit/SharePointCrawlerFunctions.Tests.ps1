#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester tests for the SharePoint Online crawler's config, certificate login and
    request helpers (tools/crawlers/sharepoint/SharePointCrawler.Functions.ps1).
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:dir = Join-Path $script:repoRoot 'tools' 'crawlers' 'sharepoint'
    . (Join-Path $script:dir 'SharePointCrawler.Functions.ps1')
    $script:rsa = [System.Security.Cryptography.RSA]::Create(2048)
    $script:cert = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=lab', $script:rsa, 'SHA256', [System.Security.Cryptography.RSASignaturePadding]::Pkcs1).CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-1), [DateTimeOffset]::UtcNow.AddDays(1))
    $script:pem = $script:cert.ExportCertificatePem() + "`n" + $script:rsa.ExportPkcs8PrivateKeyPem()
    $script:tmp = Join-Path ([IO.Path]::GetTempPath()) "spo-cfg-$([guid]::NewGuid()).json"

    function script:ConvertFrom-B64Url([string]$s) {
        $p = $s.Replace('-', '+').Replace('_', '/')
        switch ($p.Length % 4) { 2 { $p += '==' } 3 { $p += '=' } }
        return [Convert]::FromBase64String($p)
    }
}

AfterAll { Remove-Item -LiteralPath $script:tmp -ErrorAction SilentlyContinue }

Describe 'Resolve-SpoTenantName' {
    It 'accepts the name, the host and a URL' {
        Resolve-SpoTenantName 'Contoso' | Should -Be 'contoso'
        Resolve-SpoTenantName 'https://contoso.sharepoint.com/sites/hr' | Should -Be 'contoso'
        Resolve-SpoTenantName 'contoso-admin.sharepoint.com' | Should -Be 'contoso'
    }

    It 'refuses anything else' {
        { Resolve-SpoTenantName 'not a tenant' } | Should -Throw '*Not a SharePoint tenant name*'
        { Resolve-SpoTenantName '' } | Should -Throw
    }
}

Describe 'Resolve-SpoConfig' {
    It 'applies the defaults' {
        @{ tenantId = 'ABC'; tenantName = 'contoso'; clientId = 'c'; certificate = 'x' } | ConvertTo-Json | Set-Content $script:tmp
        $s = Resolve-SpoConfig -ConfigPath $script:tmp
        $s.tenantId | Should -Be 'abc'
        $s.rootUrl | Should -Be 'https://contoso.sharepoint.com'
        $s.includeSubsites | Should -BeTrue
        $s.includeLists | Should -BeTrue
        $s.includeLimitedAccess | Should -BeFalse
        $s.maxSubsiteDepth | Should -Be 5
        $s.requestedMode | Should -Be 'full'
        $s.siteUrls.Count | Should -Be 0
    }

    It 'keeps explicit choices and normalises URL lists' {
        @{ tenantId = 't'; tenantName = 'c'; clientId = 'c'; certificate = 'x'; includeSubsites = $false; includeLists = $false; includeLimitedAccess = $true; maxSubsiteDepth = 2
           siteUrls = @('https://c.sharepoint.com/sites/HR/', ''); _syncMode = 'delta'; _configName = 'SPO' } | ConvertTo-Json | Set-Content $script:tmp
        $s = Resolve-SpoConfig -ConfigPath $script:tmp
        $s.includeSubsites | Should -BeFalse
        $s.includeLists | Should -BeFalse
        $s.includeLimitedAccess | Should -BeTrue
        $s.maxSubsiteDepth | Should -Be 2
        $s.siteUrls | Should -Be @('https://c.sharepoint.com/sites/hr')
        $s.requestedMode | Should -Be 'delta'
        $s.configName | Should -Be 'SPO'
    }

    It 'names the missing field' {
        @{ tenantId = 't'; tenantName = 'c'; clientId = 'c' } | ConvertTo-Json | Set-Content $script:tmp
        { Resolve-SpoConfig -ConfigPath $script:tmp } | Should -Throw "*missing 'certificate'*"
    }
}

Describe 'Import-SpoCertificate' {
    It 'loads PEM text holding the certificate and its key' {
        $c = Import-SpoCertificate -Certificate $script:pem
        $c.HasPrivateKey | Should -BeTrue
        $c.Thumbprint | Should -Be $script:cert.Thumbprint
    }

    It 'loads a base64 PFX with its password' {
        $pfx = [Convert]::ToBase64String($script:cert.Export('Pfx', 'pw'))
        $c = Import-SpoCertificate -Certificate $pfx -Password (ConvertTo-SpoSecret 'pw')
        $c.HasPrivateKey | Should -BeTrue
        $c.Thumbprint | Should -Be $script:cert.Thumbprint
    }

    It 'refuses a PFX opened with the wrong password' {
        $pfx = [Convert]::ToBase64String($script:cert.Export('Pfx', 'pw'))
        { Import-SpoCertificate -Certificate $pfx -Password (ConvertTo-SpoSecret 'not-pw') } | Should -Throw
    }

    It 'opens an encrypted PEM key with the password' {
        $pbe = [System.Security.Cryptography.PbeParameters]::new('Aes256Cbc', 'SHA256', 1000)
        $enc = $script:cert.ExportCertificatePem() + "`n" + $script:rsa.ExportEncryptedPkcs8PrivateKeyPem([char[]]'s3cret', $pbe)
        $c = Import-SpoCertificate -Certificate $enc -Password (ConvertTo-SpoSecret 's3cret')
        $c.HasPrivateKey | Should -BeTrue
        $c.Thumbprint | Should -Be $script:cert.Thumbprint
        { Import-SpoCertificate -Certificate $enc -Password (ConvertTo-SpoSecret 'wrong') } | Should -Throw
    }

    It 'refuses PEM without a private key' {
        { Import-SpoCertificate -Certificate $script:cert.ExportCertificatePem() } | Should -Throw '*PRIVATE KEY*'
    }

    It 'refuses a PFX without a private key' {
        $pub = [Convert]::ToBase64String([System.Security.Cryptography.X509Certificates.X509Certificate2]::new($script:cert.RawData).Export('Pfx', 'pw'))
        { Import-SpoCertificate -Certificate $pub -Password (ConvertTo-SpoSecret 'pw') } | Should -Throw '*no private key*'
    }
}

Describe 'ConvertTo-SpoSecret' {
    It 'carries the vaulted text, and no password becomes an empty secret' {
        [System.Net.NetworkCredential]::new('', (ConvertTo-SpoSecret 'pw')).Password | Should -Be 'pw'
        (ConvertTo-SpoSecret $null).Length | Should -Be 0
        (ConvertTo-SpoSecret '') | Should -BeOfType [securestring]
    }
}

Describe 'New-SpoClientAssertion' {
    It 'signs an RS256 JWT for the token endpoint that the certificate verifies' {
        $now = [DateTimeOffset]::FromUnixTimeSeconds(1800000000)
        $jwt = New-SpoClientAssertion -Certificate $script:cert -ClientId 'app-1' -TokenEndpoint 'https://login/x/token' -Now $now
        $h, $p, $s = $jwt.Split('.')
        $header = [Text.Encoding]::UTF8.GetString((ConvertFrom-B64Url $h)) | ConvertFrom-Json
        $claims = [Text.Encoding]::UTF8.GetString((ConvertFrom-B64Url $p)) | ConvertFrom-Json
        $header.alg | Should -Be 'RS256'
        (ConvertFrom-B64Url $header.x5t) | Should -Be $script:cert.GetCertHash()
        $claims.aud | Should -Be 'https://login/x/token'
        $claims.iss | Should -Be 'app-1'
        $claims.sub | Should -Be 'app-1'
        $claims.nbf | Should -Be 1800000000
        $claims.exp | Should -Be 1800000600
        $ok = $script:rsa.VerifyData([Text.Encoding]::UTF8.GetBytes("$h.$p"), (ConvertFrom-B64Url $s), 'SHA256', [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
        $ok | Should -BeTrue
    }
}

Describe 'Get-SpoAccessToken' {
    It 'asks once per resource and reuses the token until it nearly expires' {
        Mock Invoke-SpoHttp { [pscustomobject]@{ access_token = "tok-$($Form.scope)"; expires_in = 3600 } }
        $s = @{ tenantId = 'tid'; clientId = 'c'; certificate = $script:cert; tokens = @{} }
        Get-SpoAccessToken -Session $s -Resource 'https://c.sharepoint.com' | Should -Be 'tok-https://c.sharepoint.com/.default'
        Get-SpoAccessToken -Session $s -Resource 'https://c.sharepoint.com' | Out-Null
        Should -Invoke Invoke-SpoHttp -Times 1 -Exactly -ParameterFilter { $Uri -eq 'https://login.microsoftonline.com/tid/oauth2/v2.0/token' -and $Form.client_assertion_type -like '*jwt-bearer' -and $Form.grant_type -eq 'client_credentials' }
        $s.tokens['https://c.sharepoint.com'].expires = [DateTime]::UtcNow.AddMinutes(4)
        Get-SpoAccessToken -Session $s -Resource 'https://c.sharepoint.com' | Out-Null
        Should -Invoke Invoke-SpoHttp -Times 2 -Exactly
    }

    It 'fails with Entra ID''s reason and a fix, not a bare 400' {
        Mock Invoke-SpoHttp {
            $resp = [System.Net.Http.HttpResponseMessage]::new([System.Net.HttpStatusCode]400)
            $er = [System.Management.Automation.ErrorRecord]::new([Microsoft.PowerShell.Commands.HttpResponseException]::new('Response status code does not indicate success: 400 (Bad Request).', $resp), 'http', 'InvalidOperation', $null)
            $er.ErrorDetails = [System.Management.Automation.ErrorDetails]::new('{"error":"invalid_resource","error_description":"AADSTS500014: The service principal for resource is disabled.\r\nTrace ID: x"}')
            throw $er
        }
        $s = @{ tenantId = 'tid'; clientId = 'c'; certificate = $script:cert; tokens = @{} }
        { Get-SpoAccessToken -Session $s -Resource 'https://c.sharepoint.com' } | Should -Throw 'Sign-in for https://c.sharepoint.com failed: AADSTS500014: The service principal for resource is disabled. The tenant has no active SharePoint Online subscription*'
    }
}

Describe 'Get-SpoSignInError' {
    It 'names the certificate as the fix when the app does not know it' {
        Get-SpoSignInError -Resource 'r' -Detail '{"error_description":"AADSTS700027: Client assertion contains an invalid signature."}' -Fallback 'x' |
            Should -Be 'Sign-in for r failed: AADSTS700027: Client assertion contains an invalid signature. The certificate is not (or no longer) on the app registration: upload its public key under Certificates & secrets.'
    }

    It 'passes any other reason through without a hint' {
        Get-SpoSignInError -Resource 'r' -Detail '{"error_description":"AADSTS7000215: Invalid client."}' -Fallback 'x' | Should -Be 'Sign-in for r failed: AADSTS7000215: Invalid client.'
    }

    It 'falls back to the HTTP message when the body is not Entra ID JSON' {
        Get-SpoSignInError -Resource 'r' -Detail '<html>gateway</html>' -Fallback '502 (Bad Gateway)' | Should -Be 'Sign-in for r failed: 502 (Bad Gateway)'
        Get-SpoSignInError -Resource 'r' -Detail '' -Fallback 'timeout' | Should -Be 'Sign-in for r failed: timeout'
    }
}

Describe 'Invoke-SpoHttp throttling' {
    BeforeAll {
        function script:New-HttpError([int]$Status) {
            $resp = [System.Net.Http.HttpResponseMessage]::new([System.Net.HttpStatusCode]$Status)
            $ex = [Microsoft.PowerShell.Commands.HttpResponseException]::new("HTTP $Status", $resp)
            return [System.Management.Automation.ErrorRecord]::new($ex, 'http', 'InvalidOperation', $null)
        }
    }

    It 'retries a 429 and then succeeds' {
        $script:n = 0
        Mock Start-Sleep { }
        Mock Invoke-RestMethod { $script:n++; if ($script:n -lt 3) { throw (New-HttpError 429) }; 'ok' }
        Invoke-SpoHttp -Uri 'https://x' | Should -Be 'ok'
        Should -Invoke Invoke-RestMethod -Times 3 -Exactly
        Should -Invoke Start-Sleep -Times 2 -Exactly
    }

    It 'gives up after the retry budget' {
        Mock Start-Sleep { }
        Mock Invoke-RestMethod { throw (New-HttpError 503) }
        { Invoke-SpoHttp -Uri 'https://x' -MaxRetries 2 } | Should -Throw
        Should -Invoke Invoke-RestMethod -Times 3 -Exactly
    }

    It 'does not retry other failures' {
        Mock Start-Sleep { }
        Mock Invoke-RestMethod { throw (New-HttpError 403) }
        { Invoke-SpoHttp -Uri 'https://x' } | Should -Throw
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly
        Should -Invoke Start-Sleep -Times 0 -Exactly
    }

    It 'sends a form or a JSON body' {
        Mock Invoke-RestMethod { 'ok' }
        Invoke-SpoHttp -Method POST -Uri 'https://x' -Form @{ a = 1 } | Out-Null
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly -ParameterFilter { $ContentType -eq 'application/x-www-form-urlencoded' -and $Body.a -eq 1 }
        Invoke-SpoHttp -Method POST -Uri 'https://x' -Body @{ b = 2 } | Out-Null
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly -ParameterFilter { $ContentType -eq 'application/json' -and $Body -eq '{"b":2}' }
    }
}

Describe 'Get-SpoRetryWait' {
    It 'uses Retry-After when SharePoint sends it' {
        $resp = [System.Net.Http.HttpResponseMessage]::new([System.Net.HttpStatusCode]429)
        $resp.Headers.RetryAfter = [System.Net.Http.Headers.RetryConditionHeaderValue]::new([TimeSpan]::FromSeconds(7))
        Get-SpoRetryWait -Response $resp -Attempt 0 | Should -Be 7
    }

    It 'backs off exponentially to at most a minute otherwise' {
        Get-SpoRetryWait -Response $null -Attempt 0 | Should -Be 2
        Get-SpoRetryWait -Response $null -Attempt 2 | Should -Be 8
        Get-SpoRetryWait -Response $null -Attempt 9 | Should -Be 60
    }
}

Describe 'Invoke-SpoRest paging' {
    It 'follows odata.nextLink and returns the rows, or the single object' {
        $s = @{ rootUrl = 'https://c.sharepoint.com'; calls = 0 }
        Mock Get-SpoAccessToken { 't' }
        Mock Invoke-SpoHttp {
            if ($Uri -like '*page2*') { return [pscustomobject]@{ value = @([pscustomobject]@{ n = 3 }) } }
            if ($Uri -like '*single*') { return [pscustomobject]@{ Id = 'x' } }
            return [pscustomobject]@{ value = @([pscustomobject]@{ n = 1 }, [pscustomobject]@{ n = 2 }); 'odata.nextLink' = 'https://c/page2' }
        }
        $rows = @(Invoke-SpoRest -Session $s -Url 'https://c/list')
        $rows.n | Should -Be @(1, 2, 3)
        $s.calls | Should -Be 2
        (Invoke-SpoRest -Session $s -Url 'https://c/single').Id | Should -Be 'x'
        @(Invoke-SpoRest -Session $s -Url 'https://c/page2').Count | Should -Be 1
        Should -Invoke Invoke-SpoHttp -ParameterFilter { $Headers.Accept -eq 'application/json;odata=nometadata' -and $Headers.Authorization -eq 'Bearer t' }
    }
}
