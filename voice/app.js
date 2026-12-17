import { normalizeKorean, splitSentences } from './knorm.js';
import * as dsp from './dsp.js';
import { analyzeVoice, matchVoice } from './analyze.js';
import { renderVoice, audioStats, fmtStats, loudness } from './pipeline.js?v=20261215e';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ── 기본 목소리 10개 (측정값은 analyze.js 로 잰 값) ──
const BASE = [
  { name: '여성 1', desc: '맑은 중음', f0: 232, tilt: -15.9, rate: 2.99 },
  { name: '여성 2', desc: '높고 밝은', f0: 285, tilt: -9.2, rate: 4.49 },
  { name: '여성 3', desc: '낮고 차분한', f0: 194, tilt: -19.8, rate: 3.05 },
  { name: '여성 4', desc: '또렷한 중음', f0: 212, tilt: -11.3, rate: 3.21 },
  { name: '여성 5', desc: '낮고 따뜻한', f0: 183, tilt: -21.1, rate: 3.68 },
  { name: '남성 1', desc: '밝은 중음', f0: 162, tilt: -9.3, rate: 3.76 },
  { name: '남성 2', desc: '낮고 단단한', f0: 113, tilt: -11.7, rate: 4.22 },
  { name: '남성 3', desc: '또렷한 중저음', f0: 125, tilt: -10.3, rate: 3.7 },
  { name: '남성 4', desc: '부드러운 중음', f0: 141, tilt: -18.0, rate: 2.89 },
  { name: '남성 5', desc: '가장 낮고 굵은', f0: 104, tilt: -17.0, rate: 3.37 },
];
// 말투 프리셋: 기본 목소리 + 속도·높낮이·음색·문장 사이 쉼 (f = 여성, m = 남성 쪽 기본 목소리)
const STYLES = [
  { id: 'news', name: '뉴스 앵커', f: 3, m: 7, speed: 1.05, pitch: 0, tone: 2, pause: 0.9 },
  { id: 'narr', name: '차분한 내레이션', f: 2, m: 8, speed: 0.9, pitch: -1, tone: -1.5, pause: 1.3 },
  { id: 'ad', name: '밝은 광고 톤', f: 1, m: 5, speed: 1.1, pitch: 1.5, tone: 3, pause: 0.8 },
  { id: 'yt', name: '유튜브 정보 채널', f: 3, m: 5, speed: 1.15, pitch: 0.5, tone: 1.5, pause: 0.7 },
  { id: 'tale', name: '동화 낭독', f: 0, m: 8, speed: 0.85, pitch: 1, tone: -1, pause: 1.5 },
  { id: 'book', name: '오디오북', f: 4, m: 6, speed: 0.95, pitch: -0.5, tone: -2, pause: 1.2 },
  { id: 'talk', name: '친근한 대화', f: 0, m: 5, speed: 1.0, pitch: 0.5, tone: 0, pause: 1.0 },
  { id: 'lecture', name: '강의·설명', f: 3, m: 7, speed: 0.95, pitch: 0, tone: 1, pause: 1.1 },
];
const oneHot = (i) => BASE.map((_, j) => (j === i ? 1 : 0));
const SAMPLE_TEXT = `안녕하세요, 오늘의 시장 브리핑입니다.
비트코인은 현재 48,300달러 부근에서 거래되고 있고, 4시간봉 기준으로 RSI는 62를 가리키고 있습니다.
지난 24시간 동안 거래량은 12.5% 늘었습니다.

다음 FOMC 회의는 12월 17일 오후 2시에 열릴 예정입니다. 변동성이 커질 수 있으니 3~5개 구간으로 나눠 대응하는 전략을 추천드립니다.`;

// ── 저장소 ──
const store = {
  get(k, d) { try { const v = localStorage.getItem('kvs.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kvs.' + k, JSON.stringify(v)); } catch {} },
};
let presets = store.get('presets', []);
// 저장소의 voices.json 에 든 목소리(모든 사람에게 보임, 지우기·이름 바꾸기 없음)
let shared = [];
const allPresets = () => [...presets, ...shared.filter((s) => !presets.some((p) => p.id === s.id))];
// PC 고품질 엔진: 이 PC에서 도는 Rust 음성 서버(Qwen3-TTS) — 한국어 음성 서버 폴더
const ON_PC = location.host === '127.0.0.1:7861';
const PC_URL = ON_PC ? '' : 'http://127.0.0.1:7861';
const AI_FREE = ' Speaks Korean like a real person, natural breathing and small hesitations, varied intonation, never robotic.';
const PC_VOICES = [
  { id: 'm30-yt', name: '30대 남성 · 편한 유튜버', d: 'A Korean man in his early 30s, casual YouTube creator talking to viewers, friendly and relaxed, conversational pace.' },
  { id: 'f20-vlog', name: '20대 여성 · 밝은 브이로그', d: 'A Korean woman in her mid 20s, bright and cheerful vlogger, light smile in her voice, lively but not exaggerated.' },
  { id: 'm-news', name: '남성 · 뉴스 앵커', d: 'A Korean male news anchor in his 40s, clear articulation, calm and trustworthy, steady broadcast pace.' },
  { id: 'f40-narr', name: '40대 여성 · 차분한 내레이션', d: 'A Korean woman in her 40s, warm and calm narrator, soft low-mid voice, gentle pace.' },
  { id: 'm-docu', name: '남성 · 다큐 내레이션', d: 'A Korean man in his 50s, deep and resonant documentary narrator, slow and weighty delivery.' },
  { id: 'f-book', name: '여성 · 오디오북', d: 'A Korean woman in her 30s reading an audiobook, soft, intimate and expressive, unhurried.' },
  { id: 'm-story', name: '남성 · 능청스러운 썰 풀이', d: 'A Korean man in his late 20s telling a funny story to friends, playful and witty, natural ups and downs, occasional chuckle in the voice.' },
  { id: 'm-lecture', name: '남성 · 강의·설명', d: 'A Korean man in his 40s explaining concepts to students, confident and kind, clear but conversational.' },
];
const S = Object.assign({ engine: ON_PC ? 'pc' : 'web', pcVoice: 'm30-yt', pcDesc: '', text: SAMPLE_TEXT, voice: 'b0', group: 'f', speed: 1, pitch: 0, tone: 0, pause: 1, style: '', steps: 8, natural: true }, store.get('settings', {}));
const saveSettings = () => store.set('settings', S);

