// 숙제도우미's page. main.js sends the whole picture ({type: 'view'}: characters with their rows, the catalog, the
// next resets) and the overlay's state; every change goes back as ui('do', { op, ... }) and comes back as a new view.
// Ids only say which row to main.js - nothing here shows them.
//
// For looking and checking (user 2026-11-30): a click on a row = done / not done (수행형) or +1 (수량형; − on its
// left), right-click = its menu (필수 / 관심 / 안 함 ...); tabs pick, drag to reorder; 모두 / 주간 / 일일. Editing - the
// lists, the catalog, names - is 숙제 편집, a card window of its own (editor-ui.js): ✎, or a double-click on a tab
// (that tab's name ready to change). The overlay never takes the keyboard.
'use strict';
const $ = (id) => document.getElementById(id);
let V = null;                 // the last view
let charId = null;
let leftOnly = false;
let group = 'all';            // 모아보기: all | weekly (주간 + 이벤트(주간)) | daily - every tab
// 잠금 때 짧게 (user 2026-11-30): while locked, only the first SHORT_N 필수 not done yet (the picked character and 모아보기,
// in list order) - no header, no 모아보기 buttons, no reset line (main.js windowState short)
const SHORT_N = 3;
let short = false;
const GROUP_NAME = { all: '모두', weekly: '주간', daily: '일일' };
const inGroup = (type, g) => g === 'all' || (g === 'daily' ? type === 'daily' : type === 'weekly' || type === 'event-weekly');
const progText = (p) => (!p || !p.total ? '필수 숙제 없음' : `필수 ${p.total}개 중 ${p.done}개 완료`);
const TY = { daily: '일', weekly: '주', 'event-weekly': '주벤', event: '이벤', goal: '목표' };
const LEVEL = { must: '필수', want: '관심', skip: '안 함' };
// the palette (store.js COLORS) - soft enough to read on the dark panel
const COLORS = { gold: '#ffd34a', orange: '#ff9a3c', red: '#ff7b6e', pink: '#ff8fc8', violet: '#b79cff', blue: '#6cb8ff', teal: '#4fd6c0', green: '#7ddc7a' };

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
// 비축형 (user 12-15): numbers with thousands marks; when a count was taken ("14:32 (방금)" / "12-14 22:10 (16시간 전)")
const num = (n) => Number(n).toLocaleString('ko-KR');
function measured(at) {
  const d = new Date(at + 9 * 3600000);
  const t = new Date(Date.now() + 9 * 3600000);
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  const day = d.getUTCFullYear() === t.getUTCFullYear() && d.getUTCMonth() === t.getUTCMonth() && d.getUTCDate() === t.getUTCDate()
    ? hm : `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${hm}`;
  const ago = Date.now() - at;
  return `${day} (${ago < 60000 ? '방금' : `${inText(ago)} 전`})`;
}
const SOURCE_NAME = { inventory: '인벤토리', character_storage: '캐릭터 창고', account_storage: '계정 창고' };
// 비축형's picture: its item's (item-icons.js), unless the user chose an icon
function itemIconEl(r) {
  const i = el('span', 'gi item');
  if (window.itemIcons && r.item) i.innerHTML = window.itemIcons.svg(r.item, (V.itemTypes || {})[r.item] || '', 14).replace('<svg ', '<svg class="ii" ');
  return i;
}
// the count's cell: "1,240/2,000"; the connector lost (not done): 무게추's broken plug in the count's place
const PLUG = '<svg class="plug" viewBox="20 8 120 46" aria-hidden="true"><g transform="translate(69 30) rotate(20) scale(3.8) translate(-12 -9)"><use href="#plug" clip-path="url(#plug-left)"/></g><g transform="translate(85 34) rotate(-24) scale(3.8) translate(-12 -9)"><use href="#plug" clip-path="url(#plug-right)"/></g></svg>';
function stockCell(r) {
  const c = el('span', 'cnt num');
  const s = r.stock || {};
  if (s.state === 'lost' && !r.done) { c.innerHTML = PLUG; c.append(`/${num(r.goal)}`); return c; }
  c.textContent = `${r.n == null ? '—' : num(r.n)}/${num(r.goal)}`;
  return c;
}
function stockTip(r) {
  const s = r.stock || {};
  const lost = s.state === 'lost';
  const rows = [['유형', V.types[r.type] || ''], ['방식', V.kinds.stock || '비축형'], ['아이템', r.item || '']];
  rows.push(['재고', `${lost || r.n == null ? '—' : num(r.n)} / ${num(r.goal)}`, lost || s.state === 'stale' ? 'dim' : '']);
  if (r.done) rows.push(['상태', '완료 (직접 표시)']);
  else if (!lost && r.n != null && r.n >= r.goal) rows.push(['상태', '만족 — 수량을 채웠습니다', 'good']);
  if (lost) { if (s.have != null && s.at) rows.push(['마지막 값', `${num(s.have)} · ${measured(s.at).replace(/ \(.*\)$/, '')}`, 'dim']); }
  else {
    const parts = (r.sources || []).filter((k) => s.parts && s.parts[k] != null).map((k) => `${SOURCE_NAME[k]} ${num(s.parts[k])}`);
    if (parts.length) rows.push(['합산', parts.join(' · ')]);
    if (s.at) rows.push(['잰 시각', measured(s.at), s.state === 'stale' ? 'dim' : '']);
  }
  if (r.due) rows.push(['마감', `${r.due}${r.left != null ? ` (${dueText(r)})` : ''}`]);
  if (r.level !== 'must') rows.push(['표시', LEVEL[r.level]]);
  const note = lost ? `AI 커넥터 연결 끊김 — ${s.why || ''}` : s.state === 'stale' ? '이 캐릭터로 접속하면 다시 잽니다' : r.memo || undefined;
  return { title: r.name, sub: r.builtin ? '기본 숙제' : '내 숙제', rows, ...(note ? { note } : {}),
    lines: [r.done ? '클릭: 완료 해제 · 오른쪽 클릭: 메뉴' : '클릭: 완료 · 오른쪽 클릭: 메뉴'] };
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
    t.append(el('span', 'nm', c.name));
    // filled by its progress in the chosen 모아보기 (일일 on every tab: the characters' 일일 side by side)
    const p = c.prog ? c.prog[group] : null;
    t.style.setProperty('--p', String(p && p.pct != null ? p.pct : 0));
    t.classList.toggle('full', !!(p && p.pct === 1));
    const rows = [[GROUP_NAME[group], progText(p)], ['관심 남음', String(n.want)]];
    // 캐릭터 자동 전환 (on): what this tab is linked to - a title worn by two linked tabs switches neither
    const ln = V.links && V.links[c.id];
    if (ln) rows.push(['연결', ln.dup ? `${ln.label} (칭호가 같은 탭이 둘)` : ln.label]);
    t.tipModel = { title: c.name, rows, note: '두 번 클릭: 이름 바꾸기 · 끌기: 순서 · 오른쪽 클릭: 메뉴' };
    box.append(t);
  }
}

