// agent-commands.js - 숙제도우미's commands on the AI agent channel (user 2026-12-02; common contract:
// docs/agent-channel-design.md - the server · tokens · audit · common commands are shared/agent.js). No paid commands:
// this app spends nothing. Every change goes through the same store operations as the screen (deps.op = main.js doOp),
// so the checks and the saved file are the screen's own; the overlay redraws the same way.
//
// - read: characters · tasks · catalog · reset.next · charsync
// - free: character.select / add / rename / delete · task.set / mark / place / unplace · task.add / edit / delete ·
//   charsync.toggle   (deletes need --yes - user 12-02 D8)
// - app tasks (default-*) cannot be edited or deleted here either (the store refuses, as on the screen)
'use strict';

const LEVEL = { 필수: 'must', 관심: 'want', '안 함': 'skip', 안함: 'skip', must: 'must', want: 'want', skip: 'skip' };
const LEVEL_LABEL = { must: '필수', want: '관심', skip: '안 함' };

class AgentError extends Error {
  constructor(code, message, extra = {}) { super(message); Object.assign(this, { code, extra }); }
}
let failWith = (code, message, extra) => new AgentError(code, message, extra);
const fail = (code, message, extra) => { throw failWith(code, message, extra); };

// a store answer: { ok, why } -> the value, or bad_args with the store's own Korean reason
const ok = (r) => {
  if (!r) fail('not_now', '데이터를 아직 읽지 못했습니다.');
  if (!r.ok) fail('bad_args', r.why || '바꿀 수 없습니다.');
  return r;
};
const flag = (v) => v === true || v === 'true' || v === 'on';

