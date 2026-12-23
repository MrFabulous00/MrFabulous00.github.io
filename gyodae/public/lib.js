// 화면과 상관없는 부분: 암호화, 기록 검사, 시간 표시
const enc = new TextEncoder(), dec = new TextDecoder();
export const DAY = 86400000, HOUR = 3600000, MIN = 60000, KEEP = 30 * DAY;

const b64 = u => btoa(String.fromCharCode(...u)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
export const randomId = () => b64(crypto.getRandomValues(new Uint8Array(16)));
export const isSecret = s => /^[\w-]{22}$/.test(s);

// 링크의 비밀값 하나에서 서버에 보일 출입증과 서버가 모르는 암호 열쇠를 따로 만든다
export async function openKeys(secret) {
  const base = await crypto.subtle.importKey('raw', unb64(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const how = info => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('gyodae-v1'), info: enc.encode(info) });
  return {
    token: b64(new Uint8Array(await crypto.subtle.deriveBits(how('token'), base, 256))),
    key: await crypto.subtle.deriveKey(how('events'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
}

// 길이로 기록 종류가 드러나지 않게 128바이트 단위로 채운다
export async function seal(key, id, ev) {
  const raw = enc.encode(JSON.stringify(ev)), body = new Uint8Array(Math.ceil(raw.length / 128) * 128).fill(32);
  body.set(raw);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, key, body));
  const all = new Uint8Array(12 + ct.length);
  all.set(iv); all.set(ct, 12);
  return b64(all);
}
export async function unseal(key, id, data) {
  try {
    const all = unb64(data);
    const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12), additionalData: enc.encode(id) }, key, all.slice(12));
    return clean(JSON.parse(dec.decode(raw)));
  } catch { return null; }
}

// 눈에 안 보이는 글자는 같은 이름을 다르게 만들 수 있어 뺀다
const text = (s, n) => typeof s === 'string' ? s.normalize('NFC').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, n).replace(/[\uD800-\uDBFF]$/, '').trim() : '';
const time = n => Number.isFinite(n) && n > 0 && n < 1e14 ? Math.trunc(n) : null;
export const cleanName = s => text(s, 10);
export const isAmount = n => Number.isInteger(n) && n > 0 && n <= 500;
const isKid = n => Number.isInteger(n) && n > 0 && n < 10;
export const cleanMed = s => text(s, 20);
export const medKey = s => s.replace(/\s/g, '').toLowerCase();   // 띄어쓰기와 대소문자만 다르면 같은 약으로 본다

// 다른 휴대폰에서 온 기록도 그대로 믿지 않고 아는 모양만 남긴다
export function clean(x) {
  const at = time(x?.at);
  if (!at || !['feed', 'diaper', 'med', 'sleep', 'kid'].includes(x.k)) return null;
  // 아이 정보: 번호, 이름, 성별(F, M), 기본 수유량
  if (x.k === 'kid') return isKid(x.i) ? { k: 'kid', at, i: x.i, ...cleanName(x.name) && { name: cleanName(x.name) }, ...['F', 'M'].includes(x.sex) && { sex: x.sex }, ...isAmount(x.ml) && { ml: x.ml } } : null;
  const ev = { k: x.k, at, by: cleanName(x.by) };
  if (isKid(x.c) && x.c > 1) ev.c = x.c;     // 누구의 기록인지. 없으면 첫 번째 아이
  if (x.k === 'feed') {
    if (['breast', 'formula', 'pumped'].includes(x.v)) ev.v = x.v;
    if (ev.v === 'breast' && ['L', 'R', 'LR'].includes(x.side)) ev.side = x.side;
    if (ev.v !== 'breast' && isAmount(x.ml)) ev.ml = x.ml;
  }
  if (x.k === 'diaper') { if (!['pee', 'poo'].includes(x.v)) return null; ev.v = x.v; if (['less', 'more'].includes(x.amt)) ev.amt = x.amt; }
  if (x.k === 'med') { ev.name = cleanMed(x.name); if (!ev.name) return null; }
  if (x.k === 'sleep') { const end = time(x.end); if (end && end >= at) ev.end = end; }
  return ev;
}

export function ago(ms) {
  const m = Math.max(0, Math.floor(ms / MIN));
  if (m < 1) return '방금';
  if (m < 60) return m + '분 전';
  if (m < 1440) return Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + m % 60 + '분' : '') + ' 전';
  return Math.floor(m / 1440) + '일 전';
}
export const span = ms => ms < MIN ? '1분' : ago(ms).replace(/ 전$/, '');
export function clockText(t) {
  const d = new Date(t), h = d.getHours();
  return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0');
}
export const dayStart = t => new Date(t).setHours(0, 0, 0, 0);
export function dayText(t, now) {
  const n = Math.round((dayStart(now) - dayStart(t)) / DAY), d = new Date(t);
  return n === 0 ? '오늘' : n === 1 ? '어제' : (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
}
export const when = (t, now) => (dayStart(t) === dayStart(now) ? '' : dayText(t, now) + ' ') + clockText(t);

export function detail(ev) {
  if (ev.k === 'feed') return [{ breast: '모유', formula: '분유', pumped: '유축' }[ev.v], { L: '왼쪽', R: '오른쪽', LR: '양쪽' }[ev.side], ev.ml && ev.ml + 'ml'].filter(Boolean).join(' ');
  if (ev.k === 'diaper') return { less: '적게', more: '많게' }[ev.amt] ?? '';
  if (ev.k === 'med') return ev.name;
  return ev.end ? span(ev.end - ev.at) + ' 잤어요' : '자는 중';
}
