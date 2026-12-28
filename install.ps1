param(
    [string]$AppRoot = '',
    [switch]$Restart,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'locate.ps1')
. (Join-Path $here 'html-patch.ps1')
$AppRoot = Resolve-QwenCodeAppRoot $AppRoot
$utf8 = New-Object System.Text.UTF8Encoding($false)
$index = Join-Path $AppRoot 'index.html'

if (-not (Test-Path -LiteralPath $index)) {
    throw "找不到 Qwen Code 的 Web Shell（$index）。请用 -AppRoot 指定 runtime\qwen-code\lib\web-shell 目录。"
}

Write-Host '[1/5] 生成 Qwen Code 首页（保留原版内容，仅追加皮肤入口）'
$html = [IO.File]::ReadAllText($index, $utf8)
# Remove an existing skin block / legacy debug hook, so install is idempotent.
$html = Remove-QwenSkinBlock -Html $html
$html = [regex]::Replace($html, '[ \t]*<script src="/assets/qwen-skin/(?:debug-dump|dom-dump)\.js"></script>[ \t]*\r?\n?', '')
if ($html -match 'QWEN_CODE_SKIN_START|qwen-skin/(?:debug-dump|dom-dump)') {
    throw '清理旧的皮肤注入标记失败。'
}
if ($html -notmatch '<div id="root"></div>') {
    throw 'index.html 结构不符合 Qwen Code Desktop 0.32.0，已中止（没有写入任何文件）。'
}
try {
    $newHtml = Add-QwenSkinBlock -Html $html -Lines (Get-QwenSkinInsertLines)
} catch {
    throw ("无法插入皮肤入口：" + $_.Exception.Message + " 安装中止。")
}
if ($newHtml -eq $html) { throw '皮肤入口没有写入 index.html，安装中止。' }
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

Write-Host '[3/5] 生成 vault 访问配置并检查文件'
$dataRoot = Join-Path $env:USERPROFILE '.qwen-code-skin'
$tokenPath = Join-Path $dataRoot 'vault-token'
New-Item -ItemType Directory -Path $dataRoot -Force | Out-Null
$token = ''
if (Test-Path -LiteralPath $tokenPath) {
    try { $token = ([IO.File]::ReadAllText($tokenPath, $utf8)).Trim() } catch { }
}
if ($token -notmatch '^[0-9a-f]{64}$') {
    $bytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $token = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    [IO.File]::WriteAllText($tokenPath, $token, $utf8)
    Write-Host '      已生成 vault 访问令牌（通过本地生成的 vault-config.js 下发给页面）'
} else {
    Write-Host '      沿用已有 vault 访问令牌'
}
# Snapshot of the effective desktop UI language.  Qwen Code merges
# general.language with precedence: system settings > workspace
# .qwen/settings.json > user ~/.qwen/settings.json > default "auto".
# Qwen Code Desktop's settings UI usually writes the workspace file, so the
# user file alone is not enough.  The running skin re-checks the live value
# through the vault on every panel open; this snapshot only seeds the first frame.
function Read-QwenLangFromFile {
    param([string]$Path)
    try {
        if (-not (Test-Path -LiteralPath $Path)) { return $null }
        $sj = [IO.File]::ReadAllText($Path, $utf8)
        try {
            $obj = $sj | ConvertFrom-Json
            $gen = $obj.general
            if ($gen -and ($gen.PSObject.Properties.Name -contains 'language')) {
                $val = $gen.language
                if ($null -ne $val) { return [string]$val }
            }
            return $null
        } catch {
            $m = [regex]::Match($sj, '"general"\s*:\s*\{[^{}]*"language"\s*:\s*"([^"]*)"')
            if ($m.Success) { return $m.Groups[1].Value }
            return $null
        }
    } catch { return $null }
}
$deskLang = ''
$langPaths = @()
if ($env:QWEN_CODE_SYSTEM_SETTINGS_PATH) {
    $langPaths += $env:QWEN_CODE_SYSTEM_SETTINGS_PATH
} else {
    $langPaths += (Join-Path $env:ProgramData 'qwen-code\settings.json')
}
$deskWorkspace = ''
try {
    $desktopState = Join-Path $env:APPDATA 'com.alibaba.qwen-code\desktop-state.json'
    if (Test-Path -LiteralPath $desktopState) {
        $ds = [IO.File]::ReadAllText($desktopState, $utf8) | ConvertFrom-Json
        if ($ds.workspace) { $deskWorkspace = [string]$ds.workspace }
    }
} catch { }
if (-not $deskWorkspace) { $deskWorkspace = Join-Path $env:USERPROFILE 'Documents\Qwen' }
$langPaths += (Join-Path $deskWorkspace '.qwen\settings.json')
$langPaths += (Join-Path $env:USERPROFILE '.qwen\settings.json')
foreach ($lp in $langPaths) {
    $langValue = Read-QwenLangFromFile -Path $lp
    if ($null -ne $langValue) {
        $langValue = ([string]$langValue).Trim()
        if ($langValue -and $langValue -notmatch '^auto$') { $deskLang = $langValue }
        break
    }
}
if ($deskLang -notmatch '^[A-Za-z0-9_-]{1,20}$') { $deskLang = '' }
$vaultConfig = "window.__QWEN_SKIN_VAULT__ = { origin: 'http://127.0.0.1:43177', token: '$token', deskLang: '$deskLang' };`n"
[IO.File]::WriteAllText((Join-Path $assetsDst 'vault-config.js'), $vaultConfig, $utf8)

