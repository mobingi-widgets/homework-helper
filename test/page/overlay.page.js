// The overlay page (index.html + renderer.js), offscreen, with a stand-in main: a real store (a temp file, the real
// presets) and main.js's own OPS (pulled out with extract.js) - what the page sends is applied and the view comes back.
// Made-up characters only (본캐 / 부캐 / 부캐2 / 부캐3 - a first run's two and two added with +).
// For looking and checking only (editing is 숙제 편집 - test/page/editor.page.js):
// - tabs, rows (수행형 box, 수량형 − n/N), a click = done / +1, − = −1; the fill (row, 모아보기 buttons, tabs)
// - 모아보기 모두 / 주간 / 일일: the rows shown, kept (ui 'group')
// - ✎ / a double-click on a tab -> 숙제 편집 asked of main (with that tab to rename); right-click a row -> its menu
// - a tab dragged to a new place (the drop bar, Esc / off the row = nothing)
// - no id anywhere on the page's text or tooltips
// Pictures: <MOBINGI_TEST_OUT>/overlay/*.png
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, SRC, out: OUTDIR } = require('../lib/env');
const { load } = require('../lib/extract');
const t = require('../lib/check')();
const out = OUTDIR('overlay');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const UUIDISH = /(default|custom|char)-[0-9a-f]{8}-/;

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const storeLib = require(path.join(SRC, 'store.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-page-'));
    const store = storeLib.create({ file: path.join(dir, 'homework.json'), presets: path.join(SRC, 'presets.json') });
    store.load();
    const { api } = load(path.join(SRC, 'main.js'), ['OPS'], { store, storeLib });
    const OPS = api.OPS;
    const icons = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', 'game', 'index.json'), 'utf8')).icons;
    const P = Object.fromEntries(store.catalog().map((x) => [x.name, x.id]));

    // made-up characters, a list each, progress: 0 % / some / all of 일일
    store.addChar(); store.addChar();             // a first run has 본캐 / 부캐; + adds 부캐2, 부캐3
    const chars = store.view().chars.map((c) => c.id);
    const daily = ['일일 미션 보상', '던전', '검은 구멍 (일일)', '연금술', '아르바이트·사이드 퀘스트'];
    const weekly = ['주간 미션 보상', '필드 보스', '레이드', '어비스', '심층 던전 (주간)', '이벤트 출석'];
    for (const c of chars.slice(0, 3)) for (const n of [...daily, ...weekly]) store.place(c, P[n]);
    store.setLevel(chars[0], P['아르바이트·사이드 퀘스트'], 'want');
    store.setLevel(chars[0], P['검은 구멍 (일일)'], 'skip');
    store.addTask({ name: '은동전 모두 쓰기', type: 'daily', kind: 'check', memo: '상점 두 곳' });
    const coin = store.catalog().find((x) => x.name === '은동전 모두 쓰기').id;
    store.setLook(coin, { icon: 'cashshop', color: 'gold' });
    store.place(chars[0], coin, 1);
    const deliv = store.addTask({ name: '납품', type: 'weekly', kind: 'count', goal: 3 }).id;    // (the 수량형 example: the user's own, so preset changes leave it)
    store.place(chars[0], deliv);
    // 본캐: some of 일일 done, 부캐1: all of 일일, 부캐2: none
    store.toggle(chars[0], P['일일 미션 보상']); store.bump(chars[0], deliv, 2); store.setCount(chars[0], P['필드 보스'], 1);
    for (const n of daily) store.setCount(chars[1], P[n], 99);
    store.setCount(chars[1], P['레이드'], 1);

    let cfg = { char: chars[0], leftOnly: false, group: 'all' };
    const ui = [];
    const win = new BrowserWindow({ width: 300, height: 640, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'preload.js'), contextIsolation: true, sandbox: false } });
    const feed = (d) => win.webContents.send('feed', d);
    const view = () => feed({ type: 'view', ...store.view(), char: cfg.char, leftOnly: cfg.leftOnly, group: cfg.group, editing: false, icons });
    ipcMain.on('ui', (_e, action, arg) => {
      ui.push([action, arg]);
      if (action === 'do' && OPS[arg.op]) { OPS[arg.op](arg); view(); }
      else if (action === 'char') { cfg.char = arg; view(); }
      else if (action === 'group') { cfg.group = arg; view(); }
    });
    const pageErrors = [];
    win.webContents.on('console-message', (...a) => { const e = a[0] && typeof a[0] === 'object' && 'message' in a[0] ? a[0] : { level: a[1], message: a[2] }; if (e.level === 'error' || e.level === 3) pageErrors.push(String(e.message).slice(0, 200)); });
    await win.loadFile(path.join(SRC, 'index.html'));
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG());
    const last = (a) => { for (let i = ui.length - 1; i >= 0; i -= 1) if (ui[i][0] === a) return ui[i][1]; return null; };
    const settle = () => wait(250);
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 260, valign: 'top' });
    feed({ type: 'mode', app: false });
    view();
    await settle();
    const rowsText = () => js("[...document.querySelectorAll('#list .row .nm')].map((e) => e.textContent)");
    const rowOf = (name) => `[...document.querySelectorAll('#list .row')].find((r) => r.querySelector('.nm').textContent === ${JSON.stringify(name)})`;

    // ------------------------------------------------------------- normal
    const tabs = await js("[...document.querySelectorAll('.ctab')].map((e) => e.textContent)");
    t.check('4 tabs (본캐 / 부캐 / 부캐2 / 부캐3), no numbers on them', tabs.join() === '본캐,부캐,부캐2,부캐3', JSON.stringify(tabs));
    let names = await rowsText();
    t.check('rows in the list order; 안 함 hidden; 관심 shown', names[0] === '일일 미션 보상' && names[1] === '은동전 모두 쓰기' && !names.includes('검은 구멍 (일일)')
      && names.includes('아르바이트·사이드 퀘스트'), JSON.stringify(names));
    t.check('수행형: a box; 수량형: − and n/N', await js(`!!${rowOf('일일 미션 보상')}.querySelector('.box') && ${rowOf('납품')}.querySelector('.cnt').textContent === '2/3'
      && !!${rowOf('납품')}.querySelector('[data-minus]')`));
    t.check('the row fill: 2/3 -> 0.666..., a done 수행형 1', await js(`Math.abs(parseFloat(${rowOf('납품')}.style.getPropertyValue('--p')) - 2/3) < 0.01
      && ${rowOf('일일 미션 보상')}.style.getPropertyValue('--p') === '1' && ${rowOf('일일 미션 보상')}.classList.contains('done')`));
    t.check('the user\'s colour and icon on the row', await js(`${rowOf('은동전 모두 쓰기')}.style.getPropertyValue('--c') !== '' && !!${rowOf('은동전 모두 쓰기')}.querySelector('.gi')`));
    await shot('normal');
    await js(`${rowOf('납품')}.click()`);
    await settle();
    t.check('a click on a 수량형 row: +1 (3/3, done)', store.count(chars[0], deliv) === 3 && await js(`${rowOf('납품')}.classList.contains('done')`));
    await js(`${rowOf('납품')}.querySelector('[data-minus]').click()`);
    await settle();
    t.check('−: one less', store.count(chars[0], deliv) === 2);
    await js(`${rowOf('은동전 모두 쓰기')}.click()`);
    await settle();
    t.check('a click on a 수행형 row: done', store.count(chars[0], coin) === 1);
    await js(`${rowOf('은동전 모두 쓰기')}.click()`);
    await settle();
    t.check('...and again: not done', store.count(chars[0], coin) === 0);

    // ------------------------------------------------------------ 모아보기
    const fills = async () => js("[...document.querySelectorAll('.ctab')].slice(0, 3).map((e) => parseFloat(e.style.getPropertyValue('--p')))");
    await js("document.querySelector('.gbtn[data-g=daily]').click()");
    await settle();
    names = await rowsText();
    t.check('일일: only 일간 rows', last('group') === 'daily' && names.length > 0 && !names.includes('레이드') && names.includes('던전'), JSON.stringify(names));
    const f = await fills();
    t.check('tabs filled by 일일 progress: 부캐1 full, 부캐2 empty, 본캐 between', f[1] === 1 && f[2] === 0 && f[0] > 0 && f[0] < 1, JSON.stringify(f));
    t.check('...full tabs marked', await js("document.querySelectorAll('.ctab')[1].classList.contains('full')"));
    const gtip = await js("document.querySelector('.gbtn[data-g=daily]').tipModel.lines[0]");
    t.check('the 모아보기 button: its fill, its numbers only in the tooltip (필수 n개 중 m개 완료)', /^필수 \d+개 중 \d+개 완료$/.test(gtip)
      && await js("document.querySelector('.gbtn[data-g=daily]').textContent") === '일일', gtip);
    await shot('daily');
    await js("document.querySelector('.gbtn[data-g=weekly]').click()");
    await settle();
    names = await rowsText();
    t.check('주간: 주간 + 이벤트(주간)', names.includes('레이드') && names.includes('이벤트 출석') && !names.includes('던전'), JSON.stringify(names));
    await js("document.querySelectorAll('.ctab')[1].click()");
    await settle();
    t.check('another tab: the 모아보기 stays', last('char') === chars[1] && await js("document.querySelector('.gbtn.on').dataset.g") === 'weekly');
    await shot('weekly-other-tab');
    await js("document.querySelectorAll('.ctab')[0].click()");
    await js("document.querySelector('.gbtn[data-g=all]').click()");
    await settle();

    // ------------------------------------------------------------ to 숙제 편집
    t.check('no edit mode in the overlay: no selection bar, no catalog', await js("!document.getElementById('editbar') && !document.getElementById('cats')"));
    await js("document.getElementById('edit').click()");
    await settle();
    t.check('✎ -> 숙제 편집 asked of main', last('edit') === true);
    await js("document.querySelectorAll('.ctab')[2].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    await settle();
    t.check('a double-click on a tab -> 숙제 편집 with that tab to rename', JSON.stringify(last('edit')) === JSON.stringify({ rename: chars[2] }));
    await js(`${rowOf('던전')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
    t.check('right-click a row -> its menu, that row only', JSON.stringify(last('row-menu')) === JSON.stringify({ char: chars[0], ids: [P['던전']] }));

    // ------------------------------------------------------------ a tab dragged
    const tabDrag = (from, toSlot, opts = {}) => js(`(() => {
      const tabs = [...document.querySelectorAll('.ctab[data-id]')];
      const a = tabs[${from}].getBoundingClientRect();
      const ref = tabs[Math.min(${toSlot}, tabs.length - 1)].getBoundingClientRect();
      const x = ${toSlot} < tabs.length ? ref.left + 2 : ref.right - 2;
      const y = a.top + a.height / 2;
      const P = (type, cx, cy, target) => (target || tabs[${from}]).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: cx, clientY: cy, button: 0, pointerId: 1 }));
      P('pointerdown', a.left + a.width / 2, y);
      P('pointermove', a.left + a.width / 2 + 3, y, document.getElementById('tabs'));
      P('pointermove', x, y, document.getElementById('tabs'));
      const bar = !!document.getElementById('tabdrop');
      ${opts.esc ? "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));" : ''}
      P('pointerup', x, ${opts.off ? 'y + 200' : 'y'}, document.getElementById('tabs'));
      return bar;
    })()`);
    const order = () => store.view().chars.map((c) => c.name).join();
    const was = order();
    t.check('a tab pressed and moved: the drop bar shows', await tabDrag(0, 3, { esc: true }));
    await settle();
    t.check('...Esc: nothing moves', order() === was, order());
    await tabDrag(0, 3, { off: true });
    await settle();
    t.check('...let go off the tab row: nothing moves', order() === was, order());
    await tabDrag(0, 3);
    await settle();
    t.check('본캐 dragged before the 4th tab: third now; its list goes with it (by id)', order() === '부캐,부캐2,본캐,부캐3'
      && store.rows(chars[0]).some((r) => r.id === coin), order());
    await shot('tab-dragged');
    await js(`window.__tabDrop(${JSON.stringify(chars[0])}, 0)`);
    await settle();
    t.check('...and back to the front', order() === was, order());

    // ------------------------------------------------------------- rows line up (fixed cells)
    // 부캐3: 수행형 done / not, 수량형 n = 0 (− hidden) / n > 0, with and without an icon, 일 · 주 · 이벤(주간) · 목표 mixed,
    // and a long memo (cut first, the name whole)
    const goalTask = store.addVariant(P['목표'], '생활 스킬 MAX').id;     // (목표: the app's one plain goal, made a goal by its memo)
    for (const n of ['일일 미션 보상', '검은 덩어리 정화', '던전', '필드 보스', '이벤트 출석']) store.place(chars[3], P[n]);
    store.place(chars[3], goalTask);
    store.toggle(chars[3], P['일일 미션 보상']); store.bump(chars[3], P['필드 보스'], 1);
    const longMemo = store.addVariant(P['레이드'], '화이트 서큐버스 하드 모드 파티 모집은 저녁 아홉 시 이후').id;
    store.place(chars[3], longMemo);
    cfg.char = chars[3];
    view();
    await settle();
    const cols = async () => js(`[...document.querySelectorAll('#list .row')].map((r) => { const x = (s, e) => { const n = r.querySelector(s); return n ? Math.round(n.getBoundingClientRect()[e] * 10) / 10 : null; };
      return { ty: x('.ty', 'left'), gi: x('.gi', 'left'), nm: x('.nm', 'left'), cnt: x('.cnt', 'right') }; })`);
    const same = (rs) => ['ty', 'gi', 'nm', 'cnt'].every((k) => rs.every((r) => r[k] != null && Math.abs(r[k] - rs[0][k]) <= 0.5));
    let c = await cols();
    t.check('rows line up: the type badge, the icon cell (also without an icon), the name, the count\'s right edge', c.length === 7 && same(c), JSON.stringify(c));
    const memoCut = await js(`(() => { const r = ${rowOf('레이드')}; const nm = r.querySelector('.nm'), m = r.querySelector('.memo');
      return { name: nm.scrollWidth <= nm.clientWidth + 1, memoCut: m.scrollWidth > m.clientWidth, memo: m.textContent }; })()`);
    t.check('a long memo: "name - memo", the memo cut, the name whole', memoCut.name && memoCut.memoCut && /^ - 화이트 서큐버스/.test(memoCut.memo), JSON.stringify(memoCut));
    await shot('aligned');
    feed({ type: 'window', expanded: true, align: 'right', text: 130, wside: 'left', width: 300, defWidth: 260, valign: 'top' });
    await settle();
    c = await cols();
    t.check('...at 글자 130 % too', same(c), JSON.stringify(c));
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 260, valign: 'top' });

    // ------------------------------------------------------------- every app task in one 모두 view (colours to review)
    const allChar = store.addChar('전체').id;
    for (const x of store.catalog().filter((y) => y.builtin)) store.place(allChar, x.id);
    cfg.char = allChar;
    win.setSize(300, 640);
    feed({ type: 'room', h: 640, game: 700, max: 640, area: false });
    view();
    await settle();
    const allRows = await rowsText();
    t.check('every app task in one list (the picture for the colours)', allRows.length === store.catalog().filter((y) => y.builtin).length, String(allRows.length));
    const badge = await js("[...new Set([...document.querySelectorAll('#list .row .ty')].map((e) => e.className + '=' + getComputedStyle(e).backgroundColor))]");
    t.check('the type badges filled by type: 일간 green, 주간 orange, 이벤트 pink, 목표 gold', badge.some((b) => /t-daily=rgb\(111, 211, 138\)/.test(b)) && badge.some((b) => /t-weekly=rgb\(255, 154, 60\)/.test(b))
      && badge.some((b) => /t-event(-weekly)?=rgb\(255, 143, 200\)/.test(b)) && badge.some((b) => /t-goal=rgb\(255, 211, 74\)/.test(b)), JSON.stringify(badge));
    await shot('all-presets');
    // the fill in the type's colour, not the task's (user 2026-11-30: "레인보우처럼 됨"): some done, some partly, 일간 and 주간 mixed
    for (const n of ['일일 미션 보상', '던전', '사냥터', '연금술', '주간 미션 보상', '레이드', '어비스', '이벤트 출석']) store.setCount(allChar, P[n], 99);
    store.setCount(allChar, P['필드 보스'], 1); store.setCount(allChar, P['검은 구멍 (주간)'], 3); store.setCount(allChar, P['검은 덩어리 정화'], 0);
    view();
    await settle();
    const fillOf = (name) => js(`getComputedStyle(${rowOf(name)}.querySelector('.fill')).backgroundColor`);
    const [fDaily1, fDaily2, fWeek1, fWeek2, fEvent] = [await fillOf('던전'), await fillOf('연금술'), await fillOf('레이드'), await fillOf('어비스'), await fillOf('이벤트 출석')];
    t.check('the fill: one colour per type whatever the task\'s colour (던전 blue / 연금술 teal both green; 레이드 / 어비스 red both orange)',
      fDaily1 === fDaily2 && fWeek1 === fWeek2 && fDaily1 !== fWeek1 && fEvent !== fDaily1 && fEvent !== fWeek1, JSON.stringify([fDaily1, fWeek1, fEvent]));
    t.check('...the name keeps the task\'s colour', await js(`getComputedStyle(${rowOf('던전')}.querySelector('.nm')).color !== getComputedStyle(${rowOf('연금술')}.querySelector('.nm')).color`));
    t.check('...일일 / 주간 buttons in their type\'s colour, 모두 neutral', await js(`(() => { const f = (g) => getComputedStyle(document.querySelector('.gbtn[data-g=' + g + ']')).getPropertyValue('--fill').trim();
      return f('daily') !== f('weekly') && f('all') !== f('daily') && f('all') !== f('weekly'); })()`));
    cfg.char = chars[3];
    view();
    await settle();

    // ------------------------------------------------------------- 잠금 때 짧게
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 260, valign: 'top', short: true });
    await settle();
    let sh = await rowsText();
    const vis = async () => js("['.head', '#groups', '#foot'].map((s) => getComputedStyle(document.querySelector(s)).display)");
    t.check('짧게: no header, no 모아보기, no reset line', (await vis()).every((d) => d === 'none'));
    t.check('...the first 3 필수 not done, in list order', sh.join() === '검은 덩어리 정화,던전,필드 보스', JSON.stringify(sh));
    await shot('short');
    // 작고 짧게: what main.js does while locked with both on - 배율 and 글자 at their smallest (70 % / 80 %)
    win.webContents.setZoomFactor(0.7);
    feed({ type: 'window', expanded: true, align: 'right', text: 80, wside: 'left', width: 300, defWidth: 260, valign: 'top', short: true });
    await settle();
    t.check('작고 짧게: still the same 3, smaller', (await rowsText()).join() === '검은 덩어리 정화,던전,필드 보스');
    await shot('small-short');
    win.webContents.setZoomFactor(1);
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 260, valign: 'top', short: true });
    await settle();
    store.setCount(chars[3], P['던전'], 3);         // done some other way
    view();
    await settle();
    sh = await rowsText();
    t.check('...one done: the next comes up', sh.join() === '검은 덩어리 정화,필드 보스,이벤트 출석', JSON.stringify(sh));
    for (const id of store.rows(chars[3]).map((r) => r.id)) store.setCount(chars[3], id, 99);
    view();
    await settle();
    t.check('...all done: one dim line "남은 숙제 없음" (the window does not vanish)', (await rowsText()).length === 0
      && await js("document.querySelector('#list .empty').textContent") === '남은 숙제 없음');
    await shot('short-none');
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 260, valign: 'top', short: false });
    await settle();
    t.check('unlocked: the whole list and header back', (await rowsText()).length === 7 && (await vis()).every((d) => d !== 'none'));
    cfg.char = chars[0];
    view();
    await settle();

    // ------------------------------------------------------------- both width bars (floating over the game)
    // (개발담당 1's fix, the same in all three apps: the window keeps its width, the content steps 8 px in from the
    // anchored side's bar too)
    for (const align of ['right', 'left']) {
      feed({ type: 'window', expanded: true, align, text: 100, wside: align === 'right' ? 'left' : 'right', width: 300, defWidth: 300, valign: 'top', wboth: true });
      feed({ type: 'room', h: 600, game: 700, max: 600, area: true });
      feed({ type: 'bars', on: true });
      await settle();
      const f = await js(`(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right }; };
        return { head: r('.head'), panel: r('#panel'), wsizer: r('#wsizer'), w2: r('#wsizer2') }; })()`);
      const inner = [f.head, f.panel].filter((b) => b && b.r > b.l);
      const [lo, hi] = align === 'right' ? [f.wsizer.r, f.w2.l] : [f.w2.r, f.wsizer.l];
      t.check(`${align}: floating - the content clear of both width bars`, inner.length === 2 && inner.every((b) => b.l >= lo - 0.5 && b.r <= hi + 0.5), JSON.stringify(f));
    }
    await shot('both-bars');
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 260, valign: 'top' });
    feed({ type: 'room', h: 600, game: 700, max: 600, area: false });
    feed({ type: 'bars', on: false });

    // ------------------------------------------------------------- no ids shown
    const text = await js('document.body.innerText');
    const tips = await js("JSON.stringify([...document.querySelectorAll('.tipm')].map((e) => e.tipModel || null))");
    t.check('no id on the page\'s text or in any tooltip', !UUIDISH.test(text) && !UUIDISH.test(tips));
    t.check('no error in the page the whole time (console errors, exceptions)', pageErrors.length === 0, pageErrors.join(' | '));
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
