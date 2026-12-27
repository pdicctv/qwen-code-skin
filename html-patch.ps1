# Shared helpers for injecting and removing the Qwen Code skin block.
# Dot-source this file from install.ps1, uninstall.ps1 and test-roundtrip.ps1.

function Get-QwenSkinInsertLines {
    return @(
        '<!-- QWEN_CODE_SKIN_START -->',
        '<link rel="stylesheet" href="/assets/qwen-skin/qwen-skin.css">',
        '<script src="/assets/qwen-skin/themes.js"></script>',
        '<script src="/assets/qwen-skin/qwen-skin-ambient.js"></script>',
        '<script src="/assets/qwen-skin/skinPack.js"></script>',
        '<script src="/assets/qwen-skin/vault-config.js"></script>',
        '<script src="/assets/qwen-skin/qwen-skin.js"></script>',
        '<!-- QWEN_CODE_SKIN_END -->'
    )
}

function Remove-QwenSkinBlock {
    param(
        [Parameter(Mandatory = $true)]
        [AllowEmptyString()]
        [string]$Html
    )
    # The trailing newline belongs to the inserted block.  Leading indentation is
    # deliberately NOT consumed: for the new line-anchored layout it is original
    # file content, and removing it would make uninstall lossy.
    return [regex]::Replace($Html, '<!--\s*QWEN_CODE_SKIN_START\s*-->[\s\S]*?<!--\s*QWEN_CODE_SKIN_END\s*-->[ \t]*\r?\n?', '')
}

function Add-QwenSkinBlock {
    param(
        [Parameter(Mandatory = $true)]
        [AllowEmptyString()]
        [string]$Html,
        [Parameter(Mandatory = $true)]
        [string[]]$Lines
    )
    $newline = "`n"
    if ($Html.Contains("`r`n")) { $newline = "`r`n" }

    # Insert as whole lines at the start of the line that owns </head>.  Every
    # original byte (including the two-space indentation before </head>) stays
    # untouched, so Remove-QwenSkinBlock can restore the file byte-for-byte.
    $match = [regex]::Match($Html, '(?m)^[ \t]*</head>')
    if (-not $match.Success) {
        throw 'No line-anchored </head> found in index.html; refusing to edit.'
    }
    $block = ($Lines -join $newline) + $newline
    return $Html.Insert($match.Index, $block)
}
