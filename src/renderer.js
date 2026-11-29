// 숙제도우미's page. main.js sends the whole picture ({type: 'view'}: characters with their rows, the catalog, the
// next resets) and the overlay's state; every change goes back as ui('do', { op, ... }) and comes back as a new view.
// Ids only say which row to main.js - nothing here shows them or puts them on the clipboard.
//
// Normal: a click on a row = done / not done (수행형) or +1 (수량형; − on its left), right-click = its menu (필수 / 관심 /
// 안 함 ...). 편집 모드 (user 2026-11-30): a click selects (Ctrl: one more, Shift: a range), Ctrl+A / C / V, Delete; the
// selection drags to a new place; 숙제 보관함 below - drag a task into the list, double-click = to its end; tabs
// rename in place (double-click). The window has the keyboard only in 편집 모드 (main.js).
'use strict';
const $ = (id) => document.getElementById(id);
let V = null;                 // the last view
let charId = null;
let editing = false;
let leftOnly = false;
const sel = new Set();        // selected row ids (편집 모드)
let anchor = null;            // the last plainly clicked / Ctrl-clicked row (Shift ranges from it)
let clip = null;              // 복사: [{ id, level }] in list order (this page only)
let renaming = null;          // the character whose tab is an input
let pendingRename = null;     // asked to rename while not in 편집 모드 yet
let form = null;              // { id | null, fields, look } while the form is open
let group = 'all';            // 모아보기: all | weekly (주간 + 이벤트(주간)) | daily - every tab
const GROUP_NAME = { all: '모두', weekly: '주간', daily: '일일' };
const inGroup = (type, g) => g === 'all' || (g === 'daily' ? type === 'daily' : type === 'weekly' || type === 'event-weekly');
const progText = (p) => (!p || !p.total ? '필수 숙제 없음' : `필수 ${p.total}개 중 ${p.done}개 완료`);
const TY = { daily: '일', weekly: '주', 'event-weekly': '이벤', event: '이벤', goal: '목표' };
const LEVEL = { must: '필수', want: '관심', skip: '안 함' };
// the palette (store.js COLORS) - soft enough to read on the dark panel
const COLORS = { gold: '#ffd34a', orange: '#ff9a3c', red: '#ff7b6e', pink: '#ff8fc8', violet: '#b79cff', blue: '#6cb8ff', teal: '#4fd6c0', green: '#7ddc7a' };
const COLOR_NAME = { gold: '금색', orange: '주황', red: '빨강', pink: '분홍', violet: '보라', blue: '파랑', teal: '청록', green: '초록' };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const ui = (a, b) => window.hh.ui(a, b);
const act = (op, args) => ui('do', { op, char: charId, ...args });
const iconEl = (id) => {
  const i = el('span', 'gi');
  i.style.setProperty('--icon', `url("../assets/icons/game/${id}.svg")`);
  return i;
};
const iconLabel = (id) => ((V && V.icons) || []).find((x) => x.id === id)?.label || '';
const curChar = () => (V ? V.chars.find((c) => c.id === charId) : null);
const curRows = () => (curChar() ? curChar().rows : []);

// "5시간 뒤" / "2일 뒤"
function inText(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m}분`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}시간`;
  return `${Math.floor(m / 1440)}일`;
}
function kst(ms) {
  const d = new Date(ms + 9 * 3600000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
const dueText = (r) => (r.left == null ? '' : r.left < 0 ? '끝' : r.left === 0 ? 'D-day' : `D-${r.left}`);
// what a tab counts: 필수 rows not done (no gone / past ones)
const open = (r) => !r.gone && !r.done && !r.past;
function leftOf(c) {
  return { must: c.rows.filter((r) => r.level === 'must' && open(r)).length, want: c.rows.filter((r) => r.level === 'want' && open(r)).length };
}

// ------------------------------------------------------------------ drawing
function drawTabs() {
  const box = $('tabs');
  box.replaceChildren();
  for (const c of V.chars) {
    const t = el('span', `pill ctab hit tipm${c.id === charId ? ' on' : ''}`);
    t.dataset.id = c.id;
    const n = leftOf(c);
    if (renaming === c.id) {
      const inp = el('input');
      inp.value = c.name;
      inp.maxLength = 30;
      t.append(inp);
      const end = (save) => {
        if (renaming !== c.id) return;
        renaming = null;
        const v = inp.value.trim();
        if (save && v && v !== c.name) act('rename', { char: c.id, name: v });
        else drawTabs();
      };
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') end(true);
        else if (e.key === 'Escape') end(false);
      });
      inp.addEventListener('blur', () => end(true));
      setTimeout(() => { inp.focus(); inp.select(); }, 0);
    } else {
      t.append(el('span', 'nm', c.name));
    }
    // filled by its progress in the chosen 모아보기 (일일 on every tab: the characters' 일일 side by side)
    const p = c.prog ? c.prog[group] : null;
    t.style.setProperty('--p', String(p && p.pct != null ? p.pct : 0));
    t.classList.toggle('full', !!(p && p.pct === 1));
    t.tipModel = { title: c.name, rows: [[GROUP_NAME[group], progText(p)], ['관심 남음', String(n.want)]],
      note: editing ? '두 번 클릭: 이름 바꾸기 · 오른쪽 클릭: 메뉴' : '두 번 클릭: 이름 바꾸기' };
    box.append(t);
  }
  if (editing && V.chars.length < 20) {
    const add = el('span', 'pill ctab add hit tipm', '+');
    add.tipModel = { lines: ['캐릭터 추가'] };
    add.dataset.add = '1';
    box.append(add);
  }
}

