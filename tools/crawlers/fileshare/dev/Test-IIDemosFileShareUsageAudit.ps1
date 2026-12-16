<#
.SYNOPSIS
  From your workstation: check on the lab domain controller why file auditing does or does
  not produce events. Changes nothing except one test file it writes and removes
  (C:\Shares\Public\Drop\_audit-test.txt) and a group-policy refresh.

.DESCRIPTION
  Prints, in order: the File System audit policy; whether legacy audit policy may override
  it; the audit rules on a share root, a folder and a file; how many file audit events the
  Security log holds; the policy again after a group-policy refresh (a domain policy that
  switches it off shows here); and whether a local test write produces an event.

.EXAMPLE
  .\Test-IIDemosFileShareUsageAudit.ps1 | Tee-Object audit-check.txt
#>
[CmdletBinding()]
param(
  [string]$ComputerName = '10.12.0.157',
  [pscredential]$Credential = (Get-Credential -UserName 'LAB\Administrator' -Message 'Domain admin on LAB-DC-01')
)
$ErrorActionPreference = 'Stop'
$opt = New-PSSessionOption -SkipCACheck -SkipCNCheck -SkipRevocationCheck
Invoke-Command -ComputerName $ComputerName -Port 5986 -UseSSL -SessionOption $opt -Credential $Credential {
  $ErrorActionPreference = 'Continue'
  $guid = '{0CCE921D-69AE-11D9-BED3-505054503030}'
  function Policy { (& auditpol.exe /get /subcategory:$guid /r | ConvertFrom-Csv | Select-Object -First 1).'Inclusion Setting' }
  function Events([int[]]$Ids) {
    try { @(Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = $Ids; StartTime = (Get-Date).AddHours(-6) } -ErrorAction Stop) } catch { @() }
  }
  function Sacl([string]$Path) {
    "  $Path"
    try {
      $item = Get-Item -LiteralPath $Path -Force
      $rules = @($item.GetAccessControl('Audit').GetAuditRules($true, $true, [System.Security.Principal.NTAccount]))
      if (-not $rules.Count) { '    (no audit rules)' }
      foreach ($r in $rules) { "    $($r.IdentityReference) | $($r.FileSystemRights) | $($r.AuditFlags) | inherit=$($r.InheritanceFlags) propagate=$($r.PropagationFlags) inherited=$($r.IsInherited)" }
    }
    catch { "    ! $($_.Exception.Message)" }
  }

  function Show-PolicyFiles {
    '   Advanced audit settings that come from group policy (empty = none):'
    $csv = Get-ChildItem 'C:\Windows\System32\GroupPolicy\Machine\Microsoft\Windows NT\Audit\audit.csv', "C:\Windows\SYSVOL\domain\Policies\*\MACHINE\Microsoft\Windows NT\Audit\audit.csv" -ErrorAction SilentlyContinue
    foreach ($c in $csv) { "   $($c.FullName)"; Import-Csv $c.FullName | ForEach-Object { "     $($_.Subcategory) = $($_.'Inclusion Setting')" } }
    '   Legacy audit settings in domain policies (GptTmpl.inf [Event Audit]):'
    foreach ($inf in @(Get-ChildItem "C:\Windows\SYSVOL\domain\Policies\*\MACHINE\Microsoft\Windows NT\SecEdit\GptTmpl.inf" -ErrorAction SilentlyContinue)) {
      $hit = @(Select-String -LiteralPath $inf.FullName -Pattern '^Audit\w+\s*=' | ForEach-Object { $_.Line.Trim() })
      if ($hit.Count) { "   $($inf.FullName)"; $hit | ForEach-Object { "     $_" } }
    }
  }
  function Show-Event($Record) {
    $x = ([xml]$Record.ToXml()).Event.EventData.Data
    "   $($Record.TimeCreated) $(($x | Where-Object Name -eq SubjectUserName).'#text') $(($x | Where-Object Name -eq ObjectName).'#text') mask $(($x | Where-Object Name -eq AccessMask).'#text')"
  }
  function Test-LocalWrite {
    '6. Local test write with auditing switched on:'
    $null = & auditpol.exe /set /subcategory:$guid /success:enable /failure:enable
    $before = (Events 4663).Count
    $test = 'C:\Shares\Public\Drop\_audit-test.txt'
    Set-Content -LiteralPath $test -Value 'audit test'
    Add-Content -LiteralPath $test -Value 'second line'
    $null = Get-Content -LiteralPath $test
    Sacl $test
    Start-Sleep -Seconds 3
    $after = Events 4663
    "   4663 events before $before, after $($after.Count)"
    $after | Select-Object -First 3 | ForEach-Object { Show-Event $_ }
    Remove-Item -LiteralPath $test -Force -ErrorAction SilentlyContinue
  }

  "1. File System audit policy: $(Policy)"
  $lsa = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Lsa' -ErrorAction SilentlyContinue
  "2. SCENoApplyLegacyAuditPolicy = $($lsa.SCENoApplyLegacyAuditPolicy)   (1 = subcategory settings win; empty or 0 = a legacy 'Audit object access' policy can override them)"
  '3. Audit rules:'
  Sacl 'C:\Shares\Finance'
  Sacl 'C:\Shares\Finance\Invoices'
  $file = Get-ChildItem 'C:\Shares\Finance\Invoices' -File -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($file) { Sacl $file.FullName }
  Sacl 'C:\Shares\Public\Drop'
  "4. Security log, last 6 hours: 4663 = $((Events 4663).Count), 4656 = $((Events 4656).Count), 4660 = $((Events 4660).Count), 5145 = $((Events 5145).Count)"
  $log = Get-WinEvent -ListLog Security
  "   log size $([int]($log.FileSize / 1MB)) MB of $([int]($log.MaximumSizeInBytes / 1MB)) MB, oldest record $((Get-WinEvent -LogName Security -MaxEvents 1 -Oldest).TimeCreated)"

  '5. Group-policy refresh (gpupdate /target:computer /force) ...'
  $null = & gpupdate.exe /target:computer /force
  "   File System audit policy after the refresh: $(Policy)"
  Show-PolicyFiles
  Test-LocalWrite
  "   File System audit policy at the end: $(Policy)"
}
