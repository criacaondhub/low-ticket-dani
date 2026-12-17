#!/bin/bash
# Gera a imagem de compartilhamento a partir de og-20-funis.html.
# Uso: bash og/render.sh [nome-do-arquivo.jpg]
# Troque o nome a cada versão nova (e no <head> da página): WhatsApp, Facebook
# e o nginx guardam a imagem em cache pelo endereço.
set -euo pipefail
cd "$(dirname "$0")"
SAIDA=../20-funis/assets/${1:-og-image-v2.jpg}
CH=$(ls -d /root/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1)
TMP=$(mktemp --suffix=.png)
"$CH" --no-sandbox --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 \
  --virtual-time-budget=3000 --allow-file-access-from-files --screenshot="$TMP" \
  "file://$PWD/og-20-funis.html" >/dev/null 2>&1
convert "$TMP" -strip -sampling-factor 4:2:0 -quality 88 -interlace JPEG "$SAIDA"
rm -f "$TMP"
identify "$SAIDA"
