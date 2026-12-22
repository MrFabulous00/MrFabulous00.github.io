import { HOUR, MIN, KEEP, randomId, isSecret, openKeys, seal, unseal, clean, cleanName, cleanMed, ago, span, clockText, dayStart, dayText, when, detail } from './lib.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
const KIND = { feed: '수유', diaper: '기저귀', sleep: '잠', med: '약' };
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
    if (ev) { if (!b.events.has(id) && ev.by !== me) fresh.add(ev.k); b.events.set(id, ev); } else if (!data) b.events.delete(id);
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
      if (b === B) { saveBoard(); if (!first) for (const k of fresh) { const r = $(k); r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); } }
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
  timer = setTimeout(async () => { await sync(); plan(); }, Date.now() - touched > 10 * MIN ? 60000 : 10000);
}
const wake = () => { if (!document.hidden && B) { paint(); sync().then(plan); } else clearTimeout(timer); };

function put(id, ev) {
  const o = { ev };
  B.out.set(id, o); ev ? B.events.set(id, ev) : B.events.delete(id);
  const kept = store.set(outKey(id), o); saveBoard(); paint();
  if (!kept) say('휴대폰에 저장할 공간이 없어요. 연결될 때까지 화면을 닫지 마세요.');
  // 보내는 중이었다면 끝난 뒤 한 번 더 보낸다
  (busy ? busy.then(sync) : sync()).then(plan);
}

/* ---- 그리기 ---- */
const live = () => [...B.events].filter(([, e]) => e.at > now() - KEEP).sort((a, b) => b[1].at - a[1].at);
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
function paintRow(k, list, t) {
  const row = $(k), last = list[0]?.[1], a = row.querySelector('.ago'), m = row.querySelector('.meta');
  const open = k === 'sleep' && last && !last.end;
  const s = !last ? nothing() : k !== 'sleep' ? ago(t - last.at) : span(t - (last.end ?? last.at)) + '째';
  if (a.dataset.s !== s) { a.dataset.s = s; a.classList.toggle('none', !last); a.replaceChildren(...bigText(s)); }
  m.textContent = last ? [open ? '' : detail(last), when(last.end ?? last.at, t) + (k !== 'sleep' ? '' : open ? '부터' : '에 깸'), last.by].filter(Boolean).join(', ') : '';
  if (k === 'sleep') { const b = row.querySelector('button'); b.textContent = open ? '깼어요' : '잠들었어요'; row.querySelector('h2').textContent = !last ? '잠' : open ? '자는 중' : '깨어 있음'; }
  const x = n => Math.max(0, Math.min(100, (n - (t - WINDOW)) / WINDOW * 100));
  row.querySelector('.lane').replaceChildren(...list.filter(([, e]) => (e.k === 'sleep' ? e.end ?? t : e.at) > t - WINDOW).map(([, e]) => {
    const i = el('i', { className: e.k === 'sleep' ? 'rest' : e.v === 'pee' ? 'small' : '' });
    i.style.left = x(e.at) + '%'; if (e.k === 'sleep') i.style.width = x(e.end ?? t) - x(e.at) + '%';
    return i;
  }));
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
  const shown = [...groups].slice(0, days), sig = JSON.stringify([dayStart(t), nothing(), shown]);
  $('more').hidden = groups.size <= days;
  if (sig === logSig) return;
  logSig = sig;
  const focus = document.activeElement?.dataset?.id;
  $('days').replaceChildren(...shown.length ? shown.flatMap(([d, xs]) => {
    const n = f => xs.filter(([, e]) => f(e)).length;
    const sum = [['수유', n(e => e.k === 'feed')], ['소변', n(e => e.v === 'pee')], ['대변', n(e => e.v === 'poo')], ['약', n(e => e.k === 'med')]].filter(q => q[1]).map(q => q[0] + ' ' + q[1] + '번').join(', ');
    return [el('h3', {}, dayText(d, t)), sum ? el('p', {}, sum) : null, el('ul', {}, ...xs.map(([id, e]) => {
      const info = detail(e), b = el('button', { type: 'button' }, el('time', {}, clockText(e.at)), el('span', {}, KIND[e.k] + (info ? ' ' + info : '')), el('small', {}, e.by));
      b.dataset.id = id; return el('li', {}, b);
    }))].filter(Boolean);
  }) : [el('p', { className: 'empty' }, !B.okAt ? nothing() : '위 버튼을 누르면 여기에 쌓여요. 누르면 시각을 고치거나 지울 수 있어요.')]);
  if (focus) $('days').querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}
