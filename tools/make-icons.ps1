Add-Type -AssemblyName System.Drawing

function New-SideAIcon {
  param(
    [int]$Size,
    [string]$Path,
    [double]$Scale = 1.0,
    [bool]$Maskable = $false
  )

  $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

  $paper = [System.Drawing.ColorTranslator]::FromHtml('#f3ecdd')
  $ink = [System.Drawing.ColorTranslator]::FromHtml('#221d18')
  $rule = [System.Drawing.ColorTranslator]::FromHtml('#d9cdb6')
  $red = [System.Drawing.ColorTranslator]::FromHtml('#c3432b')

  $g.Clear($paper)

  $pad = if ($Maskable) { $Size * 0.14 } else { $Size * 0.09 }
  $rect = New-Object System.Drawing.RectangleF($pad, $pad, ($Size - 2 * $pad), ($Size - 2 * $pad))
  $radius = $Size * 0.1

  function New-RoundedPath {
    param($Rect, [double]$Radius)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $Radius * 2
    $path.AddArc($Rect.X, $Rect.Y, $d, $d, 180, 90)
    $path.AddArc(($Rect.Right - $d), $Rect.Y, $d, $d, 270, 90)
    $path.AddArc(($Rect.Right - $d), ($Rect.Bottom - $d), $d, $d, 0, 90)
    $path.AddArc($Rect.X, ($Rect.Bottom - $d), $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
  }

  $borderPen = New-Object System.Drawing.Pen($rule, [Math]::Max(1.5, $Size / 180))
  $borderPath = New-RoundedPath -Rect $rect -Radius $radius
  $g.DrawPath($borderPen, $borderPath)

  $cx = $Size / 2
  $cy = if ($Maskable) { $Size * 0.47 } else { $Size * 0.46 }
  $r = $Size * 0.29

  $redBrush = New-Object System.Drawing.SolidBrush($red)
  $g.FillEllipse($redBrush, ($cx - $r), ($cy - $r), ($r * 2), ($r * 2))

  $ringPen = New-Object System.Drawing.Pen($paper, [Math]::Max(0.8, $Size / 340))
  $ringPen.Color = [System.Drawing.Color]::FromArgb(140, $paper)
  foreach ($factor in @(0.78, 0.58, 0.38)) {
    $rr = $r * $factor
    $g.DrawEllipse($ringPen, ($cx - $rr), ($cy - $rr), ($rr * 2), ($rr * 2))
  }

  $fontSize = $Size * 0.44
  $font = New-Object System.Drawing.Font('Georgia', $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $brush = New-Object System.Drawing.SolidBrush($paper)
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textRect = New-Object System.Drawing.RectangleF(0, ($cy - $Size * 0.24), $Size, ($Size * 0.52))
  $g.DrawString('A', $font, $brush, $textRect, $format)

  $hole = New-Object System.Drawing.SolidBrush($paper)
  $holeR = $Size * 0.018
  $g.FillEllipse($hole, ($cx - $holeR), ($cy - $holeR), ($holeR * 2), ($holeR * 2))

  $labelSize = $Size * 0.055
  $labelFont = New-Object System.Drawing.Font('Georgia', $labelSize, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $labelBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#5c5146'))
  $labelFormat = New-Object System.Drawing.StringFormat
  $labelFormat.Alignment = [System.Drawing.StringAlignment]::Center
  $labelRect = New-Object System.Drawing.RectangleF(0, ($Size * 0.78), $Size, ($Size * 0.1))
  $g.DrawString('SIDE A', $labelFont, $labelBrush, $labelRect, $labelFormat)

  $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)

  $g.Dispose()
  $bmp.Dispose()
  $font.Dispose()
  $labelFont.Dispose()
}

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
New-SideAIcon -Size 192 -Path (Join-Path $root 'public/icons/icon-192.png') -Maskable $false
New-SideAIcon -Size 512 -Path (Join-Path $root 'public/icons/icon-512.png') -Maskable $false
New-SideAIcon -Size 512 -Path (Join-Path $root 'public/icons/icon-maskable-512.png') -Maskable $true
New-SideAIcon -Size 180 -Path (Join-Path $root 'public/icons/apple-touch-icon.png') -Maskable $false
Write-Output 'icons written'
