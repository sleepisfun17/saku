[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$Destination = 'C:\Apps\Saku',
    [switch]$PassThru
)

$ErrorActionPreference = 'Stop'
$checkout = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$source = Join-Path $checkout '.next/standalone'
$runtimeItems = @('server.js', 'package.json', '.next', 'node_modules', 'public', 'drizzle', 'scripts')
$requiredFiles = @('server.js', '.next/static', 'public/manifest.json', 'drizzle/meta/_journal.json',
    'scripts/start-production.mjs', 'scripts/install-windows-task.ps1')
foreach ($file in $requiredFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $file))) {
        throw 'Run npm run deploy:build before publishing Saku.'
    }
}
# better-sqlite3 13 ships prebuilt addons in prebuilds/; older versions compiled to build/Release/.
$sqliteDir = Join-Path $source 'node_modules/better-sqlite3'
$sqliteAddon = @('prebuilds', 'build/Release') |
    ForEach-Object { Join-Path $sqliteDir $_ } |
    Where-Object { Test-Path -LiteralPath $_ } |
    ForEach-Object { Get-ChildItem -LiteralPath $_ -Filter '*.node' -File } |
    Select-Object -First 1
if (-not $sqliteAddon) {
    throw 'Run npm run deploy:build before publishing Saku.'
}

$target = [System.IO.Path]::TrimEndingDirectorySeparator([System.IO.Path]::GetFullPath($Destination))
$comparison = [System.StringComparison]::OrdinalIgnoreCase
if ($target.Equals($source, $comparison) -or $target.StartsWith("$source\", $comparison)) {
    throw 'Choose a publish destination outside the build output.'
}
if (-not $PSCmdlet.ShouldProcess($target, 'Publish the Saku runtime')) { return }

[void][System.IO.Directory]::CreateDirectory($target)
$targetItem = Get-Item -LiteralPath $target -Force
if ($targetItem.Attributes.HasFlag([System.IO.FileAttributes]::ReparsePoint)) {
    throw 'Choose a physical directory as the publish destination.'
}
$target = $targetItem.FullName
$runtime = Join-Path $target 'runtime'
$id = [Guid]::NewGuid().ToString('N')
$staging = Join-Path $target ".runtime-staging-$id"
$previous = Join-Path $target ".runtime-previous-$id"

function Assert-PublishDirectory([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    if (-not $item.PSIsContainer -or -not $item.FullName.Equals($Path, $comparison) -or
        -not $item.Parent.FullName.Equals($target, $comparison) -or
        $item.Attributes.HasFlag([System.IO.FileAttributes]::ReparsePoint)) {
        throw "Unexpected publish directory: $Path"
    }
}

$publishLock = [System.IO.File]::Open((Join-Path $target '.publish.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    if (Test-Path -LiteralPath $runtime) {
        Assert-PublishDirectory $runtime
        if (-not (Test-Path -LiteralPath (Join-Path $runtime '.saku-published') -PathType Leaf)) {
            throw "The runtime directory at '$runtime' does not belong to a Saku publish. Choose another destination."
        }
    }

    [void][System.IO.Directory]::CreateDirectory($staging)
    Assert-PublishDirectory $staging
    foreach ($item in $runtimeItems) {
        Copy-Item -LiteralPath (Join-Path $source $item) -Destination $staging -Recurse -Force
    }
    foreach ($file in $requiredFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $staging $file))) { throw "The staged runtime is missing '$file'." }
    }
    [System.IO.File]::WriteAllText((Join-Path $staging '.saku-published'), $id)

    if (Test-Path -LiteralPath $runtime) {
        Assert-PublishDirectory $runtime
        [System.IO.Directory]::Move($runtime, $previous)
    }
    try {
        [System.IO.Directory]::Move($staging, $runtime)
    } catch {
        if (Test-Path -LiteralPath $previous) {
            Assert-PublishDirectory $previous
            [System.IO.Directory]::Move($previous, $runtime)
        }
        throw
    }

    $savedRuntime = if (Test-Path -LiteralPath $previous) { $previous }
    if ($PassThru) {
        [pscustomobject]@{ Id = $id; Directory = $target; Previous = $savedRuntime }
    } else {
        Write-Output "Saku runtime published to $target."
        if ($savedRuntime) { Write-Output "Previous runtime retained at '$savedRuntime'." }
    }
} finally {
    try {
        if (Test-Path -LiteralPath $staging) {
            Assert-PublishDirectory $staging
            Remove-Item -LiteralPath $staging -Recurse -Force
        }
    } finally {
        $publishLock.Dispose()
    }
}
