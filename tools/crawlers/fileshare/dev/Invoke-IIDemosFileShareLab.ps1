<#
.SYNOPSIS
  From your workstation: copy New-IIDemosFileShares.ps1 to the lab domain controller over
  WinRM HTTPS and run it there.

.DESCRIPTION
  The lab DC (LAB-DC-01, 10.12.0.157) listens on WinRM HTTPS 5986 with a self-signed
  certificate, so certificate checks are skipped. Prompts for a domain admin (LAB\Administrator)
  and for the password to give svc-fileshare-reader, then prints the build log tail and the
  reader account's SID (put that SID in the crawler's excludeTrusteeSids).

.EXAMPLE
  .\Invoke-IIDemosFileShareLab.ps1
#>
[CmdletBinding()]
param(
  [string] $ComputerName = '10.12.0.157',
  [pscredential] $Credential = (Get-Credential -UserName 'LAB\Administrator' -Message 'Domain admin on LAB-DC-01'),
  [securestring] $ReaderPassword = (Read-Host -AsSecureString 'Password for svc-fileshare-reader')
)
$ErrorActionPreference = 'Stop'
$opt = New-PSSessionOption -SkipCACheck -SkipCNCheck
$s = New-PSSession -ComputerName $ComputerName -Port 5986 -UseSSL -SessionOption $opt -Credential $Credential
try {
  Invoke-Command -Session $s { New-Item -ItemType Directory -Force C:\lab | Out-Null }
  Copy-Item -ToSession $s -Path (Join-Path $PSScriptRoot 'New-IIDemosFileShares.ps1') -Destination 'C:\lab\New-IIDemosFileShares.ps1' -Force
  Invoke-Command -Session $s -ArgumentList $ReaderPassword {
    param($pw)
    & C:\lab\New-IIDemosFileShares.ps1 -ReaderPassword $pw
  }
} finally { Remove-PSSession $s }
