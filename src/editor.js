// 숙제 편집's page (editor-ui.js; user 2026-11-30: "좌(캐릭터들) <-> 우(항목들) 좌우로 끌어다 놓을 수 있도록").
// Left: the characters (chips: pick, rename by double-click, drag to reorder, +, right-click = its menu) and the
// picked one's list. Right: 숙제 보관함 (모두 / 주간 / 일일 / 이벤트·목표, a name search, + 새 숙제, the form).
// Right -> left = add (at the place dropped), left -> right = take out, left -> a character chip = copy there, up and
// down in the list = order; double-click adds / takes out. Several at once: click, Ctrl, Shift, Ctrl+A; Ctrl+C / V,
// Delete. Every change goes to main.js as it happens (ui 'do' - the same ops as the overlay's) and the view comes back:
// nothing to save. Ids only say which row; nothing here shows them.
'use strict';
const $ = (id) => document.getElementById(id);
let V = null;
let charId = null;
let filter = 'all';
let query = '';
const pick = { left: new Set(), right: new Set() };    // selected ids, each side
const anchor = { left: null, right: null };
let side = 'left';             // where the keyboard's Ctrl+A / C / V / Delete go: the side last clicked
let clip = null;               // 복사: [{ id, level }]
let renaming = null;
let form = null;
const TY = { daily: '일', weekly: '주', 'event-weekly': '주벤', event: '이벤', goal: '목표' };
const LEVEL = { must: '필수', want: '관심', skip: '안 함' };
const COLORS = { gold: '#ffd34a', orange: '#ff9a3c', red: '#ff7b6e', pink: '#ff8fc8', violet: '#b79cff', blue: '#6cb8ff', teal: '#4fd6c0', green: '#7ddc7a' };
const COLOR_NAME = { gold: '금색', orange: '주황', red: '빨강', pink: '분홍', violet: '보라', blue: '파랑', teal: '청록', green: '초록' };
const TYPE_OPTS = [['daily', '일간'], ['weekly', '주간'], ['event-weekly', '이벤트(주간)'], ['event', '이벤트'], ['goal', '목표']];
// 비축형 (user 12-15): a 목표 task only - an item (아이템 선택, RA's picker), how many, and where to add up
const STOCK_SOURCES = ['inventory', 'character_storage', 'account_storage'];
const SOURCE_LABEL = { inventory: ['인벤토리', '지금 캐릭터의 가방'], character_storage: ['캐릭터 창고', '지금 캐릭터의 창고'], account_storage: ['계정 창고', '모든 캐릭터가 함께 쓰는 창고'] };
const itemSvg = (name, size, type) => (window.itemIcons && name ? window.itemIcons.svg(name, type || (V && V.itemTypes && V.itemTypes[name]) || '', size).replace('<svg ', '<svg class="ii" ') : '');
const inFilter = (type, f) => f === 'all' || (f === 'daily' ? type === 'daily' : f === 'weekly' ? type === 'weekly' || type === 'event-weekly' : type === 'event' || type === 'goal');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const send = (a, b) => window.hhe.act(a, b);
const act = (op, args) => send('do', { op, char: charId, ...args });
const iconEl = (id) => { const i = el('span', 'gi'); i.style.setProperty('--icon', `url("../assets/icons/game/${id}.svg")`); return i; };
// a 비축형 task without an icon of its own: its item's picture (item-icons.js) in the icon's cell
const itemIconEl = (name) => { const i = el('span', 'gi item'); i.innerHTML = itemSvg(name, 15); return i; };
const curChar = () => (V ? V.chars.find((c) => c.id === charId) : null);
const curRows = () => (curChar() ? curChar().rows : []);
const shownCats = () => V.catalog.filter((t) => inFilter(t.type, filter) && (!query || `${t.name} ${t.memo && !t.builtin ? t.memo : ''}`.toLowerCase().includes(query)));
const ids = (s) => (s === 'left' ? curRows().map((r) => r.id) : shownCats().map((t) => t.id));
const picked = (s) => ids(s).filter((id) => pick[s].has(id));

