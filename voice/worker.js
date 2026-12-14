// 음성 합성 작업자 (화면이 멈추지 않도록 따로 돌림)
import * as ort from './vendor/ort.bundle.min.mjs';
import { Engine, blendVoices } from './engine.js';

let engine = null;

export async function setup(files, wasm) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  if (wasm) ort.env.wasm.wasmBinary = wasm;
  const f = {};
  for (const [k, v] of Object.entries(files)) f[k] = new Uint8Array(v);
  engine = await Engine.create(ort, f, { session: { executionProviders: ['wasm'], graphOptimizationLevel: 'all' } });
  return { sr: engine.sr, voices: engine.voices.length };
}

export async function synth({ text, weights, speed, steps, seed }) {
  const style = blendVoices(engine.voices, weights);
  return engine.synth(text, style, { speed, steps, seed });
}

// 작업자로 돌 때만 메시지 받기
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async (ev) => {
    const m = ev.data;
    try {
      if (m.type === 'ping') return self.postMessage({ id: m.id, ok: true });
      if (m.type === 'setup') {
        const r = await setup(m.files, m.wasm);
        return self.postMessage({ id: m.id, ok: true, result: r });
      }
      if (m.type === 'synth') {
        const wav = await synth(m);
        const out = new Float32Array(wav);
        return self.postMessage({ id: m.id, ok: true, result: out }, [out.buffer]);
      }
    } catch (e) {
      self.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e) });
    }
  };
}