function rowTip(r) {
  if (r.gone) return { title: '더 이상 제공 안 함', lines: ['이 기본 숙제는 새 판에서 빠졌습니다', '기록은 남아 있습니다 · 편집 모드에서 뺄 수 있습니다'] };
  const rows = [['유형', V.types[r.type] || ''], ['방식', V.kinds[r.kind] || '']];
  if (r.kind === 'count') rows.push(['진행', `${r.n} / ${r.goal}`]);
  if (r.due) rows.push(['마감', `${r.due}${r.left != null ? ` (${dueText(r)})` : ''}`]);
  const reset = V.resets[r.type];
  if (reset) rows.push(['초기화', `${kst(reset)} (${inText(reset - V.now)} 뒤)`]);
  if (r.level !== 'must') rows.push(['표시', LEVEL[r.level]]);
  if (r.icon && iconLabel(r.icon)) rows.push(['아이콘', iconLabel(r.icon)]);
  return { title: r.name, sub: r.builtin ? '기본 숙제' : '내 숙제', rows, ...(r.memo ? { note: r.memo } : {}),
    lines: editing ? ['클릭: 선택 · Ctrl/Shift: 여러 개 · 끌기: 옮기기'] : r.kind === 'count' ? ['클릭: +1 · −: 하나 빼기 · 오른쪽 클릭: 메뉴'] : ['클릭: 했음/안 했음 · 오른쪽 클릭: 메뉴'] };
}

function rowEl(r) {
  const d = el('div', 'row hit tipm');
  d.dataset.id = r.id;
  d.classList.toggle('done', r.done);
  d.classList.toggle('want', r.level === 'want');
  d.classList.toggle('skip', r.level === 'skip');
  d.classList.toggle('gone', r.gone);
  d.classList.toggle('past', r.past);
  d.classList.toggle('sel', sel.has(r.id));
  if (r.color && COLORS[r.color]) d.style.setProperty('--c', COLORS[r.color]);
  d.style.setProperty('--p', String(r.pct || 0));
  d.append(el('span', 'fill'));
  if (r.kind === 'count' && !r.gone) {
    const m = el('span', `minus${r.n > 0 && !editing ? '' : ' off'}`, '−');
    m.dataset.minus = '1';
    d.append(m);
  } else d.append(el('span', 'box'));
  if (r.type) d.append(el('span', 'ty', TY[r.type]));
  if (r.icon) d.append(iconEl(r.icon));
  d.append(el('span', 'nm', r.name));
  if (editing && r.level !== 'must') d.append(el('span', 'lvl', LEVEL[r.level]));
  if (r.due) d.append(el('span', 'due num', dueText(r)));
  if (r.kind === 'count' && !r.gone) d.append(el('span', 'cnt num', `${r.n}/${r.goal}`));
  d.tipModel = rowTip(r);
  return d;
}

function visibleRows() {
  const rows = curRows().filter((r) => r.gone || inGroup(r.type, group));
  if (editing) return rows;
  return rows.filter((r) => r.level !== 'skip' && !(leftOnly && (r.done || r.past)));
}

function drawList() {
  const list = $('list');
  list.replaceChildren();
  const rows = visibleRows();
  for (const r of rows) list.append(rowEl(r));
  if (!rows.length) {
    const all = curRows();
    const text = !all.length ? (editing ? '아래 숙제 보관함에서 끌어다 넣으세요' : '숙제가 없습니다 — ✎ 편집 모드에서 넣기')
      : leftOnly ? '오늘 남은 숙제 없음' : '보이는 숙제 없음';
    list.append(el('div', 'empty', text));
  }
  // the reset line: the types this character has, the soonest first
  const foot = $('foot');
  foot.replaceChildren();
  const types = [...new Set(curRows().filter((r) => !r.gone && V.resets[r.type]).map((r) => r.type))]
    .sort((a, b) => V.resets[a] - V.resets[b]);
  for (const t of types) {
    const s = el('span', 'tipm', `${V.types[t]} ${inText(V.resets[t] - V.now)}`);
    s.tipModel = { lines: [`${V.types[t]} 초기화 ${kst(V.resets[t])} (한국 시간)`] };
    foot.append(s);
  }
}

function drawSelCount() {
  const n = [...sel].filter((id) => curRows().some((r) => r.id === id)).length;
  $('selc').textContent = n ? `${n}개 선택` : clip ? `복사됨 ${clip.length}` : '선택 없음';
  $('b-copy').disabled = !n;
  $('b-del').disabled = !n;
  $('b-paste').disabled = !(clip && clip.length);
}

