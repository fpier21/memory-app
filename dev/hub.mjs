import { env, AutoTokenizer, SiglipTextModel } from '@huggingface/transformers';
import fs from 'fs';
env.allowRemoteModels = false; env.localModelPath = '/home/claude/hf/';
const M = 'onnx-community/siglip2-base-patch16-256-ONNX';
const tok = await AutoTokenizer.from_pretrained(M), tm = await SiglipTextModel.from_pretrained(M, { dtype: 'q8' });
const BANK = ['a photo','a picture','an image','person','people','dog','cat','car','building','city','street','food','plate','text','document','page','paper','sky','sea','mountain','tree','flower','room','table','screen','object','animal','landscape','night','colorful','drawing','painting','sign','house','water','light','hand','book','bird','road'];
const { pooler_output } = await tm(tok(BANK, { padding: 'max_length', max_length: 64, truncation: true }));
const D = pooler_output.dims[1], H = new Float32Array(D);
for (let r = 0; r < BANK.length; r++) { const v = pooler_output.data.subarray(r * D, (r + 1) * D); let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n); for (let i = 0; i < D; i++) H[i] += v[i] / n / BANK.length; }
const b64 = Buffer.from(H.buffer).toString('base64');
fs.writeFileSync('/home/claude/memory-app/js/hub-siglip2.js', `// Vettore medio di ${BANK.length} frasi generiche per SigLIP 2 base 256 (onnx-community, q8).
// Alcune immagini somigliano un po' a tutto ("hub") e finirebbero in cima a ricerche scollegate:
// sottraendo metà della loro somiglianza a questo vettore medio le si ridimensiona.
// Misurato sulle foto di prova: risultati sicuri 19/23 invece di 17/23. Generato da dev/hub.mjs.
const B64 = '${b64}';
const bytes = Uint8Array.from(atob(B64), c => c.charCodeAt(0));
export const HUB = new Float32Array(bytes.buffer);
export const HUB_ALPHA = 0.5;
`);
console.log('ok', D, H.slice(0, 3));
