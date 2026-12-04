# Build a standalone MODON dashboard bundle.
#
# Starts from the regular Vue dist/ output (already built), then:
#   1. Copies it to dist-modon/
#   2. Patches the JS bundle + scheduler.html so the brand defaults to "modon"
#      (instead of "pa") when no ?brand= URL param is present
#   3. Removes the PA-only font files to keep the deployable footprint small
#   4. Zips the result to modon-dashboard-<timestamp>.zip
#
# Re-run `npm run build` before this script if source has changed.

$ErrorActionPreference = 'Stop'
$projectRoot = Resolve-Path "$PSScriptRoot\.."
$srcDist     = Join-Path $projectRoot 'dist'
$outDir      = Join-Path $projectRoot 'dist-modon'
$zipName     = "modon-dashboard-$(Get-Date -Format 'yyyyMMdd-HHmm').zip"
$zipPath     = Join-Path $projectRoot $zipName

if (-not (Test-Path $srcDist)) {
  throw "dist/ not found at $srcDist — run 'npm run build' first."
}

# ── 1. Fresh copy of dist/ ────────────────────────────────────────────────────
if (Test-Path $outDir) { Remove-Item $outDir -Recurse -Force }
Copy-Item $srcDist $outDir -Recurse

# ── 1b. Strip surfaces not used by MODON deployment.
# MODON site-deploy ships ONLY the main dashboard. Scheduler is unthemed for
# MODON and picker is PA-specific tooling — neither belongs in the zip. -------
$dropFiles = @('scheduler.html', 'picker.html')
$dropDirs  = @('scheduler', 'picker-data')
foreach ($f in $dropFiles) {
  $p = Join-Path $outDir $f
  if (Test-Path $p) { Remove-Item $p -Force; Write-Host "✓ Excluded $f" }
}
foreach ($d in $dropDirs) {
  $p = Join-Path $outDir $d
  if (Test-Path $p) { Remove-Item $p -Recurse -Force; Write-Host "✓ Excluded $d/" }
}

# ── 2. Patch JS bundle: brand default 'pa' → 'modon' ──────────────────────────
$bundleFile = Get-ChildItem (Join-Path $outDir 'assets') -Filter 'index-*.js' | Select-Object -First 1
if (-not $bundleFile) { throw "Couldn't find JS bundle in dist/assets/" }

$bundle = Get-Content $bundleFile.FullName -Raw
# Look for the brand-default expression.  Minification may emit single or
# double quotes; handle both.
$patched = $bundle -replace [regex]::Escape('get("brand")||"pa"'), 'get("brand")||"modon"'
$patched = $patched -replace [regex]::Escape("get('brand')||'pa'"), "get('brand')||'modon'"

if ($patched -eq $bundle) {
  Write-Warning "JS bundle patch didn't match any known minified pattern — inspect $($bundleFile.Name) manually."
} else {
  Set-Content -NoNewline -Path $bundleFile.FullName -Value $patched
  Write-Host "✓ Patched JS bundle to default brand=modon"
}

# ── 3. Patch scheduler.html if it's still in the bundle ─────────────────────
# (Currently excluded — see step 1b. Block remains so re-including is one line.)
$schedulerPath = Join-Path $outDir 'scheduler.html'
if (Test-Path $schedulerPath) {
  $scheduler    = Get-Content $schedulerPath -Raw
  $patchedSched = $scheduler -replace [regex]::Escape("get('brand') || 'pa'"), "get('brand') || 'modon'"
  if ($patchedSched -eq $scheduler) {
    Write-Warning "scheduler.html patch didn't match — inspect manually."
  } else {
    Set-Content -NoNewline -Path $schedulerPath -Value $patchedSched
    Write-Host "✓ Patched scheduler.html to default brand=modon"
  }
}

# ── 4. Strip PA-only font files ──────────────────────────────────────────────
$paOnlyFonts = @(
  'GrtskTera-Regular.woff2',
  'GrtskTera-Medium.woff2',
  'Grtsk-Regular.woff2',
  'FKGroteskMono-Medium.woff2'
)
$fontDir = Join-Path $outDir 'fonts'
foreach ($f in $paOnlyFonts) {
  $p = Join-Path $fontDir $f
  if (Test-Path $p) { Remove-Item $p -Force }
}
Write-Host "✓ Stripped PA-only fonts"

# Show what's left
Get-ChildItem $fontDir | Format-Table Name, Length -AutoSize

# ── 5. Zip ───────────────────────────────────────────────────────────────────
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path "$outDir\*" -DestinationPath $zipPath -CompressionLevel Optimal
Write-Host "`n✓ Wrote $zipPath ($([math]::Round((Get-Item $zipPath).Length / 1KB)) KB)"
Write-Host "  Drop the contents into Chataigne's dashboard folder on-site;"
Write-Host "  no URL params needed — opens as the REH brand by default."
