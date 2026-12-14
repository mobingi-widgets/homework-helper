// 비축형 (user 12-15): store.js - a 목표 task only, an item and where to add up, done only by a click (만족 is not done),
// back to 수행형 when the type changes; stockread.js - get_my_info + get_items rounds on a stand-in connector: the
// account's count for every tab, the character's for the linked tab or else the tab in view (not one linked to another
// character, not one last written for another character until a tab is picked), a character changed mid-round keeps
// nothing, the connector off / blocked / no game; agent-commands.js - task.add / tasks / task.set for 비축형.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SRC } = require('../lib/env');
const S = require(path.join(SRC, 'store.js'));
const R = require(path.join(SRC, 'stockread.js'));
const charlinks = require(path.join(SRC, 'charlinks.js'));
const agentCommands = require(path.join(SRC, 'agent-commands.js'));
const t = require('../lib/check')();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-stock-'));
const P = { edition: 1, items: [] };

(async () => { try {
  // ---------------------------------------------------------------- store
  let stockFor = () => null;
  const store = S.create({ file: path.join(dir, 'homework.json'), presets: P, stock: (cid, task) => stockFor(cid, task) });
  store.load();
  const [A, B] = store.view().chars.map((c) => c.id);
  const add = (f) => store.addTask({ name: '강철괴 2천 개', type: 'goal', kind: 'stock', item: '강철괴', goal: 2000, ...f });
  const r1 = add({});
  t.check('a 비축형 목표 is kept with its item, goal and (by default) all three places', r1.ok && store.task(r1.id).kind === 'stock' && store.task(r1.id).item === '강철괴'
    && store.task(r1.id).goal === 2000 && store.task(r1.id).sources.join() === S.SOURCES.join(), JSON.stringify(store.task(r1.id)));
  t.check('no item: refused with the form\'s words', add({ item: '' }).why === '아이템을 고르세요');
  t.check('no place to add up: refused', add({ sources: [] }).why === '합산할 곳을 하나 이상 고르세요');
  t.check('places: only the known ones, in order', store.task(add({ sources: ['account_storage', 'x', 'inventory'] }).id).sources.join() === 'inventory,account_storage');
  t.check('another type: 비축형 becomes 수행형 (no item kept)', (() => { const r = add({ type: 'weekly' }); const k = store.task(r.id); return k.kind === 'check' && !k.item && !k.goal; })());
  t.check('a goal over 999 is fine for 비축형 (up to 9,999,999)', store.task(add({ goal: 50000000 }).id).goal === S.STOCK_MAX);

  store.place(A, r1.id);
  stockFor = (cid) => (cid === A ? { have: 2130, parts: { inventory: 10, character_storage: 20, account_storage: 2100 }, at: 1, state: 'live' } : null);
  let row = store.view().chars[0].rows.find((x) => x.id === r1.id);
  t.check('a row: the count from stockread, goal 2,000, not done at 만족', row.n === 2130 && row.goal === 2000 && !row.done && row.item === '강철괴' && row.stock.state === 'live');
  let prog = store.view().chars[0].prog.all;
  t.check('만족 counts as not done: the tab\'s progress is under 100 % and 0 done', prog.done === 0 && prog.pct < 1 && prog.pct > 0.9, JSON.stringify(prog));
  store.toggle(A, r1.id);
  row = store.view().chars[0].rows.find((x) => x.id === r1.id);
  prog = store.view().chars[0].prog.all;
  t.check('a click marks it done (and the progress full)', row.done && prog.done === 1 && prog.pct === 1);
  stockFor = () => ({ have: 5, parts: { inventory: 5 }, at: 1, state: 'live' });
  t.check('done stays done whatever the count says', store.view().chars[0].rows.find((x) => x.id === r1.id).done);
  store.toggle(A, r1.id);
  t.check('a click again: back to what the count says', !store.view().chars[0].rows.find((x) => x.id === r1.id).done);
  store.place(B, r1.id);
  stockFor = () => null;
  row = store.view().chars[1].rows.find((x) => x.id === r1.id);
  t.check('not counted yet: no number, an empty fill', row.n === null && row.pct === 0 && !row.done);

  store.toggle(A, r1.id);
  const e1 = store.editTask(r1.id, { type: 'event' });
  const k1 = store.task(r1.id);
  t.check('edited to another type: 수행형, done kept', e1.ok && k1.kind === 'check' && !k1.item && store.count(A, r1.id) === 1, JSON.stringify(k1));
  store.editTask(r1.id, { type: 'goal', kind: 'stock', item: '합금강괴', goal: 500 });
  t.check('back to 비축형: its new item, done still kept', store.task(r1.id).item === '합금강괴' && store.count(A, r1.id) === 1);
  const cl = store.cloneTask(r1.id);
  t.check('내 숙제로 복제 keeps the item and places', cl.ok && store.task(cl.id).kind === 'stock' && store.task(cl.id).item === '합금강괴' && store.task(cl.id).sources.length === 3);
  const back = S.create({ file: path.join(dir, 'homework.json'), presets: P });
  back.load();
  t.check('saved and read back', back.task(r1.id).kind === 'stock' && back.task(r1.id).goal === 500);

  // ---------------------------------------------------------------- stockread
  const counted = R.countItems([
    { DisplayName: '강철괴', Location: 'inventory', Count: 3 }, { DisplayName: '강철괴', Location: 'inventory', Count: 4 },
    { DisplayName: '강철괴', Location: 'account_storage', Count: 100 }, { DisplayName: '<color=#FFF>강철괴</color>', Location: 'character_storage', Count: 2 },
    { DisplayName: '철괴', Location: 'inventory', Count: 50 }], new Set(['강철괴', '목재']));
  t.check('get_items: summed by place, colour tags off, only the names asked for, 0 when none', JSON.stringify(counted.get('강철괴')) === '{"inventory":7,"character_storage":2,"account_storage":100}'
    && counted.get('목재').inventory === 0 && !counted.has('철괴'));

  const ME = { Title: '시험 칭호 가', RealmName: '시험 서버' };
  const YOU = { Title: '시험 칭호 나', RealmName: '시험 서버' };
  let answers;
  let calls = [];
  const run = async (c) => {
    calls.push(c);
    const a = answers[c];
    const v = typeof a === 'function' ? a() : a;
    if (v instanceof Error) throw v;
    return v;
  };
  const links = charlinks.create({ file: path.join(dir, 'charlinks.json') });
  let visible = 'T1';
  let game = true;
  let clock = 1000;
  let reads = 0;
  const rd = R.create({ file: path.join(dir, 'stockreads.json'), run, wanted: () => new Set(['강철괴']), game: () => game, visible: () => visible,
    links, onRead: () => { reads += 1; }, now: () => clock, setTimer: () => 0, clearTimer: () => {} });
  const items = (inv, chr, acc) => [{ DisplayName: '강철괴', Location: 'inventory', Count: inv }, { DisplayName: '강철괴', Location: 'character_storage', Count: chr }, { DisplayName: '강철괴', Location: 'account_storage', Count: acc }];
  const task = { item: '강철괴', sources: S.SOURCES };
  const acctOnly = { item: '강철괴', sources: ['account_storage'] };

  answers = { get_my_info: ME, get_items: items(10, 20, 300) };
  await rd.round();
  t.check('one round: who, what, who again (free reads only)', calls.join() === 'get_my_info,get_items,get_my_info' && reads === 1);
  let s = rd.of('T1', task);
  t.check('no links: the tab in view gets the character\'s counts, every place added up', s.have === 330 && s.parts.inventory === 10 && s.state === 'live', JSON.stringify(s));
  t.check('another tab: only the account\'s part is known (an account-only task counts there)', rd.of('T2', task).have === null && rd.of('T2', acctOnly).have === 300);

  clock += 15000;
  answers.get_my_info = YOU;
  answers.get_items = items(1, 2, 400);
  await rd.round();
  t.check('the character changed, the same unlinked tab in view (last written for another): not written', rd.of('T1', task).parts.inventory === 10 && rd.of('T1', task).state === 'stale'
    && rd.of('T1', acctOnly).have === 400, JSON.stringify(rd.of('T1', task)));
  rd.selected();
  clock += 15000;
  await rd.round();
  t.check('after a tab picked by hand: the tab in view takes this character\'s counts', rd.of('T1', task).have === 403 && rd.of('T1', task).state === 'live');

  links.link('T2', { title: ME.Title, realm: ME.RealmName });
  visible = 'T1';
  clock += 15000;
  answers.get_my_info = ME;
  answers.get_items = items(50, 0, 400);
  await rd.round();
  t.check('a tab linked to this character wins over the tab in view', rd.of('T2', task).have === 450 && rd.of('T1', task).parts.inventory === 1);
  links.link('T1', { title: ME.Title, realm: ME.RealmName });
  links.unlink('T2');
  links.link('T2', { title: YOU.Title, realm: YOU.RealmName });
  answers.get_my_info = { Title: '시험 칭호 다', RealmName: '시험 서버' };
  answers.get_items = items(777, 0, 400);
  visible = 'T2';
  rd.selected();
  clock += 15000;
  await rd.round();
  t.check('the tab in view linked to another character: not written (even after a pick)', rd.of('T2', task).parts.inventory === 50 && rd.of('T1', task).parts.inventory !== 777);

  let n = 0;
  answers.get_my_info = () => (n++ ? YOU : ME);
  answers.get_items = items(999, 999, 999);
  const before = JSON.stringify(rd.data());
  clock += 15000;
  await rd.round();
  t.check('the character changed mid-round: nothing kept', JSON.stringify(rd.data()) === before);

  answers.get_my_info = Object.assign(new Error('exit 5'), { status: 'off' });
  await rd.round();
  s = rd.of('T1', task);
  t.check('connector off: lost, why in the approved words, the last count kept', s.state === 'lost' && s.why === R.WHY.off && s.have != null, JSON.stringify(s));
  answers.get_my_info = Object.assign(new Error('blocked'), { status: 'blocked' });
  await rd.round();
  t.check('the game\'s hourly check (blocked): a skipped round, the state as it was', rd.status() === 'off');
  game = false;
  answers.get_my_info = ME;
  calls = [];
  await rd.round();
  t.check('no game window: no call, lost with "게임이 꺼져 있습니다."', !calls.length && rd.of('T1', task).why === R.WHY.nogame);
  game = true;
  const empty = R.create({ file: path.join(dir, 'none.json'), run, wanted: () => new Set(), game: () => true, visible: () => 'T1', links, setTimer: () => 0, clearTimer: () => {} });
  calls = [];
  await empty.round();
  t.check('no 비축형 anywhere: nothing read', !calls.length);
  const again = R.create({ file: path.join(dir, 'stockreads.json'), run, wanted: () => new Set(['강철괴']), game: () => true, visible: () => 'T1', links, setTimer: () => 0, clearTimer: () => {} });
  t.check('kept in stockreads.json and read back (none of the other items)', again.of('T1', task).have != null && Object.keys(again.data().account.items).join() === '강철괴');
  rd.prune(['T1']);
  t.check('a tab gone: its counts dropped', !rd.data().tabs.T2);

  // ---------------------------------------------------------------- agent channel
  const st = S.create({ file: path.join(dir, 'agent.json'), presets: P, stock: () => ({ have: 120, parts: { inventory: 120 }, at: Date.UTC(2026, 11, 15), state: 'live' }) });
  st.load();
  const cur = st.view().chars[0].id;
  const OPS = { set: (a) => st.setCount(a.char, a.id, a.n), bump: (a) => st.bump(a.char, a.id, a.by), 'task-edit': (a) => st.editTask(a.id, a.fields),
    'task-save': (a) => { const r = st.addTask(a.fields); if (r.ok && a.place) st.place(a.char, r.id); return r; } };
  const cmds = Object.fromEntries(agentCommands.create({ view: () => st.view(), current: () => cur, store: st, op: (a) => OPS[a.op](a), remove: (fn) => fn(),
    select: () => {}, charSync: () => ({ on: false }), setCharSync: () => {} }).map((c) => [c.name, c]));
  const call = (name, args) => cmds[name].handler(args, { by: 'test' });
  const made = call('task.add', { name: '목재 비축', type: 'goal', kind: 'stock', item: '목재', goal: 100, sources: 'inventory,account_storage', char: cur });
  const listed = call('tasks', { char: cur }).tasks.find((x) => x.id === made.id);
  t.check('agent: task.add 비축형, tasks shows its count and state', listed && listed.kind === 'stock' && listed.item === '목재' && listed.sources.join() === 'inventory,account_storage'
    && listed.stock.have === 120 && listed.stock.state === 'satisfied' && listed.done === false, JSON.stringify(listed));
  let threw = null;
  try { call('task.set', { char: cur, task: made.id, value: 5 }); } catch (e) { threw = e.code; }
  t.check('agent: 비축형 takes --done only', threw === 'bad_args');
  t.check('agent: --done true marks it done', call('task.set', { char: cur, task: made.id, done: true }).done === true);
  try { call('task.add', { name: 'x', type: 'goal', kind: 'stock', item: '목재', sources: 'bag' }); threw = null; } catch (e) { threw = e.code; }
  t.check('agent: an unknown place refused', threw === 'bad_args');
  const ed = call('task.edit', { task: made.id, type: 'weekly' });
  t.check('agent: another type -> 수행형, said in the answer', ed.kind === 'check' && /수행형으로/.test(ed.note || ''));
} catch (e) {
  t.fail('stock', e);
}
process.exit(t.done() ? 0 : 1);
})();
