# Bundle the Tesseract OCR engine with the Windows installers so text
# recognition works without a separate install. Run before `tauri build`
# with `--config scripts/tauri.ocr.conf.json`.
#
# Engine: the lean static build from scripts/build-tesseract.ps1 when present,
# otherwise the UB Mannheim build installed by Chocolatey (Apache-2.0).
# Languages: compact "fast" LSTM models from tesseract-ocr/tessdata_fast.
$ErrorActionPreference = 'Stop'
# English ships with the app; Settings downloads the rest on demand.
$languages = @('eng')
$models = 'https://github.com/tesseract-ocr/tessdata_fast/raw/4.1.0'
$source = 'C:\Program Files\Tesseract-OCR'
$target = Join-Path $PSScriptRoot '..\src-tauri\resources\tesseract'
$lean = Join-Path $PSScriptRoot '..\.ocr-build'

if (-not (Test-Path "$source\tesseract.exe")) {
  choco install tesseract -y --no-progress
}
Remove-Item $target -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$target\tessdata" | Out-Null
$engine = if (Test-Path "$lean\tesseract.exe") { $lean } else { $source }
Write-Output "Bundling the Tesseract engine from $engine"
# Only the DLLs tesseract.exe loads (none for the lean build): the install
# folder also holds larger libraries that OCR never uses.
$dlls = @(python "$PSScriptRoot\dll-closure.py" "$engine\tesseract.exe")
if ($LASTEXITCODE -ne 0) { throw 'Could not list the DLLs tesseract.exe needs.' }
Copy-Item "$engine\tesseract.exe" $target
$dlls | Where-Object { $_ } | ForEach-Object { Copy-Item (Join-Path $engine $_) $target }
Write-Output ("Bundling {0} engine DLLs." -f @($dlls | Where-Object { $_ }).Count)
if (Test-Path "$engine\licenses") { Copy-Item "$engine\licenses" $target -Recurse }
Copy-Item "$source\tessdata\configs" "$target\tessdata" -Recurse
Get-ChildItem $source -File | Where-Object Name -Match '^(LICENSE|COPYING|AUTHORS)' |
  Copy-Item -Destination $target

foreach ($language in $languages) {
  Invoke-WebRequest "$models/$language.traineddata" -OutFile "$target\tessdata\$language.traineddata"
}

# Fail the build if the bundled engine cannot see every language.
$env:TESSDATA_PREFIX = "$target\tessdata"
$installed = & "$target\tesseract.exe" --list-langs 2>&1 | ForEach-Object { "$_".Trim() }
$missing = $languages | Where-Object { $installed -notcontains $_ }
if ($missing) { throw "Bundled Tesseract is missing: $($missing -join ', ')" }

# Read a real image with the bundled engine alone, away from the install.
Add-Type -AssemblyName System.Drawing
$sample = Join-Path ([IO.Path]::GetTempPath()) 'snapnote-ocr-check.png'
$bitmap = New-Object Drawing.Bitmap 640, 120
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$graphics.Clear([Drawing.Color]::White)
$graphics.TextRenderingHint = 'AntiAlias'
$graphics.DrawString('SnapNote reads 2048', (New-Object Drawing.Font 'Arial', 40), [Drawing.Brushes]::Black, 10, 25)
$bitmap.Save($sample, [Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose(); $bitmap.Dispose()
$env:PATH = "$target;$env:SystemRoot\System32"
$text = & "$target\tesseract.exe" $sample stdout -l eng 2>$null
if ("$text" -notmatch 'SnapNote reads 2048') { throw "Bundled Tesseract could not read the check image: '$text'" }
Write-Output "Bundled Tesseract read the check image: $("$text".Trim())"
$size = (Get-ChildItem $target -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
$data = (Get-ChildItem "$target\tessdata" -Filter *.traineddata | Measure-Object Length -Sum).Sum / 1MB
Write-Output ("Bundled Tesseract with {0} languages ({1:N1} MB: {2:N1} MB engine, {3:N1} MB language data)." -f $languages.Count, $size, ($size - $data), $data)
