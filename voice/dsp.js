// 소리 다듬기: 높낮이(재샘플), 음색(EQ), 음량 맞추기, WAV/MP3 만들기

// factor>1 이면 높고 빠르게(길이 1/factor). 4점 Hermite 보간
export function resample(x, factor) {
  if (Math.abs(factor - 1) < 1e-4) return x.slice();
  const n = Math.floor((x.length - 1) / factor);
  const y = new Float32Array(Math.max(0, n));
  // 내릴 때(factor>1) 겹침(aliasing)을 줄이려고 미리 살짝 저역통과
  let src = x;
  if (factor > 1.02) src = lowpass(x, 0.5 / factor);
  for (let i = 0; i < n; i++) {
    const p = i * factor, k = Math.floor(p), t = p - k;
    const xm1 = src[k - 1] ?? src[k], x0 = src[k], x1 = src[k + 1] ?? x0, x2 = src[k + 2] ?? x1;
    const c1 = 0.5 * (x1 - xm1), c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2, c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    y[i] = ((c3 * t + c2) * t + c1) * t + x0;
  }
  return y;
}

// 정규화 차단주파수(0~0.5) 2차 버터워스 저역통과
function lowpass(x, fc) {
  const w = Math.tan(Math.PI * Math.min(0.49, fc * 0.9)), q = Math.SQRT1_2;
  const n = 1 / (1 + w / q + w * w);
  const b0 = w * w * n, b1 = 2 * b0, b2 = b0, a1 = 2 * (w * w - 1) * n, a2 = (1 - w / q + w * w) * n;
  return biquad(x, b0, b1, b2, a1, a2);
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

// RBJ 셸빙 필터
function shelf(x, sr, f0, gainDb, high) {
  if (Math.abs(gainDb) < 0.05) return x;
  const A = 10 ** (gainDb / 40), w0 = (2 * Math.PI * f0) / sr, cw = Math.cos(w0), sw = Math.sin(w0);
  const alpha = (sw / 2) * Math.SQRT2, sa = 2 * Math.sqrt(A) * alpha;
  let b0, b1, b2, a0, a1, a2;
  if (high) {
    b0 = A * (A + 1 + (A - 1) * cw + sa); b1 = -2 * A * (A - 1 + (A + 1) * cw); b2 = A * (A + 1 + (A - 1) * cw - sa);
    a0 = A + 1 - (A - 1) * cw + sa; a1 = 2 * (A - 1 - (A + 1) * cw); a2 = A + 1 - (A - 1) * cw - sa;
  } else {
    b0 = A * (A + 1 - (A - 1) * cw + sa); b1 = 2 * A * (A - 1 - (A + 1) * cw); b2 = A * (A + 1 - (A - 1) * cw - sa);
    a0 = A + 1 + (A - 1) * cw + sa; a1 = -2 * (A - 1 + (A + 1) * cw); a2 = A + 1 + (A - 1) * cw - sa;
  }
  return biquad(x, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
}

// tone: +면 밝고 또렷하게, -면 따뜻하고 부드럽게 (dB)
export function applyTone(x, sr, tone) {
  let y = shelf(x, sr, 3200, tone, true);
  y = shelf(y, sr, 250, -tone * 0.5, false);
  return y;
}

// 첨두 -1dBFS 로 맞추고 앞뒤 무음 정리
export function finish(x, sr) {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const g = peak > 1e-6 ? 0.89 / peak : 1;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
  // 끝 10ms 페이드
  const f = Math.min(y.length, Math.floor(sr * 0.01));
  for (let i = 0; i < f; i++) { y[i] *= i / f; y[y.length - 1 - i] *= i / f; }
  return y;
}

export function silence(sr, sec) {
  return new Float32Array(Math.max(0, Math.round(sr * sec)));
}

export function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const y = new Float32Array(n);
  let o = 0;
  for (const p of parts) { y.set(p, o); o += p.length; }
  return y;
}

export function toInt16(x) {
  const y = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const v = Math.max(-1, Math.min(1, x[i]));
    y[i] = v < 0 ? v * 32768 : v * 32767;
  }
  return y;
}

export function wavBytes(x, sr) {
  const pcm = toInt16(x), buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return new Uint8Array(buf);
}

// lamejs 로 MP3 만들기 (yieldFn 으로 화면이 멈추지 않게 쉬어 감)
export async function mp3Bytes(lamejs, x, sr, kbps = 128, yieldFn) {
  const enc = new lamejs.Mp3Encoder(1, sr, kbps);
  const pcm = toInt16(x), block = 1152 * 40, out = [];
  for (let i = 0; i < pcm.length; i += block) {
    const b = enc.encodeBuffer(pcm.subarray(i, i + block));
    if (b.length) out.push(new Uint8Array(b));
    if (yieldFn && (i / block) % 20 === 19) await yieldFn();
  }
  const e = enc.flush();
  if (e.length) out.push(new Uint8Array(e));
  let n = 0;
  out.forEach((b) => (n += b.length));
  const all = new Uint8Array(n);
  let o = 0;
  out.forEach((b) => { all.set(b, o); o += b.length; });
  return all;
}
