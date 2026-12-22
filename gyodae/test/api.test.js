// 실행 중인 서버가 필요하다: BASE=http://localhost:8799 npm test
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const BASE = process.env.BASE ?? 'http://localhost:8799';
const tok = () => randomBytes(32).toString('base64url'), id = () => randomBytes(16).toString('base64url');
const go = async (m, p, t, b) => { const r = await fetch(BASE + '/api/' + p, { method: m, headers: t ? { authorization: 'Bearer ' + t } : {}, body: b && (typeof b === 'string' ? b : JSON.stringify(b)) }); return { s: r.status, h: r.headers, j: await r.json().catch(() => null) }; };
const made = [];
after(() => Promise.all(made.map(t => go('DELETE', 'board', t))));
const board = async () => { const t = tok(); made.push(t); assert.equal((await go('POST', 'board', t)).s, 201); return t; };

test('출입증이 없거나 모르는 보드면 거절', async () => {
  assert.equal((await go('GET', 'events')).s, 401); assert.equal((await go('GET', 'events', 'short')).s, 401);
  assert.equal((await go('GET', 'events', tok())).s, 404);
  assert.equal((await go('POST', 'events', tok(), { items: [{ id: id(), data: 'a' }] })).s, 404);
  assert.equal((await go('GET', 'nothing', tok())).s, 404);
});
test('저장, 이어 받기, 고치기, 지우기, 보드끼리 분리', async () => {
  const a = await board(), b = await board(), x = id(), y = id();
  await go('POST', 'events', a, { items: [{ id: x, data: 'one', at: Date.now() }] });
  let r = await go('GET', 'events?since=0', a); assert.deepEqual(r.j.events, [{ id: x, data: 'one' }]); assert.equal(r.h.get('cache-control'), 'no-store');
  const s = r.j.seq; r = await go('GET', 'events?since=' + s, a); assert.deepEqual([r.j.seq, r.j.events], [s, []]);
  await go('POST', 'events', a, { items: [{ id: x, data: 'two' }, { id: y, data: 'three' }] });
  r = await go('GET', 'events?since=' + s, a); assert.equal(r.j.events.length, 2);
  await go('POST', 'events', a, { items: [{ id: x, data: null }] });
  await go('POST', 'events', a, { items: [{ id: x, data: 'late' }] });
  r = await go('GET', 'events?since=0', a); assert.equal(r.j.events.find(e => e.id === x).data, null, '지운 기록은 늦게 온 수정으로 되살아나지 않는다');
  assert.deepEqual((await go('GET', 'events?since=0', b)).j.events, []);
  assert.equal((await go('DELETE', 'board', a)).s, 200); assert.equal((await go('GET', 'events', a)).s, 404); assert.equal((await go('GET', 'events', b)).s, 200);
});
test('새 기록이 있으면 조건부로 지우지 않는다', async () => {
  const t = await board(), x = id(); await go('POST', 'events', t, { items: [{ id: x, data: 'a' }] });
  const { seq } = (await go('GET', 'events?since=0', t)).j; await go('POST', 'events', t, { items: [{ id: id(), data: 'b' }] });
  assert.equal((await go('DELETE', 'board?seq=' + seq, t)).s, 409); let r = await go('GET', 'events?since=' + seq, t); assert.equal(r.j.events.length, 1, '거절했을 때는 기록이 그대로다');
  assert.equal((await go('GET', 'events?since=0', t)).j.events.length, 2); assert.equal((await go('DELETE', "board?seq=x", t)).s, 400);
  r = await go('DELETE', 'board?seq=' + r.j.seq, t); assert.deepEqual([r.s, r.j.gone], [200, false]); assert.equal((await go('GET', 'events', t)).s, 404);
  r = await go('DELETE', 'board?seq=0', t); assert.deepEqual([r.s, r.j.gone], [200, true]);
});
test('잘못된 입력 거절', async () => {
  const t = await board(), x = id();
  for (const b of ['{', {}, { items: [] }, { items: [{ id: '../x', data: 'a' }] }, { items: [{ id: x, data: '<b>' }] }, { items: [{ id: x, data: 'a'.repeat(1001) }] }, { items: [{ id: x }] }, { items: [{ id: x, data: 'a' }, { id: x, data: 'b' }] }, { items: Array.from({ length: 201 }, () => ({ id: id(), data: 'a' })) }])
    assert.equal((await go('POST', 'events', t, b)).s, 400);
  assert.equal((await go('POST', 'events', t, 'x'.repeat(270000))).s, 413);
  assert.equal((await go('GET', 'events?since=-1', t)).s, 400); assert.equal((await go('GET', "events?since=1'", t)).s, 400);
  assert.deepEqual((await go('GET', 'events', t)).j.events, []);
});
test('동시에 써도 이어 받기에서 빠지는 기록이 없다', async () => {
  const t = await board(), want = new Set(), got = new Set(); let since = 0, done = false;
  const reader = (async () => { for (let last = false; !last;) { last = done; const { j } = await go('GET', 'events?since=' + since, t); since = j.seq; j.events.forEach(e => got.add(e.id)); } })();
  await Promise.all([0, 1, 2, 3].map(async () => { for (let i = 0; i < 8; i++) { const x = id(); want.add(x); assert.equal((await go('POST', 'events', t, { items: [{ id: x, data: 'a' }] })).s, 200); } }));
  done = true; await reader; assert.deepEqual([...want].filter(x => !got.has(x)), []); assert.equal(got.size, 32);
});
test('하루 한도를 넘으면 더 쌓지 않는다', async () => {
  const t = await board(); const many = () => ({ items: Array.from({ length: 200 }, () => ({ id: id(), data: 'a' })) });
  const s = []; for (let i = 0; i < 16; i++) s.push((await go('POST', 'events', t, many())).s);
  assert.deepEqual([s.slice(0, 15).every(x => x === 200), s[15]], [true, 429]); assert.equal((await go('GET', 'events', t)).j.events.length, 3000);
});
test('30일이 지난 기록은 정리된다', async () => {
  const t = await board(), x = id(), y = id();
  await go('POST', 'events', t, { items: [{ id: x, data: 'old', at: 1 }, { id: y, data: 'new' }] });
  await new Promise(r => setTimeout(r, 30)); await fetch(BASE + '/__scheduled?cron=17+18+*+*+*');
  assert.deepEqual((await go('GET', 'events', t)).j.events.map(e => e.id), [y]);
});
test('화면 파일의 보안 헤더', async () => {
  const r = await fetch(BASE + '/'); assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /default-src 'none'/); assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await fetch(BASE + '/migrations/0001_init.sql')).status, 404);
});