// ------------------------------------------------------------------ drawing
function drawChars() {
  const box = $('chars');
  box.replaceChildren();
  for (const c of V.chars) {
    const ln = V.links && V.links[c.id];
    const ch = el('span', `chip${c.id === charId ? ' on' : ''}${ln && ln.dup ? ' dup' : ''}`);
    ch.dataset.id = c.id;
    ch.title = `${c.name} · 숙제 ${c.rows.length}개${ln ? ` · 연결: ${ln.label}${ln.dup ? ' — 칭호가 같은 탭이 둘이라 자동 전환 안 함' : ''}` : ''} — 두 번 클릭: 이름 · 끌기: 순서 · 오른쪽 클릭: 메뉴`;
    if (renaming === c.id) {
      const inp = el('input');
      inp.value = c.name;
      inp.maxLength = 30;
      ch.append(inp);
      const end = (save) => {
        if (renaming !== c.id) return;
        renaming = null;
        const v = inp.value.trim();
        if (save && v && v !== c.name) act('rename', { char: c.id, name: v });
        else drawChars();
      };
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); });
      inp.addEventListener('blur', () => end(true));
      setTimeout(() => { inp.focus(); inp.select(); }, 0);
    } else ch.textContent = c.name;
    box.append(ch);
  }
  if (V.chars.length < 20) {
    const add = el('span', 'chip add', '+');
    add.dataset.add = '1';
    add.title = '캐릭터 추가';
    box.append(add);
  }
  // 캐릭터 자동 전환: two tabs linked to one title - said here only, dimmed (neither is switched to)
  if (V.links && Object.values(V.links).some((l) => l.dup)) box.append(el('span', 'dupnote', '칭호가 같은 탭이 둘'));
}
function itemEl(t, sideName, extra = {}) {
  const d = el('div', 'item');
  d.dataset.id = t.id;
  d.dataset.side = sideName;
  if (pick[sideName].has(t.id)) d.classList.add('sel');
  if (t.color && COLORS[t.color]) d.style.setProperty('--c', COLORS[t.color]);
  d.append(el('span', `ty${t.type ? ` t-${t.type}` : ''}`, t.type ? TY[t.type] : ''));
  d.append(t.icon ? iconEl(t.icon) : t.kind === 'stock' && t.item ? itemIconEl(t.item) : el('span', 'gi none'));        // (fixed cells - the icon's kept when there is none)
  d.append(el('span', 'nm', t.name));
  d.append(el('span', 'memo', t.memo && !t.builtin ? ` - ${t.memo}` : ''));   // (an app task's memo is its tooltip only)      // (always there: it takes the room between)
  d.append(el('span', 'meta', t.kind === 'count' ? `×${t.goal}` : t.kind === 'stock' ? `${Number(t.goal).toLocaleString('ko-KR')}개` : ''));
  d.append(el('span', 'meta', t.due ? t.due.slice(5) : ''));
  if (extra.level && extra.level !== 'must') { d.classList.add(extra.level); d.append(el('span', 'lvl', LEVEL[extra.level])); }
  if (extra.mine) d.append(el('span', 'mine', t.variant ? '메모' : '내 숙제'));
  if (extra.placed) d.classList.add('placed');
  if (extra.gone) d.classList.add('gone');
  const kind = t.kind === 'count' ? `수량형 · 목표 ${t.goal}` : t.kind === 'stock' ? `비축형 · ${t.item} ${Number(t.goal).toLocaleString('ko-KR')}개` : '수행형';
  const whose = t.builtin ? ' · 기본 숙제' : t.variant ? ' · 기본 숙제 + 메모' : '';
  d.title = [t.name, `${(V.types || {})[t.type] || ''} · ${kind}${whose}`, t.memo || '', extra.tip || ''].filter(Boolean).join('\n');
  return d;
}
function drawList() {
  const list = $('list');
  list.replaceChildren();
  const rows = curRows();
  for (const r of rows) {
    if (r.gone) {
      const d = itemEl(r.variant ? { ...r } : { id: r.id, name: '더 이상 제공 안 함', kind: 'check' }, 'left', { gone: true, tip: '새 판에서 빠진 기본 숙제 — 기록은 남아 있음' });
      list.append(d);
    } else list.append(itemEl(r, 'left', { level: r.level, tip: '끌기: 순서 · 오른쪽으로: 빼기 · 다른 캐릭터 위로: 복사' }));
  }
  if (!rows.length) list.append(el('div', 'empty', '오른쪽 숙제 보관함에서 끌어다 놓거나 두 번 클릭하세요'));
  const n = picked('left').length;
  $('selc').textContent = n ? `${n}개 선택` : `${rows.length}개${clip ? ` · 복사됨 ${clip.length}` : ''}`;
  for (const b of $('levels').querySelectorAll('button')) b.disabled = !n;
  $('b-copy').disabled = !n;
  $('b-del').disabled = !n;
  $('b-paste').disabled = !(clip && clip.length);
}
function drawCats() {
  const box = $('cats');
  box.replaceChildren();
  const placed = new Set(curRows().map((r) => r.id));
  const shown = shownCats();
  for (const ty of ['daily', 'weekly', 'event-weekly', 'event', 'goal']) {
    const items = shown.filter((t) => t.type === ty);
    if (!items.length) continue;
    box.append(el('div', 'group', V.types[ty]));
    for (const t of items) {
      box.append(itemEl(t, 'right', { placed: placed.has(t.id), mine: !t.builtin,
        tip: placed.has(t.id) ? '이미 이 캐릭터 목록에 있음' : '왼쪽으로 끌기 · 두 번 클릭: 넣기 · 오른쪽 클릭: 아이콘·색 / 고치기 / 복제' }));
    }
  }
  if (!shown.length) box.append(el('div', 'empty', query ? '찾는 숙제 없음' : '숙제 없음'));
  for (const b of $('filters').querySelectorAll('button')) b.classList.toggle('on', b.dataset.f === filter);
}
function draw() {
  if (!V) return;
  drawChars();
  drawList();
  drawCats();
  drawForm();
}

