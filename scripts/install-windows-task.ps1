[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [ValidatePattern('^[^"\\/\r\n]+$')] [string]$TaskName = 'Saku',
    [string]$NodePath,
    [string]$PublishedPath,
    [string]$ExpectedUserSid,
    # Point an existing Saku task at a different Node executable instead of registering a new task.
    [switch]$UpdateExisting
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if ($PublishedPath) {
    $PublishedPath = (Resolve-Path -LiteralPath $PublishedPath).Path
    $root = Join-Path $PublishedPath 'runtime'
    if (-not (Test-Path -LiteralPath (Join-Path $root '.saku-published') -PathType Leaf)) {
        throw "Publish Saku to '$PublishedPath' before installing its startup task."
    }
}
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
if (-not (Test-Path -LiteralPath $NodePath -PathType Leaf)) {
    throw "Node.js executable not found at '$NodePath'."
}
$node = (Resolve-Path -LiteralPath $NodePath).Path
$operation = if ($UpdateExisting) { 'Point the Saku scheduled task at a different Node executable' } else { 'Register and start the Saku scheduled task' }
if (-not $PSCmdlet.ShouldProcess($TaskName, $operation)) { return }

$existing = Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction SilentlyContinue |
    Where-Object { $_.TaskName -eq $TaskName }
if ($UpdateExisting) {
    if (-not $existing) { throw "The scheduled task '$TaskName' does not exist, so its Node executable cannot be updated." }
    if (@($existing.Actions).Count -ne 1 -or $existing.Actions[0].Arguments -ine ('"{0}"' -f $launcher)) {
        throw "The task '$TaskName' does not launch $launcher. Choose a different task name."
    }
} elseif ($existing) {
    throw "A scheduled task called '$TaskName' already exists. Choose another name or restart the existing Saku task."
}

$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
if ($ExpectedUserSid -and $identity.User.Value -ne $ExpectedUserSid) {
    throw 'Approve the administrator prompt using the same Windows account that launched the deployment.'
}
$currentPrincipal = [System.Security.Principal.WindowsPrincipal]::new($identity)
$isAdministrator = $currentPrincipal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdministrator) {
    if ($ExpectedUserSid) { throw 'Windows did not grant administrator rights to change the startup task.' }
    $shell = (Get-Process -Id $PID).Path
    $arguments = '-NoProfile -NonInteractive -File "{0}" -TaskName "{1}" -NodePath "{2}" -ExpectedUserSid "{3}"' -f `
        $PSCommandPath, $TaskName, $node, $identity.User.Value
    if ($PublishedPath) { $arguments += ' -PublishedPath "{0}"' -f $PublishedPath }
    if ($UpdateExisting) { $arguments += ' -UpdateExisting' }
    $purpose = if ($UpdateExisting) { "point the Saku startup task at $node" } else { 'register the Saku startup task' }
    Write-Host "Approve the Windows administrator prompt to $purpose."
    try {
        $registration = Start-Process -FilePath $shell -ArgumentList $arguments -Verb RunAs `
            -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop
    } catch {
        throw "Could not open the administrator prompt for the Saku startup task. Run deployment in an Administrator PowerShell under your usual Windows account. $($_.Exception.Message)"
    }
    if ($registration.ExitCode -ne 0) {
        throw 'Windows could not change the Saku startup task. Run deployment in an Administrator PowerShell under your usual Windows account to see the Task Scheduler error.'
    }
} elseif ($UpdateExisting) {
    $action = New-ScheduledTaskAction -Execute $node -Argument ('"{0}"' -f $launcher) -WorkingDirectory $root -ErrorAction Stop
    Set-ScheduledTask -TaskName $TaskName -TaskPath '\' -Action $action -ErrorAction Stop | Out-Null
} else {
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType S4U -RunLevel Limited -ErrorAction Stop
    $action = New-ScheduledTaskAction -Execute $node -Argument ('"{0}"' -f $launcher) -WorkingDirectory $root -ErrorAction Stop
    $trigger = New-ScheduledTaskTrigger -AtStartup -ErrorAction Stop
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable `
        -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ErrorAction Stop

    Register-ScheduledTask -TaskName $TaskName -TaskPath '\' -Action $action -Trigger $trigger `
        -Principal $principal -Settings $settings -Description 'Run the Saku personal budget server at startup.' -ErrorAction Stop | Out-Null
}

if ($UpdateExisting) {
    Write-Output "Saku task '$TaskName' now runs $node."
    return
}
if (-not (Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop)) {
    throw "Windows did not create the startup task '$TaskName'."
}
if ($isAdministrator) { Start-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop }
Write-Output "Saku task '$TaskName' is registered for startup under $($identity.Name)."
