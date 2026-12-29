#!/usr/bin/env bash
# Маленький китайский шрифт: из Noto Sans SC (лицензия OFL) берутся только знаки, которые есть в переводах.
# Запускать после правки words/*.json: bash site/make-zh-font.sh
# Большой шрифт и инструмент (fonttools) скачиваются один раз в ~/.cache/gnk-fonts/noto-sc; если они уже там, сеть не нужна.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); work=~/.cache/gnk-fonts/noto-sc; mkdir -p "$work"
[ -x "$work/venv/bin/pyftsubset" ] || { python3 -m venv "$work/venv"; "$work/venv/bin/pip" -q install fonttools==4.60.1 brotli==1.1.0; }
[ -s "$work/NotoSansSC.ttf" ] || curl -fsSL -o "$work/NotoSansSC.ttf" 'https://github.com/google/fonts/raw/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf'
# по этому списку сборка узнаёт, что шрифт отстал от переводов
node "$here/i18n.cjs" --zh-chars > "$here/fonts/zh-chars.txt"
subset() { "$work/venv/bin/pyftsubset" "$work/$1.ttf" --flavor=woff2 --layout-features='' "$2" --output-file="$here/fonts/$3.woff2"; }
for w in 500 900; do
  [ -s "$work/$w.ttf" ] || "$work/venv/bin/fonttools" varLib.instancer -q -o "$work/$w.ttf" "$work/NotoSansSC.ttf" wght=$w
  subset $w --text-file="$here/fonts/zh-chars.txt" noto-sc-$w
done
# две буквы для переключателя языка, нужны во всех версиях
subset 500 --text='中文' noto-sc-nav
ls -la "$here"/fonts/noto-sc-*