// ------------------------------------------------------------------ selection
function selectClick(s, id, e) {
  side = s;
  const all = ids(s);
  const set = pick[s];
  if (e.shiftKey && anchor[s] && all.includes(anchor[s])) {
    const [a, b] = [all.indexOf(anchor[s]), all.indexOf(id)].sort((x, y) => x - y);
    if (!e.ctrlKey) set.clear();
    for (const x of all.slice(a, b + 1)) set.add(x);
  } else if (e.ctrlKey || e.metaKey) {
    if (set.has(id)) set.delete(id); else set.add(id);
    anchor[s] = id;
  } else {
    set.clear();
    set.add(id);
    anchor[s] = id;
  }
  pick[s === 'left' ? 'right' : 'left'].clear();
  draw();
}
function selectAll() { for (const id of ids(side)) pick[side].add(id); draw(); }
function copySel() {
  const sel = picked('left');
  if (!sel.length) return;
  clip = curRows().filter((r) => sel.includes(r.id)).map((r) => ({ id: r.id, level: r.level }));
  hint(`${clip.length}개 복사됨 — 다른 캐릭터를 골라 붙여넣기`);
  drawList();
}
function pasteClip() { if (clip && clip.length) act('paste', { entries: clip }); }
function removeSel() {
  const sel = picked('left');
  if (!sel.length) return;
  act('remove', { ids: sel });
  for (const id of sel) pick.left.delete(id);
}
function addSel(at) {
  const have = new Set(curRows().map((r) => r.id));
  const sel = picked('right').filter((id) => !have.has(id));
  if (!sel.length) return;
  act('place', { ids: sel, at: at == null ? null : at });
}
let hintT = 0;
function hint(text) {
  $('hint').textContent = text;
  clearTimeout(hintT);
  hintT = setTimeout(() => { $('hint').textContent = ''; }, 3000);
}
window.__hhe = { selectAll, copySel, pasteClip, removeSel, addSel, picked, clip: () => clip, form: () => form, openForm: (id, variantOf) => openForm(id, variantOf),
  setFilter: (f) => { filter = f; draw(); }, side: (s) => { side = s; } };

