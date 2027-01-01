param(
    [Parameter(Mandatory = $true)]
    [string]$Tag,
    [Parameter(Mandatory = $true)]
    [string]$RepoRoot,
    [string]$GitHubRepository = $env:GITHUB_REPOSITORY,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor [System.Net.SecurityProtocolType]::Tls12
} catch {
}

function Fail([string]$Message) {
    throw $Message
}

$invariant = [System.Globalization.CultureInfo]::InvariantCulture
$sourceRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
$parent = Split-Path -Parent $sourceRoot
$zipPath = Join-Path $parent 'qwen-code-skin.zip'
$installerPath = Join-Path $parent 'dist\QwenCodeSkin-Setup.exe'
$sumsPath = Join-Path $parent 'SHA256SUMS.txt'

foreach ($path in @($zipPath, $installerPath)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        Fail ("Missing release asset: {0}" -f $path)
    }
}

if ($Tag -notmatch '^v(\d+)\.(\d+)\.(\d+)$') {
    Fail ("Release tag must look like vX.Y.Z (got '{0}')." -f $Tag)
}
$expectedVersion = ($Tag.Substring(1)) + '.0'
$installerInfo = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($installerPath)
if ($installerInfo.FileVersion -ne $expectedVersion) {
    Fail ("Installer FileVersion '{0}' does not match tag {1} (expected {2})." -f $installerInfo.FileVersion, $Tag, $expectedVersion)
}

$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
$installerHash = (Get-FileHash -LiteralPath $installerPath -Algorithm SHA256).Hash.ToLowerInvariant()
$sumsContent = $zipHash + '  qwen-code-skin.zip' + "`n" + $installerHash + '  QwenCodeSkin-Setup.exe' + "`n"
[System.IO.File]::WriteAllText($sumsPath, $sumsContent, [System.Text.Encoding]::ASCII)
$sumsHash = (Get-FileHash -LiteralPath $sumsPath -Algorithm SHA256).Hash.ToLowerInvariant()

$assets = @(
    @{ Name = 'qwen-code-skin.zip'; Path = $zipPath; Sha256 = $zipHash },
    @{ Name = 'QwenCodeSkin-Setup.exe'; Path = $installerPath; Sha256 = $installerHash },
    @{ Name = 'SHA256SUMS.txt'; Path = $sumsPath; Sha256 = $sumsHash }
)

Write-Host ("Release tag: {0} (installer version {1})" -f $Tag, $expectedVersion)
foreach ($asset in $assets) {
    $size = (Get-Item -LiteralPath $asset.Path).Length
    Write-Host ("  {0}  {1} bytes  SHA256 {2}" -f $asset.Name, $size.ToString('N0', $invariant), $asset.Sha256)
}

if ($DryRun) {
    Write-Host 'Dry run complete; no GitHub API calls were made.'
    exit 0
}

$token = $env:GITHUB_TOKEN
if ([string]::IsNullOrEmpty($token)) {
    Fail 'GITHUB_TOKEN is required to publish the draft release.'
}
if ([string]::IsNullOrEmpty($GitHubRepository)) {
    Fail 'GitHubRepository is required (pass -GitHubRepository or set GITHUB_REPOSITORY).'
}

$apiBase = 'https://api.github.com/repos/' + $GitHubRepository
$headers = @{
    Authorization = 'Bearer ' + $token
    Accept = 'application/vnd.github+json'
    'User-Agent' = 'qwen-code-skin-release'
    'X-GitHub-Api-Version' = '2022-11-28'
}

$releases = @(Invoke-RestMethod -UseBasicParsing -Uri ($apiBase + '/releases?per_page=100') -Headers $headers -TimeoutSec 60)
$sameTag = @($releases | Where-Object { $_.tag_name -ceq $Tag })
$published = @($sameTag | Where-Object { -not $_.draft })
if ($published.Count -gt 0) {
    Fail ("Release {0} already exists and is published; refusing to modify it." -f $Tag)
}
$release = $sameTag | Where-Object { $_.draft } | Sort-Object id | Select-Object -Last 1

if ($null -eq $release) {
    $commit = (& git -C $sourceRoot rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrEmpty($commit)) {
        Fail 'Could not resolve the commit for the draft release.'
    }
    $notes = 'Built by GitHub Actions. Please review and edit the release notes before publishing.'
    try {
        $notesPayload = @{ tag_name = $Tag; target_commitish = $commit } | ConvertTo-Json -Compress
        $notesResponse = Invoke-RestMethod -UseBasicParsing -Method Post -Uri ($apiBase + '/releases/generate-notes') -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($notesPayload)) -TimeoutSec 60
        if (-not [string]::IsNullOrEmpty([string]$notesResponse.body)) {
            $notes = [string]$notesResponse.body
        }
    } catch {
        Write-Host ("Could not generate release notes automatically: {0}" -f $_.Exception.Message)
    }
    $releasePayload = @{
        tag_name = $Tag
        target_commitish = $commit
        name = $Tag
        body = $notes
        draft = $true
        prerelease = $false
    } | ConvertTo-Json -Depth 5
    $release = Invoke-RestMethod -UseBasicParsing -Method Post -Uri ($apiBase + '/releases') -Headers $headers -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($releasePayload)) -TimeoutSec 60
    Write-Host ("Created draft release: {0}" -f $release.html_url)
} else {
    Write-Host ("Using existing draft release: {0}" -f $release.html_url)
}

$wantedNames = @($assets | ForEach-Object { $_.Name })
foreach ($existing in @($release.assets)) {
    if ($wantedNames -contains $existing.name) {
        Write-Host ("Removing previous asset: {0}" -f $existing.name)
        Invoke-RestMethod -UseBasicParsing -Method Delete -Uri ($apiBase + '/releases/assets/' + $existing.id) -Headers $headers -TimeoutSec 60 | Out-Null
    }
}

$uploadBase = ([string]$release.upload_url) -replace '\{\?name,label\}', ''
foreach ($asset in $assets) {
    $uri = $uploadBase + '?name=' + [System.Uri]::EscapeDataString($asset.Name)
    $uploaded = Invoke-RestMethod -UseBasicParsing -Method Post -Uri $uri -Headers $headers -ContentType 'application/octet-stream' -InFile $asset.Path -TimeoutSec 600
    if ($uploaded.name -ne $asset.Name -or [long]$uploaded.size -ne (Get-Item -LiteralPath $asset.Path).Length) {
        Fail ("Upload verification failed for {0}." -f $asset.Name)
    }
    Write-Host ("Uploaded: {0} ({1} bytes)" -f $uploaded.name, $uploaded.size)
}

Write-Host ("Draft release is ready: {0}" -f $release.html_url)
Write-Host 'Review the title, release notes and assets, then publish it manually in GitHub.'
