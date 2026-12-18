#!/bin/sh
# Ricostruisce vendor/lib.js (chess.js + chessground) e vendor/board.css.
set -e
cd "$(dirname "$0")"
npm i --no-save chess.js@1 chessground@9 esbuild
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=none --outfile=../vendor/lib.js
A=node_modules/chessground/assets
{ echo "/* chessground (GPL-3.0-or-later) — base, brown, cburnett (pezzi di Colin M.L. Burnett, CC BY-SA 3.0) */"; cat $A/chessground.base.css $A/chessground.brown.css $A/chessground.cburnett.css; } > ../vendor/board.css
