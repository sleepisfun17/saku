[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$Destination = 'C:\Apps\Saku',
    [ValidateRange(1, 65535)] [int]$Port = 7140,
    [string]$TaskName = 'Saku',
    [switch]$Pull,
    [switch]$PublishOnly,
    [switch]$UseExistingBuild
)

$ErrorActionPreference = 'Stop'
$checkout = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$target = [System.IO.Path]::GetFullPath($Destination)
$runtime = Join-Path $target 'runtime'
$launcher = Join-Path $runtime 'scripts/start-production.mjs'
$config = Join-Path $target '.env.saku'

if (-not $PSCmdlet.ShouldProcess($target, 'Build and deploy Saku')) { return }
if ($Pull -and $UseExistingBuild) { throw 'Build again after pulling, or run with -UseExistingBuild alone.' }

function Invoke-DeployCommand([string]$Command, [string[]]$Arguments) {
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command exited with code $LASTEXITCODE." }
}

function Get-SakuTask {
    Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction SilentlyContinue |
        Where-Object { $_.TaskName -eq $TaskName }
}

function Test-PortListening([int]$LocalPort) {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $client.Connect('127.0.0.1', $LocalPort)
        return $true
    } catch [System.Net.Sockets.SocketException] {
        return $false
    } finally {
        $client.Dispose()
    }
}

$task = Get-SakuTask
if ($task -and (@($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments -ine ('"{0}"' -f $launcher))) {
    throw "The task '$TaskName' does not launch $launcher. Choose a different task name."
}
if ($task -and $task.State -eq 'Disabled' -and -not $PublishOnly) {
    throw "Enable the task '$TaskName' before deploying, or use -PublishOnly."
}

. (Join-Path $PSScriptRoot 'windows-node.ps1')
$toolchain = Get-SakuWindowsNode $target
$node = $toolchain.Executable

$configuredPort = $null
if (Test-Path -LiteralPath $config) {
    $readPort = @'
const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');
const port = parseEnv(readFileSync(process.argv[1], 'utf8')).SAKU_PORT;
if (port !== undefined) {
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Fix SAKU_PORT in .env.saku before deploying.');
  console.log(Number(port));
}
'@
    $configuredPort = Invoke-DeployCommand $node @('-e', $readPort, $config)
}
$effectivePort = if ($configuredPort) { [int]$configuredPort } else { $Port }

$originalPath = $env:Path
Push-Location -LiteralPath $checkout
try {
    if ($Pull) { Invoke-DeployCommand 'git' @('pull', '--ff-only') }
    if (-not $UseExistingBuild) {
        $env:Path = (Split-Path -Parent $node) + [System.IO.Path]::PathSeparator + $originalPath
        Invoke-DeployCommand $node @($toolchain.Npm, 'ci')
        Invoke-DeployCommand $node @($toolchain.Npm, 'run', 'deploy:build')
    } else {
        Invoke-DeployCommand $node @('scripts/stage-production.mjs')
    }
} finally {
    $env:Path = $originalPath
    Pop-Location
}

$wasRunning = $task -and $task.State -eq 'Running'
if ($wasRunning -and $PublishOnly) { throw "Stop the task '$TaskName' before using -PublishOnly." }

# Changing the task's Node executable (for example after a Node upgrade) needs administrator rights.
# Do it before stopping anything, so a declined or failed change leaves the running Saku untouched.
$taskInstaller = Join-Path $PSScriptRoot 'install-windows-task.ps1'
$previousNode = $null
if ($task -and -not $PublishOnly -and $task.Actions[0].Execute -ine $node) {
    $previousNode = $task.Actions[0].Execute
    Write-Output "The '$TaskName' task runs '$previousNode'; switching it to '$node'."
    & $taskInstaller -TaskName $TaskName -NodePath $node -PublishedPath $target -UpdateExisting
}
if ($wasRunning) {
    Stop-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if ((Get-SakuTask).State -ne 'Running' -and -not (Test-PortListening $effectivePort)) { break }
        Start-Sleep -Milliseconds 250
    }
    if ((Get-SakuTask).State -eq 'Running') { throw "The task '$TaskName' did not stop." }
}

try {
    if (Test-PortListening $effectivePort) { throw "Port $effectivePort already has a listener. Check it before publishing Saku." }
    $published = & (Join-Path $PSScriptRoot 'publish-windows.ps1') -Destination $target -PassThru
    if ($published.Previous) { Write-Output "Previous runtime retained at '$($published.Previous)' pending startup verification." }
    if (-not $configuredPort) {
        Add-Content -LiteralPath $config -Value "`nSAKU_PORT=$effectivePort" -Encoding utf8
    }
} catch {
    # The publish rolled back to the previous runtime, which was built for the previous Node.
    if ($previousNode -and (Test-Path -LiteralPath $previousNode -PathType Leaf)) {
        try {
            & $taskInstaller -TaskName $TaskName -NodePath $previousNode -PublishedPath $target -UpdateExisting
        } catch {
            Write-Warning "The '$TaskName' task still runs '$node'. $($_.Exception.Message)"
        }
    }
    if ($wasRunning) { Start-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop }
    throw
}

$url = "http://127.0.0.1:$effectivePort"
if ($PublishOnly) {
    Write-Output "Saku published for $url. Start it with & `"$node`" `"$launcher`"."
    return
}

if ($task) {
    Start-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction Stop
} else {
    & $taskInstaller -TaskName $TaskName -NodePath $node -PublishedPath $target
}

for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
        $response = Invoke-WebRequest -Uri $url -TimeoutSec 2
        if ($response.StatusCode -eq 200 -and $response.Content -match '<title>[^<]*Saku') {
            if ($published.Previous) {
                try {
                    $old = Get-Item -LiteralPath $published.Previous -Force
                    $expected = Join-Path $published.Directory ".runtime-previous-$($published.Id)"
                    $marker = Get-Content -Raw -LiteralPath (Join-Path $runtime '.saku-published')
                    if ($marker -ceq $published.Id -and $old.PSIsContainer -and $old.FullName -ieq $expected -and
                        $old.Parent.FullName -ieq $published.Directory -and
                        -not $old.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
                        Remove-Item -LiteralPath $old.FullName -Recurse -Force
                    }
                } catch {
                    Write-Warning "The previous runtime was retained at '$($published.Previous)'."
                }
            }
            Write-Output "Saku is running at $url."
            return
        }
    } catch {
        # Task Scheduler may have started Node before the HTTP server was ready.
    }
    Start-Sleep -Milliseconds 500
}
throw "Saku was published to '$target', but did not respond at $url. Check task '$TaskName' or run & `"$node`" `"$launcher`" to see the startup error."
