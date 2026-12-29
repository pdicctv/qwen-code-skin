param(
    [string]$AppRoot = '',
    [switch]$Restart,
    [switch]$Force,
    [string]$DataRoot = '',
    [switch]$SkipVaultStart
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
# Durable install journal (crash recovery)
#
# The journal lives under the data root, so it survives a hard kill or power
# loss while official app files are being replaced.  It is written and flushed
# before the first official-file mutation and removed only after the install
# is verified and the old assets directory has been cleaned up (or after a
# complete rollback / recovery).  A pending journal is always resolved before
# the app's index.html is read for a new install.  journal.json contains no
# secrets; recovery files (pre-install index.html / index.html.gz and, if one
# existed, the old vault-token bytes) live in the dedicated backup directory
# next to it and are deleted with the journal.
# ---------------------------------------------------------------------------
function Get-NormalizedPath {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path
    )
    $p = $Path.Trim().Trim('"')
    if (-not $p) { throw '路径为空。' }
    if (-not [IO.Path]::IsPathRooted($p)) {
        $p = Join-Path (Get-Location).Path $p
    }
    $full = [IO.Path]::GetFullPath($p)
    if ($full.Length -gt 3) { $full = $full.TrimEnd('\') }
    return $full
}

if ($DataRoot -and $DataRoot.Trim()) {
    $dataRoot = Get-NormalizedPath $DataRoot
} else {
    $dataRoot = Join-Path $env:USERPROFILE '.qwen-code-skin'
}
$appRootFull = Get-NormalizedPath $AppRoot
$tokenPath = Join-Path $dataRoot 'vault-token'
$journalRoot = Join-Path $dataRoot 'install-journal'
$journalPath = Join-Path $journalRoot 'journal.json'
$journalBackupsRoot = Join-Path $journalRoot 'backups'

function Get-JsonProperty {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    $prop = $Object.PSObject.Properties[$Name]
    if ($null -eq $prop) { return $null }
    return $prop.Value
}

# Validate a journal and derive every path from its AppRoot + stamp.  Each
# recorded path must match the derived value, so a damaged or tampered journal
# cannot make a later install delete files outside its own target.
function Get-JournalInfo {
    param(
        [Parameter(Mandatory = $true)]
        $Journal,
        [Parameter(Mandatory = $true)]
        [string]$BackupsRoot,
        [Parameter(Mandatory = $true)]
        [string]$TokenPath
    )
    $TokenPath = Get-NormalizedPath $TokenPath
    $versionValue = Get-JsonProperty $Journal 'Version'
    if ($null -eq $versionValue -or ([string]$versionValue) -ne '1') {
        throw ('安装日志版本不受支持：' + [string]$versionValue)
    }
    foreach ($boolName in @('HadOldAssets', 'HadGz', 'CreatedAssetsRoot', 'IndexBackupReady', 'GzBackupReady', 'TokenExisted', 'TokenBackupReady')) {
        $boolValue = Get-JsonProperty $Journal $boolName
        if (-not ($boolValue -is [bool])) { throw ('安装日志字段不是布尔值：' + $boolName) }
    }
    $stamp = [string](Get-JsonProperty $Journal 'Stamp')
    if ($stamp -notmatch '^[0-9a-f]{32}$') { throw ('安装日志中的 Stamp 无效：' + $stamp) }
    $phase = [string](Get-JsonProperty $Journal 'Phase')
    $validPhases = @('preparing', 'prepared', 'committing-assets', 'assets-swapped', 'index-replaced', 'gz-replaced', 'committed')
    if ($validPhases -notcontains $phase) { throw ('安装日志中的阶段无效：' + $phase) }
    $recordedAppRoot = [string](Get-JsonProperty $Journal 'AppRoot')
    if (-not $recordedAppRoot) { throw '安装日志缺少字段：AppRoot' }
    $app = ''
    try { $app = Get-NormalizedPath $recordedAppRoot } catch { throw '安装日志中的 AppRoot 无效。' }
    $assetsRoot = Join-Path $app 'assets'
    $backupDir = Join-Path $BackupsRoot $stamp
    $info = @{
        AppRoot = $app
        Stamp = $stamp
        Phase = $phase
        IndexPath = (Join-Path $app 'index.html')
        GzPath = (Join-Path $app 'index.html.gz')
        AssetsRoot = $assetsRoot
        AssetsDst = (Join-Path $assetsRoot 'qwen-skin')
        StagingDir = (Join-Path $assetsRoot ('.qwen-skin-staging-' + $stamp))
        OldAssetsDir = (Join-Path $assetsRoot ('.qwen-skin-old-' + $stamp))
        BackupDir = $backupDir
        IndexBackupPath = (Join-Path $backupDir 'index.html')
        GzBackupPath = (Join-Path $backupDir 'index.html.gz')
        TokenPath = $TokenPath
        TokenBackupPath = (Join-Path $backupDir 'vault-token')
        HadOldAssets = [bool](Get-JsonProperty $Journal 'HadOldAssets')
        HadGz = [bool](Get-JsonProperty $Journal 'HadGz')
        CreatedAssetsRoot = [bool](Get-JsonProperty $Journal 'CreatedAssetsRoot')
        IndexBackupReady = [bool](Get-JsonProperty $Journal 'IndexBackupReady')
        GzBackupReady = [bool](Get-JsonProperty $Journal 'GzBackupReady')
        TokenExisted = [bool](Get-JsonProperty $Journal 'TokenExisted')
        TokenBackupReady = [bool](Get-JsonProperty $Journal 'TokenBackupReady')
    }
    $expected = @{
        AppRoot = $info.AppRoot
        IndexPath = $info.IndexPath
        GzPath = $info.GzPath
        AssetsRoot = $info.AssetsRoot
        AssetsDst = $info.AssetsDst
        StagingDir = $info.StagingDir
        OldAssetsDir = $info.OldAssetsDir
        BackupDir = $info.BackupDir
        IndexBackupPath = $info.IndexBackupPath
        GzBackupPath = $info.GzBackupPath
        TokenPath = $info.TokenPath
        TokenBackupPath = $info.TokenBackupPath
    }
    foreach ($key in $expected.Keys) {
        $recorded = [string](Get-JsonProperty $Journal $key)
        if (-not $recorded) { throw ('安装日志缺少字段：' + $key) }
        $recordedNorm = ''
        try { $recordedNorm = Get-NormalizedPath $recorded } catch { throw ('安装日志字段无效：' + $key) }
        if ($recordedNorm -ine $expected[$key]) { throw ('安装日志字段与目标不一致：' + $key) }
    }
    return $info
}

# Remove only temp files created by Write-BytesAtomic for the named patterns in
# the installer-owned directory passed in.  Unrelated files are never matched.
function Remove-InstallTempFiles {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Dir,
        [Parameter(Mandatory = $true)]
        [string[]]$Patterns
    )
    if (-not (Test-Path -LiteralPath $Dir -PathType Container)) { return $true }
    $ok = $true
    foreach ($pattern in $Patterns) {
        $files = @()
        try {
            $files = @(Get-ChildItem -LiteralPath $Dir -Filter $pattern -File -Force -ErrorAction Stop)
        } catch {
            Write-Warning ("临时文件扫描失败：" + $Dir + "（" + $_.Exception.Message + "）")
            $ok = $false
            continue
        }
        foreach ($f in $files) {
            try { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction Stop }
            catch {
                Write-Warning ("残留临时文件清理失败：" + $f.FullName)
                $ok = $false
            }
        }
    }
    return $ok
}

# Delete the journal first, then its recovery backups.  Deleting the journal
# first means a crash in between leaves harmless orphan backups (removed by
# Clear-OrphanJournalStorage on the next run), not a journal whose backups are
# missing.  A failure to delete the journal itself is fatal so the caller keeps
# the backups for the next attempt.
function Remove-JournalStorage {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Stamp,
        [Parameter(Mandatory = $true)]
        [string]$JournalPath,
        [Parameter(Mandatory = $true)]
        [string]$JournalRoot,
        [Parameter(Mandatory = $true)]
        [string]$BackupsRoot
    )
    if (Test-Path -LiteralPath $JournalPath) {
        try { Remove-Item -LiteralPath $JournalPath -Force -ErrorAction Stop }
        catch { throw ("无法删除安装日志：" + $JournalPath + "（" + $_.Exception.Message + "）；日志已保留，下次运行会先恢复。") }
    }
    $backupDir = Join-Path $BackupsRoot $Stamp
    if (Test-Path -LiteralPath $backupDir) {
        try { Remove-Item -LiteralPath $backupDir -Recurse -Force -ErrorAction Stop }
        catch { Write-Warning ("恢复备份清理失败（不影响安装）：" + $backupDir) }
    }
    [void](Remove-InstallTempFiles -Dir $JournalRoot -Patterns @('*.qwen-skin-tmp-*'))
    foreach ($dir in @($BackupsRoot, $JournalRoot)) {
        if (Test-Path -LiteralPath $dir -PathType Container) {
            try {
                if (@(Get-ChildItem -LiteralPath $dir -Force -ErrorAction Stop).Count -eq 0) {
                    Remove-Item -LiteralPath $dir -Force -ErrorAction Stop
                }
            } catch { }
        }
    }
}

