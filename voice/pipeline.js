// 글 → 소리 만드는 전체 과정 (화면과 샘플 만드는 도구가 똑같이 씀)
// synth(args) 는 문장 하나를 합성해 Float32Array 를 돌려주는 함수
import * as dsp from './dsp.js';
import { normalizeKorean, splitSentences } from './knorm.js';

export function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 소리 크기 재기: 최고값·평균(RMS)·잘못된 값(NaN) 개수
export function audioStats(x) {
  let peak = 0, sum = 0, bad = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (!Number.isFinite(v)) { bad++; continue; }
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v * v;
  }
  return { peak, rms: x.length ? Math.sqrt(sum / x.length) : 0, bad };
}
export const fmtStats = (st) => `최고 ${st.peak.toFixed(3)} · 평균(RMS) ${st.rms.toFixed(3)} · 잘못된 값 ${st.bad}개`;

// 말소리가 있는 부분만의 평균 크기 (쉼은 빼고 잼)
export function speechRms(x, sr) {
  const n = Math.max(256, Math.round(sr * 0.02)), fr = [];
  for (let i = 0; i + n <= x.length; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j++) s += x[j] * x[j];
    fr.push(Math.sqrt(s / n));
  }
  if (!fr.length) return 0;
  const top = Math.max(...fr), keep = fr.filter((v) => v > top * 0.12);
  return Math.sqrt(keep.reduce((a, v) => a + v * v, 0) / keep.length);
}

function biquad(x, b0, b1, b2, a1, a2) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
// RBJ 필터 (type: lp 저역통과, hp 고역통과, hs 고음 셸프, pk 가운데 한 곳 올리고 내리기)
function rbj(x, sr, type, f0, q = Math.SQRT1_2, gainDb = 0) {
  const A = 10 ** (gainDb / 40), w = (2 * Math.PI * f0) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'pk') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  else { // hs
    const sa = 2 * Math.sqrt(A) * al;
    b0 = A * (A + 1 + (A - 1) * c + sa); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - sa);
    a0 = A + 1 - (A - 1) * c + sa; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - sa;
  }
  return biquad(x, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
}

// 아주 작은 방 울림 (빗 필터 4개 + 올패스 2개). 녹음실처럼 너무 마른 소리를 덜 기계적으로
function room(x, sr, wet) {
  const combs = [0.0297, 0.0371, 0.0411, 0.0437].map((t) => ({ d: Math.round(t * sr * 0.6), fb: 0.62, damp: 0.35 }));
  const aps = [0.005, 0.0017].map((t) => Math.round(t * sr));
  const pre = Math.round(sr * 0.008);
  const out = new Float32Array(x.length + Math.round(sr * 0.25));
  const bufs = combs.map((c) => ({ ...c, b: new Float32Array(c.d), i: 0, lp: 0 }));
  const abufs = aps.map((d) => ({ b: new Float32Array(d), i: 0 }));
  for (let n = 0; n < out.length; n++) {
    const inp = n - pre >= 0 && n - pre < x.length ? x[n - pre] : 0;
    let s = 0;
    for (const c of bufs) {
      const y = c.b[c.i];
      c.lp = y * (1 - c.damp) + c.lp * c.damp;
      c.b[c.i] = inp + c.lp * c.fb;
      c.i = (c.i + 1) % c.d;
      s += y;
    }
    s *= 0.25;
    for (const a of abufs) {
      const bv = a.b[a.i], y = -s + bv;
      a.b[a.i] = s + bv * 0.5;
      a.i = (a.i + 1) % a.b.length;
      s = y;
    }
    out[n] = s;
  }
  const w = rbj(out, sr, 'hp', 220);
  const y = new Float32Array(w.length);
  for (let n = 0; n < y.length; n++) y[n] = (n < x.length ? x[n] : 0) + w[n] * wet;
  // 울림 꼬리는 말 끝 뒤 0.25초까지만, 부드럽게 줄임
  let last = x.length;
  const tail = y.length - last;
  for (let i = 0; i < tail; i++) y[last + i] *= 1 - i / tail;
  return y;
}

