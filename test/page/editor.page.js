// 숙제 편집 (editor.html + editor.js), offscreen, in a window of the card's size (700 x 560 + cardwin's shadow margin),
// with a stand-in main: a real store and main.js's own OPS - what the page sends is applied and the view comes back.
// Made-up characters only (본캐 / 부캐 / 부캐2).
// - left: chips (pick, + , rename by double-click, drag to reorder), the picked one's list; right: 숙제 보관함
// - right -> left = add (several at once, where dropped), left -> right = take out, left -> a chip = copy there,
//   up / down = order; double-click = add / take out
// - click / Ctrl / Shift, Ctrl+A (the side last clicked), Ctrl+C, another chip, Ctrl+V (what it has: skipped), Delete
// - 필수 / 관심 / 안 함 for the selection; 모두 / 주간 / 일일 / 이벤트·목표 and the name search
// - the form: a new task (made and put in the list), an app task (its look only)
// - Esc: the form, then the selection, then 완료 (closes); no id on the page
// Pictures: <MOBINGI_TEST_OUT>/editor/empty.png, dragging.png, copied.png, form.png, look.png
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, SRC, out: OUTDIR } = require('../lib/env');
const { load } = require('../lib/extract');
const t = require('../lib/check')();
const out = OUTDIR('editor');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const UUIDISH = /(default|custom|char)-[0-9a-f]{8}-/;

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const storeLib = require(path.join(SRC, 'store.js'));
    const cardwin = require(path.join(SRC, 'shared', 'cardwin.js'));
    const { W, H } = require(path.join(SRC, 'editor-ui.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-editor-'));
    const store = storeLib.create({ file: path.join(dir, 'homework.json'), presets: path.join(SRC, 'presets.json') });
    store.load();
    const { api } = load(path.join(SRC, 'main.js'), ['OPS'], { store, storeLib });
    const OPS = api.OPS;
    const icons = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', 'game', 'index.json'), 'utf8')).icons;
    const P = Object.fromEntries(store.catalog().map((x) => [x.name, x.id]));
    store.addChar();
    const chars = store.view().chars.map((c) => c.id);           // 본캐, 부캐 (empty), 부캐2
    for (const n of ['일일 미션 보상', '던전', '연금술', '주간 미션 보상', '레이드']) store.place(chars[0], P[n]);
    store.place(chars[2], P['던전']);

    const cfg = { char: chars[0] };
    const sent = [];
    const b = cardwin.toWindow({ x: 0, y: 0, width: W, height: H }, 1);
    const win = new BrowserWindow({ width: b.width, height: b.height, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'editor-preload.js'), contextIsolation: true, sandbox: false } });
    const view = (extra = {}) => win.webContents.send('editor', { type: 'view', ...store.view(), char: cfg.char, group: 'all', editing: true, icons, ...extra });
    ipcMain.on('editor-ui', (_e, action, arg) => {
      sent.push([action, arg]);
      if (action === 'do' && OPS[arg.op]) {
        const r = OPS[arg.op](arg);
        if (arg.op === 'char-add' && r.ok) { cfg.char = r.id; view({ rename: r.id }); return; }
        view();
      } else if (action === 'char') { cfg.char = arg; view(); }
    });
    const pageErrors = [];
    win.webContents.on('console-message', (...a) => { const e = a[0] && typeof a[0] === 'object' && 'message' in a[0] ? a[0] : { level: a[1], message: a[2] }; if (e.level === 'error' || e.level === 3) pageErrors.push(String(e.message).slice(0, 200)); });
    await win.loadFile(path.join(SRC, 'editor.html'));
    view();
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage()).toPNG());
    const last = (a) => { for (let i = sent.length - 1; i >= 0; i -= 1) if (sent[i][0] === a) return sent[i][1]; return null; };
    const settle = () => wait(250);
    await settle();
    const left = () => js("[...document.querySelectorAll('#list .item .nm')].map((e) => e.textContent)");
    const item = (s, name) => `[...document.querySelectorAll('${s === 'left' ? '#list' : '#cats'} .item')].find((r) => r.querySelector('.nm').textContent === ${JSON.stringify(name)})`;
    const click = (s, name, mods = {}) => js(`${item(s, name)}.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: ${!!mods.ctrl}, shiftKey: ${!!mods.shift} }))`);
    const dbl = (s, name) => js(`${item(s, name)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    const key = (k, ctrl) => js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', ctrlKey: ${!!ctrl}, bubbles: true }))`);
    // a real drag: press on `from` (a selector expression), move past 5 px, on to the point of `to` (an expression giving
    // { x, y }), let go - or not (hold: a picture mid-drag)
    const drag = (from, to, hold) => js(`(() => {
      const f = ${from}.getBoundingClientRect();
      const P = (type, x, y, target) => (target || document.elementFromPoint(x, y) || document).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
      const x0 = f.left + 20, y0 = f.top + f.height / 2;
      P('pointerdown', x0, y0, ${from});
      P('pointermove', x0 + 8, y0 + 2);
      const p = ${to};
      P('pointermove', p.x, p.y);
      ${hold ? '' : "P('pointerup', p.x, p.y);"}
      return true;
    })()`);
    const below = (expr) => `(() => { const r = ${expr}.getBoundingClientRect(); return { x: r.left + 30, y: r.bottom - 3 }; })()`;
    const at = (expr) => `(() => { const r = ${expr}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;

    // ------------------------------------------------------------- the card
    const card = await js("(() => { const r = document.getElementById('card').getBoundingClientRect(); return [r.width, r.height]; })()");
    t.check('the card: 700 x 560 at 배율 1 (the window = the card + its shadow margin)', Math.abs(card[0] - W) <= 1 && Math.abs(card[1] - H) <= 1, JSON.stringify(card));
    const chips = await js("[...document.querySelectorAll('.chip[data-id]')].map((e) => e.textContent)");
    t.check('left: the character chips and +; right: the catalog', chips.join() === '본캐,부캐,부캐2' && await js("!!document.querySelector('.chip.add')")
      && (await js("document.querySelectorAll('#cats .item').length")) > 15, JSON.stringify(chips));
    t.check('the picked character\'s list', (await left()).join() === '일일 미션 보상,던전,연금술,주간 미션 보상,레이드');

    // --------------------------------------------------------- an empty one
    await js("document.querySelectorAll('.chip[data-id]')[1].click()");
    await settle();
    t.check('another chip: picked (main told), its list - empty: the hint', last('char') === chars[1] && await js("!!document.querySelector('#list .empty')"));
    await shot('empty');
    await dbl('right', '어비스');
    await settle();
    t.check('double-click on the right: added', store.rows(chars[1]).map((r) => r.id).join() === P['어비스']);
    await dbl('left', '어비스');
    await settle();
    t.check('double-click on the left: taken out', store.rows(chars[1]).length === 0);

    // ------------------------------------------------------ several, dragged in
    await click('right', '던전');
    await click('right', '연금술', { shift: true });
    await click('right', '레이드', { ctrl: true });
    const rsel = await js("window.__hhe.picked('right').length");
    t.check('right: click, Shift, Ctrl - several', rsel >= 4, String(rsel));
    await drag(item('right', '던전'), at("document.getElementById('list')"), true);
    await wait(120);
    t.check('dragging: a ghost saying how many, the left side marked to drop', await js("!document.getElementById('dragghost').hidden && /개$/.test(document.getElementById('dragghost').textContent)")
      && await js("!!document.querySelector('#list.drop-end, #list .drop-before, #list .drop-after')"));
    await shot('dragging');
    await js(`(() => { const r = document.getElementById('list').getBoundingClientRect(); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: r.left + 40, clientY: r.top + 40, button: 0, pointerId: 1 })); })()`);
    await settle();
    const got = store.rows(chars[1]).map((r) => store.task(r.id).name);
    t.check('let go on the left: all of them added, in the catalog order', got.length === rsel && got[0] === '던전' && got.includes('레이드'), JSON.stringify(got));

    // ------------------------------------------------------ order, take out
    await click('left', '레이드');
    await drag(item('left', '레이드'), `(() => { const r = ${item('left', '던전')}.getBoundingClientRect(); return { x: r.left + 30, y: r.top + 2 }; })()`);
    await settle();
    t.check('up / down on the left: order', (await left())[0] === '레이드', JSON.stringify(await left()));
    await click('left', '레이드');
    await drag(item('left', '레이드'), at("document.getElementById('cats')"));
    await settle();
    t.check('left -> right: taken out', !(await left()).includes('레이드'));

    // ------------------------------------------------------ copy to another chip
    await click('left', '던전');
    await click('left', '연금술', { shift: true });
    const copied = await js("window.__hhe.picked('left').length");
    await drag(item('left', '던전'), at("document.querySelectorAll('.chip[data-id]')[2]"));
    await settle();
    const r2 = store.rows(chars[2]).map((r) => store.task(r.id).name);
    t.check('left -> another chip: copied there (what it had - 던전 - skipped, said)', r2.length === copied && r2[0] === '던전'
      && /복사/.test(await js("document.getElementById('hint').textContent")), JSON.stringify(r2));
    await js("document.querySelectorAll('.chip[data-id]')[2].click()");
    await settle();
    await shot('copied');

    // ------------------------------------------------------ keyboard
    await click('left', '던전');
    await key('a', true);
    const all = await js("window.__hhe.picked('left').length");
    t.check('Ctrl+A: the left side, all', all === r2.length, `${all}`);
    await key('c', true);
    await js("document.querySelectorAll('.chip[data-id]')[0].click()");
    await settle();
    const before0 = store.rows(chars[0]).length;
    await key('v', true);
    await settle();
    t.check('Ctrl+V on 본캐: the new ones added, the ones it has skipped', store.rows(chars[0]).length > before0 && store.rows(chars[0]).length < before0 + all);
    await click('left', '주간 미션 보상');
    await key('Delete');
    await settle();
    t.check('Delete: out', !store.rows(chars[0]).some((r) => r.id === P['주간 미션 보상']));

    // ------------------------------------------------------ levels, filters
    await click('left', '연금술');
    await js("document.querySelector('#levels [data-level=want]').click()");
    await settle();
    t.check('관심 for the selection', store.rows(chars[0]).find((r) => r.id === P['연금술']).level === 'want'
      && await js(`${item('left', '연금술')}.classList.contains('want')`));
    await js("document.querySelector('#filters [data-f=daily]').click()");
    await settle();
    const daily = await js("[...document.querySelectorAll('#cats .group')].map((e) => e.textContent)");
    t.check('일일: only 일간 in the catalog', daily.join() === '일간', JSON.stringify(daily));
    await js("document.querySelector('#filters [data-f=all]').click()");
    await js("(() => { const q = document.getElementById('q'); q.value = '던전'; q.dispatchEvent(new Event('input')); })()");
    await settle();
    const found = await js("[...document.querySelectorAll('#cats .item .nm')].map((e) => e.textContent)");
    t.check('the name search (던전, 요일 던전, 심층 던전 (일일), 심층 던전 (주간))', found.length === 4 && found.every((n) => /던전/.test(n)), JSON.stringify(found));
    await js("(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input')); })()");

    // ------------------------------------------------------ the form
    await js("document.getElementById('b-new').click()");
    await settle();
    await js(`(() => { const n = document.querySelector('#form input[name=name]'); n.value = '납품 3회'; n.dispatchEvent(new Event('input'));
      const s = document.querySelector('#form select'); s.value = 'weekly'; s.dispatchEvent(new Event('change')); })()`);
    await js("document.querySelector('#form [data-kind=count]').click()");
    await js("(() => { const g = document.querySelector('#form input[name=goal]'); g.value = '3'; g.dispatchEvent(new Event('input')); })()");
    await js("document.querySelector('#form [data-icon=storage]').click()");
    await js("document.querySelector('#form [data-color=teal]').click()");
    await settle();
    await shot('form');
    await js("document.querySelector('#form [data-save]').click()");
    await settle();
    const made = store.catalog().find((x) => x.name === '납품 3회');
    t.check('+ 새 숙제: made (주간 수량형 3, icon, colour) and put in the list', made && made.kind === 'count' && made.goal === 3 && made.icon === 'storage'
      && made.color === 'teal' && store.rows(chars[0]).some((r) => r.id === made.id));
    await js(`window.__hhe.openForm(${JSON.stringify(P['레이드'])})`);
    await settle();
    t.check('an app task: name / type / kind locked, its look free', await js("document.querySelector('#form input[name=name]').disabled && document.querySelector('#form select').disabled"));
    await js("document.querySelector('#form [data-icon=nightmare]').click()");
    await settle();
    await shot('look');
    await js("document.querySelector('#form [data-save]').click()");
    await settle();
    t.check('...saved: the look only', store.task(P['레이드']).icon === 'nightmare' && store.task(P['레이드']).name === '레이드');

    // ------------------------------------------------------ 메모 붙여 복제
    const menuApi = load(path.join(SRC, 'main.js'), ['catMenuItems'], { store }).api;
    const ctx = require(path.join(SRC, 'shared', 'ctxmenu.js'));
    const items = menuApi.catMenuItems(cfg.char, P['연금술']);
    t.check('an app task\'s menu: 메모 붙여 복제 (and 내 숙제로 복제)', items.some((x) => x.id === 'variant' && x.label === '메모 붙여 복제') && items.some((x) => x.id === 'clone'));
    fs.writeFileSync(path.join(out, 'menu.png'), await ctx.shot({ items, zoom: 1 }));
    await js(`window.__hhe.openForm(null, ${JSON.stringify(P['연금술'])})`);
    await settle();
    t.check('the form: the app task\'s name / type / goal locked, the memo free and first', await js(`(() => { const f = document.getElementById('form');
      return f.querySelector('input[name=name]').disabled && f.querySelector('select').disabled && !f.querySelector('input[name=memo]').disabled
        && document.activeElement === f.querySelector('input[name=memo]') && /메모 붙여 복제/.test(f.textContent); })()`));
    await js("document.querySelector('#form [data-save]').click()");
    await settle();
    t.check('...no memo: asked for one', /메모를 적어/.test(await js("document.getElementById('form').textContent")));
    await js("(() => { const m = document.querySelector('#form input[name=memo]'); m.value = '성능 주입'; m.dispatchEvent(new Event('input')); })()");
    await js("document.querySelector('#form [data-save]').click()");
    await settle();
    const variant = store.catalog().find((x) => x.variant && x.memo === '성능 주입');
    t.check('...saved: a variant of 연금술, put in the list beside 연금술 itself', variant && variant.base === P['연금술'] && store.rows(cfg.char).some((r) => r.id === variant.id)
      && store.rows(cfg.char).some((r) => r.id === P['연금술']));
    // (the user's own use: 연금술 - 성능 주입 / 보석 합성 / 룬 합성)
    for (const m of ['보석 합성', '룬 합성']) store.place(cfg.char, store.addVariant(P['연금술'], m).id);
    view();
    await settle();
    const shown = await js(`[...document.querySelectorAll('#list .item')].filter((r) => r.querySelector('.nm').textContent === '연금술').map((r) => r.querySelector('.memo').textContent)`);
    t.check('...shown "연금술 - 성능 주입" (· 보석 합성 · 룬 합성, and 연금술 alone)', shown.includes(' - 성능 주입') && shown.includes(' - 보석 합성') && shown.includes(' - 룬 합성')
      && shown.includes(''), JSON.stringify(shown));
    await js("(() => { const q = document.getElementById('q'); q.value = '합성'; q.dispatchEvent(new Event('input')); })()");
    await settle();
    const hits = await js("[...document.querySelectorAll('#cats .item')].map((r) => r.querySelector('.nm').textContent + r.querySelector('.memo').textContent)");
    t.check('the name search finds the memo', hits.length === 2 && hits.includes('연금술 - 보석 합성') && hits.includes('연금술 - 룬 합성'), JSON.stringify(hits));
    await shot('variant');
    await js("(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input')); })()");

    // ------------------------------------------------------ chips: +, rename, order
    await js("document.querySelector('.chip.add').click()");
    await settle();
    t.check('+: a character added (부캐3), its name ready to change', store.view().chars.length === 4 && await js("!!document.querySelector('.chip input')"));
    await js("(() => { const i = document.querySelector('.chip input'); i.value = '창고'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()");
    await settle();
    t.check('...named', store.view().chars[3].name === '창고');
    await js("document.querySelectorAll('.chip[data-id]')[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    await settle();
    await js("(() => { const i = document.querySelector('.chip input'); i.value = '  '; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()");
    await settle();
    t.check('an empty name: not taken', store.view().chars[0].name === '본캐');
    await drag("document.querySelectorAll('.chip[data-id]')[3]", `(() => { const r = document.querySelectorAll('.chip[data-id]')[0].getBoundingClientRect(); return { x: r.left + 2, y: r.top + r.height / 2 }; })()`);
    await settle();
    t.check('a chip dragged to the front: the order', store.view().chars.map((c) => c.name).join() === '창고,본캐,부캐,부캐2', store.view().chars.map((c) => c.name).join());

    // ------------------------------------------------------ Esc
    await js("window.__hhe.openForm(null)");
    await settle();
    await js("document.body.focus()");
    await key('Escape');
    t.check('Esc: the form first', await js('window.__hhe.form()') === null);
    await js("[...document.querySelectorAll('.chip[data-id]')].find((c) => c.textContent === '본캐').click()");
    await settle();
    await click('left', '던전');
    await key('Escape');
    t.check('...then the selection', (await js("window.__hhe.picked('left').length")) === 0);
    await key('Escape');
    t.check('...then 완료 (closes)', sent.some(([a]) => a === 'done'));

    const text = await js('document.body.innerText');
    const titles = await js("[...document.querySelectorAll('[title]')].map((e) => e.title).join('|')");
    t.check('no id on the page\'s text or in any title', !UUIDISH.test(text) && !UUIDISH.test(titles));
    t.check('no error in the page the whole time (console errors, exceptions)', pageErrors.length === 0, pageErrors.join(' | '));
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
