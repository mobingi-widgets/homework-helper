// The user's data lives on through every version (user 2026-11-30): every old shape in test/fixtures (homework-v<n>.json,
// made by that version's own store.js with made-up data - v1 = e7c1732) comes up to the newest with nothing lost, a copy
// of the old file kept first (.v<n>.bak, the newest 3); a file from a newer version is read, never written.
// v1 -> 2 in particular (presets edition 2): 뱅가드 브리치 2/3 -> 수행형 not done, 3/3 -> done; 소환결계 1/1 -> 불길한 소환의
// 결계 1/7 (not done); 검은 구멍 1/1 -> 검은 구멍 (일일) done, 검은 구멍 (주간) placed right after it.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, SRC } = require('../lib/env');
const S = require(path.join(SRC, 'store.js'));
const M = require(path.join(SRC, 'migrations.js'));
const t = require('../lib/check')();

const FIX = path.join(ROOT, 'test', 'fixtures');
const PRESETS = path.join(SRC, 'presets.json');
const now = Date.parse('2026-11-30T12:00:00+09:00');     // the fixtures were made at this moment (their periods)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-migrate-'));
const fixtures = fs.readdirSync(FIX).filter((f) => /^homework-v\d+\.json$/.test(f)).sort();
t.check('fixtures: one for every older shape (v1 .. v' + (M.SCHEMA - 1) + ')', [...Array(M.SCHEMA - 1)].every((_, i) => fixtures.includes(`homework-v${i + 1}.json`)), fixtures.join());

for (const f of fixtures) {
  const v = Number(/v(\d+)/.exec(f)[1]);
  const file = path.join(dir, `${f}.homework.json`);
  const before = fs.readFileSync(path.join(FIX, f));
  fs.writeFileSync(file, before);
  const old = JSON.parse(before);
  const st = S.create({ file, presets: PRESETS, now: () => now });
  const d = st.load();
  t.check(`${f}: brought up to v${M.SCHEMA}, written`, d.version === M.SCHEMA && JSON.parse(fs.readFileSync(file, 'utf8')).version === M.SCHEMA
    && (v === M.SCHEMA || (st.migrated() && st.migrated().from === v)));
  if (v < M.SCHEMA) t.check(`${f}: the old file kept first, byte for byte (.v${v}.bak)`, fs.readFileSync(`${file}.v${v}.bak`).equals(before));
  t.check(`${f}: the characters (ids, names, order) as they were`, JSON.stringify(d.chars) === JSON.stringify(old.chars));
  t.check(`${f}: the user's own tasks and looks as they were`, JSON.stringify(d.custom) === JSON.stringify(old.custom) && JSON.stringify(d.looks) === JSON.stringify(old.looks));
  const lost = Object.entries(old.lists).flatMap(([cid, l]) => l.filter((e) => !(d.lists[cid] || []).some((x) => x.id === e.id && x.level === e.level)).map((e) => e.id));
  t.check(`${f}: every placement (and its level) still there`, lost.length === 0, lost.join());
  const lostP = Object.entries(old.progress).flatMap(([cid, per]) => Object.keys(per).filter((id) => !(d.progress[cid] || {})[id]));
  t.check(`${f}: every progress record still there`, lostP.length === 0, lostP.join());
  t.check(`${f}: the view comes up with no error`, (() => { try { return st.view().chars.length === old.chars.length; } catch { return false; } })());
  const again = S.create({ file, presets: PRESETS, now: () => now });
  again.load();
  t.check(`${f}: read again - nothing more to bring up, no new copy`, !again.migrated() && fs.readdirSync(dir).filter((x) => x.startsWith(path.basename(file)) && x.endsWith('.bak')).length === (v < M.SCHEMA ? 1 : 0));
}