$required = @(
    'qwen-skin.css', 'qwen-skin.js', 'qwen-skin-ambient.js', 'skinPack.js', 'themes.js', 'vault-config.js',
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
$nodeExe = Get-QwenCodeBundledNode $AppRoot
if (-not $nodeExe) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($nodeCmd) { $nodeExe = $nodeCmd.Source }
}
if ($nodeExe) {
    # Stop any previous vault instance (whether it was started from the repo or
    # from the stable server directory).
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match 'skin-vault\.cjs' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 350

    # Install-time copies only: the autostart entry and running service point at
    # this stable directory, never at the repository the user happened to run
    # install.ps1 from.  Moving or deleting the repo therefore cannot break it.
    $serverDir = Join-Path $dataRoot 'server'
    $serverScript = Join-Path $serverDir 'skin-vault.cjs'
    New-Item -ItemType Directory -Path $serverDir -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $here 'skin-vault.cjs') -Destination $serverScript -Force
    Copy-Item -LiteralPath (Join-Path $here 'skinPack.js') -Destination (Join-Path $serverDir 'skinPack.js') -Force

    Start-Process -FilePath $nodeExe -ArgumentList ('"' + $serverScript + '"') -WorkingDirectory $serverDir -WindowStyle Hidden | Out-Null
    $vaultOk = $false
    $pingUrl = 'http://127.0.0.1:43177/ping?token=' + $token
    for ($i = 0; $i -lt 20; $i++) {
        try {
            $ping = Invoke-WebRequest -UseBasicParsing -Uri $pingUrl -TimeoutSec 2
            if ($ping.StatusCode -eq 200) {
                $pong = $null
                try { $pong = $ping.Content | ConvertFrom-Json } catch { }
                if ($pong -and $pong.ok -and $pong.auth) { $vaultOk = $true; break }
            }
        } catch { }
        Start-Sleep -Milliseconds 200
    }
    if ($vaultOk) { Write-Host '      本地皮肤仓库已启动：http://127.0.0.1:43177（已启用令牌校验）' }
    else { Write-Warning '本地皮肤仓库没有响应或仍是旧版本；DIY 导入不可用，但内置 7 套主题不受影响。' }

    # 登录后自动启动（服务文件在稳定目录，仓库移动不影响它）；卸载时会移除。
    $vbs = Join-Path $dataRoot 'vault-launcher.vbs'
    $vbsText = @'
Set sh = CreateObject("WScript.Shell")
sh.Run """NODE_EXE"" ""VAULT_SCRIPT""", 0, False
'@
    $vbsText = $vbsText.Replace('NODE_EXE', $nodeExe).Replace('VAULT_SCRIPT', $serverScript)
    [IO.File]::WriteAllText($vbs, $vbsText, [Text.Encoding]::Unicode)
    $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    if (-not (Test-Path -LiteralPath $runKey)) { New-Item -Path $runKey -Force | Out-Null }
    Set-ItemProperty -Path $runKey -Name 'QwenCodeSkinVault' -Value ('wscript.exe "' + $vbs + '"')
} else {
    Write-Warning '没有找到 Node.js，本地皮肤仓库不会启动。'
}

if ($Restart) {
    Write-Host '[5/5] 重启 Qwen Code Desktop'
    $exe = Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $AppRoot)))) 'qwen-code-desktop.exe'
    if (-not (Test-Path -LiteralPath $exe)) {
        Write-Warning "没有找到 $exe，请手动重新打开 Qwen Code Desktop。"
    } else {
        $appProcs = @(Get-Process -Name 'qwen-code-desktop' -ErrorAction SilentlyContinue)
        if ($appProcs.Count -gt 0) {
            Write-Host '      正在请求 Qwen Code Desktop 正常退出…'
            foreach ($p in $appProcs) {
                try { [void]$p.CloseMainWindow() } catch { }
            }
            $deadline = (Get-Date).AddSeconds(10)
            while ((Get-Date) -lt $deadline) {
                if (@(Get-Process -Name 'qwen-code-desktop' -ErrorAction SilentlyContinue).Count -eq 0) { break }
                Start-Sleep -Milliseconds 250
            }
            $still = @(Get-Process -Name 'qwen-code-desktop' -ErrorAction SilentlyContinue)
            if ($still.Count -gt 0) {
                if ($Force) {
                    Write-Host '      10 秒内未退出，-Force 已指定：强制结束旧进程。'
                    $still | Stop-Process -Force -ErrorAction SilentlyContinue
                    Start-Sleep -Milliseconds 500
                } else {
                    Write-Warning 'Qwen Code Desktop 未在 10 秒内退出，未强制结束。请手动完全退出后重新打开（不要重复启动）；需要自动强杀请用 -Restart -Force。'
                }
            }
        }
        $appAlive = @(Get-Process -Name 'qwen-code-desktop' -ErrorAction SilentlyContinue).Count -gt 0
        if (-not $appAlive) {
            # 清理旧实例遗留的 Web 服务进程（正常退出时一般已随之结束）。
            Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
                Where-Object { $_.CommandLine -match 'Qwen Code Desktop\\runtime\\qwen-code\\lib\\cli-entry\.js' -and $_.CommandLine -match '\bserve\b' } |
                ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
            Start-Sleep -Milliseconds 300
            Start-Process -FilePath $exe | Out-Null
            Write-Host '      已重新启动，等它加载完就能看到新皮肤。'
        }
    }
} else {
    Write-Host '[5/5] 安装完成。请完全退出并重新打开 Qwen Code Desktop。'
}
Write-Host '用法：点左下角“皮肤”按钮，或按 Ctrl+Shift+K 打开换肤面板；Esc 关闭；面板里可切回原版外观。'