// 자연스럽게 다듬기: 기계음 같은 쇳소리·치찰음 줄이고, 낮은 웅웅거림 정리, 약한 공간감
export function naturalize(x, sr) {
  let y = rbj(x, sr, 'hp', 70);                 // 낮은 웅웅거림 정리
  y = rbj(y, sr, 'pk', 6800, 2.2, -2.5);       // 쇳소리처럼 거슬리는 대역 살짝 낮춤
  y = rbj(y, sr, 'hs', 9500, Math.SQRT1_2, -3); // 지글거리는 고음 줄임
  y = rbj(y, sr, 'lp', 14000);                  // 아주 높은 잡음 컷
  y = rbj(y, sr, 'pk', 180, 0.9, 1.2);          // 가슴 울림 조금
  return room(y, sr, 0.09);
}

// 목소리마다 들리는 크기를 비슷하게: 말소리 평균을 맞추고, 튀는 첨두만 부드럽게 눌러 줌
export function loudness(x, sr, target = 0.14) {
  const lv = speechRms(x, sr);
  const g = lv > 1e-5 ? Math.min(4, target / lv) : 1;
  const T = 0.7, C = 0.89 - T, y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * g, a = Math.abs(v);
    y[i] = a <= T ? v : Math.sign(v) * (T + C * Math.tanh((a - T) / C));
  }
  return y;
}

export const DEFAULT_NATURAL = true;

// opts: { weights, speed, pitch, tone, pause, steps, seed, natural }
// hooks: { progress(i, n), stopped() → true 면 멈춤, log(t) }
export async function renderVoice(synth, sr, text, opts, hooks = {}) {
  const { weights, speed = 1, pitch = 0, tone = 0, pause = 1, steps = 8, natural = DEFAULT_NATURAL } = opts;
  const p = 2 ** (pitch / 12);
  const parts = splitSentences(normalizeKorean(text));
  if (!parts.length) throw new Error('읽을 글이 없어요.');
  const seed = opts.seed == null ? (Math.random() * 1e9) | 0 : opts.seed | 0;
  const r = mulberry(seed ^ 0x2f6b1d);
  const out = [];
  let target = 0;
  for (let i = 0; i < parts.length; i++) {
    if (hooks.stopped && hooks.stopped()) throw new Error('멈췄어요.');
    hooks.progress && hooks.progress(i, parts.length);
    // 사람처럼 문장마다 빠르기가 아주 조금씩 다르게 (±3%)
    const jit = natural ? 1 + (r() - 0.5) * 0.06 : 1;
    const args = { text: parts[i].text, weights, speed: (1.05 * speed * jit) / p, steps, seed: seed + i };
    let w = await synth(args);
    let st = audioStats(w);
    if (st.bad > 0 || st.peak < 0.005) {
      hooks.log && hooks.log(`문장 ${i + 1} 소리가 비어서 다시 만들어요 (${fmtStats(st)})`);
      w = await synth({ ...args, seed: args.seed + 7919, steps: Math.max(8, steps) });
      st = audioStats(w);
    }
    if (st.bad > 0 || st.peak < 0.005) {
      throw new Error(`문장 ${i + 1}의 소리가 비어 있어요. 이 기기·브라우저에서 AI 계산이 제대로 안 되는 것 같아요 (${fmtStats(st)})`);
    }
    if (natural) {
      // 문장마다 따로 만들어서 생기는 크기 차이를 맞춤 (첫 문장 기준, 최대 ±6dB)
      const lv = speechRms(w, sr);
      if (!target) target = lv;
      const g = lv > 1e-5 ? Math.max(0.5, Math.min(2, target / lv)) : 1;
      if (Math.abs(g - 1) > 0.02) { const z = new Float32Array(w.length); for (let k = 0; k < w.length; k++) z[k] = w[k] * g; w = z; }
    }
    out.push(w);
    if (parts[i].pause) {
      // 숨 고르는 쉼도 매번 똑같지 않게 (0.9~1.15배)
      const pj = natural ? 0.9 + r() * 0.25 : 1;
      out.push(dsp.silence(sr, (parts[i].pause * pause * p * pj) / speed));
    }
  }
  hooks.progress && hooks.progress(parts.length, parts.length);
  let y = dsp.concat(out);
  y = dsp.resample(y, p);
  y = dsp.applyTone(y, sr, tone);
  if (!natural) return dsp.finish(y, sr);
  // 크기는 loudness 가 맞췄으니 첨두로 다시 키우지 않고 앞뒤만 부드럽게
  y = loudness(naturalize(y, sr), sr);
  const f = Math.min(y.length >> 1, Math.floor(sr * 0.01));
  for (let i = 0; i < f; i++) { y[i] *= i / f; y[y.length - 1 - i] *= i / f; }
  return y;
}