function rowTip(r) {
  if (!r.gone && r.kind === 'stock') return stockTip(r);
  if (r.gone) return { title: '더 이상 제공 안 함', lines: ['이 기본 숙제는 새 판에서 빠졌습니다', '기록은 남아 있습니다 · 숙제 편집에서 뺄 수 있습니다'] };
  const rows = [['유형', V.types[r.type] || ''], ['방식', V.kinds[r.kind] || '']];
  if (r.kind === 'count') rows.push(['진행', `${r.n} / ${r.goal}`]);
  if (r.due) rows.push(['마감', `${r.due}${r.left != null ? ` (${dueText(r)})` : ''}`]);
  const reset = V.resets[r.type];
  if (reset) rows.push(['초기화', `${kst(reset)} (${inText(reset - V.now)} 뒤)`]);
  if (r.level !== 'must') rows.push(['표시', LEVEL[r.level]]);
  if (r.icon && iconLabel(r.icon)) rows.push(['아이콘', iconLabel(r.icon)]);
  return { title: r.name, sub: r.builtin ? '기본 숙제' : r.variant ? '기본 숙제 + 메모' : '내 숙제', rows, ...(r.memo ? { note: r.memo } : {}),
    lines: r.kind === 'count' ? ['클릭: +1 · −: 하나 빼기 · 오른쪽 클릭: 메뉴'] : ['클릭: 했음/안 했음 · 오른쪽 클릭: 메뉴'] };
}

