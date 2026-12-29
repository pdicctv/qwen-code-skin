# Isolated crash-recovery tests for install.ps1.
#
# Everything runs against throwaway copies under %TEMP%:
#   - install.ps1 is copied to a temp fixture repo together with its sources
#   - AppRoot is a fake runtime\qwen-code\lib\web-shell tree
#   - all installer data (token, backup-before-install, journal) goes to -DataRoot
#   - install.ps1 is always invoked with -SkipVaultStart, so tests never start
#     or stop the real vault, write the HKCU Run key, or touch the real app.
#
# Test-only hooks in install.ps1 (all inert unless the named environment
# variable is set on the child process, which only this script does):
#   QWEN_SKIN_TEST_CRASH_AT=<point>  hard [Environment]::Exit(86) at <point>:
#       after-prepared, after-assets-swap-before-journal, after-assets-swap,
#       after-index-before-journal, after-index-replace, after-gz-before-journal,
#       after-gz-replace, after-committed
#   QWEN_SKIN_TEST_FAIL_AT=after-index-replace
#       throw a normal (caught) commit error after index.html was replaced
#   QWEN_SKIN_TEST_FAIL_ROLLBACK=index
#       make the rollback of index.html fail (incomplete rollback test)
#   QWEN_SKIN_TEST_STOP_AFTER_RECOVERY=1
#       exit(0) right after a pending journal was recovered, before reinstalling
#
# Run directly:  powershell.exe -NoProfile -ExecutionPolicy Bypass -File test-install-recovery.ps1

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
Add-Type -AssemblyName System.IO.Compression
$utf8 = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $here 'html-patch.ps1')

$defaultToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
$script:installCount = 0
$script:caseNo = 0

function Get-BytesSha256 {
    param([byte[]]$Bytes)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $hash = $sha.ComputeHash($Bytes) } finally { $sha.Dispose() }
    return ([BitConverter]::ToString($hash)).Replace('-', '').ToLowerInvariant()
}

function Get-FileSha256 {
    param([string]$Path)
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-GzipBytes {
    param([byte[]]$Bytes)
    $ms = New-Object System.IO.MemoryStream
    try {
        $gz = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionLevel]::Optimal, $true)
        try { $gz.Write($Bytes, 0, $Bytes.Length) } finally { $gz.Dispose() }
        return ,([byte[]]$ms.ToArray())
    } finally {
        $ms.Dispose()
    }
}

function Expand-GzipBytes {
    param([byte[]]$Bytes)
    $in = New-Object System.IO.MemoryStream
    $out = New-Object System.IO.MemoryStream
    try {
        $in.Write($Bytes, 0, $Bytes.Length)
        $in.Position = 0
        $gz = New-Object System.IO.Compression.GZipStream($in, [System.IO.Compression.CompressionMode]::Decompress, $true)
        try { $gz.CopyTo($out) } finally { $gz.Dispose() }
        return ,([byte[]]$out.ToArray())
    } finally {
        $in.Dispose()
        $out.Dispose()
    }
}

# Fingerprint of a directory tree: "<file count>:<sha256 of 'relative|sha256' lines>".
# A missing directory is reported as "<absent>" so absent-vs-empty is testable.
function Get-TreeFingerprint {
    param([string]$Dir)
    if (-not (Test-Path -LiteralPath $Dir -PathType Container)) { return '<absent>' }
    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($f in @(Get-ChildItem -LiteralPath $Dir -Recurse -Force -File | Sort-Object FullName)) {
        $rel = $f.FullName.Substring($Dir.Length + 1)
        $lines.Add($rel + '|' + (Get-FileSha256 $f.FullName))
    }
    $bytes = $utf8.GetBytes(($lines -join "`n"))
    return ('{0}:{1}' -f $lines.Count, (Get-BytesSha256 $bytes))
}

function Assert-True {
    param($Condition, [string]$Message)
    if (-not $Condition) { throw ("ASSERT FAILED: " + $Message) }
}

function Assert-FileHash {
    param([string]$Path, [string]$ExpectedHash, [string]$Message)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw ("ASSERT FAILED: " + $Message + " (missing file: " + $Path + ")")
    }
    $actual = Get-FileSha256 $Path
    if ($actual -ne $ExpectedHash) {
        throw ("ASSERT FAILED: " + $Message + " (SHA-256 " + $actual + " != " + $ExpectedHash + ")")
    }
}

function Assert-FileAbsent {
    param([string]$Path, [string]$Message)
    if (Test-Path -LiteralPath $Path) {
        throw ("ASSERT FAILED: " + $Message + " (unexpected path exists: " + $Path + ")")
    }
}

function Get-VaultConfigToken {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    $text = [IO.File]::ReadAllText($Path, $utf8)
    $m = [regex]::Match($text, "token: '([^']*)'")
    if (-not $m.Success) { return $null }
    return $m.Groups[1].Value
}

function Read-Journal {
    param([string]$DataRoot)
    $jp = Join-Path $DataRoot 'install-journal\journal.json'
    if (-not (Test-Path -LiteralPath $jp -PathType Leaf)) { return $null }
    return ([IO.File]::ReadAllText($jp, $utf8) | ConvertFrom-Json)
}

