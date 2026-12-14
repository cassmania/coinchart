// 목소리 분석: 음높이(F0), 음역, 말 빠르기, 밝기(스펙트럼 중심), 음량 변화
// 입력: Float32Array(모노), 샘플레이트

function resample(x, sr, to) {
  if (sr === to) return x;
  const r = sr / to, n = Math.floor(x.length / r), y = new Float32Array(n);
  // 간단한 저역통과(이동평균) 후 선형보간
  const k = Math.max(1, Math.round(r));
  const s = new Float32Array(x.length);
  let acc = 0;
  for (let i = 0; i < x.length; i++) {
    acc += x[i];
    if (i >= k) acc -= x[i - k];
    s[i] = acc / Math.min(i + 1, k);
  }
  for (let i = 0; i < n; i++) {
    const p = i * r, a = Math.floor(p), f = p - a;
    y[i] = s[a] * (1 - f) + (s[a + 1] || 0) * f;
  }
  return y;
}

// YIN 방식 음높이 추정 (한 프레임)
function yin(fr, sr, fmin = 60, fmax = 450) {
  const tmin = Math.floor(sr / fmax), tmax = Math.floor(sr / fmin);
  const W = fr.length - tmax;
  if (W < 64) return 0;
  const d = new Float32Array(tmax + 1);
  for (let t = tmin; t <= tmax; t++) {
    let s = 0;
    for (let i = 0; i < W; i++) {
      const v = fr[i] - fr[i + t];
      s += v * v;
    }
    d[t] = s;
  }
  // 누적평균 정규화
  let run = 0;
  const cm = new Float32Array(tmax + 1).fill(1);
  for (let t = 1; t <= tmax; t++) {
    if (t < tmin) {
      let s = 0;
      for (let i = 0; i < W; i++) { const v = fr[i] - fr[i + t]; s += v * v; }
      d[t] = s;
    }
    run += d[t];
    cm[t] = run ? (d[t] * t) / run : 1;
  }
  let best = -1;
  for (let t = tmin; t <= tmax; t++) {
    if (cm[t] < 0.15) {
      while (t + 1 <= tmax && cm[t + 1] < cm[t]) t++;
      best = t;
      break;
    }
  }
  if (best < 0) return 0;
  const a = cm[best - 1] ?? cm[best], b = cm[best], c = cm[best + 1] ?? cm[best];
  const den = a - 2 * b + c;
  const off = den ? (0.5 * (a - c)) / den : 0;
  return sr / (best + off);
}

function fftMag(re) {
  const n = re.length, im = new Float32Array(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j], ai = im[i + j];
        const br = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const bi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ar + br; im[i + j] = ai + bi;
        re[i + j + len / 2] = ar - br; im[i + j + len / 2] = ai - bi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const m = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) m[i] = Math.hypot(re[i], im[i]);
  return m;
}

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const pct = (a, p) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))];
};

