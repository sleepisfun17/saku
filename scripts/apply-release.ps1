[CmdletBinding()]
param(
    [string]$AppDir = $PSScriptRoot,
    [string]$TaskName = 'Saku'
)

$ErrorActionPreference = 'Stop'
$target = [System.IO.Path]::GetFullPath($AppDir).TrimEnd('\', '/')
$incoming = Join-Path $target '.incoming'

if (-not (Test-Path -LiteralPath $incoming)) {
    throw "No incoming release folder found at '$incoming'."
}

$zip = Get-ChildItem -LiteralPath $incoming -Filter 'saku-release-*.zip' -File |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1

if (-not $zip) {
    throw "No release archive found in '$incoming'."
}

$id = [Guid]::NewGuid().ToString('N')
$runtime = Join-Path $target 'runtime'
$staging = Join-Path $target ".runtime-staging-$id"
$previous = Join-Path $target ".runtime-previous-$id"

# Deletes all but the newest folders of one kind. A leftover folder must never fail a finished deploy.
function Remove-OldRuntimes([string]$Kind, [int]$Keep) {
    $old = Get-ChildItem -LiteralPath $target -Directory -Force |
        Where-Object {
            $_.Name -match "^\.runtime-$Kind-[0-9a-f]{32}$" -and $_.FullName -ne $previous -and
            -not $_.Attributes.HasFlag([System.IO.FileAttributes]::ReparsePoint) -and
            (Test-Path -LiteralPath (Join-Path $_.FullName '.saku-published') -PathType Leaf)
        } |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -Skip $Keep
    foreach ($folder in $old) {
        try {
            Remove-Item -LiteralPath $folder.FullName -Recurse -Force -ErrorAction Stop
            Write-Output "Removed old runtime '$($folder.Name)'."
        } catch {
            Write-Warning "Could not remove old runtime '$($folder.Name)': $($_.Exception.Message)"
        }
    }
}

function Test-SakuHealth([int]$Port) {
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/" -TimeoutSec 5
            if ($response.StatusCode -eq 200) { return $true }
        } catch { }
        Start-Sleep -Seconds 1
    }
    return $false
}

function Stop-SakuTask([int]$Port) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    # Wait for the old server to release the port, so it can't answer the health check for the new one.
    $deadline = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $deadline) {
        $client = New-Object System.Net.Sockets.TcpClient
        try { $client.Connect('127.0.0.1', $Port) } catch { return } finally { $client.Close() }
        Start-Sleep -Milliseconds 500
    }
    throw "Port $Port is still in use after stopping '$TaskName'."
}

$port = 3211
$envFile = Join-Path $target '.env.saku'
if (Test-Path -LiteralPath $envFile) {
    foreach ($line in Get-Content -LiteralPath $envFile) {
        if ($line -match '^\s*SAKU_PORT\s*=\s*["'']?(\d+)') { $port = [int]$Matches[1] }
    }
}

$publishLock = [System.IO.File]::Open((Join-Path $target '.publish.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    Write-Output "Extracting $($zip.Name)..."
    [System.IO.Directory]::CreateDirectory($staging) | Out-Null
    Expand-Archive -LiteralPath $zip.FullName -DestinationPath $staging -Force

    foreach ($file in @('server.js', '.next\static', 'public\manifest.json', 'drizzle\meta\_journal.json', 'scripts\start-production.mjs', 'scripts\backup-db.mjs')) {
        if (-not (Test-Path -LiteralPath (Join-Path $staging $file))) {
            throw "Release archive is missing required file: $file"
        }
    }
    [System.IO.File]::WriteAllText((Join-Path $staging '.saku-published'), $id)

    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    # Snapshot with the same Node the task runs; abort before touching anything if it fails.
    $node = if ($task) { $task.Actions[0].Execute.Trim('"') } else { 'node' }
    & $node (Join-Path $staging 'scripts\backup-db.mjs') $target
    if ($LASTEXITCODE -ne 0) { throw "Pre-deploy database snapshot failed. The running version was not changed." }

    if ($task) {
        Write-Output "Stopping scheduled task '$TaskName'..."
        Stop-SakuTask $port
    }

    if (Test-Path -LiteralPath $runtime) {
        if (-not (Test-Path -LiteralPath (Join-Path $runtime '.saku-published') -PathType Leaf)) {
            throw "Existing runtime at '$runtime' does not look like a Saku publish."
        }
        [System.IO.Directory]::Move($runtime, $previous)
    }

    try {
        [System.IO.Directory]::Move($staging, $runtime)
    } catch {
        if (Test-Path -LiteralPath $previous) {
            [System.IO.Directory]::Move($previous, $runtime)
        }
        throw
    }

    if ($task) {
        Write-Output "Starting scheduled task '$TaskName'..."
        Start-ScheduledTask -TaskName $TaskName
        Write-Output "Checking http://127.0.0.1:$port/ ..."
        if (-not (Test-SakuHealth $port)) {
            if (-not (Test-Path -LiteralPath $previous)) { throw "Saku did not respond on port $port and there is no previous version to restore." }
            Write-Output "Saku did not respond. Rolling back..."
            Stop-SakuTask $port
            [System.IO.Directory]::Move($runtime, (Join-Path $target ".runtime-failed-$id"))
            [System.IO.Directory]::Move($previous, $runtime)
            Start-ScheduledTask -TaskName $TaskName
            $state = if (Test-SakuHealth $port) { 'is running again' } else { 'is still NOT responding' }
            Remove-Item -LiteralPath $zip.FullName -Force -ErrorAction SilentlyContinue
            throw "The new release failed its health check. The previous version was restored and $state. A database snapshot from before this deploy is in the backups folder."
        }
        Write-Output "Health check passed."
    }

    Remove-Item -LiteralPath $zip.FullName -Force -ErrorAction SilentlyContinue
    Write-Output "Saku updated at '$target'."
    if (Test-Path -LiteralPath $previous) {
        Write-Output "Previous runtime retained at '$previous' for rollback."
    }
    # With the one just replaced, this leaves three versions to roll back to.
    Remove-OldRuntimes 'previous' 2
    Remove-OldRuntimes 'failed' 1
} finally {
    if (Test-Path -LiteralPath $staging) {
        Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
    }
    $publishLock.Dispose()
}