// ------------------------------------------------------------------ the form
// openForm(id) changes a task; openForm(null, baseId) = 메모 붙여 복제 of an app task (a new variant)
function openForm(id, variantOf) {
  const base = variantOf ? V.catalog.find((x) => x.id === variantOf) : null;
  const t = id ? V.catalog.find((x) => x.id === id) : base;
  form = { id: id && t ? t.id : null, builtin: !!(t && t.builtin && !base), variant: !!(base || (t && t.variant)), variantOf: base ? base.id : null, why: '',
    fields: t ? { name: t.name, type: t.type, kind: t.kind, goal: t.goal || 3, due: t.due || '', memo: base ? '' : t.memo || '',
      item: t.item || null, sources: [...(t.sources || STOCK_SOURCES)] }      // (a new variant: its own memo, not its app task's tooltip)
      : { name: '', type: filter === 'weekly' ? 'weekly' : filter === 'other' ? 'event' : 'daily', kind: 'check', goal: 3, due: '', memo: '', item: null, sources: [...STOCK_SOURCES] },
    note: '',
    look: { icon: t ? t.icon || null : null, color: t ? t.color || null : null } };
  drawForm();
  const first = $('form').querySelector(form.variant ? 'input[name=memo]' : 'input[name=name]');
  if (first && !first.disabled) setTimeout(() => first.focus(), 0);
}
function closeForm() { form = null; drawForm(); }
function drawForm() {
  const f = $('form');
  $('right').classList.toggle('forming', !!form);
  if (!form) { f.hidden = true; f.replaceChildren(); return; }
  f.hidden = false;
  f.replaceChildren();
  const lockd = form.builtin || form.variant;        // a variant: the app task's name / type / goal
  const memoFree = !form.builtin;                     // (a variant's memo is its own)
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
  f.append(el('div', `head${form.builtin ? ' lockd' : ''}`, form.variantOf ? `메모 붙여 복제 — ${F.name}` : form.variant ? `메모 변형 — ${F.name}`
    : form.id ? (form.builtin ? '기본 숙제 — 아이콘·색만 바꿀 수 있습니다' : '내 숙제 고치기') : '새 숙제'));
  row('이름', input('name', 'text', F.name, { maxLength: 30, placeholder: '예: 은동전 모두 쓰기' }));
  const ty = el('select');
  ty.name = 'type'; ty.disabled = lockd;
  for (const [v, l] of TYPE_OPTS) { const o = el('option', null, l); o.value = v; o.selected = F.type === v; ty.append(o); }
  ty.addEventListener('change', () => {
    F.type = ty.value;
    // 비축형 is a 목표 task's only: another type takes it back to 수행형, and says so in the form
    if (F.kind === 'stock' && F.type !== 'goal') { F.kind = 'check'; form.note = '비축형은 목표 유형에서만 쓸 수 있어 수행형으로 바꿨습니다.'; }
    drawForm();
  });
  row('유형', ty);
  const seg = el('span', 'seg');
  for (const k of ['check', 'count', 'stock']) {
    const b = el('button', F.kind === k ? 'on' : '', V.kinds[k]);
    b.disabled = lockd || (k === 'stock' && F.type !== 'goal');
    if (k === 'stock') b.title = F.type === 'goal' ? '게임 아이템 재고를 AI 커넥터로 잽니다' : '목표 유형에서만 고를 수 있습니다';
    b.dataset.kind = k;
    b.addEventListener('click', () => { if (F.kind !== k) { F.kind = k; form.note = ''; } drawForm(); });
    seg.append(b);
  }
  const kr = row('방식', seg);
  if (F.kind === 'count') kr.append(el('span', 'fl', '목표'), input('goal', 'number', F.goal, { min: 1, max: 999 }));
  if (form.note) f.append(el('div', 'note warn', form.note));
  if (F.kind === 'stock') {
    const pick = el('button', 'pickitem');
    pick.type = 'button';
    pick.dataset.pick = '1';
    pick.disabled = lockd;
    pick.title = '아이템 고르기 — 이름 찾기 · 종류별 · 장비는 셀 수 없어 고를 수 없음';
    pick.innerHTML = itemSvg(F.item, 16);
    pick.append(el('span', `nm${F.item ? '' : ' none'}`, F.item || '아이템을 고르세요'), el('span', 'chg', '바꾸기…'));
    pick.addEventListener('click', () => send('pick-item', { selected: F.item || null }));
    row('아이템', pick);
    row('수량', input('goal', 'number', F.goal, { min: 1, max: 9999999, className: 'qty' }));
    const src = el('span', 'src');
    for (const k of STOCK_SOURCES) {
      const lab = el('label');
      lab.title = SOURCE_LABEL[k][1];
      const cb = el('input');
      cb.type = 'checkbox';
      cb.name = `src-${k}`;
      cb.checked = F.sources.includes(k);
      cb.disabled = lockd;
      cb.addEventListener('change', () => { F.sources = STOCK_SOURCES.filter((x) => (x === k ? cb.checked : F.sources.includes(x))); });
      lab.append(cb, document.createTextNode(SOURCE_LABEL[k][0]));
      src.append(lab);
    }
    row('합산', src);
    f.append(el('div', 'note', "게임 AI 커넥터로 잽니다(무료 조회). 수량을 채우면 '만족'으로 바뀌고, 완료는 직접 눌러 정합니다."));
  }
  if (F.type === 'event' || F.type === 'goal') row('마감', input('due', 'date', F.due));
  const memo = input('memo', 'text', F.memo, { maxLength: 200, placeholder: form.variant ? '예: 화이트 서큐버스 — 이름 뒤에 붙음' : '이름 뒤에 흐리게 · 툴팁에 전체' });
  memo.disabled = !memoFree;
  row('메모', memo);
  const icons = el('div', 'icons');
  const none = el('span', `none${form.look.icon ? '' : ' on'}`, F.kind === 'stock' && F.item ? null : '없음');
  if (F.kind === 'stock' && F.item) { none.innerHTML = itemSvg(F.item, 17); none.title = '고른 아이템 그림 (아이콘을 고르면 그것)'; }
  none.addEventListener('click', () => { form.look.icon = null; drawForm(); });
  icons.append(none);
  for (const ic of (V.icons || [])) {
    const s = el('span', form.look.icon === ic.id ? 'on' : '');
    s.dataset.icon = ic.id;
    s.title = ic.label;
    s.append(iconEl(ic.id));
    s.addEventListener('click', () => { form.look.icon = ic.id; drawForm(); });
    icons.append(s);
  }
  if (form.look.color) icons.style.setProperty('--c', COLORS[form.look.color]);
  row('아이콘', icons).style.alignItems = 'flex-start';
  const colors = el('div', 'colors');
  const base = el('span', `base${form.look.color ? '' : ' on'}`);
  base.title = '기본 (글자색)';
  base.addEventListener('click', () => { form.look.color = null; drawForm(); });
  colors.append(base);
  for (const [k, c] of Object.entries(COLORS)) {
    const s = el('span', form.look.color === k ? 'on' : '');
    s.dataset.color = k;
    s.style.setProperty('--c', c);
    s.title = COLOR_NAME[k];
    s.addEventListener('click', () => { form.look.color = k; drawForm(); });
    colors.append(s);
  }
  row('색', colors);
  if (form.why) f.append(el('div', 'why', form.why));
  const btns = el('div', 'btns');
  const cancel = el('button', 'ghost', '취소');
  cancel.addEventListener('click', closeForm);
  const save = el('button', 'primary', form.id ? '저장' : form.variantOf ? '복제해 넣기' : '만들어 넣기');
  save.dataset.save = '1';
  save.addEventListener('click', saveForm);
  btns.append(cancel, save);
  f.append(btns);
}
function saveForm() {
  if (!form) return;
  const F = form.fields;
  if (form.variantOf) {
    if (!String(F.memo || '').trim()) { form.why = '메모를 적어 주세요'; drawForm(); return; }
    act('task-variant', { base: form.variantOf, memo: F.memo, look: form.look, place: true });
    closeForm();
    return;
  }
  if (!form.builtin && !form.variant && !String(F.name || '').trim()) { form.why = '이름을 적어 주세요'; drawForm(); return; }
  const stock = F.kind === 'stock' && !form.builtin && !form.variant;
  if (stock && !F.item) { form.why = '아이템을 고르세요'; drawForm(); return; }
  if (stock && !F.sources.length) { form.why = '합산할 곳을 하나 이상 고르세요'; drawForm(); return; }
  const fields = { name: F.name, type: F.type, kind: F.kind, goal: F.kind !== 'check' ? Number(F.goal) || 1 : undefined,
    due: (F.type === 'event' || F.type === 'goal') && F.due ? F.due : null, memo: F.memo || '',
    ...(stock ? { item: F.item, sources: [...F.sources] } : {}) };
  act('task-save', { id: form.id, fields, look: form.look, place: !form.id });
  closeForm();
}

