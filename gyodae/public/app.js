import { DAY, HOUR, MIN, KEEP, randomId, isSecret, openKeys, seal, unseal, clean, isAmount, cleanName, cleanMed, medKey, ago, span, clockText, dayStart, dayText, when, detail } from './lib.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
const KIND = { feed: '수유', diaper: '기저귀', sleep: '잠', med: '약' };
const SLOT = { feed: '수유', pee: '소변', poo: '대변', med: '약', sleep: '잠' };
const slot = e => e.k === 'diaper' ? e.v : e.k;       // 화면에서는 소변과 대변을 따로 센다
const icon = k => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#i-' + k); s.append(u); return s; };
const ORD = ['첫째', '둘째', '셋째', '넷째'];
const WINDOW = 12 * HOUR, STALE = 90000;
const VER = 3;                // 기록의 모양이 바뀌면 worker.js와 함께 올린다. 예전 화면이 받아 둔 사본은 처음부터 다시 받는다

/* ---- 이 휴대폰에 저장 ---- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('gyodae:' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('gyodae:' + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem('gyodae:' + k); } catch {} },
  keys(p) { try { return Object.keys(localStorage).filter(k => k.startsWith('gyodae:' + p)).map(k => k.slice(7)); } catch { return []; } },
};

let B = null;                 // 열려 있는 보드 {secret, token, key, seq, events, out, okAt}
let off = Number(store.get('off')) || 0; // 서버 시계와의 차이. 두 휴대폰 시계가 달라도 같은 시각을 보게 한다
let me = store.get('me') ?? '';
let busy = null, gone = false, days = 2, touched = Date.now(), timer;
let netFail = 0;              // 맞추지 못한 까닭: 1은 연결 실패, 그보다 크면 서버가 준 상태 번호
let sendFail = 0;             // 받기는 했는데 보내지 못한 까닭
let unsaved = false;          // 저장 공간이 없어 화면에만 있는 기록이 있다
let stale = false;            // 서버가 이 화면보다 새 버전이다
const now = () => Date.now() + off;

const saveBoard = () => store.set('b:' + B.secret, { v: VER, seq: B.seq, okAt: B.okAt, used: [...B.used], twice: B.twice, events: [...B.events] });
const outKey = id => 'o:' + B.secret + ':' + id;
const forget = secret => { store.del('b:' + secret); store.del('x:' + secret); store.keys('o:' + secret + ':').forEach(store.del); if (store.get('last') === secret) store.del('last'); };
// 아직 보내지 못한 변경. 지운 것은 정확히 null일 때만이고, 못 읽는 값은 건드리지 않는다
const pending = secret => store.keys('o:' + secret + ':').flatMap(k => {
  const id = k.split(':').pop(), x = store.get(k); if (!isSecret(id) || x?.ev === undefined) return [];
  const ev = x.ev && clean(x.ev); return x.ev === null || ev ? [[id, ev]] : [];
});

async function load(secret) {
  const s = store.get('b:' + secret) ?? {}, keys = await openKeys(secret), okAt = Number(s.okAt) || 0;
  B = { secret, ...keys, seq: 0, okAt: 0, used: new Set(), twice: [], events: new Map(), out: new Map() }; unsaved = false;
  // 한 달 가까이 안 연 휴대폰은 그사이 지운 소식을 받을 수 없으므로 사본을 쓰지 않는다
  if (Array.isArray(s.events) && Date.now() - okAt < 29 * DAY) {
    if (s.v === VER) { B.seq = Number.isSafeInteger(s.seq) ? s.seq : 0; B.okAt = okAt; }
    for (const x of s.events) { const ev = Array.isArray(x) && clean(x[1]); if (ev) B.events.set(x[0], ev); }
    if (Array.isArray(s.used)) s.used.forEach(i => B.used.add(i));
    if (Array.isArray(s.twice)) B.twice = s.twice.filter(Array.isArray);
  }
  for (const [id, ev] of pending(secret)) { B.out.set(id, { ev }); ev ? B.events.set(id, ev) : B.events.delete(id); }
}

/* ---- 서버와 맞추기 ---- */
const limit = ms => { if (AbortSignal.timeout) return AbortSignal.timeout(ms); const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
async function call(method, path, token, body) {
  const sent = Date.now();
  const r = await fetch('/api/' + path, { method, headers: { authorization: 'Bearer ' + token, ...body && { 'content-type': 'application/json' } }, body: body && JSON.stringify(body), signal: limit(10000), cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(j.error || 'http'), { status: r.status });
  if (!Number.isFinite(j.now)) throw Error('http');      // 우리 서버의 답이 아니면 저장된 것으로 보지 않는다
  const diff = j.now - (sent + Date.now()) / 2, was = off;
  off = Math.abs(diff) < 30000 ? 0 : Math.round(diff); if (off !== was) store.set('off', off);
  if (j.v > VER) stale = true;
  return j;
}
async function pushItems(b, entries) {
  for (let i = 0; i < entries.length; i += 200) {
    const items = await Promise.all(entries.slice(i, i + 200).map(async ([id, ev]) => ({ id, at: ev?.at ?? now(), data: ev && await seal(b.key, id, ev) })));
    await call('POST', 'events', b.token, { items });
  }
}
// 새로 온 기록을 돌려준다
async function pull(b) {
  // 다른 보드의 기록을 옮겨 왔다면, 여기서 이미 지운 것이 섞이지 않게 한 번 처음부터 받는다
  const all = b.full; b.full = false;
  const r = await call('GET', 'events?since=' + (all ? 0 : b.seq), b.token).catch(e => { b.full = all; throw e; }), fresh = [];
  for (const { id, data } of r.events) {
    if (!data) {                           // 지운 기록은 되살릴 수 없으니 여기서 고친 것도 버린다
      if (b.sent?.has(id)) b.lost = true;
      b.out.delete(id); store.del('o:' + b.secret + ':' + id); b.events.delete(id); b.dels?.push(id); continue;
    }
    if (b.out.has(id)) continue;
    const ev = await unseal(b.key, id, data);
    if (!ev) { b.odd = true; continue; }
    if (b.out.has(id)) continue;           // 푸는 동안 여기서 고쳤다면 내 것이 나중이다
    if (ev.k !== 'kid' && !b.events.has(id)) fresh.push([id, ev]);
    b.events.set(id, ev);
  }
  b.seq = r.seq;
  return fresh;
}
async function send(b) {
  b.sent = new Set();                      // 이번에 보낸 수정. 바로 뒤에 지워졌다고 오면 고친 사람에게 알린다
  while (b.out.size) {
    const batch = [...b.out].slice(0, 200);
    await pushItems(b, batch.map(([id, o]) => [id, o.ev]));
    for (const [id, o] of batch) o.ev && o.ev.k !== 'kid' ? b.sent.add(id) : b.sent.delete(id);
    for (const [id, o] of batch) if (b.out.get(id) === o) {
      b.out.delete(id); const k = 'o:' + b.secret + ':' + id;
      if (JSON.stringify(store.get(k)) === JSON.stringify(o)) store.del(k);   // 다른 탭이 그사이 고친 것은 남긴다
    }
  }
}
function sync() {
  if (!B || gone) return Promise.resolve(false);
  if (busy) return busy;
  busy = (async () => {
    const b = B;
    try {
      let unsent = 0;
      // 보내지 못해도 상대방 기록은 받는다
      try { await send(b); } catch (e) { if (!e.status || e.message === 'no_board') throw e; unsent = e.status; }
      const first = !b.okAt, fresh = await pull(b);
      b.okAt = Date.now();
      for (const [id, e] of b.events) if (e.k !== 'kid' && e.at <= now() - KEEP && !b.out.has(id)) b.events.delete(id);
      if (b === B) {
        netFail = 0; sendFail = unsent; if (!b.out.size) unsaved = false;
        if (!b.main) { b.main = true; store.set('last', b.secret); }   // 끊긴 링크를 열었다고 쓰던 보드를 잊지 않게, 열린 것을 확인한 뒤 기억한다
        if (!first) { flash(fresh); findTwice(b, fresh); }
        saveBoard();
      }
      return true;
    } catch (e) {
      if (b === B) {
        netFail = e.status ?? 1;
        if (e.message === 'no_board') { gone = true; store.set('g:' + b.secret, 1); hush(); for (const d of document.querySelectorAll('#edit[open],#meds[open],#kids[open],#amount[open],#ask[open],#send[open]')) d.close(); }
      }
      return false;
    } finally {
      busy = null;
      if (b === B) { paint(); if (b.lost && !Q) { b.lost = false; say('상대방이 지운 기록이라 고친 내용은 저장하지 않았어요.'); } }
    }
  })();
  paintState();
  return busy;
}
// 이미 맞추는 중이라면 끝난 뒤 한 번 더 맞춘다
const resync = () => busy ? busy.then(sync) : sync();
function flash(fresh) {
  for (const [, e] of fresh) {
    const r = e.by !== me && document.querySelector(isAll() ? `[data-f=${slot(e)}-${kidOf(e)}]` : target().includes(kidOf(e)) ? '#' + slot(e) : null);
    if (r) { r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); }
  }
}
// 서로 모르고 같은 약을 기록했다면 받은 뒤에라도 알린다
function findTwice(b, fresh) {
  for (const [id, e] of fresh) {
    if (e.k !== 'med') continue;
    const other = [...b.events].find(([i, x]) => !fresh.some(f => f[0] === i) && isSameMed(x, e) && Math.abs(x.at - e.at) < HOUR);
    if (other) b.twice = [...b.twice.slice(-9), [other[0], id]];
  }
}
const isSameMed = (a, b) => a?.k === 'med' && b?.k === 'med' && medKey(a.name) === medKey(b.name) && kidOf(a) === kidOf(b);

/* 이전 보드 뒷정리 */
// 이전 링크를 끊는다. 마지막으로 받은 뒤 상대방이 남긴 것이 있으면 새 보드로 먼저 옮긴다
async function cut(secret, x = store.get('x:' + secret)) {
  const b = B, o = { secret, ...await openKeys(secret), seq: x.seq, events: new Map(), out: new Map(), dels: [] };
  for (let n = 0; n < 3 && b === B; n++) {
    try {
      const r = await call('DELETE', 'board?seq=' + o.seq, o.token); store.set('g:' + secret, 1);
      if (b === B) bring(pending(secret));      // 다른 탭이 보내지 못한 채 남긴 것
      forget(secret); if (b === B) paintState();
      return r.gone ? 'gone' : 'cut';
    } catch (e) { if (e.status !== 409) return ''; }
    try { await pull(o); } catch { return ''; }
    if (b !== B) return '';
    bring([...o.events, ...o.dels.filter(id => b.events.has(id)).map(id => [id, null])]);
    o.events.clear(); o.dels = []; if (store.get('x:' + secret)) store.set('x:' + secret, { ...x, seq: o.seq });
  }
  return '';
}
const refused = new Set();    // 옮기지 않겠다고 한 보드. 다시 열 때까지는 묻지 않는다
let settling = false;
async function settle() {
  if (settling || moving || !B || gone || netFail) return;
  settling = true; const b = B;
  try {
    for (const k of store.keys('x:')) if (b === B && store.get(k)?.to === b.secret) await cut(k.slice(2));
    // 다른 보드에서 보내지 못한 채 남은 것: 그 보드가 살아 있으면 보내고, 끊겼으면 옮길지 묻는다
    for (const s of new Set(store.keys('o:').map(k => k.split(':')[1]))) {
      const list = pending(s); if (b !== B) return; if (s === b.secret || !isSecret(s) || !list.length || refused.has(s) || store.get('x:' + s)) continue;
      const drop = () => list.forEach(([id]) => store.del('o:' + s + ':' + id));
      try { await pushItems(await openKeys(s), list); drop(); } catch (e) {
        if (e.message !== 'no_board' || b !== B) continue;
        if (confirm(`링크가 끊긴 이전 보드에서 보내지 못한 기록이나 수정이 ${list.length}건 있어요. 지금 보드로 옮길까요?\n\n다른 집 보드의 기록이라면 취소를 누르세요.`)) { bring(list); drop(); }
        else if (list.some(([, ev]) => ev && ev.at > now() - KEEP)) refused.add(s); else drop();
      }
    }
    // 끊긴 보드의 사본은 다 옮긴 뒤 지운다
    for (const k of store.keys('g:')) { const s = k.slice(2); if (s !== B?.secret && !pending(s).length) store.del('b:' + s); }
  } finally { settling = false; }
  if (b === B && !gone && !netFail && !moving && !document.querySelector('dialog[open]') && !$('toast').classList.contains('on')) goNew(b.secret, true);
}
function plan() {
  clearTimeout(timer);
  if (document.hidden || !B || gone) return;
  if (isFresh()) tidy();
  timer = setTimeout(async () => { await sync(); settle(); plan(); }, Date.now() - touched > 10 * MIN ? 60000 : 10000);
}
const wake = () => {
  if (document.hidden || !B) return clearTimeout(timer);
  if ((stale || B.odd) && !unsaved && !netFail && !moving && navigator.onLine && !document.querySelector('dialog[open]')) return location.reload();
  paint(); resync().then(plan);
};

const put = (id, ev) => putAll([[id, ev]]);
const bring = list => { if (list.length) { B.full = true; putAll(list); } };   // 이전 보드에서 옮겨 온다
function putAll(list) {
  if (!list.length) return;
  for (const [id, ev] of list) {
    const o = { ev };
    B.out.set(id, o); ev ? B.events.set(id, ev) : B.events.delete(id);
    if (!store.set(outKey(id), o)) unsaved = true;
  }
  saveBoard(); paint(); resync().then(plan);
}

/* ---- 아이 ---- */
let K = [{ i: 1, ids: [] }];             // 이 보드의 아이들. 이름을 넣기 전에는 이름 없는 한 명으로 본다
let view = Number(store.get('view')) || 0; // 보고 있는 아이의 번호. 0이면 모두
const kidOf = e => e.c ?? 1;
const kid = i => K.find(k => k.i === i);
const isLost = e => !kid(kidOf(e));       // 뺀 아이 앞으로 늦게 도착한 기록
const nameOf = i => { const n = K.findIndex(k => k.i === i); return n < 0 ? '' : K[n].name || (K.length > 1 ? ORD[n] : ''); };
const mlOf = i => kid(i)?.ml;
const target = () => K.length > 1 && !kid(view) ? K.map(k => k.i) : [K.length > 1 ? view : K[0].i];
const isAll = () => target().length > 1;
const allText = () => K.length === 2 ? '둘 다' : '모두';
const whoText = is => K.length < 2 ? '' : (is.length === K.length ? allText() : is.map(nameOf).join(', ')) + ' ';
// 두 휴대폰이 동시에 같은 아이를 만들어 겹치면 나중 값으로 합친다
function readKids() {
  const m = new Map();
  for (const [id, e] of [...B.events].filter(([, e]) => e.k === 'kid').sort((a, b) => a[1].at - b[1].at || (a[0] < b[0] ? -1 : 1))) {
    const k = m.get(e.i) ?? { i: e.i, ids: [] };
    k.ids.push(id); if (e.name) k.name = e.name; if (e.sex) k.sex = e.sex; if (e.ml) k.ml = e.ml; m.set(e.i, k);
  }
  for (const i of m.keys()) B.used.add(i);
  K = m.size ? [...m.values()].sort((a, b) => a.i - b.i) : [{ i: 1, ids: [] }];
}
const kidItems = k => [[k.ids.at(-1) ?? randomId(), clean({ k: 'kid', at: now(), i: k.i, name: k.name, sex: k.sex, ml: k.ml })], ...k.ids.slice(0, -1).map(id => [id, null])];
function tidy() {
  // 아이 정보는 계속 필요하므로 30일 자동 삭제에 걸리지 않게 일주일마다 새로 고친다
  const old = [...B.events].filter(([, e]) => e.k === 'kid' && now() - e.at > 7 * 24 * HOUR).map(([id, e]) => [id, { ...e, at: now() }]);
  // 두 사람이 거의 동시에 재우면 잠이 둘 생긴다. 한쪽을 깨웠다면 겹친 잠도 그때 깬 것으로 맞춘다
  const naps = live().filter(([, e]) => e.k === 'sleep').map(x => x[1]);
  const twin = live().filter(([, e]) => e.k === 'sleep' && !e.end).flatMap(([id, e]) => {
    const ends = naps.filter(x => x.end > e.at && Math.abs(x.at - e.at) < 10 * MIN && x.by !== e.by && kidOf(x) === kidOf(e)).map(x => x.end);
    return ends.length ? [[id, { ...e, end: Math.min(...ends) }]] : [];
  });
  putAll([...old, ...twin]);
}
function setView(i) { hush(); view = i; store.set('view', i); paint(); }

/* ---- 그리기 ---- */
const kept = (b = B) => [...b.events].filter(([, e]) => e.k === 'kid' || e.at > now() - KEEP);
const live = () => kept().filter(([, e]) => e.k !== 'kid').sort((a, b) => b[1].at - a[1].at);
const isFresh = () => !netFail && Math.abs(Date.now() - B.okAt) < STALE;
const checkedAt = () => B.okAt ? '마지막 확인은 ' + when(B.okAt, Date.now()) + '이에요. ' : '';

function paintState() {
  const n = B.out.size;
  $('state').textContent = gone ? '끊김' : netFail ? '연결 안 됨' : isFresh() && !n ? '방금 확인' : busy ? '확인하는 중' : n ? '보내는 중' : '확인 필요';
  const w = [gone ? '이 링크는 더 이상 쓸 수 없어요. 보드를 지웠거나 링크를 새로 만들었어요. 상대방에게 새 링크를 받아 여세요.' + (n ? ` 여기서 보내지 못한 기록 ${n}건은 새 링크를 열면 옮길 수 있어요.` : '') + ' 새로 시작하려면 설정에서 ‘보드 지우기’를 누르세요.'
    : netFail ? (netFail === 1 ? '연결이 안 돼요. ' : '지금은 서버와 맞출 수 없어요. ') + checkedAt() + '그 뒤 상대방이 한 기록은 안 보일 수 있어요.' + (n ? ' 여기서 한 기록 ' + n + '건은 연결되면 보낼게요.' : '')
    : sendFail && n ? `여기서 한 기록 ${n}건을 아직 보내지 못해 상대방에게는 안 보여요. ` + (sendFail === 429 ? '오늘 보낼 수 있는 기록 수를 넘었을 수 있어요. 자동으로 다시 보낼게요.' : '자동으로 다시 보낼게요.') : ''];
  if (unsaved && n) w.push('휴대폰에 저장할 공간이 없어요. 다 보낼 때까지 이 화면을 닫지 마세요.');
  for (const pair of B.twice) {
    const two = pair.map(id => B.events.get(id)).sort((a, b) => a?.at - b?.at);
    if (isSameMed(...two) && now() - two[1].at < HOUR) w.push(`${whoText([kidOf(two[0])])}${two[1].name}, ${two.map(e => clockText(e.at) + (e.by ? ' ' + e.by : '')).join(', ')}. 같은 약이 두 번 기록됐어요. 두 번 먹인 건 아닌지 확인하세요.`);
  }
  if (!gone && store.keys('x:').some(k => store.get(k)?.to === B.secret)) w.push('이전 링크를 아직 끊지 못했어요. 연결되면 자동으로 끊을게요.');
  if (stale || B.odd) w.push('새 버전이 나왔어요. 이 화면을 닫았다가 다시 열어주세요.');
  const text = w.filter(Boolean).join('\n');
  if ($('warn').textContent !== text) $('warn').textContent = text;
  $('warn').hidden = !text;
}
// 내용이 같으면 다시 그리지 않는다. 누르고 있는 버튼이 바뀌면 누름이 사라진다
function fill(box, nodes, key) {
  const next = el('div', {}, ...nodes); if (box.key === key && box.innerHTML === next.innerHTML) return false;
  box.key = key; box.replaceChildren(...next.childNodes); return true;
}
const bigText = s => s.split(/(\d+|방금)/).filter(Boolean).map(p => /^(\d+|방금)$/.test(p) ? el('b', {}, p) : p);
// 서버를 한 번도 확인하지 못했다면 기록이 없다고 말하지 않는다
const nothing = () => B.okAt ? '아직 없어요' : netFail || gone ? '확인 못 했어요' : '확인하는 중';
function setAgo(row, s, none) {
  const a = row.querySelector('.ago');
  if (a.dataset.s !== s) { a.dataset.s = s; a.classList.toggle('none', none); a.replaceChildren(...bigText(s)); }
}
function paintRow(row, k, last, t, full) {
  row.disabled = !last; row.dataset.id = last?.[0] ?? ''; const e = last?.[1];
  setAgo(row, e ? ago(t - e.at) : nothing(), !e);
  row.querySelector('.meta').textContent = !e ? '' : full ? [detail(e), when(e.at, t), e.by].filter(Boolean).join(', ') : k === 'feed' ? [when(e.at, t), detail(e)].filter(Boolean).join(', ') : detail(e);
}
function paintSleep(row, last, t, i) {
  const e = last?.[1], open = !!e && !e.end, n = nameOf(i);
  row.classList.toggle('night', open); row.dataset.sex = kid(i)?.sex ?? '';
  row.querySelector('.name').replaceChildren(...n ? [el('b', {}, n), ' '] : [], el('span', {}, !e ? '잠' : open ? '자는 중' : '깨어 있어요'));
  setAgo(row, e ? span(t - (e.end ?? e.at)) + '째' : nothing(), !e);
  const m = row.querySelector('.meta'); if (m) m.textContent = !e ? '' : [when(e.end ?? e.at, t) + (open ? '부터' : '에 깸'), open ? e.by : detail(e)].filter(Boolean).join(', ');
  return open;
}
// 아이가 둘 이상일 때만 쓰는 부분: 버튼 위의 아이 고르기, 나란히 보기
let kidSig = '';
function buildKids() {
  const multi = K.length > 1, sig = JSON.stringify(K.map(k => [k.i, nameOf(k.i)]));
  document.body.classList.toggle('multi', multi); $('kidbar').hidden = !multi;
  if (sig !== kidSig) {
    kidSig = sig;
    const btn = (i, text) => { const b = el('button', { type: 'button', onclick: () => setView(i) }, el('span', {}, text)); b.dataset.view = i; return b; };
    $('kidbar').replaceChildren(...multi ? [...K.map(k => btn(k.i, nameOf(k.i))), btn(0, allText())] : []);
    $('cards').replaceChildren(...multi ? K.map(k => {
      const c = el('button', { type: 'button', className: 'card', onclick: () => setView(k.i) }, ...[...$('sleep').querySelectorAll('svg')].map(s => s.cloneNode(true)), el('span', { className: 'name' }), el('span', { className: 'ago' }));
      c.dataset.f = 'sleep-' + k.i; return c;
    }) : []);
    $('all').replaceChildren(...multi ? [el('h2', { className: 'sr' }, '아이마다 마지막 기록'), ...['feed', 'pee', 'poo', 'med'].map(s => el('div', { className: 'group k-' + s }, el('div', { className: 'kind' }, icon(s), SLOT[s]), el('div', {}, ...K.map(k => {
      const b = el('button', { type: 'button', className: 'one' }, el('b', {}, nameOf(k.i)), el('span', { className: 'meta' }), el('span', { className: 'ago' }));
      b.dataset.f = s + '-' + k.i; return b;
    }))))] : []);
  }
  const all = isAll(), on = all ? 0 : view;
  for (const b of $('kidbar').children) b.ariaPressed = String(Number(b.dataset.view) === on);
  $('sleep').hidden = $('last').hidden = $('chart').hidden = all; $('cards').hidden = $('all').hidden = !all;
}
function paintLanes(list, t) {
  const x = n => Math.max(0, Math.min(100, (n - (t - WINDOW)) / WINDOW * 100));
  for (const l of document.querySelectorAll('[data-lane]')) {
    l.lastElementChild.replaceChildren(...list.filter(([, e]) => e.k === l.dataset.lane && (e.k === 'sleep' ? e.end ?? t : e.at) > t - WINDOW).map(([, e]) => {
      const i = el('i', { className: 'k-' + slot(e) });
      i.style.left = x(e.at) + '%'; if (e.k === 'sleep') i.style.width = x(e.end ?? t) - x(e.at) + '%';
      return i;
    }));
  }
}
function paintAxis(t) {
  const d = new Date(t); d.setMinutes(0, 0, 0); d.setHours(Math.floor(d.getHours() / 3) * 3);
  const out = [];
  for (let n = +d; n > t - WINDOW; n -= 3 * HOUR) {
    const p = (n - t + WINDOW) / WINDOW * 100; if (p < 6 || p > 84) continue;
    const h = new Date(n).getHours(), s = el('span', {}, h === 0 ? '자정' : h === 12 ? '정오' : (h < 12 ? '오전 ' : '오후 ') + h % 12 + '시');
    s.style.left = p + '%'; out.unshift(s);
  }
  $('axis').replaceChildren(...out, el('span', {}, '지금'));
}
// 하루 요약: 아이마다 한 줄. 먹은 양은 ml로 적은 수유만 더한다
function sums(xs) {
  const sum = ys => {
    const n = f => ys.filter(([, e]) => f(e)).length, ml = ys.reduce((a, [, e]) => a + (e.ml ?? 0), 0);
    return [['수유', n(e => e.k === 'feed'), ml], ['소변', n(e => e.v === 'pee')], ['대변', n(e => e.v === 'poo')], ['약', n(e => e.k === 'med')]].filter(q => q[1]).map(q => q[0] + ' ' + q[1] + '번' + (q[2] ? ' ' + q[2] + 'ml' : '')).join(', ');
  };
  return target().map(i => [i, sum(xs.filter(([, e]) => kidOf(e) === i))]).filter(q => q[1]).map(([i, q]) => isAll() ? nameOf(i) + ' ' + q : q);
}
function paintYday(list, t) {
  const y = dayStart(dayStart(t) - 1), xs = list.filter(([, e]) => dayStart(e.at) === y);
  $('yday').hidden = !xs.length;
  fill($('yday').lastElementChild, sums(xs).map(s => el('span', {}, s)), 'yday');
}
$('yday').onclick = () => { const h = $('days').querySelector(`[data-day="${dayStart(dayStart(now()) - 1)}"]`); h?.scrollIntoView(); h?.focus({ preventScroll: true }); };
let logSig = '';
function paintLog(list, t) {
  const groups = new Map();
  for (const x of list) { const d = dayStart(x[1].at); groups.has(d) ? groups.get(d).push(x) : groups.set(d, [x]); }
  const shown = [...groups].slice(0, days), sig = JSON.stringify([dayStart(t), nothing(), isAll(), kidSig, shown]);
  $('more').hidden = groups.size <= days;
  if (sig === logSig) return;
  logSig = sig;
  const focus = document.activeElement?.dataset?.id;
  $('days').replaceChildren(...shown.length ? shown.flatMap(([d, xs]) => {
    const h = el('h3', { tabIndex: -1 }, dayText(d, t)); h.dataset.day = d;
    return [h, ...sums(xs).map(s => el('p', { className: 'sum' }, s)), el('ul', {}, ...xs.map(([id, e]) => {
      const info = detail(e), b = el('button', { type: 'button', className: 'k-' + slot(e) }, icon(slot(e)), el('span', {}, isLost(e) || isAll() ? el('b', { className: 'kid' }, isLost(e) ? '뺀 아이' : nameOf(kidOf(e))) : null, SLOT[slot(e)] + (info ? ' ' + info : '')), el('time', {}, clockText(e.at)), el('small', {}, e.by));
      b.dataset.id = id; return el('li', {}, b);
    }))].filter(Boolean);
  }) : [el('p', { className: 'empty' }, !B.okAt ? nothing() : '아래 버튼을 누르면 여기에 쌓여요. 쌓인 기록을 누르면 고치거나 지울 수 있어요.')]);
  if (focus) $('days').querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}
function paint() {
  if (!B) return;
  readKids(); buildKids();
  const t = now(), every = live(), list = every.filter(([, e]) => target().includes(kidOf(e))), last = (k, i) => list.find(([, e]) => slot(e) === k && kidOf(e) === i);
  const open = target().map(i => {
    if (!isAll()) for (const k of ['feed', 'pee', 'poo', 'med']) paintRow($(k), k, last(k, i), t, true);
    else for (const k of ['feed', 'pee', 'poo', 'med']) paintRow(document.querySelector(`[data-f=${k}-${i}]`), k, last(k, i), t);
    const s = last('sleep', i); if (!isAll()) { $('sleep').disabled = !s; $('sleep').dataset.id = s?.[0] ?? ''; }
    return paintSleep(isAll() ? document.querySelector(`[data-f=sleep-${i}]`) : $('sleep'), s, t, i);
  });
  const night = open.every(Boolean), sky = isAll() ? ['#f7faf7', '#0e1613'] : night ? ['#d3dbf6', '#1c2342'] : ['#fbeecb', '#2b2a1c'];
  $('top').classList.toggle('night', night); $('top').classList.toggle('plainsky', isAll());
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => { m.content = sky[i]; });
  const z = document.querySelector('[data-add=sleep]'), whose = target().join();
  if (z.dataset.on !== String(night)) { if (z.dataset.whose === whose) flipped = performance.now(); z.dataset.on = night; }
  z.dataset.whose = whose;
  z.querySelector('span').textContent = night ? '잠 끝' : '잠 시작'; z.querySelector('use').setAttribute('href', night ? '#i-wake' : '#i-sleep');
  if (!isAll()) { paintLanes(list, t); paintAxis(t); }
  paintYday(list, t); paintLog(every.filter(x => list.includes(x) || isLost(x[1])), t); paintState();
  $('invite').hidden = gone || !B.okAt || !!store.get('quiet') || every.some(([, e]) => e.by !== me);
  $('naming').hidden = gone || !B.okAt || !$('invite').hidden || !!store.get('noname') || K.length > 1 || !!K[0].name;
  // 아이가 몇 명인지 서버에서 한 번은 받아야 엉뚱한 아이에게 기록하지 않는다
  for (const b of document.querySelectorAll('[data-add]')) b.disabled = gone || !B.okAt;
  if ($('meds').open) paintMeds();
  if (Q) paintQuick();
}

