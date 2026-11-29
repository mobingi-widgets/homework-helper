// The overlay page (index.html + renderer.js), offscreen, with a stand-in main: a real store (a temp file, the real
// presets) and main.js's own OPS (pulled out with extract.js) - what the page sends is applied and the view comes back.
// Made-up characters only (본캐 / 부캐 / 부캐2 / 부캐3 - a first run's two and two added with +).
// - normal: tabs, rows (수행형 box, 수량형 − n/N), a click = done / +1, − = −1; the fill (row, 모아보기 buttons, tabs)
// - 모아보기 모두 / 주간 / 일일: the rows shown, kept (ui 'group')
// - 편집 모드: click / Ctrl / Shift selection, Ctrl+A = the shown rows only, Ctrl+C, another tab, Ctrl+V (skipped ones
//   said), Delete; a drag of several (by the shown index, with a 모아보기 on); a catalog task dropped in
// - a tab renamed in place (double-click, out of 편집 모드 first asks for it); empty names refused
// - the form: a new 수량형 task with an icon and a colour; an app task: only its look changes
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
    const daily = ['일일 미션 보상', '던전', '검은 구멍', '연금술', '아르바이트·사이드 퀘스트'];
    const weekly = ['주간 미션 보상', '필드 보스', '레이드', '어비스', '심층 던전', '이벤트 출석'];
    for (const c of chars.slice(0, 3)) for (const n of [...daily, ...weekly]) store.place(c, P[n]);
    store.setLevel(chars[0], P['아르바이트·사이드 퀘스트'], 'want');
    store.setLevel(chars[0], P['검은 구멍'], 'skip');
    store.addTask({ name: '은동전 모두 쓰기', type: 'daily', kind: 'check', memo: '상점 두 곳' });
    const coin = store.catalog().find((x) => x.name === '은동전 모두 쓰기').id;
    store.setLook(coin, { icon: 'cashshop', color: 'gold' });
    store.place(chars[0], coin, 1);
    // 본캐: some of 일일 done, 부캐1: all of 일일, 부캐2: none
    store.toggle(chars[0], P['일일 미션 보상']); store.bump(chars[0], P['던전'], 2); store.setCount(chars[0], P['필드 보스'], 1);
    for (const n of daily) store.setCount(chars[1], P[n], 99);
    store.setCount(chars[1], P['레이드'], 1);

    let cfg = { char: chars[0], leftOnly: false, group: 'all' };
    let editing = false;
    const ui = [];
    const win = new BrowserWindow({ width: 300, height: 640, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'preload.js'), contextIsolation: true, sandbox: false } });
    const feed = (d) => win.webContents.send('feed', d);
    const view = () => feed({ type: 'view', ...store.view(), char: cfg.char, leftOnly: cfg.leftOnly, group: cfg.group, editing, icons });
    ipcMain.on('ui', (_e, action, arg) => {
      ui.push([action, arg]);
      if (action === 'do' && OPS[arg.op]) { OPS[arg.op](arg); view(); }
      else if (action === 'char') { cfg.char = arg; view(); }
      else if (action === 'group') { cfg.group = arg; view(); }
      else if (action === 'edit') { editing = !!arg; view(); }
    });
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
    t.check('rows in the list order; 안 함 hidden; 관심 shown', names[0] === '일일 미션 보상' && names[1] === '은동전 모두 쓰기' && !names.includes('검은 구멍')
      && names.includes('아르바이트·사이드 퀘스트'), JSON.stringify(names));
    t.check('수행형: a box; 수량형: − and n/N', await js(`!!${rowOf('일일 미션 보상')}.querySelector('.box') && ${rowOf('던전')}.querySelector('.cnt').textContent === '2/3'
      && !!${rowOf('던전')}.querySelector('[data-minus]')`));
    t.check('the row fill: 2/3 -> 0.666..., a done 수행형 1', await js(`Math.abs(parseFloat(${rowOf('던전')}.style.getPropertyValue('--p')) - 2/3) < 0.01
      && ${rowOf('일일 미션 보상')}.style.getPropertyValue('--p') === '1' && ${rowOf('일일 미션 보상')}.classList.contains('done')`));
    t.check('the user\'s colour and icon on the row', await js(`${rowOf('은동전 모두 쓰기')}.style.getPropertyValue('--c') !== '' && !!${rowOf('은동전 모두 쓰기')}.querySelector('.gi')`));
    await shot('normal');
    await js(`${rowOf('던전')}.click()`);
    await settle();
    t.check('a click on a 수량형 row: +1 (3/3, done)', store.count(chars[0], P['던전']) === 3 && await js(`${rowOf('던전')}.classList.contains('done')`));
    await js(`${rowOf('던전')}.querySelector('[data-minus]').click()`);
    await settle();
    t.check('−: one less', store.count(chars[0], P['던전']) === 2);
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

    // ----------------------------------------------------------- 편집 모드
    await js("document.getElementById('edit').click()");
    await settle();
    t.check('✎ -> 편집 모드 (asked of main); the bar and the catalog show; 안 함 rows too', last('edit') === true && await js("document.body.classList.contains('editing')")
      && (await rowsText()).includes('검은 구멍'));
    const click = (name, mods = {}) => js(`${rowOf(name)}.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: ${!!mods.ctrl}, shiftKey: ${!!mods.shift} }))`);
    await click('던전');
    await click('연금술', { shift: true });
    let s = await js('window.__hh.sel()');
    t.check('click + Shift-click: a range', s.length === 3 && s[0] === P['던전'] && s[1] === P['검은 구멍'] && s[2] === P['연금술'], JSON.stringify(s.length));
    await click('레이드', { ctrl: true });
    s = await js('window.__hh.sel()');
    t.check('Ctrl-click: one more', s.length === 4 && s.includes(P['레이드']));
    await settle();
    await shot('edit-selected');
    t.check('the bar: n개 선택', await js("document.getElementById('selc').textContent") === '4개 선택');
    // the shown rows only (일일)
    await js("document.querySelector('.gbtn[data-g=daily]').click()");
    await settle();
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }))");
    s = await js('window.__hh.sel()');
    const shownDaily = (await rowsText()).length;
    t.check('Ctrl+A with 일일 on: the shown rows only', s.length === shownDaily && !s.includes(P['레이드']), `${s.length} / ${shownDaily}`);
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }))");
    const clip = await js('window.__hh.clip()');
    t.check('Ctrl+C: their tasks and levels, in order (in the page only)', clip.length === shownDaily && clip.every((e) => e.id && e.level));
    // to 부캐3 (empty) and 부캐2 (has them all)
    await js("document.querySelectorAll('.ctab')[3].click()");
    await settle();
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }))");
    await settle();
    t.check('Ctrl+V on an empty character: all added, the levels too', store.rows(chars[3]).length === shownDaily
      && store.rows(chars[3]).find((r) => r.id === P['검은 구멍']).level === 'skip' && last('do').op === 'paste');
    await shot('pasted');
    await js("document.querySelectorAll('.ctab')[2].click()");
    await settle();
    const before = store.rows(chars[2]).length;
    await js("document.getElementById('b-paste').click()");
    await settle();
    t.check('붙여넣기 where they are already: skipped, nothing doubled', store.rows(chars[2]).length === before + 1);    // (은동전 only new)
    // Delete
    await click('은동전 모두 쓰기');
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))");
    await settle();
    t.check('Delete: out of the list', !store.rows(chars[2]).some((r) => r.id === coin));
    // a drag of two, with 일일 on: by the shown index -> the right place in the whole list
    await js(`window.__drag('rows', [${JSON.stringify(P['연금술'])}, ${JSON.stringify(P['검은 구멍'])}], 0)`);
    await settle();
    const ids2 = store.rows(chars[2]).map((r) => r.id);
    t.check('several dragged to the top of the shown ones (일일 on): before the first 일일 row, in their order',
      ids2.indexOf(P['검은 구멍']) === 0 && ids2.indexOf(P['연금술']) === 1, JSON.stringify(ids2.slice(0, 3).map((id) => store.task(id).name)));
    // a catalog task dropped in at the end
    await js(`window.__drag('task', [${JSON.stringify(P['얼음 협곡'])}], 99)`);
    await settle();
    t.check('a catalog task dropped in (주간 one, 일일 shown -> after the last shown row)', store.rows(chars[2]).some((r) => r.id === P['얼음 협곡']));
    await js("document.querySelector('.gbtn[data-g=all]').click()");
    await settle();

    // ------------------------------------------------------------ rename
    await js("document.querySelectorAll('.ctab')[2].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    await settle();
    t.check('double-click a tab: an input there', await js("!!document.querySelectorAll('.ctab')[2].querySelector('input')"));
    await shot('rename');
    await js("(() => { const i = document.querySelector('.ctab input'); i.value = '   '; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()");
    await settle();
    t.check('an empty name: not taken', store.view().chars[2].name === '부캐2');
    await js("document.querySelectorAll('.ctab')[2].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))");
    await settle();
    await js("(() => { const i = document.querySelector('.ctab input'); i.value = '창고 캐릭터'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()");
    await settle();
    t.check('a new name: taken', store.view().chars[2].name === '창고 캐릭터');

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
    t.check('본캐 dragged before the 4th tab: third now; its list goes with it (by id)', order() === '부캐,창고 캐릭터,본캐,부캐3'
      && store.rows(chars[0]).some((r) => r.id === coin), order());
    await shot('tab-dragged');
    await js(`window.__tabDrop(${JSON.stringify(chars[0])}, 0)`);
    await settle();
    t.check('...and back to the front', order() === was, order());

    // ------------------------------------------------------------- form
    await js("document.getElementById('b-new').click()");
    await settle();
    await js(`(() => {
      const f = document.getElementById('form');
      const name = f.querySelector('input[name=name]'); name.value = '납품 3회'; name.dispatchEvent(new Event('input'));
      f.querySelector('select[name=type]').value = 'weekly'; f.querySelector('select[name=type]').dispatchEvent(new Event('change'));
    })()`);
    await js("document.querySelector('#form [data-kind=count]').click()");
    await js(`(() => { const g = document.querySelector('#form input[name=goal]'); g.value = '3'; g.dispatchEvent(new Event('input')); })()`);
    await js("document.querySelector('#form [data-icon=storage]').click()");
    await js("document.querySelector('#form [data-color=teal]').click()");
    await settle();
    await shot('form-new');
    await js("document.querySelector('#form [data-save]').click()");
    await settle();
    const made = store.catalog().find((x) => x.name === '납품 3회');
    t.check('the form: a new 수량형 task (주간, 3), its icon and colour, put in the list', made && made.kind === 'count' && made.goal === 3 && made.type === 'weekly'
      && made.icon === 'storage' && made.color === 'teal' && store.rows(chars[2]).some((r) => r.id === made.id) && storeLib.isCustom(made.id));
    await js(`window.__hh.openForm(${JSON.stringify(P['레이드'])})`);
    await settle();
    t.check('an app task: name / type / kind locked, the look free', await js("document.querySelector('#form input[name=name]').disabled && document.querySelector('#form select').disabled && !!document.querySelector('#form [data-icon]')"));
    await js("document.querySelector('#form [data-icon=nightmare]').click()");
    await js("document.querySelector('#form [data-color=red]').click()");
    await js("document.querySelector('#form [data-save]').click()");
    await settle();
    t.check('...saved: its look changed, its name not', store.task(P['레이드']).icon === 'nightmare' && store.task(P['레이드']).color === 'red' && store.task(P['레이드']).name === '레이드');
    await js(`window.__hh.openForm(${JSON.stringify(P['레이드'])})`);
    await settle();
    await shot('form-builtin');
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await settle();
    await shot('edit-catalog');

    // ------------------------------------------------------------- no ids shown
    const text = await js('document.body.innerText');
    const tips = await js("JSON.stringify([...document.querySelectorAll('.tipm')].map((e) => e.tipModel || null))");
    t.check('no id on the page\'s text or in any tooltip', !UUIDISH.test(text) && !UUIDISH.test(tips));

    await js("document.getElementById('b-done').click()");
    await settle();
    t.check('완료: out of 편집 모드', last('edit') === false && !(await js("document.body.classList.contains('editing')")));
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
