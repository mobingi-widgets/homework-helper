// 잠금 in the real program (user report 2026-11-30: "잠금 기능이 동작하지 않는 것 같은데" - shared/lock-ui.js looks for
// the page's way to main as window.mangho || window.widget, and this app's preload had only window.hh: the 🔒 click and
// the list's bounds threw in the page, nothing reached main). src/main.js in the sandbox over a stand-in game window,
// a stand-in cursor:
// - the page has the name lock-ui.js looks for; the 🔒 button is there
// - 🔒 clicked -> 잠금 on, kept in overlay.json
// - the cursor away 3 s -> locked; shaken over the list -> unlocked
// - no error in any page of the program the whole time (console errors, exceptions)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SRC } = require('../lib/env');
const t = require('../lib/check')();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const sb = fs.mkdtempSync(path.join(os.tmpdir(), 'mobingi-windows-'));
for (const [k, sub] of [['APPDATA', 'appdata'], ['LOCALAPPDATA', 'localappdata'], ['USERPROFILE', 'home']]) { process.env[k] = path.join(sb, sub); fs.mkdirSync(process.env[k], { recursive: true }); }
const ud = path.join(sb, 'ud');
fs.mkdirSync(ud);
process.env.HH_USER_DATA = ud;
fs.writeFileSync(path.join(ud, 'overlay.json'), JSON.stringify({ align: 'right', valign: 'top', width: 300, dx: 8, maxH: 400, scale: 100, text: 100,
  expanded: true, show: 'always', opacity: 1, notice: 9, noGame: 'hide' }));
const box = require('../lib/sandbox').install({ dir: sb });

const pages = [];
const errors = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('did-finish-load', () => pages.push(wc));
  wc.on('console-message', (...a) => {
    // (Electron 45: one event object with level / message; older: level, message as arguments)
    const e = a[0] && typeof a[0] === 'object' && 'message' in a[0] ? a[0] : { level: a[1], message: a[2] };
    if (e.level === 'error' || e.level === 3) errors.push(String(e.message).slice(0, 200));
  });
  wc.on('render-process-gone', (_x, d) => errors.push(`renderer gone: ${d && d.reason}`));
});
const find = (name) => pages.filter((wc) => !wc.isDestroyed() && wc.getURL().includes(name)).pop();

app.whenReady().then(async () => {
  try {
    const { screen } = require('electron');
    const sf = screen.getPrimaryDisplay().scaleFactor;
    process.env.HH_GAME_RECT = [20, 140, 900, 750].map((v) => Math.round(v * sf)).join(',');
    let cursor = { x: 300, y: 600 };
    screen.getCursorScreenPoint = () => cursor;
    require(path.join(SRC, 'main.js'));
    let ov = null;
    for (let i = 0; i < 100 && !ov; i++) { await wait(100); ov = find('/src/index.html'); }
    if (!t.check('the overlay page loads', !!ov)) throw new Error('no overlay');
    const win = BrowserWindow.fromWebContents(ov);
    let shown = true;
    const si = win.showInactive.bind(win); win.showInactive = () => { shown = true; return si(); };
    const hd = win.hide.bind(win); win.hide = () => { shown = false; return hd(); };
    win.isVisible = () => shown;
    const msgs = [];
    const send = ov.send.bind(ov);
    ov.send = (ch, d) => { if (ch === 'feed' && d && d.type === 'lock') msgs.push(d.state); return send(ch, d); };
    await wait(800);
    t.check('the page has the name lock-ui.js looks for (window.widget: ui, onFeed)', await ov.executeJavaScript("!!(window.widget && typeof window.widget.ui === 'function' && typeof window.widget.onFeed === 'function')"));
    t.check('the 🔒 button is in the header', await ov.executeJavaScript("!!document.querySelector('.head #lockbtn')"));
    await ov.executeJavaScript("document.getElementById('lockbtn').click()");
    await wait(300);
    const saved = JSON.parse(fs.readFileSync(path.join(ud, 'overlay.json'), 'utf8'));
    t.check('🔒 clicked: 잠금 on, kept (overlay.json lock: true), the button shows it', saved.lock === true && await ov.executeJavaScript("document.getElementById('lockbtn').classList.contains('on')"));
    { const b = win.getBounds(); cursor = { x: b.x + b.width / 2, y: b.y + 30 }; }
    await wait(400);
    cursor = { x: 300, y: 600 };                 // away from the list: locks after 3 s
    await wait(3800);
    t.check('the cursor away 3 s: locked', msgs.includes('locked'), JSON.stringify(msgs));
    // shake over the list's middle
    const lb = win.getBounds();
    const z = ov.getZoomFactor();
    const lr = await ov.executeJavaScript("(() => { const rs = [...document.querySelectorAll('.head, #panel')].map((e) => e.getBoundingClientRect()).filter((x) => x.width > 1 && x.height > 1); const l = Math.min(...rs.map((x) => x.left)), tp = Math.min(...rs.map((x) => x.top)), r = Math.max(...rs.map((x) => x.right)), b = Math.max(...rs.map((x) => x.bottom)); return { x: (l + r) / 2, y: (tp + b) / 2 }; })()");
    const cx = lb.x + lr.x * z;
    const cy = lb.y + lr.y * z;
    cursor = { x: cx, y: cy };
    await wait(250);
    for (let i = 0; i < 12 && msgs[msgs.length - 1] !== 'open'; i++) {
      cursor = { x: cx + (i % 2 ? -70 : 70), y: cy };
      await wait(90);
    }
    await wait(500);
    const after = msgs.slice(msgs.lastIndexOf('locked'));
    t.check('shaken over the list: unlocked (open again)', after.includes('open'), JSON.stringify(msgs));
    t.check('no error in any page of the program, the whole time', errors.length === 0, errors.join(' | '));
    t.check('(the sandbox kept everything off the screen)', !!box);
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
