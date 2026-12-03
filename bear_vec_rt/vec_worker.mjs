// 点点熊：在后台线程里把问题算成向量（中文 bge-small）
// 模型和运行库都在本目录，切成小块存放（方便上传），这里下载后拼回去；拼好的存进浏览器缓存
import { pipeline, env } from './tf.min.mjs';
const base = new URL('./', import.meta.url).href;
const VER = new URL(import.meta.url).searchParams.get('v') || '1';
const PARTS = {"sig":"b73adedf49","files":{"ort-wasm-simd-threaded.wasm":2,"models/Xenova/bge-small-zh-v1.5/onnx/model_quantized.onnx":4}};
const MODEL = 'models/Xenova/bge-small-zh-v1.5/onnx/model_quantized.onnx';
const WASM = 'ort-wasm-simd-threaded.wasm';
const canCache = typeof caches !== 'undefined' && !base.startsWith('file:');
const CACHE = 'bear-vec-' + PARTS.sig;

async function whole(name) {
  const key = base + name + '?sig=' + PARTS.sig;
  let c = null;
  if (canCache) { try { c = await caches.open(CACHE); const hit = await c.match(key); if (hit) return await hit.arrayBuffer(); } catch (e) { c = null; } }
  const n = PARTS.files[name];
  const bufs = await Promise.all(Array.from({ length: n }, (_, i) => fetch(base + name + '.part' + i + '?sig=' + PARTS.sig).then(r => { if (!r.ok) throw new Error(name + ' part ' + i + ' ' + r.status); return r.arrayBuffer(); })));
  const len = bufs.reduce((s, b) => s + b.byteLength, 0), out = new Uint8Array(len);
  let o = 0; for (const b of bufs) { out.set(new Uint8Array(b), o); o += b.byteLength; }
  if (c) { try { await c.put(key, new Response(out.slice().buffer)); } catch (e) {} }
  return out.buffer;
}

let ext = null;
const ready = (async () => {
  const [wasm, model] = await Promise.all([whole(WASM), whole(MODEL)]);
  env.allowRemoteModels = false; env.allowLocalModels = true;
  env.localModelPath = base + 'models/';
  env.useBrowserCache = false;
  env.useCustomCache = true;
  env.customCache = {
    match: async k => (String(k).indexOf(MODEL) >= 0 ? new Response(model) : undefined),
    put: async () => {},
  };
  env.backends.onnx.wasm.wasmPaths = base;
  env.backends.onnx.wasm.wasmBinary = wasm;
  env.backends.onnx.wasm.numThreads = 1;
  ext = await pipeline('feature-extraction', 'Xenova/bge-small-zh-v1.5', { dtype: 'q8', device: 'wasm' });
  postMessage({ type: 'ready' });
})().catch(e => postMessage({ type: 'fail', err: String(e && e.message || e) }));

onmessage = async ev => {
  const { id, text } = ev.data || {};
  try {
    await ready; if (!ext) throw new Error('model not loaded');
    const out = await ext(text, { pooling: 'cls', normalize: true });
    postMessage({ type: 'vec', id, v: out.data });
  } catch (e) { postMessage({ type: 'vec', id, err: String(e && e.message || e) }); }
};
