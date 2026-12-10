# Bundle the Tesseract OCR engine with the Windows installers so text
# recognition works without a separate install. Run before `tauri build`
# with `--config scripts/tauri.ocr.conf.json`.
#
# Engine: the UB Mannheim build installed by Chocolatey (Apache-2.0).
# Languages: compact "fast" LSTM models from tesseract-ocr/tessdata_fast.
$ErrorActionPreference = 'Stop'
$languages = 'eng', 'urd', 'ara', 'hin', 'fra', 'deu', 'spa', 'por', 'chi_sim'
$models = 'https://github.com/tesseract-ocr/tessdata_fast/raw/4.1.0'
$source = 'C:\Program Files\Tesseract-OCR'
$target = Join-Path $PSScriptRoot '..\src-tauri\resources\tesseract'

if (-not (Test-Path "$source\tesseract.exe")) {
  choco install tesseract -y --no-progress
}
Remove-Item $target -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$target\tessdata" | Out-Null
Copy-Item "$source\tesseract.exe", "$source\*.dll" $target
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
$size = (Get-ChildItem $target -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Output ("Bundled Tesseract with {0} languages ({1:N1} MB)." -f $languages.Count, $size)