/* ---- 기록하기 ---- */
let toastUndo = null, toastTimer;
let Q = null;                 // 방금 한 기록들과, 눌러서 바꿀 시각의 기준 {ids, msg, field, t0}
function say(msg, ids = [], undo = null, field = 'at') {
  toastUndo = undo; Q = ids.length ? { ids, msg, field, t0: B.events.get(ids[0])[field], def: [] } : null;
  $('undo').hidden = !undo; $('detail').hidden = $('opts').hidden = !Q;
  Q ? paintQuick() : $('toast').firstElementChild.textContent = msg;
  $('toast').classList.add('on'); rest();
}
const rest = () => { clearTimeout(toastTimer); toastTimer = setTimeout(() => $('ask').open || $('toast').querySelector(':focus-visible') ? rest() : hush(), Q ? 20000 : 6000); };
const hush = () => { Q = null; $('toast').classList.remove('on'); };
const recent = () => Q.ids.map(id => [id, B.events.get(id)]).filter(x => x[1]);
const bottle = e => e.v === 'formula' || e.v === 'pumped';
// 지금 기록한 수유 바로 앞의 수유. 시각을 앞당기면 그 시각보다 앞선 것을 찾는다
function prevFeed(e) {
  const p = live().find(([id, x]) => x.k === 'feed' && kidOf(x) === kidOf(e) && !Q.ids.includes(id) && x.at <= e.at)?.[1];
  const who = K.length > 1 ? nameOf(kidOf(e)) + ' ' : '';
  return el('p', { className: 'prev' }, who + '직전 수유 ', ...p ? [el('b', {}, [when(p.at, now()), detail(p)].filter(Boolean).join(', ')), (p.v === 'breast' || p.ml ? '' : ', 양은 안 적었어요') + ', ' + span(e.at - p.at) + ' 전'] : ['기록이 없어요']);
}
// 기록한 자리에서 한 번 더 눌러 누구인지, 종류, 양, 시각을 덧붙인다. 저장 버튼은 없다
function paintQuick() {
  const evs = recent().map(x => x[1]), e = evs[0], f = $('toast').contains(document.activeElement) && document.activeElement.dataset.q;
  if (!e) return hush();
  const kids = evs.map(kidOf), title = whoText([...new Set(kids)]) + (typeof Q.msg === 'function' ? Q.msg(evs) : Q.msg), p = $('toast').firstElementChild;
  if (p.textContent !== title) p.textContent = title;
  const each = f => evs.every(f), change = to => { rest(); putAll(recent().map(([id, x]) => [id, clean({ ...x, ...to(x) })])); };
  const line = (name, xs) => el('div', { className: 'pick', role: 'group', ariaLabel: name }, ...xs.map(([label, on, act, off]) => {
    const b = el('button', { type: 'button', disabled: !!off, ariaPressed: String(on), onclick: () => typeof act === 'function' ? change(act) : setWho(act) }, label); b.dataset.q = name + label; return b;
  }));
  const out = e.k === 'feed' ? evs.map(prevFeed) : [];
  if (K.length > 1 && (e.k === 'feed' || e.k === 'diaper')) out.push(el('p', { className: 'cap' }, '누구 기록인가요?'), line('누구', [...K.map(k => [nameOf(k.i), kids.length === 1 && kids[0] === k.i, [k.i]]), [allText(), kids.length === K.length, K.map(k => k.i)]]));
  if (e.k === 'feed') {
    const side = (v, s) => [each(x => x.side === s), () => ({ v, side: s })], jar = v => [each(x => x.v === v), x => ({ v, ml: x.ml ?? mlOf(kidOf(x)) })];
    out.push(line('종류', [['모유 왼쪽', ...side('breast', 'L')], ['모유 오른쪽', ...side('breast', 'R')], ['분유', ...jar('formula')], ['유축', ...jar('pumped')]]));
    if (each(bottle)) {
      const d = K.length > 1 ? kids.filter(mlOf).map(i => nameOf(i) + ' ' + mlOf(i)).join(', ') : mlOf(kids[0]);
      out.push(el('p', { className: 'cap' }, '수유량 ml' + (d ? ', 기본 ' + d : '')), amounts(each(x => x.ml === e.ml) ? e.ml : undefined, ml => { Q.picked = ml; change(() => ({ ml })); choseMl(ml, recent().map(x => kidOf(x[1]))); }, evs.length === 1 && (() => $('detail').click())));
    }
  }
  if (e.k === 'diaper') out.push(line('양, 안 골라도 돼요', [['적게', 'less'], ['많게', 'more']].map(([t, v]) => { const on = each(x => x.amt === v); return [t, on, () => ({ amt: on ? undefined : v })]; })));
  out.push(line('시각', [0, 5, 10, 15, 30].map(n => { const at = Q.t0 - n * MIN; return [n ? n + '분 전' : '지금', each(x => x[Q.field] === at), () => ({ [Q.field]: at }), Q.field === 'end' && !each(x => at >= x.at)]; })));
  $('detail').hidden = evs.length > 1;
  if (fill($('opts'), out, Q) && f) $('opts').querySelector(`[data-q="${CSS.escape(f)}"]`)?.focus();
}
// 다른 아이로 바꾸거나 모두에게 넣는다. 기본 양이 저절로 들어갔다면 그 아이의 기본 양으로, 직접 고른 양은 그대로 둔다
function setWho(to) {
  rest();
  const evs = recent(), base = evs[0][1], have = evs.map(([, e]) => kidOf(e)), free = evs.filter(([, e]) => !to.includes(kidOf(e))), out = [];
  const auto = bottle(base) && (!base.ml || base.ml !== Q.picked) && base.ml === mlOf(kidOf(base));
  for (const c of to.filter(c => !have.includes(c))) {
    const id = free.shift()?.[0] ?? randomId();
    out.push([id, clean({ ...base, c, ml: auto ? mlOf(c) : base.ml })]); if (!Q.ids.includes(id)) Q.ids.push(id);
  }
  for (const [id] of free) { out.push([id, null]); Q.ids.splice(Q.ids.indexOf(id), 1); }
  putAll(out);
  if (!Q?.picked || base.ml !== Q.picked) return;
  // 처음 고른 양이 기본이 되는 것도 바꾼 아이를 따라간다
  const wrong = Q.def.filter(i => kid(i) && !to.includes(i)); if (wrong.length) setMl(wrong, undefined);
  Q.def = Q.def.filter(i => to.includes(i)); setFirstMl(Q.picked, to);
}
/* 기본 수유량: 아이마다 따로, 두 휴대폰이 같은 값을 쓴다 */
const setMl = (is, ml) => putAll(is.flatMap(i => kidItems({ ...kid(i), ml })));
function amounts(cur, pick, other) {
  const btn = (label, on, onclick) => { const b = el('button', { type: 'button', ariaPressed: String(on), onclick }, label); b.dataset.q = 'ml' + label; return b; };
  const all = Array.from({ length: 17 }, (_, i) => 40 + i * 10), odd = cur && !all.includes(cur);
  return el('div', { className: 'pick grid', role: 'group', ariaLabel: '수유량 ml' }, ...all.map(n => btn(String(n), n === cur, () => pick(n))), ...other ? [btn(odd ? String(cur) : '직접', !!odd, other)] : []);
}
function setFirstMl(ml, to) {
  const none = to.filter(i => !mlOf(i)); if (none.length) setMl(none, ml);
  if (Q) {
    Q.def.push(...none);
    Q.msg = evs => {
      const now = Q.def.filter(i => mlOf(i) === ml);
      return now.length === evs.length ? '다음부터 ' + ml + 'ml로 기록할게요' : '수유 ' + ml + 'ml를 기록했어요' + (now.length ? '. ' + whoText(now) + '다음부터 ' + ml + 'ml' : '');
    };
    paintQuick();
  } else if (none.length) $('toast').firstElementChild.textContent = whoText(none) + '다음부터 ' + ml + 'ml로 기록할게요';
}
function choseMl(ml, to) {
  const other = to.filter(i => mlOf(i) && mlOf(i) !== ml);
  setFirstMl(ml, to);
  if (!other.length || store.get('noask')) return;
  $('ask-h').textContent = `기본 수유량은 ${other.map(i => (K.length > 1 ? nameOf(i) + ' ' : '') + mlOf(i) + 'ml').join(', ')}예요. ${ml}ml로 바꿀까요?`;
  $('ask-yes').textContent = `기본을 ${ml}ml로 바꾸기`; $('ask-no').textContent = `이번만 ${ml}ml`;
  $('noask').checked = false; $('ask').dataset.ml = ml; $('ask').dataset.to = other.join(); $('ask').showModal();
}
$('ask').querySelector('form').onsubmit = e => { e.preventDefault(); const d = $('ask').dataset; setMl(d.to.split(',').map(Number).filter(kid), Number(d.ml)); $('ask').close(); };
$('ask').onclose = () => { if ($('noask').checked) store.set('noask', 1); if (Q) rest(); };
const paintMl = () => {
  const some = K.some(k => k.ml);
  $('nowml').textContent = !some ? '아직 없어요. 처음 고른 양이 기본이 돼요' : (K.length > 1 ? K.map(k => nameOf(k.i) + ' ' + (k.ml ? k.ml + 'ml' : '아직 없음')).join(', ') : `지금은 ${K[0].ml}ml`) + (store.get('noask') ? ', 달라도 묻지 않아요' : ', 다르면 물어봐요');
};
let defs = new Map(), defWas = new Map(), defKid = 1;       // 저장하기 전까지 아이마다 고른 기본 양
function paintDef() {
  const go = n => { $('defml').value = n; keepDef(); paintDef(); $('defgrid').querySelector(`[data-q="ml${n}"]`).focus(); };
  $('defgrid').replaceChildren(amounts(Number($('defml').value), go));
  $('defwho').hidden = K.length < 2;
  $('defwho').replaceChildren(...K.map(k => { const b = el('button', { type: 'button', ariaPressed: String(k.i === defKid), onclick() { if (!keepDef(true)) return; showDef(k.i); $('defwho').querySelector('[aria-pressed=true]').focus(); } }, nameOf(k.i)); return b; }));
}
const showDef = i => { defKid = i; $('defml').value = defs.get(i) ?? ''; $('defml').setCustomValidity(''); paintDef(); };
function keepDef(tell) {
  const s = $('defml').value.trim(), ml = s ? Number(s) : undefined, ok = !s || isAmount(ml);
  $('defml').setCustomValidity(ok || !tell ? '' : '1에서 500 사이 숫자로 넣어주세요.');
  if (ok) defs.set(defKid, ml); else if (tell) $('defml').reportValidity();
  return ok;
}
$('defml').oninput = () => { keepDef(); paintDef(); };
$('setml').onclick = () => { $('settings').close(); if (cutOff()) return; defs = new Map(K.map(k => [k.i, k.ml])); defWas = new Map(defs); $('askon').checked = !store.get('noask'); showDef(target()[0]); $('amount').showModal(); };
$('amount').querySelector('form').onsubmit = e => {
  e.preventDefault(); if (!keepDef(true)) return;
  $('askon').checked ? store.del('noask') : store.set('noask', 1);
  putAll([...defs].filter(([i, ml]) => kid(i) && ml !== defWas.get(i) && ml !== mlOf(i)).flatMap(([i, ml]) => kidItems({ ...kid(i), ml })));
  $('amount').close();
  const ml = K[0].ml; say(K.length > 1 ? '기본 수유량을 저장했어요' : ml ? `기본 수유량을 ${ml}ml로 정했어요` : '기본 수유량을 없앴어요');
};
const cutOff = () => gone && (say('끊긴 보드라 바꿀 수 없어요. 새 링크를 받아 여세요.'), true);
function add(evs, msg) {
  const at = now(), list = evs.map(ev => [randomId(), clean({ at, by: me, ...ev })]), ids = list.map(x => x[0]);
  putAll(list);
  say(msg, ids, () => putAll(ids.map(id => [id, null])));   // ids는 누구인지를 바꾸면 함께 바뀐다
}
let flipped = -1e9, pressed = { a: '', t: -1e9 };
function toggleSleep() {
  if (performance.now() - flipped < 1000) return say('방금 상대방 기록이 들어와 버튼이 바뀌었어요. 확인하고 다시 눌러주세요.');
  const open = live().filter(([, e]) => e.k === 'sleep' && !e.end && target().includes(kidOf(e)));
  const awake = target().filter(i => !open.some(([, e]) => kidOf(e) === i));
  if (awake.length) { add(awake.map(c => ({ k: 'sleep', c })), '잠든 시각을 기록했어요'); flipped = -1e9; return; }   // 내가 눌러 바뀐 것은 상대방 기록이 아니다
  const t = now();
  putAll(open.map(([id, e]) => [id, { ...e, end: Math.max(t, e.at) }])); flipped = -1e9;
  say('깬 시각을 기록했어요', open.map(x => x[0]), () => putAll(open.filter(([id]) => B.events.has(id))), 'end');
}
document.addEventListener('click', e => {
  touched = Date.now();
  const b = e.target.closest('button'); if (!b) return;
  if ('close' in b.dataset) return b.closest('dialog').close();
  const a = b.dataset.add, t = performance.now();
  // 손이 떨려 두 번 눌려도 한 번만 기록한다
  if (a && a === pressed.a && t - pressed.t < (a === 'sleep' ? 1000 : 700)) return;
  pressed = { a, t };
  // 먹이는 방식은 지난번 것을, 양은 정해 둔 기본을 넣어 한 번만 눌러도 끝나게 한다
  if (a === 'feed') add(target().map(c => {
    const v = live().find(([, x]) => x.k === 'feed' && kidOf(x) === c)?.[1].v;
    return { k: 'feed', c, v, ml: bottle({ v }) ? mlOf(c) : undefined };
  }), evs => '수유' + (evs[0].ml && evs.every(x => x.ml === evs[0].ml) ? ' ' + evs[0].ml + 'ml' : '') + '를 기록했어요');
  if (a === 'pee' || a === 'poo') add(target().map(c => ({ k: 'diaper', c, v: a })), (a === 'pee' ? '소변' : '대변') + '을 기록했어요');
  if (a === 'sleep') toggleSleep();
  if (a === 'med') openMeds();
  if (b.dataset.id) openEdit(b.dataset.id);
  if (b.classList.contains('share')) share();
});
$('undo').onclick = () => { const f = toastUndo; toastUndo = null; hush(); f?.(); };
$('detail').onclick = () => { const id = Q?.ids[0]; hush(); openEdit(id); };
$('hush').onclick = hush;
$('more').onclick = () => { days += 5; paint(); };
$('later').onclick = () => { store.set('quiet', 1); paint(); $('menu').focus(); };

