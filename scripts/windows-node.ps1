function Find-SakuNode([string]$Executable) {
    if (-not $Executable -or -not (Test-Path -LiteralPath $Executable -PathType Leaf)) { return }
    try {
        $binary = & $Executable -p 'process.versions.node.split(".")[0] >= 22 ? process.execPath : ""'
        if ($LASTEXITCODE -ne 0 -or -not $binary) { return }
        $npm = Join-Path (Split-Path -Parent $binary) 'node_modules/npm/bin/npm-cli.js'
        if (Test-Path -LiteralPath $npm -PathType Leaf) {
            return [pscustomobject]@{ Executable = $binary; Npm = $npm }
        }
    } catch {
        Write-Verbose "Could not use Node at $Executable."
    }
}

function Get-SakuWindowsNode([string]$Destination) {
    $installed = Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty Source
    $candidates = @($installed) + @(${env:ProgramFiles}, ${env:ProgramW6432} | Where-Object { $_ } |
        ForEach-Object { Join-Path $_ 'nodejs/node.exe' })
    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        $node = Find-SakuNode $candidate
        if ($node) { return $node }
    }

    $version = '24.22.3'
    $architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
    # Windows ZIP checksums from https://nodejs.org/en/blog/release/v24.22.3
    $checksums = @{
        x64 = 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f'
        arm64 = 'b3cc74a295b39d4f273271e96f58c06dd2b35757ca12abec64c7d0598b434f14'
    }
    if (-not $checksums.ContainsKey($architecture)) {
        throw 'Install Node.js 22 or newer with npm for this Windows architecture, then rerun deployment.'
    }

    $name = "node-v$version-win-$architecture"
    $directory = Join-Path $Destination 'toolchain'
    $cached = Join-Path $directory $name
    $executable = Join-Path $cached 'node.exe'
    $node = Find-SakuNode $executable
    if ($node) { return $node }
    if (Test-Path -LiteralPath $cached) { throw "The portable Node folder '$cached' is incomplete. Remove that folder and rerun deployment." }

    $staging = Join-Path $directory ('.download-' + [Guid]::NewGuid().ToString('N'))
    [void][System.IO.Directory]::CreateDirectory($staging)
    try {
        $zip = Join-Path $staging "$name.zip"
        Write-Host "Downloading portable Node.js $version for Saku."
        Invoke-WebRequest -Uri "https://nodejs.org/dist/v$version/$name.zip" -OutFile $zip
        if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ine $checksums[$architecture]) {
            throw 'The Node.js download failed its SHA-256 check.'
        }
        Expand-Archive -LiteralPath $zip -DestinationPath $staging
        $extracted = (Get-Item -LiteralPath (Join-Path $staging $name)).FullName
        if ($extracted -ne (Join-Path $staging $name)) { throw 'Unexpected folder in the Node.js archive.' }
        [System.IO.Directory]::Move($extracted, $cached)
        $node = Find-SakuNode $executable
        if (-not $node) { throw "Could not start the portable Node.js installation in '$cached'." }
        return $node
    } finally {
        $stagedFolder = Get-Item -LiteralPath $staging -Force
        if ($stagedFolder.FullName -eq $staging -and $stagedFolder.Parent.FullName -eq $directory -and
            -not $stagedFolder.Attributes.HasFlag([System.IO.FileAttributes]::ReparsePoint)) {
            Remove-Item -LiteralPath $staging -Recurse -Force
        }
    }
}