# Called only when no journal file exists.  Everything under the dedicated
# journal directory is installer-owned: backups without a journal can never be
# used for recovery, so remove them instead of keeping old HTML copies forever.
function Clear-OrphanJournalStorage {
    if (Test-Path -LiteralPath $journalBackupsRoot) {
        try { Remove-Item -LiteralPath $journalBackupsRoot -Recurse -Force -ErrorAction Stop }
        catch { Write-Warning ("遗留恢复备份清理失败：" + $journalBackupsRoot) }
    }
    [void](Remove-InstallTempFiles -Dir $journalRoot -Patterns @('*.qwen-skin-tmp-*'))
    if (Test-Path -LiteralPath $journalRoot -PathType Container) {
        try {
            if (@(Get-ChildItem -LiteralPath $journalRoot -Force -ErrorAction Stop).Count -eq 0) {
                Remove-Item -LiteralPath $journalRoot -Force -ErrorAction Stop
            }
        } catch { }
    }
}

function Write-InstallJournalState {
    param(
        [Parameter(Mandatory = $true)]
        $State,
        [Parameter(Mandatory = $true)]
        [string]$Phase
    )
    $State['Phase'] = $Phase
    $State['UpdatedAtUtc'] = [DateTime]::UtcNow.ToString('o')
    $json = ($State | ConvertTo-Json -Depth 4)
    Write-BytesAtomic -Path $journalPath -Bytes (Get-Utf8Bytes -Text $json)
}