/* 약: 먹이기 전에 상대방의 기록부터 확인한다 */
let medTo = [];               // 약을 먹인 아이. 모두 보는 중이면 비워 두고 꼭 고르게 한다
let medMulti = false, medTurn = 0, medMoved = 0;
function openMeds() {
  hush(); medTurn++; medMulti = K.length > 1; medMoved = 0; medBusy(false);
  $('medname').value = ''; medTo = isAll() ? [] : target(); $('medwho').classList.remove('bad'); $('medlist').key = null;
  resync().then(plan); paintMeds(); $('meds').showModal();
}
function medBusy(on) { $('medlist').inert = $('medpick').inert = $('medname').readOnly = $('medgo').disabled = on; $('medgo').textContent = on ? '상대방 기록 확인하는 중' : '먹였어요'; }
function paintMeds() {
  const s = $('medstate'), bad = netFail || gone;
  const m = bad ? '연결이 안 돼서 상대방이 먹인 약이 안 보일 수 있어요. ' + checkedAt() + '먼저 직접 물어보세요.' : busy || !isFresh() ? '상대방 기록을 확인하는 중이에요.' : '보드에 올라온 기록까지 확인했어요. 적지 않은 약은 안 보여요.';
  if (s.textContent !== m) s.textContent = m; s.classList.toggle('bad', !!bad);
  const multi = K.length > 1;
  medTo = !multi ? [K[0].i] : medMulti ? medTo.filter(kid) : [];   // 창을 연 사이 아이가 늘면 누구인지 다시 고르게 한다
  medMulti = multi;
  const all = K.map(k => k.i), on = to => medTo.length === to.length && to.every(i => medTo.includes(i)), fw = document.activeElement?.dataset?.who;
  $('medwho').hidden = !multi;
  if (fill($('medpick'), multi ? [...K.map(k => [nameOf(k.i), [k.i]]), [allText(), all]].map(([text, to]) => {
    const b = el('button', { type: 'button', ariaPressed: String(on(to)), onclick() { medTo = to; $('medwho').classList.remove('bad'); $('medlist').key = null; paintMeds(); } }, text); b.dataset.who = to.join(); return b;
  }) : []) && fw) $('medpick').querySelector(`[data-who="${fw}"]`)?.focus();
  const who = medTo.length ? medTo : all, seen = new Map();
  for (const [, e] of live()) if (e.k === 'med' && who.includes(kidOf(e))) { const k = medKey(e.name), m = seen.get(k) ?? { name: e.name, last: new Map() }; if (!m.last.has(kidOf(e))) m.last.set(kidOf(e), e); seen.set(k, m); }
  // 최근 6가지에, 하루 안에 먹인 약은 모두 보여준다
  const list = [...seen.values()].filter((m, n) => n < 6 || [...m.last.values()].some(e => now() - e.at < DAY)), key = list.map(m => m.name).join('\n') + '|' + medTo;
  const times = m => [...m.last].sort((x, y) => x[0] - y[0]).map(([c, e]) => el('span', {}, (multi ? nameOf(c) + ' ' : '') + ago(now() - e.at) + (e.by ? ', ' + e.by : '')));
  if ($('medlist').key === key) return list.forEach((m, n) => fill($('medlist').children[n].lastElementChild, times(m)));
  if ($('medlist').key) medMoved = performance.now();
  $('medlist').key = key;
  const focus = document.activeElement?.dataset?.med;
  $('medlist').replaceChildren(...list.map(m => { const b = el('button', { type: 'button' }, m.name, el('span', {}, ...times(m))); b.dataset.med = m.name; return b; }));
  if (focus) $('medlist').querySelector(`[data-med="${CSS.escape(focus)}"]`)?.focus();
}
async function giveMed(raw) {
  const name = cleanMed(raw); if (!name) return $('medname').focus();
  const to = medTo.filter(kid);
  if (!to.length) { $('medwho').classList.add('bad'); $('medpick').firstElementChild.focus(); return; }
  // 상대방이 방금 먹였을 수 있으니, 지금 서버의 기록을 받은 다음에 견준다
  const b = B, turn = ++medTurn; medBusy(true);
  const ok = await Promise.race([resync(), new Promise(r => setTimeout(r, 5000, false))]) && !B?.odd && !stale;
  if (b !== B || turn !== medTurn || !$('meds').open) return;
  medBusy(false);
  if (to.join() !== medTo.join()) return paintMeds();      // 기다리는 사이 아이가 늘거나 빠졌으면 다시 고르게 한다
  const again = to.map(c => live().find(([, e]) => isSameMed(e, { k: 'med', name, c }))?.[1]).filter(e => e && now() - e.at < HOUR);
  const ask = again.map(e => `${whoText([kidOf(e)])}${e.name}: ${e.by ? e.by + ', ' : ''}${ago(now() - e.at)}에 이미 기록했어요.`);
  if (!ok) ask.push('지금 상대방 기록을 확인하지 못했어요. 상대방이 이미 먹였을 수 있으니 직접 물어보세요.');
  if (ask.length && !confirm(ask.join('\n') + (again.length ? ' 또 기록할까요?' : ' 그래도 기록할까요?'))) return;
  $('meds').close(); add(to.map(c => ({ k: 'med', name, c })), name + ' 기록했어요');
}
// 목록의 순서가 막 바뀐 순간에는 다른 약을 누르기 쉬워서 받지 않는다
$('medlist').onclick = e => { const b = e.target.closest('button'); if (b && performance.now() - medMoved > 600) giveMed(b.dataset.med); };
$('meds').querySelector('form').onsubmit = e => { e.preventDefault(); if (!$('medgo').disabled) giveMed($('medname').value); };
$('meds').addEventListener('close', () => { medTurn++; medBusy(false); });

