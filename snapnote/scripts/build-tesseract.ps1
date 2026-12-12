# Build a lean, self-contained tesseract.exe for the Windows installers.
#
# The prebuilt Windows engine needs 33 DLLs (46 MB) because it is built with
# URL downloads (curl), archive reading (libarchive) and their dependencies.
# SnapNote only reads PNG files from disk, so build Tesseract and Leptonica
# without those extras, statically linked: one exe, no DLLs.
$ErrorActionPreference = 'Stop'
$vcpkg = Join-Path $env:VCPKG_INSTALLATION_ROOT 'vcpkg.exe'
$triplet = 'x64-windows-static-release'
$out = Join-Path $PSScriptRoot '..\.ocr-build'

& $vcpkg install 'tesseract[core]' 'leptonica[core]' --triplet $triplet `
  --overlay-triplets (Join-Path $PSScriptRoot 'triplets') --clean-after-build
if ($LASTEXITCODE -ne 0) { throw 'vcpkg could not build Tesseract.' }

$installed = Join-Path $env:VCPKG_INSTALLATION_ROOT "installed\$triplet"
$exe = Get-ChildItem "$installed\tools" -Recurse -Filter tesseract.exe | Select-Object -First 1
if (-not $exe) { throw 'The Tesseract build produced no tesseract.exe.' }
Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$out\licenses" | Out-Null
Copy-Item $exe.FullName $out
# Every statically linked library's licence travels with the engine.
Get-ChildItem "$installed\share" -Directory | ForEach-Object {
  $copyright = Join-Path $_.FullName 'copyright'
  if (Test-Path $copyright) { Copy-Item $copyright "$out\licenses\$($_.Name).txt" }
}
Write-Output ("Built lean tesseract.exe ({0:N1} MB)." -f ((Get-Item "$out\tesseract.exe").Length / 1MB))