// ---------------------------------------------------------------- v1 -> 2, what it means
{
  const file = path.join(dir, 'v1-check.json');
  fs.copyFileSync(path.join(FIX, 'homework-v1.json'), file);
  const st = S.create({ file, presets: PRESETS, now: () => now });
  st.load();
  const v = st.view();
  const ch = (name) => v.chars.find((c) => c.name === name);
  const A = ch('본캐');
  const B = ch('부캐');
  const row = (c, id) => c.rows.find((r) => r.id === id);
  const VANG = 'default-2a974c23-509e-4856-98bc-0fd67bbc9a2e';
  const SUMMON = 'default-889916b6-c39e-46d5-bfc1-f9953abf3d16';
  t.check('뱅가드 브리치 (3 -> 수행형 1): 2/3 not done stays not done, 3/3 done stays done', row(A, VANG).n === 0 && !row(A, VANG).done && row(B, VANG).done);
  t.check('소환결계 -> 불길한 소환의 결계 (1 -> 7): 1/1 becomes 1/7, the count kept', row(A, SUMMON).n === 1 && row(A, SUMMON).goal === 7 && !row(A, SUMMON).done
    && row(A, SUMMON).name === '불길한 소환의 결계');
  t.check('검은 구멍 -> 검은 구멍 (일일), 수행형: 1/1 done stays done', row(A, M.BLACK_HOLE_DAILY).done && row(A, M.BLACK_HOLE_DAILY).name === '검은 구멍 (일일)');
  const idsA = A.rows.map((r) => r.id);
  const idsB = B.rows.map((r) => r.id);
  t.check('검은 구멍 (주간) placed right after it, the same level, for every character that had it',
    idsA.indexOf(M.BLACK_HOLE_WEEKLY) === idsA.indexOf(M.BLACK_HOLE_DAILY) + 1 && idsB.indexOf(M.BLACK_HOLE_WEEKLY) === idsB.indexOf(M.BLACK_HOLE_DAILY) + 1
    && !ch('부캐2').rows.some((r) => r.id === M.BLACK_HOLE_WEEKLY));
  const deliv = A.rows.find((r) => r.name === '납품');
  const coin = A.rows.find((r) => r.name === '은동전 모두 쓰기');
  t.check('the user\'s own tasks: progress as it was (납품 4/5, 은동전 done), look kept', deliv.n === 4 && deliv.goal === 5 && coin.done && coin.color === 'gold' && coin.icon === 'cashshop');
  t.check('unchanged progress where the task kept its kind (일일 미션 보상 done, 레이드 colour); 던전 (3 -> 수행형, edition 3): 2/3 not done stays not done', A.rows.find((r) => r.name === '던전').n === 0 && !A.rows.find((r) => r.name === '던전').done
    && A.rows.find((r) => r.name === '일일 미션 보상').done && A.rows.find((r) => r.name === '레이드').color === 'red');
  const P3 = JSON.parse(fs.readFileSync(PRESETS, 'utf8'));
  const colourOf = (name) => (P3.items.find((i) => i.name === name) || {}).color;
  t.check('presets edition 3 first colours: an app task the user never coloured takes it (던전 blue, 검은 구멍 violet)',
    A.rows.find((r) => r.name === '던전').color === colourOf('던전') && colourOf('던전') === 'blue' && row(A, M.BLACK_HOLE_DAILY).color === 'violet');
  t.check('...a colour the user picked stays (레이드: red picked; 은동전: gold)', A.rows.find((r) => r.name === '레이드').color === 'red' && coin.color === 'gold');
  st.bump(A.id, VANG, 1);
  t.check('...and it goes on from there (뱅가드 checked now)', st.count(A.id, VANG) === 1);
}