// ------------------------------------------------------------------ dragging
// press on an item / a chip, move 5 px = a drag. What it lands on decides: the left list (add / reorder), a chip
// (copy there; a chip dragged among chips = order), the right side (take out).
const DRAG_PX = 5;
let drag = null;     // { from: 'left' | 'right' | 'chip', ids, x, y, on, label, chip }
function within(e, node, pad = 0) {
  const b = node.getBoundingClientRect();
  return e.clientX >= b.left - pad && e.clientX <= b.right + pad && e.clientY >= b.top - pad && e.clientY <= b.bottom + pad;
}
function listSlot(clientY) {
  const items = [...$('list').querySelectorAll('.item')];
  const moving = drag && drag.from === 'left' ? new Set(drag.ids) : new Set();
  let i = 0;
  let target = null;
  for (const it of items) {
    const b = it.getBoundingClientRect();
    if (clientY < b.top + b.height / 2) { target = it; break; }
    if (!moving.has(it.dataset.id)) i += 1;
  }
  return { at: i, target, after: !target && items.length ? items[items.length - 1] : null };
}
function chipAt(e) { return [...$('chars').querySelectorAll('.chip[data-id]')].find((c) => within(e, c, 2)) || null; }
function chipSlot(clientX) {
  const chips = [...$('chars').querySelectorAll('.chip[data-id]')];
  let k = chips.length;
  for (let i = 0; i < chips.length; i += 1) { const b = chips[i].getBoundingClientRect(); if (clientX < b.left + b.width / 2) { k = i; break; } }
  return { k, chips };
}
function clearMarks() {
  for (const n of document.querySelectorAll('.drop-before, .drop-after, .drop-on, .drop-end')) n.classList.remove('drop-before', 'drop-after', 'drop-on', 'drop-end');
  const bar = $('chipdrop');
  if (bar) bar.remove();
}
// what a drop at the pointer would do -> { kind, ... } or null
function landing(e) {
  if (!drag) return null;
  if (drag.from === 'chip') {
    if (!within(e, $('chars'), 10)) return null;
    return { kind: 'char-move', ...chipSlot(e.clientX) };
  }
  const chip = chipAt(e);
  if (drag.from === 'left' && chip && chip.dataset.id !== charId) return { kind: 'copy', chip };
  if (drag.from === 'right' && chip) return { kind: 'place-to', chip };
  if (within(e, $('left'))) return drag.from === 'right' ? { kind: 'place', ...listSlot(e.clientY) } : { kind: 'move', ...listSlot(e.clientY) };
  if (drag.from === 'left' && within(e, $('right'))) return { kind: 'remove' };
  return null;
}
function showLanding(l) {
  clearMarks();
  if (!l) return;
  if (l.kind === 'copy' || l.kind === 'place-to') l.chip.classList.add('drop-on');
  else if (l.kind === 'remove') $('right').classList.add('drop-on');
  else if (l.kind === 'place' || l.kind === 'move') {
    if (l.target) l.target.classList.add('drop-before');
    else if (l.after) l.after.classList.add('drop-after');
    else $('list').classList.add('drop-end');
  } else if (l.kind === 'char-move') {
    const bar = el('i', 'chipdrop');
    bar.id = 'chipdrop';
    const ref = l.chips[Math.min(l.k, l.chips.length - 1)].getBoundingClientRect();
    bar.style.left = `${Math.round(l.k < l.chips.length ? ref.left - 2 : ref.right + 2)}px`;
    bar.style.top = `${Math.round(ref.top)}px`;
    bar.style.height = `${Math.round(ref.height)}px`;
    document.body.append(bar);
  }
}
// do what a landing says (also the tests' way in: window.__land)
function land(l, from, dragIds) {
  if (!l) return;
  if (l.kind === 'place') act('place', { ids: dragIds.filter((id) => !curRows().some((r) => r.id === id)), at: l.at });
  else if (l.kind === 'move') act('move', { ids: dragIds, at: l.at });
  else if (l.kind === 'remove') { act('remove', { ids: dragIds }); for (const id of dragIds) pick.left.delete(id); }
  else if (l.kind === 'copy') {
    const entries = curRows().filter((r) => dragIds.includes(r.id)).map((r) => ({ id: r.id, level: r.level }));
    const to = l.chip.dataset ? l.chip.dataset.id : l.chip;
    send('do', { op: 'paste', char: to, entries, keep: charId });
    hint(`${V.chars.find((c) => c.id === to)?.name || ''}에 ${entries.length}개 복사`);
  } else if (l.kind === 'place-to') {
    const to = l.chip.dataset ? l.chip.dataset.id : l.chip;
    send('do', { op: 'paste', char: to, entries: dragIds.map((id) => ({ id, level: 'must' })), keep: charId });
  } else if (l.kind === 'char-move') {
    const from2 = V.chars.findIndex((c) => c.id === dragIds[0]);
    const to = l.k > from2 ? l.k - 1 : l.k;
    if (to !== from2) send('do', { op: 'char-move', char: dragIds[0], to });
  }
}
window.__land = (kind, from, dragIds, extra = {}) => land({ kind, ...extra }, from, dragIds);
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || renaming) return;
  const it = e.target.closest('.item[data-id]');
  const ch = e.target.closest('.chip[data-id]');
  if (it) {
    const s = it.dataset.side;
    const id = it.dataset.id;
    if (s === 'right' && curRows().some((r) => r.id === id) && !pick.right.has(id)) return;   // placed already: nothing to drag
    let list = picked(s);
    if (!list.includes(id)) list = [id];
    const name = it.querySelector('.nm').textContent;
    drag = { from: s, ids: list, x: e.clientX, y: e.clientY, on: false, label: list.length > 1 ? `${list.length}개` : name, plain: !e.ctrlKey && !e.shiftKey, press: id };
  } else if (ch) {
    drag = { from: 'chip', ids: [ch.dataset.id], x: e.clientX, y: e.clientY, on: false, label: ch.textContent };
  }
});
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_PX) return;
    drag.on = true;
    document.body.classList.add('dragging');
    $('dragghost').textContent = drag.label;
    $('dragghost').hidden = false;
  }
  $('dragghost').style.left = `${e.clientX + 12}px`;
  $('dragghost').style.top = `${e.clientY + 8}px`;
  drag.l = landing(e);
  showLanding(drag.l);
  for (const sc of [$('list'), $('cats')]) {
    if (!within(e, sc)) continue;
    const b = sc.getBoundingClientRect();
    if (e.clientY < b.top + 16) sc.scrollTop -= 10; else if (e.clientY > b.bottom - 16) sc.scrollTop += 10;
  }
});
let blockUntil = 0;
// let go: the landing measured with the drag still set, then done; cancel (Esc, pointercancel): nothing
function endDrag(e, cancel) {
  const d = drag;
  const l = d && d.on && !cancel && e ? landing(e) : null;
  drag = null;
  document.body.classList.remove('dragging');
  $('dragghost').hidden = true;
  clearMarks();
  if (!d || !d.on) return;
  blockUntil = Date.now() + 200;     // the release is not a click
  land(l, d.from, d.ids);
}
document.addEventListener('pointerup', (e) => endDrag(e, false));
document.addEventListener('pointercancel', () => endDrag(null, true));

