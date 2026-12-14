// store.js - 숙제도우미's data (user 2026-11-30): the characters (tabs), the task catalog - the app's own tasks
// (presets.json, read-only to the user) and the user's own - each character's list, and the progress. One JSON file in
// the settings folder, written atomically (temp file + rename). Nothing here talks to the game.
//
// Ids (user 2026-11-30): every task has one and everything refers to tasks by it, never by name.
//   default-{uuid}  the app's (presets.json): fixed once given - a renamed or retuned task keeps it; the user cannot
//                   rename, retune or delete it. One dropped from a later edition stays in the lists that name it,
//                   shown as "더 이상 제공 안 함" (nothing is deleted).
//   custom-{uuid}   the user's: made with crypto.randomUUID, edited and deleted freely. "내 숙제로 복제" copies a default
//                   one into a new custom id (from = where it came from).
// Types and their resets - Korean time, UTC+9 whatever the PC's time zone: daily every 06:00, weekly Monday 06:00,
// event-weekly Thursday 06:00; event and goal never reset (an optional due date: D-n, dimmed once past). Progress is
// kept with the start of its period: read in a later period it is 0 - a PC off over a reset catches up by itself.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const migrations = require('./migrations');

// the file's shape (migrations.js brings an older one up; a newer one is read, never written)
const VERSION = migrations.SCHEMA;
const BACKUPS_KEPT = 3;
const TYPES = {
  daily: { label: '일간', every: 1, from: null },
  weekly: { label: '주간', every: 7, from: 1 },          // Monday
  'event-weekly': { label: '이벤트(주간)', every: 7, from: 4 },   // Thursday
  event: { label: '이벤트', every: 0 },
  goal: { label: '목표', every: 0 },
};
const TYPE_ORDER = ['daily', 'weekly', 'event-weekly', 'event', 'goal'];
// 수행형 (a check) / 수량형 (a −/+ counter, n/N) - user 2026-11-30; both keep one integer (수행형: goal 1)
// 비축형 (user 12-15): a 목표 task only - an item and how many, counted by the game's AI connector (stockread.js) in the
// places chosen (SOURCES, at least one); reaching it is '만족', never done by itself - a click marks it done (kept as
// 수행형's one integer: progress 0 / 1), and that click wins over what the count says.
const KINDS = { check: '수행형', count: '수량형', stock: '비축형' };
const SOURCES = ['inventory', 'character_storage', 'account_storage'];
const STOCK_MAX = 9999999;
const ITEM_MAX = 60;
const kindOf = (k) => (k === 'count' || k === 'stock' ? k : 'check');
const unitOf = (k) => (k === 'count' ? 'count' : 'check');     // progress: a 비축형 keeps done / not done as a 수행형 does
const LEVELS = ['must', 'want', 'skip'];       // 필수 / 관심 / 안 함
// a row's colour (user 2026-11-30): a small palette by name (the page has the shades) - none = the text colour
const COLORS = ['gold', 'orange', 'red', 'pink', 'violet', 'blue', 'teal', 'green'];
const ICON_ID = /^[a-z0-9-]{1,40}$/;                 // assets/icons/game/<id>.svg
const DAY = 86400000;
const SHIFT = 3 * 3600000;                      // 06:00 KST = 21:00 UTC the day before: + 3 h puts it at a UTC midnight
const NAME_MAX = 30;
const MEMO_MAX = 200;
const GOAL_MAX = 999;
const CHAR_MAX = 20;
// a first run: two tabs (user 2026-11-30: six at once was too much) - more with +, named 부캐2, 부캐3 ...
const DEFAULT_CHARS = ['본캐', '부캐'];
// a new tab's name: the first 부캐N (N from 2) no tab has
function nextName(chars) {
  const have = new Set(chars.map((c) => c.name));
  for (let i = 2; ; i += 1) if (!have.has(`부캐${i}`)) return `부캐${i}`;
}