# Test-only fault injection.  Inert unless the isolated test script sets the
# matching environment variable; normal installs never set these.
function Invoke-TestCrashPoint {
    param([Parameter(Mandatory = $true)][string]$Point)
    if ($env:QWEN_SKIN_TEST_CRASH_AT -eq $Point) {
        Write-Host ('[test] hard exit at ' + $Point + ' (QWEN_SKIN_TEST_CRASH_AT)')
        [Environment]::Exit(86)
    }
}

function Invoke-InstallRecovery {
    param(
        [Parameter(Mandatory = $true)]
        [hashtable]$Info,
        [Parameter(Mandatory = $true)]
        [string]$JournalPath,
        [Parameter(Mandatory = $true)]
        [string]$JournalRoot,
        [Parameter(Mandatory = $true)]
        [string]$BackupsRoot
    )
    $errors = @()
    $phase = $Info.Phase
    $appTempDir = Split-Path -Parent $Info.IndexPath
    $appTempPatterns = @('.index.html.qwen-skin-tmp-*', '.index.html.gz.qwen-skin-tmp-*')

    if ($phase -eq 'committed') {
        # The new files passed verification before this phase was written.
        # Never roll them back; only finish cleanup (old-dir cleanup failure is
        # a warning, matching the normal success path).
        foreach ($leftover in @($Info.StagingDir, $Info.OldAssetsDir)) {
            if (Test-Path -LiteralPath $leftover) {
                try { Remove-Item -LiteralPath $leftover -Recurse -Force -ErrorAction Stop }
                catch { Write-Warning ("上次安装的遗留目录清理失败（不影响安装）：" + $leftover) }
            }
        }
        [void](Remove-InstallTempFiles -Dir $appTempDir -Patterns $appTempPatterns)
        if ($Info.CreatedAssetsRoot -and (Test-Path -LiteralPath $Info.AssetsRoot -PathType Container)) {
            try {
                if (@(Get-ChildItem -LiteralPath $Info.AssetsRoot -Force -ErrorAction Stop).Count -eq 0) {
                    Remove-Item -LiteralPath $Info.AssetsRoot -Force -ErrorAction Stop
                }
            } catch { }
        }
        Remove-JournalStorage -Stamp $Info.Stamp -JournalPath $JournalPath -JournalRoot $JournalRoot -BackupsRoot $BackupsRoot
        Write-Host '上一次安装已提交完成，已清理遗留的旧皮肤目录与安装日志。'
        return
    }

    if ($phase -ne 'preparing') {
        # Restore official files to their pre-install bytes, in reverse commit
        # order.  Every piece is attempted independently.
        try {
            if ($Info.HadGz) {
                if (-not $Info.GzBackupReady) { throw '缺少 index.html.gz 的恢复备份标记。' }
                if (-not (Test-Path -LiteralPath $Info.GzBackupPath -PathType Leaf)) { throw ("恢复备份不存在：" + $Info.GzBackupPath) }
                Write-BytesAtomic -Path $Info.GzPath -Bytes ([IO.File]::ReadAllBytes($Info.GzBackupPath))
            } else {
                if (Test-Path -LiteralPath $Info.GzPath) { Remove-Item -LiteralPath $Info.GzPath -Force -ErrorAction Stop }
            }
        } catch { $errors += ('index.html.gz: ' + $_.Exception.Message) }

        try {
            if (-not $Info.IndexBackupReady) { throw '缺少 index.html 的恢复备份标记。' }
            if (-not (Test-Path -LiteralPath $Info.IndexBackupPath -PathType Leaf)) { throw ("恢复备份不存在：" + $Info.IndexBackupPath) }
            Write-BytesAtomic -Path $Info.IndexPath -Bytes ([IO.File]::ReadAllBytes($Info.IndexBackupPath))
        } catch { $errors += ('index.html: ' + $_.Exception.Message) }

        try {
            if ($Info.HadOldAssets) {
                if (Test-Path -LiteralPath $Info.OldAssetsDir) {
                    if (Test-Path -LiteralPath $Info.AssetsDst) {
                        Remove-Item -LiteralPath $Info.AssetsDst -Recurse -Force -ErrorAction Stop
                    }
                    [IO.Directory]::Move($Info.OldAssetsDir, $Info.AssetsDst)
                }
                # Without an old-assets directory the old assets were never
                # moved (they are still at assets\qwen-skin) or are already back.
            } else {
                if (Test-Path -LiteralPath $Info.AssetsDst) {
                    Remove-Item -LiteralPath $Info.AssetsDst -Recurse -Force -ErrorAction Stop
                }
                if (Test-Path -LiteralPath $Info.OldAssetsDir) {
                    Remove-Item -LiteralPath $Info.OldAssetsDir -Recurse -Force -ErrorAction Stop
                }
            }
        } catch { $errors += ('assets\qwen-skin: ' + $_.Exception.Message) }
    }

    # Restore the pre-install vault token if this run may have replaced it.
    # This also runs for the "preparing" phase: a newly generated token is
    # written before the official files, so a crash can leave it changed while
    # the journal still says "preparing".  Without this, a rolled-back or
    # recovered old vault-config.js would point at a token different from
    # vault-token.  The token bytes are restored from the journal backup file,
    # never from the journal JSON (which contains no secrets).
    if ($Info.TokenBackupReady) {
        try {
            if ($Info.TokenExisted) {
                if (-not (Test-Path -LiteralPath $Info.TokenBackupPath -PathType Leaf)) { throw ("vault-token 恢复备份不存在：" + $Info.TokenBackupPath) }
                Write-BytesAtomic -Path $Info.TokenPath -Bytes ([IO.File]::ReadAllBytes($Info.TokenBackupPath))
            } else {
                if (Test-Path -LiteralPath $Info.TokenPath) { Remove-Item -LiteralPath $Info.TokenPath -Force -ErrorAction Stop }
            }
        } catch { $errors += ('vault-token: ' + $_.Exception.Message) }
    }

    if ($errors.Count -gt 0) {
        throw ("上一次安装未完成，自动恢复失败；安装日志已保留，下次运行会重试。日志：" + $JournalPath + "；错误：" + ($errors -join '；'))
    }

    # Clean the journal-owned staging/old directories.  If this fails, keep the
    # journal so the next run retries cleanup (official files are already back).
    foreach ($leftover in @($Info.StagingDir, $Info.OldAssetsDir)) {
        if (Test-Path -LiteralPath $leftover) {
            try { Remove-Item -LiteralPath $leftover -Recurse -Force -ErrorAction Stop }
            catch { $errors += ('临时目录 ' + (Split-Path -Leaf $leftover) + ': ' + $_.Exception.Message) }
        }
    }
    if ($errors.Count -gt 0) {
        throw ("上一次安装的文件已恢复，但遗留目录清理失败；安装日志已保留，下次运行会重试。日志：" + $JournalPath + "；错误：" + ($errors -join '；'))
    }

    $appTempsOk = Remove-InstallTempFiles -Dir $appTempDir -Patterns $appTempPatterns
    if (-not $appTempsOk) { Write-Warning '部分残留临时文件未能清理（不影响已恢复的官方文件）。' }

    if ($Info.CreatedAssetsRoot -and (Test-Path -LiteralPath $Info.AssetsRoot -PathType Container)) {
        try {
            if (@(Get-ChildItem -LiteralPath $Info.AssetsRoot -Force -ErrorAction Stop).Count -eq 0) {
                Remove-Item -LiteralPath $Info.AssetsRoot -Force -ErrorAction Stop
            }
        } catch { }
    }

    Remove-JournalStorage -Stamp $Info.Stamp -JournalPath $JournalPath -JournalRoot $JournalRoot -BackupsRoot $BackupsRoot
    Write-Host '上一次未完成的安装已恢复到安装前状态（安装日志已清除）。'
}