/* 고치기 */
let editing = null;
const toLocal = t => new Date(t - new Date(t).getTimezoneOffset() * MIN).toISOString().slice(0, 16);
function timeField(label, name, t) {
  const i = el('input', { type: 'datetime-local', name, value: t ? toLocal(t) : '', max: toLocal(now()) });
  const chips = el('div', { className: 'chips' }, ...[5, 10, 30].map(n => el('button', { type: 'button', onclick() { i.value = toLocal((+new Date(i.value) || now()) - n * MIN); } }, n + '분 전으로')));
  return el('div', { className: 'field' }, el('label', { className: 'field' }, label, i), chips);
}
const pick = (label, name, opts, v) => el('fieldset', {}, el('legend', {}, label), el('div', { className: 'chips' }, ...opts.map(([val, t]) => el('label', {}, el('input', { type: 'radio', name, value: val, checked: v === val }), t))));
function openEdit(id) {
  const e = B.events.get(id); if (!e || cutOff()) return;
  editing = id; $('edit-h').textContent = KIND[e.k] + ' 기록';
  const f = $('fields'), kids = [];
  if (K.length > 1 || isLost(e)) kids.push(pick('누구', 'c', K.map(k => [String(k.i), nameOf(k.i) || '우리 아이']), String(kidOf(e))));
  if (e.k === 'feed') {
    const side = pick('어느 쪽', 'side', [['L', '왼쪽'], ['R', '오른쪽'], ['LR', '양쪽']], e.side);
    const ml = el('label', { className: 'field' }, '양 (ml)', el('input', { name: 'ml', inputMode: 'numeric', maxLength: 3, value: e.ml ?? '', autocomplete: 'off' }));
    const v = pick('종류', 'v', [['breast', '모유'], ['formula', '분유'], ['pumped', '유축']], e.v);
    const show = () => { const b = v.querySelector(':checked')?.value === 'breast'; side.hidden = !b; ml.hidden = b; };
    v.onchange = show; show(); kids.push(v, side, ml);
  }
  if (e.k === 'diaper') kids.push(pick('종류', 'v', [['pee', '소변'], ['poo', '대변']], e.v), pick('양', 'amt', [['', '안 적음'], ['less', '적게'], ['more', '많게']], e.amt ?? ''));
  if (e.k === 'med') kids.push(el('label', { className: 'field' }, '약 이름', el('input', { name: 'name', maxLength: 20, value: e.name, required: true, autocomplete: 'off' })));
  kids.push(timeField(e.k === 'sleep' ? '잠든 시각' : '시각', 'at', e.at));
  if (e.k === 'sleep' && e.end) kids.push(timeField('깬 시각', 'end', e.end));
  f.replaceChildren(...kids); $('edit').showModal();
}
$('edit').querySelector('form').onsubmit = e => {
  e.preventDefault();
  const d = new FormData(e.target), old = B.events.get(editing);
  if (!old) { $('edit').close(); return say('상대방이 이미 지운 기록이에요.'); }
  // 분까지만 고르므로, 바꾸지 않은 시각은 원래 초를 지킨다
  const read = (n, was) => { const t = +new Date(d.get(n)); return !t ? NaN : was && toLocal(was) === d.get(n) ? was : Math.min(t, now()); };
  const x = { ...old, at: read('at', old.at) };
  if (d.has('c')) x.c = Number(d.get('c'));
  if (old.k === 'feed') { x.v = d.get('v'); x.side = d.get('side'); x.ml = d.get('ml').trim() ? Number(d.get('ml')) : undefined; }
  if (old.k === 'diaper') { x.v = d.get('v'); x.amt = d.get('amt'); }
  if (old.k === 'med') x.name = d.get('name');
  if (old.k === 'sleep' && d.has('end')) x.end = read('end', old.end);
  const bad = (msg, name) => { const i = e.target.elements[name] ?? e.target.elements.at; i.setCustomValidity(msg); i.reportValidity(); i.oninput = () => i.setCustomValidity(''); };
  if (!x.at || x.at < now() - KEEP) return bad('30일 안의 시각을 넣어주세요.', 'at');
  if (x.k === 'sleep' && 'end' in x && !(x.end >= x.at)) return bad('깬 시각이 잠든 시각보다 빨라요.', 'end');
  if (x.v !== 'breast' && x.ml !== undefined && !isAmount(x.ml)) return bad('1에서 500 사이 숫자로 넣어주세요.', 'ml');
  const ev = clean(x); if (!ev) return bad('이름을 넣어주세요.', 'name');
  hush(); put(editing, ev); $('edit').close(); say('고쳤어요');
  // 지난 기록을 고칠 때는 묻지 않고, 가장 최근 수유의 양이 바뀌었을 때만 묻는다
  if (ev.ml && ev.ml !== old.ml && live().find(([, q]) => q.k === 'feed' && kidOf(q) === kidOf(ev))?.[0] === editing) choseMl(ev.ml, [kidOf(ev)]);
};
// 앞서 난 오류가 다른 칸을 고친 뒤에도 저장을 막지 않게 한다
$('edit').querySelector('.main').onclick = () => { for (const i of $('fields').querySelectorAll('input')) i.setCustomValidity(''); };
$('del').onclick = () => {
  const old = B.events.get(editing); $('edit').close(); if (!old) return;
  // 지운 번호는 다시 쓸 수 없어서 되돌릴 때는 새 기록으로 넣는다
  put(editing, null); say('기록을 지웠어요', [], () => put(randomId(), old));
};

