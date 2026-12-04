# Build a BAT-ONLY dashboard bundle for on-site deployment.
# Produces a clean folder + zip containing just the BAT build:
#   index.html, assets/, fonts/ (Aeroport only), bat-logo-white.png
# and patches the default brand to "bat" so the panel opens straight into it.
#
# Usage:  pwsh scripts/build-bat-bundle.ps1
$ErrorActionPreference = 'Stop'
$proj = Split-Path $PSScriptRoot -Parent
$batRoot = 'E:\Web App Projects\BAT Dashboard'
$outDir  = Join-Path $batRoot 'Dashboard-Site'
$zipPath = Join-Path $batRoot 'BAT-Dashboard-Site.zip'

Write-Host '==> Building...'
Push-Location $proj
npm run build | Out-Null
Pop-Location

$dist  = Join-Path $proj 'dist'
$stage = Join-Path $env:TEMP 'bat-bundle-stage'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $stage 'fonts') | Out-Null

# core files only (skip picker*, scheduler.html, picker-data, other-brand fonts)
Copy-Item (Join-Path $dist 'index.html')          $stage
Copy-Item (Join-Path $dist 'assets')              $stage -Recurse
Copy-Item (Join-Path $dist 'bat-logo-white.png')  $stage
Get-ChildItem (Join-Path $dist 'fonts') -Filter 'Aeroport-*.woff2' |
    Copy-Item -Destination (Join-Path $stage 'fonts')

# default brand -> bat (panel opens straight into BAT; ?brand=pa still works)
$js = Get-ChildItem (Join-Path $stage 'assets') -Filter 'index-*.js' | Select-Object -First 1
$patched = (Get-Content $js.FullName -Raw).Replace('get("brand")||"pa"', 'get("brand")||"bat"')
Set-Content -Path $js.FullName -Value $patched -NoNewline

# on-site instructions
@"
BAT Immersive - Show Control dashboard (web build)

TO DEPLOY ON SITE:
  Copy the CONTENTS of this folder into Chataigne's dashboard folder on the
  show machine, replacing what's there:
      <Documents>\Chataigne\dashboard\
  (i.e. index.html, the assets\ folder, fonts\ folder, and bat-logo-white.png)

  The Chataigne project must have its Dashboard server enabled on port 9999.

TO OPEN:
  http://<machine-ip>:9999/            (defaults to the BAT theme)

RECOMMENDED CLIENT URL (hides the Confirm page + auto-fullscreen on first tap):
  http://<machine-ip>:9999/?hideFromNav=Confirm&fs=true

  Extra options: &disableMenu=true (hide settings drawer),
                 &disableList=true (hide the whole top nav bar).
"@ | Set-Content -Path (Join-Path $stage 'README.txt')

# emit folder + zip
if (Test-Path $outDir) { Remove-Item $outDir -Recurse -Force }
New-Item -ItemType Directory -Path $outDir | Out-Null
Copy-Item (Join-Path $stage '*') $outDir -Recurse
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zipPath

Write-Host ''
Write-Host "==> Bundle folder: $outDir"
Write-Host "==> Bundle zip:    $zipPath"
Get-ChildItem $outDir -Recurse -File | ForEach-Object {
    Write-Host ('    ' + $_.FullName.Substring($outDir.Length + 1))
}