function Invoke-Install {
    param(
        [Parameter(Mandatory = $true)][string]$AppRoot,
        [Parameter(Mandatory = $true)][string]$DataRoot,
        [hashtable]$EnvVars = @{},
        [int]$TimeoutMs = 180000
    )
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $psExe
    $psi.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $script:fixtureRepo 'install.ps1') + '" -AppRoot "' + $AppRoot + '" -DataRoot "' + $DataRoot + '" -SkipVaultStart'
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $psi.WorkingDirectory = $script:fixtureRepo
    # Windows PowerShell writes redirected console output in the console code
    # page; Encoding.Default matches it on this machine.  Assertions never
    # depend on localized output, only on exit codes and file content.
    $psi.StandardOutputEncoding = [Text.Encoding]::Default
    $psi.StandardErrorEncoding = [Text.Encoding]::Default
    foreach ($k in $EnvVars.Keys) {
        $psi.EnvironmentVariables[[string]$k] = [string]$EnvVars[$k]
    }
    $p = New-Object System.Diagnostics.Process
    $p.StartInfo = $psi
    [void]$p.Start()
    $outTask = $p.StandardOutput.ReadToEndAsync()
    $errTask = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit($TimeoutMs)) {
        try { $p.Kill() } catch { }
        throw ("install.ps1 timed out after $TimeoutMs ms (AppRoot=" + $AppRoot + ")")
    }
    $p.WaitForExit()
    $script:installCount++
    $stdout = $outTask.Result
    $stderr = $errTask.Result
    return [pscustomobject]@{
        ExitCode = $p.ExitCode
        StdOut = $stdout
        StdErr = $stderr
        Output = ($stdout + "`n" + $stderr)
    }
}

function Invoke-InstallExpect {
    param(
        [Parameter(Mandatory = $true)][string]$AppRoot,
        [Parameter(Mandatory = $true)][string]$DataRoot,
        [hashtable]$EnvVars = @{},
        [int]$ExpectedExit = 0,
        [string]$Label = 'install'
    )
    $r = Invoke-Install -AppRoot $AppRoot -DataRoot $DataRoot -EnvVars $EnvVars
    if ($r.ExitCode -ne $ExpectedExit) {
        throw ("ASSERT FAILED: " + $Label + " expected exit " + $ExpectedExit + ", got " + $r.ExitCode + ". Output:`n" + $r.Output)
    }
    return $r
}

function Assert-NoJournalStorage {
    param([string]$DataRoot, [string]$Message)
    $jr = Join-Path $DataRoot 'install-journal'
    if (Test-Path -LiteralPath $jr) {
        $items = @(Get-ChildItem -LiteralPath $jr -Recurse -Force -ErrorAction Stop)
        if ($items.Count -gt 0) {
            throw ("ASSERT FAILED: " + $Message + " (journal storage not empty: " + (($items | ForEach-Object { $_.FullName }) -join '; ') + ")")
        }
    }
}

function Assert-NoAppLeftovers {
    param($Case, [string]$Message)
    $assetsDir = Join-Path $Case.AppRoot 'assets'
    if (Test-Path -LiteralPath $assetsDir -PathType Container) {
        $leftDirs = @(Get-ChildItem -LiteralPath $assetsDir -Force | Where-Object {
            $_.PSIsContainer -and ($_.Name -like '.qwen-skin-staging-*' -or $_.Name -like '.qwen-skin-old-*')
        })
        if ($leftDirs.Count -gt 0) {
            throw ("ASSERT FAILED: " + $Message + " (leftover .qwen-skin-* dirs: " + (($leftDirs | ForEach-Object { $_.Name }) -join ', ') + ")")
        }
    }
    $leftTemps = @(Get-ChildItem -LiteralPath $Case.AppRoot -Force -File | Where-Object {
        $_.Name -like '.index.html.qwen-skin-tmp-*' -or $_.Name -like '.index.html.gz.qwen-skin-tmp-*'
    })
    if ($leftTemps.Count -gt 0) {
        throw ("ASSERT FAILED: " + $Message + " (leftover installer temp files: " + (($leftTemps | ForEach-Object { $_.Name }) -join ', ') + ")")
    }
    if ($Case.ForeignDir) {
        $foreign = Join-Path $Case.AppRoot 'assets\.qwen-skin-foreign-keep'
        if ((Get-TreeFingerprint $foreign) -ne $Case.ForeignFingerprint) {
            throw ("ASSERT FAILED: " + $Message + " (unrelated .qwen-skin-* dir was modified or removed)")
        }
    }
}

function Assert-CommonFiles {
    param($Case)
    Assert-FileHash (Join-Path $Case.AppRoot 'state.txt') $Case.StateFileHash ($Case.Name + ': state.txt changed')
    Assert-FileHash (Join-Path $Case.DataRoot 'user-file.txt') $Case.UserFileHash ($Case.Name + ': dataRoot user file changed')
    Assert-FileHash (Join-Path $Case.DataRoot 'vault\user-note.txt') $Case.VaultNoteHash ($Case.Name + ': dataRoot vault user data changed')
}

function Assert-OldConfigMatchesToken {
    param($Case)
    $cfgPath = Join-Path $Case.AppRoot 'assets\qwen-skin\vault-config.js'
    Assert-True (Test-Path -LiteralPath $cfgPath -PathType Leaf) ($Case.Name + ': pre-install vault-config.js not restored')
    $cfgToken = Get-VaultConfigToken $cfgPath
    Assert-True ($null -ne $cfgToken) ($Case.Name + ': pre-install vault-config.js has no token field')
    Assert-True ($cfgToken -eq $Case.OldConfigToken) ($Case.Name + ': restored vault-config.js token differs from pre-install config')
    $tokenPath = Join-Path $Case.DataRoot 'vault-token'
    if ($Case.TokenExisted) {
        $tokenText = ([IO.File]::ReadAllText($tokenPath, $utf8)).Trim()
        Assert-True ($tokenText -eq $cfgToken) ($Case.Name + ': restored vault-token and old vault-config.js token disagree')
    } else {
        Assert-FileAbsent $tokenPath ($Case.Name + ': vault-token should be absent together with old vault-config.js')
    }
}

