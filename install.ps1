# Instalador da extensão Type Multiplier for Pokémon Showdown (Windows/Chrome, Edge, Brave).
# Baixa o zip do GitHub e deixa a pasta pronta; a ativação final é manual porque
# o Chrome não permite automatizar o "load unpacked".

param(
  [string]$Dest = "$env:USERPROFILE\.pokemon-showdown-multiplier"
)

$ErrorActionPreference = "Stop"
$repo = "anabastos/pokemon-showdown-multiplier"
$branch = if ($env:PSM_REF) { $env:PSM_REF } else { "main" }  # PSM_REF=branch instala aquela ref

$tmp = Join-Path $env:TEMP ("psm-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tmp | Out-Null

try {
  $zip = Join-Path $tmp "ext.zip"
  Write-Host "-> baixando $repo..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri "https://codeload.github.com/$repo/zip/refs/heads/$branch" -OutFile $zip -UseBasicParsing

  Write-Host "-> descompactando em $Dest" -ForegroundColor Cyan
  if (Test-Path $Dest) { Remove-Item $Dest -Recurse -Force }
  Expand-Archive -Path $zip -DestinationPath $tmp -Force

  $src = Get-ChildItem $tmp -Directory | Where-Object { $_.Name -like "pokemon-showdown-multiplier-*" } | Select-Object -First 1
  if (-not $src) { throw "não achei a pasta do zip" }
  New-Item -ItemType Directory -Path $Dest | Out-Null
  Copy-Item "$($src.FullName)\*" $Dest -Recurse -Force

  foreach ($f in @("manifest.json", "popup.html", "background.js", "content.js")) {
    if (-not (Test-Path (Join-Path $Dest $f))) { throw "faltou $f no pacote" }
  }

  Write-Host ""
  Write-Host "Extensão pronta em:" -ForegroundColor Green
  Write-Host "  $Dest"
  Write-Host ""
  Write-Host "Faltam 3 passos (o Chrome não permite automatizar):" -ForegroundColor Yellow
  Write-Host "  1. abra chrome://extensions"
  Write-Host "  2. ligue o 'Modo do desenvolvedor'"
  Write-Host "  3. 'Carregar sem compactação' e escolha a pasta acima"
  Write-Host ""

  Start-Process "chrome.exe" "chrome://extensions" -ErrorAction SilentlyContinue
}
finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
