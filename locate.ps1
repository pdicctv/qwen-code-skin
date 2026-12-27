# Shared Qwen Code Desktop discovery helpers (dot-source this file).

function Get-QwenCodeDesktopRoots {
    $roots = New-Object System.Collections.Generic.List[string]
    $keys = @(
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    foreach ($key in $keys) {
        Get-ItemProperty $key -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -eq 'Qwen Code Desktop' -and $_.InstallLocation } |
            ForEach-Object { $roots.Add(([string]$_.InstallLocation).Trim().Trim('"')) }
    }
    if ($env:LOCALAPPDATA) {
        $roots.Add((Join-Path $env:LOCALAPPDATA 'Programs\Qwen Code Desktop'))
        $roots.Add((Join-Path $env:LOCALAPPDATA 'Qwen Code Desktop'))
    }
    if ($env:ProgramFiles) { $roots.Add((Join-Path $env:ProgramFiles 'Qwen Code Desktop')) }
    return @($roots | Select-Object -Unique)
}

function Resolve-QwenCodeAppRoot {
    param([string]$AppRoot = '')
    if ($AppRoot) {
        $AppRoot = $AppRoot.Trim().Trim('"')
        if (-not (Test-Path -LiteralPath (Join-Path $AppRoot 'index.html'))) {
            throw "找不到 $AppRoot\index.html。请确认 -AppRoot 指向 ...\runtime\qwen-code\lib\web-shell"
        }
        return $AppRoot
    }
    foreach ($desktopRoot in (Get-QwenCodeDesktopRoots)) {
        $webRoot = Join-Path $desktopRoot 'runtime\qwen-code\lib\web-shell'
        if (Test-Path -LiteralPath (Join-Path $webRoot 'index.html')) { return $webRoot }
    }
    throw '找不到 Qwen Code Desktop 的 Web Shell。请安装/升级 Qwen Code Desktop，或用 -AppRoot 指定 ...\runtime\qwen-code\lib\web-shell 目录。'
}

function Get-QwenCodeBundledNode {
    param([string]$AppRoot)
    if ($AppRoot) {
        $runtimeRoot = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $AppRoot))
        $bundled = Join-Path $runtimeRoot 'qwen-code\node\node.exe'
        if (Test-Path -LiteralPath $bundled) { return $bundled }
    }
    return $null
}