/* 이름, 링크, 보드 */
const askName = (joined = false) => new Promise(done => {
  $('joined').hidden = $('notmine').hidden = !joined;
  $('me').value = me; $('who').showModal();
  $('who').onclose = () => { $('myname').textContent = me ? '지금은 ' + me : '아직 없어요'; paint(); done(); };
});
const setName = s => { me = cleanName(s); store.set('me', me); $('who').close(); };
$('notmine').onclick = () => { forget(B.secret); leave(); $('who').close(); };
$('names').onclick = e => { const b = e.target.closest('button'); if (b) setName(b.textContent); };
$('who').querySelector('form').onsubmit = e => { e.preventDefault(); setName($('me').value); };
/* 아이 이름과 수 */
let rows = [];                // 저장하기 전의 아이 목록
function paintKidRows(focus) {
  $('kidrows').replaceChildren(...rows.map((r, n) => {
    const i = el('input', { value: r.name ?? '', maxLength: 10, autocomplete: 'off', enterKeyHint: 'done', oninput() { r.name = i.value; $('kidrows').querySelectorAll('input').forEach(x => x.setCustomValidity('')); } });
    const off = rows.length > 1 && el('button', { type: 'button', className: 'ghost', ariaLabel: (cleanName(r.name) || ORD[n]) + ' 빼기', onclick() { rows.splice(n, 1); paintKidRows(0); } }, '빼기');
    const who = rows.length > 1 ? ORD[n] + ' ' : '', sex = el('div', { className: 'pick', role: 'group', ariaLabel: who + '성별' }, ...[['F', '여아', 'girl'], ['M', '남아', 'boy'], [undefined, '안 고름']].map(([v, t, pic]) => {
      const b = el('button', { type: 'button', ariaPressed: String(r.sex === v), onclick() { r.sex = v; for (const x of sex.children) x.ariaPressed = String(x === b); } }, pic ? icon(pic) : null, el('span', {}, t)); return b;
    }));
    return el('div', { className: 'kidrow' }, el('label', { className: 'field' }, who + '이름', i), off || null, sex);
  }));
  $('addkid').hidden = rows.length >= ORD.length;
  if (focus !== undefined) $('kidrows').querySelectorAll('input')[focus].focus();
}
let kidsWas = [];             // 창을 열었을 때의 아이들. 그사이 상대방이 바꾼 것과 내가 바꾼 것을 가른다
const kidList = () => K.map(k => ({ i: k.i, name: k.name ?? '', sex: k.sex ?? '' }));
const askKids = () => new Promise(done => { if (cutOff()) return done(); resync().then(plan); kidsWas = kidList(); rows = K.map(k => ({ ...k })); $('kidmsg').hidden = true; paintKidRows(); $('kids').showModal(); $('kids').onclose = done; });
$('addkid').onclick = () => { rows.push({ ids: [] }); paintKidRows(rows.length - 1); };
$('kids').querySelector('form').onsubmit = e => {
  e.preventDefault();
  const seen = kidList();
  if (JSON.stringify(seen) !== JSON.stringify(kidsWas)) {
    const was = i => kidsWas.find(k => k.i === i), mine = i => rows.find(r => r.i === i);
    rows = [...K.filter(k => !was(k.i) || mine(k.i)).map(k => ({ ...k, name: mine(k.i) && cleanName(mine(k.i).name) !== was(k.i)?.name ? mine(k.i).name : k.name, sex: mine(k.i) && (mine(k.i).sex ?? '') !== was(k.i)?.sex ? mine(k.i).sex : k.sex })), ...rows.filter(r => !r.i)].slice(0, ORD.length);
    kidsWas = seen; $('kidmsg').hidden = false; return paintKidRows();
  }
  $('kidmsg').hidden = true;
  const names = rows.map(r => cleanName(r.name)), twin = names.findIndex((n, i) => n && names.indexOf(n) < i);
  if (twin >= 0) { const i = $('kidrows').querySelectorAll('input')[twin]; i.setCustomValidity('이름이 같으면 구별할 수 없어요.'); return i.reportValidity(); }
  const gonek = K.filter(k => !rows.some(r => r.i === k.i)), lost = live().filter(([, x]) => gonek.some(k => k.i === kidOf(x))), lostText = whoText(gonek.map(k => k.i));
  if (lost.length && !confirm(`${lostText}기록 ${lost.length}건도 두 휴대폰에서 함께 지워져요. 뺄까요?`)) return;
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9], used = new Set([...K.map(k => k.i), ...live().map(([, x]) => kidOf(x))]), out = [];
  rows.forEach((r, n) => {
    // 뺀 아이의 번호는 되도록 다시 쓰지 않는다. 늦게 온 기록이 새 아이의 것이 된다
    if (!r.i) { r.i = nums.find(i => !used.has(i) && !B.used.has(i)) ?? nums.find(i => !used.has(i)); used.add(r.i); }
    const was = kid(r.i); r.name = names[n]; r.ids = was?.ids ?? []; r.ml = was?.ml;
    if (r.i && ((was?.name ?? '') !== r.name || was?.sex !== r.sex || !r.ids.length && rows.length > 1)) out.push(...kidItems(r));
  });
  const back = [...gonek.flatMap(k => k.ids), ...lost.map(x => x[0])].map(id => B.events.get(id));
  out.push(...gonek.flatMap(k => k.ids).map(id => [id, null]), ...lost.map(([id]) => [id, null]));
  hush(); $('kids').close(); putAll(out);
  if (gonek.length) say(lostText + '기록을 뺐어요', [], () => putAll(back.map(x => [randomId(), x])));
};
$('setkids').onclick = () => { $('settings').close(); askKids(); };
$('name').onclick = askKids;
$('namelater').onclick = () => { store.set('noname', 1); paint(); $('menu').focus(); };
$('menu').onclick = () => { paintMl(); $('kidnames').textContent = (K.map(k => [nameOf(k.i), { F: '여아', M: '남아' }[k.sex]].filter(Boolean).join(' ')).filter(Boolean).join(', ') || '아직 없어요') + (K.length > 1 ? '' : '. 쌍둥이도 함께 쓸 수 있어요'); $('myname').textContent = me ? '지금은 ' + me : '아직 없어요'; $('settings').showModal(); };
$('rename').onclick = () => { $('settings').close(); askName(); };

