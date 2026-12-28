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

# ---------------------------------------------------------------------------
# Local helpers
# ---------------------------------------------------------------------------
function Get-Utf8Bytes {
    param(
        [Parameter(Mandatory = $true)]
        [AllowEmptyString()]
        [string]$Text,
        [bool]$WithBom = $false
    )
    $enc = New-Object System.Text.UTF8Encoding($WithBom)
    $body = $enc.GetBytes($Text)
    if ($WithBom) { return ,([byte[]]($enc.GetPreamble() + $body)) }
    return ,([byte[]]$body)
}

function Get-GzipBytes {
    param(
        [Parameter(Mandatory = $true)]
        [byte[]]$Bytes
    )
    $ms = New-Object System.IO.MemoryStream
    try {
        $gz = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionLevel]::Optimal, $true)
        try { $gz.Write($Bytes, 0, $Bytes.Length) } finally { $gz.Dispose() }
        $result = $ms.ToArray()
    } finally {
        $ms.Dispose()
    }
    return ,([byte[]]$result)
}

# Write bytes to a temp file next to the destination, flush it to disk, then
# put it in place with one rename/replace.  Temp files never cross volumes.
function Write-BytesAtomic {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path,
        [Parameter(Mandatory = $true)]
        [byte[]]$Bytes
    )
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path -LiteralPath $parent -PathType Container)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    $tmp = Join-Path $parent ('.' + (Split-Path -Leaf $Path) + '.qwen-skin-tmp-' + [guid]::NewGuid().ToString('N'))
    $stream = $null
    try {
        $stream = [IO.File]::Open($tmp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        $stream.Write($Bytes, 0, $Bytes.Length)
        $stream.Flush($true)
        $stream.Dispose()
        $stream = $null
        if (Test-Path -LiteralPath $Path) {
            # [NullString]::Value passes a real null (plain $null becomes an
            # empty backup path and makes File.Replace fail with "illegal form").
            [IO.File]::Replace($tmp, $Path, [NullString]::Value)
        } else {
            [IO.File]::Move($tmp, $Path)
        }
    } catch {
        if ($stream) { try { $stream.Dispose() } catch { } }
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
        throw
    }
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

# ---------------------------------------------------------------------------
# [1/5] Read the current shell, derive the genuine unskinned original and the
# new HTML.  Nothing under AppRoot is written in this step.
# ---------------------------------------------------------------------------
Write-Host '[1/5] 生成 Qwen Code 首页（保留原版内容，仅追加皮肤入口）'
$rawIndex = [IO.File]::ReadAllBytes($index)
$indexHasBom = ($rawIndex.Length -ge 3 -and $rawIndex[0] -eq 0xEF -and $rawIndex[1] -eq 0xBB -and $rawIndex[2] -eq 0xBF)
$html = [IO.File]::ReadAllText($index, $utf8)
# Remove an existing skin block / legacy debug hook, so install is idempotent
# and the pre-install backup below is a genuine unskinned copy.
$html = Remove-QwenSkinBlock -Html $html
$html = [regex]::Replace($html, '[ \t]*<script src="/assets/qwen-skin/(?:debug-dump|dom-dump)\.js"></script>[ \t]*\r?\n?', '')
if ($html -match 'QWEN_CODE_SKIN_START|qwen-skin/(?:debug-dump|dom-dump)') {
    throw '清理旧的皮肤注入标记失败。'
}
if ($html -notmatch '<div id="root"></div>') {
    throw 'index.html 结构不符合 Qwen Code Desktop 0.33.1，已中止（没有写入任何文件）。'
}
try {
    $newHtml = Add-QwenSkinBlock -Html $html -Lines (Get-QwenSkinInsertLines)
} catch {
    throw ("无法插入皮肤入口：" + $_.Exception.Message + " 安装中止。")
}
if ($newHtml -eq $html) { throw '皮肤入口没有写入 index.html，安装中止。' }
if ([regex]::Matches($newHtml, 'QWEN_CODE_SKIN_START').Count -ne 1) {
    throw 'index.html 中的皮肤标记数量不正确（安装前校验失败，没有修改任何官方文件）。'
}
# Keep the original BOM/newline convention; the gzip member is built from the
# exact bytes that index.html will contain.
$newIndexBytes = Get-Utf8Bytes -Text $newHtml -WithBom $indexHasBom
$gzBytes = Get-GzipBytes -Bytes $newIndexBytes

$dataRoot = Join-Path $env:USERPROFILE '.qwen-code-skin'
$backupDir = Join-Path $dataRoot 'backup-before-install'
$backupPath = Join-Path $backupDir 'index.html'
$tokenPath = Join-Path $dataRoot 'vault-token'
$assetsRoot = Join-Path $AppRoot 'assets'
$assetsDst = Join-Path $assetsRoot 'qwen-skin'
$gzPath = "$index.gz"
$stamp = [guid]::NewGuid().ToString('N')
$stagingDir = Join-Path $assetsRoot ('.qwen-skin-staging-' + $stamp)
$oldAssetsDir = Join-Path $assetsRoot ('.qwen-skin-old-' + $stamp)
$skinFiles = @('qwen-skin.css', 'qwen-skin.js', 'qwen-skin-ambient.js', 'skinPack.js', 'themes.js')
$required = @(
    'qwen-skin.css', 'qwen-skin.js', 'qwen-skin-ambient.js', 'skinPack.js', 'themes.js', 'vault-config.js',
    'themes\sakura-twilight\wallpaper.jpg',
    'shared\mascot-chibi.png', 'shared\mascot-fullbody.png', 'shared\mascot-fullbody-alt.png',
    'shared\intro-porcelain.png', 'shared\intro-velvet.jpg'
)

$createdAssetsRoot = $false
$oldAssetsMoved = $false
$newAssetsPlaced = $false
$indexReplaced = $false
$gzReplaced = $false
$hadOldAssets = $false
$hadGz = $false
$oldIndexBytes = $null
$oldGzBytes = $null
$token = ''
$newToken = $false

# ---------------------------------------------------------------------------
# Preparation is complete only after every input file is staged and validated.
# The official index.html / index.html.gz / assets\qwen-skin are not touched
# until the commit try block near the end of this section.
# ---------------------------------------------------------------------------
try {
    Write-Host '[2/5] 复制皮肤程序与素材'

    # Fail before touching the installed app if any source file is missing.
    $sourceFiles = New-Object System.Collections.Generic.List[object]
    $seen = @{}
    foreach ($name in $skinFiles) {
        $src = Join-Path $here $name
        if (-not (Test-Path -LiteralPath $src -PathType Leaf)) {
            throw "缺少文件：$name（安装中止，没有修改任何官方文件）"
        }
        [void]$sourceFiles.Add([pscustomobject]@{ Source = $src; Rel = $name })
    }
    $assetsSource = Join-Path $here 'assets'
    if (-not (Test-Path -LiteralPath $assetsSource -PathType Container)) {
        throw '缺少皮肤素材目录：assets（安装中止，没有修改任何官方文件）'
    }
    foreach ($f in @(Get-ChildItem -LiteralPath $assetsSource -Recurse -File -Force | Sort-Object FullName)) {
        $rel = $f.FullName.Substring($assetsSource.Length + 1)
        [void]$sourceFiles.Add([pscustomobject]@{ Source = $f.FullName; Rel = $rel })
    }
    foreach ($f in $sourceFiles) {
        $key = ([string]$f.Rel).ToLowerInvariant()
        if ($seen.ContainsKey($key)) {
            throw "皮肤文件清单存在重复项：$($f.Rel)（安装中止，没有修改任何官方文件）"
        }
        $seen[$key] = $true
    }
    foreach ($rel in $required) {
        if ($rel -eq 'vault-config.js') { continue }
        if (-not $seen.ContainsKey($rel.ToLowerInvariant())) {
            throw "缺少文件：$rel（安装中止，没有修改任何官方文件）"
        }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $here 'skin-vault.cjs') -PathType Leaf)) {
        throw '缺少文件：skin-vault.cjs（安装中止，没有修改任何官方文件）'
    }

    # Stage every web asset plus the generated vault-config.js in a sibling
    # temp directory, so the official assets\qwen-skin stays untouched until
    # the swap.  Staging lives next to the final directory so the swap is a
    # same-volume rename.
    if (-not (Test-Path -LiteralPath $assetsRoot -PathType Container)) {
        New-Item -ItemType Directory -Path $assetsRoot -Force | Out-Null
        $createdAssetsRoot = $true
    }
    New-Item -ItemType Directory -Path $stagingDir -Force | Out-Null
    foreach ($f in $sourceFiles) {
        $dest = Join-Path $stagingDir $f.Rel
        $destDir = Split-Path -Parent $dest
        if (-not (Test-Path -LiteralPath $destDir -PathType Container)) {
            New-Item -ItemType Directory -Path $destDir -Force | Out-Null
        }
        Copy-Item -LiteralPath $f.Source -Destination $dest -Force
    }

    Write-Host '[3/5] 生成 vault 访问配置并检查文件'
    if (Test-Path -LiteralPath $tokenPath) {
        try { $token = ([IO.File]::ReadAllText($tokenPath, $utf8)).Trim() } catch { }
    }
    if ($token -notmatch '^[0-9a-f]{64}$') {
        $tokenBytes = New-Object byte[] 32
        $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($tokenBytes) } finally { $rng.Dispose() }
        $token = -join ($tokenBytes | ForEach-Object { $_.ToString('x2') })
        $newToken = $true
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
    [IO.File]::WriteAllText((Join-Path $stagingDir 'vault-config.js'), $vaultConfig, $utf8)

    foreach ($rel in $required) {
        if (-not (Test-Path -LiteralPath (Join-Path $stagingDir $rel) -PathType Leaf)) { throw "缺少文件：$rel" }
    }
    if ([regex]::Matches($newHtml, 'QWEN_CODE_SKIN_START').Count -ne 1) {
        throw 'index.html 中的皮肤标记数量不正确。'
    }

    if ($newToken) {
        # Persist the token before the commit so a failure here still leaves the
        # official files untouched.  The staged vault-config.js already uses it.
        Write-BytesAtomic -Path $tokenPath -Bytes (Get-Utf8Bytes -Text $token)
        Write-Host '      已生成 vault 访问令牌（通过本地生成的 vault-config.js 下发给页面）'
    } else {
        Write-Host '      沿用已有 vault 访问令牌'
    }

    # Refresh the genuine unskinned backup from the current shell before any
    # official file is changed.  $html already has our skin block removed.
    $backupBytes = Get-Utf8Bytes -Text $html -WithBom $indexHasBom
    Write-BytesAtomic -Path $backupPath -Bytes $backupBytes
    Write-Host ("      已刷新原版 index.html 备份：$backupPath")

    # Snapshot the previous official state for rollback.  The old assets
    # directory is kept in a sibling .qwen-skin-old-<guid> until success.
    $oldIndexBytes = [IO.File]::ReadAllBytes($index)
    $hadGz = Test-Path -LiteralPath $gzPath -PathType Leaf
    if ($hadGz) { $oldGzBytes = [IO.File]::ReadAllBytes($gzPath) }
    $hadOldAssets = Test-Path -LiteralPath $assetsDst

    try {
        # ---- commit: assets, then index.html, then index.html.gz ----
        if ($hadOldAssets) {
            [IO.Directory]::Move($assetsDst, $oldAssetsDir)
            $oldAssetsMoved = $true
        }
        [IO.Directory]::Move($stagingDir, $assetsDst)
        $newAssetsPlaced = $true

        Write-BytesAtomic -Path $index -Bytes $newIndexBytes
        $indexReplaced = $true
        Write-BytesAtomic -Path $gzPath -Bytes $gzBytes
        $gzReplaced = $true

        # Verify the committed state before dropping the old assets.
        $installedHtml = [IO.File]::ReadAllText($index, $utf8)
        if ([regex]::Matches($installedHtml, 'QWEN_CODE_SKIN_START').Count -ne 1) {
            throw 'index.html 中的皮肤标记数量不正确。'
        }
        foreach ($rel in $required) {
            if (-not (Test-Path -LiteralPath (Join-Path $assetsDst $rel) -PathType Leaf)) { throw "缺少文件：$rel" }
        }
        if (-not (Test-Path -LiteralPath $gzPath -PathType Leaf)) { throw 'index.html.gz 生成失败。' }
        if ((Get-Item -LiteralPath $gzPath).Length -le 0) { throw 'index.html.gz 为空。' }
    } catch {
        $commitFailure = $_.Exception.Message
        $rollbackErrors = @()

        # Roll back in reverse order.  Each piece is independent so one failed
        # restore does not prevent the others from being attempted.
        try {
            if ($gzReplaced) {
                if ($hadGz) {
                    Write-BytesAtomic -Path $gzPath -Bytes $oldGzBytes
                } elseif (Test-Path -LiteralPath $gzPath) {
                    Remove-Item -LiteralPath $gzPath -Force
                }
                $gzReplaced = $false
            }
        } catch {
            $rollbackErrors += ('index.html.gz: ' + $_.Exception.Message)
        }
        try {
            if ($indexReplaced) {
                Write-BytesAtomic -Path $index -Bytes $oldIndexBytes
                $indexReplaced = $false
            }
        } catch {
            $rollbackErrors += ('index.html: ' + $_.Exception.Message)
        }
        try {
            if ($newAssetsPlaced) {
                if (Test-Path -LiteralPath $assetsDst) {
                    if (Test-Path -LiteralPath $stagingDir) {
                        Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction Stop
                    }
                    [IO.Directory]::Move($assetsDst, $stagingDir)
                }
                $newAssetsPlaced = $false
            }
            if ($oldAssetsMoved) {
                if (Test-Path -LiteralPath $assetsDst) { throw "目标目录仍被占用：$assetsDst" }
                [IO.Directory]::Move($oldAssetsDir, $assetsDst)
                $oldAssetsMoved = $false
            }
        } catch {
            $rollbackErrors += ('assets\qwen-skin: ' + $_.Exception.Message)
        }
        if ($rollbackErrors.Count -gt 0) {
            throw ("安装失败并已尝试回滚；回滚未完全成功，原皮肤目录保留在 $oldAssetsDir。失败原因：" + $commitFailure + "；回滚错误：" + ($rollbackErrors -join '；'))
        }
        throw ("安装失败，已回滚到安装前状态：" + $commitFailure)
    }

    # Success.  Clean up the old assets only now; failure to clean them up is a
    # warning, not a reason to roll back a completed install.
    if ($oldAssetsMoved) {
        try {
            Remove-Item -LiteralPath $oldAssetsDir -Recurse -Force -ErrorAction Stop
            $oldAssetsMoved = $false
        } catch {
            Write-Warning ("旧皮肤目录清理失败，已保留：$oldAssetsDir（不影响本次安装）")
        }
    }
    Write-Host ("      皮肤文件已就位：$assetsDst")
    Write-Host ("      index.html {0} 字节；index.html.gz {1} 字节" -f (Get-Item -LiteralPath $index).Length, (Get-Item -LiteralPath $gzPath).Length)
} finally {
    # Any staging directory still present here is either from a failed
    # preparation or the attempted-new assets moved back during rollback.
    if (Test-Path -LiteralPath $stagingDir) {
        try {
            Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction Stop
        } catch {
            Write-Warning ("临时目录清理失败：" + $stagingDir)
        }
    }
    if ($createdAssetsRoot -and (Test-Path -LiteralPath $assetsRoot -PathType Container)) {
        try {
            if (@(Get-ChildItem -LiteralPath $assetsRoot -Force).Count -eq 0) {
                Remove-Item -LiteralPath $assetsRoot -Force -ErrorAction Stop
            }
        } catch { }
    }
}

Write-Host '[4/5] 启动本地皮肤仓库（DIY 导入 / 跨重启保存）'
$nodeExe = Get-QwenCodeBundledNode $AppRoot
if (-not $nodeExe) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($nodeCmd) { $nodeExe = $nodeCmd.Source }
}
if ($nodeExe) {
    # The vault and its autostart entry are convenience features.  A failure
    # here must not roll back (or falsely report failure of) the already
    # committed skin files, so it is reported as a warning instead.
    try {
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
    } catch {
        Write-Warning ("本地皮肤仓库或登录自启动配置失败（内置主题仍可用）：" + $_.Exception.Message)
    }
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
