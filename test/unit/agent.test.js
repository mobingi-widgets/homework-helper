// src/agent-commands.js - the agent channel's commands (user 2026-12-02) on the real store in a temp folder; op = a
// stand-in for main.js doOp (the same store calls). No Electron, no game.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const t = require('../lib/check')();
const storeLib = require('../../src/store');
const agentCommands = require('../../src/agent-commands');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-agent-'));
const store = storeLib.create({ file: path.join(dir, 'homework.json'), presets: path.join(__dirname, '..', '..', 'src', 'presets.json') });
store.load();
let current = store.view().chars[0].id;
let sync = false;
let redraws = 0;
const OPS = {
  set: (a) => store.setCount(a.char, a.id, a.n), bump: (a) => store.bump(a.char, a.id, a.by),
  level: (a) => store.setLevelMany(a.char, a.ids, a.level), place: (a) => store.place(a.char, a.id),
  remove: (a) => store.unplaceMany(a.char, a.ids), rename: (a) => store.renameChar(a.char, a.name),
  'char-add': (a) => store.addChar(a.name), 'task-edit': (a) => store.editTask(a.id, a.fields),
  'task-save': (a) => { const r = store.addTask(a.fields); if (r.ok && a.place) store.place(a.char, r.id); return r; },
};
const cmds = Object.fromEntries(agentCommands.create({
  view: () => store.view(), current: () => current, store,
  op: (a) => { redraws += 1; return OPS[a.op](a); },
  remove: (fn) => { redraws += 1; return fn(); },
  select: (id) => { current = id; }, charSync: () => ({ on: sync }), setCharSync: (on) => { sync = on; },
}).map((c) => [c.name, c]));
const run = (name, args = {}) => cmds[name].handler(args, { by: 'test' });
const throws = (what, fn, code) => {
  try { fn(); t.check(what, false, 'no throw'); } catch (e) { t.check(what, e.code === code, `${e.code}: ${e.message}`); }
};

try {
  const chars = run('characters');
  t.check('characters: two tabs to start, the current one', chars.chars.length === 2 && chars.current === current);
  const added = run('character.add', { name: '창고캐' });
  t.check('character.add', added.name === '창고캐' && run('characters').chars.length === 3);
  t.check('character.rename', run('character.rename', { char: '창고캐', name: '보관' }).name === '보관');
  t.check('character.select by name', run('character.select', { char: '보관' }).current === added.id && current === added.id);

  const made = run('task.add', { name: '매일 상자', type: 'daily', kind: 'count', goal: 3, char: added.id });
  t.check('task.add placed in the list', run('tasks', { char: added.id }).tasks.some((r) => r.id === made.id && r.level === '필수'));
  t.check('task.set delta', run('task.set', { char: added.id, task: made.id, delta: 2 }).value === 2);
  const full = run('task.set', { char: added.id, task: made.id, value: 9 });
  t.check('task.set value clamps to the goal', full.value === 3 && full.done);
  t.check('progress counts it', run('tasks', { char: added.id, view: 'daily' }).progress.done === 1);
  throws('task.set: one of done/value/delta', () => run('task.set', { char: added.id, task: made.id, done: true, value: 1 }), 'bad_args');
  t.check('task.mark 관심', run('task.mark', { char: added.id, task: made.id, level: '관심' }).level === '관심');
  t.check('task.edit', run('task.edit', { task: made.id, name: '매일 상자 2' }).name === '매일 상자 2');

  const builtin = run('catalog').find((c) => c.builtin);
  throws('an app task cannot be edited', () => run('task.edit', { task: builtin.id, name: 'x' }), 'bad_args');
  throws('an app task cannot be deleted', () => run('task.delete', { task: builtin.id }), 'bad_args');
  t.check('task.place an app task', run('task.place', { char: added.id, task: builtin.id }).placed === builtin.name);
  t.check('task.unplace needs --yes (requiresConfirm + preview)', cmds['task.unplace'].requiresConfirm &&
    /빼고 진행 기록/.test(cmds['task.unplace'].preview({ char: added.id, task: builtin.id })));
  t.check('task.unplace', run('task.unplace', { char: added.id, task: builtin.id }).removed === builtin.name);

  t.check('task.delete preview names the lists', /캐릭터 1명/.test(cmds['task.delete'].preview({ task: made.id })));
  t.check('task.delete', run('task.delete', { task: made.id }).deleted === '매일 상자 2' && !run('catalog').some((c) => c.id === made.id));
  t.check('character.delete', cmds['character.delete'].requiresConfirm && run('character.delete', { char: added.id }).deleted === '보관');
  throws('an unknown character', () => run('tasks', { char: 'nope' }), 'bad_args');
  t.check('charsync.toggle', run('charsync.toggle', { on: 'on' }).on && run('charsync').on);
  t.check('reset.next ISO times', Object.values(run('reset.next')).every((v) => !Number.isNaN(Date.parse(v))));
  t.check('every change went through the screen\'s path (redraws)', redraws >= 10, String(redraws));
  t.check('no paid command', Object.values(cmds).every((c) => c.kind !== 'paid'));
  t.check('every requiresConfirm has a preview', Object.values(cmds).every((c) => !c.requiresConfirm || typeof c.preview === 'function'));
} catch (e) {
  t.fail('agent commands', e);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(t.done() ? 0 : 1);
