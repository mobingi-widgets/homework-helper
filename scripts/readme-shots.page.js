// The README's pictures (docs/img/overlay.png, editor.png, menu.png) - made-up characters and progress only, every window
// offscreen (run through the test harness, which never shows a window):
//   node_modules/electron/dist/electron.exe test/lib/page-app scripts/readme-shots.page.js  (a page run: ask for the turn)
// The overlay and 숙제 편집 are the app's own pages fed a view from a store in a temp folder; the ☰ menu is main.js's own
// menuItems (pulled out with test/lib/extract.js) drawn by shared/ctxmenu.js - as the installed copy shows it.
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const IMG = path.join(ROOT, 'docs', 'img');
const { load } = require(path.join(ROOT, 'test', 'lib', 'extract'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  let code = 0;
  try {
    fs.mkdirSync(IMG, { recursive: true });
    const storeLib = require(path.join(SRC, 'store.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-readme-'));
    const store = storeLib.create({ file: path.join(dir, 'homework.json'), presets: path.join(SRC, 'presets.json') });
    store.load();
    const icons = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', 'game', 'index.json'), 'utf8')).icons;
    const P = Object.fromEntries(store.catalog().map((x) => [x.name, x.id]));
    const [A, B] = store.view().chars.map((c) => c.id);
    const C = store.addChar().id;
    // 본캐: a typical day, half done; 부캐: nearly done; 부캐2: little
    const daily = ['일일 미션 보상', '던전', '사냥터', '심층 던전 (일일)', '검은 구멍 (일일)', '아르바이트·사이드 퀘스트', '연금술'];
    const weekly = ['주간 미션 보상', '필드 보스', '레이드', '어비스', '불길한 소환의 결계', '이벤트 출석'];
    for (const c of [A, B, C]) for (const n of [...daily, ...weekly]) store.place(c, P[n]);
    const alch = store.addVariant(P['연금술'], '룬 합성').id;
    store.place(A, alch, daily.length);
    for (const n of ['일일 미션 보상', '던전', '사냥터', '연금술', '주간 미션 보상', '레이드']) store.setCount(A, P[n], 99);
    store.setCount(A, P['필드 보스'], 1);
    store.setCount(A, P['불길한 소환의 결계'], 4);
    for (const n of [...daily, ...weekly]) store.setCount(B, P[n], 99);
    store.setCount(B, P['어비스'], 0);
    store.setCount(C, P['일일 미션 보상'], 1);
    const view = (extra = {}) => ({ type: 'view', ...store.view(), char: A, leftOnly: false, group: 'all', editing: false, icons, ...extra });

    // ------------------------------------------------------------ the overlay
    const win = new BrowserWindow({ width: 300, height: 520, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'preload.js'), contextIsolation: true, sandbox: false } });
    await win.loadFile(path.join(SRC, 'index.html'));
    const feed = (d) => win.webContents.send('feed', d);
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 300, valign: 'top' });
    feed({ type: 'mode', app: false });
    feed(view());
    await wait(500);
    // cut to the drawn part (the window is taller than the list)
    const h = await win.webContents.executeJavaScript("Math.ceil(document.getElementById('root').getBoundingClientRect().bottom) + 2");
    const shot = await win.webContents.capturePage({ x: 0, y: 0, width: 300, height: Math.min(520, h) });
    fs.writeFileSync(path.join(IMG, 'overlay.png'), shot.toPNG());

    // ------------------------------------------------------------ 숙제 편집
    const cardwin = require(path.join(SRC, 'shared', 'cardwin.js'));
    const { W, H } = require(path.join(SRC, 'editor-ui.js'));
    const b = cardwin.toWindow({ x: 0, y: 0, width: W, height: H }, 1);
    const ed = new BrowserWindow({ width: b.width, height: b.height, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'editor-preload.js'), contextIsolation: true, sandbox: false } });
    await ed.loadFile(path.join(SRC, 'editor.html'));
    ed.webContents.send('editor', view({ editing: true }));
    await wait(500);
    fs.writeFileSync(path.join(IMG, 'editor.png'), (await ed.webContents.capturePage()).toPNG());

    // ------------------------------------------------------------ the ☰ menu (the installed copy's)
    const ctx = require(path.join(SRC, 'shared', 'ctxmenu.js'));
    const uui = require(path.join(SRC, 'shared', 'update-ui')).create({
      dir: path.join(ROOT, 'assets'), repo: 'homework-helper', app: 'homework-helper', version: '1.1.0', title: '숙제도우미',
      userData: dir, dev: () => false, canInstall: () => false, stageRoot: () => path.join(dir, '.update'), previousDir: () => path.join(dir, '.update', 'previous'),
      installOpts: () => ({}), cfg: () => ({}), saveCfg: () => {}, near: () => null, avoid: () => [], page: () => {}, quit: () => {}, zoom: () => 1,
    });
    Object.assign(uui.state(), { info: { available: false }, at: Date.now() - 12 * 60000, error: '' });
    const autostart = require(path.join(SRC, 'shared', 'autostart')).create({
      name: 'readme', installed: () => true, exe: () => 'x.exe', want: () => false, save: () => {},
      login: { get: () => ({ openAtLogin: false }), set: () => {} },
    });
    const cfg = { show: 'always', noGame: 'hide', scale: 100, text: 100, opacity: 1, leftOnly: false, lockSmall: false, lockShort: true };
    const { api } = load(path.join(SRC, 'main.js'), ['menuItems', 'inText'], {
      cfg, editing: false, appMode: false, lock: null, toast: null, uui, autostart, storeLib, NAME: '숙제도우미',
      SCALE: { min: 70, max: 150, step: 10 }, TEXT: { min: 80, max: 150, step: 10 }, problems: () => [],
    });
    fs.writeFileSync(path.join(IMG, 'menu.png'), await ctx.shot({ items: api.menuItems(), zoom: 1 }));
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`docs/img: ${fs.readdirSync(IMG).join(', ')}`);
  } catch (e) {
    console.error(e.stack || e);
    code = 1;
  }
  app.exit(code);
});
