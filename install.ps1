param(
    [string]$AppRoot = '',
    [switch]$Restart
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'locate.ps1')
$AppRoot = Resolve-QwenCodeAppRoot $AppRoot
$utf8 = New-Object System.Text.UTF8Encoding($false)
$index = Join-Path $AppRoot 'index.html'

if (-not (Test-Path -LiteralPath $index)) {
    throw "找不到 Qwen Code 的 Web Shell（$index）。请用 -AppRoot 指定 runtime\qwen-code\lib\web-shell 目录。"
}

Write-Host '[1/5] 生成 Qwen Code 首页（保留原版内容，仅追加皮肤入口）'
$html = [IO.File]::ReadAllText($index, $utf8)
# Remove an existing skin block / legacy debug hook, so install is idempotent.
$html = [regex]::Replace($html, '[ \t]*<!--\s*QWEN_CODE_SKIN_START\s*-->[\s\S]*?<!--\s*QWEN_CODE_SKIN_END\s*-->[ \t]*\r?\n?', '')
$html = [regex]::Replace($html, '[ \t]*<script src="/assets/qwen-skin/(?:debug-dump|dom-dump)\.js"></script>[ \t]*\r?\n?', '')
if ($html -match 'QWEN_CODE_SKIN_START|qwen-skin/(?:debug-dump|dom-dump)') {
    throw '清理旧的皮肤注入标记失败。'
}
if ($html -notmatch '<div id="root"></div>') {
    throw 'index.html 结构不符合 Qwen Code Desktop 0.32.0，已中止（没有写入任何文件）。'
}

$insertLines = @(
    '<!-- QWEN_CODE_SKIN_START -->',
    '<link rel="stylesheet" href="/assets/qwen-skin/qwen-skin.css">',
    '<script src="/assets/qwen-skin/themes.js"></script>',
    '<script src="/assets/qwen-skin/qwen-skin-ambient.js"></script>',
    '<script src="/assets/qwen-skin/skinPack.js"></script>',
    '<script src="/assets/qwen-skin/qwen-skin.js"></script>',
    '<!-- QWEN_CODE_SKIN_END -->'
)
$newHtml = $html.Replace('</head>', ($insertLines -join "`n") + "`n</head>")
if ($newHtml -eq $html) { throw 'index.html 中没有找到 </head>，安装中止。' }
[IO.File]::WriteAllText($index, $newHtml, $utf8)

# The server prefers index.html.gz when the browser sends Accept-Encoding: gzip.
$gzPath = "$index.gz"
$bytes = [IO.File]::ReadAllBytes($index)
$fileStream = [IO.File]::Create($gzPath)
$gzip = New-Object System.IO.Compression.GZipStream($fileStream, [System.IO.Compression.CompressionLevel]::Optimal)
try {
    $gzip.Write($bytes, 0, $bytes.Length)
} finally {
    $gzip.Dispose()
    $fileStream.Dispose()
}

Write-Host '[2/5] 复制皮肤程序与素材'
$assetsDst = Join-Path $AppRoot 'assets\qwen-skin'
if (Test-Path -LiteralPath $assetsDst) { Remove-Item -LiteralPath $assetsDst -Recurse -Force }
New-Item -ItemType Directory -Path $assetsDst -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $here 'qwen-skin.css') -Destination $assetsDst -Force
Copy-Item -LiteralPath (Join-Path $here 'qwen-skin.js') -Destination $assetsDst -Force
Copy-Item -LiteralPath (Join-Path $here 'qwen-skin-ambient.js') -Destination $assetsDst -Force
Copy-Item -LiteralPath (Join-Path $here 'skinPack.js') -Destination $assetsDst -Force
Copy-Item -LiteralPath (Join-Path $here 'themes.js') -Destination $assetsDst -Force
Copy-Item -Path (Join-Path $here 'assets\*') -Destination $assetsDst -Recurse -Force