// The start (ms) of the period `type` is in at `now`, or null when it never resets.
function periodStart(type, now = Date.now()) {
  const t = TYPES[type];
  if (!t || !t.every) return null;
  const day = Math.floor((now + SHIFT) / DAY);            // days since 1970-01-01 06:00 KST's day
  let start = day;
  if (t.every === 7) {
    const wd = new Date(day * DAY).getUTCDay();            // the KST weekday of that 06:00-to-06:00 day
    start = day - ((wd - t.from + 7) % 7);
  }
  return start * DAY - SHIFT;
}
// The next reset (ms) of `type`, or null.
function nextReset(type, now = Date.now()) {
  const s = periodStart(type, now);
  return s == null ? null : s + TYPES[type].every * DAY;
}
// A due date 'YYYY-MM-DD' -> days left (0 = today, KST; negative = past), or null.
function daysLeft(due, now = Date.now()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due || '');
  if (!m) return null;
  const end = Date.UTC(+m[1], +m[2] - 1, +m[3]);           // that KST date's midnight, as a UTC day number
  const today = Math.floor((now + 9 * 3600000) / DAY) * DAY;
  return Math.round((end - today) / DAY);
}

// 모아보기 (user 2026-11-30): 모두 / 주간 (주간 + 이벤트(주간)) / 일일 (일간); 이벤트 · 목표 only in 모두
const GROUPS = ['all', 'weekly', 'daily'];
const inGroup = (type, g) => g === 'all' || (g === 'daily' ? type === 'daily' : type === 'weekly' || type === 'event-weekly');
// A group's progress: the mean of its 필수 rows' own (n / goal, at most 1) - each row weighs the same (a goal of 7 does
// not outweigh a check); 관심 / 안 함, rows no longer offered and events past their due left out.
// -> { pct 0..1 | null (none), done, total }
function progress(rowList, g) {
  const rs = rowList.filter((r) => r.level === 'must' && !r.gone && !r.past && r.type && inGroup(r.type, g));
  if (!rs.length) return { pct: null, done: 0, total: 0 };
  // (a 비축형 at 만족 is not done until clicked: its share stays just under full - the tab and group never read 100 % for it)
  const own = (r) => (r.kind === 'stock' && !r.done ? Math.min(r.pct, 0.99) : r.pct);
  return { pct: rs.reduce((s, r) => s + own(r), 0) / rs.length, done: rs.filter((r) => r.done).length, total: rs.length };
}

// 수량형 <-> 수행형 / another goal (user 2026-11-30): one integer either way. Done stays done (at the new goal), a
// 수량형 made 수행형 keeps whether it was done, otherwise the count stays, cut to the new goal.
function convert(n, oldKind, oldGoal, newKind, newGoal) {
  oldKind = unitOf(oldKind);
  newKind = unitOf(newKind);
  const wasDone = n >= oldGoal;
  if (newKind === 'check') return wasDone ? 1 : 0;
  if (oldKind === 'check') return wasDone ? newGoal : 0;
  return Math.max(0, Math.min(n, newGoal));
}

const isDefault = (id) => typeof id === 'string' && id.startsWith('default-');
const isCustom = (id) => typeof id === 'string' && id.startsWith('custom-');
const clean = (s, max) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);

function loadPresets(file) {
  try {
    const p = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { edition: p.edition || 0, items: (p.items || []).filter((i) => isDefault(i.id) && TYPES[i.type]) };
  } catch {
    return { edition: 0, items: [] };
  }
}

