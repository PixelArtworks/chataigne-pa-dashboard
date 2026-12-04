# Build a standalone Olympia (Kensington) dashboard bundle.
#
# Same shape as build-modon-bundle.ps1:
#   1. Copy dist/ to dist-olympia/
#   2. Patch the JS bundle so the brand defaults to "olympia" with no ?brand=
#   3. Drop PA/BAT/MODON-only fonts and the picker/scheduler surfaces
#   4. Zip it
#
# Re-run `npm run build` first if source has changed.
# -Deploy <path> also copies the result straight into a Chataigne dashboard folder.

param([string]$Deploy)

$ErrorActionPreference = 'Stop'
$projectRoot = Resolve-Path "$PSScriptRoot\.."
$srcDist     = Join-Path $projectRoot 'dist'
$outDir      = Join-Path $projectRoot 'dist-olympia'
$zipName     = "olympia-dashboard-$(Get-Date -Format 'yyyyMMdd-HHmm').zip"
$zipPath     = Join-Path $projectRoot $zipName

if (-not (Test-Path $srcDist)) { throw "dist/ not found at $srcDist - run 'npm run build' first." }

if (Test-Path $outDir) { Remove-Item $outDir -Recurse -Force }
Copy-Item $srcDist $outDir -Recurse

# Olympia ships the dashboard only.
foreach ($f in @('scheduler.html', 'picker.html')) {
  $p = Join-Path $outDir $f
  if (Test-Path $p) { Remove-Item $p -Force; Write-Host "Excluded $f" }
}
foreach ($d in @('scheduler', 'picker-data')) {
  $p = Join-Path $outDir $d
  if (Test-Path $p) { Remove-Item $p -Recurse -Force; Write-Host "Excluded $d/" }
}

# Brand default pa -> olympia
$bundleFile = Get-ChildItem (Join-Path $outDir 'assets') -Filter 'index-*.js' | Select-Object -First 1
if (-not $bundleFile) { throw "Couldn't find JS bundle in dist/assets/" }
$bundle  = Get-Content $bundleFile.FullName -Raw
$patched = $bundle -replace [regex]::Escape('get("brand")||"pa"'), 'get("brand")||"olympia"'
$patched = $patched -replace [regex]::Escape("get('brand')||'pa'"), "get('brand')||'olympia'"
if ($patched -eq $bundle) {
  Write-Warning "JS bundle patch didn't match - inspect $($bundleFile.Name) manually."
} else {
  Set-Content -NoNewline -Path $bundleFile.FullName -Value $patched
  Write-Host "Patched JS bundle to default brand=olympia"
}

# Olympia uses no bundled webfonts (system stack) - drop every other brand's.
$fontDir = Join-Path $outDir 'fonts'
if (Test-Path $fontDir) {
  Get-ChildItem $fontDir -File | Remove-Item -Force
  Write-Host "Stripped other brands' fonts"
}
foreach ($f in @('bat-logo-white.png')) {
  $p = Join-Path $outDir $f
  if (Test-Path $p) { Remove-Item $p -Force }
}

if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path "$outDir\*" -DestinationPath $zipPath -CompressionLevel Optimal
Write-Host "`nWrote $zipPath ($([math]::Round((Get-Item $zipPath).Length / 1KB)) KB)"

if ($Deploy) {
  if (-not (Test-Path $Deploy)) { New-Item -ItemType Directory -Force $Deploy | Out-Null }
  Get-ChildItem $Deploy -Force | Remove-Item -Recurse -Force
  Copy-Item "$outDir\*" $Deploy -Recurse -Force
  Write-Host "Deployed to $Deploy"
}