function drawCatalog() {
  const box = $('cats');
  box.replaceChildren();
  if (!editing) return;
  const placed = new Set(curRows().map((r) => r.id));
  const order = ['daily', 'weekly', 'event-weekly', 'event', 'goal'];
  for (const ty of order) {
    const items = V.catalog.filter((t) => t.type === ty);
    if (!items.length) continue;
    box.append(el('div', 'cgroup', V.types[ty]));
    for (const t of items) {
      const d = el('div', `citem hit tipm${placed.has(t.id) ? ' placed' : ''}`);
      d.dataset.tid = t.id;
      if (t.color && COLORS[t.color]) d.style.setProperty('--c', COLORS[t.color]);
      if (t.icon) d.append(iconEl(t.icon));
      d.append(el('span', 'nm', t.name));
      if (t.kind === 'count') d.append(el('span', 'goal num', `×${t.goal}`));
      if (!t.builtin) d.append(el('span', 'mine', '내'));
      d.tipModel = { title: t.name, sub: t.builtin ? '기본 숙제' : '내 숙제',
        rows: [['유형', V.types[t.type]], ['방식', V.kinds[t.kind] + (t.kind === 'count' ? ` · 목표 ${t.goal}` : '')], ...(t.due ? [['마감', t.due]] : [])],
        ...(t.memo ? { note: t.memo } : {}),
        lines: [placed.has(t.id) ? '이미 이 캐릭터 목록에 있음' : '끌기: 목록에 넣기 · 두 번 클릭: 끝에 넣기', '오른쪽 클릭: 메뉴'] };
      box.append(d);
    }
  }
}

function drawGroups() {
  const c = curChar();
  for (const b of document.querySelectorAll('.gbtn')) {
    const g = b.dataset.g;
    const p = c && c.prog ? c.prog[g] : null;
    b.classList.toggle('on', g === group);
    b.style.setProperty('--p', String(p && p.pct != null ? p.pct : 0));
    b.classList.toggle('full', !!(p && p.pct === 1));
    b.tipModel = { title: GROUP_NAME[g], lines: [progText(p), g === 'weekly' ? '주간 + 이벤트(주간)' : g === 'daily' ? '일간' : '이벤트·목표 포함'] };
  }
}

function draw() {
  if (!V) return;
  document.body.classList.toggle('editing', editing);
  drawTabs();
  drawGroups();
  drawList();
  drawSelCount();
  drawCatalog();
  drawForm();
}

// ------------------------------------------------------------------ the form
const TYPE_OPTS = [['daily', '일간'], ['weekly', '주간'], ['event-weekly', '이벤트(주간)'], ['event', '이벤트'], ['goal', '목표']];
function openForm(id) {
  const t = id ? V.catalog.find((x) => x.id === id) : null;
  form = { id: t ? t.id : null, builtin: !!(t && t.builtin), why: '',
    fields: t ? { name: t.name, type: t.type, kind: t.kind, goal: t.goal || 3, due: t.due || '', memo: t.memo || '' }
      : { name: '', type: 'daily', kind: 'check', goal: 3, due: '', memo: '' },
    look: { icon: t ? t.icon || null : null, color: t ? t.color || null : null } };
  drawForm();
  const f = $('form');
  f.scrollIntoView({ block: 'nearest' });
  const name = f.querySelector('input[name=name]');
  if (name && !name.disabled) setTimeout(() => name.focus(), 0);
}
function closeForm() { form = null; drawForm(); }
function drawForm() {
  const f = $('form');
  if (!form || !editing) { f.hidden = true; f.replaceChildren(); return; }
  f.hidden = false;
  f.replaceChildren();
  const lockd = form.builtin;
  const F = form.fields;
  const row = (label, ...kids) => { const r = el('div', 'fr'); r.append(el('span', 'fl', label), ...kids); f.append(r); return r; };
  const input = (name, type, value, extra = {}) => {
    const i = el('input');
    i.type = type; i.name = name; i.value = value == null ? '' : value; i.disabled = lockd;
    Object.assign(i, extra);
    i.addEventListener('input', () => { F[name] = type === 'number' ? Number(i.value) : i.value; });
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') saveForm(); if (e.key === 'Escape') closeForm(); });
    return i;
  };
  f.append(el('div', 'fr', form.id ? (lockd ? '기본 숙제 — 아이콘·색만 바꿀 수 있습니다' : '내 숙제 고치기') : '새 숙제'));
  if (lockd) f.firstChild.classList.add('lockd');
  row('이름', input('name', 'text', F.name, { maxLength: 30, placeholder: '예: 은동전 모두 쓰기' }));
  const ty = el('select');
  ty.name = 'type'; ty.disabled = lockd;
  for (const [v, l] of TYPE_OPTS) { const o = el('option', null, l); o.value = v; o.selected = F.type === v; ty.append(o); }
  ty.addEventListener('change', () => { F.type = ty.value; drawForm(); });
  row('유형', ty);
  const seg = el('span', 'seg');
  for (const k of ['check', 'count']) {
    const b = el('button', F.kind === k ? 'on' : '', V.kinds[k]);
    b.disabled = lockd;
    b.dataset.kind = k;
    b.addEventListener('click', () => { F.kind = k; drawForm(); });
    seg.append(b);
  }
  const kr = row('방식', seg);
  if (F.kind === 'count') kr.append(el('span', 'fl', '목표'), input('goal', 'number', F.goal, { min: 1, max: 999 }));
  if (F.type === 'event' || F.type === 'goal') row('마감', input('due', 'date', F.due));
  row('메모', input('memo', 'text', F.memo, { maxLength: 200, placeholder: '툴팁에 보임' }));
  // the look: any task
  const icons = el('div', 'icons');
  const none = el('span', `none${form.look.icon ? '' : ' on'}`, '없음');
  none.addEventListener('click', () => { form.look.icon = null; drawForm(); });
  icons.append(none);
  for (const ic of (V.icons || [])) {
    const s = el('span', `tipm${form.look.icon === ic.id ? ' on' : ''}`);
    s.dataset.icon = ic.id;
    s.append(iconEl(ic.id));
    s.tipModel = { lines: [ic.label] };
    s.addEventListener('click', () => { form.look.icon = ic.id; drawForm(); });
    icons.append(s);
  }
  if (form.look.color) icons.style.setProperty('--c', COLORS[form.look.color]);
  row('아이콘', icons).style.alignItems = 'flex-start';
  const colors = el('div', 'colors');
  const base = el('span', `base tipm${form.look.color ? '' : ' on'}`);
  base.tipModel = { lines: ['기본 (글자색)'] };
  base.addEventListener('click', () => { form.look.color = null; drawForm(); });
  colors.append(base);
  for (const [k, c] of Object.entries(COLORS)) {
    const s = el('span', `tipm${form.look.color === k ? ' on' : ''}`);
    s.dataset.color = k;
    s.style.setProperty('--c', c);
    s.tipModel = { lines: [COLOR_NAME[k]] };
    s.addEventListener('click', () => { form.look.color = k; drawForm(); });
    colors.append(s);
  }
  row('색', colors);
  if (form.why) f.append(el('div', 'why', form.why));
  const btns = el('div', 'btns');
  const cancel = el('button', null, '취소');
  cancel.addEventListener('click', closeForm);
  const save = el('button', 'done', form.id ? '저장' : '만들어 넣기');
  save.dataset.save = '1';
  save.addEventListener('click', saveForm);
  btns.append(cancel, save);
  f.append(btns);
}
function saveForm() {
  if (!form) return;
  const F = form.fields;
  if (!form.builtin && !String(F.name || '').trim()) { form.why = '이름을 적어 주세요'; drawForm(); return; }
  const fields = { name: F.name, type: F.type, kind: F.kind, goal: F.kind === 'count' ? Number(F.goal) || 1 : undefined,
    due: (F.type === 'event' || F.type === 'goal') && F.due ? F.due : null, memo: F.memo || '' };
  act('task-save', { id: form.id, fields, look: form.look, place: !form.id });
  closeForm();
}

