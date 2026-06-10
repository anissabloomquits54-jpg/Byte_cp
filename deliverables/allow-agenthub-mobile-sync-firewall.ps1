$ErrorActionPreference = 'Stop'

$ruleName = 'Pepa Code Shell AgentHub Mobile Sync 4320'
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue

if ($existing) {
    Set-NetFirewallRule -DisplayName $ruleName -Enabled True -Direction Inbound -Action Allow -Profile Any
    Set-NetFirewallPortFilter -AssociatedNetFirewallRule $existing -Protocol TCP -LocalPort 4320
    Write-Host "Updated firewall rule: $ruleName"
} else {
    New-NetFirewallRule `
        -DisplayName $ruleName `
        -Direction Inbound `
        -Action Allow `
        -Protocol TCP `
        -LocalPort 4320 `
        -Profile Any | Out-Null
    Write-Host "Created firewall rule: $ruleName"
}

Write-Host "AgentHub mobile sync port is allowed: TCP 4320"
Write-Host "Now open Pepa Code Shell, then use http://10.254.105.253:4320/ on the phone."
Read-Host "Press Enter to close"