function Assert-PreInstallState {
    param($Case)
    Assert-FileHash (Join-Path $Case.AppRoot 'index.html') $Case.OriginalIndexHash ($Case.Name + ': pre-install index.html not restored')
    $gzPath = Join-Path $Case.AppRoot 'index.html.gz'
    if ($Case.HadGz) {
        Assert-FileHash $gzPath $Case.OriginalGzHash ($Case.Name + ': pre-install index.html.gz not restored')
    } else {
        Assert-FileAbsent $gzPath ($Case.Name + ': index.html.gz should not exist in pre-install state')
    }
    $assetsFp = Get-TreeFingerprint (Join-Path $Case.AppRoot 'assets\qwen-skin')
    Assert-True ($assetsFp -eq $Case.OriginalAssetsFingerprint) ($Case.Name + ': assets\qwen-skin not restored to pre-install state')
    $tokenPath = Join-Path $Case.DataRoot 'vault-token'
    if ($Case.TokenExisted) {
        Assert-FileHash $tokenPath $Case.OriginalTokenHash ($Case.Name + ': vault-token not restored to pre-install bytes')
    } else {
        Assert-FileAbsent $tokenPath ($Case.Name + ': vault-token should not exist in pre-install state')
    }
    if ($null -ne $Case.OriginalBackupHash) {
        Assert-FileHash (Join-Path $Case.DataRoot 'backup-before-install\index.html') $Case.OriginalBackupHash ($Case.Name + ': backup-before-install changed')
    }
    Assert-CommonFiles $Case
    if ($Case.HadOldAssets) { Assert-OldConfigMatchesToken $Case }
    Assert-NoJournalStorage $Case.DataRoot ($Case.Name + ': pre-install')
    Assert-NoAppLeftovers $Case ($Case.Name + ': pre-install')
}

function Assert-InstalledState {
    param($Case)
    $idxPath = Join-Path $Case.AppRoot 'index.html'
    $gzPath = Join-Path $Case.AppRoot 'index.html.gz'
    Assert-FileHash $idxPath $script:expectedInstalledHash ($Case.Name + ': installed index.html bytes differ from expected injection')
    Assert-True (Test-Path -LiteralPath $gzPath -PathType Leaf) ($Case.Name + ': index.html.gz missing')
    $idxBytes = [IO.File]::ReadAllBytes($idxPath)
    $expanded = Expand-GzipBytes ([IO.File]::ReadAllBytes($gzPath))
    Assert-True ((Get-BytesSha256 $expanded) -eq (Get-BytesSha256 $idxBytes)) ($Case.Name + ': index.html.gz content does not match index.html')
    Assert-True ([regex]::Matches([IO.File]::ReadAllText($idxPath, $utf8), 'QWEN_CODE_SKIN_START').Count -eq 1) ($Case.Name + ': index.html skin marker count is not 1')

    # Assets: every deployed file must match the fixture repo sources, and
    # vault-config.js must carry the same token as vault-token.
    $dst = Join-Path $Case.AppRoot 'assets\qwen-skin'
    Assert-True (Test-Path -LiteralPath $dst -PathType Container) ($Case.Name + ': assets\qwen-skin missing')
    $expected = @{}
    foreach ($name in @('qwen-skin.css', 'qwen-skin.js', 'qwen-skin-ambient.js', 'skinPack.js', 'themes.js')) {
        $expected[$name] = Get-FileSha256 (Join-Path $script:fixtureRepo $name)
    }
    $srcAssets = Join-Path $script:fixtureRepo 'assets'
    foreach ($f in @(Get-ChildItem -LiteralPath $srcAssets -Recurse -File -Force)) {
        $rel = $f.FullName.Substring($srcAssets.Length + 1)
        $expected[$rel] = Get-FileSha256 $f.FullName
    }
    $actual = @{}
    foreach ($f in @(Get-ChildItem -LiteralPath $dst -Recurse -File -Force)) {
        $rel = $f.FullName.Substring($dst.Length + 1)
        $actual[$rel] = Get-FileSha256 $f.FullName
    }
    $cfgName = 'vault-config.js'
    Assert-True ($actual.ContainsKey($cfgName)) ($Case.Name + ': installed assets\qwen-skin\vault-config.js missing')
    [void]$actual.Remove($cfgName)
    Assert-True ($actual.Count -eq $expected.Count) ($Case.Name + ': installed asset file count differs from fixture source')
    foreach ($k in $expected.Keys) {
        Assert-True ($actual.ContainsKey($k)) ($Case.Name + ': installed asset missing: ' + $k)
        Assert-True ($actual[$k] -eq $expected[$k]) ($Case.Name + ': installed asset differs from fixture source: ' + $k)
    }

    $tokenPath = Join-Path $Case.DataRoot 'vault-token'
    Assert-True (Test-Path -LiteralPath $tokenPath -PathType Leaf) ($Case.Name + ': vault-token missing after successful install')
    $tokenText = ([IO.File]::ReadAllText($tokenPath, $utf8)).Trim()
    Assert-True ($tokenText -match '^[0-9a-f]{64}$') ($Case.Name + ': vault-token is not 64 lowercase hex characters')
    $cfgToken = Get-VaultConfigToken (Join-Path $dst 'vault-config.js')
    Assert-True ($null -ne $cfgToken) ($Case.Name + ': installed vault-config.js has no token field')
    Assert-True ($cfgToken -eq $tokenText) ($Case.Name + ': installed vault-config.js token does not match vault-token')

    Assert-FileHash (Join-Path $Case.DataRoot 'backup-before-install\index.html') $script:refHash ($Case.Name + ': backup-before-install/index.html differs from original')
    Assert-CommonFiles $Case
    Assert-NoJournalStorage $Case.DataRoot ($Case.Name + ': installed')
    Assert-NoAppLeftovers $Case ($Case.Name + ': installed')
}