// ------------------------------------------------------------------ clicks
document.addEventListener('click', (e) => {
  if (Date.now() < blockUntil) return;
  const it = e.target.closest('.item[data-id]');
  if (it) { selectClick(it.dataset.side, it.dataset.id, e); return; }
  const ch = e.target.closest('.chip');
  if (ch && !renaming) {
    if (ch.dataset.add) { send('do', { op: 'char-add', rename: true }); return; }
    if (ch.dataset.id !== charId) { charId = ch.dataset.id; pick.left.clear(); anchor.left = null; send('char', charId); draw(); }
  }
});
document.addEventListener('dblclick', (e) => {
  const it = e.target.closest('.item[data-id]');
  if (it && it.dataset.side === 'right') { if (!curRows().some((r) => r.id === it.dataset.id)) act('place', { id: it.dataset.id }); return; }
  if (it && it.dataset.side === 'left') { act('remove', { ids: [it.dataset.id] }); pick.left.delete(it.dataset.id); return; }
  const ch = e.target.closest('.chip[data-id]');
  if (ch) { renaming = ch.dataset.id; drawChars(); }
});
document.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const it = e.target.closest('.item[data-id]');
  const ch = e.target.closest('.chip[data-id]');
  if (it && it.dataset.side === 'right') send('cat-menu', { char: charId, id: it.dataset.id });
  else if (it && it.dataset.side === 'left') {
    if (!pick.left.has(it.dataset.id)) { pick.left.clear(); pick.left.add(it.dataset.id); draw(); }
    send('row-menu', { char: charId, ids: picked('left') });
  } else if (ch) send('tab-menu', ch.dataset.id);
});
for (const b of $('levels').querySelectorAll('button')) b.addEventListener('click', () => { const sel = picked('left'); if (sel.length) act('level', { ids: sel, level: b.dataset.level }); });
for (const b of $('filters').querySelectorAll('button')) b.addEventListener('click', () => { filter = b.dataset.f; pick.right.clear(); draw(); });
$('q').addEventListener('input', () => { query = $('q').value.trim().toLowerCase(); pick.right.clear(); drawCats(); });
$('q').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { $('q').value = ''; query = ''; drawCats(); } });
$('b-copy').addEventListener('click', copySel);
$('b-paste').addEventListener('click', pasteClip);
$('b-del').addEventListener('click', removeSel);
$('b-new').addEventListener('click', () => openForm(null));
$('done').addEventListener('click', () => send('done'));
document.addEventListener('keydown', (e) => {
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (e.key === 'Escape') {
    e.preventDefault();
    if (drag) endDrag(null, true);
    else if (form) closeForm();
    else if (pick.left.size || pick.right.size) { pick.left.clear(); pick.right.clear(); draw(); }
    else send('done');
  } else if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); selectAll(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'c') { e.preventDefault(); copySel(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'v') { e.preventDefault(); pasteClip(); }
  else if (e.key === 'Delete') { e.preventDefault(); if (side === 'left') removeSel(); }
  else if (e.key === 'Enter' && side === 'right' && picked('right').length) { e.preventDefault(); addSel(null); }
});

window.hhe.onModel((m) => {
  if (m.type === 'view') {
    V = m;
    charId = m.char;
    for (const s of ['left', 'right']) for (const id of [...pick[s]]) if (!ids(s).includes(id)) pick[s].delete(id);
    if (m.rename) renaming = m.rename;
    draw();
  } else if (m.type === 'form') {
    openForm(m.id || null, m.variantOf || null);
  } else if (m.type === 'rename') {
    renaming = m.char;
    drawChars();
  } else if (m.type === 'picked') {
    // 아이템 선택's answer (picker-ui.js)
    if (form && form.fields.kind === 'stock' && typeof m.name === 'string') { form.fields.item = m.name; if (V) V.itemTypes = { ...(V.itemTypes || {}), [m.name]: m.itemType || '' }; form.why = ''; drawForm(); }
  } else if (m.type === 'said') {
    hint(m.text);
  }
});
