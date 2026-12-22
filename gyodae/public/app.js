import { HOUR, MIN, KEEP, randomId, isSecret, openKeys, seal, unseal, clean, isAmount, cleanName, cleanMed, ago, span, clockText, dayStart, dayText, when, detail } from './lib.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
const KIND = { feed: '수유', diaper: '기저귀', sleep: '잠', med: '약' };
const SLOT = { feed: '수유', pee: '소변', poo: '대변', med: '약', sleep: '잠' };
const slot = e => e.k === 'diaper' ? e.v : e.k;       // 화면에서는 소변과 대변을 따로 센다
const icon = k => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#i-' + k); s.append(u); return s; };
const ORD = ['첫째', '둘째', '셋째', '넷째'];
const WINDOW = 12 * HOUR, STALE = 90000;

/* ---- 이 휴대폰에 저장 ---- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('gyodae:' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('gyodae:' + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem('gyodae:' + k); } catch {} },
  keys(p) { try { return Object.keys(localStorage).filter(k => k.startsWith('gyodae:' + p)).map(k => k.slice(7)); } catch { return []; } },
};

let B = null;                 // 열려 있는 보드 {secret, token, key, seq, events, out, okAt}
let off = 0;                  // 서버 시계와의 차이. 두 휴대폰 시계가 달라도 같은 시각을 보게 한다
let me = store.get('me') ?? '';
let busy = null, netFail = false, gone = false, days = 2, touched = Date.now(), timer;
const now = () => Date.now() + off;

const saveBoard = () => store.set('b:' + B.secret, { seq: B.seq, okAt: B.okAt, events: [...B.events] });
const outKey = id => 'o:' + B.secret + ':' + id;
const forget = secret => { store.del('b:' + secret); store.keys('o:' + secret + ':').forEach(store.del); if (store.get('last') === secret) store.del('last'); };

async function load(secret) {
  const s = store.get('b:' + secret) ?? {};
  B = { secret, ...await openKeys(secret), seq: 0, okAt: 0, events: new Map(), out: new Map() };
  if (Array.isArray(s.events)) {
    B.seq = Number.isSafeInteger(s.seq) ? s.seq : 0; B.okAt = Number(s.okAt) || 0;
    for (const [id, x] of s.events) { const ev = clean(x); if (ev) B.events.set(id, ev); }
  }
  for (const k of store.keys('o:' + secret + ':')) {
    const id = k.split(':').pop(), x = store.get(k)?.ev, ev = x && clean(x);
    B.out.set(id, { ev: ev || null });
    ev ? B.events.set(id, ev) : B.events.delete(id);
  }
  store.set('last', secret);
}

/* ---- 서버와 맞추기 ---- */
async function call(method, path, token, body) {
  const sent = Date.now();
  const r = await fetch('/api/' + path, { method, headers: { authorization: 'Bearer ' + token, ...body && { 'content-type': 'application/json' } }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000), cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(j.error || 'http'), { status: r.status });
  const diff = j.now - (sent + Date.now()) / 2;
  if (Number.isFinite(diff)) off = Math.abs(diff) < 30000 ? 0 : Math.round(diff);
  return j;
}
async function pushItems(b, entries) {
  for (let i = 0; i < entries.length; i += 200) {
    const items = await Promise.all(entries.slice(i, i + 200).map(async ([id, ev]) => ({ id, at: ev?.at ?? now(), data: ev && await seal(b.key, id, ev) })));
    await call('POST', 'events', b.token, { items });
  }
}
async function pull(b) {
  const r = await call('GET', 'events?since=' + b.seq, b.token), fresh = new Set();
  for (const { id, data } of r.events) {
    if (b.out.has(id)) continue;
    const ev = data && await unseal(b.key, id, data);
    if (b.out.has(id)) continue;           // 푸는 동안 여기서 고쳤다면 내 것이 나중이다
    if (ev) { if (ev.k !== 'kid' && !b.events.has(id) && ev.by !== me) fresh.add([slot(ev), kidOf(ev)]); b.events.set(id, ev); } else if (!data) b.events.delete(id);
  }
  b.seq = r.seq;
  return fresh;
}
function sync() {
  if (!B || gone) return Promise.resolve(false);
  return busy ??= (async () => {
    const b = B; paintState();
    try {
      while (b.out.size) {
        const batch = [...b.out].slice(0, 200);
        await pushItems(b, batch.map(([id, o]) => [id, o.ev]));
        for (const [id, o] of batch) if (b.out.get(id) === o) { b.out.delete(id); store.del('o:' + b.secret + ':' + id); }
      }
      const first = !b.okAt, fresh = await pull(b);
      b.okAt = Date.now(); netFail = false;
      if (b === B) { saveBoard(); if (!first) for (const [k, c] of fresh) { const r = document.querySelector(isAll() ? `[data-f=${k}-${c}]` : target().includes(c) ? '#' + k : null); if (!r) continue; r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); } }
      return true;
    } catch (e) {
      if (b === B) { netFail = true; if (e.status === 404) gone = true; }
      return false;
    } finally { busy = null; if (b === B) paint(); }
  })();
}
function plan() {
  clearTimeout(timer);
  if (document.hidden || !B || gone) return;
  if (isFresh()) tidy();
  timer = setTimeout(async () => { await sync(); plan(); }, Date.now() - touched > 10 * MIN ? 60000 : 10000);
}
const wake = () => { if (!document.hidden && B) { paint(); sync().then(plan); } else clearTimeout(timer); };