// deps:
//   view() -> store.view() (chars with rows + prog, catalog, resets, types); current() -> the shown tab's id
//   op(a) -> main.js doOp({ op, ... }) (the screen's operations - saves and redraws); store -> removeChar / removeTask /
//   unplace / task (the ones the screen does after its confirm card)
//   select(id) - the tab; charSync() -> { on, current? }; setCharSync(on)
function create(deps) {
  if (deps.fail) failWith = deps.fail;
  const charOf = (id) => {
    const v = deps.view();
    const c = id ? v.chars.find((x) => x.id === id || x.name === id) : v.chars.find((x) => x.id === deps.current());
    if (!c) fail('bad_args', `캐릭터 ${id ?? ''}을(를) 찾을 수 없습니다. characters로 목록을 보세요.`);
    return c;
  };
  const taskOf = (id) => {
    const t = deps.store.task(id);
    if (!t) fail('bad_args', `숙제 ${id}을(를) 찾을 수 없습니다. catalog로 목록을 보세요.`);
    return t;
  };
  // 비축형 (user 12-15): its count as the screen shows it - state normal | satisfied (만족) | stale (another character's
  // last count) | none (not counted yet) | off (the AI connector not answering: the last count, why)
  const stockView = (r) => {
    const s = r.stock || {};
    const state = s.state === 'lost' ? 'off' : s.state === 'stale' ? 'stale' : r.n == null ? 'none' : r.n >= r.goal ? 'satisfied' : 'normal';
    return { item: r.item, sources: r.sources, stock: { have: s.have ?? null, parts: s.parts || {}, at: s.at ? new Date(s.at).toISOString() : null, state, ...(s.why ? { why: s.why } : {}) } };
  };
  const rowView = (r) => ({ id: r.id, name: r.name, type: r.type, kind: r.kind, goal: r.goal, value: r.n, done: r.done,
    level: LEVEL_LABEL[r.level] ?? r.level, memo: r.memo, due: r.due, daysLeft: r.left, gone: r.gone, ...(r.kind === 'stock' && !r.gone ? stockView(r) : {}) });
  const progView = (p) => ({ done: p.done, total: p.total, pct: p.pct == null ? null : Math.round(p.pct * 100) });
  const SOURCES = ['inventory', 'character_storage', 'account_storage'];
  const sourcesOf = (v) => {
    const list = Array.isArray(v) ? v : String(v).split(',').map((x) => x.trim()).filter(Boolean);
    const bad = list.filter((x) => !SOURCES.includes(x));
    if (bad.length) fail('bad_args', `sources는 ${SOURCES.join(' · ')} 중에서 고릅니다 (모르는 값: ${bad.join(', ')}).`);
    return list;
  };
  const fields = (args) => Object.fromEntries(['name', 'type', 'kind', 'goal', 'due', 'memo', 'item', 'sources']
    .filter((k) => args[k] !== undefined).map((k) => [k, k === 'goal' ? Number(args[k]) : k === 'sources' ? sourcesOf(args[k]) : args[k]]));

  return [
    { name: 'characters', kind: 'read', summary: '캐릭터 탭 목록 · 지금 보이는 탭 · 필수 진행',
      returns: '{ current, chars: [{ id, name, progress: { all, weekly, daily } }] }',
      handler: () => {
        const v = deps.view();
        return { current: deps.current(), chars: v.chars.map((c) => ({ id: c.id, name: c.name,
          progress: Object.fromEntries(Object.entries(c.prog).map(([g, p]) => [g, progView(p)])) })) };
      } },
    { name: 'tasks', kind: 'read', summary: '한 캐릭터의 숙제(06:00 초기화 반영)',
      args: [{ name: 'char', type: 'string', doc: '캐릭터 id 또는 이름(없으면 지금 탭)' },
        { name: 'view', type: 'string', enum: ['all', 'weekly', 'daily'], doc: '모두 · 주간 · 일일(기본 all)' }],
      returns: '{ char, progress, tasks: [{ id, name, type, kind, goal, value, done, level, memo, due, daysLeft, item?, sources?, stock?: { have, parts, at, state } }] }',
      notes: ['진행은 필수 숙제만 셈'],
      handler: (args) => {
        const c = charOf(args.char);
        const g = args.view ?? 'all';
        const weekly = (t) => t === 'weekly' || t === 'event-weekly';
        const rows = c.rows.filter((r) => g === 'all' || (g === 'daily' ? r.type === 'daily' : weekly(r.type)));
        return { char: { id: c.id, name: c.name }, progress: progView(c.prog[g]), tasks: rows.map(rowView) };
      } },
    { name: 'catalog', kind: 'read', summary: '넣을 수 있는 숙제 전부(앱 기본 + 내 숙제)',
      returns: '[{ id, name, type, kind, goal, item?, sources?, builtin, memo, due }]',
      handler: () => deps.view().catalog.filter(Boolean).map((t) => ({ id: t.id, name: t.name, type: t.type, kind: t.kind,
        ...(t.kind !== 'check' && t.goal && { goal: t.goal }), ...(t.kind === 'stock' && { item: t.item, sources: t.sources }),
        builtin: !!t.builtin, memo: t.memo || null, due: t.due || null })) },
    { name: 'reset.next', kind: 'read', summary: '다음 초기화 시각(한국 시간 06:00 기준)',
      returns: '{ daily, weekly, "event-weekly" } (ISO)',
      handler: () => {
        const r = deps.view().resets;
        return Object.fromEntries(Object.entries(r).filter(([, t]) => t != null).map(([k, t]) => [k, new Date(t).toISOString()]));
      } },
    { name: 'charsync', kind: 'read', summary: '캐릭터 자동 전환(AI 커넥터 무료 조회) 상태', returns: '{ on }',
      handler: () => deps.charSync() },

    { name: 'character.select', kind: 'free', summary: '보이는 탭 바꾸기', args: [{ name: 'char', type: 'string', required: true }],
      returns: '{ current }', handler: (args) => { const c = charOf(args.char); deps.select(c.id); return { current: c.id }; } },
    { name: 'character.add', kind: 'free', summary: '캐릭터 탭 추가', args: [{ name: 'name', type: 'string', doc: '없으면 부캐N' }],
      returns: '{ id, name }',
      handler: (args) => { const r = ok(deps.op({ op: 'char-add', name: args.name ?? '' })); return { id: r.id, name: charOf(r.id).name }; } },
    { name: 'character.rename', kind: 'free', summary: '캐릭터 이름 바꾸기',
      args: [{ name: 'char', type: 'string', required: true }, { name: 'name', type: 'string', required: true }],
      returns: '{ id, name }',
      handler: (args) => { const c = charOf(args.char); ok(deps.op({ op: 'rename', char: c.id, name: args.name })); return { id: c.id, name: charOf(c.id).name }; } },
    { name: 'character.delete', kind: 'free', summary: '캐릭터 탭 삭제(숙제 목록 · 진행 기록 함께)', requiresConfirm: true,
      args: [{ name: 'char', type: 'string', required: true }], returns: '{ deleted }',
      preview: (args) => { const c = charOf(args.char); return `캐릭터 「${c.name}」과 숙제 ${c.rows.length}개 · 진행 기록을 지웁니다.`; },
      handler: (args) => { const c = charOf(args.char); ok(deps.remove(() => deps.store.removeChar(c.id))); return { deleted: c.name }; } },

    { name: 'task.set', kind: 'free', summary: '숙제 체크 · 개수(화면의 클릭 · −와 같음)',
      args: [{ name: 'char', type: 'string', required: true }, { name: 'task', type: 'string', required: true },
        { name: 'done', type: 'bool', doc: '수행형 · 비축형: true/false' }, { name: 'value', type: 'number', doc: '수량형: 값' },
        { name: 'delta', type: 'number', doc: '수량형: +1 · -1 등' }],
      returns: '{ value, done }',
      handler: (args) => {
        const c = charOf(args.char);
        const t = taskOf(args.task);
        const given = ['done', 'value', 'delta'].filter((k) => args[k] !== undefined);
        if (given.length !== 1) fail('bad_args', '--done · --value · --delta 중 하나만 주세요.');
        if (t.kind === 'stock' && args.done === undefined) fail('bad_args', '비축형은 --done만 씁니다(수량은 게임에서 잽니다).');
        const goal = t.kind === 'count' ? t.goal : 1;
        let r;
        if (args.done !== undefined) r = deps.op({ op: 'set', char: c.id, id: t.id, n: flag(args.done) ? goal : 0 });
        else if (args.value !== undefined) r = deps.op({ op: 'set', char: c.id, id: t.id, n: Number(args.value) });
        else r = deps.op({ op: 'bump', char: c.id, id: t.id, by: Number(args.delta) });
        const n = ok(r).n;
        return { value: n, done: n >= goal };
      } },
    { name: 'task.mark', kind: 'free', summary: '필수 · 관심 · 안 함 표시(우클릭과 같음)',
      args: [{ name: 'char', type: 'string', required: true }, { name: 'task', type: 'string', required: true },
        { name: 'level', type: 'string', required: true, enum: ['필수', '관심', '안함', 'must', 'want', 'skip'] }],
      returns: '{ level }',
      handler: (args) => {
        const c = charOf(args.char);
        const level = LEVEL[args.level];
        if (!level) fail('bad_args', 'level은 필수 · 관심 · 안함입니다.');
        ok(deps.op({ op: 'level', char: c.id, ids: [taskOf(args.task).id], level }));
        return { level: LEVEL_LABEL[level] };
      } },
    { name: 'task.place', kind: 'free', summary: '숙제를 캐릭터 목록에 넣기(필수로)',
      args: [{ name: 'char', type: 'string', required: true }, { name: 'task', type: 'string', required: true }],
      returns: '{ placed }',
      handler: (args) => { const c = charOf(args.char); const t = taskOf(args.task); ok(deps.op({ op: 'place', char: c.id, id: t.id })); return { placed: t.name }; } },
    { name: 'task.unplace', kind: 'free', summary: '캐릭터 목록에서 빼기(그 캐릭터의 진행 기록 함께)', requiresConfirm: true,
      args: [{ name: 'char', type: 'string', required: true }, { name: 'task', type: 'string', required: true }],
      returns: '{ removed }',
      preview: (args) => `「${charOf(args.char).name}」 목록에서 「${taskOf(args.task).name}」을(를) 빼고 진행 기록을 지웁니다.`,
      handler: (args) => {
        const c = charOf(args.char);
        const t = taskOf(args.task);
        if (!ok(deps.op({ op: 'remove', char: c.id, ids: [t.id] })).removed) fail('bad_args', '그 캐릭터 목록에 없는 숙제입니다.');
        return { removed: t.name };
      } },
    { name: 'task.add', kind: 'free', summary: '내 숙제 만들기(화면의 숙제 편집과 같은 검사)',
      args: [{ name: 'name', type: 'string', required: true }, { name: 'type', type: 'string', required: true, enum: ['daily', 'weekly', 'event-weekly', 'event', 'goal'] },
        { name: 'kind', type: 'string', enum: ['check', 'count', 'stock'], doc: '수행형 check(기본) · 수량형 count · 비축형 stock(goal 유형만)' },
        { name: 'goal', type: 'number', doc: '수량형 목표 1~999 · 비축형 수량 1~9,999,999' }, { name: 'due', type: 'string', doc: 'YYYY-MM-DD (event · goal만)' },
        { name: 'item', type: 'string', doc: '비축형: 아이템 이름(게임 표기 그대로)' },
        { name: 'sources', type: 'string', doc: '비축형: 합산할 곳 inventory,character_storage,account_storage (기본 전부)' },
        { name: 'memo', type: 'string' }, { name: 'char', type: 'string', doc: '만들고 이 캐릭터 목록에 넣기' }],
      returns: '{ id, name }',
      handler: (args) => {
        const c = args.char ? charOf(args.char) : null;
        const r = ok(deps.op({ op: 'task-save', fields: fields(args), ...(c && { place: true, char: c.id }) }));
        return { id: r.id, name: taskOf(r.id).name };
      } },
    { name: 'task.edit', kind: 'free', summary: '내 숙제 고치기(앱 기본 숙제는 안 됨)',
      args: [{ name: 'task', type: 'string', required: true }, { name: 'name', type: 'string' }, { name: 'type', type: 'string', enum: ['daily', 'weekly', 'event-weekly', 'event', 'goal'] },
        { name: 'kind', type: 'string', enum: ['check', 'count', 'stock'] }, { name: 'goal', type: 'number' }, { name: 'due', type: 'string' }, { name: 'memo', type: 'string' },
        { name: 'item', type: 'string', doc: '비축형: 아이템 이름' }, { name: 'sources', type: 'string', doc: '비축형: inventory,character_storage,account_storage' }],
      returns: '{ id, name }',
      handler: (args) => {
        const t = taskOf(args.task);
        if (t.builtin) fail('bad_args', '기본 숙제는 고칠 수 없습니다 — 내 숙제로 복제해서 쓰세요');
        ok(deps.op({ op: 'task-edit', id: t.id, fields: fields(args) }));
        const now = taskOf(t.id);
        // (비축형 given another type: back to 수행형, as on the screen - said in the answer)
        return { id: t.id, name: now.name, ...(t.kind === 'stock' && now.kind !== 'stock' && { kind: now.kind, note: '비축형은 목표 유형에서만 쓸 수 있어 수행형으로 바꿨습니다.' }) };
      } },
    { name: 'task.delete', kind: 'free', summary: '내 숙제 지우기(모든 캐릭터 목록 · 진행 기록에서)', requiresConfirm: true,
      args: [{ name: 'task', type: 'string', required: true }], returns: '{ deleted }',
      preview: (args) => {
        const t = taskOf(args.task);
        const n = deps.view().chars.filter((c) => c.rows.some((r) => r.id === t.id)).length;
        return `숙제 「${t.name}」을(를) 지웁니다${n ? ` — 캐릭터 ${n}명의 목록과 진행 기록에서도` : ''}.`;
      },
      handler: (args) => {
        const t = taskOf(args.task);
        if (t.builtin) fail('bad_args', '기본 숙제는 지울 수 없습니다');
        ok(deps.remove(() => deps.store.removeTask(t.id)));
        return { deleted: t.name };
      } },
    { name: 'charsync.toggle', kind: 'free', summary: '캐릭터 자동 전환 켜기 · 끄기(켜면 AI 커넥터 무료 조회 15초마다)',
      args: [{ name: 'on', type: 'string', required: true, enum: ['on', 'off'] }], returns: '{ on }',
      handler: (args) => { deps.setCharSync(args.on === 'on'); return { on: args.on === 'on' }; } },
  ];
}

module.exports = { create, AgentError };
