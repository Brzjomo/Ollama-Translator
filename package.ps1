$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$DistDir = Join-Path $Root "dist"
$OutFile = Join-Path $DistDir "top.brzjomo.ollama-translator.mplugin"
$TempZip = Join-Path $DistDir "top.brzjomo.ollama-translator.zip"

$Files = @(
  "manggo.plugin.json",
  "main.js",
  "languages.js",
  "prompts.js",
  "icon.png",
  "README.md"
)

if (-not (Test-Path $DistDir)) {
  New-Item -ItemType Directory -Path $DistDir | Out-Null
}

if (Test-Path $OutFile) { Remove-Item -Force $OutFile }
if (Test-Path $TempZip) { Remove-Item -Force $TempZip }

$FullPaths = $Files | ForEach-Object { Join-Path $Root $_ }
foreach ($Path in $FullPaths) {
  if (-not (Test-Path $Path)) {
    throw "Missing required plugin file: $Path"
  }
}

Compress-Archive -Path $FullPaths -DestinationPath $TempZip -CompressionLevel Optimal
Move-Item -Path $TempZip -Destination $OutFile -Force

Write-Host "Packaged: $OutFile"
