#!/bin/bash
# Gera a imagem de compartilhamento de uma LP a partir do HTML dela nesta pasta.
# Uso: bash og/render.sh og-20-funis.html ../20-funis/assets/og-image-v2.jpg
#      bash og/render.sh og-20-formas-de-vender.html ../20-formas-de-vender/assets/og-image-v2.jpg
# Troque o nome do JPG a cada versão nova (e no <head> da página): WhatsApp,
# Facebook e o nginx guardam a imagem em cache pelo endereço.
set -euo pipefail
cd "$(dirname "$0")"
PAGINA=${1:?informe o HTML, ex.: og-20-funis.html}
SAIDA=${2:?informe o JPG de saída, ex.: ../20-funis/assets/og-image-v2.jpg}
CH=$(ls -d /root/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1)
TMP=$(mktemp --suffix=.png)
"$CH" --no-sandbox --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 \
  --virtual-time-budget=3000 --allow-file-access-from-files --screenshot="$TMP" \
  "file://$PWD/$PAGINA" >/dev/null 2>&1
convert "$TMP" -strip -sampling-factor 4:2:0 -quality 88 -interlace JPEG "$SAIDA"
rm -f "$TMP"
identify "$SAIDA"