// IndexedDB (기록)
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open('kvoice', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('hist', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
  return dbp;
}
const memHist = [];
async function histAll() {
  try {
    const d = await db();
    return await new Promise((res, rej) => { const q = d.transaction('hist').objectStore('hist').getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  } catch { return memHist.slice(); }
}
async function histPut(item) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction('hist', 'readwrite'); t.objectStore('hist').put(item); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch { memHist.push(item); }
}
async function histDel(id) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction('hist', 'readwrite'); t.objectStore('hist').delete(id); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch { const i = memHist.findIndex((x) => x.id === id); if (i >= 0) memHist.splice(i, 1); }
}

// ── 음성 모델 내려받기 ──
// 1순위: 이 페이지와 같은 곳에 올린 model/ 파일 (fetch, 바이트 단위 진행률, 브라우저 캐시 저장)
// 2순위: npm 패키지(jsDelivr/unpkg)의 같은 모델 조각
const V = '0.1.1', P = ['@3sln/donki-lle-voice-multi', '@3sln/donki-lle-voice-multi-2', '@3sln/donki-lle-voice-multi-3'];
const part = (p, n) => `${P[p]}@${V}/c/${String(n).padStart(3, '0')}.js`;
const NPM = {
  'duration_predictor.onnx': [part(0, 0)],
  'text_encoder.onnx': [1, 2, 3, 4].map((n) => part(0, n)),
  'vector_estimator.onnx': [part(0, 5), part(0, 6), part(0, 7), ...[0, 1, 2, 3, 4, 5].map((n) => part(1, n))],
  'vocoder.onnx': [part(1, 6), part(1, 7), part(2, 0)],
  'tts.json': [part(2, 1)],
  'unicode_indexer.bin': [part(2, 2)],
  'voice.bin': [part(2, 3)],
};
const TOTAL = 145295768;
const qs = new URLSearchParams(location.search);
const CDNS = qs.get('cdn') ? [qs.get('cdn')] : ['https://cdn.jsdelivr.net/npm/', 'https://unpkg.com/'];
const CACHE = 'kvoice-model-v1';

const logLines = [];
function diag(t) {
  const line = `${new Date().toTimeString().slice(0, 8)} ${t}`;
  logLines.push(line);
  console.log('[음성]', t);
  const el = $('diagLog');
  if (el) el.textContent = logLines.slice(-60).join('\n');
}
window.__diag = diag;

function b64(str) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(str);
  const bin = atob(str), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function openCache() {
  try { return (typeof caches !== 'undefined') ? await caches.open(CACHE) : null; } catch { return null; }
}
async function fetchBytes(url, cache, onBytes) {
  let r = null, fromCache = false;
  if (cache) { try { r = await cache.match(url); fromCache = !!r; } catch { r = null; } }
  if (!r) {
    r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${r.statusText || ''}`.trim());
    if (cache) { try { cache.put(url, r.clone()).catch(() => {}); } catch {} }
  }
  if (!r.body || !r.body.getReader) { const b = new Uint8Array(await r.arrayBuffer()); onBytes(b.length); return { b, fromCache }; }
  const rd = r.body.getReader(), chunks = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); n += value.length; onBytes(value.length); }
  const b = new Uint8Array(n); let o = 0;
  for (const c of chunks) { b.set(c, o); o += c.length; }
  return { b, fromCache };
}
async function pool(jobs, k, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(k, jobs.length) }, async () => { while (i < jobs.length) { const j = jobs[i++]; await fn(j); } }));
}
async function loadOwn(onBytes) {
  const base = new URL('./model/', import.meta.url);
  const man = await (await fetch(new URL('manifest.json', base))).json();
  const cache = await openCache();
  diag('모델 저장소: 이 페이지의 model 폴더' + (cache ? ' (캐시 사용)' : ''));
  const got = {}, jobs = [];
  let hits = 0;
  for (const [name, m] of Object.entries(man)) m.parts.forEach((p, i) => jobs.push({ name, i, url: new URL(p, base).href }));
  await pool(jobs, 3, async (j) => { const { b, fromCache } = await fetchBytes(j.url, cache, onBytes); if (fromCache) hits++; (got[j.name] ||= [])[j.i] = b; });
  diag(`모델 조각 ${jobs.length}개 받음 (캐시에서 ${hits}개)`);
  // 파일 크기가 맞지 않으면(캐시가 깨졌으면) 그 파일만 캐시를 지우고 새로 받기
  for (const [name, m] of Object.entries(man)) {
    let n = 0; (got[name] || []).forEach((a) => (n += a ? a.length : 0));
    if (m.size && n !== m.size) {
      diag(`${name} 크기가 달라서(${n} / ${m.size}) 새로 받아요`);
      for (let i = 0; i < m.parts.length; i++) {
        const u = new URL(m.parts[i], base).href;
        if (cache) { try { await cache.delete(u); } catch {} }
        got[name][i] = (await fetchBytes(u + '?r=' + Date.now(), null, () => {})).b;
      }
    }
  }
  return got;
}
async function loadNpm(onBytes) {
  diag('모델 저장소: jsDelivr/unpkg');
  const got = {}, jobs = [];
  for (const [name, parts] of Object.entries(NPM)) parts.forEach((p, i) => jobs.push({ name, i, p }));
  await pool(jobs, 3, async (j) => {
    let err;
    for (const c of CDNS) {
      try { const m = await import(/* @vite-ignore */ c + j.p); const b = b64(m.default); onBytes(b.length); (got[j.name] ||= [])[j.i] = b; return; } catch (e) { err = e; }
    }
    throw err;
  });
  return got;
}
function joinParts(got) {
  const files = {};
  for (const [name, arr] of Object.entries(got)) {
    let n = 0; arr.forEach((a) => (n += a.length));
    const u = new Uint8Array(n); let o = 0;
    arr.forEach((a) => { u.set(a, o); o += a.length; });
    files[name] = u.buffer;
  }
  return files;
}

let engineP = null, worker = null, mainMod = null, SR = 44100;
const pend = new Map();
let seq = 0;
function call(type, data, transfer = []) {
  if (mainMod) {
    if (type === 'setup') return mainMod.setup(data.files, data.wasm);
    if (type === 'synth') return mainMod.synth(data);
  }
  return new Promise((res, rej) => {
    const id = ++seq;
    pend.set(id, { res, rej });
    worker.postMessage({ id, type, ...data }, transfer);
  });
}
async function startWorker() {
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); e.data.ok ? p.res(e.data.result) : p.rej(new Error(e.data.error)); };
    const ok = await Promise.race([call('ping', {}), new Promise((r) => setTimeout(() => r(false), 8000))]);
    if (ok === false) throw new Error('worker timeout');
    worker.onerror = null;
  } catch {
    if (worker) worker.terminate();
    worker = null;
    mainMod = await import('./worker.js');
  }
}

function setModel(state, text) {
  $('modelDot').className = 'dot ' + (state === 'on' ? 'on' : state === 'busy' ? 'busy' : '');
  $('modelText').textContent = text;
}

function ensureEngine() {
  if (engineP) return engineP;
  engineP = (async () => {
    const t0 = performance.now();
    let recv = 0, last = 0;
    const onBytes = (n) => {
      recv += n;
      const now = performance.now();
      if (now - last > 200) { last = now; setModel('busy', `음성 모델 받는 중 ${Math.min(99, Math.floor((recv / TOTAL) * 100))}% (${(recv / 1048576).toFixed(0)} / 139MB)`); }
    };
    setModel('busy', '음성 모델 받는 중 0%');
    diag('음성 모델 준비 시작');
    let got;
    try { got = await loadOwn(onBytes); }
    catch (e) {
      diag('페이지 model 폴더에서 못 받음: ' + (e.message || e) + ' → jsDelivr로 다시 시도');
      recv = 0; got = await loadNpm(onBytes);
    }
    const files = joinParts(got);
    diag(`모델 ${(recv / 1048576).toFixed(1)}MB 받음, ${((performance.now() - t0) / 1000).toFixed(1)}초`);
    setModel('busy', '음성 모델 여는 중');
    const wr = await fetch(new URL('./vendor/ort-wasm-simd-threaded.wasm', import.meta.url));
    if (!wr.ok) throw new Error('엔진 파일(wasm) ' + wr.status);
    const wasm = await wr.arrayBuffer();
    await startWorker();
    diag(worker ? '합성은 백그라운드 작업자에서 실행' : '작업자를 못 써서 화면과 같은 곳에서 실행');
    const r = await call('setup', { files, wasm }, [...Object.values(files), wasm]);
    SR = r.sr;
    diag(`엔진 준비 완료 (${((performance.now() - t0) / 1000).toFixed(1)}초)`);
    setModel('on', '음성 모델 준비됨');
  })();
  engineP.catch((e) => {
    engineP = null;
    diag('모델 준비 실패: ' + ((e && e.message) || e));
    setModel('', '모델을 못 불러왔어요 · 다시 누르면 재시도');
    console.error(e);
  });
  return engineP;
}

// ── 목소리 고르기 ──
function currentVoice() {
  if (S.voice.startsWith('s:')) {
    const x = SAMPLES.find((q) => q.id === S.voice.slice(2));
    if (x) return { name: x.name, weights: x.weights, seed: x.seed };
    if (S.sampleCopy && S.sampleCopy.id === S.voice.slice(2)) return { name: S.sampleCopy.name, weights: S.sampleCopy.weights, seed: S.sampleCopy.seed };
  }
  if (S.voice.startsWith('c:')) {
    const p = allPresets().find((x) => x.id === S.voice.slice(2));
    if (p) return { name: p.name, weights: p.weights, seed: p.seed };
  }
  const i = +S.voice.slice(1) || 0;
  return { name: BASE[i].name, weights: oneHot(i) };
}
function renderVoices() {
  document.querySelectorAll('.seg button[data-g]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.g === S.group)));
  let items = [];
  if (S.group === 'c') items = allPresets().map((p) => ({ key: 'c:' + p.id, name: p.name, desc: p.shared ? '기본 제공 목소리' : p.from === '분석' ? '샘플 분석으로 만든 목소리' : '직접 만든 목소리' }));
  else BASE.forEach((b, i) => { if ((S.group === 'f') === i < 5) items.push({ key: 'b' + i, name: b.name, desc: b.desc }); });
  $('voices').innerHTML = items.length
    ? items.map((v) => `<label class="chip"><input type="radio" name="voice" value="${esc(v.key)}" ${v.key === S.voice ? 'checked' : ''}><b>${esc(v.name)}</b><span>${esc(v.desc)}</span></label>`).join('')
    : '<p class="empty">아직 저장한 목소리가 없어요. 아래에서 샘플을 분석하거나, 지금 설정을 저장해 보세요.</p>';
  renderCurVoice();
}
function renderCurVoice() {
  const el = $('curVoice'); if (!el) return;
  const v = currentVoice(), st = STYLES.find((x) => x.id === S.style);
  el.textContent = '지금 목소리: ' + (S.voice.startsWith('s:') ? '샘플 · ' : '') + (st ? st.name + ' · ' : '') + v.name;
  document.querySelectorAll('#sampleGrid .smp').forEach((b) => b.setAttribute('aria-pressed', String('s:' + b.dataset.id === S.voice)));
}
function renderStyles() {
  $('styles').innerHTML = STYLES.map((t) => `<button type="button" data-style="${t.id}" aria-pressed="${S.style === t.id}">${esc(t.name)}</button>`).join('');
}
function applyStyle(id) {
  const t = STYLES.find((x) => x.id === id);
  if (!t) return;
  if (S.group === 'c') S.group = 'f';
  S.voice = 'b' + (S.group === 'm' ? t.m : t.f);
  stopSample();
  Object.assign(S, { speed: t.speed, pitch: t.pitch, tone: t.tone, pause: t.pause, style: t.id });
  saveSettings(); renderVoices(); renderSliders(); renderStyles();
}
function renderSliders() {
  $('speed').value = S.speed; $('pitch').value = S.pitch; $('tone').value = S.tone; $('pause').value = S.pause; $('steps').value = String(S.steps);
  $('pauseV').textContent = (+(+S.pause).toFixed(2)) + '배';
  $('speedV').textContent = (+S.speed).toFixed(2) + '배';
  $('pitchV').textContent = (S.pitch > 0 ? '+' : '') + S.pitch + ' 반음';
  $('toneV').textContent = S.tone == 0 ? '기본' : (S.tone > 0 ? '또렷 +' : '따뜻 ') + Math.abs(S.tone);
  if ($('natural')) $('natural').checked = S.natural !== false;
}
function pickVoice(key) {
  S.voice = key;
  if (key.startsWith('c:')) {
    const p = allPresets().find((x) => x.id === key.slice(2));
    if (p) Object.assign(S, { speed: p.speed, pitch: p.pitch, tone: p.tone, pause: p.pause ?? 1 });
  }
  S.style = '';
  stopSample();
  saveSettings(); renderSliders(); renderStyles(); renderCurVoice();
}

// ── 글 ──
function renderText() {
  $('count').textContent = S.text.length.toLocaleString() + '자';
  if ($('prevBox').open) {
    const parts = splitSentences(normalizeKorean(S.text));
    $('preview').textContent = parts.length ? parts.map((p, i) => `${i + 1}. ${p.text}`).join('\n') : '글을 넣어 주세요.';
  }
}

// ── 합성 ──
let busy = false, stopFlag = false;
async function render(text, opts, onProg) {
  await ensureEngine();
  return renderVoice((args) => call('synth', args), SR, text, { natural: S.natural !== false, ...opts },
    { progress: onProg, stopped: () => stopFlag, log: diag });
}

const yieldUI = () => new Promise((r) => setTimeout(r, 0));

// mp3를 다시 풀어서 소리가 들어 있는지 재기
async function mp3Stats(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ac = new AC();
  try { const buf = await ac.decodeAudioData(await blob.arrayBuffer()); return audioStats(buf.getChannelData(0)); }
  finally { try { ac.close(); } catch {} }
}
// 엔진이 망가진 값을 내면 모델 캐시를 지우고 다음에 새로 받게
async function resetEngine() {
  try { if (typeof caches !== 'undefined') await caches.delete(CACHE); } catch {}
  try { if (worker) worker.terminate(); } catch {}
  worker = null; mainMod = null; engineP = null;
  setModel('', '음성 모델을 다시 받아야 해요');
}
let current = null; // {samples, mp3, name, text}

// ── PC 고품질 엔진 ──
let pcTimer = 0;
async function pcHealth() {
  try { const r = await fetch(PC_URL + '/health', { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
}
async function pcCheck() {
  clearTimeout(pcTimer);
  if (S.engine !== 'pc') return;
  const h = await pcHealth();
  const t = !h ? (ON_PC ? 'PC 음성 서버가 꺼졌어요. 바탕화면의 "한국어 음성 서버"를 다시 켜 주세요.'
      : 'PC 음성 서버에 닿지 않아요. 바탕화면의 "한국어 음성 서버"를 누르면 열리는 페이지(http://127.0.0.1:7861)에서 쓰는 게 가장 확실해요. 여기서 쓰려면 브라우저가 "로컬 네트워크 접근"을 물을 때 허용해 주세요.')
    : h.state === 'ready' ? 'PC 음성 서버 준비됨 · ' + (h.loaded === 'clone' ? '복제 모델' : '설명 목소리 모델') + '이 올라 있어요'
    : h.state === 'idle' ? 'PC 음성 서버 준비됨 · 메모리 아끼려고 모델은 내려 둔 상태예요. 첫 생성 때 모델을 불러오느라 10초~1분 더 걸려요'
    : h.state === 'loading' ? 'PC 음성 서버가 모델을 불러오는 중이에요(10초~1분)…'
    : 'PC 음성 서버 오류: ' + (h.error || '알 수 없음');
  $('pcStatus').textContent = t;
  if (!h || h.state === 'loading') pcTimer = setTimeout(pcCheck, 4000);
}
let clones = [];
async function loadClones() {
  try { const r = await fetch(PC_URL + '/voices', { cache: 'no-store' }); clones = r.ok ? await r.json() : []; } catch { clones = []; }
  renderClones();
}
function renderClones() {
  const sel = $('pcVoice');
  sel.innerHTML = '<optgroup label="목소리 설명으로 만들기">' + PC_VOICES.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('') + '</optgroup>'
    + (clones.length ? '<optgroup label="복제한 목소리">' + clones.map((c) => `<option value="clone:${esc(c.id)}">${esc(c.name)} (복제${c.sec > 12.5 ? ' · 녹음이 길어 못 씀' : ''})</option>`).join('') + '</optgroup>' : '');
  if (S.pcVoice.startsWith('clone:') && !clones.some((c) => 'clone:' + c.id === S.pcVoice)) S.pcVoice = PC_VOICES[0].id;
  sel.value = S.pcVoice;
  $('pcDesc').closest('.slider').hidden = S.pcVoice.startsWith('clone:');
  $('clList').innerHTML = clones.map((c) => `<li><div><div class="t">${esc(c.name)}</div><div class="small">${(+c.sec).toFixed(1)}초 녹음${c.sec > 12.5 ? ' · 너무 길어요, 3~12초로 다시 저장해 주세요' : ''} · ${esc(c.ref_text.slice(0, 40))}${c.ref_text.length > 40 ? '…' : ''}</div></div><div class="acts"><button type="button" data-a="use" data-id="${esc(c.id)}">쓰기</button><button type="button" data-a="del" data-id="${esc(c.id)}" aria-label="지우기">✕</button></div></li>`).join('');
}
// 복제 저장에 빠진 것 (없으면 빈 배열)
function clMissing() {
  const m = [];
  if (!$('clFile').files.length) m.push('녹음 파일');
  const clt = $('clText').value.trim();
  if (!clt) m.push('녹음에서 말한 내용(대본)');
  // 예시 글을 대본으로 넣으면 녹음과 안 맞아 소리가 꼬임(2026-12-18 실제 사례)
  else if (clt.includes(SAMPLE_TEXT.split('\n')[0].trim())) m.push('대본(예시 글 말고 녹음에서 실제로 말한 내용)');
  if (!$('clName').value.trim()) m.push('이름');
  if (!$('clConsent').checked) m.push('동의 체크');
  return m;
}
function syncClSave() {
  const f = $('clFile').files[0];
  if (f && !$('clName').value.trim()) $('clName').value = f.name.replace(/\.[^.]+$/, '').slice(0, 40);
  const m = clMissing();
  if (clBusy) m.unshift('대본 받아쓰기 끝나기를 기다리기');
  $('clSave').disabled = m.length > 0;
  if (f) msg('clMsg', m.length ? '저장하려면 더 넣어 주세요: ' + m.join(', ') : '준비됐어요. "복제 목소리 저장"이나 "음성 만들기"를 누르면 저장한 뒤 이 목소리로 읽어요.', m.length > 0);
}
// 복제 녹음 → 앞 12초만, sr Hz 모노 WAV base64 (저장은 24k, 받아쓰기는 16k. 같은 구간이라 대본이 녹음과 맞음)
const CL_MAX = 12;
async function clWav(sr) {
  const AC = window.AudioContext || window.webkitAudioContext, ac = new AC();
  let buf;
  try { buf = await ac.decodeAudioData(await $('clFile').files[0].arrayBuffer()); } finally { ac.close(); }
  if (buf.duration < 3) throw new Error('녹음이 3초보다 짧아요');
  const sec = Math.min(buf.duration, CL_MAX);
  const off = new OfflineAudioContext(1, Math.ceil(sec * sr), sr);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const x = (await off.startRendering()).getChannelData(0);
  const st = audioStats(x);
  if (st.peak < 0.01) throw new Error('녹음에 소리가 거의 없어요');
  const g = 0.9 / st.peak, y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
  const w = dsp.wavBytes(y, sr);
  let bin = ''; for (let i = 0; i < w.length; i += 0x8000) bin += String.fromCharCode.apply(null, w.subarray(i, i + 0x8000));
  return { b64: btoa(bin), cut: buf.duration > CL_MAX + 0.5, full: buf.duration };
}
// 녹음을 고르면 서버(Whisper)가 대본을 받아 적음. 사람이 적으면 녹음과 어긋나 복제가 꼬임
let clBusy = false;
async function clTranscribe() {
  if (!$('clFile').files.length || S.engine !== 'pc') return;
  clBusy = true; syncClSave();
  try {
    const w = await clWav(16000);
    msg('clMsg', (w.cut ? `녹음이 ${w.full.toFixed(0)}초라 앞 ${CL_MAX}초만 써요. ` : '') + '대본을 받아 적는 중… (20초쯤, 처음 한 번은 모델 1.6GB를 내려받아 몇 분 걸려요)');
    const r = await fetch(PC_URL + '/transcribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wav: w.b64 }) });
    if (!r.ok) throw new Error(await r.text());
    $('clText').value = (await r.json()).text || '';
    clBusy = false; syncClSave();
    if ($('clText').value) msg('clMsg', '대본을 받아 적었어요. 틀린 글자가 있으면 녹음 그대로 고쳐 주세요.' + (w.cut ? ` (앞 ${CL_MAX}초 부분)` : ''));
    else msg('clMsg', '녹음에서 말소리를 찾지 못했어요. 말소리가 또렷한 녹음을 넣어 주세요.', true);
  } catch (e) { clBusy = false; syncClSave(); msg('clMsg', '대본을 받아 적지 못했어요: ' + (e.message || e) + ' · 직접 적어도 돼요', true); }
}
async function saveClone() {
  $('clSave').disabled = true;
  try {
    msg('clMsg', '녹음을 24kHz로 바꾸는 중…');
    const w = await clWav(24000);
    msg('clMsg', '서버에 저장하는 중…');
    const r = await fetch(PC_URL + '/voices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: $('clName').value.trim(), ref_text: $('clText').value.trim(), wav: w.b64 }) });
    if (!r.ok) throw new Error(await r.text());
    const m = await r.json();
    S.pcVoice = 'clone:' + m.id; saveSettings();
    $('clFile').value = ''; $('clName').value = ''; $('clText').value = ''; $('clConsent').checked = false;
    await loadClones();
    msg('clMsg', `저장했어요. 목소리 칸에서 "${m.name} (복제)"가 골라졌어요. 처음 읽을 때는 복제 모델을 불러오느라 10초쯤 더 걸려요.`);
  } catch (e) { msg('clMsg', '저장하지 못했어요: ' + (e.message || e), true); }
  syncClSave();
}
async function onClone(e) {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  if (b.dataset.a === 'use') { S.pcVoice = 'clone:' + b.dataset.id; saveSettings(); renderClones(); return; }
  if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = '정말?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '✕'; }, 3000); return; }
  await fetch(PC_URL + '/voices/' + encodeURIComponent(b.dataset.id), { method: 'DELETE' }).catch(() => {});
  await loadClones();
}
function pcDescNow() {
  const v = PC_VOICES.find((x) => x.id === S.pcVoice) || PC_VOICES[0];
  return (S.pcDesc || v.d).trim();
}
// 목소리를 고르면 서버가 모델을 미리 올림(글 쓰는 동안 불러 둠)
let pcWarmed = '';
function pcWarm() {
  if (S.engine !== 'pc') return;
  const k = S.pcVoice.startsWith('clone:') ? 'clone' : 'design';
  if (pcWarmed === k) return;
  pcWarmed = k;
  fetch(PC_URL + '/warm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clone: k === 'clone' }) }).catch(() => { pcWarmed = ''; });
}
// 만든 덩어리를 바로바로 이어서 들려줌(다 만들 때까지 기다리지 않음)
let streamAc = null;
function streamStop() { if (streamAc) { streamAc.close().catch(() => {}); streamAc = null; } }
async function pcSynth(text) {
  const r = await fetch(PC_URL + '/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(S.pcVoice.startsWith('clone:') ? { text, voice_id: S.pcVoice.slice(6), language: 'ko' } : { text, instruction: pcDescNow() + AI_FREE, language: 'ko' }) });
  if (!r.ok) throw new Error(r.status === 503 ? await r.text() : 'PC 음성 서버 응답 ' + r.status + ': ' + (await r.text()).slice(0, 200));
  const b = new DataView(await r.arrayBuffer());
  const sr = b.getUint32(24, true), n = (b.byteLength - 44) >> 1, y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = b.getInt16(44 + i * 2, true) / 32768;
  return { y, sr };
}
// 문장을 200자 안쪽 덩어리로 묶어 앞뒤 흐름(억양)을 살린 채 읽게 함
// 복제 목소리는 짧게(80자) 나눔: 첫 소리가 빨리 나오고, 말 늘이기도 덜함
function pcChunks(text, max = 200) {
  const out = [];
  for (const p of splitSentences(normalizeKorean(text), max)) {
    const last = out[out.length - 1];
    if (last && last.pause < 0.5 && last.text.length + p.text.length < max) { last.text += ' ' + p.text; last.pause = p.pause; }
    else out.push({ ...p });
  }
  return out;
}
async function renderPc(text, onProg) {
  const parts = pcChunks(text, S.pcVoice.startsWith('clone:') ? 80 : 200);
  if (!parts.length) throw new Error('읽을 글이 없어요.');
  const out = [];
  let sr = 24000;
  stopAlt(); stopSample(); audio.pause(); streamStop();
  const AC = window.AudioContext || window.webkitAudioContext, ac = streamAc = AC ? new AC() : null;
  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    if (stopFlag) { streamStop(); throw new Error('멈췄어요.'); }
    onProg(i, parts.length);
    const r = await pcSynth(parts[i].text);
    sr = r.sr; out.push(r.y);
    const gap = parts[i].pause ? parts[i].pause * +S.pause : 0;
    if (gap) out.push(dsp.silence(sr, gap));
    if (ac && streamAc === ac) {
      const b = ac.createBuffer(1, r.y.length, sr); b.copyToChannel(r.y, 0);
      const src = ac.createBufferSource(); src.buffer = b; src.connect(ac.destination);
      at = Math.max(at, ac.currentTime + 0.05); src.start(at); at += b.duration + gap;
      if (i === 0) msg('genMsg', '첫 부분부터 들려드려요. 나머지는 만드는 대로 이어서 나와요…');
    }
  }
  onProg(parts.length, parts.length);
  return { y: loudness(dsp.concat(out), sr), sr };
}

async function generate() {
  if (busy) { stopFlag = true; streamStop(); return; }
  // 복제할 녹음을 넣어 두고 바로 "음성 만들기"를 누른 경우: 먼저 저장하고 그 목소리로 읽음
  if (S.engine === 'pc' && $('clFile').files.length) {
    const m = clMissing();
    if (m.length) { $('cloneBox').open = true; msg('genMsg', '목소리 복제에 넣은 녹음을 쓰려면 더 넣어 주세요: ' + m.join(', '), true); syncClSave(); return; }
    await saveClone();
    if ($('clFile').files.length) { msg('genMsg', '복제 목소리를 저장하지 못해서 멈췄어요. 목소리 복제 칸의 안내를 봐 주세요.', true); return; }
  }
  const text = S.text.trim();
  if (!text) { msg('genMsg', '읽을 글을 넣어 주세요.', true); return; }
  busy = true; stopFlag = false;
  $('genBtn').textContent = '멈추기';
  setBar(0);
  const v = currentVoice();
  const st = STYLES.find((x) => x.id === S.style);
  if (st) v.name = `${st.name} · ${v.name}`;
  try {
    const pc = S.engine === 'pc';
    if (pc) v.name = (S.pcVoice.startsWith('clone:') ? ((clones.find((c) => 'clone:' + c.id === S.pcVoice) || {}).name || '복제') + ' (복제)' : (PC_VOICES.find((x) => x.id === S.pcVoice) || PC_VOICES[0]).name) + ' · PC';
    msg('genMsg', pc ? `PC 음성 서버에서 "${v.name.replace(' · PC', '')}" 목소리로 만드는 중…` : engineP ? '만드는 중…' : '처음 한 번 음성 모델(약 145MB)을 내려받고 있어요. 다음부터는 바로 시작돼요.');
    const t0 = performance.now();
    const prog = (i, n) => { setBar(i / n); msg('genMsg', `${pc ? '덩어리' : '문장'} ${Math.min(i + 1, n)} / ${n} 만드는 중…`); };
    const { y, sr } = pc ? await renderPc(text, prog)
      : { y: await render(text, { weights: v.weights, seed: v.seed, speed: +S.speed, pitch: +S.pitch, tone: +S.tone, pause: +S.pause, steps: +S.steps }, prog), sr: SR };
    const st = audioStats(y);
    diag('만든 소리: ' + fmtStats(st));
    if (st.bad > 0 || st.peak < 0.01) {
      if (pc) throw new Error('PC 음성 서버가 빈 소리를 돌려줬어요. 서버 폴더의 voice-server.log를 확인해 주세요');
      await resetEngine();
      throw new Error('만든 소리가 비어 있어요. 음성 모델을 새로 받도록 정리했으니 "음성 만들기"를 한 번 더 눌러 주세요');
    }
    const sec = y.length / sr;
    msg('genMsg', `완성! ${fmt(sec)} 길이, ${((performance.now() - t0) / 1000).toFixed(1)}초 걸렸어요. mp3로 바꾸는 중…`);
    // PC 엔진은 만들면서 이미 들려줌 → 재생기는 자동 재생하지 않음
    loadPlayer(y, null, `${v.name} · ${text.slice(0, 24)}${text.length > 24 ? '…' : ''}`, text, !pc, sr);
    const mp3 = await dsp.mp3Bytes(window.lamejs, y, sr, 128, yieldUI);
    const blob = new Blob([mp3], { type: 'audio/mpeg' });
    current.mp3 = blob;
    $('dlBtn').disabled = false;
    mp3Stats(blob).then((m) => m && diag('mp3 소리: ' + fmtStats(m))).catch((e) => diag('mp3 확인 못 함: ' + (e.message || e)));
    msg('genMsg', `완성! ${fmt(sec)} 길이예요. 소리 크기도 확인했어요(평균 ${st.rms.toFixed(2)}).`);
    const item = { id: String(Date.now()), at: Date.now(), text, voice: v.name, settings: { speed: S.speed, pitch: S.pitch, tone: S.tone }, sec, mp3: blob };
    await histPut(item);
    await pruneHist();
    renderHist();
  } catch (e) {
    if (e.message === '멈췄어요.') msg('genMsg', '멈췄어요.');
    else { msg('genMsg', '만들지 못했어요: ' + (e.message || e) + ' · 아래 "진단 기록"을 열면 자세한 내용이 있어요. 그동안 "기기 음성으로 바로 듣기"는 쓸 수 있어요.', true); diag('생성 실패: ' + (e.message || e)); }
    console.error(e);
  } finally {
    busy = false; stopFlag = false;
    $('genBtn').textContent = '음성 만들기';
  }
}

// ── 재생기 ──
const audio = $('audio');
let peaks = [], url = null;
function loadPlayer(samples, mp3, name, text, autoplay, rate) {
  stopAlt(); stopSample();
  current = { samples, mp3, name, text, rate: rate || SR };
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(mp3 || new Blob([dsp.wavBytes(samples, current.rate)], { type: 'audio/wav' }));
  audio.muted = false; audio.volume = 1;
  audio.src = url;
  $('playBtn').disabled = false;
  $('dlBtn').disabled = !mp3;
  $('nowText').textContent = name;
  computePeaks(samples);
  drawWave();
  if (autoplay) audio.play().catch(() => {});
}
function computePeaks(x) {
  const n = 400, step = Math.max(1, Math.floor(x.length / n));
  peaks = [];
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * step; j < Math.min(x.length, (i + 1) * step); j++) m = Math.max(m, Math.abs(x[j]));
    peaks.push(m);
  }
}
function drawWave() {
  const c = $('wave'), r = c.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  c.width = Math.max(1, r.width * dpr); c.height = Math.max(1, r.height * dpr);
  const g = c.getContext('2d'), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const col = getComputedStyle(document.body).getPropertyValue('--teal-ink') || '#fff';
  const prog = audio.duration ? audio.currentTime / audio.duration : 0;
  const n = peaks.length || 100, bw = W / n;
  for (let i = 0; i < n; i++) {
    const h = Math.max(2 * dpr, (peaks[i] || 0.02) * H * 0.95);
    g.globalAlpha = i / n <= prog ? 1 : 0.38;
    g.fillStyle = col;
    g.fillRect(i * bw + bw * 0.15, (H - h) / 2, Math.max(1, bw * 0.7), h);
  }
  $('time').textContent = `${fmt(audio.currentTime || 0)} / ${fmt(audio.duration || (current ? current.samples.length / SR : 0))}`;
}
// ── 소리 점검: 스피커 확인용 삐 소리, 다른 방식(Web Audio)으로 듣기 ──
let altCtx = null, altSrc = null, altTimer = 0;
function beepSamples(rate) {
  const sec = 1.5, n = Math.round(rate * sec), x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate, k = Math.floor(t / 0.5), u = t - k * 0.5;
    if (u > 0.3) continue; // 0.3초 소리, 0.2초 쉼 × 3번
    const env = Math.min(1, u / 0.02, (0.3 - u) / 0.02);
    x[i] = 0.6 * env * Math.sin(2 * Math.PI * 660 * t);
  }
  return x;
}
function beepTest() {
  stopAlt();
  audio.pause();
  const rate = 44100, x = beepSamples(rate);
  const a = new Audio(URL.createObjectURL(new Blob([dsp.wavBytes(x, rate)], { type: 'audio/wav' })));
  a.volume = 1;
  a.addEventListener('playing', () => diag(`삐 소리 재생 시작 (${fmtStats(audioStats(x))})`));
  a.addEventListener('ended', () => { URL.revokeObjectURL(a.src); msg('sndMsg', '삐 소리가 세 번 났나요? 안 들렸다면 컴퓨터 쪽에서 소리가 막혀 있는 거예요. 아래 확인할 곳을 봐 주세요.'); });
  a.play().then(() => msg('sndMsg', '삐 소리를 세 번 내고 있어요…')).catch((e) => {
    diag('삐 소리 재생 실패: ' + (e && e.message || e));
    msg('sndMsg', '브라우저가 소리 재생을 막았어요. 페이지를 한 번 클릭한 뒤 다시 눌러 주세요.', true);
  });
}
function stopAlt() {
  clearInterval(altTimer); altTimer = 0;
  if (altSrc) { try { altSrc.onended = null; altSrc.stop(); } catch {} altSrc = null; }
  const b = $('altBtn'); if (b) b.textContent = '다른 방식으로 듣기';
}
async function altPlay() {
  if (altSrc) { stopAlt(); msg('sndMsg', '멈췄어요.'); return; }
  if (!current || !current.samples || !current.samples.length) { msg('sndMsg', '먼저 "음성 만들기"로 음성을 만들거나 최근 기록에서 재생을 눌러 주세요.', true); return; }
  audio.pause();
  try {
    if (!altCtx || altCtx.state === 'closed') altCtx = new (window.AudioContext || window.webkitAudioContext)();
    await altCtx.resume();
    const rate = current.rate || SR, x = current.samples;
    const buf = altCtx.createBuffer(1, x.length, rate);
    buf.copyToChannel(x instanceof Float32Array ? x : Float32Array.from(x), 0);
    const src = altCtx.createBufferSource(), an = altCtx.createAnalyser();
    an.fftSize = 2048;
    src.buffer = buf; src.connect(an); an.connect(altCtx.destination);
    const td = new Float32Array(an.fftSize);
    let top = 0;
    altTimer = setInterval(() => {
      an.getFloatTimeDomainData(td);
      let s2 = 0; for (const v of td) s2 += v * v;
      top = Math.max(top, Math.sqrt(s2 / td.length));
    }, 100);
    src.onended = () => {
      diag(`다른 방식 재생 끝: 스피커로 보낸 소리 최고 RMS ${top.toFixed(3)} · ${altCtx.sampleRate}Hz · 상태 ${altCtx.state}`);
      stopAlt();
      msg('sndMsg', top > 0.01 ? '이 방식으로는 소리가 났나요? 들렸다면 앞으로도 이 버튼으로 들으시면 돼요.' : '스피커로 보낸 소리가 비어 있었어요. 진단 기록을 복사해서 보내 주세요.', top <= 0.01);
    };
    src.start();
    altSrc = src;
    $('altBtn').textContent = '멈추기';
    diag(`다른 방식 재생 시작: ${altCtx.sampleRate}Hz · 상태 ${altCtx.state} · 길이 ${(x.length / rate).toFixed(1)}초`);
    msg('sndMsg', '다른 방식(Web Audio)으로 재생하고 있어요…');
  } catch (e) {
    stopAlt();
    diag('다른 방식 재생 실패: ' + (e && e.message || e));
    msg('sndMsg', '이 브라우저에서는 다른 방식 재생을 할 수 없어요.', true);
  }
}
const fmt = (s) => { s = Math.max(0, s || 0); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

// ── 내려받기 ──
let dlP = null;
function downloadsApi() {
  if (!dlP) dlP = window.claude && window.claude.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
  return dlP;
}
function fileName(at) {
  const d = new Date(at || Date.now()), z = (n) => String(n).padStart(2, '0');
  return `AI_voice_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.mp3`;
}
async function saveMp3(blob, at, msgId) {
  const name = fileName(at);
  const api = await downloadsApi();
  if (api) {
    try { await api.save({ filename: name, data: blob }); msg(msgId, '내려받았어요: ' + name); }
    catch (e) { msg(msgId, e && e.code === 'declined' ? '내려받기를 취소했어요.' : '내려받지 못했어요 (' + ((e && e.code) || e) + ')', e && e.code !== 'declined'); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ── 기록 ──
async function pruneHist() {
  const all = (await histAll()).sort((a, b) => b.at - a.at);
  for (const x of all.slice(30)) await histDel(x.id);
}
async function renderHist() {
  const all = (await histAll()).sort((a, b) => b.at - a.at);
  $('hist').innerHTML = all.length ? all.map((h) => {
    const d = new Date(h.at);
    return `<li><div><div class="t">${esc(h.text.replace(/\s+/g, ' '))}</div><div class="small">${esc(h.voice)} · ${fmt(h.sec)} · ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</div></div>
      <div class="acts"><button type="button" data-a="play" data-id="${esc(h.id)}" aria-label="재생">▶</button><button type="button" data-a="dl" data-id="${esc(h.id)}">mp3</button><button type="button" data-a="del" data-id="${esc(h.id)}" aria-label="지우기">✕</button></div></li>`;
  }).join('') : '<li><span class="empty">아직 기록이 없어요.</span></li>';
}
async function onHist(e) {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const all = await histAll(), h = all.find((x) => x.id === b.dataset.id);
  if (!h) return;
  if (b.dataset.a === 'del') { await histDel(h.id); renderHist(); return; }
  if (b.dataset.a === 'dl') { saveMp3(h.mp3, h.at, 'genMsg'); return; }
  // 재생: mp3 를 풀어서 파형도 그림
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const buf = await ac.decodeAudioData(await h.mp3.arrayBuffer());
    ac.close();
    diag('기록 mp3 소리: ' + fmtStats(audioStats(buf.getChannelData(0))));
    current = null;
    loadPlayer(buf.getChannelData(0), h.mp3, `${h.voice} · ${h.text.slice(0, 24)}${h.text.length > 24 ? '…' : ''}`, h.text, true, buf.sampleRate);
    current.at = h.at;
  } catch { msg('genMsg', '이 기록을 열지 못했어요.', true); }
}

// ── 목소리 분석 ──
let analysis = null;
const CAL_TEXT = '안녕하세요, 오늘 하루도 즐겁게 보내세요. 이 목소리는 제가 고른 스타일에 맞춰 만들어졌습니다.';
async function decodeFile(file) {
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  try {
    const buf = await ac.decodeAudioData(await file.arrayBuffer());
    const n = Math.min(buf.length, buf.sampleRate * 90);
    const x = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / buf.numberOfChannels; }
    return { x, sr: buf.sampleRate };
  } finally { ac.close(); }
}
async function analyze() {
  const f = $('sample').files[0];
  if (!f || !$('consent').checked) return;
  $('analyzeBtn').disabled = true;
  $('anOut').hidden = true;
  try {
    msg('anMsg', '녹음을 분석하는 중…');
    const { x, sr } = await decodeFile(f);
    await yieldUI();
    const a = analyzeVoice(x, sr);
    if (!a.f0 || a.voiced < 20 || a.speechSec < 2) throw new Error('목소리가 충분히 들리지 않아요. 잡음이 적고 말소리가 10초 이상 담긴 녹음을 올려 주세요.');
    const m = matchVoice(a, BASE);
    msg('anMsg', '비슷한 목소리 조합을 찾았어요. 실제로 들어 보며 높낮이·빠르기를 맞추는 중…');
    // 한 번 만들어 재 보고 보정
    await ensureEngine();
    const raw = await call('synth', { text: normalizeKorean(CAL_TEXT), weights: m.weights, speed: 1.05, steps: 6, seed: 11 });
    const b = analyzeVoice(raw, SR);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, isFinite(v) ? v : 0));
    // 문장 내용에 따라 측정값이 흔들리므로 보정량을 60%만 반영(과하게 바뀌는 것 방지)
    const K = 0.6;
    const pitch = Math.round(clamp(K * 12 * Math.log2(a.f0 / (b.f0 || a.f0)), -8, 8) * 2) / 2;
    const speed = Math.round(clamp(1 + K * ((b.rate ? a.rate / b.rate : 1) - 1), 0.7, 1.6) * 20) / 20;
    const tone = Math.round(clamp((K * (a.tilt - b.tilt)) / 1.5, -6, 6) * 2) / 2;
    analysis = { a, weights: m.weights, pitch, speed, tone };
    showAnalysis();
    msg('anMsg', '맞춤 설정을 만들었어요. 미리듣기로 확인하고 이름을 붙여 저장하세요.');
  } catch (e) {
    msg('anMsg', e.message || '분석하지 못했어요.', true);
    console.error(e);
  } finally { syncAnalyzeBtn(); }
}
function showAnalysis() {
  const { a, weights, pitch, speed, tone } = analysis;
  $('stats').innerHTML = [
    [`${Math.round(a.f0)}Hz`, `평균 음높이 (${a.f0 < 165 ? '낮은 편, 남성형' : a.f0 < 200 ? '중간' : '높은 편, 여성형'})`],
    [`${a.rangeSemi.toFixed(1)}반음`, '억양 폭'],
    [`${a.rate.toFixed(1)}`, '말 빠르기 (초당 음절 추정)'],
    [`${Math.round(a.bright)}Hz`, `밝기 (${a.tilt > -12 ? '또렷한 편' : a.tilt > -17 ? '보통' : '부드러운 편'})`],
  ].map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  $('mix').innerHTML = weights.map((w, i) => [w, i]).filter(([w]) => w > 0.01).sort((p, q) => q[0] - p[0])
    .map(([w, i]) => `<div><span>${esc(BASE[i].name)}</span><i style="width:${(w * 100).toFixed(0)}%"></i><span>${Math.round(w * 100)}%</span></div>`).join('');
  $('applied').textContent = `맞춘 설정: 높낮이 ${pitch > 0 ? '+' : ''}${pitch} 반음 · 속도 ${speed.toFixed(2)}배 · 음색 ${tone > 0 ? '또렷 +' + tone : tone < 0 ? '따뜻 ' + -tone : '기본'}`;
  if (!$('presetName').value) $('presetName').value = '내 목소리 ' + (presets.length + 1);
  $('anOut').hidden = false;
}
async function hear() {
  if (!analysis || busy) return;
  busy = true;
  $('hearBtn').disabled = true;
  try {
    msg('anMsg', '미리듣기를 만드는 중…');
    const y = await render(CAL_TEXT, { weights: analysis.weights, speed: analysis.speed, pitch: analysis.pitch, tone: analysis.tone, steps: 8 });
    loadPlayer(y, null, '미리듣기 · ' + ($('presetName').value || '분석한 목소리'), CAL_TEXT, true);
    msg('anMsg', '위쪽 재생기에서 들리고 있어요.');
  } catch (e) { msg('anMsg', '미리듣기를 만들지 못했어요: ' + e.message, true); }
  finally { busy = false; $('hearBtn').disabled = false; }
}
function savePreset(from) {
  const st = STYLES.find((x) => x.id === S.style);
  const name = (from === '분석' ? $('presetName').value : '').trim() || (st && from !== '분석' ? `내 ${st.name}` : `내 목소리 ${presets.length + 1}`);
  const cv = currentVoice();
  const base = from === '분석' ? { ...analysis, pause: 1 } : { weights: cv.weights, seed: cv.seed, pitch: +S.pitch, speed: +S.speed, tone: +S.tone, pause: +S.pause };
  const p = { id: String(Date.now()), name, from, weights: base.weights, pitch: base.pitch, speed: base.speed, tone: base.tone, pause: base.pause, created: Date.now() };
  if (base.seed != null) p.seed = base.seed;
  if (from === '분석') p.analysis = { f0: Math.round(analysis.a.f0), rate: +analysis.a.rate.toFixed(2), tilt: +analysis.a.tilt.toFixed(1) };
  presets.unshift(p);
  store.set('presets', presets);
  S.group = 'c'; pickVoice('c:' + p.id);
  renderVoices(); renderPresets();
  return p;
}
function renderPresets() {
  $('presets').innerHTML = presets.length ? presets.map((p) => `<li><div><div class="t">${esc(p.name)}</div><div class="small">${p.from === '분석' ? '샘플 분석' : '직접 저장'} · 높낮이 ${p.pitch > 0 ? '+' : ''}${p.pitch} · 속도 ${(+p.speed).toFixed(2)}배</div></div>
    <div class="acts"><button type="button" data-a="use" data-id="${esc(p.id)}">쓰기</button><button type="button" data-a="exp" data-id="${esc(p.id)}" aria-label="목소리 파일로 내보내기">파일로</button><button type="button" data-a="ren" data-id="${esc(p.id)}">이름</button><button type="button" data-a="del" data-id="${esc(p.id)}" aria-label="지우기">✕</button></div></li>`).join('')
    : '<li><span class="empty">아직 없어요.</span></li>';
}
let renaming = null;
function onPreset(e) {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const p = presets.find((x) => x.id === b.dataset.id);
  if (!p) return;
  if (b.dataset.a === 'exp') {
    const { id, name, from, weights, seed, pitch, speed, tone, pause, analysis } = p;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ id, name, from, weights, seed, pitch, speed, tone, pause, analysis }, null, 1)], { type: 'application/json' }));
    a.download = `voice-${name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  if (b.dataset.a === 'use') { S.group = 'c'; pickVoice('c:' + p.id); renderVoices(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  if (b.dataset.a === 'del') {
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = '정말?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '✕'; }, 3000); return; }
    presets = presets.filter((x) => x.id !== p.id); store.set('presets', presets);
    if (S.voice === 'c:' + p.id) { S.voice = 'b0'; S.group = 'f'; saveSettings(); }
    renderPresets(); renderVoices();
  }
  if (b.dataset.a === 'ren') {
    const li = b.closest('li');
    li.innerHTML = `<input type="text" value="${esc(p.name)}" aria-label="새 이름"><div class="acts"><button type="button" class="pri">확인</button></div>`;
    const inp = li.querySelector('input');
    inp.focus();
    const done = () => { p.name = inp.value.trim() || p.name; store.set('presets', presets); renderPresets(); renderVoices(); };
    li.querySelector('button').onclick = done;
    inp.onkeydown = (k) => { if (k.key === 'Enter') done(); };
  }
}

// ── 목소리 샘플: 미리 만들어 둔 mp3 를 바로 듣고, 누르면 그 설정이 조절 화면에 들어감 ──
let SAMPLES = [], sampleMade = '', sampleFilter = 'all';
const smpAudio = new Audio();
smpAudio.preload = 'auto';
let smpPlaying = '';
const sampleUrl = (id) => `samples/${id}.mp3?v=${sampleMade}`;
async function loadSamples() {
  try {
    const r = await fetch('samples/index.json?v=20261218c', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    SAMPLES = j.samples || []; sampleMade = j.made || '';
    diag(`목소리 샘플 ${SAMPLES.length}개 불러옴`);
  } catch (e) {
    diag('목소리 샘플 목록을 못 불러옴: ' + (e.message || e));
    if ($('sampleMsg')) msg('sampleMsg', '샘플 목록을 불러오지 못했어요. 새로고침(Ctrl+F5) 해 주세요.', true);
  }
  renderSamples(); renderCurVoice();
}
function renderSamples() {
  const g = $('sampleGrid'); if (!g) return;
  document.querySelectorAll('#sampleFilter button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sg === sampleFilter)));
  const list = SAMPLES.filter((x) => sampleFilter === 'all' || x.g === sampleFilter);
  g.innerHTML = list.map((x) => `<button type="button" class="smp" data-id="${esc(x.id)}" aria-pressed="${'s:' + x.id === S.voice}">`
    + `<span class="smp-ic" aria-hidden="true">${smpPlaying === x.id ? '❚❚' : '▶'}</span>`
    + `<span class="smp-tx"><b>${esc(x.style)}</b><span>${esc(x.g === 'f' ? '여성' : '남성')} · ${esc(x.age)}${x.f0 ? ' · ' + x.f0 + 'Hz' : ''}</span></span></button>`).join('');
}
function stopSample() {
  if (!smpPlaying) return;
  smpAudio.pause(); smpPlaying = ''; renderSamples();
}
function applySample(x) {
  stopAlt(); audio.pause();
  // PC 복제 목소리 샘플: PC 고품질 엔진의 그 복제 목소리로 바꿈(이 PC 서버에 저장된 목소리)
  if (x.clone) {
    S.pcVoice = 'clone:' + x.clone; saveSettings();
    const b = document.querySelector('.seg button[data-e="pc"]'); if (b) b.click();
    return;
  }
  S.voice = 's:' + x.id; S.style = '';
  S.sampleCopy = { id: x.id, name: x.name, weights: x.weights, seed: x.seed };
  Object.assign(S, { speed: x.speed, pitch: x.pitch, tone: x.tone, pause: x.pause, steps: x.steps, natural: true });
  saveSettings(); renderVoices(); renderSliders(); renderStyles(); renderCurVoice();
}
function onSample(e) {
  const b = e.target.closest('button.smp'); if (!b) return;
  const x = SAMPLES.find((q) => q.id === b.dataset.id); if (!x) return;
  if (smpPlaying === x.id) { stopSample(); return; }
  applySample(x);
  smpPlaying = x.id;
  smpAudio.src = sampleUrl(x.id); smpAudio.muted = false; smpAudio.volume = 1;
  smpAudio.play().then(() => diag(`샘플 재생: ${x.name} (${x.sec}초)`)).catch((err) => {
    diag('샘플 재생 실패: ' + (err && err.message || err)); smpPlaying = ''; renderSamples();
  });
  renderSamples();
  msg('sampleMsg', x.clone ? `'${x.name}' 복제 목소리로 맞췄어요(PC 고품질). 이 PC의 음성 서버가 켜져 있어야 이 목소리로 읽어요.` : `'${x.name}' 목소리로 맞췄어요. 아래 조절바로 다듬은 뒤 "음성 만들기"를 누르면 이 목소리로 읽어요.`);
}
smpAudio.addEventListener('ended', () => { smpPlaying = ''; renderSamples(); });

// ── 공통 ──
function msg(id, t, err) { const el = $(id); if (!el) return; el.textContent = t; el.className = 'msg' + (err ? ' err' : ''); }
function setBar(f) { $('bar').style.width = (f * 100).toFixed(1) + '%'; }
function syncAnalyzeBtn() { $('analyzeBtn').disabled = !($('consent').checked && $('sample').files.length); }

// 브라우저에 예전 화면(index.html)이 남아 있고 새 app.js 만 받아진 경우: 새 화면으로 한 번 다시 불러옴
const STALE = !$('beepBtn') || !$('altBtn') || !$('sndMsg') || !$('sampleGrid');
if (STALE) {
  const k = 'kvoice-reload', last = +(sessionStorage.getItem(k) || 0);
  if (Date.now() - last > 60000) { sessionStorage.setItem(k, String(Date.now())); location.replace(location.pathname + '?r=' + Date.now()); }
}
{
  window.__norm = normalizeKorean;
  window.__appStarted = true;
  if (STALE) diag('예전 화면이 남아 있어서 새로 불러오려 했어요. 계속 이러면 Ctrl+F5를 눌러 주세요.');
  diag('화면 준비 완료' + (window.claude ? ' (Claude 페이지)' : ''));
  $('text').value = S.text;
  renderText(); renderStyles(); renderVoices(); renderSliders(); renderPresets(); renderHist();
  fetch('voices.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).then((list) => {
    shared = (Array.isArray(list) ? list : []).filter((p) => p && p.id && Array.isArray(p.weights)).map((p) => ({ ...p, shared: true }));
    renderVoices();
  }).catch(() => {});
  $('text').addEventListener('input', () => { S.text = $('text').value; saveSettings(); renderText(); });
  $('prevBox').addEventListener('toggle', renderText);
  document.querySelectorAll('.seg button[data-g]').forEach((b) => b.addEventListener('click', () => {
    S.group = b.dataset.g;
    const t = STYLES.find((x) => x.id === S.style);
    if (t && S.group !== 'c') S.voice = 'b' + (S.group === 'm' ? t.m : t.f);
    saveSettings(); renderVoices();
  }));
  $('voices').addEventListener('change', (e) => { if (e.target.name === 'voice') pickVoice(e.target.value); });
  const renderEngine = () => {
    document.querySelectorAll('.seg button[data-e]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.e === S.engine)));
    $('pcBox').hidden = S.engine !== 'pc'; $('webOnly').hidden = S.engine === 'pc';
    $('pcDesc').value = pcDescNow();
    renderClones();
    pcCheck();
    if (S.engine === 'pc') loadClones();
    pcWarm();
  };
  document.querySelectorAll('.seg button[data-e]').forEach((b) => b.addEventListener('click', () => { S.engine = b.dataset.e; saveSettings(); renderEngine(); }));
  $('pcVoice').addEventListener('change', () => { S.pcVoice = $('pcVoice').value; S.pcDesc = ''; saveSettings(); renderEngine(); });
  audio.addEventListener('play', streamStop);
  $('clFile').addEventListener('change', () => { $('clText').value = ''; clTranscribe(); });
  ['clConsent', 'clFile', 'clName', 'clText'].forEach((k) => { $(k).addEventListener('input', syncClSave); $(k).addEventListener('change', syncClSave); });
  $('clSave').addEventListener('click', saveClone);
  $('clList').addEventListener('click', onClone);
  $('pcDesc').addEventListener('input', () => { S.pcDesc = $('pcDesc').value; saveSettings(); });
  renderEngine();
  for (const k of ['speed', 'pitch', 'tone', 'pause']) $(k).addEventListener('input', () => { S[k] = +$(k).value; S.style = ''; saveSettings(); renderSliders(); renderStyles(); });
  $('styles').addEventListener('click', (e) => { const b = e.target.closest('button[data-style]'); if (b) applyStyle(b.dataset.style); });
  $('steps').addEventListener('change', () => { S.steps = +$('steps').value; saveSettings(); });
  $('resetBtn').addEventListener('click', () => {
    const p = (S.voice.startsWith('c:') && presets.find((x) => x.id === S.voice.slice(2))) || (S.voice.startsWith('s:') && SAMPLES.find((x) => x.id === S.voice.slice(2)));
    const t = STYLES.find((x) => x.id === S.style);
    Object.assign(S, p ? { speed: p.speed, pitch: p.pitch, tone: p.tone, pause: p.pause ?? 1 } : t ? { speed: t.speed, pitch: t.pitch, tone: t.tone, pause: t.pause } : { speed: 1, pitch: 0, tone: 0, pause: 1 });
    saveSettings(); renderSliders();
  });
  $('savePresetBtn').addEventListener('click', () => { const p = savePreset('직접'); msg('genMsg', `'${p.name}'(으)로 저장했어요. 이름은 아래 목록에서 바꿀 수 있어요.`); });
  $('genBtn').addEventListener('click', generate);
  $('sampleGrid')?.addEventListener('click', onSample);
  $('sampleGrid')?.addEventListener('pointerover', (e) => { const b = e.target.closest('button.smp'); if (b && !b.dataset.pf) { b.dataset.pf = '1'; fetch(sampleUrl(b.dataset.id)).catch(() => {}); } });
  $('sampleFilter')?.addEventListener('click', (e) => { const b = e.target.closest('button[data-sg]'); if (b) { sampleFilter = b.dataset.sg; renderSamples(); } });
  $('natural')?.addEventListener('change', () => { S.natural = $('natural').checked; saveSettings(); });
  loadSamples();
  $('playBtn').addEventListener('click', () => { stopAlt(); stopSample(); if (audio.paused) audio.play().catch((e) => diag('재생 실패: ' + (e && e.message || e))); else audio.pause(); });
  $('beepBtn')?.addEventListener('click', beepTest);
  $('altBtn')?.addEventListener('click', altPlay);
  { const b = navigator.userAgentData && navigator.userAgentData.brands; diag('브라우저: ' + (b ? b.filter((x) => !/Not/.test(x.brand)).map((x) => x.brand + ' ' + x.version).join(', ') : navigator.userAgent.slice(0, 120))); }
  audio.addEventListener('playing', () => diag(`재생 시작: 음소거 ${audio.muted ? '켜짐' : '꺼짐'} · 볼륨 ${Math.round(audio.volume * 100)}% · 길이 ${audio.duration.toFixed(1)}초`));
  audio.addEventListener('error', () => diag('재생 오류: ' + (audio.error ? audio.error.code + ' ' + (audio.error.message || '') : '알 수 없음')));
  audio.addEventListener('play', () => { $('playBtn').textContent = '❚❚'; $('playBtn').setAttribute('aria-label', '일시정지'); tick(); });
  audio.addEventListener('pause', () => { $('playBtn').textContent = '▶'; $('playBtn').setAttribute('aria-label', '재생'); drawWave(); });
  audio.addEventListener('ended', drawWave);
  audio.addEventListener('loadedmetadata', drawWave);
  const tick = () => { drawWave(); if (!audio.paused) requestAnimationFrame(tick); };
  $('wave').addEventListener('click', (e) => {
    if (!audio.duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration; drawWave();
  });
  $('dlBtn').addEventListener('click', () => { if (current && current.mp3) saveMp3(current.mp3, current.at, 'genMsg'); });
  $('hist').addEventListener('click', onHist);
  $('clearHist').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = '정말 지울까요?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = '모두 지우기'; }, 3000); return; }
    for (const h of await histAll()) await histDel(h.id);
    b.dataset.confirm = ''; b.textContent = '모두 지우기'; renderHist();
  });
  $('consent').addEventListener('change', syncAnalyzeBtn);
  $('sample').addEventListener('change', syncAnalyzeBtn);
  $('analyzeBtn').addEventListener('click', analyze);
  $('hearBtn').addEventListener('click', hear);
  $('saveAnBtn').addEventListener('click', () => { const p = savePreset('분석'); msg('anMsg', `'${p.name}' 목소리를 저장했어요. 위쪽 '내 목소리'에서 고를 수 있어요.`); });
  $('presets').addEventListener('click', onPreset);
  new ResizeObserver(drawWave).observe($('wave'));
  downloadsApi();
  // 페이지를 열면 바로 모델을 받기 시작 (데이터 절약 모드·모바일 데이터면 버튼을 누를 때)
  const con = navigator.connection || {};
  if (S.engine !== 'pc' && !con.saveData && con.type !== 'cellular') setTimeout(() => ensureEngine().catch(() => {}), 600);
  else setModel('', '음성 모델은 "음성 만들기"를 누르면 받아요 (약 139MB)');
}