const put = (id, ev) => putAll([[id, ev]]);
function putAll(list) {
  if (!list.length) return;
  let kept = true;
  for (const [id, ev] of list) {
    const o = { ev };
    B.out.set(id, o); ev ? B.events.set(id, ev) : B.events.delete(id);
    kept = store.set(outKey(id), o) && kept;
  }
  saveBoard(); paint();
  if (!kept) say('휴대폰에 저장할 공간이 없어요. 연결될 때까지 화면을 닫지 마세요.');
  // 보내는 중이었다면 끝난 뒤 한 번 더 보낸다
  (busy ? busy.then(sync) : sync()).then(plan);
}

/* ---- 아이 ---- */
let K = [{ i: 1, ids: [] }];             // 이 보드의 아이들. 이름을 넣기 전에는 이름 없는 한 명으로 본다
let view = Number(store.get('view')) || 0; // 보고 있는 아이의 번호. 0이면 모두
const kidOf = e => e.c ?? 1;
const kid = i => K.find(k => k.i === i);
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
    k.ids.push(id); if (e.name) k.name = e.name; if (e.ml) k.ml = e.ml; m.set(e.i, k);
  }
  K = m.size ? [...m.values()].sort((a, b) => a.i - b.i) : [{ i: 1, ids: [] }];
}
const kidItems = k => [[k.ids.at(-1) ?? randomId(), clean({ k: 'kid', at: now(), i: k.i, name: k.name, ml: k.ml })], ...k.ids.slice(0, -1).map(id => [id, null])];
function tidy() {
  // 아이 정보는 계속 필요하므로 30일 자동 삭제에 걸리지 않게 일주일마다 새로 고친다
  const old = [...B.events].filter(([, e]) => e.k === 'kid' && now() - e.at > 7 * 24 * HOUR).map(([id, e]) => [id, { ...e, at: now() }]);
  // 두 사람이 거의 동시에 재우면 잠이 둘 생긴다. 한쪽을 깨웠다면 겹친 잠도 그때 깬 것으로 맞춘다
  const naps = live().filter(([, e]) => e.k === 'sleep').map(x => x[1]);
  const twin = live().filter(([, e]) => e.k === 'sleep' && !e.end).flatMap(([id, e]) => {
    const ends = naps.filter(x => x.end > e.at && kidOf(x) === kidOf(e)).map(x => x.end);
    return ends.length ? [[id, { ...e, end: Math.min(...ends) }]] : [];
  });
  putAll([...old, ...twin]);
}
function setView(i) { hush(); view = i; store.set('view', i); paint(); }