// ---------------------------------------------------------------- selection
function rowIds() { return visibleRows().map((r) => r.id); }
function selectClick(id, e) {
  const ids = rowIds();
  if (e.shiftKey && anchor && ids.includes(anchor)) {
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    if (!e.ctrlKey) sel.clear();
    for (const x of ids.slice(a, b + 1)) sel.add(x);
  } else if (e.ctrlKey || e.metaKey) {
    if (sel.has(id)) sel.delete(id); else sel.add(id);
    anchor = id;
  } else {
    sel.clear();
    sel.add(id);
    anchor = id;
  }
  draw();
}
const selected = () => rowIds().filter((id) => sel.has(id));
function selectAll() { for (const id of rowIds()) sel.add(id); draw(); }
function copySel() {
  const ids = selected();
  if (!ids.length) return;
  clip = curRows().filter((r) => ids.includes(r.id)).map((r) => ({ id: r.id, level: r.level }));
  flash(`${clip.length}개 복사됨`);
  drawSelCount();
}
function pasteClip() { if (clip && clip.length) act('paste', { entries: clip }); }
function deleteSel() {
  const ids = selected();
  if (!ids.length) return;
  act('remove', { ids });
  for (const id of ids) sel.delete(id);
}
let flashT = 0;
function flash(text) {
  $('selc').textContent = text;
  clearTimeout(flashT);
  flashT = setTimeout(drawSelCount, 1500);
}
window.__hh = { selectAll, copySel, pasteClip, deleteSel, sel: () => selected(), clip: () => clip, openForm, saveForm, form: () => form };

