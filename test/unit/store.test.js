// store.js: resets in Korean time whatever the PC's zone, the id rules (default-{uuid} fixed and read-only, custom-{uuid}
// free), a newer presets edition (renamed / retuned / dropped), 수량형 <-> 수행형, the edit mode's several-at-once,
// characters, saving (atomic, the file read back), 내보내기 / 가져오기.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SRC } = require('../lib/env');
const S = require(path.join(SRC, 'store.js'));
const t = require('../lib/check')();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-store-'));
const KST = (s) => Date.parse(`${s}+09:00`);          // a Korean wall-clock time -> ms
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// ---------------------------------------------------------------- periods
// 2026-11-30 is a Monday
t.check('daily: 05:59 KST is still the day before\'s period', S.periodStart('daily', KST('2026-11-30T05:59:00')) === KST('2026-11-29T06:00:00'));
t.check('daily: 06:00 KST starts a new one', S.periodStart('daily', KST('2026-11-30T06:00:00')) === KST('2026-11-30T06:00:00'));
t.check('weekly: Monday 06:00 KST', S.periodStart('weekly', KST('2026-12-03T23:00:00')) === KST('2026-11-30T06:00:00')
  && S.periodStart('weekly', KST('2026-11-30T05:00:00')) === KST('2026-11-23T06:00:00'));
t.check('event-weekly: Thursday 06:00 KST', S.periodStart('event-weekly', KST('2026-11-30T12:00:00')) === KST('2026-11-26T06:00:00')
  && S.periodStart('event-weekly', KST('2026-12-03T06:00:00')) === KST('2026-12-03T06:00:00'));
t.check('event / goal: no reset', S.periodStart('event', 1) === null && S.nextReset('goal', 1) === null);
t.check('next reset: daily +1 day, weekly next Monday', S.nextReset('daily', KST('2026-11-30T07:00:00')) === KST('2026-12-01T06:00:00')
  && S.nextReset('weekly', KST('2026-11-30T07:00:00')) === KST('2026-12-07T06:00:00'));
t.check('due: D-day in Korean days', S.daysLeft('2026-12-02', KST('2026-11-30T23:30:00')) === 2 && S.daysLeft('2026-11-30', KST('2026-11-30T00:10:00')) === 0
  && S.daysLeft('2026-11-29', KST('2026-11-30T10:00:00')) === -1 && S.daysLeft('', 1) === null);
