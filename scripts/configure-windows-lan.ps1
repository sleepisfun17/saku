<#
.SYNOPSIS
    Configure or remove Windows LAN access for Saku alongside Tailscale.

.DESCRIPTION
    Keeps Saku bound to 127.0.0.1 and adds a persistent Windows portproxy
    (<ListenAddress>:<Port> -> 127.0.0.1:<Port>) plus a Private-profile
    inbound firewall rule scoped to your LAN subnet.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configure-windows-lan.ps1 `
      -ListenAddress 192.168.1.10 -RemoteSubnet 192.168.1.0/24 -Port 7140

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configure-windows-lan.ps1 `
      -ListenAddress 192.168.1.10 -Port 7140 -Remove
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [Parameter(Mandatory = $true)]
    [string]$ListenAddress,

    [ValidateRange(1, 65535)]
    [int]$Port = 7140,

    [string]$RemoteSubnet,

    [string]$RuleName = "Saku $Port LAN",

    [switch]$Remove
)

$ErrorActionPreference = 'Stop'

$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object System.Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script from an elevated PowerShell (Run as Administrator).'
}

if ($Remove) {
    if ($PSCmdlet.ShouldProcess("${ListenAddress}:$Port", 'Remove LAN portproxy and firewall rule')) {
        & netsh interface portproxy delete v4tov4 "listenaddress=$ListenAddress" "listenport=$Port" | Out-Null
        Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction Stop
        Write-Output "Removed portproxy ${ListenAddress}:$Port and firewall rule '$RuleName'."
    }
    return
}

if (-not $RemoteSubnet) {
    throw 'Specify -RemoteSubnet (for example: 192.168.1.0/24) to scope the firewall rule to your LAN.'
}

if ($PSCmdlet.ShouldProcess("${ListenAddress}:$Port", "Forward to 127.0.0.1:$Port and allow $RemoteSubnet (Private)")) {
    # Replace any existing portproxy entry for the same listen address/port so the script is idempotent.
    & netsh interface portproxy delete v4tov4 "listenaddress=$ListenAddress" "listenport=$Port" 2>$null | Out-Null
    & netsh interface portproxy add v4tov4 "listenaddress=$ListenAddress" "listenport=$Port" connectaddress=127.0.0.1 "connectport=$Port" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "netsh interface portproxy failed with exit code $LASTEXITCODE."
    }

    $existingRule = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
    if ($existingRule) {
        $existingRule | Remove-NetFirewallRule -ErrorAction Stop
    }

    New-NetFirewallRule `
        -DisplayName $RuleName `
        -Direction Inbound `
        -Protocol TCP `
        -LocalPort $Port `
        -RemoteAddress $RemoteSubnet `
        -Profile Private `
        -Action Allow | Out-Null

    Write-Output "Configured LAN access: ${ListenAddress}:$Port -> 127.0.0.1:$Port (firewall rule '$RuleName' for $RemoteSubnet on Private profile)."
}