function New-AppFixture {
    param(
        [Parameter(Mandatory = $true)][string]$AppBase,
        [switch]$NoGz,
        [switch]$OldAssets,
        [switch]$ForeignDir,
        [string]$OldConfigToken = ''
    )
    $web = Join-Path $AppBase 'runtime\qwen-code\lib\web-shell'
    New-Item -ItemType Directory -Path $web -Force | Out-Null
    [IO.File]::WriteAllBytes((Join-Path $web 'index.html'), $script:refBytes)
    $statePath = Join-Path $web 'state.txt'
    [IO.File]::WriteAllText($statePath, "keep-state-file`n", $utf8)
    $gzHash = $null
    if (-not $NoGz) {
        $gzPath = Join-Path $web 'index.html.gz'
        [IO.File]::WriteAllBytes($gzPath, (Get-GzipBytes $script:refBytes))
        $gzHash = Get-FileSha256 $gzPath
    }
    if ($OldAssets) {
        $old = Join-Path $web 'assets\qwen-skin'
        New-Item -ItemType Directory -Path (Join-Path $old 'legacy') -Force | Out-Null
        [IO.File]::WriteAllText((Join-Path $old 'old-theme.css'), ".old-theme { color: #123456; }`n", $utf8)
        [IO.File]::WriteAllText((Join-Path $old 'legacy\old-marker.txt'), "old-asset`n", $utf8)
        $oldConfig = "window.__QWEN_SKIN_VAULT__ = { origin: 'http://127.0.0.1:43177', token: '" + $OldConfigToken + "', deskLang: '' };`n"
        [IO.File]::WriteAllText((Join-Path $old 'vault-config.js'), $oldConfig, $utf8)
    }
    $foreignHash = $null
    if ($ForeignDir) {
        $foreign = Join-Path $web 'assets\.qwen-skin-foreign-keep'
        New-Item -ItemType Directory -Path $foreign -Force | Out-Null
        [IO.File]::WriteAllText((Join-Path $foreign 'keep.txt'), "unrelated-dir-keep`n", $utf8)
        $foreignHash = Get-TreeFingerprint $foreign
    }
    return [pscustomobject]@{
        AppRoot = $web
        OriginalIndexHash = (Get-FileSha256 (Join-Path $web 'index.html'))
        OriginalGzHash = $gzHash
        HadGz = (-not $NoGz)
        HadOldAssets = [bool]$OldAssets
        OriginalAssetsFingerprint = (Get-TreeFingerprint (Join-Path $web 'assets\qwen-skin'))
        StateFileHash = (Get-FileSha256 $statePath)
        ForeignDir = [bool]$ForeignDir
        ForeignFingerprint = $foreignHash
    }
}

function New-DataFixture {
    param(
        [Parameter(Mandatory = $true)][string]$DataRoot,
        [string]$TokenText = '',
        [switch]$NoToken,
        [switch]$NoBackup
    )
    New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $DataRoot 'vault') -Force | Out-Null
    $userFile = Join-Path $DataRoot 'user-file.txt'
    $vaultNote = Join-Path $DataRoot 'vault\user-note.txt'
    [IO.File]::WriteAllText($userFile, "user-file-keep`n", $utf8)
    [IO.File]::WriteAllText($vaultNote, "user-data-keep`n", $utf8)
    $tokenPath = Join-Path $DataRoot 'vault-token'
    $tokenExisted = -not $NoToken
    if ($tokenExisted) { [IO.File]::WriteAllText($tokenPath, $TokenText, $utf8) }
    $backupPath = Join-Path $DataRoot 'backup-before-install\index.html'
    if (-not $NoBackup) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $backupPath) -Force | Out-Null
        [IO.File]::WriteAllBytes($backupPath, $script:refBytes)
    }
    $tokenHash = $null
    if ($tokenExisted) { $tokenHash = Get-FileSha256 $tokenPath }
    $backupHash = $null
    if (-not $NoBackup) { $backupHash = Get-FileSha256 $backupPath }
    return [pscustomobject]@{
        TokenExisted = $tokenExisted
        TokenHash = $tokenHash
        BackupHash = $backupHash
        UserFileHash = (Get-FileSha256 $userFile)
        VaultNoteHash = (Get-FileSha256 $vaultNote)
    }
}

function New-CaseRecord {
    param(
        [string]$Name,
        $App,
        $Data,
        [string]$DataRoot,
        [string]$PreInstallTokenText,
        [string]$OldConfigToken
    )
    return [pscustomobject]@{
        Name = $Name
        AppRoot = $App.AppRoot
        DataRoot = $DataRoot
        OriginalIndexHash = $App.OriginalIndexHash
        OriginalGzHash = $App.OriginalGzHash
        HadGz = [bool]$App.HadGz
        HadOldAssets = [bool]$App.HadOldAssets
        OriginalAssetsFingerprint = $App.OriginalAssetsFingerprint
        OldConfigToken = $OldConfigToken
        PreInstallTokenText = $PreInstallTokenText
        TokenExisted = [bool]$Data.TokenExisted
        OriginalTokenHash = $Data.TokenHash
        OriginalBackupHash = $Data.BackupHash
        UserFileHash = $Data.UserFileHash
        VaultNoteHash = $Data.VaultNoteHash
        StateFileHash = $App.StateFileHash
        ForeignDir = [bool]$App.ForeignDir
        ForeignFingerprint = $App.ForeignFingerprint
    }
}