/* 우리 집 보드의 열쇠와 서비스 주소를 헷갈려 보내지 않게 누구에게 보내는지부터 고른다 */
const share = () => { $('settings').close(); if (!cutOff()) $('send').showModal(); };
async function sendLink(url, title, copied) {
  $('send').close();
  if (navigator.share && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); say(copied); } catch { prompt('이 링크를 복사해 보내세요.', url); }
}
$('sendboard').onclick = () => sendLink(location.origin + '/#' + B.secret, '우리 집 교대 보드 초대', '초대 링크를 복사했어요. 함께 돌보는 사람에게만 보내세요.');
$('sendsite').onclick = () => sendLink(location.origin + '/', '부부 교대 보드', '소개 주소를 복사했어요. 우리 집 기록은 들어 있지 않아요.');
const MOVE = 2500;            // 새 보드도 하루 3,000건까지만 받으므로 그 안에서 옮긴다
let moving = false;
$('rotate').onclick = async () => {
  if (moving) return; $('settings').close(); if (cutOff()) return;
  if (stale || B.odd) return say('새 버전이 나왔어요. 이 화면을 닫았다가 다시 연 뒤에 바꿔주세요.');
  const many = kept().length > MOVE;
  if (!confirm('새 링크를 만들까요? 이전 링크는 바로 끊기고, 상대방에게 새 링크를 다시 보내야 해요. 상대방 휴대폰에 보내지 못한 기록이 없는지 먼저 확인하세요.' + (many ? ' 기록이 많아 최근 2,500건만 옮겨요.' : ''))) return;
  const old = B; moving = true; let made = null;
  try {
    say('기록을 옮기는 중이에요.');
    if (!await resync() || old !== B) throw Error('sync');
    // 이 순간까지의 기록을 옮기고, 그 뒤에 생긴 것은 이전 링크를 끊을 때 마저 옮긴다
    const seq = old.seq, list = [...kept(old)].sort((a, b) => (b[1].k === 'kid') - (a[1].k === 'kid') || b[1].at - a[1].at).slice(0, MOVE), secret = randomId(), k = await openKeys(secret);
    made = k.token; await call('POST', 'board', k.token); await pushItems(k, list);
    if (old !== B) throw Error('left');
    store.set('b:' + secret, { v: VER, seq: 0, okAt: old.okAt, used: [...old.used], twice: old.twice, events: list });
    store.set('x:' + old.secret, { seq, to: secret });
    store.set('last', secret);   // 기록을 다 옮겼으니, 지금 닫아도 다음에는 새 보드를 연다
    for (const x of store.keys('x:')) if (store.get(x)?.to === old.secret) store.set(x, { ...store.get(x), to: secret });
    made = null; store.del('quiet'); await enter(secret); const left = [...old.out];
    bring(left.map(([id, o]) => [id, o.ev])); left.forEach(([id]) => store.del('o:' + old.secret + ':' + id));
    const done = await cut(old.secret, { seq, to: secret }), again = !!store.get('x:' + old.secret);
    say(done === 'cut' ? '링크를 바꿨어요. 상대방에게 새 링크를 보내세요.' : done ? '새 링크를 만들었어요. 이전 보드는 상대방이 먼저 바꿨거나 지운 것 같아요. 두 사람이 같은 링크를 쓰는지 확인하세요.'
      : again ? '새 링크를 만들었어요. 이전 링크는 연결되면 자동으로 끊을게요.' : '새 링크를 만들었지만 이전 링크를 끊지 못했어요. 이전 링크를 열어 보드를 지워주세요.');
  } catch (e) {
    if (made) call('DELETE', 'board', made).catch(() => {});
    if (old === B) { plan(); say(gone ? '상대방이 먼저 링크를 바꿨거나 보드를 지웠어요. 상대방에게 새 링크를 받아 여세요.' : e.status === 429 ? '지금은 링크를 바꿀 수 없어요. 잠시 뒤에 다시 해주세요. 이전 링크를 그대로 쓰고 있어요.' : '연결이 안 돼 링크를 바꾸지 못했어요. 이전 링크를 그대로 쓰고 있어요.'); }
  } finally { moving = false; }
};
$('wipe').onclick = async () => {
  const b = B; if (moving) return;
  if (!confirm(gone ? '이미 끊긴 보드예요. 이 휴대폰에 남은 기록을 지우고 처음 화면으로 갈까요?' + (b.out.size ? ` 보내지 못한 기록 ${b.out.size}건도 사라져요.` : '') : '보드를 지울까요? 함께 쓰는 모든 사람이 더는 쓸 수 없고, 되돌릴 수 없어요.')) return;
  $('settings').close();
  try {
    // 아직 못 끊은 이전 링크가 있으면 그 보드부터 지운다
    for (const k of store.keys('x:')) if (store.get(k)?.to === b.secret) { await call('DELETE', 'board', (await openKeys(k.slice(2))).token); forget(k.slice(2)); }
    if (!gone) await call('DELETE', 'board', b.token);
  } catch { if (B === b) say('연결이 안 돼 지우지 못했어요. 다시 시도해 주세요.'); return; }
  forget(b.secret); if (B !== b) return;
  leave(); $('startmsg').textContent = '보드를 지웠어요. 새로 만들 수 있어요.';
};