function paint() {
  if (!B) return;
  const t = now(), list = live();
  for (const k in KIND) paintRow(k, list.filter(([, e]) => e.k === k), t);
  paintAxis(t); paintLog(list, t); paintState();
  $('invite').hidden = gone || !B.okAt || !!store.get('quiet') || list.some(([, e]) => e.by !== me);
  for (const b of document.querySelectorAll('[data-add]')) b.disabled = gone;
  if ($('meds').open) paintMeds();
}

/* ---- 기록하기 ---- */
let toastId = null, toastUndo = null, toastTimer;
function say(msg, id = null, undo = null) {
  toastId = id; toastUndo = undo;
  $('toast').firstElementChild.textContent = msg; $('undo').hidden = !undo; $('detail').hidden = !id;
  $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(hush, id ? 9000 : 5000);
}
const hush = () => $('toast').classList.remove('on');
function add(ev, msg) {
  const id = randomId();
  put(id, clean({ at: now(), by: me, ...ev }));
  say(msg, id, () => put(id, null));
}
function toggleSleep() {
  const open = live().filter(([, e]) => e.k === 'sleep' && !e.end);
  if (!open.length) return add({ k: 'sleep' }, '잠든 시각을 기록했어요');
  const t = now();
  for (const [id, e] of open) put(id, { ...e, end: Math.max(t, e.at) });
  say('깬 시각을 기록했어요', open[0][0], () => open.forEach(([id, e]) => put(id, e)));
}
document.addEventListener('click', e => {
  touched = Date.now();
  const b = e.target.closest('button'); if (!b) return;
  if ('close' in b.dataset) return b.closest('dialog').close();
  const a = b.dataset.add;
  if (a === 'feed') {
    // 먹이는 방식은 지난번과 같을 때가 많아 이어받고, 양은 매번 달라 비워 둔다
    const v = live().find(([, x]) => x.k === 'feed')?.[1].v;
    add({ k: 'feed', v }, '수유를 기록했어요');
  }
  if (a === 'pee' || a === 'poo') add({ k: 'diaper', v: a }, (a === 'pee' ? '소변' : '대변') + '을 기록했어요');
  if (a === 'sleep') toggleSleep();
  if (a === 'med') openMeds();
  if (b.dataset.id) openEdit(b.dataset.id);
  if (b.classList.contains('share')) share();
});
$('undo').onclick = () => { const f = toastUndo; hush(); f?.(); };
$('detail').onclick = () => { hush(); openEdit(toastId); };
$('more').onclick = () => { days += 5; paint(); };
$('later').onclick = () => { store.set('quiet', 1); paint(); $('menu').focus(); };