# ---------------------------------------------------------------------------
# Crash recovery must happen after AppRoot is resolved and before index.html
# is read or any derived file is written.
# ---------------------------------------------------------------------------
if (Test-Path -LiteralPath $journalPath) {
    if (-not (Test-Path -LiteralPath $journalPath -PathType Leaf)) {
        throw "安装日志路径被占用但不是文件：$journalPath。已中止，没有修改任何官方文件。"
    }
    $existingJournal = $null
    try {
        $journalText = [IO.File]::ReadAllText($journalPath, $utf8)
        $existingJournal = $journalText | ConvertFrom-Json
    } catch {
        throw ("发现无法解析的安装日志：$journalPath。为避免误改官方文件，已中止；请人工检查该文件后重试。")
    }
    try {
        $journalInfo = Get-JournalInfo -Journal $existingJournal -BackupsRoot $journalBackupsRoot -TokenPath $tokenPath
    } catch {
        throw ("安装日志无效（$journalPath）：" + $_.Exception.Message + " 为避免误改官方文件，已中止；请人工检查后重试。")
    }
    if ($journalInfo.AppRoot -ine $appRootFull) {
        throw ("发现尚未完成的安装日志，它属于另一个 Qwen Code 目录：$($journalInfo.AppRoot)。本次目标是：$appRootFull。为避免改动另一个安装，已中止。请对原目录重新运行 install.ps1 -AppRoot '<原目录>' 完成恢复；如果该目录已不存在，请确认后手动删除安装日志：" + $journalPath)
    }
    Invoke-InstallRecovery -Info $journalInfo -JournalPath $journalPath -JournalRoot $journalRoot -BackupsRoot $journalBackupsRoot
    if ($env:QWEN_SKIN_TEST_STOP_AFTER_RECOVERY -eq '1') {
        Write-Host '[test] QWEN_SKIN_TEST_STOP_AFTER_RECOVERY=1：恢复完成后立即退出（测试专用）。'
        [Environment]::Exit(0)
    }
} else {
    Clear-OrphanJournalStorage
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

$backupDir = Join-Path $dataRoot 'backup-before-install'
$backupPath = Join-Path $backupDir 'index.html'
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

$createdAssetsRoot = -not (Test-Path -LiteralPath $assetsRoot -PathType Container)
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
$tokenExistedBeforeInstall = $false
$previousTokenBytes = $null

# The journal records absolute paths only (never the token or other secrets).
# Paths written here are validated again when the journal is read next run.
$journalIndexPath = Join-Path $appRootFull 'index.html'
$journalGzPath = "$journalIndexPath.gz"
$journalAssetsRoot = Join-Path $appRootFull 'assets'
$journalAssetsDst = Join-Path $journalAssetsRoot 'qwen-skin'
$journalStagingDir = Join-Path $journalAssetsRoot ('.qwen-skin-staging-' + $stamp)
$journalOldAssetsDir = Join-Path $journalAssetsRoot ('.qwen-skin-old-' + $stamp)
$journalBackupDir = Join-Path $journalBackupsRoot $stamp
$journal = [ordered]@{
    Version = 1
    AppRoot = $appRootFull
    Stamp = $stamp
    Phase = 'preparing'
    CreatedAtUtc = [DateTime]::UtcNow.ToString('o')
    UpdatedAtUtc = [DateTime]::UtcNow.ToString('o')
    IndexPath = $journalIndexPath
    GzPath = $journalGzPath
    AssetsRoot = $journalAssetsRoot
    AssetsDst = $journalAssetsDst
    StagingDir = $journalStagingDir
    OldAssetsDir = $journalOldAssetsDir
    BackupDir = $journalBackupDir
    IndexBackupPath = (Join-Path $journalBackupDir 'index.html')
    GzBackupPath = (Join-Path $journalBackupDir 'index.html.gz')
    TokenPath = $tokenPath
    TokenBackupPath = (Join-Path $journalBackupDir 'vault-token')
    HadOldAssets = [bool](Test-Path -LiteralPath $assetsDst)
    HadGz = [bool](Test-Path -LiteralPath $gzPath -PathType Leaf)
    CreatedAssetsRoot = [bool]$createdAssetsRoot
    IndexBackupReady = $false
    GzBackupReady = $false
    TokenExisted = $false
    TokenBackupReady = $false
}
$journalActive = $false
$journalKeep = $false
$commitAttempted = $false

# The journal must exist (and be flushed) before the first mutation of any
# file this installer owns, including the staging directory and vault-token.
Write-InstallJournalState -State $journal -Phase 'preparing'
$journalActive = $true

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
    # Snapshot the pre-install token state before anything can replace it.  A
    # newly generated token is persisted before the commit (the staged
    # vault-config.js embeds it), so rollback/recovery must restore this state
    # together with the old assets' vault-config.js.
    if ((Test-Path -LiteralPath $tokenPath) -and -not (Test-Path -LiteralPath $tokenPath -PathType Leaf)) {
        throw ("vault 令牌路径不是文件，安装中止：" + $tokenPath)
    }
    $tokenExistedBeforeInstall = Test-Path -LiteralPath $tokenPath -PathType Leaf
    if ($tokenExistedBeforeInstall) {
        try { $previousTokenBytes = [IO.File]::ReadAllBytes($tokenPath) }
        catch { throw ("无法读取现有 vault 令牌（失败时将无法恢复原令牌）：" + $_.Exception.Message) }
    }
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
        # First back up the pre-install token state (bytes or absence) and record
        # it in the journal durably, so a failed commit or crash restores the
        # old token together with the old assets' vault-config.js.
        New-Item -ItemType Directory -Path $journalBackupDir -Force | Out-Null
        if ($tokenExistedBeforeInstall) {
            Write-BytesAtomic -Path (Join-Path $journalBackupDir 'vault-token') -Bytes $previousTokenBytes
        }
        $journal['TokenExisted'] = [bool]$tokenExistedBeforeInstall
        $journal['TokenBackupReady'] = $true
        Write-InstallJournalState -State $journal -Phase 'preparing'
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

    # Durable recovery backups of the exact pre-install bytes.  They are written
    # and flushed before the journal advances to "prepared" and before any
    # official app file (index.html / index.html.gz / assets\qwen-skin) is
    # modified.  The journal records their paths, never their contents.
    New-Item -ItemType Directory -Path $journalBackupDir -Force | Out-Null
    Write-BytesAtomic -Path (Join-Path $journalBackupDir 'index.html') -Bytes $oldIndexBytes
    if ($hadGz) {
        Write-BytesAtomic -Path (Join-Path $journalBackupDir 'index.html.gz') -Bytes $oldGzBytes
    }
    $journal['HadOldAssets'] = [bool]$hadOldAssets
    $journal['HadGz'] = [bool]$hadGz
    $journal['CreatedAssetsRoot'] = [bool]$createdAssetsRoot
    $journal['IndexBackupReady'] = $true
    $journal['GzBackupReady'] = [bool]$hadGz
    Write-InstallJournalState -State $journal -Phase 'prepared'
    Invoke-TestCrashPoint -Point 'after-prepared'

    $commitAttempted = $true
    try {
        # ---- commit: assets, then index.html, then index.html.gz ----
        # Each journal phase is flushed before the mutation it announces.  If
        # the process dies (or a phase update is lost), the next run restores
        # the pre-install state from the backups regardless of the phase.
        Write-InstallJournalState -State $journal -Phase 'committing-assets'
        if ($hadOldAssets) {
            [IO.Directory]::Move($assetsDst, $oldAssetsDir)
            $oldAssetsMoved = $true
        }
        [IO.Directory]::Move($stagingDir, $assetsDst)
        $newAssetsPlaced = $true
        Invoke-TestCrashPoint -Point 'after-assets-swap-before-journal'
        Write-InstallJournalState -State $journal -Phase 'assets-swapped'
        Invoke-TestCrashPoint -Point 'after-assets-swap'

        Write-BytesAtomic -Path $index -Bytes $newIndexBytes
        $indexReplaced = $true
        Invoke-TestCrashPoint -Point 'after-index-before-journal'
        Write-InstallJournalState -State $journal -Phase 'index-replaced'
        Invoke-TestCrashPoint -Point 'after-index-replace'
        if ($env:QWEN_SKIN_TEST_FAIL_AT -eq 'after-index-replace') {
            throw 'test-only injected commit failure after index replacement'
        }
        Write-BytesAtomic -Path $gzPath -Bytes $gzBytes
        $gzReplaced = $true
        Invoke-TestCrashPoint -Point 'after-gz-before-journal'
        Write-InstallJournalState -State $journal -Phase 'gz-replaced'
        Invoke-TestCrashPoint -Point 'after-gz-replace'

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

        # Verification passed.  Mark the install committed before deleting the
        # old assets: from here on a crash must never roll back to pre-install.
        Write-InstallJournalState -State $journal -Phase 'committed'
        Invoke-TestCrashPoint -Point 'after-committed'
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
                if ($env:QWEN_SKIN_TEST_FAIL_ROLLBACK -eq 'index') {
                    throw 'test-only injected rollback failure (index.html)'
                }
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
        try {
            # A newly generated token must be rolled back together with the old
            # assets, otherwise the restored vault-config.js would reference a
            # token that differs from vault-token.
            if ($journal['TokenBackupReady'] -eq $true) {
                if ($tokenExistedBeforeInstall) {
                    Write-BytesAtomic -Path $tokenPath -Bytes $previousTokenBytes
                } elseif (Test-Path -LiteralPath $tokenPath) {
                    Remove-Item -LiteralPath $tokenPath -Force -ErrorAction Stop
                }
            }
        } catch {
            $rollbackErrors += ('vault-token: ' + $_.Exception.Message)
        }
        if ($rollbackErrors.Count -gt 0) {
            # Keep the journal and its backups; the next run will restore the
            # remaining pieces (including the token) from the durable backups.
            $journalKeep = $true
            throw ("安装失败并已尝试回滚；回滚未完全成功，原皮肤目录保留在 $oldAssetsDir，安装日志已保留：" + $journalPath + "；下次运行 install.ps1 会先尝试自动恢复。失败原因：" + $commitFailure + "；回滚错误：" + ($rollbackErrors -join '；'))
        }
        # Rollback restored the complete pre-install state (including the token):
        # the journal and recovery backups are no longer needed.
        try {
            Remove-JournalStorage -Stamp $stamp -JournalPath $journalPath -JournalRoot $journalRoot -BackupsRoot $journalBackupsRoot
            $journalActive = $false
        } catch {
            $journalKeep = $true
            Write-Warning ("已回滚到安装前状态，但安装日志清理失败，下次运行会先重试恢复：" + $_.Exception.Message)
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

    # The old assets cleanup step is done (or only warned).  The install is
    # complete, so drop the journal and recovery backups (including the
    # pre-install token copy, if one was saved).
    try {
        Remove-JournalStorage -Stamp $stamp -JournalPath $journalPath -JournalRoot $journalRoot -BackupsRoot $journalBackupsRoot
        $journalActive = $false
    } catch {
        throw ("安装文件已写入，但安装日志清理失败：" + $_.Exception.Message + " 安装日志已保留，下次运行会先完成清理并重新安装。")
    }
} catch {
    if ($journalActive -and -not $journalKeep -and -not $commitAttempted) {
        # Failure during preparation, before any official app file was modified.
        # Restore/remove the token if this run already generated a new one, then
        # drop the journal.  If the token restore fails, keep the journal so the
        # next run retries (the journal is still "preparing" with
        # TokenBackupReady=true).
        $tokenRestoreOk = $true
        if ($journal['TokenBackupReady'] -eq $true) {
            try {
                if ($tokenExistedBeforeInstall) {
                    Write-BytesAtomic -Path $tokenPath -Bytes $previousTokenBytes
                } elseif (Test-Path -LiteralPath $tokenPath) {
                    Remove-Item -LiteralPath $tokenPath -Force -ErrorAction Stop
                }
            } catch {
                $tokenRestoreOk = $false
                Write-Warning ("安装前准备失败，vault 令牌恢复失败，安装日志已保留：" + $_.Exception.Message)
            }
        }
        if ($tokenRestoreOk) {
            try {
                Remove-JournalStorage -Stamp $stamp -JournalPath $journalPath -JournalRoot $journalRoot -BackupsRoot $journalBackupsRoot
                $journalActive = $false
            } catch {
                Write-Warning ("安装前准备失败，但安装日志清理失败，下次运行会先恢复：" + $_.Exception.Message)
            }
        }
    }
    throw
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

if ($SkipVaultStart) {
    # Opt-in switch used by the isolated tests: never touch the vault service,
    # node.exe processes, generated server files, launcher VBS or the HKCU Run key.
    Write-Host '[4/5] 已跳过本地皮肤仓库启动与登录自启动（-SkipVaultStart）'
} else {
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
