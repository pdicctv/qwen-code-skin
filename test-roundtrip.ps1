$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'html-patch.ps1')
$utf8 = New-Object System.Text.UTF8Encoding($false)

$source = Join-Path $here 'app-backup\index.html'
if (-not (Test-Path -LiteralPath $source)) { throw "Missing reference index.html: $source" }
$original = [IO.File]::ReadAllText($source, $utf8)
$lines = Get-QwenSkinInsertLines

if ($original.Contains('QWEN_CODE_SKIN_START')) { throw 'Reference app-backup/index.html already contains a skin block.' }

function Get-FileSha256 {
    param([string]$Path)
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Assert-NoUtf8Bom {
    param([string]$Path)
    $bytes = [IO.File]::ReadAllBytes($Path)
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
        throw ("Unexpected UTF-8 BOM after write: $Path")
    }
}

$hasCrlf = $original.Contains("`r`n")
$variants = @(
    @{
        Name = $(if ($hasCrlf) { 'app-backup as-is (CRLF)' } else { 'app-backup as-is (LF)' })
        SourceCopy = $true
        Text = ''
    },
    @{
        Name = $(if ($hasCrlf) { 'LF-normalized original' } else { 'CRLF-normalized original' })
        SourceCopy = $false
        Text = $(if ($hasCrlf) { $original.Replace("`r`n", "`n") } else { $original.Replace("`n", "`r`n") })
    }
)

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('qwen-skin-roundtrip-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
$passed = 0
try {
    foreach ($variant in $variants) {
        $dir = Join-Path $tempRoot ('variant-' + $passed)
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $baseFile = Join-Path $dir 'base.html'
        if ($variant.SourceCopy) {
            Copy-Item -LiteralPath $source -Destination $baseFile -Force
        } else {
            [IO.File]::WriteAllText($baseFile, $variant.Text, $utf8)
        }
        $baseHash = Get-FileSha256 $baseFile

        # Read from disk exactly like install.ps1 does, then inject the block.
        $text = [IO.File]::ReadAllText($baseFile, $utf8)
        if ($text.Contains('QWEN_CODE_SKIN_START')) { throw ($variant.Name + ': reference unexpectedly contains a skin block') }
        $installed = Add-QwenSkinBlock -Html $text -Lines $lines
        if ([regex]::Matches($installed, 'QWEN_CODE_SKIN_START').Count -ne 1) { throw ($variant.Name + ': marker count is not 1 after install') }
        if ($installed -ceq $text) { throw ($variant.Name + ': install did not change the file') }

        $installedFile = Join-Path $dir 'installed.html'
        [IO.File]::WriteAllText($installedFile, $installed, $utf8)
        Assert-NoUtf8Bom $installedFile
        if ([IO.File]::ReadAllText($installedFile, $utf8) -cne $installed) { throw ($variant.Name + ': installed file did not read back identically') }
        $installedHash = Get-FileSha256 $installedFile
        if ($installedHash -eq $baseHash) { throw ($variant.Name + ': installed SHA-256 matches the original') }

        $restored = Remove-QwenSkinBlock -Html $installed
        if ($restored -cne $text) { throw ($variant.Name + ': uninstall did not restore the original string') }
        $restoredFile = Join-Path $dir 'restored.html'
        [IO.File]::WriteAllText($restoredFile, $restored, $utf8)
        Assert-NoUtf8Bom $restoredFile
        $restoredHash = Get-FileSha256 $restoredFile
        if ($restoredHash -ne $baseHash) { throw ($variant.Name + ': restored SHA-256 does not match the original') }

        # A second install (what install.ps1 does after an older installation) must
        # produce exactly the same bytes on disk, not drift by whitespace each time.
        $second = Add-QwenSkinBlock -Html (Remove-QwenSkinBlock -Html $installed) -Lines $lines
        if ($second -cne $installed) { throw ($variant.Name + ': reinstall is not byte-identical') }
        $secondFile = Join-Path $dir 'reinstalled.html'
        [IO.File]::WriteAllText($secondFile, $second, $utf8)
        Assert-NoUtf8Bom $secondFile
        if ((Get-FileSha256 $secondFile) -ne $installedHash) { throw ($variant.Name + ': reinstalled SHA-256 does not match the first install') }

        # Removing twice must also be a no-op.
        if ((Remove-QwenSkinBlock -Html $restored) -cne $text) { throw ($variant.Name + ': second uninstall changed the file') }

        Write-Host ('  OK  {0}: disk UTF-8 install -> uninstall -> SHA-256 original; reinstall SHA-256 identical' -f $variant.Name)
        $passed++
    }
    Write-Host ("HTML round-trip passed for {0} variants (disk SHA-256 verified, no BOM)." -f $passed)
} finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
