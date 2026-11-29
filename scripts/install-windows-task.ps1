[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$TaskName = 'Saku',
    [string]$NodePath
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$launcher = Join-Path $root 'scripts/start-production.mjs'
$runtime = if (Test-Path -LiteralPath (Join-Path $root '.saku-published')) { $root } else { Join-Path $root '.next/standalone' }
if (-not (Test-Path -LiteralPath (Join-Path $runtime 'public/manifest.json'))) {
    throw 'Run npm run deploy:build before installing the Saku task.'
}

if (-not $NodePath) {
    $nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $nodeCommand) { throw 'Node.js must be available from PowerShell, or pass the path via -NodePath.' }
    $NodePath = $nodeCommand.Source
}
$node = & $NodePath -p 'process.execPath'
if ($LASTEXITCODE -ne 0 -or -not $node -or -not (Test-Path -LiteralPath $node -PathType Leaf)) {
    throw 'Node.js must be available from PowerShell.'
}
if (-not $PSCmdlet.ShouldProcess($TaskName, 'Register and start the Saku scheduled task')) { return }

if (Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction SilentlyContinue) {
    throw "A scheduled task called '$TaskName' already exists. Choose another name or restart the existing Saku task."
}

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
$action = New-ScheduledTaskAction -Execute $node -Argument ('"{0}"' -f $launcher) -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable `
    -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -TaskPath '\' -Action $action -Trigger $trigger `
    -Principal $principal -Settings $settings -Description 'Run the Saku personal budget server at startup.' | Out-Null
Start-ScheduledTask -TaskName $TaskName -TaskPath '\'
Write-Output "Saku task '$TaskName' is registered for startup under $user."
