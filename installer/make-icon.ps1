param(
    [string]$Source = '',
    [string]$OutDir = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Source) { $Source = Join-Path (Split-Path -Parent $here) 'assets\shared\mascot-chibi.png' }
if (-not $OutDir) { $OutDir = $here }
if (-not (Test-Path -LiteralPath $Source)) { throw "Mascot source not found: $Source" }
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

function New-RoundedPath {
    param([int]$X, [int]$Y, [int]$W, [int]$H, [int]$R)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = [Math]::Min([Math]::Min($W, $H), $R * 2)
    if ($d -lt 2) { $d = 2 }
    $path.AddArc($X, $Y, $d, $d, 180, 90)
    $path.AddArc($X + $W - $d, $Y, $d, $d, 270, 90)
    $path.AddArc($X + $W - $d, $Y + $H - $d, $d, $d, 0, 90)
    $path.AddArc($X, $Y + $H - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

$src = [System.Drawing.Image]::FromFile($Source)
try {
    $crop = New-Object System.Drawing.Rectangle(105, 0, 470, 470)

    function New-IconBitmap {
        param([int]$Size)
        $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        try {
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
            $g.Clear([System.Drawing.Color]::Transparent)

            $pad = [Math]::Max(1, [int]($Size * 0.025))
            $w = $Size - 2 * $pad
            $radius = [int]($Size * 0.23)
            $path = New-RoundedPath -X $pad -Y $pad -W $w -H $w -R $radius
            $rect = New-Object System.Drawing.Rectangle($pad, $pad, $w, $w)
            $grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
                $rect,
                [System.Drawing.Color]::FromArgb(255, 40, 22, 52),
                [System.Drawing.Color]::FromArgb(255, 100, 43, 86),
                45.0)
            $g.FillPath($grad, $path)

            $glow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(46, 255, 170, 202))
            $g.FillEllipse($glow, [int]($Size * 0.52), [int](-$Size * 0.18), [int]($Size * 0.72), [int]($Size * 0.72))
            $glow2 = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(34, 130, 140, 255))
            $g.FillEllipse($glow2, [int](-$Size * 0.22), [int]($Size * 0.62), [int]($Size * 0.60), [int]($Size * 0.60))
            $glow.Dispose()
            $glow2.Dispose()

            $innerPad = [Math]::Max(2, [int]($Size * 0.045))
            $clip = New-RoundedPath -X $innerPad -Y $innerPad -W ($Size - 2 * $innerPad) -H ($Size - 2 * $innerPad) -R ([int]($Size * 0.20))
            $g.SetClip($clip)
            $targetH = [int]($Size * 0.97)
            $targetW = [int]($targetH * $crop.Width / $crop.Height)
            $dx = [int](($Size - $targetW) / 2)
            $dy = [int]($Size * 0.055)
            $dest = New-Object System.Drawing.Rectangle($dx, $dy, $targetW, $targetH)
            $g.DrawImage($src, $dest, $crop, [System.Drawing.GraphicsUnit]::Pixel)
            $g.ResetClip()

            $border = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(225, 245, 143, 171), [float]([Math]::Max(1.0, $Size * 0.024)))
            $border.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
            $g.DrawPath($border, $path)

            $border.Dispose()
            $grad.Dispose()
            $path.Dispose()
            $clip.Dispose()
        } finally {
            $g.Dispose()
        }
        return $bmp
    }

    $banner = New-IconBitmap -Size 256
    try { $banner.Save((Join-Path $OutDir 'banner.png'), [System.Drawing.Imaging.ImageFormat]::Png) }
    finally { $banner.Dispose() }

    $sizes = @(16, 24, 32, 48, 64, 128, 256)
    $entries = @()
    foreach ($size in $sizes) {
        $bmp = New-IconBitmap -Size $size
        $ms = New-Object System.IO.MemoryStream
        try {
            $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
            $bytes = $ms.ToArray()
            $entries += ,@($size, $bytes)
        } finally {
            $ms.Dispose()
            $bmp.Dispose()
        }
    }

    $icoPath = Join-Path $OutDir 'app.ico'
    $fs = [System.IO.File]::Create($icoPath)
    $bw = New-Object System.IO.BinaryWriter($fs)
    try {
        $bw.Write([UInt16]0)
        $bw.Write([UInt16]1)
        $bw.Write([UInt16]$entries.Count)
        $offset = 6 + 16 * $entries.Count
        foreach ($entry in $entries) {
            $size = [int]$entry[0]
            $bytes = [byte[]]$entry[1]
            if ($size -ge 256) {
                $bw.Write([byte]0)
                $bw.Write([byte]0)
            } else {
                $bw.Write([byte]$size)
                $bw.Write([byte]$size)
            }
            $bw.Write([byte]0)
            $bw.Write([byte]0)
            $bw.Write([UInt16]1)
            $bw.Write([UInt16]32)
            $bw.Write([UInt32]$bytes.Length)
            $bw.Write([UInt32]$offset)
            $offset += $bytes.Length
        }
        foreach ($entry in $entries) {
            $bw.Write([byte[]]$entry[1])
        }
    } finally {
        $bw.Dispose()
        $fs.Dispose()
    }
    Write-Host ("Created {0} and banner.png" -f $icoPath)
} finally {
    $src.Dispose()
}
