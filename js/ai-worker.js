// Worker con i modelli di intelligenza artificiale, tutto sul telefono.
// - multilingual-e5-small: significato di note e testi (100 lingue, italiano compreso)
// - SigLIP 2 base: collega foto e frasi nello stesso spazio (multilingue)
import { env, pipeline, AutoTokenizer, AutoProcessor, SiglipTextModel, SiglipVisionModel, RawImage } from '../vendor/ai.js';

const TXT_MODEL = 'Xenova/multilingual-e5-small';
const IMG_MODEL = 'onnx-community/siglip2-base-patch16-256-ONNX';

const base = new URL('../vendor/ort/', import.meta.url).href;
env.backends.onnx.wasm.wasmPaths = {
  mjs: base + 'ort-wasm-simd-threaded.asyncify.mjs',
  wasm: base + 'ort-wasm-simd-threaded.asyncify.wasm',
};
env.allowLocalModels = false;
env.useBrowserCache = true;

// I modelli di testo girano su CPU (WASM, quantizzati): sono leggeri e così funzionano ovunque.
// Il modello delle immagini, il più pesante, usa la GPU (WebGPU, fp16) quando il telefono la supporta.
let gpu = null;
async function gpuInfo() {
  if (gpu) return gpu;
  gpu = { ok: false, f16: false };
  try {
    const a = self.navigator?.gpu && await navigator.gpu.requestAdapter();
    if (a) gpu = { ok: true, f16: a.features.has('shader-f16') };
  } catch { /* niente WebGPU */ }
  return gpu;
}
let visionDevice = 'wasm';

const progress = (model) => (p) => {
  if (p.status === 'progress' && p.total) {
    postMessage({ type: 'progress', model, file: p.file, loaded: p.loaded, total: p.total });
  }
};

let txt = null, sig = null;

async function loadTxt() {
  if (txt) return txt;
  txt = pipeline('feature-extraction', TXT_MODEL, { device: 'wasm', dtype: 'q8', progress_callback: progress('txt') });
  try { txt = await txt; } catch (e) { txt = null; throw e; }
  return txt;
}

async function loadSig() {
  if (sig) return sig;
  sig = (async () => {
    const opts = { progress_callback: progress('img') };
    const tokenizer = await AutoTokenizer.from_pretrained(IMG_MODEL, opts);
    const processor = await AutoProcessor.from_pretrained(IMG_MODEL, opts);
    const textModel = await SiglipTextModel.from_pretrained(IMG_MODEL, { ...opts, device: 'wasm', dtype: 'q8' });
    let visionModel = null;
    const g = await gpuInfo();
    if (g.ok && g.f16) {
      try {
        visionModel = await SiglipVisionModel.from_pretrained(IMG_MODEL, { ...opts, device: 'webgpu', dtype: 'fp16' });
        visionDevice = 'webgpu';
      } catch (e) {
        postMessage({ type: 'log', msg: 'WebGPU non riuscito, uso la CPU: ' + (e?.message || e) });
      }
    }
    if (!visionModel) {
      visionModel = await SiglipVisionModel.from_pretrained(IMG_MODEL, { ...opts, device: 'wasm', dtype: 'q8' });
      visionDevice = 'wasm';
    }
    return { tokenizer, processor, textModel, visionModel };
  })();
  try { sig = await sig; } catch (e) { sig = null; throw e; }
  return sig;
}

function l2(arr) {
  const v = Float32Array.from(arr);
  let n = 0; for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

async function embedTxt(text, kind) {
  const m = await loadTxt();
  const prefix = kind === 'query' ? 'query: ' : 'passage: ';
  const out = await m(prefix + text, { pooling: 'mean', normalize: true });
  return Float32Array.from(out.data);
}

async function embedSigText(text) {
  const { tokenizer, textModel } = await loadSig();
  // SigLIP 2 è addestrato su testo minuscolo, lunghezza fissa 64 token
  const inputs = tokenizer([text.toLowerCase()], { padding: 'max_length', max_length: 64, truncation: true });
  const { pooler_output } = await textModel(inputs);
  return l2(pooler_output.data);
}

async function embedImage(blob) {
  const s = await loadSig();
  const image = await RawImage.fromBlob(blob);
  const inputs = await s.processor(image);
  try {
    const { pooler_output } = await s.visionModel(inputs);
    return l2(pooler_output.data);
  } catch (e) {
    if (visionDevice !== 'webgpu') throw e;
    // la GPU non regge: si passa alla CPU una volta per tutte
    postMessage({ type: 'log', msg: 'Errore WebGPU, passo alla CPU: ' + (e?.message || e) });
    s.visionModel = await SiglipVisionModel.from_pretrained(IMG_MODEL, { device: 'wasm', dtype: 'q8', progress_callback: progress('img') });
    visionDevice = 'wasm';
    postMessage({ type: 'device', device: visionDevice });
    const { pooler_output } = await s.visionModel(inputs);
    return l2(pooler_output.data);
  }
}

onmessage = async (ev) => {
  const { id, cmd } = ev.data;
  try {
    let result;
    switch (cmd) {
      case 'init': {
        if (ev.data.txt) await loadTxt();
        if (ev.data.img) await loadSig();
        result = { device: visionDevice };
        break;
      }
      case 'txt': result = await embedTxt(ev.data.text, ev.data.kind); break;
      case 'img': result = await embedImage(ev.data.blob); break;
      case 'query': {
        const [t, i] = await Promise.all([
          ev.data.txt ? embedTxt(ev.data.text, 'query') : null,
          ev.data.img ? embedSigText(ev.data.text) : null,
        ]);
        result = { txt: t, img: i };
        break;
      }
      default: throw new Error('comando sconosciuto ' + cmd);
    }
    postMessage({ id, ok: true, result });
  } catch (e) {
    postMessage({ id, ok: false, error: String(e?.message || e) });
  }
};
