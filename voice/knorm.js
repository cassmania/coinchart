// 한국어 읽기 변환: 숫자·단위·기호를 소리 나는 대로 바꾼다
// 예) 48,300 → 사만팔천삼백, 4시간봉 → 네 시간봉, 12.5% → 십이 점 오 퍼센트

const SINO_D = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const DIGIT_READ = ['공', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const BIG = ['', '만', '억', '조', '경', '해'];

function sino4(n) {
  // 0 < n < 10000
  const units = ['', '십', '백', '천'];
  let s = '';
  const ds = String(n).padStart(4, '0').split('').map(Number);
  for (let i = 0; i < 4; i++) {
    const d = ds[i], u = units[3 - i];
    if (!d) continue;
    s += (d === 1 && u ? '' : SINO_D[d]) + u;
  }
  return s;
}

// 정수 문자열 → 한자어 읽기
export function sino(numStr) {
  numStr = String(numStr).replace(/^0+(?=\d)/, '');
  if (/^0+$/.test(numStr)) return '영';
  if (numStr.length > 24) return digits(numStr);
  const groups = [];
  for (let i = numStr.length; i > 0; i -= 4) groups.unshift(numStr.slice(Math.max(0, i - 4), i));
  let out = '';
  groups.forEach((g, idx) => {
    const n = parseInt(g, 10);
    if (!n) return;
    const big = BIG[groups.length - 1 - idx];
    // 만 단위의 1은 '만' (일만 X), 억 이상은 '일억'
    out += (n === 1 && big === '만' ? '' : sino4(n)) + big;
  });
  return out;
}

export function digits(s) {
  return String(s).split('').map((c) => (/\d/.test(c) ? DIGIT_READ[+c] : c)).join('');
}

// 고유어 수 (1~99). attr=true면 관형형(한, 두, 세, 네, 스무)
const N_ONES = ['', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉'];
const N_ONES_A = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'];
const N_TENS = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
export function native(n, attr = true) {
  n = +n;
  if (!(n >= 1 && n <= 99)) return sino(String(n));
  const t = Math.floor(n / 10), o = n % 10;
  if (attr && o === 0 && t === 2) return '스무';
  const tens = N_TENS[t];
  const ones = (attr ? N_ONES_A : N_ONES)[o];
  return tens + ones;
}

export function decimalRead(intPart, frac) {
  let s = sino(intPart || '0');
  if (frac) s += ' 점 ' + frac.split('').map((c) => SINO_D[+c]).join('');
  return s;
}

// 고유어로 읽는 단위 (1~99일 때)
const NATIVE_UNITS = [
  '시간봉', '시간', '시', '개', '명', '마리', '살', '번째', '번', '권', '장', '잔', '병', '대', '채', '벌',
  '켤레', '곳', '군데', '가지', '달', '송이', '그릇', '줄', '사람', '척', '배', '통', '포기', '개비', '알',
  '판', '쌍', '자루', '분들', '분이', '박스', '봉지', '접시', '조각', '방울', '걸음', '바퀴', '차례', '주먹',
  '시쯤', '시경',
];
// 한자어로 읽는 단위(뒤에 붙는 말) — 참고용, 기본이 한자어라 특별 처리만 둠
const SINO_SPACE_UNITS = [
  '개월', '분봉', '일봉', '주봉', '월봉', '년봉', '원', '분', '초', '년', '월', '일', '층', '호', '회', '도', '주',
  '세', '인분', '차', '등', '위', '점', '학년', '박', '회차', '퍼센트', '프로', '달러', '위안', '엔', '유로',
  '킬로그램', '킬로미터', '미터', '센티미터', '밀리미터', '그램', '리터', '밀리리터', '바트', '배럴', '포인트',
  '틱', '레버리지', '전', '후', '대', '만', '억', '조', '단계', '쪽', '페이지', '장', '절', '항', '조항', '번지',
  '동', '구', '로', '길', '선', '평', '톤', '와트', '볼트', '바이트', '기가', '메가', '테라',
];

const UNIT_WORDS = {
  '%': '퍼센트', '‰': '퍼밀', '℃': '도', '°C': '도', '°': '도', 'km/h': '킬로미터 매시', 'km': '킬로미터',
  'kg': '킬로그램', 'mg': '밀리그램', 'mm': '밀리미터', 'cm': '센티미터', 'ml': '밀리리터', 'mL': '밀리리터',
  'm²': '제곱미터', '㎡': '제곱미터', 'm': '미터', 'g': '그램', 'L': '리터', 'l': '리터', 'GB': '기가바이트',
  'MB': '메가바이트', 'KB': '킬로바이트', 'TB': '테라바이트', 'GHz': '기가헤르츠', 'MHz': '메가헤르츠',
  'Hz': '헤르츠', 'kWh': '킬로와트시', 'kW': '킬로와트', 'W': '와트', 'V': '볼트', 'x': '배', 'X': '배',
  'bp': '베이시스포인트', 'p': '포인트', 'pt': '포인트', 'h': '시간', 'min': '분', 's': '초', 'ms': '밀리초',
  'ea': '개', 'EA': '개', 'K': '천', 'k': '천', 'M': '백만', 'B': '십억',
};
const CURRENCY_PREFIX = { '$': '달러', '₩': '원', '€': '유로', '£': '파운드', '¥': '엔', '₿': '비트코인' };

const LETTERS = {
  A: '에이', B: '비', C: '씨', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이',
  L: '엘', M: '엠', N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유',
  X: '엑스', Y: '와이', Z: '지',
};
const WORDS = {
  BTC: '비티씨', ETH: '이더리움', USDT: '유에스디티', USD: '달러', KRW: '원화', ETF: '이티에프', FOMC: '에프오엠씨',
  AI: '에이아이', CPI: '씨피아이', SEC: '에스이씨', DXY: '디엑스와이', RSI: '알에스아이', MACD: '맥디', OK: '오케이',
  TV: '티비', PC: '피씨', IT: '아이티', CEO: '씨이오', GDP: '지디피', OI: '오아이', MVRV: '엠브이알브이', SOPR: '에스오피알',
  VWAP: '브이왑', CCI: '씨씨아이', DeFi: '디파이', NFT: '엔에프티', API: '에이피아이', URL: '유알엘', PDF: '피디에프',
  'K-pop': '케이팝', iPhone: '아이폰', YouTube: '유튜브', Google: '구글', Apple: '애플', Tesla: '테슬라',
};

const MONTH = (m) => (m === 6 ? '유' : m === 10 ? '시' : sino(String(m)));

// 숫자+단위 하나 읽기
function readNumUnit(raw, unit) {
  const clean = raw.replace(/,/g, '');
  const m = clean.match(/^(\d*)(?:\.(\d+))?$/);
  if (!m) return raw + unit;
  const [, ip, fp] = m;
  const isInt = !fp;
  const n = parseInt(ip || '0', 10);
  if (unit === '월' && isInt && n >= 1 && n <= 12) return MONTH(n) + '월';
  if (unit === '번째' && isInt) return (n === 1 ? '첫' : native(n, true)) + ' 번째';
  if (unit === '대' && isInt && n % 10 === 0 && n >= 10) return sino(ip) + '대';
  if (/^(만|억|조)$/.test(unit)) return (isInt && n === 1 && unit === '만' ? '' : isInt ? sino(ip) : decimalRead(ip, fp)) + unit;
  if (isInt && n >= 1 && n <= 99 && NATIVE_UNITS.includes(unit)) {
    if (unit === '시쯤' || unit === '시경') return native(n) + ' ' + unit;
    return native(n, true) + ' ' + unit;
  }
  const num = isInt ? sino(ip) : decimalRead(ip, fp);
  if (!unit) return num;
  if (/^(년|월|일|층|호|학년|번지|세)$/.test(unit)) return num + unit;
  return num + ' ' + unit;
}

export function normalizeKorean(input) {
  let s = ' ' + String(input) + ' ';

  // 0) 영문 약어·고유명사
  s = s.replace(/\b(K-pop|iPhone|YouTube|Google|Apple|Tesla|DeFi)\b/g, (w) => WORDS[w]);

  // 1) 날짜: 2026-12-14, 2026.12.14, 2026/12/14
  s = s.replace(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?(?!\d)/g, (_, y, mo, d) =>
    `${sino(y)}년 ${MONTH(+mo)}월 ${sino(d)}일`);
  // 2) 시각: 14:30(:15)
  s = s.replace(/(?<![\d:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:])/g, (_, h, mi, se) => {
    let t = native(+h || 0, true);
    if (+h === 0) t = '영';
    t += ' 시';
    if (+mi) t += ' ' + sino(mi) + ' 분';
    if (se && +se) t += ' ' + sino(se) + ' 초';
    return t;
  });
  // 3) 전화번호류: 010-1234-5678, 02-123-4567
  s = s.replace(/(?<!\d)(0\d{1,2})-(\d{3,4})-(\d{4})(?!\d)/g, (_, a, b, c) => `${digits(a)} ${digits(b)} ${digits(c)}`);
  s = s.replace(/(?<![\d.,])(0\d{5,})(?![\d.,])/g, (_, a) => digits(a));

  // 4) 통화 기호 앞: $1,200.50 → 천이백 점 오공 달러
  s = s.replace(/([$₩€£¥₿])\s?(\d[\d,]*(?:\.\d+)?)\s?([KkMB만억조])?(?![\d])/g, (_, cur, num, mult) => {
    let r = readNumUnit(num, '');
    if (mult && /[KkMB]/.test(mult)) {
      const v = parseFloat(num.replace(/,/g, '')) * { K: 1e3, k: 1e3, M: 1e6, B: 1e9 }[mult];
      if (Number.isInteger(v)) r = sino(String(v)); else r += multWord(mult);
    } else if (mult) r += multWord(mult);
    return r + ' ' + CURRENCY_PREFIX[cur];
  });

  // 5) 범위: 3~5개 → 세에서 다섯 개
  s = s.replace(/(\d[\d,.]*)\s?[~～]\s?(\d[\d,.]*)\s?([가-힣]+|%)?/g, (all, a, b, unit) => {
    if (unit === '%') return `${readNumUnit(a, '')}에서 ${readNumUnit(b, '')} 퍼센트`;
    const u = unit ? matchUnit(unit) : null;
    const left = u ? readNumUnit(a, u.unit).replace(new RegExp('\\s?' + u.unit + '$'), '') : readNumUnit(a, '');
    const right = u ? readNumUnit(b, u.unit) + u.rest : readNumUnit(b, '') + (unit || '');
    return `${left}에서 ${right}`;
  });

  // 6) 부호: +3.5%, -2%
  s = s.replace(/(^|[\s(])([+\-−])(?=\d)/g, (_, pre, sign) => pre + (sign === '+' ? '플러스 ' : '마이너스 '));

  // 7) 숫자 + 기호 단위 (%, km, kg …)
  const symUnits = Object.keys(UNIT_WORDS).sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  s = s.replace(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s?(${symUnits})(?![A-Za-z])`, 'g'), (all, num, u) => {
    if (/^[KkMB]$/.test(u)) {
      const v = parseFloat(num.replace(/,/g, '')) * { K: 1e3, k: 1e3, M: 1e6, B: 1e9 }[u];
      return Number.isInteger(v) ? sino(String(v)) : readNumUnit(num, '') + multWord(u);
    }
    return readNumUnit(num, '') + ' ' + UNIT_WORDS[u];
  });

  // 8) 숫자 + 한글 단위/조사
  s = s.replace(/(\d[\d,]*(?:\.\d+)?)(\s?)([가-힣]+)/g, (all, num, sp, word) => {
    if (num.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(num)) return all;
    const u = matchUnit(word);
    if (u) return readNumUnit(num, u.unit) + u.rest;
    return readNumUnit(num, '') + sp + word;
  });

  // 9) 남은 숫자
  s = s.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (num) => {
    if (/^\d{9,}$/.test(num) && num.startsWith('0')) return digits(num);
    return readNumUnit(num, '');
  });

  // 10) 기호
  s = s
    .replace(/&/g, ' 앤 ')
    .replace(/\s=\s/g, ' 는 ')
    .replace(/×/g, ' 곱하기 ')
    .replace(/÷/g, ' 나누기 ')
    .replace(/(\S)\s?\+\s?(\S)/g, '$1 플러스 $2')
    .replace(/[~～]/g, ' ')
    .replace(/…/g, '...');

  // 11) 대문자 약어 (2~6글자) → 글자 단위
  s = s.replace(/\b[A-Z]{2,6}\b/g, (w) => WORDS[w] || w.split('').map((c) => LETTERS[c]).join(''));
  s = s.replace(/\b(OI|DeFi)\b/g, (w) => WORDS[w]);

  return s.replace(/[ \t]+/g, ' ').replace(/ ([,.!?])/g, '$1').trim();
}

function multWord(m) {
  return { K: '천', k: '천', M: '백만', B: '십억', '만': '만', '억': '억', '조': '조' }[m] || '';
}

// 낱말 앞부분이 단위면 {unit, rest}
const ALL_UNITS = [...new Set([...NATIVE_UNITS, ...SINO_SPACE_UNITS])].sort((a, b) => b.length - a.length);
// 단위 뒤에 올 수 있는 말(조사·접미사). 한 글자 단위는 이 경우에만 단위로 본다
const PARTICLE = /^(?:은|는|이|가|을|를|에|의|로|으로|와|과|도|만|부터|까지|에서|께|쯤|씩|째|짜리|당|반|정도|이상|이하|미만|초과|동안|내|간|전|후|경|마다|밖에|이나|나|라도|에게|한테|처럼|보다|뿐|인|이다|입니다|이에요|예요|였|이었|대|차|이고|이며|이면|면|으로는|에는|에도|까지는|부터는|만에|만큼|가량|여|남짓|께서|가까이|이내|뒤|앞|후에|전에|봉|선)/;
function matchUnit(word) {
  for (const u of ALL_UNITS) {
    if (!word.startsWith(u)) continue;
    const rest = word.slice(u.length);
    if (!rest || u.length >= 2 || PARTICLE.test(rest)) return { unit: u, rest };
  }
  return null;
}
function escapeRe(x) {
  return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 긴 글을 문장 단위로 나누기 (maxLen 글자 넘으면 쉼표·공백에서 한 번 더 자름)
export function splitSentences(text, maxLen = 110) {
  const paras = String(text).replace(/\r/g, '').split(/\n\s*\n+/);
  const out = [];
  paras.forEach((p, pi) => {
    const lines = p.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    lines.forEach((line, li) => {
      const sents = line.match(/[^.!?。！？…]+(?:[.!?。！？…]+["'”’)\]]*|$)/g) || [line];
      sents.map((x) => x.trim()).filter(Boolean).forEach((sent) => {
        for (const piece of cutLong(sent, maxLen)) out.push({ text: piece, pause: 0.32 });
      });
      if (out.length) out[out.length - 1].pause = li === lines.length - 1 ? 0.6 : 0.4;
    });
    if (pi === paras.length - 1 && out.length) out[out.length - 1].pause = 0;
  });
  return out.filter((o) => /[0-9A-Za-z가-힣]/.test(o.text));
}

function cutLong(s, max) {
  if (s.length <= max) return [s];
  const res = [];
  let rest = s;
  while (rest.length > max) {
    let cut = -1;
    for (const re of [/[,，、;:]\s*/g, /\s+/g]) {
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(rest)) && m.index < max) if (m.index > max * 0.35) cut = m.index + m[0].length;
      if (cut > 0) break;
    }
    if (cut <= 0) cut = max;
    res.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) res.push(rest);
  return res;
}