/* 약: 먹이기 전에 상대방의 기록부터 확인한다 */
function openMeds() { $('medname').value = ''; $('meds').showModal(); paintMeds(); (busy ? busy.then(sync) : sync()).then(plan); }
function paintMeds() {
  const s = $('medstate'), bad = netFail || gone;
  const m = bad ? '연결이 안 돼서 상대방이 먹인 약이 안 보일 수 있어요. ' + checkedAt() + '먼저 직접 물어보세요.' : busy || !isFresh() ? '상대방 기록을 확인하는 중이에요.' : '상대방 기록까지 확인했어요.';
  if (s.textContent !== m) s.textContent = m; s.classList.toggle('bad', bad);
  const seen = new Map(); for (const [, e] of live()) if (e.k === 'med' && !seen.has(e.name)) seen.set(e.name, e);
  const focus = document.activeElement?.dataset?.med;
  $('medlist').replaceChildren(...[...seen].slice(0, 6).map(([name, e]) => { const b = el('button', { type: 'button' }, name, el('span', {}, ago(now() - e.at) + (e.by ? ', ' + e.by : ''))); b.dataset.med = name; return b; }));
  if (focus) $('medlist').querySelector(`[data-med="${CSS.escape(focus)}"]`)?.focus();
}
function giveMed(raw) {
  const name = cleanMed(raw); if (!name) return $('medname').focus();
  const last = live().find(([, e]) => e.k === 'med' && e.name === name)?.[1];
  if (last && now() - last.at < HOUR && !confirm(`${name}: ${last.by ? last.by + ', ' : ''}${ago(now() - last.at)}에 이미 기록했어요. 또 기록할까요?`)) return;
  $('meds').close(); add({ k: 'med', name }, name + ' 기록했어요');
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
  if (e.k === 'feed') {
    const side = pick('어느 쪽', 'side', [['L', '왼쪽'], ['R', '오른쪽'], ['LR', '양쪽']], e.side);
    const ml = el('label', { className: 'field' }, '양 (ml)', el('input', { name: 'ml', inputMode: 'numeric', maxLength: 3, value: e.ml ?? '', autocomplete: 'off' }));
    const v = pick('종류', 'v', [['breast', '모유'], ['formula', '분유'], ['pumped', '유축']], e.v);
    const show = () => { const b = v.querySelector(':checked')?.value === 'breast'; side.hidden = !b; ml.hidden = b; };
    v.onchange = show; show(); kids.push(v, side, ml);
  }
  if (e.k === 'diaper') kids.push(pick('종류', 'v', [['pee', '소변'], ['poo', '대변']], e.v));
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
  if (old.k === 'feed') { x.v = d.get('v'); x.side = d.get('side'); x.ml = d.get('ml').trim() ? Number(d.get('ml')) : undefined; }
  if (old.k === 'diaper') x.v = d.get('v');
  if (old.k === 'med') x.name = d.get('name');
  if (old.end) x.end = read('end', old.end);
  const bad = (msg, name) => { const i = e.target.elements[name]; i.setCustomValidity(msg); i.reportValidity(); i.oninput = () => i.setCustomValidity(''); };
  if (!x.at || x.at < now() - KEEP) return bad('30일 안의 시각을 넣어주세요.', 'at');
  if (old.end && !(x.end >= x.at)) return bad('깬 시각이 잠든 시각보다 빨라요.', 'end');
  if (x.v !== 'breast' && x.ml !== undefined && !(Number.isInteger(x.ml) && x.ml > 0 && x.ml <= 500)) return bad('1에서 500 사이 숫자로 넣어주세요.', 'ml');
  const ev = clean(x); if (!ev) return bad('이름을 넣어주세요.', 'name');
  put(editing, ev); $('edit').close(); say('고쳤어요');
};
$('del').onclick = () => {
  const old = B.events.get(editing); $('edit').close(); if (!old) return;
  // 지운 번호는 다시 쓸 수 없어서 되돌릴 때는 새 기록으로 넣는다
  put(editing, null); say('기록을 지웠어요', null, () => put(randomId(), old));
};

/* 이름, 링크, 보드 */
const askName = () => new Promise(done => {
  $('me').value = me; $('who').showModal();
  $('who').onclose = () => { $('myname').textContent = me ? '지금은 ' + me : '아직 없어요'; paint(); done(); };
});
const setName = s => { me = cleanName(s); store.set('me', me); $('who').close(); };
$('names').onclick = e => { const b = e.target.closest('button'); if (b) setName(b.textContent); };
$('who').querySelector('form').onsubmit = e => { e.preventDefault(); setName($('me').value); };
$('menu').onclick = () => { $('myname').textContent = me ? '지금은 ' + me : '아직 없어요'; $('settings').showModal(); };
$('rename').onclick = () => { $('settings').close(); askName(); };