// --------------------------------------------------------- drag (pointer-based)
// press on a row (편집 모드) or a catalog task, move 5 px = drag; the drop line shows where it lands
const DRAG_PX = 5;
let drag = null;             // { kind: 'rows' | 'task', ids, x, y, on, at }
function dropIndex(clientY) {
  // the index in the list without the dragged rows
  const rows = [...$('list').querySelectorAll('.row')];
  const moving = drag && drag.kind === 'rows' ? new Set(drag.ids) : new Set();
  let i = 0;
  let target = null;
  let after = false;
  for (const r of rows) {
    const b = r.getBoundingClientRect();
    if (clientY < b.top + b.height / 2) { target = r; break; }
    if (!moving.has(r.dataset.id)) i += 1;
  }
  if (!target && rows.length) { target = rows[rows.length - 1]; after = true; }
  // count among the whole list (skip / leftOnly rows are all shown in 편집 모드: the same as the store's order)
  return { at: i, target, after };
}
// a drop index among the shown rows (모아보기 hides some) -> the index in the whole list without the moved ones:
// before the shown row it landed on, or right after the last shown one
function fullIndex(vis, moving) {
  const m = new Set(moving);
  const rest = curRows().map((r) => r.id).filter((id) => !m.has(id));
  const shown = rowIds().filter((id) => !m.has(id));
  if (vis < shown.length) return rest.indexOf(shown[vis]);
  return shown.length ? rest.indexOf(shown[shown.length - 1]) + 1 : rest.length;
}
function showDrop(d) {
  for (const r of document.querySelectorAll('.drop-before, .drop-after')) r.classList.remove('drop-before', 'drop-after');
  $('list').classList.remove('drop-end');
  if (!d) return;
  if (d.target) d.target.classList.add(d.after ? 'drop-after' : 'drop-before');
  else $('list').classList.add('drop-end');
}
function overList(e) {
  const b = $('list').getBoundingClientRect();
  return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top - 6 && e.clientY <= b.bottom + 10;
}
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_PX) return;
    drag.on = true;
    tipFor(null);
    document.body.classList.add('dragging');
    const g = $('ghost');
    g.textContent = drag.label;
    g.hidden = false;
  }
  const g = $('ghost');
  g.style.left = `${e.clientX + 10}px`;
  g.style.top = `${e.clientY + 6}px`;
  drag.drop = overList(e) ? dropIndex(e.clientY) : null;
  showDrop(drag.drop);
  // near the scroller's edges: scroll
  const sc = $('scroll').getBoundingClientRect();
  if (e.clientY < sc.top + 14) $('scroll').scrollTop -= 8;
  else if (e.clientY > sc.bottom - 14) $('scroll').scrollTop += 8;
});
function endDrag(e) {
  if (!drag) return;
  const d = drag;
  drag = null;
  document.body.classList.remove('dragging');
  $('ghost').hidden = true;
  showDrop(null);
  if (!d.on) return;
  blockUntil = Date.now() + 200;       // the release is not a click
  const vis = d.drop && overList(e) ? d.drop.at : null;
  if (vis == null) return;
  const at = fullIndex(vis, d.kind === 'rows' ? d.ids : []);
  if (d.kind === 'rows') act('move', { ids: d.ids, at });
  else act('place', { ids: d.ids, at });
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', () => { if (drag) { drag.on = false; endDrag({}); } });
// tests: a drop at shown index `vis` (what endDrag sends)
window.__drag = (kind, ids, vis) => {
  const at = fullIndex(vis, kind === 'rows' ? ids : []);
  return kind === 'rows' ? act('move', { ids, at }) : act('place', { ids, at });
};
for (const b of document.querySelectorAll('.gbtn')) {
  b.addEventListener('click', () => {
    if (blocked() || b.dataset.g === group) return;
    group = b.dataset.g;
    sel.clear();
    ui('group', group);
    draw();
  });
}

// ------------------------------------------------------------------ clicks
let blockUntil = 0;
let draggingNow = false;
const blocked = () => draggingNow || Date.now() < blockUntil;

$('list').addEventListener('pointerdown', (e) => {
  const row = e.target.closest('.row');
  if (!row || e.button !== 0 || blocked() || !editing) return;
  const id = row.dataset.id;
  if (!sel.has(id) && !e.ctrlKey && !e.shiftKey) { sel.clear(); sel.add(id); anchor = id; draw(); }
  const ids = selected().includes(id) ? selected() : [id];
  const name = curRows().find((r) => r.id === id)?.name || '';
  drag = { kind: 'rows', ids, x: e.clientX, y: e.clientY, on: false, label: ids.length > 1 ? `${ids.length}개` : name, plain: !e.ctrlKey && !e.shiftKey };
});
$('list').addEventListener('click', (e) => {
  const row = e.target.closest('.row');
  if (!row || blocked()) return;
  const id = row.dataset.id;
  const r = curRows().find((x) => x.id === id);
  if (!r) return;
  if (editing) { selectClick(id, e); return; }
  if (r.gone) return;
  if (e.target.closest('[data-minus]')) { if (r.n > 0) act('bump', { id, by: -1 }); return; }
  if (r.kind === 'count') act('bump', { id, by: r.done ? 0 : 1 });
  else act('toggle', { id });
});
$('list').addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.row');
  if (!row || blocked()) return;
  e.preventDefault();
  const id = row.dataset.id;
  let ids = [id];
  if (editing) {
    if (!sel.has(id)) { sel.clear(); sel.add(id); anchor = id; draw(); }
    ids = selected();
  }
  tipFor(null);
  ui('row-menu', { char: charId, ids });
});
$('cats').addEventListener('pointerdown', (e) => {
  const it = e.target.closest('.citem');
  if (!it || e.button !== 0 || blocked()) return;
  const t = V.catalog.find((x) => x.id === it.dataset.tid);
  if (!t || curRows().some((r) => r.id === t.id)) return;
  drag = { kind: 'task', ids: [t.id], x: e.clientX, y: e.clientY, on: false, label: t.name };
});
$('cats').addEventListener('dblclick', (e) => {
  const it = e.target.closest('.citem');
  if (!it || blocked()) return;
  if (!curRows().some((r) => r.id === it.dataset.tid)) act('place', { id: it.dataset.tid });
});
$('cats').addEventListener('contextmenu', (e) => {
  const it = e.target.closest('.citem');
  if (!it || blocked()) return;
  e.preventDefault();
  tipFor(null);
  ui('cat-menu', { char: charId, id: it.dataset.tid });
});
$('tabs').addEventListener('click', (e) => {
  const t = e.target.closest('.ctab');
  if (!t || blocked() || renaming) return;
  if (t.dataset.add) { act('char-add', {}); pendingRename = '__new'; return; }
  if (t.dataset.id !== charId) { charId = t.dataset.id; sel.clear(); anchor = null; ui('char', charId); draw(); }
  else if (!document.body.classList.contains('expanded')) setExpanded(true);
});
$('tabs').addEventListener('dblclick', (e) => {
  const t = e.target.closest('.ctab');
  if (!t || !t.dataset.id || blocked()) return;
  startRename(t.dataset.id);
});
$('tabs').addEventListener('contextmenu', (e) => {
  const t = e.target.closest('.ctab');
  if (!t || !t.dataset.id || blocked()) return;
  e.preventDefault();
  tipFor(null);
  ui('tab-menu', t.dataset.id);
});
// A tab dragged to a new place (user 2026-11-30), in or out of 편집 모드: press and move 5 px = a drag (a press alone
// stays a tab click); a bar shows where it goes; let go off the tab row or Esc = nothing. The ☰ drag (the window) is
// its own button; while locked the overlay takes no mouse at all.
let tabDrag = null;           // { id, from, x, on, slot }
function tabSlot(clientX) {
  const tabs = [...$('tabs').querySelectorAll('.ctab[data-id]')];
  let k = tabs.length;
  for (let i = 0; i < tabs.length; i += 1) {
    const b = tabs[i].getBoundingClientRect();
    if (clientX < b.left + b.width / 2) { k = i; break; }
  }
  return { k, tabs };
}
function showTabSlot(k, tabs) {
  let bar = $('tabdrop');
  if (k == null) { if (bar) bar.remove(); return; }
  if (!bar) { bar = el('i', 'tabdrop'); bar.id = 'tabdrop'; document.body.append(bar); }
  const ref = tabs[Math.min(k, tabs.length - 1)].getBoundingClientRect();
  const x = k < tabs.length ? ref.left - 2 : ref.right + 1;
  bar.style.left = `${Math.round(x)}px`;
  bar.style.top = `${Math.round(ref.top)}px`;
  bar.style.height = `${Math.round(ref.height)}px`;
}
function overTabs(e) {
  const b = $('tabs').getBoundingClientRect();
  return e.clientX >= b.left - 8 && e.clientX <= b.right + 8 && e.clientY >= b.top - 10 && e.clientY <= b.bottom + 10;
}
function endTabDrag(e, cancel) {
  const d = tabDrag;
  tabDrag = null;
  showTabSlot(null);
  document.body.classList.remove('dragging');
  if (!d || !d.on) return;
  blockUntil = Date.now() + 250;       // the release is not a tab click
  if (cancel || !e || !overTabs(e)) return;
  const { k } = tabSlot(e.clientX);
  const to = k > d.from ? k - 1 : k;
  if (to !== d.from) act('char-move', { char: d.id, to });
}
$('tabs').addEventListener('pointerdown', (e) => {
  const t = e.target.closest('.ctab[data-id]');
  if (!t || e.button !== 0 || blocked() || renaming) return;
  const tabs = [...$('tabs').querySelectorAll('.ctab[data-id]')];
  tabDrag = { id: t.dataset.id, from: tabs.indexOf(t), x: e.clientX, on: false };
  try { t.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
});
$('tabs').addEventListener('pointermove', (e) => {
  if (!tabDrag) return;
  if (!tabDrag.on) {
    if (Math.abs(e.clientX - tabDrag.x) < DRAG_PX) return;
    tabDrag.on = true;
    tipFor(null);
    document.body.classList.add('dragging');
  }
  if (overTabs(e)) { const s = tabSlot(e.clientX); showTabSlot(s.k, s.tabs); } else showTabSlot(null);
});
$('tabs').addEventListener('pointerup', (e) => endTabDrag(e, false));
$('tabs').addEventListener('pointercancel', () => endTabDrag(null, true));
// (the Esc that cancels a drag ends there - it must not also leave 편집 모드)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && tabDrag) { e.preventDefault(); e.stopImmediatePropagation(); endTabDrag(null, true); }
}, true);
// tests: a tab dropped at slot k (0 = before the first tab, n = after the last)
window.__tabDrop = (id, k) => {
  const ids = V.chars.map((c) => c.id);
  const from = ids.indexOf(id);
  const to = k > from ? k - 1 : k;
  if (to !== from) act('char-move', { char: id, to });
};
function startRename(id) {
  if (!editing) { pendingRename = id; ui('edit', true); return; }     // the window takes the keyboard first
  renaming = id;
  drawTabs();
}
$('edit').addEventListener('click', () => { if (!blocked()) ui('edit', !editing); });
$('b-all').addEventListener('click', selectAll);
$('b-copy').addEventListener('click', copySel);
$('b-paste').addEventListener('click', pasteClip);
$('b-del').addEventListener('click', deleteSel);
$('b-done').addEventListener('click', () => ui('edit', false));
$('b-new').addEventListener('click', () => openForm(null));

