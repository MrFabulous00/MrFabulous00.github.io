import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, span, clean, seal, unseal, openKeys, randomId, when, detail, cleanMed, medKey } from '../public/lib.js';

test('지난 시간 표시', () => {
  const m = 60000;
  assert.deepEqual([0, 59000, m, 59 * m, 60 * m, 134 * m, 1439 * m, 1440 * m, 4000 * m, -5 * m].map(ago),
    ['방금', '방금', '1분 전', '59분 전', '1시간 전', '2시간 14분 전', '23시간 59분 전', '1일 전', '2일 전', '방금']);
  assert.equal(span(1000), '1분'); assert.equal(span(90 * m), '1시간 30분');
  assert.equal(when(+new Date(2026, 11, 21, 23, 5), +new Date(2026, 11, 22, 1, 0)), '어제 오후 11:05');
  assert.equal(when(+new Date(2026, 11, 22, 0, 5), +new Date(2026, 11, 22, 1, 0)), '오전 12:05');
});
test('아는 모양의 기록만 남긴다', () => {
  assert.equal(clean(null), null); assert.equal(clean({ k: 'x', at: 1 }), null); assert.equal(clean({ k: 'feed', at: 'a' }), null);
  assert.equal(clean({ k: 'med', at: 1, name: '  ' }), null); assert.equal(clean({ k: 'diaper', at: 1 }), null);
  assert.deepEqual(clean({ k: 'feed', at: 5, by: '아빠', v: 'breast', side: 'L', ml: 100, evil: 1 }), { k: 'feed', at: 5, by: '아빠', v: 'breast', side: 'L' });
  assert.deepEqual(clean({ k: 'feed', at: 5, by: 3, v: 'formula', side: 'L', ml: 120 }), { k: 'feed', at: 5, by: '', v: 'formula', ml: 120 });
  assert.deepEqual(clean({ k: 'sleep', at: 5, by: '', end: 4 }), { k: 'sleep', at: 5, by: '' });
  assert.equal(detail({ k: 'feed', v: 'formula', ml: 120 }), '분유 120ml');
  assert.deepEqual(clean({ k: 'diaper', at: 5, by: '', v: 'pee', amt: 'less' }), { k: 'diaper', at: 5, by: '', v: 'pee', amt: 'less' });
  assert.deepEqual(clean({ k: 'diaper', at: 5, by: '', v: 'poo', amt: 'x' }), { k: 'diaper', at: 5, by: '', v: 'poo' });
  assert.deepEqual(['less', 'more', undefined].map(amt => detail({ k: 'diaper', v: 'poo', amt })), ['적게', '많게', '']);
  assert.deepEqual(clean({ k: 'kid', at: 5, i: 2, name: ' 서안 ', ml: 120, x: 1 }), { k: 'kid', at: 5, i: 2, name: '서안', ml: 120 });
  assert.deepEqual(clean({ k: 'kid', at: 5, i: 1, name: '', ml: 501 }), { k: 'kid', at: 5, i: 1 }); assert.equal(clean({ k: 'kid', at: 5, i: 0 }), null);
  assert.deepEqual(['F', 'M', 'x', undefined].map(sex => clean({ k: 'kid', at: 5, i: 1, sex }).sex), ['F', 'M', undefined, undefined]); assert.equal('sex' in clean({ k: 'kid', at: 5, i: 1, sex: 'x' }), false);
  assert.equal(clean({ k: 'sleep', at: 5, c: 2 }).c, 2); assert.equal('c' in clean({ k: 'sleep', at: 5, c: 1 }), false); assert.equal('c' in clean({ k: 'sleep', at: 5, c: '2' }), false);
});
test('약 이름', () => {
  assert.equal(cleanMed(' 타이\u200b레놀\u202e \n 시럽 '), '타이레놀 시럽'); assert.equal(cleanMed('\u200b'), ''); assert.equal(cleanMed('가'.repeat(19) + '👶'), '가'.repeat(19));
  assert.equal(medKey('타이 레놀 A'), medKey('타이레놀a')); assert.notEqual(medKey('타이레놀'), medKey('타이레놀시럽')); assert.equal(cleanMed('타이레놀'.normalize('NFD')), '타이레놀');
});
test('암호화', async () => {
  const a = await openKeys(randomId()), b = await openKeys(randomId()), id = randomId(), ev = { k: 'med', at: 5, by: '엄마', name: '비타민D' };
  const s = await seal(a.key, id, ev);
  assert.deepEqual(await unseal(a.key, id, s), ev);
  assert.equal(await unseal(b.key, id, s), null, '다른 보드의 열쇠로는 못 읽는다');
  assert.equal(await unseal(a.key, randomId(), s), null, '다른 기록 자리에 옮겨도 못 읽는다');
  assert.notEqual(s, await seal(a.key, id, ev));
  assert.equal(s.length, (await seal(a.key, id, { k: 'diaper', at: 5, by: '', v: 'pee' })).length, '길이로 종류를 알 수 없다');
  const long = { k: 'med', at: Date.now(), by: '가'.repeat(10), name: '가'.repeat(20) };
  assert.ok((await seal(a.key, id, long)).length <= 1000);
  assert.match(a.token, /^[\w-]{43}$/);
});
