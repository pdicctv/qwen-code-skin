$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'html-patch.ps1')
$utf8 = New-Object System.Text.UTF8Encoding($false)

$source = Join-Path $here 'app-backup\index.html'
if (-not (Test-Path -LiteralPath $source)) { throw "Missing reference index.html: $source" }
$original = [IO.File]::ReadAllText($source, $utf8)
$lines = Get-QwenSkinInsertLines

if ($original -match 'QWEN_CODE_SKIN_START') { throw 'Reference app-backup/index.html already contains a skin block.' }

$hasCrlf = $original.Contains("`r`n")
$variants = @(
    @{ Name = $(if ($hasCrlf) { 'app-backup as-is (CRLF)' } else { 'app-backup as-is (LF)' }); Text = $original },
    @{ Name = $(if ($hasCrlf) { 'LF-normalized original' } else { 'CRLF-normalized original' }); Text = $(if ($hasCrlf) { $original.Replace("`r`n", "`n") } else { $original.Replace("`n", "`r`n") }) }
)
$passed = 0
foreach ($variant in $variants) {
    $text = $variant.Text
    $installed = Add-QwenSkinBlock -Html $text -Lines $lines
    if ([regex]::Matches($installed, 'QWEN_CODE_SKIN_START').Count -ne 1) { throw ($variant.Name + ': marker count is not 1 after install') }
    if ($installed -ceq $text) { throw ($variant.Name + ': install did not change the file') }

    $restored = Remove-QwenSkinBlock -Html $installed
    if ($restored -cne $text) { throw ($variant.Name + ': uninstall did not restore the original byte-for-byte') }

    # A second install (what install.ps1 does after an older installation) must
    # produce exactly the same bytes, not drift by whitespace each time.
    $second = Add-QwenSkinBlock -Html (Remove-QwenSkinBlock -Html $installed) -Lines $lines
    if ($second -cne $installed) { throw ($variant.Name + ': reinstall is not byte-identical') }

    # Removing twice must also be a no-op.
    if ((Remove-QwenSkinBlock -Html $restored) -cne $text) { throw ($variant.Name + ': second uninstall changed the file') }

    Write-Host ('  OK  {0}: install -> uninstall -> original; reinstall is byte-identical' -f $variant.Name)
    $passed++
}
Write-Host ("HTML round-trip passed for {0} variants." -f $passed)