let withDue = false;          // (drawList: some row shown has a due date - the column is there on every row)
function rowEl(r) {
  const d = el('div', 'row hit tipm');
  d.dataset.id = r.id;
  d.classList.toggle('done', r.done);
  d.classList.toggle('want', r.level === 'want');
  d.classList.toggle('skip', r.level === 'skip');
  d.classList.toggle('gone', r.gone);
  d.classList.toggle('past', r.past);
  if (r.color && COLORS[r.color]) d.style.setProperty('--c', COLORS[r.color]);
  d.style.setProperty('--p', String(r.pct || 0));
  if (r.type) d.classList.add(`k-${r.type}`);      // (the fill takes the type badge's colour - user 2026-11-30)
  d.append(el('span', 'fill'));
  if (r.kind === 'count' && !r.gone) {
    const m = el('span', `minus${r.n > 0 ? '' : ' off'}`, '−');
    m.dataset.minus = '1';
    d.append(m);
  } else d.append(el('span', 'box'));
  // fixed cells (user report 2026-11-30, rows were off by a pixel or two): the control, the type badge, the icon -
  // there even when empty - then the name; on the right the due date (when any row in the list has one) and the count
  d.append(el('span', `ty${r.type ? ` t-${r.type}` : ''}`, r.type ? TY[r.type] : ''));
  const stock = r.kind === 'stock' && !r.gone;
  if (stock) {
    const s = r.stock || {};
    d.classList.toggle('ok', !r.done && s.state !== 'lost' && r.n != null && r.n >= r.goal);     // 만족: counted enough, not clicked
    d.classList.toggle('stale', !r.done && s.state === 'stale');
    d.classList.toggle('lost', !r.done && s.state === 'lost');
  }
  d.append(r.icon ? iconEl(r.icon) : stock && r.item ? itemIconEl(r) : el('span', 'gi none'));
  d.append(el('span', 'nm', r.name));
  d.append(el('span', 'memo', r.memo && !r.builtin ? ` - ${r.memo}` : ''));   // (an app task's memo is its tooltip only)     // "레이드 - 화이트 서큐버스": dimmer, cut first (always there: it takes the room)
  if (withDue) d.append(el('span', 'due num', r.due ? dueText(r) : ''));
  d.append(stock ? stockCell(r) : el('span', 'cnt num', r.kind === 'count' && !r.gone ? `${r.n}/${r.goal}` : ''));
  d.tipModel = rowTip(r);
  return d;
}

function visibleRows() {
  const rows = curRows().filter((r) => r.gone || inGroup(r.type, group));
  if (short) return rows.filter((r) => r.level === 'must' && !r.gone && !r.done && !r.past).slice(0, SHORT_N);
  return rows.filter((r) => r.level !== 'skip' && !(leftOnly && (r.done || r.past)));
}