/* ---- 시작 ---- */
function leave() { B = null; gone = false; netFail = sendFail = 0; hush(); clearTimeout(timer); history.replaceState(null, '', '/'); $('board').hidden = $('dock').hidden = true; $('start').hidden = false; }
async function enter(secret) {
  await load(secret); gone = false; netFail = sendFail = 0; logSig = ''; days = 2; hush();
  history.replaceState(null, '', '/#' + secret);   // 홈 화면에 추가하거나 새로고침해도 이 보드가 열린다
  $('start').hidden = true; $('board').hidden = $('dock').hidden = false; paint();
  resync().then(() => { settle(); plan(); });
}
$('make').onclick = async () => {
  $('make').disabled = true;
  try {
    const secret = randomId(); await call('POST', 'board', (await openKeys(secret)).token);
    store.set('last', secret);   // 첫 확인이 끝나기 전에 닫아도 방금 만든 보드를 잃지 않게 한다
    store.del('quiet'); store.del('noname'); await enter(secret); saveBoard(); if (!me) await askName(); await askKids();
  } catch (e) { $('startmsg').textContent = e.status === 429 ? '잠시 뒤에 다시 눌러주세요.' : '연결이 안 돼 만들지 못했어요. 인터넷을 확인하고 다시 눌러주세요.'; }
  $('make').disabled = false;
};
/* 다른 앱 안의 브라우저는 저장 공간이 따로라서, 쓰기 전에 원래 브라우저로 열게 한다 */
const kakao = /KAKAOTALK/i.test(navigator.userAgent), inapp = kakao || /NAVER\(inapp|DaumApps|Instagram|FBAN|FBAV|\bLine\/|; wv\)/i.test(navigator.userAgent) || /iPhone|iPad/.test(navigator.userAgent) && !/Safari\//.test(navigator.userAgent) && !navigator.standalone;
const lastBoard = () => { const s = store.get('last'); return typeof s === 'string' && isSecret(s) ? s : null; };
const hereUrl = () => location.origin + '/' + (location.hash || (lastBoard() ? '#' + lastBoard() : ''));
$('openout').onclick = () => {
  location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(hereUrl());
  setTimeout(() => { if (!document.hidden) $('outhelp').hidden = false; }, 1500);   // 카카오톡 버전에 따라 안 열릴 수 있다
};
$('copyout').onclick = async () => {
  try { await navigator.clipboard.writeText(hereUrl()); $('copyout').textContent = '복사했어요'; } catch { prompt('이 주소를 복사해 사파리나 크롬에 붙여 넣으세요.', hereUrl()); }
  $('outhelp').hidden = false;
};
let stay = !!store.get('inapp');
$('stay').onclick = () => { stay = true; store.set('inapp', 1); $('outside').hidden = true; boot(); };

