// 비축형 (user 12-15), offscreen: the overlay's rows (index.html + renderer.js) with a real store and a stand-in count -
// 일반 / 만족 / 완료, another character's last count (dimmed), the AI connector lost (the broken plug in the count's
// place), the tooltips (tip.html); 숙제 편집's form (editor.html) - 비축형 only for 목표, the item / 수량 / 합산 rows, the
// type changed back to 수행형 with its note, an item picked; 아이템 선택 (item-picker.html, RA's page) with
// picker-preload.js - the list, equipment off, a pick sent. Made-up characters only (본캐 / 부캐).
// Pictures: <MOBINGI_TEST_OUT>/stock/rows.png, stale.png, lost.png, tips.png, form.png, form-type.png, picker.png
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, SRC, out: OUTDIR } = require('../lib/env');
const { load } = require('../lib/extract');
const t = require('../lib/check')();
const out = OUTDIR('stock');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const UUIDISH = /(default|custom|char)-[0-9a-f]{8}-/;

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const storeLib = require(path.join(SRC, 'store.js'));
    const picker = require(path.join(SRC, 'picker-ui.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-stockpage-'));
    let counts = {};
    const store = storeLib.create({ file: path.join(dir, 'homework.json'), presets: path.join(SRC, 'presets.json'), stock: (cid, tk) => counts[`${cid}|${tk.item}`] || null });
    store.load();
    const { api } = load(path.join(SRC, 'main.js'), ['OPS'], { store, storeLib });
    const OPS = api.OPS;
    const icons = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', 'game', 'index.json'), 'utf8')).icons;
    const P = Object.fromEntries(store.catalog().map((x) => [x.name, x.id]));
    const [A, B] = store.view().chars.map((c) => c.id);
    const mk = (name, item, goal) => store.addTask({ name, type: 'goal', kind: 'stock', item, goal }).id;
    const steel = mk('강철괴 2천 개', '강철괴', 2000);
    const alloy = mk('합금강괴 500개', '합금강괴', 500);
    const hide = mk('상급 가죽 300개', '상급 가죽', 300);
    for (const n of ['일일 미션 보상', '던전']) store.place(A, P[n]);
    for (const id of [steel, alloy, hide]) store.place(A, id);
    store.place(B, steel);
    store.place(B, alloy);
    store.toggle(A, P['일일 미션 보상']);
    store.toggle(A, hide);
    const now = Date.now();
    const live = (have, parts) => ({ have, parts, at: now, state: 'live' });
    counts = {
      [`${A}|강철괴`]: live(1240, { inventory: 120, character_storage: 0, account_storage: 1120 }),
      [`${A}|합금강괴`]: live(530, { inventory: 0, character_storage: 0, account_storage: 530 }),
      [`${A}|상급 가죽`]: live(312, { inventory: 12, character_storage: 0, account_storage: 300 }),
      [`${B}|강철괴`]: { have: 880, parts: { inventory: 80, character_storage: 0, account_storage: 800 }, at: now - 16 * 3600000, state: 'stale' },
      [`${B}|합금강괴`]: { have: 500, parts: { inventory: 0, character_storage: 0, account_storage: 500 }, at: now - 16 * 3600000, state: 'stale' },
    };
    const itemTypes = { 강철괴: picker.typeOf('강철괴'), 합금강괴: picker.typeOf('합금강괴'), '상급 가죽': picker.typeOf('상급 가죽') };
    t.check('the catalog knows the items\' types (for their pictures)', itemTypes.강철괴 === '가공' && itemTypes['상급 가죽'] === '가공', JSON.stringify(itemTypes));
    t.check('equipment cannot be a 비축형 item (get_items does not list it); a material can', !picker.countable('가죽 갑옷 상의') && picker.countable('강철괴'));

    // ------------------------------------------------------------ the overlay rows
    const cfg = { char: A };
    const win = new BrowserWindow({ width: 300, height: 300, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'preload.js'), contextIsolation: true, sandbox: false } });
    const feed = (d) => win.webContents.send('feed', d);
    const view = () => feed({ type: 'view', ...store.view(), itemTypes, char: cfg.char, leftOnly: false, group: 'all', editing: false, icons });
    ipcMain.on('ui', (_e, action, arg) => {
      if (action === 'do' && OPS[arg.op]) { OPS[arg.op](arg); view(); }
      else if (action === 'char') { cfg.char = arg; view(); }
    });
    const pageErrors = [];
    const catchErrors = (w) => w.webContents.on('console-message', (...a) => { const e = a[0] && typeof a[0] === 'object' && 'message' in a[0] ? a[0] : { level: a[1], message: a[2] }; if (e.level === 'error' || e.level === 3) pageErrors.push(String(e.message).slice(0, 200)); });
    catchErrors(win);
    await win.loadFile(path.join(SRC, 'index.html'));
    const js = (code, w = win) => w.webContents.executeJavaScript(code);
    const shot = async (name, w = win) => fs.writeFileSync(path.join(out, `${name}.png`), (await w.webContents.capturePage()).toPNG());
    const settle = () => wait(250);
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 260, valign: 'top' });
    feed({ type: 'mode', app: false });
    view();
    await settle();
    const rowOf = (name) => `[...document.querySelectorAll('#list .row')].find((r) => r.querySelector('.nm').textContent === ${JSON.stringify(name)})`;
    const rowInfo = (name) => js(`(() => { const r = ${rowOf(name)}; return { cls: [...r.classList], cnt: r.querySelector('.cnt').textContent, plug: !!r.querySelector('.cnt .plug'),
      pic: !!r.querySelector('.gi.item svg'), box: !!r.querySelector('.box'), tip: r.tipModel }; })()`);
    let s1 = await rowInfo('강철괴 2천 개');
    t.check('일반: a box, the item\'s picture, "1,240/2,000", not 만족', s1.box && s1.pic && s1.cnt === '1,240/2,000' && !s1.cls.includes('ok') && !s1.cls.includes('done'), JSON.stringify(s1));
    const s2 = await rowInfo('합금강괴 500개');
    t.check('만족: green (class ok), not done, the number', s2.cls.includes('ok') && !s2.cls.includes('done') && s2.cnt === '530/500');
    const s3 = await rowInfo('상급 가죽 300개');
    t.check('완료: done as every task (no 만족 class)', s3.cls.includes('done') && !s3.cls.includes('ok'));
    const tipRows = (m) => Object.fromEntries(m.rows.map((r) => [r[0], r[1]]));
    t.check('tooltip 일반: 재고 · 합산 by place · 잰 시각 (방금) · the click line', tipRows(s1.tip).재고 === '1,240 / 2,000' && tipRows(s1.tip).합산 === '인벤토리 120 · 캐릭터 창고 0 · 계정 창고 1,120'
      && /\(방금\)$/.test(tipRows(s1.tip)['잰 시각']) && s1.tip.lines[0] === '클릭: 완료 · 오른쪽 클릭: 메뉴', JSON.stringify(s1.tip));
    t.check('tooltip 만족: "만족 — 수량을 채웠습니다" in green', s2.tip.rows.some((r) => r[0] === '상태' && r[1] === '만족 — 수량을 채웠습니다' && r[2] === 'good'));
    t.check('tooltip 완료: "완료 (직접 표시)", the click undoes', tipRows(s3.tip).상태 === '완료 (직접 표시)' && s3.tip.lines[0] === '클릭: 완료 해제 · 오른쪽 클릭: 메뉴');
    const prog = store.view().chars[0].prog.all;
    t.check('만족 counts as not done in the tab\'s numbers', prog.done === 2 && prog.total === 5, JSON.stringify(prog));
    await shot('rows');
    await js(`${rowOf('합금강괴 500개')}.click()`);
    await settle();
    t.check('a click on a 만족 row: done', store.view().chars[0].rows.find((r) => r.id === alloy).done && (await rowInfo('합금강괴 500개')).cls.includes('done'));
    await js(`${rowOf('합금강괴 500개')}.click()`);
    await settle();
    t.check('...and again: back to 만족', (await rowInfo('합금강괴 500개')).cls.includes('ok'));

    cfg.char = B;
    view();
    await settle();
    const st = await rowInfo('강철괴 2천 개');
    t.check('another character\'s tab: the last count dimmed (stale), its time and the note', st.cls.includes('stale') && st.cnt === '880/2,000' && /16시간 전/.test(tipRows(st.tip)['잰 시각'])
      && st.tip.note === '이 캐릭터로 접속하면 다시 잽니다', JSON.stringify(st.tip));
    await shot('stale');

    cfg.char = A;
    for (const k of Object.keys(counts)) counts[k] = { ...counts[k], state: 'lost', why: '게임 설정에서 MM AI 에이전트 활성화를 켜 주세요.' };
    view();
    await settle();
    const lo = await rowInfo('강철괴 2천 개');
    t.check('connector lost: the broken plug in the count\'s place, "/2,000"', lo.plug && lo.cnt === '/2,000' && lo.cls.includes('lost'), JSON.stringify(lo));
    t.check('connector lost tooltip: 재고 —, 마지막 값, why', tipRows(lo.tip).재고 === '— / 2,000' && /^1,240 · /.test(tipRows(lo.tip)['마지막 값'])
      && lo.tip.note === 'AI 커넥터 연결 끊김 — 게임 설정에서 MM AI 에이전트 활성화를 켜 주세요.', JSON.stringify(lo.tip));
    t.check('a done row keeps its numbers while lost', !(await rowInfo('상급 가죽 300개')).plug);
    await shot('lost');
    const text = await js('document.body.innerText');
    t.check('no id on the page', !UUIDISH.test(text));

    // the tooltips as tip.html draws them: tip-1 일반, tip-2 만족, tip-3 another character's, tip-4 the connector lost
    for (const [i, m] of [s1.tip, s2.tip, st.tip, lo.tip].entries()) {
      const tipWin = new BrowserWindow({ width: 340, height: 200, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
        webPreferences: { offscreen: true, preload: path.join(SRC, 'preload.js'), contextIsolation: true, sandbox: false } });
      catchErrors(tipWin);
      await tipWin.loadFile(path.join(SRC, 'tip.html'));
      tipWin.webContents.send('feed', { type: 'tip', seq: i + 1, model: m, text: 1 });
      await wait(300);
      t.check(`tooltip ${i + 1} drawn`, (await js("document.getElementById('tip').innerText", tipWin)).includes(m.title));
      await shot(`tip-${i + 1}`, tipWin);
      tipWin.destroy();
    }

    // ------------------------------------------------------------ 숙제 편집's form
    const cardwin = require(path.join(SRC, 'shared', 'cardwin.js'));
    const { W, H } = require(path.join(SRC, 'editor-ui.js'));
    const sent = [];
    const b = cardwin.toWindow({ x: 0, y: 0, width: W, height: H }, 1);
    const ed = new BrowserWindow({ width: b.width, height: b.height, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'editor-preload.js'), contextIsolation: true, sandbox: false } });
    catchErrors(ed);
    const eview = () => ed.webContents.send('editor', { type: 'view', ...store.view(), itemTypes, char: A, group: 'all', editing: true, icons });
    ipcMain.on('editor-ui', (_e, action, arg) => {
      sent.push([action, arg]);
      if (action === 'do' && OPS[arg.op]) { OPS[arg.op](arg); eview(); }
    });
    await ed.loadFile(path.join(SRC, 'editor.html'));
    eview();
    await settle();
    const ejs = (code) => js(code, ed);
    await ejs("document.querySelector('#filters [data-f=other]').click()");
    await ejs("document.getElementById('b-new').click()");
    await settle();
    const kinds = () => ejs("[...document.querySelectorAll('#form .seg button[data-kind]')].map((b) => [b.dataset.kind, b.disabled, b.className])");
    let k = await kinds();
    t.check('the form: 수행형 · 수량형 · 비축형; 비축형 off while the type is not 목표', k.map((x) => x[0]).join() === 'check,count,stock' && k[2][1] === true, JSON.stringify(k));
    await ejs("(() => { const s = document.querySelector('#form select[name=type]'); s.value = 'goal'; s.dispatchEvent(new Event('change')); return 1; })()");
    await ejs("document.querySelector('#form [data-kind=stock]').click()");
    await settle();
    const form = () => ejs(`({ labels: [...document.querySelectorAll('#form .fr .fl')].map((e) => e.textContent), pick: document.querySelector('#form [data-pick]')?.textContent,
      boxes: [...document.querySelectorAll('#form .src input')].map((i) => [i.name, i.checked]), note: [...document.querySelectorAll('#form .note')].map((e) => e.textContent) })`);
    let f = await form();
    t.check('비축형: 아이템 · 수량 · 합산 rows, the three places on, the note', ['아이템', '수량', '합산'].every((l) => f.labels.includes(l)) && f.boxes.every((x) => x[1]) && f.boxes.length === 3
      && f.note.includes("게임 AI 커넥터로 잽니다(무료 조회). 수량을 채우면 '만족'으로 바뀌고, 완료는 직접 눌러 정합니다.") && /아이템을 고르세요/.test(f.pick), JSON.stringify(f));
    await ejs("(() => { const i = document.querySelector('#form input[name=name]'); i.value = '강철괴 모으기'; i.dispatchEvent(new Event('input')); return 1; })()");
    await ejs("document.querySelector('#form [data-save]').click()");
    await settle();
    t.check('saving without an item: "아이템을 고르세요" in the form', (await ejs("document.querySelector('#form .why')?.textContent")) === '아이템을 고르세요');
    await ejs("document.querySelector('#form [data-pick]').click()");
    t.check('아이템 고르기 asks main for the picker', sent.some(([a]) => a === 'pick-item'));
    ed.webContents.send('editor', { type: 'picked', name: '강철괴', itemType: '가공' });
    await settle();
    f = await form();
    t.check('the item picked shows in the form (its picture too)', /강철괴/.test(f.pick) && await ejs("!!document.querySelector('#form [data-pick] svg')"));
    await ejs("(() => { const i = document.querySelector('#form input[name=goal]'); i.value = '2000'; i.dispatchEvent(new Event('input')); return 1; })()");
    await ejs("(() => { const c = document.querySelector('#form input[name=src-character_storage]'); c.checked = false; c.dispatchEvent(new Event('change')); return 1; })()");
    await shot('form', ed);
    await ejs("document.querySelector('#form [data-save]').click()");
    await settle();
    const made = store.catalog().find((x) => x.name === '강철괴 모으기');
    t.check('saved: 비축형, item, 2,000, the places chosen', made && made.kind === 'stock' && made.item === '강철괴' && made.goal === 2000 && made.sources.join() === 'inventory,account_storage', JSON.stringify(made));
    await ejs("document.getElementById('b-new').click()");
    await ejs("(() => { const s = document.querySelector('#form select[name=type]'); s.value = 'goal'; s.dispatchEvent(new Event('change')); return 1; })()");
    await ejs("document.querySelector('#form [data-kind=stock]').click()");
    await ejs("(() => { const s = document.querySelector('#form select[name=type]'); s.value = 'weekly'; s.dispatchEvent(new Event('change')); return 1; })()");
    await settle();
    k = await kinds();
    f = await form();
    t.check('the type changed: back to 수행형, 비축형 off, the yellow note', k[0][2] === 'on' && k[2][1] === true && f.note.includes('비축형은 목표 유형에서만 쓸 수 있어 수행형으로 바꿨습니다.'), JSON.stringify([k, f.note]));
    await shot('form-type', ed);
    ed.destroy();

    // ------------------------------------------------------------ 아이템 선택 (RA's page)
    const pw = new BrowserWindow({ width: 560, height: 600, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'picker-preload.js'), contextIsolation: true, sandbox: false } });
    catchErrors(pw);
    const picks = [];
    ipcMain.on('item-picker', (_e, action, input) => picks.push([action, input]));
    await pw.loadFile(path.join(SRC, 'item-picker.html'));
    pw.webContents.send('item-picker-feed', { type: 'scenario-init', ...picker.items(), mode: 'stockpile', selected: '강철괴' });
    await settle();
    const pj = (code) => js(code, pw);
    t.check('the picker lists the catalog, 강철괴 chosen', await pj("document.querySelectorAll('#list .opt').length > 10 && !!document.querySelector('#list .opt[aria-selected=true]')"));
    await pj("document.getElementById('choose').click()");
    await settle();
    t.check('고르기 sends the name back', picks.some(([a, i]) => a === 'pick-item' && i && i.name === '강철괴'), JSON.stringify(picks));
    await shot('picker', pw);

    // 재료 (12-15): the drop-only inputs - found by search, each with its icon, no method tag, selectable
    await pj("{ const s = document.getElementById('search'); s.value = '영혼석'; s.dispatchEvent(new Event('input')); }");
    await settle();
    const soul = await pj(`[...document.querySelectorAll('#list .opt')].map((o) => ({ n: o.querySelector('.n').textContent,
      icon: !!o.querySelector('.ico svg path'), tags: [...o.querySelectorAll('.tag')].map((x) => x.textContent), off: o.classList.contains('off') }))`);
    t.check('검색 영혼석: the 10 (6 now + 4 coming), each drawn, no method tag, none dimmed', soul.length === 10
      && soul.every((r) => r.icon && !r.off && !r.tags.some((x) => /제작|가공|채집/.test(x))) && soul.some((r) => r.n === '모독의 영혼석'), JSON.stringify(soul));
    await shot('picker-soul', pw);
    await pj("{ const s = document.getElementById('search'); s.value = ''; s.dispatchEvent(new Event('input')); [...document.querySelectorAll('#rail button')].find((b) => b.textContent.startsWith('재료')).click(); }");
    await settle();
    t.check('the 재료 tab lists them all', await pj("document.querySelectorAll('#list .opt').length >= 109"));
    await shot('picker-mat', pw);
    pw.destroy();

    t.check('no page errors', !pageErrors.length, pageErrors.join(' | '));
  } catch (e) {
    t.fail('stock page', e);
  }
  app.exit(t.done() ? 0 : 1);
});