document.addEventListener('keydown', (e) => {
  if (!editing || renaming) return;
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); selectAll(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'c') { e.preventDefault(); copySel(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'v') { e.preventDefault(); pasteClip(); }
  else if (e.key === 'Delete') { e.preventDefault(); deleteSel(); }
  else if (e.key === 'Escape') { e.preventDefault(); if (form) closeForm(); else if (sel.size) { sel.clear(); draw(); } else ui('edit', false); }
});

// ---------------------------------------------------------------- the chrome
// (the same as the other overlays': hit rectangles, tooltips, ☰ press-drag, the size bars, the update bubble)
window.watchHitRects('.hit, #panel', (list) => ui('hits', list), '#panel');
window.watchHitRects('.head .pill, #updpill, #panel, #sizer, #wsizer, #wsizer2', (list) => ui('near', list), { inert: true });
window.watchHitRects('#area', (list) => ui('keep', list), { inert: true });
document.addEventListener('mousemove', (e) => { if (!drag || !drag.on) tipFor(e.target.closest('.tipm')); });
window.addEventListener('mouseout', (e) => { if (!e.relatedTarget) tipFor(null); });

let tipEl = null;
let tipT = 0;
function tipFor(t) {
  if (t === tipEl) return;
  tipEl = t;
  clearTimeout(tipT);
  if (!t) { ui('tip', null); return; }
  tipT = setTimeout(() => {
    if (tipEl !== t || !document.contains(t) || !t.tipModel) return;
    const r = t.getBoundingClientRect();
    ui('tip', { model: t.tipModel, rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
  }, 40);
}
window.__tipTest = (sel2) => {
  const e = document.querySelector(sel2);
  if (!e || !e.tipModel) return false;
  const r = e.getBoundingClientRect();
  ui('tip', { model: e.tipModel, rect: { x: r.left, y: r.top, w: r.width, h: r.height } });
  return e.tipModel;
};
for (const e of document.querySelectorAll('[title]')) {
  e.tipModel = { lines: [e.getAttribute('title')] };
  e.dataset.tip = e.getAttribute('title');
  e.removeAttribute('title');
  e.classList.add('tipm');
}

const MENU_DRAG_PX = 5;
let press = null;
const menuEl = $('menu');
menuEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || blocked()) return;
  press = { x: e.screenX, y: e.screenY, drag: false };
  try { menuEl.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
});
menuEl.addEventListener('pointermove', (e) => {
  if (!press || press.drag) return;
  if (Math.hypot(e.screenX - press.x, e.screenY - press.y) >= MENU_DRAG_PX) {
    press.drag = true;
    tipFor(null);
    ui('drag-start');
  }
});
menuEl.addEventListener('pointerup', () => {
  if (!press) return;
  const wasDrag = press.drag;
  press = null;
  if (wasDrag) ui('drag-end');
  else if (!blocked()) ui('menu');
});
menuEl.addEventListener('pointercancel', () => {
  if (press && press.drag) ui('drag-end');
  press = null;
});
document.addEventListener('mousedown', (e) => {
  if (!draggingNow || press) return;
  e.preventDefault();
  e.stopPropagation();
  ui('drop');
}, true);