function New-InstallCase {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [switch]$NoGz,
        [switch]$OldAssets,
        [switch]$ForeignDir,
        [switch]$NoToken,
        [switch]$CorruptToken,
        [switch]$NoBackup
    )
    $script:caseNo++
    # Short directory name keeps deep staging paths below MAX_PATH; $Name is
    # only used in assertion messages.
    $caseRoot = Join-Path $script:casesRoot ('c' + $script:caseNo)
    $tokenText = $null
    $oldConfigToken = 'no-preinstall-token'
    if (-not $NoToken) {
        if ($CorruptToken) {
            $tokenText = "corrupt-old-token`n"
            $oldConfigToken = 'corrupt-old-token'
        } else {
            $tokenText = $script:defaultToken
            $oldConfigToken = $script:defaultToken
        }
    }
    $app = New-AppFixture -AppBase (Join-Path $caseRoot 'app') -NoGz:$NoGz -OldAssets:$OldAssets -ForeignDir:$ForeignDir -OldConfigToken $oldConfigToken
    $dataRoot = Join-Path $caseRoot 'data'
    $data = New-DataFixture -DataRoot $dataRoot -TokenText $tokenText -NoToken:$NoToken -NoBackup:$NoBackup
    return (New-CaseRecord -Name $Name -App $app -Data $data -DataRoot $dataRoot -PreInstallTokenText $tokenText -OldConfigToken $oldConfigToken)
}

$refPath = Join-Path $here 'app-backup\index.html'
if (-not (Test-Path -LiteralPath $refPath -PathType Leaf)) { throw "Missing reference index.html: $refPath" }
$script:refBytes = [IO.File]::ReadAllBytes($refPath)
$refText = [IO.File]::ReadAllText($refPath, $utf8)
$expectedInstalledHtml = Add-QwenSkinBlock -Html $refText -Lines (Get-QwenSkinInsertLines)
$script:expectedInstalledHash = Get-BytesSha256 ($utf8.GetBytes($expectedInstalledHtml))
$script:refHash = Get-BytesSha256 $script:refBytes

# Keep fixture paths short: Windows PowerShell 5.1 / .NET Framework file APIs
# still hit the 260-character MAX_PATH limit when staging deep asset paths.
$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('qwen-ir-' + [guid]::NewGuid().ToString('N').Substring(0, 16))
$script:fixtureRepo = Join-Path $tempRoot 'repo'
$script:casesRoot = Join-Path $tempRoot 'cases'
$scenarioCount = 0

