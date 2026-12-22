const VER = 2;                 // public/app.js의 VER와 같게 둔다. 예전 화면이 열려 있으면 다시 열라고 알린다
const DAY = 86400000;
const KEEP = 30 * DAY;         // 기록 보관 기간
const IDLE = 90 * DAY;         // 아무도 열지 않은 보드를 지우는 기간
const MAX_ITEMS = 200;         // 한 번에 받는 기록 수
const MAX_DATA = 1000;         // 암호문 한 건의 글자 수
const MAX_BODY = 260000;
const MAX_WRITES = 3000;       // 보드 하나가 하루에 쓸 수 있는 기록 수

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
const fail = (status, error) => json({ error }, status);

const hash = async s =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

function readItems(text, now) {
  let body;
  try { body = JSON.parse(text); } catch { return null; }
  const items = body?.items;
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) return null;
  const ids = new Set();
  const out = [];
  for (const x of items) {
    if (typeof x?.id !== 'string' || !/^[\w-]{22}$/.test(x.id) || ids.has(x.id)) return null;
    if (x.data !== null && (typeof x.data !== 'string' || !/^[\w-]+$/.test(x.data) || x.data.length > MAX_DATA)) return null;
    ids.add(x.id);
    const at = Number.isFinite(x.at) ? Math.min(now, Math.max(now - KEEP, Math.trunc(x.at))) : now;
    out.push({ id: x.id, data: x.data, at });
  }
  return out;
}

async function pull(db, id, url, now) {
  const since = Number(url.searchParams.get('since') ?? 0);
  if (!Number.isSafeInteger(since) || since < 0) return fail(400, 'bad_since');
  const board = await db.prepare('SELECT seen, seq FROM boards WHERE id = ?').bind(id).first();
  if (!board) return fail(404, 'no_board');
  if (now - board.seen > DAY) await db.prepare('UPDATE boards SET seen = ? WHERE id = ?').bind(now, id).run();
  const { results } = await db
    .prepare('SELECT id, seq, data FROM events WHERE board = ? AND seq > ? ORDER BY seq')
    .bind(id, since).all();
  // board.seq를 먼저 읽었으므로 그 번호까지의 기록은 모두 results에 있다
  return json({ now, v: VER, seq: Math.max(board.seq, results.at(-1)?.seq ?? 0), events: results.map(({ id, data }) => ({ id, data })) });
}

async function push(db, id, request, now) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) return fail(413, 'too_big');
  const text = await request.text();
  if (text.length > MAX_BODY) return fail(413, 'too_big');
  const items = readItems(text, now);
  if (!items) return fail(400, 'bad_items');
  const today = Math.floor(now / DAY);
  // 두 문장은 한 트랜잭션이다. 순서 번호와 기록이 함께 보여야 다른 휴대폰이 기록을 건너뛰지 않는다
  const [counted] = await db.batch([
    db.prepare(`UPDATE boards SET seq = seq + 1, writes = CASE WHEN day = ?2 THEN writes ELSE 0 END + ?3, day = ?2, seen = ?4
      WHERE id = ?1 RETURNING writes`).bind(id, today, items.length, now),
    db.prepare(`INSERT INTO events (board, id, seq, data, at)
      SELECT b.id, j.value ->> 'id', b.seq, j.value ->> 'data', j.value ->> 'at'
      FROM boards b, json_each(?2) j WHERE b.id = ?1 AND b.writes <= ?3
      ON CONFLICT (board, id) DO UPDATE SET seq = excluded.seq, data = excluded.data, at = excluded.at
      WHERE events.data IS NOT NULL`).bind(id, JSON.stringify(items), MAX_WRITES),
  ]);
  const row = counted.results[0];
  if (!row) return fail(404, 'no_board');
  if (row.writes > MAX_WRITES) return fail(429, 'daily_limit');
  return json({ now });
}

async function api(request, env) {
  const url = new URL(request.url);
  const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return fail(401, 'no_token');
  const id = await hash(token);
  const now = Date.now();
  const db = env.DB;
  const route = request.method + ' ' + url.pathname;

  if (route === 'POST /api/board') {
    const { success } = await env.CREATE_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' });
    if (!success) return fail(429, 'slow_down');
    await db.prepare('INSERT INTO boards (id, seen) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(id, now).run();
    return json({ now }, 201);
  }
  const { success } = await env.API_LIMIT.limit({ key: id });
  if (!success) return fail(429, 'slow_down');
  if (route === 'GET /api/events') return pull(db, id, url, now);
  if (route === 'POST /api/events') return push(db, id, request, now);
  if (route === 'DELETE /api/board') {
    // seq를 주면 그 뒤에 새 기록이 없을 때만 지운다. 링크를 바꾸는 사이에 온 기록을 잃지 않게 한다
    const seq = Number(url.searchParams.get('seq') ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(seq) || seq < 0) return fail(400, 'bad_seq');
    const [, cut, left] = await db.batch([
      db.prepare('DELETE FROM events WHERE board = ?1 AND EXISTS (SELECT 1 FROM boards WHERE id = ?1 AND seq <= ?2)').bind(id, seq),
      db.prepare('DELETE FROM boards WHERE id = ? AND seq <= ? RETURNING id').bind(id, seq),
      db.prepare('SELECT 1 FROM boards WHERE id = ?').bind(id),
    ]);
    return left.results.length ? fail(409, 'newer') : json({ now, gone: !cut.results.length });   // gone: 이미 없던 보드
  }
  return fail(404, 'no_route');
}

export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    try {
      return await api(request, env);
    } catch {
      return fail(500, 'server');
    }
  },
  async scheduled(_event, env) {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM events WHERE at < ?').bind(now - KEEP),
      env.DB.prepare('DELETE FROM events WHERE board IN (SELECT id FROM boards WHERE seen < ?)').bind(now - IDLE),
      env.DB.prepare('DELETE FROM boards WHERE seen < ?').bind(now - IDLE),
    ]);
  },
};