function drawList() {
  const list = $('list');
  list.replaceChildren();
  const rows = visibleRows();
  withDue = rows.some((r) => r.due);
  for (const r of rows) list.append(rowEl(r));
  if (!rows.length) {
    const all = curRows();
    // (짧게 with nothing left: one dim line stays - an empty window would lose where the lock is)
    const text = short ? '남은 숙제 없음' : !all.length ? '숙제가 없습니다 — ✎ 숙제 편집에서 넣기'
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
  drawTabs();
  drawGroups();
  drawList();
}

for (const b of document.querySelectorAll('.gbtn')) {
  b.addEventListener('click', () => {
    if (blocked() || b.dataset.g === group) return;
    group = b.dataset.g;
    ui('group', group);
    draw();
  });
}

// ------------------------------------------------------------------ clicks
let blockUntil = 0;
let draggingNow = false;
const blocked = () => draggingNow || Date.now() < blockUntil;

$('list').addEventListener('click', (e) => {
  const row = e.target.closest('.row');
  if (!row || blocked()) return;
  const id = row.dataset.id;
  const r = curRows().find((x) => x.id === id);
  if (!r || r.gone) return;
  if (e.target.closest('[data-minus]')) { if (r.n > 0) act('bump', { id, by: -1 }); return; }
  if (r.kind === 'count') act('bump', { id, by: r.done ? 0 : 1 });
  else act('toggle', { id });
});
$('list').addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.row');
  if (!row || blocked()) return;
  e.preventDefault();
  tipFor(null);
  ui('row-menu', { char: charId, ids: [row.dataset.id] });
});
$('tabs').addEventListener('click', (e) => {
  const t = e.target.closest('.ctab[data-id]');
  if (!t || blocked()) return;
  if (t.dataset.id !== charId) { charId = t.dataset.id; ui('char', charId); draw(); }
  else if (!document.body.classList.contains('expanded')) setExpanded(true);
});
// a double-click on a tab: 숙제 편집 with that name ready to change
$('tabs').addEventListener('dblclick', (e) => {
  const t = e.target.closest('.ctab[data-id]');
  if (!t || blocked()) return;
  ui('edit', { rename: t.dataset.id });
});
$('tabs').addEventListener('contextmenu', (e) => {
  const t = e.target.closest('.ctab[data-id]');
  if (!t || blocked()) return;
  e.preventDefault();
  tipFor(null);
  ui('tab-menu', t.dataset.id);
});

// A tab dragged to a new place (user 2026-11-30): press and move 5 px = a drag (a press alone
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
  if (!t || e.button !== 0 || blocked()) return;
  const tabs = [...$('tabs').querySelectorAll('.ctab[data-id]')];
  tabDrag = { id: t.dataset.id, from: tabs.indexOf(t), x: e.clientX, on: false };
  try { t.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
});
$('tabs').addEventListener('pointermove', (e) => {
  if (!tabDrag) return;
  if (!tabDrag.on) {
    if (Math.abs(e.clientX - tabDrag.x) < 5) return;
    tabDrag.on = true;
    tipFor(null);
    document.body.classList.add('dragging');
  }
  if (overTabs(e)) { const s = tabSlot(e.clientX); showTabSlot(s.k, s.tabs); } else showTabSlot(null);
});
$('tabs').addEventListener('pointerup', (e) => endTabDrag(e, false));
$('tabs').addEventListener('pointercancel', () => endTabDrag(null, true));
// (Esc reaches the overlay only if it ever has the keyboard - a plain window: then it cancels the drag)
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
$('edit').addEventListener('click', () => { if (!blocked()) ui('edit', true); });


// ---------------------------------------------------------------- the chrome
// (the same as the other overlays': hit rectangles, tooltips, ☰ press-drag, the size bars, the update bubble)
window.watchHitRects('.hit, #panel', (list) => ui('hits', list), '#panel');
window.watchHitRects('.head .pill, #updpill, #panel, #sizer, #wsizer, #wsizer2', (list) => ui('near', list), { inert: true });
window.watchHitRects('#area', (list) => ui('keep', list), { inert: true });
document.addEventListener('mousemove', (e) => { if (!tabDrag || !tabDrag.on) tipFor(e.target.closest('.tipm')); });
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
window.__short = () => short;     // tests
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
setInterval(() => { if (V) { V.now = Date.now(); if (!tabDrag) { const f = $('foot'); if (f.childElementCount) drawList(); } } }, 30 * 1000);

window.hh.onFeed((d) => {
  if (d.type === 'view') {
    V = d;
    charId = d.char;
    leftOnly = !!d.leftOnly;
    group = d.group || 'all';
    document.body.classList.toggle('editing', !!d.editing);     // (the ✎ lit while 숙제 편집 is up)
    draw();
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
    if (!!d.short !== short) { short = !!d.short; document.body.classList.toggle('short', short); if (V) drawList(); }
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