Write-Host '[3/5] 检查文件'
$required = @(
    'qwen-skin.css', 'qwen-skin.js', 'qwen-skin-ambient.js', 'skinPack.js', 'themes.js',
    'themes\sakura-twilight\wallpaper.jpg',
    'shared\mascot-chibi.png', 'shared\mascot-fullbody.png', 'shared\mascot-fullbody-alt.png',
    'shared\intro-porcelain.png', 'shared\intro-velvet.jpg'
)
foreach ($rel in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $assetsDst $rel))) { throw "缺少文件：$rel" }
}
$check = [regex]::Matches($newHtml, 'QWEN_CODE_SKIN_START').Count
if ($check -ne 1) { throw 'index.html 中的皮肤标记数量不正确。' }
Write-Host ("      皮肤文件已就位：$assetsDst")
Write-Host ("      index.html {0} 字节；index.html.gz {1} 字节" -f (Get-Item -LiteralPath $index).Length, (Get-Item -LiteralPath $gzPath).Length)

Write-Host '[4/5] 启动本地皮肤仓库（DIY 导入 / 跨重启保存）'
$vaultScript = Join-Path $here 'skin-vault.cjs'
$nodeExe = Get-QwenCodeBundledNode $AppRoot
if (-not $nodeExe) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($nodeCmd) { $nodeExe = $nodeCmd.Source }
}
if ($nodeExe -and (Test-Path -LiteralPath $vaultScript)) {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match 'skin-vault\.cjs' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 350
    Start-Process -FilePath $nodeExe -ArgumentList ('"' + $vaultScript + '"') -WorkingDirectory $here -WindowStyle Hidden | Out-Null
    $vaultOk = $false
    for ($i = 0; $i -lt 20; $i++) {
        try {
            $ping = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:43177/ping' -TimeoutSec 2
            if ($ping.StatusCode -eq 200) { $vaultOk = $true; break }
        } catch { }
        Start-Sleep -Milliseconds 200
    }
    if ($vaultOk) { Write-Host '      本地皮肤仓库已启动：http://127.0.0.1:43177' }
    else { Write-Warning '本地皮肤仓库没有响应；DIY 导入不可用，但内置 7 套主题不受影响。' }

    # 登录后自动启动（压缩后的自定义皮肤仍可用）；卸载时会移除。
    $autoDir = Join-Path $env:USERPROFILE '.qwen-code-skin'
    New-Item -ItemType Directory -Path $autoDir -Force | Out-Null
    $vbs = Join-Path $autoDir 'vault-launcher.vbs'
    $vbsText = @'
Set sh = CreateObject("WScript.Shell")
sh.Run """NODE_EXE"" ""VAULT_SCRIPT""", 0, False
'@
    $vbsText = $vbsText.Replace('NODE_EXE', $nodeExe).Replace('VAULT_SCRIPT', $vaultScript)
    [IO.File]::WriteAllText($vbs, $vbsText, [Text.Encoding]::Unicode)
    $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    if (-not (Test-Path -LiteralPath $runKey)) { New-Item -Path $runKey -Force | Out-Null }
    Set-ItemProperty -Path $runKey -Name 'QwenCodeSkinVault' -Value ('wscript.exe "' + $vbs + '"')
} else {
    Write-Warning '没有找到 Node.js 或 skin-vault.cjs；DIY 导入与持久化暂不可用。'
}

if ($Restart) {
    Write-Host '[5/5] 重启 Qwen Code Desktop'
    $exe = Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $AppRoot)))) 'qwen-code-desktop.exe'
    Get-Process -Name 'qwen-code-desktop' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'Qwen Code Desktop\\runtime\\qwen-code\\lib\\cli-entry\.js' -and $_.CommandLine -match '\bserve\b' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 500
    if (Test-Path -LiteralPath $exe) { Start-Process -FilePath $exe | Out-Null; Write-Host '      已重启，等它加载完就能看到新皮肤。' }
    else { Write-Warning "没有找到 $exe，请手动重新打开 Qwen Code Desktop。" }
} else {
    Write-Host '[5/5] 安装完成。请完全退出并重新打开 Qwen Code Desktop。'
}
Write-Host '用法：点右下角“皮肤”按钮，或按 Ctrl+Shift+K 打开换肤面板；Esc 关闭；面板里可切回原版外观。'