try {
    # -------- isolated fixture repo (copied from the real repo under test) --------
    New-Item -ItemType Directory -Path $script:fixtureRepo -Force | Out-Null
    foreach ($name in @('install.ps1', 'locate.ps1', 'html-patch.ps1', 'skin-vault.cjs', 'qwen-skin.css', 'qwen-skin.js', 'qwen-skin-ambient.js', 'skinPack.js', 'themes.js')) {
        $src = Join-Path $here $name
        if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { throw "Missing fixture source: $src" }
        Copy-Item -LiteralPath $src -Destination (Join-Path $script:fixtureRepo $name) -Force
    }
    Copy-Item -LiteralPath (Join-Path $here 'assets') -Destination (Join-Path $script:fixtureRepo 'assets') -Recurse -Force
    # The copied install.ps1 must be the script under test, byte for byte.
    Assert-FileHash (Join-Path $script:fixtureRepo 'install.ps1') (Get-FileSha256 (Join-Path $here 'install.ps1')) 'fixture install.ps1 copy'

    # --------------------------------------------------------------------------------
    Write-Host '  [1/9] fresh install + repeat install (idempotence, orphan journal storage)'
    $case = New-InstallCase -Name 'fresh-repeat' -NoToken -NoBackup
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -Label 'fresh install')
    Assert-InstalledState $case
    $token1 = Get-FileSha256 (Join-Path $case.DataRoot 'vault-token')
    $idx1 = Get-FileSha256 (Join-Path $case.AppRoot 'index.html')
    $gz1 = Get-FileSha256 (Join-Path $case.AppRoot 'index.html.gz')
    $assets1 = Get-TreeFingerprint (Join-Path $case.AppRoot 'assets\qwen-skin')
    $cfg1 = Get-FileSha256 (Join-Path $case.AppRoot 'assets\qwen-skin\vault-config.js')
    # Orphaned journal storage without a journal must be cleared on the next run.
    $orphanBackup = Join-Path $case.DataRoot 'install-journal\backups\0123456789abcdef0123456789abcdef'
    New-Item -ItemType Directory -Path $orphanBackup -Force | Out-Null
    [IO.File]::WriteAllText((Join-Path $orphanBackup 'index.html'), 'orphan backup should be removed')
    [IO.File]::WriteAllText((Join-Path $case.DataRoot 'install-journal\journal.json.qwen-skin-tmp-orphan'), 'orphan temp')
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -Label 'repeat install')
    Assert-InstalledState $case
    Assert-FileHash (Join-Path $case.DataRoot 'vault-token') $token1 'repeat install changed vault-token'
    Assert-FileHash (Join-Path $case.AppRoot 'index.html') $idx1 'repeat install changed index.html bytes'
    Assert-FileHash (Join-Path $case.AppRoot 'index.html.gz') $gz1 'repeat install changed index.html.gz bytes'
    Assert-True ((Get-TreeFingerprint (Join-Path $case.AppRoot 'assets\qwen-skin')) -eq $assets1) 'repeat install changed assets'
    Assert-FileHash (Join-Path $case.AppRoot 'assets\qwen-skin\vault-config.js') $cfg1 'repeat install changed vault-config.js'
    Assert-FileAbsent (Join-Path $case.DataRoot 'install-journal') 'orphan journal storage was not cleaned up'
    $scenarioCount++
    Write-Host '  OK  fresh install, repeat install is byte-identical and reuses token, orphan journal storage cleaned'

    # --------------------------------------------------------------------------------
    Write-Host '  [2/9] hard crash after assets swap (fresh app, no old assets)'
    $case = New-InstallCase -Name 'crash-assets-swap' -ForeignDir
    $r = Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_CRASH_AT = 'after-assets-swap' } -ExpectedExit 86 -Label 'assets-swap crash'
    $j = Read-Journal $case.DataRoot
    Assert-True ($null -ne $j) 'assets-swap crash: journal missing'
    Assert-True ([string]$j.Phase -eq 'assets-swapped') ('assets-swap crash: unexpected journal phase ' + $j.Phase)
    Assert-FileHash (Join-Path $case.AppRoot 'index.html') $case.OriginalIndexHash 'assets-swap crash: index.html should still be original'
    Assert-FileHash (Join-Path $case.AppRoot 'index.html.gz') $case.OriginalGzHash 'assets-swap crash: index.html.gz should still be original'
    Assert-True ((Get-TreeFingerprint (Join-Path $case.AppRoot 'assets\qwen-skin')) -ne $case.OriginalAssetsFingerprint) 'assets-swap crash: new assets were not placed before the crash'
    Assert-FileAbsent (Join-Path $case.AppRoot ('assets\.qwen-skin-staging-' + $j.Stamp)) 'assets-swap crash: staging dir should have been moved'
    # Simulated orphan atomic temp files from the kill.
    [IO.File]::WriteAllText((Join-Path $case.AppRoot '.index.html.qwen-skin-tmp-orphan'), 'dead-temp')
    [IO.File]::WriteAllText((Join-Path $case.AppRoot '.index.html.gz.qwen-skin-tmp-orphan'), 'dead-temp')
    # The very next normal run must recover, then install.
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -Label 'install after assets-swap crash')
    Assert-InstalledState $case
    Assert-True (Test-Path -LiteralPath (Join-Path $case.AppRoot 'assets\.qwen-skin-foreign-keep\keep.txt') -PathType Leaf) 'foreign .qwen-skin-* dir was removed'
    $scenarioCount++
    Write-Host '  OK  assets-swap crash -> next normal run recovers and installs; orphan temp files removed; unrelated .qwen-skin-* dir kept'

    # --------------------------------------------------------------------------------
    Write-Host '  [3/9] hard crash after assets swap but before the journal phase update'
    $case = New-InstallCase -Name 'crash-assets-before-journal'
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_CRASH_AT = 'after-assets-swap-before-journal' } -ExpectedExit 86 -Label 'phase-lag assets crash')
    $j = Read-Journal $case.DataRoot
    Assert-True ($null -ne $j) 'phase-lag assets crash: journal missing'
    Assert-True ([string]$j.Phase -eq 'committing-assets') ('phase-lag assets crash: unexpected journal phase ' + $j.Phase)
    Assert-True ((Get-TreeFingerprint (Join-Path $case.AppRoot 'assets\qwen-skin')) -ne $case.OriginalAssetsFingerprint) 'phase-lag assets crash: new assets were not in place before the crash'
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_STOP_AFTER_RECOVERY = '1' } -Label 'recovery-only after phase-lag assets crash')
    Assert-PreInstallState $case
    $scenarioCount++
    Write-Host '  OK  phase-lag crash (journal still says committing-assets) recovers new assets away to the exact pre-install state'

    # --------------------------------------------------------------------------------
    Write-Host '  [4/9] hard crash after index.html replacement (old assets, corrupt pre-install token)'
    $case = New-InstallCase -Name 'crash-index' -OldAssets -CorruptToken
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_CRASH_AT = 'after-index-replace' } -ExpectedExit 86 -Label 'index crash')
    $j = Read-Journal $case.DataRoot
    Assert-True ($null -ne $j) 'index crash: journal missing'
    Assert-True ([string]$j.Phase -eq 'index-replaced') ('index crash: unexpected journal phase ' + $j.Phase)
    Assert-True (Test-Path -LiteralPath $j.OldAssetsDir -PathType Container) 'index crash: old assets dir missing'
    Assert-FileHash (Join-Path $case.AppRoot 'index.html') $script:expectedInstalledHash 'index crash: index.html should already be the new file'
    $newToken = ([IO.File]::ReadAllText((Join-Path $case.DataRoot 'vault-token'), $utf8)).Trim()
    Assert-True ($newToken -match '^[0-9a-f]{64}$') 'index crash: newly generated token is not 64 hex characters'
    Assert-True ((Get-FileSha256 (Join-Path $case.DataRoot 'vault-token')) -ne $case.OriginalTokenHash) 'index crash: token should be the newly generated one before recovery'
    Assert-True (Test-Path -LiteralPath (Join-Path $j.BackupDir 'vault-token') -PathType Leaf) 'index crash: pre-install vault-token backup missing'
    $journalJson = [IO.File]::ReadAllText((Join-Path $case.DataRoot 'install-journal\journal.json'), $utf8)
    Assert-True (-not $journalJson.Contains($newToken)) 'index crash: journal JSON contains the new token'
    Assert-True (-not $journalJson.Contains($case.OldConfigToken)) 'index crash: journal JSON contains the pre-install token'
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_STOP_AFTER_RECOVERY = '1' } -Label 'recovery-only after index crash')
    Assert-PreInstallState $case
    Assert-OldConfigMatchesToken $case
    Assert-FileHash (Join-Path $case.DataRoot 'vault-token') $case.OriginalTokenHash 'index crash: corrupt pre-install token bytes were not restored'
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -Label 'install after index crash recovery')
    Assert-InstalledState $case
    $scenarioCount++
    Write-Host '  OK  index crash recovers index/gz/old assets/corrupt token; old vault-config.js and token agree; next install succeeds with a new matching token'

    # --------------------------------------------------------------------------------
    Write-Host '  [5/9] hard crash after index.html.gz replacement (no pre-install .gz)'
    $case = New-InstallCase -Name 'crash-gz-nogz' -NoGz
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_CRASH_AT = 'after-gz-replace' } -ExpectedExit 86 -Label 'gz crash')
    $j = Read-Journal $case.DataRoot
    Assert-True ($null -ne $j) 'gz crash: journal missing'
    Assert-True ([string]$j.Phase -eq 'gz-replaced') ('gz crash: unexpected journal phase ' + $j.Phase)
    Assert-True (Test-Path -LiteralPath (Join-Path $case.AppRoot 'index.html.gz') -PathType Leaf) 'gz crash: index.html.gz should exist before recovery'
    Assert-FileHash (Join-Path $case.AppRoot 'index.html') $script:expectedInstalledHash 'gz crash: index.html should already be the new file'
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_STOP_AFTER_RECOVERY = '1' } -Label 'recovery-only after gz crash')
    Assert-PreInstallState $case
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -Label 'install after gz crash recovery')
    Assert-InstalledState $case
    Assert-FileHash (Join-Path $case.DataRoot 'vault-token') $case.OriginalTokenHash 'gz crash: valid pre-install token was not preserved'
    $scenarioCount++
    Write-Host '  OK  gz crash restores index.html and deletes the gz that did not exist before; token preserved; next install succeeds'

    # --------------------------------------------------------------------------------
    Write-Host '  [6/9] hard crash after the install was verified/committed, before old-assets cleanup'
    $case = New-InstallCase -Name 'crash-committed' -OldAssets
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_CRASH_AT = 'after-committed' } -ExpectedExit 86 -Label 'committed crash')
    $j = Read-Journal $case.DataRoot
    Assert-True ($null -ne $j) 'committed crash: journal missing'
    Assert-True ([string]$j.Phase -eq 'committed') ('committed crash: unexpected journal phase ' + $j.Phase)
    Assert-True (Test-Path -LiteralPath $j.OldAssetsDir -PathType Container) 'committed crash: old assets dir missing'
    Assert-FileHash (Join-Path $case.AppRoot 'index.html') $script:expectedInstalledHash 'committed crash: index.html should be installed'
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_STOP_AFTER_RECOVERY = '1' } -Label 'recovery-only after committed crash')
    # A committed install must NOT be rolled back; only cleanup is finished.
    Assert-InstalledState $case
    Assert-True ((Get-TreeFingerprint (Join-Path $case.AppRoot 'assets\qwen-skin')) -ne $case.OriginalAssetsFingerprint) 'committed crash: new assets were unexpectedly rolled back'
    $scenarioCount++
    Write-Host '  OK  committed-phase crash keeps the new install (no rollback), finishes old-asset cleanup, removes journal'

    # --------------------------------------------------------------------------------
    Write-Host '  [7/9] caught commit failure + complete rollback with newly generated token'
    $case = New-InstallCase -Name 'rollback-complete' -OldAssets -NoToken
    $r = Invoke-Install -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_FAIL_AT = 'after-index-replace' }
    Assert-True ($r.ExitCode -eq 1) ('rollback-complete: expected exit 1, got ' + $r.ExitCode + ". Output:`n" + $r.Output)
    Assert-PreInstallState $case
    Assert-OldConfigMatchesToken $case
    Assert-FileAbsent (Join-Path $case.DataRoot 'vault-token') 'rollback-complete: newly generated token was not removed on rollback'
    Assert-NoJournalStorage $case.DataRoot 'rollback-complete'
    $scenarioCount++
    Write-Host '  OK  failed commit + complete rollback removes the new token and journal; old vault-config.js and absent token match pre-install state'

    # --------------------------------------------------------------------------------
    Write-Host '  [8/9] caught failure + incomplete rollback keeps journal; next run recovers and installs'
    $case = New-InstallCase -Name 'rollback-incomplete' -OldAssets -NoToken
    $r = Invoke-Install -AppRoot $case.AppRoot -DataRoot $case.DataRoot -EnvVars @{ QWEN_SKIN_TEST_FAIL_AT = 'after-index-replace'; QWEN_SKIN_TEST_FAIL_ROLLBACK = 'index' }
    Assert-True ($r.ExitCode -eq 1) ('rollback-incomplete: expected exit 1, got ' + $r.ExitCode + ". Output:`n" + $r.Output)
    $j = Read-Journal $case.DataRoot
    Assert-True ($null -ne $j) 'rollback-incomplete: journal was not kept'
    Assert-True ([string]$j.Phase -eq 'index-replaced') ('rollback-incomplete: unexpected journal phase ' + $j.Phase)
    Assert-True (Test-Path -LiteralPath (Join-Path $j.BackupDir 'index.html') -PathType Leaf) 'rollback-incomplete: index backup missing'
    Assert-True (Test-Path -LiteralPath (Join-Path $j.BackupDir 'index.html.gz') -PathType Leaf) 'rollback-incomplete: gz backup missing'
    # The injected rollback failure leaves the new index.html, while gz, assets
    # and token were rolled back by the independent rollback pieces.
    Assert-FileHash (Join-Path $case.AppRoot 'index.html') $script:expectedInstalledHash 'rollback-incomplete: index.html should still be the new file'
    Assert-FileHash (Join-Path $case.AppRoot 'index.html.gz') $case.OriginalGzHash 'rollback-incomplete: gz should have been rolled back'
    Assert-True ((Get-TreeFingerprint (Join-Path $case.AppRoot 'assets\qwen-skin')) -eq $case.OriginalAssetsFingerprint) 'rollback-incomplete: assets should have been rolled back'
    Assert-FileAbsent (Join-Path $case.DataRoot 'vault-token') 'rollback-incomplete: newly generated token should have been removed'
    # The next normal run recovers the leftover new index.html from the journal,
    # then proceeds with the installation.
    [void](Invoke-InstallExpect -AppRoot $case.AppRoot -DataRoot $case.DataRoot -Label 'install after incomplete rollback')
    Assert-InstalledState $case
    $scenarioCount++
    Write-Host '  OK  incomplete rollback keeps journal/backups; next normal run recovers the remaining index.html and installs cleanly'

    # --------------------------------------------------------------------------------
    Write-Host '  [9/9] pending journal for another AppRoot is never touched'
    $sharedRoot = Join-Path $script:casesRoot 'c10'
    $sharedDataRoot = Join-Path $sharedRoot 'd'
    $sharedData = New-DataFixture -DataRoot $sharedDataRoot -TokenText $defaultToken
    $appInfoA = New-AppFixture -AppBase (Join-Path $sharedRoot 'a') -OldAssets -OldConfigToken $defaultToken
    $appInfoB = New-AppFixture -AppBase (Join-Path $sharedRoot 'b') -OldConfigToken $defaultToken
    $caseA = New-CaseRecord -Name 'different-approot-A' -App $appInfoA -Data $sharedData -DataRoot $sharedDataRoot -PreInstallTokenText $defaultToken -OldConfigToken $defaultToken
    $caseB = New-CaseRecord -Name 'different-approot-B' -App $appInfoB -Data $sharedData -DataRoot $sharedDataRoot -PreInstallTokenText $defaultToken -OldConfigToken $defaultToken
    [void](Invoke-InstallExpect -AppRoot $caseA.AppRoot -DataRoot $sharedDataRoot -EnvVars @{ QWEN_SKIN_TEST_CRASH_AT = 'after-index-replace' } -ExpectedExit 86 -Label 'crash on AppRoot A')
    $journalPath = Join-Path $sharedDataRoot 'install-journal\journal.json'
    $journalHashBefore = Get-FileSha256 $journalPath
    $j = Read-Journal $sharedDataRoot
    Assert-True ($null -ne $j) 'different-AppRoot: journal on A missing after crash'
    $backupFingerprintBefore = Get-TreeFingerprint $j.BackupDir
    $oldDirFingerprintBefore = Get-TreeFingerprint $j.OldAssetsDir
    $oldDirExistedBefore = Test-Path -LiteralPath $j.OldAssetsDir -PathType Container
    $rB = Invoke-Install -AppRoot $caseB.AppRoot -DataRoot $sharedDataRoot
    Assert-True ($rB.ExitCode -eq 1) ('different-AppRoot: install on B expected abort exit 1, got ' + $rB.ExitCode + ". Output:`n" + $rB.Output)
    # The console host wraps long error lines, so compare after removing CR/LF.
    $compactOutput = ($rB.Output -replace "[\r\n]", '')
    Assert-True ($compactOutput.ToLowerInvariant().Contains($caseA.AppRoot.ToLowerInvariant())) ('different-AppRoot: abort message does not name the pending journal target. Output: ' + $rB.Output)
    # B must be completely untouched.
    Assert-FileHash (Join-Path $caseB.AppRoot 'index.html') $caseB.OriginalIndexHash 'different-AppRoot: B index.html was modified'
    Assert-FileHash (Join-Path $caseB.AppRoot 'index.html.gz') $caseB.OriginalGzHash 'different-AppRoot: B index.html.gz was modified'
    Assert-True ((Get-TreeFingerprint (Join-Path $caseB.AppRoot 'assets\qwen-skin')) -eq $caseB.OriginalAssetsFingerprint) 'different-AppRoot: B assets\qwen-skin was modified'
    $bAssetsDir = Join-Path $caseB.AppRoot 'assets'
    if (Test-Path -LiteralPath $bAssetsDir -PathType Container) {
        $bLeft = @(Get-ChildItem -LiteralPath $bAssetsDir -Force | Where-Object { $_.Name -like '.qwen-skin-*' })
        Assert-True ($bLeft.Count -eq 0) 'different-AppRoot: B has unexpected .qwen-skin-* directories'
    }
    Assert-True (@(Get-ChildItem -LiteralPath $caseB.AppRoot -Force -File | Where-Object { $_.Name -like '*.qwen-skin-tmp-*' }).Count -eq 0) 'different-AppRoot: B has unexpected installer temp files'
    Assert-FileHash (Join-Path $caseB.AppRoot 'state.txt') $caseB.StateFileHash 'different-AppRoot: B state file was modified'
    # A's pending journal, backups and old assets dir must be untouched too.
    Assert-FileHash $journalPath $journalHashBefore 'different-AppRoot: pending journal was modified'
    Assert-True ((Get-TreeFingerprint $j.BackupDir) -eq $backupFingerprintBefore) 'different-AppRoot: pending journal backups were modified'
    Assert-True ((Test-Path -LiteralPath $j.OldAssetsDir -PathType Container) -eq $oldDirExistedBefore) 'different-AppRoot: old assets dir existence changed'
    Assert-True ((Get-TreeFingerprint $j.OldAssetsDir) -eq $oldDirFingerprintBefore) 'different-AppRoot: old assets dir content changed'
    # Recover A (and only A).
    [void](Invoke-InstallExpect -AppRoot $caseA.AppRoot -DataRoot $sharedDataRoot -EnvVars @{ QWEN_SKIN_TEST_STOP_AFTER_RECOVERY = '1' } -Label 'recovery-only for AppRoot A')
    Assert-PreInstallState $caseA
    $scenarioCount++
    Write-Host '  OK  journal for AppRoot A is never touched by an install for AppRoot B (which aborts); A recovers cleanly'

    Write-Host ("Install recovery tests passed: {0} scenarios, {1} install.ps1 invocations." -f $scenarioCount, $script:installCount)
} finally {
    if (Test-Path -LiteralPath $tempRoot) {
        for ($i = 0; $i -lt 4; $i++) {
            try {
                Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction Stop
                break
            } catch {
                Start-Sleep -Milliseconds 200
            }
        }
        if (Test-Path -LiteralPath $tempRoot) {
            Write-Warning ("Could not fully remove temp dir: " + $tempRoot)
        }
    }
}