// ---------------------------------------------------------------- presets edition 3 on a v2 file: 심층 던전 3 -> (주간) 수행형
{
  const DEEP = 'default-1d95dd8f-8ffd-46d4-9296-73a3308e29ce';
  const ALCH = 'default-5174fc3c-7712-4a94-a00d-4291019794e9';     // 연금술 (일간 3 -> 수행형)
  const file = path.join(dir, 'deep.json');
  const raw = JSON.parse(fs.readFileSync(path.join(FIX, 'homework-v2.json'), 'utf8'));
  const [c1, c2] = raw.chars.map((c) => c.id);
  const at = Date.parse('2026-11-30T06:00:00+09:00');      // this week (the fixtures' moment is in it)
  for (const [c, n] of [[c1, 2], [c2, 3]]) {
    raw.lists[c] = [...(raw.lists[c] || []), { id: DEEP, level: 'must' }];
    raw.lists[c].push({ id: ALCH, level: 'must' });
    raw.progress[c] = { ...(raw.progress[c] || {}), [DEEP]: { n, at, k: 'count', g: 3 }, [ALCH]: { n, at: Date.parse('2026-11-30T06:00:00+09:00'), k: 'count', g: 3 } };
  }
  fs.writeFileSync(file, JSON.stringify(raw));
  const st = S.create({ file, presets: PRESETS, now: () => now });
  st.load();
  const r1 = st.rows(c1).find((r) => r.id === DEEP);
  const r2 = st.rows(c2).find((r) => r.id === DEEP);
  t.check('심층 던전 -> 심층 던전 (주간), 수행형: 2/3 not done stays not done, 3/3 done stays done', r1.name === '심층 던전 (주간)' && !r1.done && r2.done);
  const a1 = st.rows(c1).find((r) => r.id === ALCH);
  const a2 = st.rows(c2).find((r) => r.id === ALCH);
  t.check('연금술 (3 -> 수행형): 2/3 not done stays not done, 3/3 done stays done', !a1.done && a1.n === 0 && a2.done);
  t.check('...심층 던전 (일일) is offered, not put in anyone\'s list by itself', st.catalog().some((x) => x.name === '심층 던전 (일일)' && x.type === 'daily')
    && !st.rows(c1).some((r) => r.name === '심층 던전 (일일)'));
}

// ---------------------------------------------------------------- presets edition 4: 요일 던전 (12-01) on every old file
for (const f of fixtures) {
  const file = path.join(dir, `ed4-${f}`);
  fs.copyFileSync(path.join(FIX, f), file);
  const st = S.create({ file, presets: PRESETS, now: () => now });
  st.load();
  const day = st.catalog().find((x) => x.name === '요일 던전');
  t.check(`${f} with presets edition 4: 요일 던전 offered (일간 수행형, 던전 아이콘 계열), in no one's list by itself`, day && day.type === 'daily' && day.kind === 'check'
    && day.icon === 'daydungeon' && day.builtin && st.view().chars.every((c) => !c.rows.some((r) => r.id === day.id)));
}
// 검은 덩어리 정화 수량형 1 -> 수행형 (edition 4) - in use by the user on some characters: a v3 file as the installed 1.0.0
// writes it (records k: count, g: 1), 1/1 and 0/1, today
{
  const LUMP = 'default-9f2d47b0-bcf2-4fb5-9c12-beea2dbcd059';
  const file = path.join(dir, 'lump.json');
  const raw = JSON.parse(fs.readFileSync(path.join(FIX, 'homework-v2.json'), 'utf8'));
  raw.version = 3;
  const [c1, c2] = raw.chars.map((c) => c.id);
  const at = Date.parse('2026-11-30T06:00:00+09:00');      // the day the fixtures' moment is in
  for (const [c, n] of [[c1, 1], [c2, 0]]) {
    raw.lists[c] = [...(raw.lists[c] || []).filter((e) => e.id !== LUMP), { id: LUMP, level: 'must' }];
    raw.progress[c] = { ...(raw.progress[c] || {}), [LUMP]: { n, at, k: 'count', g: 1 } };
  }
  fs.writeFileSync(file, JSON.stringify(raw));
  const st = S.create({ file, presets: PRESETS, now: () => now });
  st.load();
  const r1 = st.rows(c1).find((r) => r.id === LUMP);
  const r2 = st.rows(c2).find((r) => r.id === LUMP);
  t.check('검은 덩어리 정화 (수량형 1 -> 수행형): 1/1 done stays done, 0/1 stays not done; a check now', r1.kind === 'check' && r1.done && !r2.done && r2.n === 0);
  st.toggle(c2, LUMP);
  t.check('...and it checks like any 수행형', st.count(c2, LUMP) === 1);
}
t.check('presets edition 4: 요일 던전 right after 던전', (() => { const it = JSON.parse(fs.readFileSync(PRESETS, 'utf8')).items.map((i) => i.name); return it.indexOf('요일 던전') === it.indexOf('던전') + 1; })());

