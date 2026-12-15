[CmdletBinding()]
param(
    [string]$AppDir = $PSScriptRoot,
    [string]$TaskName = 'Saku'
)

$ErrorActionPreference = 'Stop'
$target = [System.IO.Path]::TrimEndingDirectorySeparator([System.IO.Path]::GetFullPath($AppDir))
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

$publishLock = [System.IO.File]::Open((Join-Path $target '.publish.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    Write-Output "Extracting $($zip.Name)..."
    [System.IO.Directory]::CreateDirectory($staging) | Out-Null
    Expand-Archive -LiteralPath $zip.FullName -DestinationPath $staging -Force

    foreach ($file in @('server.js', '.next\static', 'public\manifest.json', 'drizzle\meta\_journal.json', 'scripts\start-production.mjs')) {
        if (-not (Test-Path -LiteralPath (Join-Path $staging $file))) {
            throw "Release archive is missing required file: $file"
        }
    }
    [System.IO.File]::WriteAllText((Join-Path $staging '.saku-published'), $id)

    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) {
        Write-Output "Stopping scheduled task '$TaskName'..."
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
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
    }

    Remove-Item -LiteralPath $zip.FullName -Force -ErrorAction SilentlyContinue
    Write-Output "Saku updated at '$target'."
    if (Test-Path -LiteralPath $previous) {
        Write-Output "Previous runtime retained at '$previous' for rollback."
    }
} finally {
    if (Test-Path -LiteralPath $staging) {
        Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
    }
    $publishLock.Dispose()
}
