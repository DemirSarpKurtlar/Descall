# Packs the built Descall.exe (+ its capture helper) into an MSIX for the Microsoft Store.
# docs/desktop/microsoft-store.md. Windows only (makeappx / makepri from the Windows SDK).
#
#   pwsh desktop/tools/msix/build-msix.ps1 -AppDir desktop/target/x86_64-pc-windows-msvc/release `
#        -Version 4.6.0 -IdentityName 12345Descall.Descall -Publisher "CN=XXXXXXXX-...." `
#        -PublisherDisplayName "Demir Sarp Kurtlar" -Out out/Descall-4.6.0-x64.msix
#
# The package is NOT signed: the Store signs what it publishes. For a local install, sign a copy
# with a test certificate whose subject equals -Publisher (tauri-build.yml "MSIX" job does).
param(
  [Parameter(Mandatory)] [string] $AppDir,
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $IdentityName,
  [Parameter(Mandatory)] [string] $Publisher,
  [Parameter(Mandatory)] [string] $PublisherDisplayName,
  [Parameter(Mandatory)] [string] $Out
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

# Store versions have four parts and the last must be 0 (the Store reserves it).
if ($Version -notmatch '^(\d+)\.(\d+)\.(\d+)$') { throw "Version must be X.Y.Z (got '$Version')" }
foreach ($part in $Matches[1..3]) { if ([int]$part -gt 65535) { throw "Version part $part is over 65535" } }
$msixVersion = "$Version.0"

if ($IdentityName -notmatch '^[A-Za-z0-9.\-]{3,50}$') { throw "IdentityName '$IdentityName' is not a package name (Partner Center > Product identity > Package/Identity/Name)" }
if (-not $Publisher.StartsWith('CN=')) { throw "Publisher must be the CN=... value from Partner Center (Package/Identity/Publisher)" }

$exe = Join-Path $AppDir 'Descall.exe'
$helper = Join-Path $AppDir 'descall-capture-host.exe'
foreach ($f in @($exe, $helper)) { if (-not (Test-Path -LiteralPath $f)) { throw "missing $f (production build of the app and its capture helper)" } }

# Windows SDK tools (the newest installed version).
$kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
$sdk = Get-ChildItem -Directory $kits -Filter '10.*' | Sort-Object { [version]$_.Name } -Descending |
  Where-Object { Test-Path (Join-Path $_.FullName 'x64\makeappx.exe') } | Select-Object -First 1
if (-not $sdk) { throw "Windows SDK makeappx.exe not found under $kits" }
$makeappx = Join-Path $sdk.FullName 'x64\makeappx.exe'
$makepri = Join-Path $sdk.FullName 'x64\makepri.exe'
Write-Host "Windows SDK $($sdk.Name)"

$stage = Join-Path ([IO.Path]::GetTempPath()) ("descall-msix-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $stage, (Join-Path $stage 'Assets') | Out-Null
try {
  Copy-Item -LiteralPath $exe, $helper -Destination $stage
  Copy-Item -Path (Join-Path $here 'Assets\*.png') -Destination (Join-Path $stage 'Assets')

  $manifest = Get-Content -Raw -LiteralPath (Join-Path $here 'AppxManifest.xml.in')
  $esc = { param($s) [Security.SecurityElement]::Escape($s) }
  $manifest = $manifest.Replace('@IDENTITY_NAME@', (& $esc $IdentityName)).
    Replace('@PUBLISHER@', (& $esc $Publisher)).
    Replace('@PUBLISHER_DISPLAY_NAME@', (& $esc $PublisherDisplayName)).
    Replace('@VERSION@', $msixVersion)
  if ($manifest -match '@[A-Z_]+@') { throw "manifest still has a placeholder: $($Matches[0])" }
  [xml]$null = $manifest # well-formed
  Set-Content -LiteralPath (Join-Path $stage 'AppxManifest.xml') -Value $manifest -Encoding utf8

  # resources.pri: lets Windows pick the scale / targetsize / unplated logo variants.
  $priConf = Join-Path ([IO.Path]::GetTempPath()) ("descall-priconfig-" + [guid]::NewGuid().ToString('N') + '.xml')
  & $makepri createconfig /cf $priConf /dq 'tr-TR_en-US_de-DE_es-ES_fr-FR_pt-BR_ru-RU' /pv 10.0.0 /o | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "makepri createconfig failed ($LASTEXITCODE)" }
  & $makepri new /pr $stage /cf $priConf /mn (Join-Path $stage 'AppxManifest.xml') /of (Join-Path $stage 'resources.pri') /o | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "makepri new failed ($LASTEXITCODE)" }
  Remove-Item -Force $priConf

  $outDir = Split-Path -Parent $Out
  if ($outDir) { New-Item -ItemType Directory -Force -Path $outDir | Out-Null }
  & $makeappx pack /d $stage /p $Out /o | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "makeappx pack failed ($LASTEXITCODE)" }
  $size = (Get-Item -LiteralPath $Out).Length / 1MB
  Write-Host ("MSIX {0}: {1} {2} ({3:N1} MB)" -f $msixVersion, $IdentityName, $Out, $size)
} finally {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $stage
}
