param(
    [switch]$Install,
    [switch]$Restart,
    [switch]$Force,
    [switch]$NoZip
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'locate.ps1')

$node = $null
try {
    $detectedAppRoot = Resolve-QwenCodeAppRoot
    $node = Get-QwenCodeBundledNode $detectedAppRoot
} catch { }
if (-not $node) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { $node = $cmd.Source }
}
if (-not $node -or -not (Test-Path -LiteralPath $node)) { throw '没有找到 Node.js，无法运行检查。' }
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

Write-Host '[1/3] 语法检查 + 静态校验'
foreach ($js in 'qwen-skin.js', 'themes.js', 'qwen-skin-ambient.js', 'skinPack.js', 'skin-vault.cjs', 'test-vault-auth.cjs', 'test-skinpack.cjs', 'test-ui\run-ui-tests.cjs') {
    & $node --check (Join-Path $here $js)
    if ($LASTEXITCODE -ne 0) { throw "语法检查失败：$js" }
}
& $node (Join-Path $here 'validate.cjs')
if ($LASTEXITCODE -ne 0) { throw '静态校验失败，未打包。' }
Write-Host '      skinPack slug / id 自检'
& $node (Join-Path $here 'test-skinpack.cjs')
if ($LASTEXITCODE -ne 0) { throw 'skinPack slug / id 自检失败，未安装。' }
Write-Host '      HTML 注入/卸载字节级往返自检'
& $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here 'test-roundtrip.ps1')
if ($LASTEXITCODE -ne 0) { throw 'HTML 往返自检失败，未安装。' }
Write-Host '      install.ps1 崩溃恢复 / 安装日志 / 令牌回滚自检'
& $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $here 'test-install-recovery.ps1')
if ($LASTEXITCODE -ne 0) { throw 'install.ps1 崩溃恢复自检失败，未安装。' }
Write-Host '      vault 令牌 / Host / Origin 自检'
& $node (Join-Path $here 'test-vault-auth.cjs')
if ($LASTEXITCODE -ne 0) { throw 'vault 鉴权自检失败，未安装。' }
Write-Host '      UI 无头浏览器回归自检（找不到 Edge/Chrome 时跳过）'
& $node (Join-Path $here 'test-ui\run-ui-tests.cjs')
if ($LASTEXITCODE -ne 0) { throw 'UI 回归自检失败，未安装。' }

if ($Install -or $Restart) {
    Write-Host '[2/3] 安装到 Qwen Code Web Shell'
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $here 'install.ps1'))
    if ($Restart) { $a += '-Restart' }
    if ($Force) { $a += '-Force' }
    & $ps @a
    if ($LASTEXITCODE -ne 0) { throw 'install.ps1 执行失败。' }
} else {
    Write-Host '[2/3] 跳过安装（加 -Install / -Restart 可同时部署）'
}

if (-not $NoZip) {
    Write-Host '[3/3] 重建发布包'
    $zip = Join-Path (Split-Path -Parent $here) 'qwen-code-skin.zip'
    if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $files = Get-ChildItem -LiteralPath $here -Recurse -File -Force |
        Where-Object {
            $relative = $_.FullName.Substring($here.Length + 1)
            $relative -notmatch '^\.git(\\|$)' -and $_.Name -notmatch '^(\.DS_Store|Thumbs\.db)$'
        } |
        Sort-Object FullName
    $stream = [IO.File]::Open($zip, [IO.FileMode]::Create)
    $archive = New-Object IO.Compression.ZipArchive($stream, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in $files) {
            # ZIP spec requires forward slashes. Use a stable top-level folder
            # regardless of what the local checkout directory is called.
            $entry = 'qwen-code-skin/' + $file.FullName.Substring($here.Length + 1).Replace('\', '/')
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $entry, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
        }
    } finally { $archive.Dispose(); $stream.Dispose() }
    $size = (Get-Item -LiteralPath $zip).Length
    $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
    Write-Host ("      已生成：{0}" -f $zip)
    Write-Host ("      {0:N0} 字节  SHA256 {1}" -f $size, $hash)
} else {
    Write-Host '[3/3] 跳过打包'
}
Write-Host '完成。'