async function share() {
  const url = location.origin + '/#' + B.secret; $('settings').close();
  if (navigator.share && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({ title: '부부 교대 보드', url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); say('링크를 복사했어요. 상대방에게 붙여 보내세요.'); } catch { prompt('이 링크를 복사해 보내세요.', url); }
}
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
    await pushItems(k, live().map(([id, e]) => [id, e]));
    // 옮기는 사이에 상대방이 남긴 기록도 챙긴다
    const seq = old.seq; await pull(old);
    if (old.seq !== seq || old.out.size) await pushItems(k, live().map(([id, e]) => [id, e]));
  } catch { call('DELETE', 'board', k.token).catch(() => {}); plan(); return say(fail); }
  let cut = true; try { await call('DELETE', 'board', old.token); } catch { cut = false; }
  if (cut) forget(old.secret);
  store.del('quiet'); store.set('b:' + secret, { seq: 0, okAt: old.okAt, events: live() }); await enter(secret);
  say(cut ? '링크를 바꿨어요. 상대방에게 새 링크를 보내세요.' : '새 링크는 만들었지만 이전 링크를 끊지 못했어요. 이전 링크를 열어 보드를 지워주세요.');
};
$('wipe').onclick = async () => {
  if (!confirm('보드를 지울까요? 두 휴대폰의 기록이 모두 사라지고 되돌릴 수 없어요.')) return;
  $('settings').close();
  try { if (!gone) await call('DELETE', 'board', B.token); } catch (e) { if (e.status !== 404) return say('연결이 안 돼 지우지 못했어요. 다시 시도해 주세요.'); }
  forget(B.secret); leave(); $('startmsg').textContent = '보드를 지웠어요. 새로 만들 수 있어요.';
};

/* ---- 시작 ---- */
function leave() { B = null; gone = netFail = false; hush(); clearTimeout(timer); history.replaceState(null, '', '/'); $('board').hidden = true; $('start').hidden = false; }
async function enter(secret) {
  gone = netFail = false; logSig = ''; days = 2;
  await load(secret); history.replaceState(null, '', '/#' + secret);   // 홈 화면에 추가하거나 새로고침해도 이 보드가 열린다
  $('start').hidden = true; $('board').hidden = false; paint();
  sync().then(plan);
}
$('make').onclick = async () => {
  $('make').disabled = true;
  try {
    const secret = randomId(); await call('POST', 'board', (await openKeys(secret)).token);
    store.del('quiet'); await enter(secret); if (!me) await askName();
  } catch (e) { $('startmsg').textContent = e.status === 429 ? '잠시 뒤에 다시 눌러주세요.' : '연결이 안 돼 만들지 못했어요. 인터넷을 확인하고 다시 눌러주세요.'; }
  $('make').disabled = false;
};
async function boot() {
  const h = location.hash.slice(1), last = store.get('last');
  const secret = isSecret(h) ? h : !h && typeof last === 'string' && isSecret(last) ? last : null;
  if (secret) { await enter(secret); if (!me) await askName(); return; }
  leave(); if (h) $('startmsg').textContent = '링크가 잘렸거나 잘못됐어요. 받은 링크를 처음부터 끝까지 다시 열어주세요.';
}
document.addEventListener('visibilitychange', wake);
addEventListener('online', wake); addEventListener('pageshow', e => e.persisted && wake());
addEventListener('hashchange', () => { if (location.hash.slice(1) !== B?.secret) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); boot(); } });
setInterval(() => { if (!document.hidden) paint(); }, 15000);
boot();