function setExpanded(on) {
  document.body.classList.toggle('expanded', on);
  ui('expanded', on);
}

let problems = [];
function setProblems(list) {
  problems = list;
  const m = $('menu');
  const bad = list.length > 0;
  m.textContent = bad ? '⚠' : '☰';
  m.classList.toggle('warn', bad);
  m.tipModel = { lines: [...(bad ? list.map((p) => '⚠ ' + p) : [])], note: '클릭: 메뉴 · 끌기: 위치 옮기기' };
}
setProblems([]);

let updPill = '';
let updToast = null;
let updToastT = 0;
let menuOpen = false;
function drawPill() {
  const p = $('updpill');
  const text = updToast ? updToast.text : updPill;
  p.hidden = !text || menuOpen;
  p.textContent = text;
  p.className = `updpill hit ${updToast ? `toast ${updToast.level}` : ''}`;
  placeBubble();
}
function placeBubble() {
  const b = $('updpill');
  if (b.hidden) return;
  const m = $('menu').getBoundingClientRect();
  const r = $('root').getBoundingClientRect();
  b.style.left = '0px';
  const w = b.offsetWidth;
  let left = document.body.classList.contains('left') ? m.left - r.left : m.right - r.left - w;
  left = Math.max(2, Math.min(left, r.width - w - 2));
  const up = document.body.classList.contains('up');
  b.style.top = `${Math.round(up ? m.top - r.top - 4 - b.offsetHeight : m.bottom - r.top + 4)}px`;
  b.style.left = `${Math.round(left)}px`;
  b.style.setProperty('--caret', `${Math.round(Math.max(4, Math.min(w - 12, left + w - (m.left - r.left + m.width / 2) - 4)))}px`);
}
new ResizeObserver(placeBubble).observe(document.querySelector('.head'));
$('updpill').addEventListener('click', () => {
  if (blocked()) return;
  if (updToast) { updToast = null; drawPill(); return; }
  ui('update-open');
});

let room = null;
let areaMode = false;
let sizing = null;
function fitList() {
  const list = $('scroll');
  let lim = room ? room.h : null;
  if (!lim) { list.style.maxHeight = ''; return; }
  if (areaMode) lim -= $('sizer').offsetHeight;
  const other = $('root').getBoundingClientRect().height - list.getBoundingClientRect().height;
  const mh = Math.max(40, Math.floor(lim - other)) + 'px';
  if (list.style.maxHeight !== mh) list.style.maxHeight = mh;
}
const sizer = $('sizer');
sizer.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || blocked()) return;
  e.preventDefault();
  try { e.target.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
  const base = Math.round(areaMode && room && room.h ? room.h : $('root').getBoundingClientRect().height);
  sizing = base;
  tipFor(null);
  document.body.classList.add('sizing');
  ui('height-drag', { on: true, base, min: 80 });
  const done = () => {
    sizer.removeEventListener('pointerup', done);
    sizer.removeEventListener('pointercancel', done);
    sizing = null;
    document.body.classList.remove('sizing');
    ui('height-drag', { on: false });
  };
  sizer.addEventListener('pointerup', done);
  sizer.addEventListener('pointercancel', done);
});
sizer.addEventListener('dblclick', () => { if (!blocked()) ui('maxh', null); });

