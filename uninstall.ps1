param(
    [string]$AppRoot = ''
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'locate.ps1')
. (Join-Path $here 'html-patch.ps1')
$AppRoot = Resolve-QwenCodeAppRoot $AppRoot
$utf8 = New-Object System.Text.UTF8Encoding($false)
$index = Join-Path $AppRoot 'index.html'
if (-not (Test-Path -LiteralPath $index)) { throw "找不到 $index，请用 -AppRoot 指定目录。" }

$html = [IO.File]::ReadAllText($index, $utf8)
$html = Remove-QwenSkinBlock -Html $html
$html = [regex]::Replace($html, '[ \t]*<script src="/assets/qwen-skin/(?:debug-dump|dom-dump)\.js"></script>[ \t]*\r?\n?', '')
[IO.File]::WriteAllText($index, $html, $utf8)

$gzPath = "$index.gz"
$bytes = [IO.File]::ReadAllBytes($index)
$fileStream = [IO.File]::Create($gzPath)
$gzip = New-Object System.IO.Compression.GZipStream($fileStream, [System.IO.Compression.CompressionLevel]::Optimal)
try { $gzip.Write($bytes, 0, $bytes.Length) } finally { $gzip.Dispose(); $fileStream.Dispose() }

$assets = Join-Path $AppRoot 'assets\qwen-skin'
if (Test-Path -LiteralPath $assets) { Remove-Item -LiteralPath $assets -Recurse -Force }

# Stop the local skin vault and remove its generated login entry.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match 'skin-vault\.cjs' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (Test-Path -LiteralPath $runKey) { Remove-ItemProperty -Path $runKey -Name 'QwenCodeSkinVault' -ErrorAction SilentlyContinue }

# Remove installer-generated runtime copies only.  User data in vault\ and the
# pre-install backup stay untouched.
$dataRoot = Join-Path $env:USERPROFILE '.qwen-code-skin'
$vbs = Join-Path $dataRoot 'vault-launcher.vbs'
if (Test-Path -LiteralPath $vbs) { Remove-Item -LiteralPath $vbs -Force -ErrorAction SilentlyContinue }
$serverDir = Join-Path $dataRoot 'server'
if (Test-Path -LiteralPath $serverDir) { Remove-Item -LiteralPath $serverDir -Recurse -Force -ErrorAction SilentlyContinue }
$tokenPath = Join-Path $dataRoot 'vault-token'
if (Test-Path -LiteralPath $tokenPath) { Remove-Item -LiteralPath $tokenPath -Force -ErrorAction SilentlyContinue }

Write-Host '已卸载千问大小姐皮肤并恢复原始 index.html（按字节还原）。请完全退出并重新打开 Qwen Code Desktop。'
Write-Host '（皮肤主题选择仍保存在本机 WebView 的 localStorage 中，下次安装会沿用；原版外观不受影响。自定义皮肤数据 vault\ 保留。）'
