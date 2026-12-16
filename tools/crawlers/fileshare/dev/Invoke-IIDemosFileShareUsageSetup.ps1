<#
.SYNOPSIS
  From your workstation: copy the file-share usage setup to the lab domain controller over
  WinRM HTTPS and run it there (New-IIDemosFileShareUsageSetup.ps1).

.DESCRIPTION
  Prompts for a domain admin (LAB\Administrator). The personas get the lab password in
  <StatePath>\persona-password.txt (created if it is not there yet; the SharePoint usage
  simulator uses the same file). Which account each persona turned out to be is saved to
  <StatePath>\fileshare-personas.json, which Invoke-FileShareLabUsage.ps1 reads.

  -Remove takes the audit rules, the export task and the IAUsage$ share away again.
  -KeepPasswords sets up auditing and the export without touching any password.

.EXAMPLE
  .\Invoke-IIDemosFileShareUsageSetup.ps1
#>
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'Remove', Justification = 'Passed to the remote script with $using: (the analyzer does not see $using: reads).')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingConvertToSecureStringWithPlainText', '', Justification = 'Lab password read from a local file; it has to become a SecureString to cross the session.')]
[CmdletBinding()]
param(
  [string]$ComputerName = '10.12.0.157',
  [pscredential]$Credential = (Get-Credential -UserName 'LAB\Administrator' -Message 'Domain admin on LAB-DC-01'),
  [string]$StatePath = (Join-Path $HOME '.identityatlas-lab\usage'),
  [switch]$KeepPasswords,
  [switch]$Remove
)
$ErrorActionPreference = 'Stop'

$password = $null
if (-not $Remove -and -not $KeepPasswords) {
  $null = New-Item -ItemType Directory -Force -Path $StatePath
  $file = Join-Path $StatePath 'persona-password.txt'
  if (-not (Test-Path -LiteralPath $file)) {
    $bytes = New-Object byte[] 14
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    Set-Content -LiteralPath $file -NoNewline -Value ('Ia!' + (-join ($bytes | ForEach-Object { $_.ToString('x2') })))
  }
  $password = ConvertTo-SecureString -AsPlainText -Force -String (Get-Content -LiteralPath $file -Raw).Trim()
}

$opt = New-PSSessionOption -SkipCACheck -SkipCNCheck -SkipRevocationCheck
$s = New-PSSession -ComputerName $ComputerName -Port 5986 -UseSSL -SessionOption $opt -Credential $Credential
try {
  Invoke-Command -Session $s { New-Item -ItemType Directory -Force C:\lab | Out-Null }
  foreach ($f in 'New-IIDemosFileShareUsageSetup.ps1', 'Export-FileShareUsage.ps1', 'FileShareUsage.Functions.ps1', 'FileShareLab.Directory.ps1', 'fileshare-usage-plan.json') {
    Copy-Item -ToSession $s -Path (Join-Path $PSScriptRoot $f) -Destination "C:\lab\$f" -Force
  }
  if ($Remove) { Invoke-Command -Session $s { & C:\lab\New-IIDemosFileShareUsageSetup.ps1 -Remove }; return }
  $result = Invoke-Command -Session $s {
    $p = @{}
    if ($using:password) { $p.PersonaPassword = $using:password }
    & C:\lab\New-IIDemosFileShareUsageSetup.ps1 @p
  }
}
finally { Remove-PSSession $s }

$out = Join-Path $StatePath 'fileshare-personas.json'
@{ server = $ComputerName; personas = @($result.personas | Select-Object who, account, upn, sid, enabled) } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $out -Encoding utf8
Write-Host "`n$(@($result.personas).Count) personas saved to $out. Usage is exported hourly to $($result.usageShare)."