const wsizer = $('wsizer');
let defWidth = 260;
function setWidthTip(w, def) {
  if (def) defWidth = def;
  wsizer.tipModel = { lines: [`너비 ${w}px`, '끌기: 너비 바꾸기', `두 번 클릭: 기본 너비 (${defWidth}px)`] };
  $('wsizer2').tipModel = wsizer.tipModel;
}
let wsizerBlock = 0;
for (const [bar, edge, cls] of [[wsizer, 'free', 'wsizing'], [$('wsizer2'), 'anchored', 'wsizing2']]) {
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || blocked()) return;
    e.preventDefault();
    try { e.target.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    tipFor(null);
    document.body.classList.add(cls);
    ui('width-drag', { on: true, min: 180, edge });
    const done = () => {
      bar.removeEventListener('pointerup', done);
      bar.removeEventListener('pointercancel', done);
      document.body.classList.remove(cls);
      ui('width-drag', { on: false });
      blockUntil = wsizerBlock = Date.now() + 300;
    };
    bar.addEventListener('pointerup', done);
    bar.addEventListener('pointercancel', done);
  });
  bar.addEventListener('dblclick', () => { if (!blocked() || blockUntil === wsizerBlock) ui('width-reset'); });
}
new ResizeObserver(() => {
  fitList();
  placeBubble();
  ui('height', $('root').getBoundingClientRect().height + 2);
}).observe($('root'));

// the reset line counts down between views
setInterval(() => { if (V) { V.now = Date.now(); if (!editing && !drag) { const f = $('foot'); if (f.childElementCount) drawList(); } } }, 30 * 1000);

window.hh.onFeed((d) => {
  if (d.type === 'view') {
    const was = editing;
    V = d;
    charId = d.char;
    leftOnly = !!d.leftOnly;
    group = d.group || 'all';
    editing = !!d.editing;
    if (!editing) { sel.clear(); anchor = null; renaming = null; form = null; }
    for (const id of [...sel]) if (!curRows().some((r) => r.id === id)) sel.delete(id);
    if (editing && !was && pendingRename && pendingRename !== '__new') { renaming = pendingRename; pendingRename = null; }
    if (pendingRename === '__new') { renaming = charId; pendingRename = null; }
    draw();
  } else if (d.type === 'rename') {
    startRename(d.char);
  } else if (d.type === 'form') {
    if (V) openForm(d.id);
  } else if (d.type === 'window') {
    document.body.classList.toggle('expanded', !!d.expanded);
    document.body.classList.toggle('left', d.align === 'left');
    document.body.classList.toggle('wbar-left', d.wside === 'left');
    document.body.classList.toggle('wbar-right', d.wside !== 'left');
    document.body.classList.toggle('up', d.valign === 'bottom');
    document.body.classList.toggle('wboth', !!d.wboth);
    placeBubble();
    if (d.width) setWidthTip(d.width, d.defWidth);
    if (d.text) { document.documentElement.style.setProperty('--text', String(d.text / 100)); fitList(); placeBubble(); }
  } else if (d.type === 'width') {
    const lab = $('wlabel');
    lab.textContent = `너비 ${d.width}px`;
    lab.hidden = !d.live;
    setWidthTip(d.width);
  } else if (d.type === 'mode') {
    document.body.classList.toggle('app', !!d.app);
    $('modepill').tipModel = { lines: ['게임 창이 없어 일반 창으로 표시합니다', '게임이 켜지면 오버레이로 돌아갑니다'] };
    $('modepill').classList.add('tipm');
  } else if (d.type === 'room') {
    room = { h: d.h, game: d.game, max: d.max };
    areaMode = !!d.area;
    document.body.classList.toggle('area', areaMode);
    fitList();
    placeBubble();
  } else if (d.type === 'hover-reset') {
    tipFor(null);
  } else if (d.type === 'problems') {
    setProblems(d.list || []);
  } else if (d.type === 'movemode') {
    draggingNow = !!d.on;
    document.body.classList.toggle('moving', draggingNow);
    document.body.classList.toggle('blocked', draggingNow && !!d.blocked);
    if (!draggingNow) blockUntil = Date.now() + 300;
  } else if (d.type === 'update') {
    $('menu').classList.toggle('upd', !!d.version);
    updPill = d.pill ? (d.beta ? '새 베타가 있습니다!' : '새로운 업데이트가 있습니다!') : '';
    drawPill();
  } else if (d.type === 'update-toast') {
    updToast = { text: d.text, level: d.level || 'info' };
    drawPill();
    clearTimeout(updToastT);
    updToastT = setTimeout(() => { updToast = null; drawPill(); }, (d.sec || 3) * 1000);
  } else if (d.type === 'menu') {
    blockUntil = d.open ? Infinity : Date.now() + 300;
    menuOpen = !!d.open;
    drawPill();
  } else if (d.type === 'bars') {
    document.body.classList.toggle('bars', !!d.on);
  }
});