/* 예전 주소로 열면 새 주소로 넘긴다. 저장 공간이 주소마다 따로라서 보드 열쇠와 내 이름은 # 뒤에 담아 간다 */
const NEW = location.hostname === 'gyodae.gyodae.workers.dev' ? 'https://board.gyodae.workers.dev' : '';
function goNew(secret, known = !!store.get('b:' + secret)) {
  if (!NEW) return false;
  // 여기에만 있는 것이 남았으면 다 보낸 뒤에 넘긴다: 못 보낸 기록, 못 끊은 이전 링크, 방금 뜬 약 중복 알림
  if (store.keys('o:').some(k => !refused.has(k.split(':')[1])) || store.keys('x:').some(k => store.get(k)?.to === secret)) return false;
  const s = store.get('b:' + secret);
  if (s?.twice?.some?.(p => s.events?.some(([id, e]) => p.includes(id) && now() - e.at < HOUR))) return false;
  location.replace(NEW + '/' + (secret ? '#' + secret + (known ? '~' + encodeURIComponent(me) : '') : '')); return true;
}

async function boot() {
  let [h, from] = location.hash.slice(1).split('~');
  const last = lastBoard(), moved = from !== undefined && isSecret(h);
  if (moved && !me) { try { me = cleanName(decodeURIComponent(from)); if (me) store.set('me', me); } catch {} }
  if (NEW && inapp && !stay && goNew(isSecret(h) ? h : last)) return;
  if (inapp && !stay) { $('openout').hidden = !kakao; $('outhelp').hidden = kakao; $('outside').hidden = false; return; }
  let secret = isSecret(h) ? h : !h ? last : null, cutLink = false;
  if (last && isSecret(h) && h !== last) {
    // 홈 화면 아이콘이 끊긴 링크를 가리키고 있을 수 있다
    if (store.get('g:' + h) || store.get('x:' + h)?.to === last) { secret = last; cutLink = true; }
    // 쓰던 보드를 잃거나 다른 집에 기록하지 않게 먼저 묻는다
    else if (!confirm('이 휴대폰에서 쓰던 보드와 다른 보드예요.\n\n함께 돌보는 사람에게 받은 링크라면 확인을 누르세요. 모르는 보드라면 취소를 누르세요. 취소하면 쓰던 보드를 열어요.')) secret = last;
  }
  if (goNew(secret)) return;
  if (secret) {
    const known = moved || !!store.get('b:' + secret);       // 이 휴대폰에서 만들었거나 이미 쓰던 보드
    await enter(secret); if (cutLink) say('끊긴 이전 링크라서, 쓰고 있는 보드를 열었어요.'); else if (moved) say('주소가 짧게 바뀌었어요. 기록은 그대로예요. 홈 화면 아이콘은 새로 추가해 주세요.');
    if (!me) await askName(!known); return;
  }
  leave(); if (h) $('startmsg').textContent = '링크가 잘렸거나 잘못됐어요. 받은 링크를 처음부터 끝까지 다시 열어주세요.';
}
document.addEventListener('visibilitychange', wake);
addEventListener('online', wake); addEventListener('pageshow', e => e.persisted && wake());
addEventListener('hashchange', () => { if (location.hash.slice(1) !== B?.secret) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); boot(); } });
setInterval(() => { if (!document.hidden) paint(); }, 15000);
boot();