export function analyzeVoice(samples, sr) {
  const SR = 16000;
  const x = resample(samples, sr, SR);
  const hop = 160, win = 640; // 10ms, 40ms
  const frames = Math.floor((x.length - win) / hop);
  const rms = new Float32Array(Math.max(0, frames));
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = 0; i < win; i++) s += x[f * hop + i] ** 2;
    rms[f] = Math.sqrt(s / win);
  }
  const peakR = pct(Array.from(rms), 0.95) || 1e-9;
  const gate = peakR * 0.12;

  const f0s = [], cents = [], tilts = [];
  const N = 1024, hann = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  let speechFrames = 0;
  for (let f = 0; f < frames; f += 2) {
    if (rms[f] < gate) continue;
    speechFrames += 2;
    const st = f * hop;
    const fr = x.subarray(st, st + win);
    const p = yin(fr, SR);
    if (p > 0) f0s.push(p);
    if (st + N <= x.length && f % 4 === 0) {
      const buf = new Float32Array(N);
      for (let i = 0; i < N; i++) buf[i] = x[st + i] * hann[i];
      const m = fftMag(buf);
      let num = 0, den = 0, lo = 0, hi = 0;
      for (let i = 2; i < m.length; i++) {
        const hz = (i * SR) / N;
        num += hz * m[i]; den += m[i];
        if (hz < 1000) lo += m[i] * m[i]; else if (hz < 5000) hi += m[i] * m[i];
      }
      if (den) cents.push(num / den);
      if (lo) tilts.push(10 * Math.log10((hi + 1e-12) / lo));
    }
  }
  // 이상치 제거: 중앙값 기준 한 옥타브 밖은 버림
  const m0 = median(f0s);
  const f0c = f0s.filter((v) => v > m0 / 1.9 && v < m0 * 1.9);

  // 말 빠르기: 음량 포락선의 봉우리 수 / 말한 시간 (음절 근사)
  const env = smooth(Array.from(rms), 5);
  let peaks = 0, last = -999;
  for (let i = 1; i < env.length - 1; i++) {
    if (env[i] > gate * 1.5 && env[i] >= env[i - 1] && env[i] > env[i + 1] && i - last > 8) {
      // 직전 골에서 충분히 올라왔는지
      let mn = env[i];
      for (let j = Math.max(0, i - 15); j < i; j++) mn = Math.min(mn, env[j]);
      if (env[i] - mn > env[i] * 0.25) { peaks++; last = i; }
    }
  }
  const speechSec = (speechFrames * hop) / SR;
  const dyn = rms.length ? 20 * Math.log10((pct(Array.from(rms).filter((v) => v > gate), 0.9) + 1e-9) / (pct(Array.from(rms).filter((v) => v > gate), 0.3) + 1e-9)) : 0;

  const lo = pct(f0c, 0.1), hi = pct(f0c, 0.9);
  return {
    seconds: samples.length / sr,
    speechSec,
    f0: median(f0c), // Hz
    f0Lo: lo,
    f0Hi: hi,
    rangeSemi: lo ? 12 * Math.log2(hi / lo) : 0, // 억양 폭(반음)
    rate: speechSec ? peaks / speechSec : 0, // 초당 음절 근사
    bright: median(cents), // Hz
    tilt: median(tilts), // dB (높을수록 밝음)
    dyn, // dB
    voiced: f0s.length,
  };
}

function smooth(a, k) {
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let s = 0, c = 0;
    for (let j = i - k; j <= i + k; j++) if (j >= 0 && j < a.length) { s += a[j]; c++; }
    o[i] = s / c;
  }
  return o;
}

// 분석 결과를 목소리 설정으로 맞추기
// base: [{f0, bright, rate, tilt}] 10개 기본 목소리의 측정값
export function matchVoice(target, base) {
  const d = base.map((b) => {
    const dp = 12 * Math.log2((target.f0 || 1) / (b.f0 || 1)); // 반음
    const dt = (target.tilt - b.tilt) / 3; // 3dB = 1점
    return Math.sqrt(dp * dp + dt * dt * 0.6);
  });
  const order = d.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]).slice(0, 3);
  const weights = new Array(base.length).fill(0);
  let ws = 0;
  for (const [v, i] of order) { const w = Math.exp(-v / 1.5); weights[i] = w; ws += w; }
  weights.forEach((w, i) => (weights[i] = w / ws));
  // 섞은 목소리 예상값
  let f0 = 0, tilt = 0, rate = 0;
  weights.forEach((w, i) => {
    if (!w) return;
    f0 += w * Math.log2(base[i].f0); tilt += w * base[i].tilt; rate += w * base[i].rate;
  });
  f0 = 2 ** f0;
  const pitch = clamp(12 * Math.log2(target.f0 / f0), -8, 8);
  const speed = clamp(rate && target.rate ? (1.05 * target.rate) / rate : 1.05, 0.7, 1.6);
  const tone = clamp((target.tilt - tilt) / 1.5, -6, 6); // 고음 강조(dB)
  return { weights, pitch: round1(pitch), speed: round2(speed), tone: round1(tone) };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, isFinite(v) ? v : 0));
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