// create({ file (the user's data), presets ({edition, items} or a path), now? (tests) })
function create(o) {
  const now = o.now || Date.now;
  const presets = typeof o.presets === 'string' ? loadPresets(o.presets) : (o.presets || { edition: 0, items: [] });
  const byPreset = new Map(presets.items.map((i) => [i.id, { ...i, builtin: true }]));
  let d = null;

  function fresh() {
    const chars = [];
    for (const name of DEFAULT_CHARS) chars.push({ id: `char-${crypto.randomUUID()}`, name });
    return { version: VERSION, chars, custom: [], lists: {}, progress: {}, looks: {} };
  }
  // A fresh start is written at once (the characters keep their ids from the first run). An older shape is brought up
  // (migrations.js) after a copy of the file as it was (<file>.v<old>.bak, the newest few kept). A newer shape (a newer
  // app wrote it): read, never written - every change is refused (readOnly). A file that cannot be read at all is kept
  // aside as <file>.broken - never overwritten unseen.
  let readOnly = null;              // why, while the file is from a newer version
  let migrated = null;              // { from, to, backup } when this load brought the file up
  function load() {
    let made = false;
    readOnly = null;
    migrated = null;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(o.file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') keepAside();
      raw = null;
    }
    if (!raw) { d = fresh(); made = true; }
    else {
      let m = null;
      try { m = migrations.migrate(raw, { presets: presets.items }); } catch { m = null; }
      if (!m) { keepAside(); d = fresh(); made = true; }
      else if (m.newer) { d = m.data; readOnly = `더 새 판(${m.from})이 저장한 데이터 — 읽기만 합니다`; }
      else if (m.from < m.to) {
        const backup = backupOld(m.from);
        d = m.data;
        migrated = { from: m.from, to: m.to, backup };
        made = true;
      } else d = m.data;
    }
    d.chars = Array.isArray(d.chars) ? d.chars.filter((c) => c && c.id) : [];
    d.custom = Array.isArray(d.custom) ? d.custom.filter((t) => t && isCustom(t.id) && TYPES[t.type]) : [];
    d.lists = d.lists && typeof d.lists === 'object' ? d.lists : {};
    d.progress = d.progress && typeof d.progress === 'object' ? d.progress : {};
    d.looks = d.looks && typeof d.looks === 'object' ? d.looks : {};
    if (!d.chars.length) d.chars = fresh().chars;
    if (refreshVariants() && !readOnly) made = true;
    if (made) { try { save(); } catch { /* not fatal: the next change tries again */ } }
    return d;
  }
  function keepAside() {
    try { fs.copyFileSync(o.file, `${o.file}.broken`); } catch { /* nothing to keep */ }
  }
  // the file as it was before a migration; only the newest BACKUPS_KEPT such copies stay
  function backupOld(from) {
    const to = `${o.file}.v${from}.bak`;
    try { fs.copyFileSync(o.file, to); } catch { return null; }
    // (a copy keeps the original's time: stamped with the moment of the migration - when it happened reads off the file, and
    // "the newest" below means the newest copies, not the oldest data - 11-30, an old file's fresh copy would go first)
    try { const t = new Date(); fs.utimesSync(to, t, t); } catch { /* not fatal */ }
    try {
      const dir = path.dirname(o.file);
      const base = path.basename(o.file);
      const baks = fs.readdirSync(dir).filter((f) => f.startsWith(`${base}.v`) && f.endsWith('.bak'))
        .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
      for (const b of baks.slice(BACKUPS_KEPT)) fs.unlinkSync(path.join(dir, b.f));
    } catch { /* old copies stay: not fatal */ }
    return to;
  }
  function save() {
    if (readOnly) throw new Error(readOnly);
    const dir = path.dirname(o.file);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${o.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(d, null, 1));
    fs.renameSync(tmp, o.file);
  }
  const data = () => d || load();
  const fail = (why) => ({ ok: false, why });
  // a change kept; in a newer version's file nothing is kept: read again (the change in memory undone), refused
  const done = (extra) => {
    if (readOnly) { const why = readOnly; load(); return fail(why); }
    save();
    return { ok: true, ...extra };
  };

  // ------------------------------------------------------------------ tasks
  // 메모 변형 (user 2026-11-30: "레이드 - 화이트 서큐버스" - an app task with a memo of the user's): a custom entry with
  // base = the app task's id. Its name, type, kind, goal and due follow the app task (a newer presets edition changes them
  // too); the user's are its memo, icon and colour. A snapshot of the app task is kept in the entry: if a later edition
  // drops the app task, the variant still shows as it last was - greyed (retired), like the app task's own placements.
  const VARIANT_FROM_BASE = ['name', 'type', 'kind', 'goal', 'due'];
  function baseFields(b) {
    const out = { name: b.name, type: b.type, kind: b.kind === 'count' ? 'count' : 'check', due: b.due || null };
    if (out.kind === 'count') out.goal = b.goal;
    return out;
  }
  // -> whether a snapshot changed (load saves it then)
  function refreshVariants() {
    let changed = false;
    for (const v of d.custom) {
      if (!v.base || !byPreset.has(v.base)) continue;
      const f = baseFields(byPreset.get(v.base));
      for (const k of VARIANT_FROM_BASE) {
        if ((v[k] == null ? null : v[k]) !== (f[k] == null ? null : f[k])) { changed = true; if (f[k] == null) delete v[k]; else v[k] = f[k]; }
      }
    }
    return changed;
  }
  // a task by id: the app's (builtin), the user's (a 메모 변형: its app task's fields + its memo), or null (a default one
  // no longer offered, or nothing)
  function rawTask(id) {
    if (byPreset.has(id)) return byPreset.get(id);
    const c = data().custom.find((t) => t.id === id) || null;
    if (!c || !c.base) return c;
    const b = byPreset.get(c.base);
    if (!b) return { ...c, variant: true, retired: true };
    return { ...c, ...baseFields(b), memo: c.memo || null, icon: c.icon || b.icon || null, color: b.color || null, variant: true };
  }
  // with its look: the icon and colour the user chose (any task, the app's too - user 2026-11-30: only how it looks),
  // else the task's own (presets.json: an icon, and since edition 3 a first colour by kind). A colour picked as 기본 (the
  // text colour) over a task that has one of its own is kept as 'none' - so a later edition's colour does not come back.
  function task(id) {
    const t = rawTask(id);
    if (!t) return null;
    const l = data().looks[id] || {};
    const color = l.color === 'none' ? null : l.color || t.color || null;
    return { ...t, builtin: !!t.builtin, icon: 'icon' in l ? l.icon : t.icon || null, color };
  }
  function catalog() {
    return [...presets.items.map((i) => task(i.id)), ...data().custom.map((t) => task(t.id))];
  }
  // look = { icon: id | null (none), color: COLORS key | null (the text colour) }; a key left out stays as it is
  function setLook(id, look) {
    if (!rawTask(id)) return fail('없는 숙제');
    const all = data();
    const l = { ...(all.looks[id] || {}) };
    if (look && 'icon' in look) l.icon = typeof look.icon === 'string' && ICON_ID.test(look.icon) ? look.icon : null;
    const own = rawTask(id);
    if (look && 'color' in look) {
      const c = COLORS.includes(look.color) ? look.color : null;
      if (c === (own.color || null)) delete l.color;            // the task's own: nothing to keep
      else l.color = c || 'none';                               // (기본 over a task's own colour: kept as a choice)
    }
    if ('icon' in l && l.icon === (own.icon || null)) delete l.icon;          // back to the task's own: nothing to keep
    if (Object.keys(l).length) all.looks[id] = l; else delete all.looks[id];
    return done();
  }
  function checkFields(f, base = {}) {
    const name = clean(f.name != null ? f.name : base.name, NAME_MAX);
    if (!name) return { why: '이름을 적어 주세요' };
    const type = f.type != null ? f.type : base.type;
    if (!TYPES[type]) return { why: '유형이 없습니다' };
    let kind = kindOf(f.kind != null ? f.kind : base.kind);
    if (kind === 'stock' && type !== 'goal') kind = 'check';           // 비축형: a 목표 task only (another type -> 수행형)
    const max = kind === 'stock' ? STOCK_MAX : GOAL_MAX;
    const goal = kind !== 'check' ? Math.max(1, Math.min(max, Math.round(Number(f.goal != null ? f.goal : base.goal) || 1))) : undefined;
    let item;
    let sources;
    if (kind === 'stock') {
      item = clean(f.item != null ? f.item : base.item, ITEM_MAX);
      if (!item) return { why: '아이템을 고르세요' };
      const src = Array.isArray(f.sources) ? f.sources : Array.isArray(base.sources) ? base.sources : SOURCES;
      sources = SOURCES.filter((x) => src.includes(x));
      if (!sources.length) return { why: '합산할 곳을 하나 이상 고르세요' };
    }
    let due = f.due !== undefined ? f.due : base.due;
    due = due && TYPES[type].every === 0 && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null;   // a due date: event / goal only
    const memo = clean(f.memo != null ? f.memo : base.memo, MEMO_MAX) || null;
    return { name, type, kind, goal, due, memo, item, sources };
  }
  function addTask(f) {
    const c = checkFields(f || {});
    if (c.why) return fail(c.why);
    const t = { id: `custom-${crypto.randomUUID()}`, ...c };
    for (const k of ['goal', 'item', 'sources']) if (t[k] === undefined) delete t[k];
    data().custom.push(t);
    return done({ id: t.id });
  }
  function editTask(id, f) {
    if (isDefault(id)) return fail('기본 숙제는 고칠 수 없습니다 — 내 숙제로 복제해서 쓰세요');
    const t = data().custom.find((x) => x.id === id);
    if (!t) return fail('없는 숙제');
    if (t.base) {                     // a 메모 변형: the memo is all that is its own
      if (f && 'memo' in f) t.memo = clean(f.memo, MEMO_MAX) || null;
      return done({ id });
    }
    const c = checkFields(f || {}, t);
    if (c.why) return fail(c.why);
    // 수량형 <-> 수행형 (user 2026-11-30): progress is one integer either way; done stays done, undone stays undone
    const oldGoal = t.kind === 'count' ? t.goal : 1;
    const newGoal = c.kind === 'count' ? c.goal : 1;
    if (oldGoal !== newGoal || unitOf(t.kind) !== unitOf(c.kind)) {
      for (const per of Object.values(data().progress)) {
        const p = per[id];
        if (!p) continue;
        p.n = convert(p.n || 0, t.kind, oldGoal, c.kind, newGoal);
        p.k = c.kind;
        p.g = newGoal;
      }
    }
    Object.assign(t, c);
    for (const k of ['goal', 'item', 'sources']) if (t[k] === undefined) delete t[k];
    return done({ id });
  }
  function removeTask(id) {
    if (isDefault(id)) return fail('기본 숙제는 지울 수 없습니다');
    const all = data();
    const i = all.custom.findIndex((x) => x.id === id);
    if (i < 0) return fail('없는 숙제');
    all.custom.splice(i, 1);
    for (const k of Object.keys(all.lists)) all.lists[k] = all.lists[k].filter((e) => e.id !== id);
    for (const k of Object.keys(all.progress)) delete all.progress[k][id];
    delete all.looks[id];
    return done();
  }
  // a copy the user may change: a new custom id, `from` = where it came from (the places and progress stay with the original)
  function cloneTask(id) {
    const t = task(id);
    if (!t) return fail('없는 숙제');
    if (t.variant && !t.retired) return addVariant(t.base, t.memo, { icon: t.icon, color: t.color });
    const c = { id: `custom-${crypto.randomUUID()}`, name: clean(`${t.name}`, NAME_MAX), type: t.type, kind: t.kind,
      ...(t.kind !== 'check' && t.goal ? { goal: t.goal } : {}), ...(t.kind === 'stock' ? { item: t.item, sources: [...(t.sources || SOURCES)] } : {}), due: t.due || null, memo: t.memo || null, ...(t.icon ? { icon: t.icon } : {}), from: id };
    data().custom.push(c);
    if (t.color) data().looks[c.id] = { color: t.color };
    return done({ id: c.id });
  }

  // 메모 붙여 복제: a new custom id on an app task, with a memo; the look starts as the app task's (or `look`)
  function addVariant(baseId, memo, look) {
    const b = byPreset.get(baseId);
    if (!b) return fail('기본 숙제에만 메모를 붙여 복제할 수 있습니다');
    const v = { id: `custom-${crypto.randomUUID()}`, base: baseId, ...baseFields(b), memo: clean(memo, MEMO_MAX) || null };
    data().custom.push(v);
    const from = look || task(baseId);
    const l = {};
    if (from && from.icon && from.icon !== (b.icon || null)) l.icon = from.icon;
    if (from && (from.color || null) !== (b.color || null)) l.color = from.color || 'none';
    if (Object.keys(l).length) data().looks[v.id] = l;
    return done({ id: v.id });
  }

  // ------------------------------------------------------------- characters
  function char(id) { return data().chars.find((c) => c.id === id) || null; }
  function addChar(name) {
    const all = data();
    if (all.chars.length >= CHAR_MAX) return fail(`캐릭터는 ${CHAR_MAX}개까지`);
    const c = { id: `char-${crypto.randomUUID()}`, name: clean(name, NAME_MAX) || nextName(all.chars) };
    all.chars.push(c);
    return done({ id: c.id });
  }
  function renameChar(id, name) {
    const c = char(id);
    if (!c) return fail('없는 캐릭터');
    const n = clean(name, NAME_MAX);
    if (!n) return fail('이름을 적어 주세요');
    c.name = n;
    return done();
  }
  function removeChar(id) {
    const all = data();
    if (all.chars.length <= 1) return fail('캐릭터가 하나는 있어야 합니다');
    const i = all.chars.findIndex((c) => c.id === id);
    if (i < 0) return fail('없는 캐릭터');
    all.chars.splice(i, 1);
    delete all.lists[id];
    delete all.progress[id];
    return done();
  }
  function moveChar(id, to) {
    const all = data();
    const i = all.chars.findIndex((c) => c.id === id);
    if (i < 0) return fail('없는 캐릭터');
    const [c] = all.chars.splice(i, 1);
    all.chars.splice(Math.max(0, Math.min(all.chars.length, Math.round(Number(to) || 0))), 0, c);
    return done();
  }

  // ------------------------------------------------------------------ lists
  const listOf = (cid) => (data().lists[cid] = data().lists[cid] || []);
  // a task into a character's list at `at` (or moved there when it is in already); level kept, else 필수
  function place(cid, id, at) {
    if (!char(cid)) return fail('없는 캐릭터');
    if (!task(id)) return fail('없는 숙제');
    const l = listOf(cid);
    const i = l.findIndex((e) => e.id === id);
    const e = i >= 0 ? l.splice(i, 1)[0] : { id, level: 'must' };
    const pos = at == null ? l.length : Math.max(0, Math.min(l.length, Math.round(Number(at) || 0)));
    l.splice(pos, 0, e);
    return done();
  }
  function unplace(cid, id) {
    const l = listOf(cid);
    const i = l.findIndex((e) => e.id === id);
    if (i < 0) return fail('목록에 없음');
    l.splice(i, 1);
    if (data().progress[cid]) delete data().progress[cid][id];
    return done();
  }
  // several at once (편집 모드, user 2026-11-30)
  function unplaceMany(cid, ids) {
    const set = new Set(ids || []);
    const l = listOf(cid);
    const before = l.length;
    data().lists[cid] = l.filter((e) => !set.has(e.id));
    if (data().progress[cid]) for (const id of set) delete data().progress[cid][id];
    return done({ removed: before - data().lists[cid].length });
  }
  // the selected ones (in their list order) moved together to `at` (an index in the list without them)
  function moveMany(cid, ids, at) {
    const set = new Set(ids || []);
    const l = listOf(cid);
    const moving = l.filter((e) => set.has(e.id));
    const rest = l.filter((e) => !set.has(e.id));
    const pos = Math.max(0, Math.min(rest.length, Math.round(Number(at) || 0)));
    rest.splice(pos, 0, ...moving);
    data().lists[cid] = rest;
    return done();
  }
  // copied entries [{id, level}] to a character's list end, in their order; ones it has already are left as they are
  // (skipped); no progress comes along
  function paste(cid, entries) {
    if (!char(cid)) return fail('없는 캐릭터');
    const l = listOf(cid);
    const have = new Set(l.map((e) => e.id));
    let added = 0;
    let skipped = 0;
    for (const e of entries || []) {
      if (!e || (!task(e.id) && !isDefault(e.id))) continue;      // a deleted custom one: gone
      if (have.has(e.id)) { skipped += 1; continue; }
      l.push({ id: e.id, level: LEVELS.includes(e.level) ? e.level : 'must' });
      have.add(e.id);
      added += 1;
    }
    return done({ added, skipped });
  }
  function setLevelMany(cid, ids, level) {
    if (!LEVELS.includes(level)) return fail('없는 표시');
    const set = new Set(ids || []);
    for (const e of listOf(cid)) if (set.has(e.id)) e.level = level;
    return done();
  }
  // the whole data for 내보내기, and 가져오기 (replaces it; the shape checked by load's rules)
  function exportData() { return { app: 'homework-helper', ...JSON.parse(JSON.stringify(data())) }; }
  // (an export from an older version comes up like the file would; one from a newer version is refused; what was here
  // before is kept as <file>.before-import.bak)
  function importData(raw) {
    if (!raw || raw.app !== 'homework-helper' || !Number.isInteger(raw.version) || raw.version < 1 || !Array.isArray(raw.chars) || !raw.chars.length) return fail('숙제도우미 내보내기 파일이 아닙니다');
    if (raw.version > VERSION) return fail('더 새 판에서 내보낸 파일입니다 — 앱을 먼저 업데이트하세요');
    if (readOnly) return fail(readOnly);
    const keep = d;
    try {
      const { app: _a, ...rest } = raw;
      try { fs.copyFileSync(o.file, `${o.file}.before-import.bak`); } catch { /* nothing yet */ }
      fs.writeFileSync(`${o.file}.import.tmp`, JSON.stringify(rest));
      fs.renameSync(`${o.file}.import.tmp`, o.file);
      load();
      return done({ chars: d.chars.length });
    } catch (e) {
      d = keep;
      return fail(String(e.message || e));
    }
  }
  function setLevel(cid, id, level) {
    if (!LEVELS.includes(level)) return fail('없는 표시');
    const e = listOf(cid).find((x) => x.id === id);
    if (!e) return fail('목록에 없음');
    e.level = level;
    return done();
  }

  // --------------------------------------------------------------- progress
  // what was done in the current period (0 once a reset passed since it was kept)
  function count(cid, id) {
    const t = task(id);
    const p = ((data().progress[cid] || {})[id]) || null;
    if (!t || !p) return 0;
    const s = periodStart(t.type, now());
    if (s != null && p.at !== s) return 0;
    // kept under another goal or kind (an app task retuned by a newer presets edition): the same integer rule as an edit
    const goal = t.kind === 'count' ? t.goal : 1;
    if (p.g != null && (p.g !== goal || (p.k && unitOf(p.k) !== unitOf(t.kind)))) return convert(p.n || 0, p.k || (p.g === 1 ? 'check' : 'count'), p.g, t.kind, goal);
    return Math.min(p.n || 0, goal);
  }
  function setCount(cid, id, n) {
    const t = task(id);
    if (!t || t.retired) return fail('더 이상 제공하지 않는 숙제');
    if (!listOf(cid).some((e) => e.id === id)) return fail('목록에 없음');
    const max = t.kind === 'count' ? t.goal : 1;
    const v = Math.max(0, Math.min(max, Math.round(Number(n) || 0)));
    const all = data();
    all.progress[cid] = all.progress[cid] || {};
    all.progress[cid][id] = { n: v, at: periodStart(t.type, now()), k: t.kind, g: max };
    return done({ n: v });
  }
  const toggle = (cid, id) => setCount(cid, id, count(cid, id) ? 0 : 1);
  const bump = (cid, id, by) => setCount(cid, id, count(cid, id) + (Number(by) || 0));

  // ------------------------------------------------------------------ views
  // A character's list as shown: in its order, each with its task (null: a default one no longer offered), its level,
  // its count / goal, done, its due (D-n) and whether that is past; and the next reset of each type.
  function rows(cid) {
    const t0 = now();
    return listOf(cid).map((e) => {
      const t = task(e.id);
      const goal = t ? (t.kind === 'count' ? t.goal : 1) : 1;
      const n = t ? Math.min(goal, count(cid, e.id)) : 0;
      const left = t && t.due ? daysLeft(t.due, t0) : null;
      const r = { id: e.id, level: e.level, gone: !t || !!t.retired, name: t ? t.name : '더 이상 제공 안 함', variant: !!(t && t.variant), type: t ? t.type : null, kind: t ? t.kind : 'check',
        goal, n, done: !!t && n >= goal, memo: t ? t.memo || null : null, due: t ? t.due || null : null, left, past: left != null && left < 0, builtin: !!(t && t.builtin),
        icon: t ? t.icon : null, color: t ? t.color : null, pct: t ? Math.min(1, n / goal) : 0 };
      // 비축형: the goal is the item count; done is the click; the fill and 만족 come from the last count (o.stock - stockread.js)
      if (t && !r.gone && t.kind === 'stock') {
        const s = o.stock ? o.stock(cid, t) : null;
        r.goal = t.goal;
        r.item = t.item;
        r.sources = t.sources;
        r.stock = s;
        r.n = s && s.have != null ? s.have : null;
        r.pct = r.done ? 1 : s && s.have != null ? Math.min(1, s.have / t.goal) : 0;
      }
      return r;
    });
  }
  function view() {
    const t0 = now();
    const all = data();
    return {
      chars: all.chars.map((c) => { const r = rows(c.id); return { ...c, rows: r, prog: Object.fromEntries(GROUPS.map((g) => [g, progress(r, g)])) }; }),
      catalog: catalog(),
      resets: Object.fromEntries(TYPE_ORDER.map((k) => [k, nextReset(k, t0)])),
      types: Object.fromEntries(TYPE_ORDER.map((k) => [k, TYPES[k].label])),
      kinds: KINDS,
      edition: presets.edition,
      now: t0,
    };
  }

  return { load, save, data, view, rows, task, catalog, readOnly: () => readOnly, migrated: () => migrated, addTask, addVariant, editTask, removeTask, cloneTask, setLook,
    addChar, renameChar, removeChar, moveChar, place, unplace, unplaceMany, moveMany, paste, setLevel, setLevelMany, exportData, importData, count, setCount, toggle, bump };
}

module.exports = { SOURCES, STOCK_MAX, SCHEMA: VERSION, create, loadPresets, progress, inGroup, GROUPS, periodStart, nextReset, daysLeft, isDefault, isCustom, TYPES, TYPE_ORDER, KINDS, LEVELS, COLORS, NAME_MAX, MEMO_MAX, CHAR_MAX };
