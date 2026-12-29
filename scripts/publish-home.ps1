[CmdletBinding()]
param(
    [string]$Destination,
    [string]$SshHost,
    [string]$RemoteAppDir = 'C:\Apps\Saku',
    [string]$TaskName = 'Saku',
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$checkout = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path

# Load local .env.publish if present (values can be overridden by CLI params)
$envFile = Join-Path $checkout '.env.publish'
if (Test-Path -LiteralPath $envFile) {
    foreach ($line in Get-Content -LiteralPath $envFile) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
        $idx = $trimmed.IndexOf('=')
        if ($idx -lt 1) { continue }
        $key = $trimmed.Substring(0, $idx).Trim()
        $val = $trimmed.Substring($idx + 1).Trim().Trim('"').Trim("'")
        if ($key -eq 'SAKU_REMOTE_SHARE' -and -not $Destination) { $Destination = $val }
        if ($key -eq 'SAKU_SSH_HOST' -and -not $SshHost) { $SshHost = $val }
        if ($key -eq 'SAKU_REMOTE_APP_DIR' -and -not $PSBoundParameters.ContainsKey('RemoteAppDir')) { $RemoteAppDir = $val }
        if ($key -eq 'SAKU_TASK_NAME' -and -not $PSBoundParameters.ContainsKey('TaskName')) { $TaskName = $val }
    }
}

if (-not $SshHost -and -not $Destination) {
    throw "Set SAKU_SSH_HOST (or SAKU_REMOTE_SHARE) in .env.publish."
}

# Prefer the ssh that comes with Windows. The one from Git, found first when started from Git Bash,
# drops the backslashes from the paths sent to the server.
function Get-OpenSshTool([string]$Name) {
    $windowsTool = Join-Path $env:SystemRoot "System32\OpenSSH\$Name.exe"
    if (Test-Path -LiteralPath $windowsTool) { return $windowsTool }
    return $Name
}
$ssh = Get-OpenSshTool 'ssh'
$scp = Get-OpenSshTool 'scp'

if (-not $SkipBuild) {
    Write-Output "Building Saku production bundle locally..."
    Push-Location $checkout
    try {
        npm run deploy:build
        if ($LASTEXITCODE -ne 0) { throw "npm run deploy:build failed with exit code $LASTEXITCODE." }
    } finally {
        Pop-Location
    }
}

$source = Join-Path $checkout '.next\standalone'
foreach ($file in @('server.js', '.next\static', 'public\manifest.json', 'drizzle\meta\_journal.json', 'scripts\start-production.mjs', 'scripts\backup-db.mjs')) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $file))) {
        throw "Build output is missing '$file'. Run npm run deploy:build first."
    }
}

$id = Get-Date -Format 'yyyyMMdd-HHmmss'
$tempZip = Join-Path ([System.IO.Path]::GetTempPath()) "saku-release-$id.zip"
$incoming = Join-Path $Destination '.incoming'

try {
    Write-Output "Packaging standalone bundle into $tempZip..."
    if (Test-Path -LiteralPath $tempZip) { Remove-Item -LiteralPath $tempZip -Force }
    Compress-Archive -Path (Join-Path $source '*') -DestinationPath $tempZip -CompressionLevel Optimal

    if ($Destination) {
        if (-not (Test-Path -LiteralPath $Destination)) {
            throw "Remote share path '$Destination' is not reachable. Check LAN/Tailscale connection."
        }

        [void][System.IO.Directory]::CreateDirectory($incoming)
        $remoteZip = Join-Path $incoming "saku-release-$id.zip"
        Write-Output "Copying release archive to $remoteZip..."
        Copy-Item -LiteralPath $tempZip -Destination $remoteZip -Force
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'apply-release.ps1') -Destination (Join-Path $Destination 'apply-release.ps1') -Force
    } else {
        $remoteIncoming = "$RemoteAppDir\.incoming"
        Write-Output "Preparing $remoteIncoming on $SshHost..."
        & $ssh $SshHost "if not exist `"$remoteIncoming`" mkdir `"$remoteIncoming`""
        if ($LASTEXITCODE -ne 0) { throw "Failed to prepare remote directory on $SshHost." }

        Write-Output "Uploading release archive via SCP to $SshHost..."
        $scpDir = "/" + $RemoteAppDir.Replace('\', '/')
        & $scp $tempZip "${SshHost}:$scpDir/.incoming/saku-release-$id.zip"
        if ($LASTEXITCODE -ne 0) { throw "SCP upload of release archive failed." }

        & $scp (Join-Path $PSScriptRoot 'apply-release.ps1') "${SshHost}:$scpDir/apply-release.ps1"
        if ($LASTEXITCODE -ne 0) { throw "SCP upload of apply-release.ps1 failed." }
    }
} finally {
    if (Test-Path -LiteralPath $tempZip) {
        Remove-Item -LiteralPath $tempZip -Force -ErrorAction SilentlyContinue
    }
}

if ($SshHost) {
    Write-Output "Applying release and restarting '$TaskName' on $SshHost via SSH..."
    $remoteCmd = "powershell -NoProfile -ExecutionPolicy Bypass -File `"$RemoteAppDir\apply-release.ps1`" -AppDir `"$RemoteAppDir`" -TaskName `"$TaskName`""
    & $ssh $SshHost $remoteCmd | Tee-Object -Variable remoteOutput
    if ($LASTEXITCODE -ne 0) { throw "Remote apply via SSH failed with exit code $LASTEXITCODE." }
    # The exit code can be 0 even when apply-release.ps1 never ran, so look for what it prints about this release.
    $log = $remoteOutput -join "`n"
    if (-not $log.Contains("Extracting saku-release-$id.zip") -or -not $log.Contains('Saku updated at')) {
        throw "The server did not confirm the update, so it is probably still on the previous version. The upload is in '$RemoteAppDir\.incoming'."
    }
    Write-Output "Done! Saku has been published and restarted on $SshHost."
} else {
    Write-Output "Release staged at '$Destination\.incoming\saku-release-$id.zip'."
    Write-Output "Next: run 'powershell -ExecutionPolicy Bypass -File `"$RemoteAppDir\apply-release.ps1`"' on the server (or set SAKU_SSH_HOST in .env.publish for zero-touch restart)."
}
