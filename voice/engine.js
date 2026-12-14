// Supertonic 3 음성 합성 엔진 (브라우저·Node 공용)
// ort: onnxruntime 모듈, files: {이름: Uint8Array}

export const VOICE_COUNT = 10;
const TTL = 50 * 256, DP = 8 * 16;

export function parseVoices(bin) {
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const n = Number(dv.getBigInt64(0, true));
  const off = 48;
  const all = new Float32Array(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + bin.byteLength));
  const voices = [];
  for (let i = 0; i < n; i++) {
    voices.push({
      ttl: all.slice(i * TTL, (i + 1) * TTL),
      dp: all.slice(n * TTL + i * DP, n * TTL + (i + 1) * DP),
    });
  }
  return voices;
}

// 여러 목소리를 가중치로 섞기 (weights 합 = 1)
export function blendVoices(voices, weights) {
  const ttl = new Float32Array(TTL), dp = new Float32Array(DP);
  let s = 0;
  weights.forEach((w) => (s += w));
  weights.forEach((w, i) => {
    if (!w) return;
    const k = w / s, v = voices[i];
    for (let j = 0; j < TTL; j++) ttl[j] += v.ttl[j] * k;
    for (let j = 0; j < DP; j++) dp[j] += v.dp[j] * k;
  });
  return { ttl, dp };
}

export function prepText(text) {
  text = text.normalize('NFKD');
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu, '');
  const rep = { '–': '-', '‑': '-', '—': '-', '_': ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ' };
  for (const [k, v] of Object.entries(rep)) text = text.split(k).join(v);
  text = text.replace(/[♥☆♡©\\]/g, '');
  text = text.replace(/ ([,.!?;:'])/g, '$1');
  text = text.replace(/"{2,}/g, '"').replace(/'{2,}/g, "'");
  text = text.replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'")\]}…。」』】〉》›»]$/.test(text)) text += '.';
  return `<ko>${text}</ko>`;
}

export class Engine {
  constructor(ort, sessions, cfg, indexer, voices) {
    Object.assign(this, { ort, cfg, indexer, voices });
    [this.dp, this.enc, this.vec, this.voc] = sessions;
    this.sr = cfg.ae.sample_rate;
  }

  static async create(ort, files, opts = {}) {
    const names = ['duration_predictor.onnx', 'text_encoder.onnx', 'vector_estimator.onnx', 'vocoder.onnx'];
    const sessions = [];
    for (let i = 0; i < names.length; i++) {
      opts.onStep && opts.onStep(i, names.length);
      sessions.push(await ort.InferenceSession.create(files[names[i]], opts.session || {}));
    }
    const cfg = JSON.parse(new TextDecoder().decode(files['tts.json']));
    const ib = files['unicode_indexer.bin'];
    const indexer = new Int32Array(ib.buffer.slice(ib.byteOffset, ib.byteOffset + ib.byteLength));
    return new Engine(ort, sessions, cfg, indexer, parseVoices(files['voice.bin']));
  }

  // 한 덩어리 문장 합성 → Float32Array
  async synth(text, style, { speed = 1.05, steps = 8, seed } = {}) {
    const { ort } = this;
    const t = prepText(text);
    const cps = Array.from(t);
    const L = cps.length;
    const ids = new BigInt64Array(L);
    cps.forEach((c, i) => {
      const cp = c.codePointAt(0);
      ids[i] = BigInt(cp < this.indexer.length ? this.indexer[cp] : -1);
    });
    const idsT = new ort.Tensor('int64', ids, [1, L]);
    const maskT = new ort.Tensor('float32', new Float32Array(L).fill(1), [1, 1, L]);
    const ttlT = new ort.Tensor('float32', style.ttl, [1, 50, 256]);
    const dpT = new ort.Tensor('float32', style.dp, [1, 8, 16]);

    const dur = (await this.dp.run({ text_ids: idsT, style_dp: dpT, text_mask: maskT })).duration.data[0] / speed;
    const emb = (await this.enc.run({ text_ids: idsT, style_ttl: ttlT, text_mask: maskT })).text_emb;

    const chunk = this.cfg.ae.base_chunk_size * this.cfg.ttl.chunk_compress_factor;
    const wavLen = Math.floor(dur * this.sr);
    const T = Math.max(1, Math.ceil(wavLen / chunk));
    const D = this.cfg.ttl.latent_dim * this.cfg.ttl.chunk_compress_factor;
    let rnd = seed == null ? Math.random : mulberry(seed);
    let xt = new Float32Array(D * T);
    for (let i = 0; i < xt.length; i++) {
      const u1 = Math.max(1e-4, rnd()), u2 = rnd();
      xt[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    }
    const lmT = new ort.Tensor('float32', new Float32Array(T).fill(1), [1, 1, T]);
    const totT = new ort.Tensor('float32', new Float32Array([steps]), [1]);
    for (let s = 0; s < steps; s++) {
      const out = await this.vec.run({
        noisy_latent: new ort.Tensor('float32', xt, [1, D, T]),
        text_emb: emb, style_ttl: ttlT, latent_mask: lmT, text_mask: maskT,
        current_step: new ort.Tensor('float32', new Float32Array([s]), [1]), total_step: totT,
      });
      xt = out.denoised_latent.data;
    }
    const wav = (await this.voc.run({ latent: new ort.Tensor('float32', xt, [1, D, T]) })).wav_tts.data;
    return wav.slice(0, Math.min(wav.length, wavLen + Math.floor(this.sr * 0.05)));
  }
}

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
