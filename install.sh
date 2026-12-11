#!/usr/bin/env bash
# Instalador da extensão Type Multiplier for Pokémon Showdown (Chrome/Edge/Brave).
# Baixa o zip do GitHub e deixa a pasta pronta; o Chrome só aceita ativar
# "load unpacked" na mão, então o script faz tudo menos os 2 cliques finais.
set -euo pipefail

REPO="anabastos/pokemon-showdown-multiplier"
BRANCH="${PSM_REF:-main}"   # PSM_REF=algum-branch instala aquele branch (ex.: uma PR)
DEST="${1:-$HOME/.pokemon-showdown-multiplier}"

need() { command -v "$1" >/dev/null 2>&1 || { echo "preciso de '$1' instalado." >&2; exit 1; }; }
need curl
need unzip

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "→ baixando $REPO..."
curl -fsSL "https://codeload.github.com/$REPO/zip/refs/heads/$BRANCH" -o "$TMP/ext.zip"

echo "→ descompactando em $DEST (ref: $BRANCH)"
rm -rf "$DEST"
mkdir -p "$DEST"
unzip -q "$TMP/ext.zip" -d "$TMP/src"
SRC="$(find "$TMP/src" -maxdepth 1 -type d -name 'pokemon-showdown-multiplier-*' | head -1)"
cp -R "$SRC"/. "$DEST"/

# sanidade: os arquivos que o Chrome precisa
for f in manifest.json popup.html background.js content.js; do
  [ -f "$DEST/$f" ] || { echo "faltou $f no pacote" >&2; exit 1; }
done

VER="$(grep -o '"version"[^,]*' "$DEST/manifest.json" | head -1 | tr -d '\"' | cut -d: -f2 | tr -d ' ')"

cat <<EOF

✅ Extensão pronta em:
   $DEST   (versão $VER · ref $BRANCH)

⚠️  Se você já tinha a extensão instalada, clique em ↻ (Reload) no card dela
    em chrome://extensions — senão o Chrome continua rodando o código antigo.

Faltam 2 cliques (o Chrome não permite automatizar):
  1. abra  chrome://extensions  (ou edge://extensions, brave://extensions)
  2. ligue o "Modo do desenvolvedor" (canto direito)
  3. clique em "Carregar sem compactação" e escolha a pasta acima

Depois disso, entre em play.pokemonshowdown.com, comece uma batalha e
clique no ícone da extensão.
EOF

# tenta abrir a página de extensões no navegador padrão
if command -v open >/dev/null 2>&1; then
  open -a "Google Chrome" "chrome://extensions" 2>/dev/null || true
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "chrome://extensions" 2>/dev/null || true
fi
