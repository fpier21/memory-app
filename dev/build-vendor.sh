#!/bin/sh
# Ricostruisce le librerie in ../vendor a partire da node_modules (npm ci prima).
set -e
cd "$(dirname "$0")"
OUT=..
npx esbuild src-vendor/libs.js --bundle --format=esm --minify --platform=browser --outfile=$OUT/vendor/libs.js
# niente minify degli spazi: evita falsi positivi della secret scanning di GitHub
npx esbuild src-vendor/ai.js --bundle --format=esm --minify-syntax --minify-identifiers --platform=browser --outfile=$OUT/vendor/ai.js
sed -i 's/Mistral3ForConditionalGeneration/Mistral3ForConditionalGeneration_/g' $OUT/vendor/ai.js
mkdir -p $OUT/vendor/ort $OUT/vendor/tesseract/lang
cp node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm $OUT/vendor/ort/
cp node_modules/tesseract.js/dist/tesseract.esm.min.js node_modules/tesseract.js/dist/worker.min.js $OUT/vendor/tesseract/
cp node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js $OUT/vendor/tesseract/
cp node_modules/@tesseract.js-data/ita/4.0.0_best_int/ita.traineddata.gz $OUT/vendor/tesseract/lang/
