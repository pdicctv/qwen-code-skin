param(
    [string]$Output = '',
    [switch]$SkipValidate,
    [switch]$KeepStaging
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $here
$parent = Split-Path -Parent $repo

if (-not $Output) {
    $Output = Join-Path $parent 'dist\QwenCodeSkin-Setup.exe'
}
if (-not [System.IO.Path]::IsPathRooted($Output)) {
    $Output = Join-Path (Get-Location).Path $Output
}

$payloadFiles = @(
    'install.ps1', 'uninstall.ps1', 'locate.ps1', 'html-patch.ps1',
    'qwen-skin.css', 'qwen-skin.js', 'qwen-skin-ambient.js',
    'themes.js', 'skinPack.js', 'skin-vault.cjs'
)
$installerFiles = @('Installer.cs', 'ReleaseFetcher.cs', 'app.manifest', 'app.ico', 'banner.png')

foreach ($rel in $installerFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $here $rel))) { throw "Missing installer file: $rel" }
}
foreach ($rel in $payloadFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $repo $rel))) { throw "Missing payload file: $rel" }
}
if (-not (Test-Path -LiteralPath (Join-Path $repo 'assets'))) { throw 'Missing assets directory.' }

$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (-not (Test-Path -LiteralPath $ps)) { $ps = (Get-Command powershell.exe).Source }

if (-not $SkipValidate) {
    Write-Host '[1/4] Repository validation (build.ps1 -NoZip)'
    & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repo 'build.ps1') -NoZip
    if ($LASTEXITCODE -ne 0) { throw 'Repository validation failed.' }
} else {
    Write-Host '[1/4] Repository validation skipped (-SkipValidate)'
}

$cscCandidates = @(
    (Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $env:SystemRoot 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$csc = $null
foreach ($candidate in $cscCandidates) {
    if (Test-Path -LiteralPath $candidate) { $csc = $candidate; break }
}
if (-not $csc) { throw 'No .NET Framework 4.x C# compiler (csc.exe) found.' }
$fxDir = Split-Path -Parent $csc
$references = @(
    'System.dll', 'System.Core.dll', 'System.Drawing.dll',
    'System.Windows.Forms.dll', 'System.IO.Compression.dll',
    'System.IO.Compression.FileSystem.dll', 'System.Web.Extensions.dll'
) | ForEach-Object { Join-Path $fxDir $_ }
foreach ($ref in $references) {
    if (-not (Test-Path -LiteralPath $ref)) { throw "Missing framework reference: $ref" }
}

$stage = Join-Path $env:TEMP ('QwenCodeSkinInstallerBuild-' + [guid]::NewGuid().ToString('N'))
$payloadDir = Join-Path $stage 'payload'
$payloadZip = Join-Path $stage 'payload.zip'
New-Item -ItemType Directory -Path $payloadDir -Force | Out-Null

try {
    Write-Host '[2/4] Staging embedded payload'
    $payloadCount = 0
    $payloadBytes = 0
    foreach ($rel in $payloadFiles) {
        $src = Join-Path $repo $rel
        Copy-Item -LiteralPath $src -Destination (Join-Path $payloadDir $rel) -Force
        $payloadCount++
        $payloadBytes += (Get-Item -LiteralPath $src).Length
    }
    $assetsSrc = Join-Path $repo 'assets'
    $assetsDst = Join-Path $payloadDir 'assets'
    Copy-Item -LiteralPath $assetsSrc -Destination $assetsDst -Recurse -Force
    $assetFiles = @(Get-ChildItem -LiteralPath $assetsDst -Recurse -File)
    $payloadCount += $assetFiles.Count
    $payloadBytes += ($assetFiles | Measure-Object Length -Sum).Sum

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory(
        $payloadDir, $payloadZip,
        [System.IO.Compression.CompressionLevel]::Optimal, $false)
    $zipInfo = Get-Item -LiteralPath $payloadZip
    Write-Host ("      payload files={0}, raw={1:N0} bytes, zip={2:N0} bytes" -f $payloadCount, $payloadBytes, $zipInfo.Length)

    Write-Host '[3/4] Compiling single-file installer'
    $outDir = Split-Path -Parent $Output
    if (-not (Test-Path -LiteralPath $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
    if (Test-Path -LiteralPath $Output) { Remove-Item -LiteralPath $Output -Force }
    $cscArgs = @(
        '/nologo',
        '/target:winexe',
        '/platform:anycpu',
        '/optimize+',
        '/debug-',
        '/codepage:65001',
        ('/out:' + $Output),
        ('/win32icon:' + (Join-Path $here 'app.ico')),
        ('/win32manifest:' + (Join-Path $here 'app.manifest')),
        ('/resource:' + $payloadZip + ',payload.zip'),
        ('/resource:' + (Join-Path $here 'banner.png') + ',banner.png')
    )
    foreach ($ref in $references) { $cscArgs += ('/r:' + $ref) }
    $cscArgs += (Join-Path $here 'Installer.cs')
    $cscArgs += (Join-Path $here 'ReleaseFetcher.cs')
    & $csc @cscArgs
    if ($LASTEXITCODE -ne 0) { throw ("csc failed with exit code {0}" -f $LASTEXITCODE) }
    if (-not (Test-Path -LiteralPath $Output)) { throw 'csc reported success but the output file is missing.' }

    Write-Host '[4/4] Done'
    $exeInfo = Get-Item -LiteralPath $Output
    $hash = (Get-FileHash -LiteralPath $Output -Algorithm SHA256).Hash
    Write-Host ("      {0}" -f $Output)
    Write-Host ("      {0:N0} bytes  SHA256 {1}" -f $exeInfo.Length, $hash)
    Write-Host ("      skin payload: {0} files, {1:N0} bytes raw" -f $payloadCount, $payloadBytes)
} finally {
    if ($KeepStaging) {
        Write-Host ("      staging kept: {0}" -f $stage)
    } else {
        try { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue } catch { }
    }
}