// ---------------------------------------------------------------- backups: the newest 3
{
  const file = path.join(dir, 'many.json');
  for (let i = 0; i < 5; i += 1) {
    const raw = JSON.parse(fs.readFileSync(path.join(FIX, 'homework-v1.json'), 'utf8'));
    fs.writeFileSync(file, JSON.stringify(raw));
    // (pretend older shapes one after another: the same v1, each migration makes a .v1.bak - keep the newest 3 of all)
    fs.writeFileSync(`${file}.v${10 + i}.bak`, 'x');
    const tt = Date.now() / 1000 - 100 + i;
    fs.utimesSync(`${file}.v${10 + i}.bak`, tt, tt);
    S.create({ file, presets: PRESETS, now: () => now }).load();
  }
  const baks = fs.readdirSync(dir).filter((x) => x.startsWith('many.json.v') && x.endsWith('.bak'));
  t.check('backups: only the newest 3 kept (the latest migration among them)', baks.length === 3 && baks.includes('many.json.v1.bak'), baks.join());
}

// ---------------------------------------------------------------- the copy's time = the migration's (not the old file's)
{
  const file = path.join(dir, 'old-time.json');
  fs.copyFileSync(path.join(FIX, 'homework-v1.json'), file);
  const long = new Date('2026-01-01T00:00:00Z');
  fs.utimesSync(file, long, long);                 // the data itself is old
  for (let i = 0; i < 3; i += 1) {                 // three newer copies of something else already there
    fs.writeFileSync(`${file}.v${20 + i}.bak`, 'x');
    const tt = new Date(Date.now() - 60000 + i * 1000);
    fs.utimesSync(`${file}.v${20 + i}.bak`, tt, tt);
  }
  const t0 = Date.now();
  S.create({ file, presets: PRESETS, now: () => now }).load();
  const bak = `${file}.v1.bak`;
  t.check('the copy stamped with the moment of the migration (the old file\'s own time was months ago)', fs.existsSync(bak) && fs.statSync(bak).mtimeMs >= t0 - 2000);
  t.check('...so it is the newest: kept, the oldest other copy goes', fs.existsSync(bak) && !fs.existsSync(`${file}.v20.bak`) && fs.existsSync(`${file}.v22.bak`));
}

// ---------------------------------------------------------------- a newer version's file: read, never written
{
  const file = path.join(dir, 'newer.json');
  const raw = JSON.parse(fs.readFileSync(path.join(FIX, 'homework-v1.json'), 'utf8'));
  raw.version = M.SCHEMA + 5;
  raw.future = { something: 'new' };
  const text = JSON.stringify(raw);
  fs.writeFileSync(file, text);
  const st = S.create({ file, presets: PRESETS, now: () => now });
  st.load();
  const c = st.view().chars[0];
  t.check('a newer file: read (the characters show), marked read-only', st.view().chars.length === raw.chars.length && /읽기만/.test(st.readOnly() || ''));
  const r = st.renameChar(c.id, '바꿈');
  t.check('...a change refused (why said), not kept in memory either', !r.ok && /읽기만/.test(r.why) && st.view().chars[0].name === c.name);
  t.check('...the file untouched, byte for byte (its new fields too)', fs.readFileSync(file, 'utf8') === text);
  t.check('...an import refused too', !st.importData({ app: 'homework-helper', ...JSON.parse(text), version: M.SCHEMA }).ok && fs.readFileSync(file, 'utf8') === text);
}

// ---------------------------------------------------------------- an export from an older version imports
{
  const file = path.join(dir, 'imp.json');
  const st = S.create({ file, presets: PRESETS, now: () => now });
  st.load();
  const v1 = JSON.parse(fs.readFileSync(path.join(FIX, 'homework-v1.json'), 'utf8'));
  const r = st.importData({ app: 'homework-helper', ...v1 });
  t.check('an old export imports (brought up), what was here kept (.before-import.bak)', r.ok && st.data().version === M.SCHEMA && fs.existsSync(`${file}.before-import.bak`)
    && st.view().chars.map((x) => x.name).join() === v1.chars.map((x) => x.name).join());
  t.check('a newer export: refused', !st.importData({ app: 'homework-helper', ...v1, version: M.SCHEMA + 1 }).ok);
}

fs.rmSync(dir, { recursive: true, force: true });
process.exit(t.done() ? 0 : 1);