// the PC's zone does not matter: the same ms in any zone is the same instant; the code uses no local-time call
const src = fs.readFileSync(path.join(SRC, 'store.js'), 'utf8');
t.check('no local-time calls in store.js (getHours / getDay / toLocale...)', !/\.get(Hours|Day|Date|Month|FullYear)\(|toLocale/.test(src));

// ---------------------------------------------------------------- presets
const P1 = { edition: 1, items: [
  { id: 'default-11111111-1111-4111-8111-111111111111', name: '던전', type: 'daily', kind: 'count', goal: 3 },
  { id: 'default-22222222-2222-4222-8222-222222222222', name: '주간 미션 보상', type: 'weekly', kind: 'check' },
  { id: 'default-33333333-3333-4333-8333-333333333333', name: '이벤트 출석', type: 'event-weekly', kind: 'check' },
] };
const [D1, D2, D3] = P1.items.map((i) => i.id);
let now = KST('2026-11-30T10:00:00');
const file = path.join(dir, 'homework.json');
let st = S.create({ file, presets: P1, now: () => now });
let v = st.view();
t.check('first run: 2 characters 본캐 / 부캐, char-{uuid} ids', v.chars.length === 2 && v.chars[0].name === '본캐' && v.chars[1].name === '부캐'
  && v.chars.every((c) => UUID.test(c.id.replace(/^char-/, ''))));
const [A, B] = v.chars.map((c) => c.id);
t.check('the catalog: the presets (builtin) first', v.catalog.length === 3 && v.catalog.every((c) => c.builtin));
t.check('a default one cannot be edited or deleted', !st.editTask(D1, { name: 'x' }).ok && !st.removeTask(D1).ok && st.task(D1).name === '던전');

const real = S.loadPresets(path.join(SRC, 'presets.json'));
t.check('src/presets.json: an edition, items all default-{uuid} with a known type and kind, ids unique',
  real.edition >= 1 && real.items.length >= 10 && real.items.every((i) => UUID.test(i.id.replace(/^default-/, '')) && S.TYPES[i.type] && S.KINDS[i.kind])
  && new Set(real.items.map((i) => i.id)).size === real.items.length);
t.check('...수량형 ones have a goal, 수행형 ones none', real.items.every((i) => (i.kind === 'count' ? i.goal >= 1 : i.goal === undefined)));

// ---------------------------------------------------------------- custom
const add = st.addTask({ name: '  은동전   모두 쓰기 ', type: 'daily', kind: 'check', memo: '상점' });
t.check('a custom one: custom-{uuid}, the name tidied', add.ok && S.isCustom(add.id) && UUID.test(add.id.replace(/^custom-/, '')) && st.task(add.id).name === '은동전 모두 쓰기');
t.check('...no empty name, no unknown type', !st.addTask({ name: ' ', type: 'daily' }).ok && !st.addTask({ name: 'x', type: 'monthly' }).ok);
t.check('...a due date only on event / goal', st.task(st.addTask({ name: 'd', type: 'daily', due: '2026-12-01' }).id).due === null
  && st.task(st.addTask({ name: 'e', type: 'event', due: '2026-12-01' }).id).due === '2026-12-01');
const C = add.id;
t.check('a custom one edits', st.editTask(C, { name: '은동전' }).ok && st.task(C).name === '은동전');
const clone = st.cloneTask(D1);
t.check('내 숙제로 복제: a new custom id, from = the default one, same settings', clone.ok && S.isCustom(clone.id) && st.task(clone.id).from === D1
  && st.task(clone.id).goal === 3 && st.task(clone.id).kind === 'count');

// ---------------------------------------------------------------- looks (icon · colour - any task, the app's too)
const P1i = { ...P1.items[0], icon: 'abyss' };
st = S.create({ file, presets: { edition: 1, items: [P1i, ...P1.items.slice(1)] }, now: () => now });
t.check('a default one shows its own icon', st.task(D1).icon === 'abyss' && st.task(D1).color === null);
t.check('...its look changes (icon · colour) though its name cannot', st.setLook(D1, { icon: 'raid', color: 'teal' }).ok && st.task(D1).icon === 'raid' && st.task(D1).color === 'teal'
  && st.task(D1).name === '던전');
t.check('...no icon at all is a choice too; unknown colours / bad ids refused to null', st.setLook(D1, { icon: null, color: 'chartreuse' }).ok && st.task(D1).icon === null
  && st.task(D1).color === null && st.setLook(D1, { icon: '../x' }).ok && st.task(D1).icon === null);
st.setLook(D1, { icon: 'abyss' });
t.check('...back to its own icon: nothing kept', !st.data().looks[D1]);
t.check('a look for nothing: refused', !st.setLook('custom-nope', { color: 'red' }).ok);
st = S.create({ file, presets: P1, now: () => now });

// ---------------------------------------------------------------- lists + progress
for (const id of [D1, D2, C, D3]) st.place(A, id);
t.check('placed in order; level 필수', st.rows(A).map((r) => r.id).join() === [D1, D2, C, D3].join() && st.rows(A).every((r) => r.level === 'must'));
st.place(A, D3, 0);
t.check('placed again = moved', st.rows(A).map((r) => r.id).join() === [D3, D1, D2, C].join());
t.check('a 수행형 toggles 0 <-> 1', st.toggle(A, D2).n === 1 && st.rows(A).find((r) => r.id === D2).done && st.toggle(A, D2).n === 0);
st.bump(A, D1, 1); st.bump(A, D1, 1);
t.check('a 수량형 counts, kept within 0..goal', st.count(A, D1) === 2 && st.bump(A, D1, 5).n === 3 && st.bump(A, D1, -9).n === 0);
t.check('progress only for what is in the list', !st.setCount(B, D1, 1).ok);
st.bump(A, D1, 2); st.toggle(A, D2); st.toggle(A, D3); st.toggle(A, C);
now = KST('2026-12-01T05:59:00');
t.check('before 06:00: still counted', st.count(A, D1) === 2 && st.count(A, C) === 1);
now = KST('2026-12-01T06:00:00');
t.check('daily reset at 06:00 KST: daily 0, weekly kept', st.count(A, D1) === 0 && st.count(A, C) === 0 && st.count(A, D2) === 1 && st.count(A, D3) === 1);
now = KST('2026-12-03T06:00:00');
t.check('Thursday 06:00: the event-weekly one 0, the weekly kept', st.count(A, D3) === 0 && st.count(A, D2) === 1);
now = KST('2026-12-14T09:00:00');
t.check('off for days (two Mondays passed): all caught up to 0', st.count(A, D2) === 0 && st.count(A, D3) === 0);
st.setLevel(A, C, 'skip');
t.check('필수 / 관심 / 안 함', st.rows(A).find((r) => r.id === C).level === 'skip' && !st.setLevel(A, C, 'nope').ok);

// ---------------------------------------------------------------- 수량형 <-> 수행형
const K = st.addTask({ name: '납품', type: 'weekly', kind: 'count', goal: 5 }).id;
const K2 = st.addTask({ name: '레이드', type: 'weekly', kind: 'check' }).id;
st.place(A, K); st.place(B, K); st.place(A, K2);
st.setCount(A, K, 5); st.setCount(B, K, 3); st.toggle(A, K2);
st.editTask(K, { kind: 'check' });
t.check('수량형 -> 수행형: done stays done (5/5 -> 1), undone stays undone (3/5 -> 0)', st.count(A, K) === 1 && st.count(B, K) === 0 && st.task(K).goal === undefined);
st.editTask(K, { kind: 'count', goal: 4 });
t.check('수행형 -> 수량형: a checked one done at the new goal (4/4), an unchecked one 0', st.count(A, K) === 4 && st.count(B, K) === 0);
st.editTask(K, { goal: 2 });
t.check('a lower goal: the count within it, still done', st.count(A, K) === 2 && st.rows(A).find((r) => r.id === K).done);
st.editTask(K, { goal: 6 });
t.check('a higher goal: the count kept, not done any more', st.count(A, K) === 2 && !st.rows(A).find((r) => r.id === K).done);
st.editTask(K2, { kind: 'count', goal: 3 });
t.check('a checked 수행형 -> 수량형 3: 3/3', st.count(A, K2) === 3);

// ---------------------------------------------------------------- edit mode: several at once
const before = st.rows(A).map((r) => r.id);
st.moveMany(A, [K, D1], 0);
t.check('several moved together, in their list order', st.rows(A).map((r) => r.id).slice(0, 2).join() === [D1, K].join() && st.rows(A).length === before.length);
st.setLevelMany(A, [D1, K], 'want');
t.check('...one level for all of them', st.rows(A).filter((r) => r.level === 'want').length === 2);
const copied = st.rows(A).filter((r) => [D1, K, D2].includes(r.id)).map((r) => ({ id: r.id, level: r.level }));
st.place(B, D2);
const pasted = st.paste(B, copied);
const rowsB = st.rows(B);
t.check('pasted to another character: added at the end, what it had skipped (n개는 이미 있음)', pasted.ok && pasted.added === 1 && pasted.skipped === 2
  && rowsB[rowsB.length - 1].id === D1 && rowsB.find((r) => r.id === D1).level === 'want');
t.check('...no progress comes along', st.count(B, D1) === 0);
const rem = st.unplaceMany(A, [D1, K]);
t.check('several removed', rem.removed === 2 && !st.rows(A).some((r) => r.id === D1 || r.id === K));

// ---------------------------------------------------------------- characters
t.check('rename: tidied, not empty', st.renameChar(A, ' 본캐 ').ok && st.view().chars[0].name === '본캐' && !st.renameChar(A, '  ').ok);
const n2 = st.addChar();
const n3 = st.addChar();
t.check('add with no name: 부캐2, 부캐3 (the next free number)', n2.ok && n3.ok && st.view().chars.map((c) => c.name).slice(2).join() === '부캐2,부캐3');
st.removeChar(n2.id);
const n4 = st.addChar();
t.check('...a freed number is used again', st.view().chars.find((c) => c.id === n4.id).name === '부캐2');
st.moveChar(A, 2);
t.check('reorder', st.view().chars[2].id === A);
const added = st.addChar('창고');
t.check('add with a name', added.ok && st.view().chars.length === 5 && st.view().chars[4].name === '창고');
st.removeChar(added.id);
t.check('delete (its list and progress go)', st.view().chars.length === 4 && !st.data().lists[added.id]);

// ---------------------------------------------------------------- removing a custom one
st.place(B, C);
st.removeTask(C);
t.check('a deleted custom one leaves every list', !st.rows(A).some((r) => r.id === C) && !st.rows(B).some((r) => r.id === C) && !st.task(C));

// ---------------------------------------------------------------- saving
t.check('saved: valid JSON, no temp file left', JSON.parse(fs.readFileSync(file, 'utf8')).version === S.SCHEMA && !fs.readdirSync(dir).some((f) => f.endsWith('.tmp')));
st = S.create({ file, presets: P1, now: () => now });
t.check('read back: the same characters and lists', st.view().chars[2].name === '본캐' && st.rows(B).some((r) => r.id === D1));

// ---------------------------------------------------------------- a newer presets edition (an update)
const P2 = { edition: 2, items: [
  { id: D1, name: '던전 (일반)', type: 'daily', kind: 'count', goal: 5 },     // renamed, retuned
  { id: D3, name: '이벤트 출석', type: 'event-weekly', kind: 'check' },
  // D2 dropped
] };
now = KST('2026-12-14T10:00:00');
st.setCount(B, D1, 2);
st = S.create({ file, presets: P2, now: () => now });
const r1 = st.rows(B).find((r) => r.id === D1);
t.check('renamed / retuned default: the same placement, the new name and goal, progress kept', r1 && r1.name === '던전 (일반)' && r1.goal === 5 && r1.n === 2 && !r1.gone);
const r2 = st.rows(B).find((r) => r.id === D2);
t.check('a dropped default: still in the list, 더 이상 제공 안 함, kept (no exception)', r2 && r2.gone && r2.name === '더 이상 제공 안 함' && !r2.done);
t.check('...it takes no progress, can be removed', !st.toggle(B, D2).ok && st.unplace(B, D2).ok);
t.check('...the copy made from it lives on', st.task(clone.id) && st.task(clone.id).from === D1);
t.check('an unknown id in the file does not break the view', (() => { st.data().lists[B].push({ id: 'default-gone', level: 'must' }); return st.rows(B).some((r) => r.gone); })());

// ---------------------------------------------------------------- an app task retuned by an edition (뱅가드 브리치 3 -> 수행형 1)
{
  const f2 = path.join(dir, 'retune.json');
  const E1 = { edition: 1, items: [{ id: D1, name: 'v', type: 'weekly', kind: 'count', goal: 3 }, { id: D2, name: 's', type: 'weekly', kind: 'count', goal: 1 },
    { id: D3, name: 'b', type: 'daily', kind: 'count', goal: 1 }] };
  const E2 = { edition: 2, items: [{ id: D1, name: 'v', type: 'weekly', kind: 'check' }, { id: D2, name: 's', type: 'weekly', kind: 'count', goal: 7 },
    { id: D3, name: 'b', type: 'daily', kind: 'check' }] };
  let a = S.create({ file: f2, presets: E1, now: () => now });
  const [X, Y] = a.view().chars.map((c) => c.id);
  for (const c of [X, Y]) for (const id of [D1, D2, D3]) a.place(c, id);
  a.setCount(X, D1, 2); a.setCount(Y, D1, 3); a.setCount(X, D2, 1); a.setCount(X, D3, 1);
  a = S.create({ file: f2, presets: E2, now: () => now });
  t.check('edition: 수량형 2/3 -> 수행형: not done (0); 3/3 -> done (1)', a.count(X, D1) === 0 && a.count(Y, D1) === 1);
  t.check('edition: goal 1 -> 7 (done 1/1): the count kept, 1/7', a.count(X, D2) === 1 && !a.rows(X).find((r) => r.id === D2).done);
  t.check('edition: 수량형 1/1 -> 수행형 (검은 구멍 일일): still done', a.count(X, D3) === 1);
  a.bump(X, D2, 1);
  t.check('...counting on from there: 2/7, kept under the new goal', a.count(X, D2) === 2 && a.data().progress[X][D2].g === 7);
}

// ---------------------------------------------------------------- a first colour (presets edition 3)
{
  const fc = path.join(dir, 'colours.json');
  const C1 = { edition: 3, items: [{ id: D1, name: '레이드', type: 'weekly', kind: 'check', color: 'red' }, { id: D2, name: '목표', type: 'goal', kind: 'check' }] };
  let a = S.create({ file: fc, presets: C1, now: () => now });
  t.check('an app task\'s first colour shows when the user picked none', a.task(D1).color === 'red' && a.task(D2).color === null);
  a.setLook(D1, { color: null });
  t.check('...기본 (the text colour) picked over it: kept as a choice (none), not the first colour', a.task(D1).color === null && a.data().looks[D1].color === 'none');
  a.setLook(D1, { color: 'red' });
  t.check('...picking its own colour again: nothing kept', !a.data().looks[D1]);
  a.setLook(D1, { color: 'teal' });
  const C2 = { edition: 4, items: [{ ...C1.items[0], color: 'blue' }, C1.items[1]] };
  a = S.create({ file: fc, presets: C2, now: () => now });
  t.check('a later edition changes the first colour: the user\'s pick still wins', a.task(D1).color === 'teal');
  a.setLook(D1, { color: 'blue' });
  t.check('...back to the (new) own colour: nothing kept, follows editions again', !a.data().looks[D1] && a.task(D1).color === 'blue');
  const v = a.addVariant(D1, '보스');
  t.check('a 메모 변형 starts with the app task\'s colour (and follows it)', a.task(v.id).color === 'blue' && !a.data().looks[v.id]);
}

// ---------------------------------------------------------------- 메모 변형 (an app task + a memo)
{
  const fv = path.join(dir, 'variants.json');
  const R1 = { edition: 1, items: [{ id: D1, name: '레이드', type: 'weekly', kind: 'count', goal: 1, icon: 'raid' }, { id: D2, name: '어비스', type: 'weekly', kind: 'check' }] };
  let a = S.create({ file: fv, presets: R1, now: () => now });
  const [X, Y] = a.view().chars.map((c) => c.id);
  a.setLook(D1, { color: 'red' });
  const v1 = a.addVariant(D1, '화이트 서큐버스');
  const v2 = a.addVariant(D1, '다른 보스');
  const tv = a.task(v1.id);
  t.check('메모 붙여 복제: a custom id, base = the app task, its name / type / goal, its memo', v1.ok && S.isCustom(v1.id) && tv.base === D1 && tv.variant
    && tv.name === '레이드' && tv.type === 'weekly' && tv.goal === 1 && tv.memo === '화이트 서큐버스' && !tv.builtin);
  t.check('...its look starts as the app task\'s (icon, colour)', tv.icon === 'raid' && tv.color === 'red');
  t.check('...only on an app task', !a.addVariant(v1.id, 'x').ok && !a.addVariant('default-nope', 'x').ok);
  for (const id of [D1, v1.id, v2.id]) a.place(X, id);
  a.place(Y, v1.id);
  t.check('the app task and two of its variants on one character; one variant on another', a.rows(X).length === 3 && a.rows(Y).length === 1);
  a.editTask(v1.id, { name: '바꿈', type: 'daily', kind: 'count', goal: 9, memo: '화이트 서큐버스 하드' });
  const e1 = a.task(v1.id);
  t.check('a variant edits its memo only (name / type / goal stay the app task\'s)', e1.memo === '화이트 서큐버스 하드' && e1.name === '레이드' && e1.type === 'weekly' && e1.goal === 1);
  t.check('...its look is its own', a.setLook(v1.id, { color: 'teal' }).ok && a.task(v1.id).color === 'teal' && a.task(D1).color === 'red');
  a.setCount(X, v1.id, 1);
  // a newer edition: the app task retuned (goal 1 -> 3) - the variant follows, progress kept by the integer rule
  const R2 = { edition: 2, items: [{ id: D1, name: '레이드 (노멀)', type: 'weekly', kind: 'count', goal: 3, icon: 'raid' }, R1.items[1]] };
  a = S.create({ file: fv, presets: R2, now: () => now });
  const e2 = a.task(v1.id);
  t.check('edition 2 renames / retunes the app task: the variant follows (name, goal), its memo stays', e2.name === '레이드 (노멀)' && e2.goal === 3 && e2.memo === '화이트 서큐버스 하드');
  t.check('...the count kept by the same rule as any 수량형 retune (1/1 -> 1/3)', a.count(X, v1.id) === 1);
  t.check('...the snapshot in the file updated too', JSON.parse(fs.readFileSync(fv, 'utf8')).custom.find((c) => c.id === v1.id).name === '레이드 (노멀)');
  const c2 = a.cloneTask(v1.id);
  t.check('a variant copied: another variant of the same app task, the memo and look along', c2.ok && a.task(c2.id).base === D1 && a.task(c2.id).memo === '화이트 서큐버스 하드'
    && a.task(c2.id).color === 'teal');
  // a later edition drops the app task: the variant stays, greyed, as it last was
  const R3 = { edition: 3, items: [R1.items[1]] };
  a = S.create({ file: fv, presets: R3, now: () => now });
  const g = a.rows(X).find((r) => r.id === v1.id);
  t.check('the app task dropped: the variant still listed, greyed, its last name and memo', g && g.gone && g.name === '레이드 (노멀)' && g.memo === '화이트 서큐버스 하드');
  t.check('...takes no progress, can be removed', !a.toggle(X, v1.id).ok && a.removeTask(v1.id).ok && !a.rows(Y).some((r) => r.id === v1.id));
}

// ---------------------------------------------------------------- an app task changes its type (사냥터 주간 5 -> 일간 수행형)
{
  const ft = path.join(dir, 'type-change.json');
  const T1 = { edition: 2, items: [{ id: D1, name: '사냥터', type: 'weekly', kind: 'count', goal: 5 }] };
  const T2 = { edition: 3, items: [{ id: D1, name: '사냥터', type: 'daily', kind: 'check' }] };
  let tnow = KST('2026-12-01T10:00:00');            // a Tuesday: the week began Monday 06:00, the day today 06:00
  let a = S.create({ file: ft, presets: T1, now: () => tnow });
  const [X, Y] = a.view().chars.map((c) => c.id);
  a.place(X, D1); a.place(Y, D1);
  a.setCount(X, D1, 5); a.setCount(Y, D1, 2);
  a = S.create({ file: ft, presets: T2, now: () => tnow });
  t.check('주간 -> 일간: the cycle follows the new type - kept in this week (Monday), read today: a new day, 0', a.count(X, D1) === 0 && a.count(Y, D1) === 0);
  a.toggle(X, D1);
  t.check('...checked today: done, kept under the new kind and period', a.count(X, D1) === 1 && a.data().progress[X][D1].k === 'check' && a.data().progress[X][D1].g === 1);
  tnow = KST('2026-12-02T06:00:00');
  t.check('...the next day at 06:00: 0 again (일간)', a.count(X, D1) === 0);
  // on the Monday itself the week and the day start at the same moment: the integer rule then
  const fm = path.join(dir, 'type-change-monday.json');
  tnow = KST('2026-11-30T10:00:00');
  a = S.create({ file: fm, presets: T1, now: () => tnow });
  const [Z, Q] = a.view().chars.map((c) => c.id);
  a.place(Z, D1); a.place(Q, D1);
  a.setCount(Z, D1, 5); a.setCount(Q, D1, 2);
  a = S.create({ file: fm, presets: T2, now: () => tnow });
  t.check('...on a Monday (same period start): the integer rule - 5/5 done stays done, 2/5 stays not done', a.count(Z, D1) === 1 && a.count(Q, D1) === 0);
}

// ---------------------------------------------------------------- 모아보기 · progress (the fill)
const R = (type, n, goal, level = 'must', extra = {}) => ({ type, n, goal, pct: Math.min(1, n / goal), done: n >= goal, level, gone: false, past: false, ...extra });
const sample = [R('daily', 3, 7), R('daily', 1, 1), R('weekly', 0, 1), R('event-weekly', 1, 2), R('event', 1, 1), R('daily', 0, 1, 'want'), R('daily', 0, 1, 'skip'),
  R('daily', 0, 1, 'must', { gone: true }), R('event', 0, 1, 'must', { past: true })];
const pd = S.progress(sample, 'daily');
t.check('일일: 일간 필수 only, each row the same weight (3/7 and 1/1 -> mean)', pd.total === 2 && pd.done === 1 && Math.abs(pd.pct - (3 / 7 + 1) / 2) < 1e-9);
const pw = S.progress(sample, 'weekly');
t.check('주간: 주간 + 이벤트(주간)', pw.total === 2 && Math.abs(pw.pct - 0.25) < 1e-9);
const pa = S.progress(sample, 'all');
t.check('모두: events and goals too; 관심 / 안 함 / gone / past left out', pa.total === 5 && pa.done === 2);
t.check('nothing to count: pct null', S.progress([R('daily', 0, 1, 'want')], 'daily').pct === null);
t.check('a row over its goal fills 100 % (never more)', S.progress([R('daily', 9, 3)], 'all').pct === 1);
const vc = st.view().chars.find((c) => c.id === B);
t.check('the view carries each character\'s progress for every 모아보기 and each row\'s own', vc.prog && 'all' in vc.prog && 'weekly' in vc.prog && 'daily' in vc.prog
  && vc.rows.every((r) => typeof r.pct === 'number'));

// ---------------------------------------------------------------- 내보내기 / 가져오기
const exp = st.exportData();
const other = path.join(dir, 'other.json');
const st2 = S.create({ file: other, presets: P2, now: () => now });
t.check('가져오기: refuses what is not ours', !st2.importData({ hello: 1 }).ok && !st2.importData(null).ok);
const imp = st2.importData(JSON.parse(JSON.stringify(exp)));
t.check('가져오기: the exported data in place', imp.ok && st2.view().chars.map((c) => c.name).join() === st.view().chars.map((c) => c.name).join()
  && JSON.parse(fs.readFileSync(other, 'utf8')).version === S.SCHEMA);

// ---------------------------------------------------------------- a broken file
fs.writeFileSync(path.join(dir, 'broken.json'), '{not json');
const st3 = S.create({ file: path.join(dir, 'broken.json'), presets: P2, now: () => now });
t.check('a broken file: a fresh start, no exception', st3.view().chars.length === 2);
t.check('...the broken one kept aside (.broken), the fresh one written', fs.readFileSync(path.join(dir, 'broken.json.broken'), 'utf8') === '{not json'
  && JSON.parse(fs.readFileSync(path.join(dir, 'broken.json'), 'utf8')).version === S.SCHEMA);
const fresh = path.join(dir, 'fresh.json');
const ids1 = S.create({ file: fresh, presets: P2 }).view().chars.map((c) => c.id).join();
t.check('a first start is written at once: the same character ids next time', S.create({ file: fresh, presets: P2 }).view().chars.map((c) => c.id).join() === ids1
  && !fs.existsSync(`${fresh}.broken`));

fs.rmSync(dir, { recursive: true, force: true });
process.exit(t.done() ? 0 : 1);