/* ---- 그리기 ---- */
const kept = () => [...B.events].filter(([, e]) => e.k === 'kid' || e.at > now() - KEEP);
const live = () => kept().filter(([, e]) => e.k !== 'kid').sort((a, b) => b[1].at - a[1].at);
const isFresh = () => !netFail && Date.now() - B.okAt < STALE;
const checkedAt = () => B.okAt ? '마지막 확인은 ' + when(B.okAt, Date.now()) + '이에요. ' : '';

function paintState() {
  const n = B.out.size;
  $('state').textContent = gone ? '끊김' : netFail ? '연결 안 됨' : isFresh() && !n ? '방금 확인' : busy ? '확인하는 중' : n ? '보내는 중' : '확인 필요';
  const w = gone ? '이 링크는 더 이상 쓸 수 없어요. 보드를 지웠거나 링크를 새로 만들었어요. 상대방에게 새 링크를 받아 여세요.'
    : netFail ? '연결이 안 돼요. ' + checkedAt() + '그 뒤 상대방이 한 기록은 안 보일 수 있어요.' + (n ? ' 여기서 한 기록 ' + n + '건은 연결되면 보낼게요.' : '') : '';
  if ($('warn').textContent !== w) $('warn').textContent = w;
  $('warn').hidden = !w;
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
  row.querySelector('.meta').textContent = !e ? '' : full ? [detail(e), when(e.at, t), e.by].filter(Boolean).join(', ') : detail(e);
}
function paintSleep(row, last, t, i) {
  const e = last?.[1], open = !!e && !e.end, n = nameOf(i);
  row.classList.toggle('night', open);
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
    const sum = ys => {
      const n = f => ys.filter(([, e]) => f(e)).length;
      return [['수유', n(e => e.k === 'feed')], ['소변', n(e => e.v === 'pee')], ['대변', n(e => e.v === 'poo')], ['약', n(e => e.k === 'med')]].filter(q => q[1]).map(q => q[0] + ' ' + q[1] + '번').join(', ');
    };
    const sums = target().map(i => [i, sum(xs.filter(([, e]) => kidOf(e) === i))]).filter(q => q[1]).map(([i, q]) => el('p', { className: 'sum' }, isAll() ? nameOf(i) + ' ' + q : q));
    return [el('h3', {}, dayText(d, t)), ...sums, el('ul', {}, ...xs.map(([id, e]) => {
      const info = detail(e), b = el('button', { type: 'button', className: 'k-' + slot(e) }, icon(slot(e)), el('span', {}, isAll() ? el('b', { className: 'kid' }, nameOf(kidOf(e))) : null, SLOT[slot(e)] + (info ? ' ' + info : '')), el('time', {}, clockText(e.at)), el('small', {}, e.by));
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
  const z = document.querySelector('[data-add=sleep]');
  z.querySelector('span').textContent = night ? '잠 끝' : '잠 시작'; z.querySelector('use').setAttribute('href', night ? '#i-wake' : '#i-sleep');
  if (!isAll()) { paintLanes(list, t); paintAxis(t); }
  paintLog(list, t); paintState();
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
  toastUndo = undo; Q = ids.length ? { ids, msg, field, t0: B.events.get(ids[0])[field] } : null;
  $('undo').hidden = !undo; $('detail').hidden = $('opts').hidden = !Q;
  Q ? paintQuick() : $('toast').firstElementChild.textContent = msg;
  $('toast').classList.add('on'); rest();
}
const rest = () => { clearTimeout(toastTimer); toastTimer = setTimeout(() => $('ask').open || $('toast').querySelector(':focus-visible') ? rest() : hush(), Q ? 20000 : 6000); };
const hush = () => { Q = null; $('toast').classList.remove('on'); };
const recent = () => Q.ids.map(id => [id, B.events.get(id)]).filter(x => x[1]);
const bottle = e => e.v === 'formula' || e.v === 'pumped';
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
  const out = [];
  if (K.length > 1 && (e.k === 'feed' || e.k === 'diaper')) out.push(el('p', { className: 'cap' }, '누구 기록인가요?'), line('누구', [...K.map(k => [nameOf(k.i), kids.length === 1 && kids[0] === k.i, [k.i]]), [allText(), kids.length === K.length, K.map(k => k.i)]]));
  if (e.k === 'feed') {
    const side = (v, s) => [each(x => x.side === s), () => ({ v, side: s })], jar = v => [each(x => x.v === v), x => ({ v, ml: x.ml ?? mlOf(kidOf(x)) })];
    out.push(line('종류', [['모유 왼쪽', ...side('breast', 'L')], ['모유 오른쪽', ...side('breast', 'R')], ['분유', ...jar('formula')], ['유축', ...jar('pumped')]]));
    if (each(bottle)) {
      const d = K.length > 1 ? kids.filter(mlOf).map(i => nameOf(i) + ' ' + mlOf(i)).join(', ') : mlOf(kids[0]);
      out.push(el('p', { className: 'cap' }, '수유량 ml' + (d ? ', 기본 ' + d : '')), amounts(each(x => x.ml === e.ml) ? e.ml : undefined, ml => { change(() => ({ ml })); choseMl(ml, kids); }, evs.length === 1 && (() => $('detail').click())));
    }
  }
  if (e.k === 'diaper') out.push(line('양, 안 골라도 돼요', [['적게', 'less'], ['많게', 'more']].map(([t, v]) => { const on = each(x => x.amt === v); return [t, on, () => ({ amt: on ? undefined : v })]; })));
  out.push(line('시각', [0, 5, 10, 15, 30].map(n => { const at = Q.t0 - n * MIN; return [n ? n + '분 전' : '지금', each(x => x[Q.field] === at), () => ({ [Q.field]: at }), Q.field === 'end' && !each(x => at >= x.at)]; })));
  $('detail').hidden = evs.length > 1;
  $('opts').replaceChildren(...out);
  if (f) $('opts').querySelector(`[data-q="${CSS.escape(f)}"]`)?.focus();
}
// 다른 아이로 바꾸거나 모두에게 넣는다. 기본 양이 들어가 있었다면 그 아이의 기본 양으로 바꾼다
function setWho(to) {
  rest();
  const evs = recent(), base = evs[0][1], have = evs.map(([, e]) => kidOf(e)), free = evs.filter(([, e]) => !to.includes(kidOf(e))), out = [];
  for (const c of to.filter(c => !have.includes(c))) {
    const id = free.shift()?.[0] ?? randomId();
    out.push([id, clean({ ...base, c, ml: base.ml === mlOf(kidOf(base)) ? mlOf(c) : base.ml })]); if (!Q.ids.includes(id)) Q.ids.push(id);
  }
  for (const [id] of free) { out.push([id, null]); Q.ids.splice(Q.ids.indexOf(id), 1); }
  putAll(out);
}
/* 기본 수유량: 아이마다 따로, 두 휴대폰이 같은 값을 쓴다 */
const setMl = (is, ml) => putAll(is.flatMap(i => kidItems({ ...kid(i), ml })));
function amounts(cur, pick, other) {
  const btn = (label, on, onclick) => { const b = el('button', { type: 'button', ariaPressed: String(on), onclick }, label); b.dataset.q = 'ml' + label; return b; };
  const all = Array.from({ length: 17 }, (_, i) => 40 + i * 10), odd = cur && !all.includes(cur);
  return el('div', { className: 'pick grid', role: 'group', ariaLabel: '수유량 ml' }, ...all.map(n => btn(String(n), n === cur, () => pick(n))), ...other ? [btn(odd ? String(cur) : '직접', !!odd, other)] : []);
}
function choseMl(ml, to) {
  const none = to.filter(i => !mlOf(i)), other = to.filter(i => mlOf(i) && mlOf(i) !== ml);
  if (none.length) {
    const msg = '다음부터 ' + ml + 'ml로 기록할게요'; setMl(none, ml);
    if (Q) { Q.msg = msg; paintQuick(); } else $('toast').firstElementChild.textContent = whoText(none) + msg;
  }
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
let defs = new Map(), defKid = 1;       // 저장하기 전까지 아이마다 고른 기본 양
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
$('setml').onclick = () => { $('settings').close(); defs = new Map(K.map(k => [k.i, k.ml])); $('askon').checked = !store.get('noask'); showDef(target()[0]); $('amount').showModal(); };
$('amount').querySelector('form').onsubmit = e => {
  e.preventDefault(); if (!keepDef(true)) return;
  $('askon').checked ? store.del('noask') : store.set('noask', 1);
  putAll([...defs].filter(([i, ml]) => kid(i) && ml !== mlOf(i)).flatMap(([i, ml]) => kidItems({ ...kid(i), ml })));
  $('amount').close();
  const ml = K[0].ml; say(K.length > 1 ? '기본 수유량을 저장했어요' : ml ? `기본 수유량을 ${ml}ml로 정했어요` : '기본 수유량을 없앴어요');
};
function add(evs, msg) {
  const at = now(), list = evs.map(ev => [randomId(), clean({ at, by: me, ...ev })]), ids = list.map(x => x[0]);
  putAll(list);
  say(msg, ids, () => putAll(ids.map(id => [id, null])));   // ids는 누구인지를 바꾸면 함께 바뀐다
}
function toggleSleep() {
  const open = live().filter(([, e]) => e.k === 'sleep' && !e.end && target().includes(kidOf(e)));
  const awake = target().filter(i => !open.some(([, e]) => kidOf(e) === i));
  if (awake.length) return add(awake.map(c => ({ k: 'sleep', c })), '잠든 시각을 기록했어요');
  const t = now();
  putAll(open.map(([id, e]) => [id, { ...e, end: Math.max(t, e.at) }]));
  say('깬 시각을 기록했어요', open.map(x => x[0]), () => putAll(open), 'end');
}
document.addEventListener('click', e => {
  touched = Date.now();
  const b = e.target.closest('button'); if (!b) return;
  if ('close' in b.dataset) return b.closest('dialog').close();
  const a = b.dataset.add;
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
$('undo').onclick = () => { const f = toastUndo; hush(); f?.(); };
$('detail').onclick = () => { const id = Q?.ids[0]; hush(); openEdit(id); };
$('hush').onclick = hush;
$('more').onclick = () => { days += 5; paint(); };
$('later').onclick = () => { store.set('quiet', 1); paint(); $('menu').focus(); };

/* 약: 먹이기 전에 상대방의 기록부터 확인한다 */
let medTo = [];               // 약을 먹인 아이. 모두 보는 중이면 비워 두고 꼭 고르게 한다
function openMeds() { hush(); $('medname').value = ''; medTo = isAll() ? [] : target(); $('medwho').classList.remove('bad'); paintMeds(); $('meds').showModal(); (busy ? busy.then(sync) : sync()).then(plan); }
function paintMeds() {
  const s = $('medstate'), bad = netFail || gone;
  const m = bad ? '연결이 안 돼서 상대방이 먹인 약이 안 보일 수 있어요. ' + checkedAt() + '먼저 직접 물어보세요.' : busy || !isFresh() ? '상대방 기록을 확인하는 중이에요.' : '상대방 기록까지 확인했어요.';
  if (s.textContent !== m) s.textContent = m; s.classList.toggle('bad', bad);
  const multi = K.length > 1, all = K.map(k => k.i), on = to => medTo.length === to.length && to.every(i => medTo.includes(i)), fw = document.activeElement?.dataset?.who;
  $('medwho').hidden = !multi;
  $('medpick').replaceChildren(...multi ? [...K.map(k => [nameOf(k.i), [k.i]]), [allText(), all]].map(([text, to]) => {
    const b = el('button', { type: 'button', ariaPressed: String(on(to)), onclick() { medTo = to; $('medwho').classList.remove('bad'); paintMeds(); } }, text); b.dataset.who = to.join(); return b;
  }) : []);
  if (fw) $('medpick').querySelector(`[data-who="${fw}"]`)?.focus();
  const who = medTo.length ? medTo : all, seen = new Map();
  for (const [, e] of live()) if (e.k === 'med' && who.includes(kidOf(e))) { const m = seen.get(e.name) ?? new Map(); if (!m.has(kidOf(e))) m.set(kidOf(e), e); seen.set(e.name, m); }
  const focus = document.activeElement?.dataset?.med;
  $('medlist').replaceChildren(...[...seen].slice(0, 6).map(([name, m]) => { const b = el('button', { type: 'button' }, name, el('span', {}, ...[...m].sort((x, y) => x[0] - y[0]).map(([c, e]) => el('span', {}, (multi ? nameOf(c) + ' ' : '') + ago(now() - e.at) + (e.by ? ', ' + e.by : ''))))); b.dataset.med = name; return b; }));
  if (focus) $('medlist').querySelector(`[data-med="${CSS.escape(focus)}"]`)?.focus();
}
function giveMed(raw) {
  const name = cleanMed(raw); if (!name) return $('medname').focus();
  const to = medTo.filter(kid);
  if (!to.length) { $('medwho').classList.add('bad'); $('medpick').firstElementChild.focus(); return; }
  const again = to.map(c => live().find(([, e]) => e.k === 'med' && e.name === name && kidOf(e) === c)?.[1]).filter(e => e && now() - e.at < HOUR);
  if (again.length && !confirm(again.map(e => `${whoText([kidOf(e)])}${name}: ${e.by ? e.by + ', ' : ''}${ago(now() - e.at)}에 이미 기록했어요.`).join('\n') + ' 또 기록할까요?')) return;
  $('meds').close(); add(to.map(c => ({ k: 'med', name, c })), name + ' 기록했어요');
}
$('medlist').onclick = e => { const b = e.target.closest('button'); if (b) giveMed(b.dataset.med); };
$('meds').querySelector('form').onsubmit = e => { e.preventDefault(); giveMed($('medname').value); };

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
  const e = B.events.get(id); if (!e) return;
  editing = id; $('edit-h').textContent = KIND[e.k] + ' 기록';
  const f = $('fields'), kids = [];
  if (K.length > 1) kids.push(pick('누구', 'c', K.map(k => [String(k.i), nameOf(k.i)]), String(kidOf(e))));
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
  if (old.end) x.end = read('end', old.end);
  const bad = (msg, name) => { const i = e.target.elements[name]; i.setCustomValidity(msg); i.reportValidity(); i.oninput = () => i.setCustomValidity(''); };
  if (!x.at || x.at < now() - KEEP) return bad('30일 안의 시각을 넣어주세요.', 'at');
  if (old.end && !(x.end >= x.at)) return bad('깬 시각이 잠든 시각보다 빨라요.', 'end');
  if (x.v !== 'breast' && x.ml !== undefined && !isAmount(x.ml)) return bad('1에서 500 사이 숫자로 넣어주세요.', 'ml');
  const ev = clean(x); if (!ev) return bad('이름을 넣어주세요.', 'name');
  hush(); put(editing, ev); $('edit').close(); say('고쳤어요');
  // 지난 기록을 고칠 때는 묻지 않고, 가장 최근 수유의 양이 바뀌었을 때만 묻는다
  if (ev.ml && ev.ml !== old.ml && live().find(([, q]) => q.k === 'feed' && kidOf(q) === kidOf(ev))?.[0] === editing) choseMl(ev.ml, [kidOf(ev)]);
};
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
    return el('div', { className: 'kidrow' }, el('label', { className: 'field' }, rows.length > 1 ? ORD[n] + ' 이름' : '이름', i), off || null);
  }));
  $('addkid').hidden = rows.length >= ORD.length;
  if (focus !== undefined) $('kidrows').querySelectorAll('input')[focus].focus();
}
const askKids = () => new Promise(done => { rows = K.map(k => ({ ...k })); paintKidRows(); $('kids').showModal(); $('kids').onclose = done; });
$('addkid').onclick = () => { rows.push({ ids: [] }); paintKidRows(rows.length - 1); };
$('kids').querySelector('form').onsubmit = e => {
  e.preventDefault();
  const names = rows.map(r => cleanName(r.name)), twin = names.findIndex((n, i) => n && names.indexOf(n) < i);
  if (twin >= 0) { const i = $('kidrows').querySelectorAll('input')[twin]; i.setCustomValidity('이름이 같으면 구별할 수 없어요.'); return i.reportValidity(); }
  const gonek = K.filter(k => !rows.some(r => r.i === k.i)), lost = live().filter(([, x]) => gonek.some(k => k.i === kidOf(x))), lostText = whoText(gonek.map(k => k.i));
  if (lost.length && !confirm(`${lostText}기록 ${lost.length}건도 두 휴대폰에서 함께 지워져요. 뺄까요?`)) return;
  const used = new Set([...K.map(k => k.i), ...live().map(([, x]) => kidOf(x))]), out = [];
  rows.forEach((r, n) => {
    if (!r.i) { r.i = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(i => !used.has(i)); used.add(r.i); }
    const was = kid(r.i); r.name = names[n]; r.ids = was?.ids ?? []; r.ml = was?.ml;
    if (r.i && ((was?.name ?? '') !== r.name || !r.ids.length && rows.length > 1)) out.push(...kidItems(r));
  });
  const back = [...gonek.flatMap(k => k.ids), ...lost.map(x => x[0])].map(id => B.events.get(id));
  out.push(...gonek.flatMap(k => k.ids).map(id => [id, null]), ...lost.map(([id]) => [id, null]));
  hush(); $('kids').close(); putAll(out);
  if (gonek.length) say(lostText + '기록을 뺐어요', [], () => putAll(back.map(x => [randomId(), x])));
};
$('setkids').onclick = () => { $('settings').close(); askKids(); };
$('name').onclick = askKids;
$('namelater').onclick = () => { store.set('noname', 1); paint(); $('menu').focus(); };
$('menu').onclick = () => { paintMl(); $('kidnames').textContent = (K.map(k => nameOf(k.i)).filter(Boolean).join(', ') || '아직 없어요') + (K.length > 1 ? '' : '. 쌍둥이도 함께 쓸 수 있어요'); $('myname').textContent = me ? '지금은 ' + me : '아직 없어요'; $('settings').showModal(); };
$('rename').onclick = () => { $('settings').close(); askName(); };

/* 우리 집 보드의 열쇠와 서비스 주소를 헷갈려 보내지 않게 누구에게 보내는지부터 고른다 */
const share = () => { $('settings').close(); $('send').showModal(); };
async function sendLink(url, copied) {
  $('send').close();
  if (navigator.share && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({ title: '부부 교대 보드', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); say(copied); } catch { prompt('이 링크를 복사해 보내세요.', url); }
}
$('sendboard').onclick = () => sendLink(location.origin + '/#' + B.secret, '초대 링크를 복사했어요. 함께 돌보는 사람에게만 보내세요.');
$('sendsite').onclick = () => sendLink(location.origin + '/', '소개 주소를 복사했어요. 우리 집 기록은 들어 있지 않아요.');
$('rotate').onclick = async () => {
  if (!confirm('새 링크를 만들까요? 이전 링크는 바로 끊기고, 상대방에게 새 링크를 다시 보내야 해요.')) return;
  $('settings').close(); clearTimeout(timer);
  const old = B, fail = '연결이 안 돼 링크를 바꾸지 못했어요. 이전 링크를 그대로 쓰고 있어요.';
  if (busy) await busy;
  if (!await sync()) return say(fail);
  const secret = randomId(), k = await openKeys(secret);
  say('기록을 옮기는 중이에요.');
  try {
    await call('POST', 'board', k.token);
    await pushItems(k, kept());
    // 옮기는 사이에 상대방이 남긴 기록도 챙긴다
    const seq = old.seq; await pull(old);
    if (old.seq !== seq || old.out.size) await pushItems(k, kept());
  } catch { call('DELETE', 'board', k.token).catch(() => {}); plan(); return say(fail); }
  let cut = true; try { await call('DELETE', 'board', old.token); } catch { cut = false; }
  if (cut) forget(old.secret);
  store.del('quiet'); store.set('b:' + secret, { seq: 0, okAt: old.okAt, events: kept() }); await enter(secret);
  say(cut ? '링크를 바꿨어요. 상대방에게 새 링크를 보내세요.' : '새 링크는 만들었지만 이전 링크를 끊지 못했어요. 이전 링크를 열어 보드를 지워주세요.');
};
$('wipe').onclick = async () => {
  if (!confirm('보드를 지울까요? 두 휴대폰의 기록이 모두 사라지고 되돌릴 수 없어요.')) return;
  $('settings').close();
  try { if (!gone) await call('DELETE', 'board', B.token); } catch (e) { if (e.status !== 404) return say('연결이 안 돼 지우지 못했어요. 다시 시도해 주세요.'); }
  forget(B.secret); leave(); $('startmsg').textContent = '보드를 지웠어요. 새로 만들 수 있어요.';
};

/* ---- 시작 ---- */
function leave() { B = null; gone = netFail = false; hush(); clearTimeout(timer); history.replaceState(null, '', '/'); $('board').hidden = $('dock').hidden = true; $('start').hidden = false; }
async function enter(secret) {
  gone = netFail = false; logSig = ''; days = 2;
  await load(secret); history.replaceState(null, '', '/#' + secret);   // 홈 화면에 추가하거나 새로고침해도 이 보드가 열린다
  $('start').hidden = true; $('board').hidden = $('dock').hidden = false; paint();
  sync().then(plan);
}
$('make').onclick = async () => {
  $('make').disabled = true;
  try {
    const secret = randomId(); await call('POST', 'board', (await openKeys(secret)).token);
    store.del('quiet'); store.del('noname'); await enter(secret); if (!me) await askName(); await askKids();
  } catch (e) { $('startmsg').textContent = e.status === 429 ? '잠시 뒤에 다시 눌러주세요.' : '연결이 안 돼 만들지 못했어요. 인터넷을 확인하고 다시 눌러주세요.'; }
  $('make').disabled = false;
};
/* 다른 앱 안의 브라우저는 저장 공간이 따로라서, 쓰기 전에 원래 브라우저로 열게 한다 */
const kakao = /KAKAOTALK/i.test(navigator.userAgent), inapp = kakao || /NAVER\(inapp|DaumApps|Instagram|FBAN|FBAV|\bLine\//i.test(navigator.userAgent);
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

async function boot() {
  if (inapp && !stay) { $('openout').hidden = !kakao; $('outhelp').hidden = kakao; $('outside').hidden = false; return; }
  const h = location.hash.slice(1), last = lastBoard();
  let secret = isSecret(h) ? h : !h ? last : null;
  // 쓰던 보드가 있는데 처음 보는 보드의 링크를 열면, 쓰던 보드를 잃지 않게 먼저 묻는다
  if (last && isSecret(h) && h !== last && !store.get('b:' + h) &&
    !confirm('이 휴대폰에서 쓰던 보드와 다른 보드예요.\n\n우리 집에서 새로 받은 링크라면 확인을 누르세요. 다른 가족의 보드라면 취소를 누르세요. 취소하면 쓰던 보드를 열어요.')) secret = last;
  if (secret) { await enter(secret); if (!me) await askName(!!h && secret === h); return; }
  leave(); if (h) $('startmsg').textContent = '링크가 잘렸거나 잘못됐어요. 받은 링크를 처음부터 끝까지 다시 열어주세요.';
}
document.addEventListener('visibilitychange', wake);
addEventListener('online', wake); addEventListener('pageshow', e => e.persisted && wake());
addEventListener('hashchange', () => { if (location.hash.slice(1) !== B?.secret) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); boot(); } });
setInterval(() => { if (!document.hidden) paint(); }, 15000);
boot();
