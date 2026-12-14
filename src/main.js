// 숙제도우미 (homework-helper) - Electron shell. Each character's homework (daily / weekly / events / goals) as a
// checklist over the Mabinogi Mobile window: character tabs, 수행형 rows (a check) and 수량형 rows (− n/N +), the
// resets in Korean time. The data is store.js's (one JSON file in the settings folder); the app's own tasks come
// from presets.json.
//
// Overlay rules (the same as 망호 스캐너 / 주간 납품 in this workspace):
// - Sits on the game window (right edge by default) and follows it; always on top.
// - Click-through except over the tabs and the list (hitpoll.js, from the cursor position).
// - Never takes keyboard focus from the game - except in 편집 모드 (user 2026-11-30): then the window takes the
//   keyboard (Ctrl+A/C/V, Delete, typing names) and gives it back when the mode ends.
// - No game window for 3 s -> hidden or a plain window (☰ 게임 없을 때, nogame.js).
// The game itself is never touched: the window tracker (gamewin.ps1) only asks Windows where the game's window is.
'use strict';
// HH_OFFSCREEN=1 (the start test, test/page/start.page.js): every window offscreen and never shown, no tray icon
// (src/shared/offscreen.js) - before anything here or in src/shared takes BrowserWindow
if (process.env.HH_OFFSCREEN) require('./shared/offscreen').install();
const { app, BrowserWindow, ipcMain, screen, Tray, nativeImage, dialog } = require('electron');
// HH_PROFILE=<seconds>: count what the app does meanwhile, then quit (profile.js - a developer's measurement, off unless set)
const prof = process.env.HH_PROFILE ? require('./profile').install({ app, ipcMain, BrowserWindow }) : null;
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
const storeLib = require('./store');
const dockLib = require('./shared/dock');
const cardwin = require('./shared/cardwin');
const placeLib = require('./shared/place');
// the game back in front after a drag (the catcher took the focus) - gamewin.ps1 "front"
const refocus = require('./shared/dragkeys').refocus({
  front: () => game && game.front === 'game',
  ask: () => { if (!tracker.proc || !tracker.proc.stdin || !tracker.proc.stdin.writable) return false; tracker.proc.stdin.write('front\n'); return true; },
});
// the left button and Esc during a drag (user 2026-12-01: a release over the game never reached the overlay) -
// gamewin.ps1 reads them while asked ("keys on" / "keys off" on its stdin)
const dragKeys = require('./shared/dragkeys').create({
  send: (on) => { if (tracker.proc && tracker.proc.stdin && tracker.proc.stdin.writable) tracker.proc.stdin.write(on ? 'keys on\n' : 'keys off\n'); },
});
const ctxLib = require('./shared/ctxmenu');
const consent = require('./shared/consent');
const updater = require('./shared/updater');
const toastLib = require('./shared/toast-ui');
const applogLib = require('./shared/applog');
const applogUiLib = require('./shared/applog-ui');
const hitpoll = require('./shared/hitpoll');
const lockLib = require('./shared/lock');
const trayState = require('./shared/tray-state');
const nogameLib = require('./shared/nogame');
const autostartLib = require('./shared/autostart');
const charsyncLib = require('./charsync');
const cli = require('./shared/findcli');
const charlinksLib = require('./charlinks');
const stockreadLib = require('./stockread');
const agentCommands = require('./agent-commands');

const NAME = '숙제도우미';
const NOTICE_TITLE = `${NAME} — 이용 안내`;
let starting = true;                   // the notice may be the only window for a while: do not quit then

// ------------------------------------------------------------------- updates
// From the GitHub releases of mobingi-widgets/homework-helper (the repository's name is fixed - 1.0.0, user 2026-12-01:
// the first public release): update-ui.js (the window, the steps) on updater.js (signed, strictly newer only), the
// same as the other overlays. Never installs or restarts by itself (they are in the game). Installing swaps
// resources\app of the built exe; a source run only reports.
// A developer's copy (a git checkout or worktree - a .git here, folder or file): no updates at all, nothing written
// to the settings it shares with the installed copy (update-ui.js) - ☰ says "개발 버전입니다".
let uui = null;
const DEV = fs.existsSync(path.join(ROOT, '.git'));
function makeUpdateUi() {
  return require('./shared/update-ui').create({
    dir: ASSETS, repo: 'homework-helper', app: 'homework-helper', version: app.getVersion(), title: NAME,
    userData: app.getPath('userData'), dev: () => DEV,
    canInstall: () => app.isPackaged && !DEV,
    stageRoot: () => path.join(process.resourcesPath, '.update'),
    previousDir: () => path.join(process.resourcesPath, '.update', 'previous'),
    installOpts: () => ({ appDir: path.join(process.resourcesPath, 'app'), keep: [], launch: process.execPath, launchCwd: path.dirname(process.execPath),
      // hidden for want of a game: the restart stays hidden too (a quiet start)
      launchArgs: autoHidden() ? autostartLib.FLAG : '' }),
    cfg: () => cfg, saveCfg, near: () => dialogNear(),
    page: (m) => { if (m.type !== 'update-toast' || !notify(m)) toPage(m); },
    quit: () => app.quit(),
    zoom: () => baseZoom,
  });
}

const APP_AFTER_MS = 3000;       // the game window must be gone this long (loading screens blink; nogame.js)
const REF_GAME_HEIGHT = 680;     // DIP height the CSS sizes were set for; larger game windows zoom up
const POS = { left: { dx: 8, fy: 0.24 }, right: { dx: 88, fy: 0.37 } };
const WIDTH_STRIP = 8;
// v2 (the position, user 2026-12-01 - dock.js): dock (top | bottom | left | right | null = free) + m + cx; an older
// setting (1.0.0's align + dx) is turned into it once the game window is found (place() -> dock.migrate: the same rectangle)
const DEFAULTS = { width: 292 + WIDTH_STRIP, align: 'right', ...POS.right, valign: 'top', fyb: 0.9, show: 'always', opacity: 1, expanded: true,
  scale: 100, text: 100, lockSmall: false, lockShort: false, leftOnly: false, group: 'all', char: null, charSync: false, noGame: 'hide', autostart: false, toast: toastLib.DEFAULTS, v: 2 };
const NO_GAME = ['hide', 'window'];
const GROUPS = ['all', 'weekly', 'daily'];     // 모아보기 (user 2026-11-30): 모두 / 주간 (+ 이벤트(주간)) / 일일 - every tab, kept
const SCALE = { min: 70, max: 150, step: 10 };
const TEXT = { min: 80, max: 150, step: 10 };
const stepped = (v, r, def) => {
  const n = Math.round(Number(v) / r.step) * r.step;
  return Number.isFinite(n) ? Math.max(r.min, Math.min(r.max, n)) : def;
};
const WIDTH_MAX_OF_GAME = 0.4;

let win = null;
let tray = null;
let tipWin = null;
let quitting = false;
let game = { found: false };
const tracker = { proc: null, error: '', dead: false };
// the 2 s raise, only where the order is wrong (user 2026-12-01: the flicker - shared/zorder.js; gamewin.ps1 "zorder")
const zorder = require('./shared/zorder').create({
  ask: (id, hwnds) => { if (!tracker.proc || !tracker.proc.stdin || !tracker.proc.stdin.writable) return false; tracker.proc.stdin.write(`zorder ${id} ${hwnds.join(',')}\n`); return true; },
});
let height = 120;
let baseZoom = 1;
let zoom = 1;
let appMode = false;
let noGame = null;
let autostart = null;
let interactive = false;
let hits = null;
let lock = null;
let sizing = false;
let editing = false;              // 편집 모드: the window takes the keyboard
let room;

// HH_USER_DATA=<dir>: a settings folder of its own (tests); HH_GAME_RECT=x,y,w,h with it: a stand-in game window
if (process.env.HH_USER_DATA) app.setPath('userData', process.env.HH_USER_DATA);
const FAKE_GAME = process.env.HH_USER_DATA ? process.env.HH_GAME_RECT || '' : '';
// Chromium's native window occlusion off, always (the shared rule: the ☰ menu's click catcher made the overlay stop drawing)
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const CFG_PATH = () => path.join(app.getPath('userData'), 'overlay.json');
let cfg = DEFAULTS;
function loadCfg() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(CFG_PATH(), 'utf8')); } catch { /* first run */ }
  const c = { ...DEFAULTS, ...saved, toast: { ...DEFAULTS.toast, ...(saved.toast || {}) }, v: DEFAULTS.v };
  if (!NO_GAME.includes(c.noGame)) c.noGame = 'hide';
  if (c.valign !== 'bottom') c.valign = 'top';
  c.autostart = c.autostart === true;
  c.leftOnly = c.leftOnly === true;
  c.lockSmall = c.lockSmall === true;
  c.lockShort = c.lockShort === true;
  c.charSync = c.charSync === true;
  c.cliPath = typeof c.cliPath === 'string' && c.cliPath ? c.cliPath : null;
  if (!GROUPS.includes(c.group)) c.group = 'all';
  c.scale = stepped(c.scale, SCALE, 100);
  c.text = stepped(c.text, TEXT, 100);
  return c;
}
function saveCfg(patch) {
  const picked = patch && patch.char !== undefined && patch.char !== cfg.char;
  cfg = { ...cfg, ...patch };
  // 비축형 (stockread.js): a tab picked - the tab in view may take this character's counts again; read it now
  if (picked && stock) { stock.selected(); stock.poke(); }
  try { fs.writeFileSync(CFG_PATH(), JSON.stringify(cfg)); } catch { /* not fatal */ }
}

function toPage(obj) {
  if (win && !win.isDestroyed()) win.webContents.send('feed', obj);
}

// -------------------------------------------------------------------- the data
let store = null;
let stock = null;               // 비축형's counts (stockread.js - startStock)
let links = null;               // 캐릭터 자동 전환: tab -> the game character it is linked to (charlinks.js, this PC only)
function openStore() {
  store = storeLib.create({ file: path.join(app.getPath('userData'), 'homework.json'), presets: path.join(__dirname, 'presets.json'),
    stock: (cid, t) => (stock ? stock.of(cid, t) : null) });
  store.load();
  // (the data's shape: brought up from an older one - a copy kept; or a newer app's - read only, said in the ☰ ⚠)
  const m = store.migrated();
  if (m) logLine('info', '데이터', `저장 형식 v${m.from} → v${m.to}`, m.backup ? `이전 파일 보관: ${path.basename(m.backup)}` : '');
  if (store.readOnly()) logLine('warn', '데이터', store.readOnly());
  links = charlinksLib.create({ file: path.join(app.getPath('userData'), 'charlinks.json') });
}
// the page's picture of everything (ids go to the page to say which row - never shown, never copied as text)
function pushView() {
  if (!store) return;
  const v = store.view();
  if (!v.chars.some((c) => c.id === cfg.char)) saveCfg({ char: v.chars[0] ? v.chars[0].id : null });
  if (links) links.prune(v.chars.map((c) => c.id));
  if (stock) stock.prune(v.chars.map((c) => c.id));
  const m = { type: 'view', ...v, itemTypes: stockTypes(v), char: cfg.char, leftOnly: !!cfg.leftOnly, group: cfg.group, editing, icons: iconList(),
    charSync: !!cfg.charSync, links: cfg.charSync && links ? links.view() : {} };
  toPage(m);
  if (editorUi) editorUi.send(m);
}
// 비축형 items' types in the catalog (the pages draw item-icons.js by name + type)
function stockTypes(v) {
  const out = {};
  for (const t of v.catalog) if (t && t.kind === 'stock' && t.item) out[t.item] = require('./picker-ui').typeOf(t.item);
  return out;
}
// the icons a task may wear (assets/icons/game/index.json: [{ id, label }])
let icons = null;
function iconList() {
  if (!icons) {
    try { icons = JSON.parse(fs.readFileSync(path.join(ASSETS, 'icons', 'game', 'index.json'), 'utf8')).icons || []; } catch { icons = []; }
  }
  return icons;
}
// a reset passing (or the PC waking after one): the view again - the counts read 0 by themselves (store.count)
let periodKey = '';
function checkPeriod() {
  const k = storeLib.TYPE_ORDER.map((t) => storeLib.periodStart(t)).join();
  if (k !== periodKey) { const first = !periodKey; periodKey = k; if (!first) pushView(); }
}
// one change from the page: { op, ...args } -> the store; refused ones say why in the bubble
const OPS = {
  toggle: (a) => store.toggle(a.char, a.id),
  bump: (a) => store.bump(a.char, a.id, a.by),
  set: (a) => store.setCount(a.char, a.id, a.n),
  level: (a) => store.setLevelMany(a.char, a.ids, a.level),
  place: (a) => (a.ids || [a.id]).reduce((r, id, i) => (r.ok ? store.place(a.char, id, a.at == null ? null : a.at + i) : r), { ok: true }),
  move: (a) => store.moveMany(a.char, a.ids, a.at),
  remove: (a) => store.unplaceMany(a.char, a.ids),
  paste: (a) => store.paste(a.char, a.entries),
  rename: (a) => store.renameChar(a.char, a.name),
  'char-add': (a) => store.addChar(a.name),
  'char-move': (a) => store.moveChar(a.char, a.to),
  'task-add': (a) => store.addTask(a.fields),
  'task-edit': (a) => store.editTask(a.id, a.fields),
  'task-clone': (a) => store.cloneTask(a.id),
  // 메모 붙여 복제: an app task + a memo (and its look), put in the character's list
  'task-variant': (a) => {
    const r = store.addVariant(a.base, a.memo, a.look || null);
    if (r.ok && a.look) store.setLook(r.id, a.look);
    if (r.ok && a.place && a.char) store.place(a.char, r.id);
    return r;
  },
  look: (a) => store.setLook(a.id, a.look),
  // the form 저장: a new or a changed task and its look in one go (an app task: the look only)
  'task-save': (a) => {
    const r = a.id ? (storeLib.isDefault(a.id) ? { ok: true, id: a.id } : store.editTask(a.id, a.fields)) : store.addTask(a.fields);
    if (r.ok && a.look) store.setLook(r.id, a.look);
    if (r.ok && !a.id && a.place && a.char) store.place(a.char, r.id);
    return r;
  },
};
function doOp(a) {
  if (!store || !a || !OPS[a.op]) return null;
  let r;
  try { r = OPS[a.op](a); } catch (e) { r = { ok: false, why: String(e.message || e) }; logLine('error', '저장', '바꾼 내용을 저장하지 못했습니다', String(e.stack || e)); }
  if (r && !r.ok && r.why) say(r.why, 'warn');
  if (a.op === 'paste' && r && r.ok) say(r.skipped ? `${r.added}개 붙여넣음 · ${r.skipped}개는 이미 있음` : `${r.added}개 붙여넣음`);
  if (a.op === 'char-add' && r && r.ok) saveCfg({ char: r.id });
  if (a.op === 'char-add' && r && r.ok && editorUi) editorUi.send({ type: 'rename', char: r.id });
  pushView();
  if (r && r.ok && stock && ['task-save', 'task-add', 'task-edit', 'place', 'paste'].includes(a.op)) stock.poke();     // (a 비축형 put in: count it now)
  return r;
}
// a short message in the bubble under the ☰
// (with 숙제 편집 up: in its hint line instead - the overlay's bubble may be under it)
function say(text, level = 'info', sec = 3) {
  if (editorUi && editorUi.isOpen()) editorUi.send({ type: 'said', text });
  else toPage({ type: 'update-toast', text, level, sec });
}

// ------------------------------------------------------------------- 앱 로그
let applog = null;
let logUi = null;
function appLog() {
  if (!applog) applog = applogLib.create({ dir: path.join(app.getPath('userData'), 'logs'), app: 'homework-helper', version: app.getVersion(), dev: DEV });
  return applog;
}
// (only what went wrong - never a character's name or a task's)
function logLine(level, src, msg, detail) {
  try { return appLog().log(level, src, msg, detail); } catch { return null; }
}
function logCard(id) {
  if (!logUi) logUi = applogUiLib.create({ log: appLog(), title: NAME, zoom: () => baseZoom, near: () => dialogNear() });
  logUi.open(id);
}

// ------------------------------------------------------------------- toasts
let toast = null;
const gameVisible = () => !!game.found && !game.minimized;
function notify(m) { return toast ? toast.notify(m) : false; }

function problems() {
  const out = [];
  if (tracker.dead) out.push(`게임 창 추적 안 됨 — ${tracker.error || '알 수 없음'}`);
  if (store && store.readOnly()) out.push(`${store.readOnly()} — 앱을 업데이트하세요`);
  return out;
}
let lastProblems = '';
let trayUi = null;
function updateTray() {
  if (trayUi) trayUi.update({ hidden: hiddenNow(), why: cfg.show !== 'hidden' && autoHidden() ? '게임 없음' : '', problem: (problems()[0] || '').split(' — ')[0] });
}
function pushProblems() {
  const list = problems();
  const key = JSON.stringify(list);
  if (key === lastProblems) return;
  lastProblems = key;
  toPage({ type: 'problems', list });
  updateTray();
  for (const p of list) logLine('error', '게임 창 추적', p);
}

// ------------------------------------------------------------------ tooltips
let tipAnchor = null;
let tipSize = [120, 40];
let tipSeq = 0;
let tipReady = false;
function createTipWindow() {
  tipWin = new BrowserWindow({
    width: 120, height: 40, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    hasShadow: false, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, title: `${NAME} 툴팁`,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  tipWin.setAlwaysOnTop(true, 'screen-saver');
  tipWin.setIgnoreMouseEvents(true);
  tipWin.loadFile(path.join(__dirname, 'tip.html'));
  tipWin.webContents.on('did-finish-load', () => {
    tipWin.webContents.setZoomFactor(zoom);
    tipWin.setOpacity(0);
    tipWin.showInactive();
  });
}
function placeTip() {
  if (!tipWin || tipWin.isDestroyed()) return;
  if (!tipAnchor || !tipReady || !win || !win.isVisible()) { tipWin.setOpacity(0); return; }
  const w = Math.round(tipSize[0] * zoom);
  const h = Math.round(tipSize[1] * zoom);
  const ob = win.getBounds();
  const area = gameRectDip() || screen.getDisplayMatching(ob).workArea;
  let x = cfg.align === 'left' ? ob.x + ob.width + 6 : ob.x - w - 6;
  if (x + w > area.x + area.width) x = ob.x - w - 6;
  if (x < area.x) x = ob.x + ob.width + 6;
  let y = Math.round(ob.y + tipAnchor.y * zoom - 4);
  y = Math.max(area.y, Math.min(y, area.y + area.height - h));
  tipWin.setBounds({ x: Math.round(x), y, width: w, height: h });
  if (!tipWin.isVisible()) tipWin.showInactive();
  tipWin.setAlwaysOnTop(true, 'screen-saver');
  tipWin.moveTop();
  tipWin.setOpacity(1);
}
ipcMain.on('tipui', (_e, action, arg) => {
  if (action === 'size' && arg && arg.seq === tipSeq) {
    tipSize = [arg.w, arg.h];
    tipReady = true;
    placeTip();
  }
});

// ------------------------------------------------------------------ placing
let lastRect = null;
function gameRectDip() {
  if (!game.found) return null;
  if (!game.minimized && game.rect && game.rect[2] > 0 && game.rect[3] > 0) lastRect = game.rect;
  if (!lastRect) return null;
  const [x, y, w, h] = lastRect;
  return screen.screenToDipRect(null, { x, y, width: w, height: h });
}
// where a dialog opens (shared/place.js, user 2026-12-01): the game window as it is now - not the last place of a
// minimized one (that stays for the overlay's own placing) - else null = the middle of the primary monitor
const dialogNear = () => placeLib.gameAnchor(game, (r) => screen.screenToDipRect(null, r));
// a dialog opened from the 숙제 편집 card goes over that card (P3)
function editorCard() {
  const ew = editorUi && editorUi.isOpen() && editorUi.window();
  return ew ? cardwin.toCard(ew.getBounds(), ew.webContents.getZoomFactor()) : null;
}
// the owner of a Windows file dialog: the 편집 card when it is up, else the overlay
const fileParent = () => (editorUi && editorUi.isOpen() && editorUi.window()) || win;
function setRoom(r) {
  const key = JSON.stringify(r);
  if (key === room) return;
  room = key;
  toPage({ type: 'room', ...r });
}
function setMode(on) {
  if (on === appMode || !win || win.isDestroyed()) return;
  appMode = on;
  tipAnchor = null;
  placeTip();
  if (appMode) {
    win.setAlwaysOnTop(false);
    win.setSkipTaskbar(false);
    win.setFocusable(true);
    win.setIgnoreMouseEvents(false);
    win.setOpacity(1);
    interactive = true;
    if (cfg.appPos) win.setPosition(cfg.appPos.x, cfg.appPos.y);
  } else {
    if (win.isMinimized()) win.restore();
    win.setFocusable(false);
    win.setSkipTaskbar(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    win.setOpacity(cfg.opacity || 1);
    interactive = false;
  }
  toPage({ type: 'mode', app: appMode });
  toPage(windowState());
  place();
}
function checkMode() {
  if (FAKE_GAME || !noGame) return;
  noGame.tick(game.found);
}
const autoHidden = () => !!(noGame && noGame.hidden());
const hiddenNow = () => cfg.show === 'hidden' || autoHidden();
function makeNoGame(quiet) {
  return nogameLib.create({
    setting: () => cfg.noGame, quiet, afterMs: APP_AFTER_MS, setMode,
    onHide: () => { if (editing) setEditing(false); updateVisibility(); updateTray(); },
    onShow: () => { updateVisibility(); updateTray(); },
  });
}

const widthSide = () => (appMode || cfg.align === 'left' ? 'right' : 'left');
// the bar on the other edge too, over the game - that edge moves with the cursor and the far one stays. Docked left /
// right (the position, 2026-12-01): only while off the edge line - the margin changes with the width and it stops at
// the line (then its bar goes). Hanging on its middle (top / bottom / free): always both bars - the dragged edge moves,
// the other stays, its middle (cx) follows.
const across = () => (appMode ? 'left' : dockLib.hpos(cfg));
const anchoredFree = () => !appMode && (across() === 'center' || (cfg.dock === undefined ? cfg.dx : cfg.m) > dockLib.GAP + 0.5);
function widthDrag(on, min, edge) {
  if (!dock) return;
  if (!on) { dock.widthEnd(); return; }
  const g = gameRectDip();
  let max = Math.max(DEFAULTS.width, g ? Math.floor((g.width * WIDTH_MAX_OF_GAME) / zoom) : 640);
  tipAnchor = null;
  placeTip();
  const hang = g ? across() : 'left';
  const side = edge === 'anchored' && !!g && anchoredFree() ? (cfg.align === 'left' ? 'left' : 'right') : widthSide();   // the edge dragged
  const b = win.getBounds();
  const fixed = side === 'left' ? b.x + b.width : b.x;          // the edge that stays
  const moveM = !!g && hang === side;                            // docked there: the margin follows
  const moveC = !!g && hang === 'center';                        // on its middle: cx follows
  if (moveM || moveC) {
    const space = side === 'left' ? fixed - (g.x + dockLib.GAP) : g.x + g.width - dockLib.GAP - fixed;
    max = Math.min(max, Math.floor(space / zoom));
  }
  dock.widthStart({
    base: cfg.width,
    side, zoom, min: Math.max(180, Math.ceil(min || 0)), max,
    onWidth: (w, done) => {
      cfg.width = w;
      const ww = w * zoom;
      if (moveM) cfg.m = Math.max(dockLib.GAP, Math.round(side === 'left' ? fixed - ww - g.x : g.x + g.width - (fixed + ww)));
      if (moveC) cfg.cx = ((side === 'left' ? fixed - ww / 2 : fixed + ww / 2) - g.x) / g.width;
      place();
      toPage({ type: 'width', width: w, live: !done });
      if (done) {
        saveCfg(moveM ? { width: w, m: cfg.m } : moveC ? { width: w, cx: cfg.cx } : { width: w });
        sizing = false;
        if (moveM) toPage(windowState());           // on the edge line now: its bar goes
      }
    },
  });
}

// The layers (user 2026-11-30: "대화 창은 위젯의 설정이므로 가장 위" - a 확인 card had gone under a toast): the overlay,
// then its tooltip and a toast, then every dialog that is up - the update window, the notice, 앱 로그, 숙제 편집 and,
// last, the confirm card (it may be over 숙제 편집). A toast coming up puts the dialogs back over it (toast-ui under).
function raise() {
  if (!win || win.isDestroyed() || !win.isVisible() || appMode) return;
  if (ctx && ctx.isOpen()) return;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();
  for (const w of [tipWin, toast && toast.window()]) if (w && !w.isDestroyed() && w.isVisible()) w.moveTop();
  raiseDialogs();
}
function raiseDialogs() {
  for (const d of [uui, consent, logUi, editorUi, confirmUi, cliCard]) if (d && d.keepTop) d.keepTop();
}

function place() {
  if (prof) prof.bump('place()');
  if (!win || win.isDestroyed() || isDragging()) return;
  const g = gameRectDip();
  const gz = g ? Math.max(0.75, Math.min(1.6, g.height / REF_GAME_HEIGHT)) : 1;
  baseZoom = gz * (cfg.scale / 100);
  const z = gz * (effScale() / 100);                 // (the smallest while locked with 잠금 때 작게)
  if (Math.abs(z - zoom) > 0.01) {
    zoom = z;
    win.webContents.setZoomFactor(zoom);
    if (tipWin && !tipWin.isDestroyed()) tipWin.webContents.setZoomFactor(zoom);
  }
  const w = Math.round(cfg.width * zoom);
  let h = Math.max(30, Math.round(height * zoom));
  let x;
  let y;
  if (appMode) {
    setRoom({ h: cfg.maxH || null, game: null, max: cfg.maxH || null, area: false });
    const b = win.getBounds();
    const a = screen.getDisplayMatching(b).workArea;
    x = Math.max(a.x, Math.min(b.x, a.x + a.width - w));
    y = Math.max(a.y, Math.min(b.y, a.y + a.height - Math.min(h, a.height)));
  } else if (g) {
    if (cfg.maxH === undefined) saveCfg({ maxH: Math.max(80, Math.floor((g.height * (0.91 - cfg.fy)) / zoom)) });
    // the position (2026-12-01, cfg v2): an old setting (align + dx) becomes dock + m / cx once, the same rectangle at
    // the user's own zoom (not the one 잠금 때 작게 shrinks)
    if (cfg.dock === undefined) saveCfg(dockLib.migrate(cfg, g, baseZoom));
    const a = dockLib.areaRect(g, cfg, zoom);
    setRoom({ h: a.css, game: a.room, max: cfg.maxH || null, area: true });
    ({ x, y, h } = a);
  } else {
    setRoom({ h: cfg.maxH || null, game: null, max: cfg.maxH || null, area: false });
    const a = screen.getPrimaryDisplay().workArea;
    x = a.x + a.width - w - 16;
    y = a.y + 80;
  }
  win.setBounds({ x, y, width: w, height: h });
  updateVisibility();
  if (toast) toast.place();
}
function updateVisibility() {
  if (!win || win.isDestroyed()) return;
  let visible;
  if (hiddenNow()) visible = false;
  else if (appMode || cfg.show === 'always' || editing) visible = true;
  else visible = !game.found ? true : (!game.minimized && (game.front === 'game' || game.front === 'self'));
  if (visible && !win.isVisible()) win.showInactive();
  if (!visible && win.isVisible()) win.hide();
  if (visible) raise();
}

let dock = null;
const isDragging = () => !!(dock && dock.active());
let barsOn = false;
let barsT = null;
function showBars(near) {
  clearTimeout(barsT);
  const want = () => near || sizing || isDragging();
  if (want()) {
    if (!barsOn) { barsOn = true; toPage({ type: 'bars', on: true }); }
    return;
  }
  barsT = setTimeout(() => {
    if (sizing || isDragging() || (hits && hits.isNear()) || !barsOn) return;
    barsOn = false;
    toPage({ type: 'bars', on: false });
  }, 400);
}
// Esc during a drag (dock.js put it back where it was): as after a drop, nothing saved
function afterCancel() {
  toPage(windowState());
  if (!appMode && win && !win.isDestroyed()) {
    win.setIgnoreMouseEvents(true);
    interactive = false;
  }
  place();
  showBars(hits ? hits.isNear() : false);
}

function onDrop(r) {
  if (r.appPos) saveCfg({ appPos: r.appPos });
  else {
    const p = { dock: r.dock, m: r.m, cx: r.cx, align: r.align, dx: r.dx, fy: r.fy, valign: r.valign, fyb: r.fyb };
    if (cfg.maxH === null && r.dropped) p.maxH = Math.max(80, Math.round(r.dropped.h / zoom));
    saveCfg(p);
  }
  toPage(windowState());
  if (!appMode && win && !win.isDestroyed()) {
    win.setIgnoreMouseEvents(true);
    interactive = false;
  }
  place();
  showBars(hits ? hits.isNear() : false);
}
// 잠금 때 작게 / 짧게 (user 2026-11-30), each on or off by itself - together: small and short. Only while locked (not in a
// plain window), overrides only: cfg.scale / cfg.text keep the user's values (a quit while locked comes back at them).
//   작게: 배율 and 글자 at their smallest (the scanner's 잠금 때 작게)
//   짧게: no header, no 모두 / 주간 / 일일, no reset line - the first few 필수 not done yet (renderer.js SHORT_N)
const lockedNow = () => !!(lock && lock.shrunk() && !appMode);
const effScale = () => (cfg.lockSmall && lockedNow() ? Math.min(cfg.scale, SCALE.min) : cfg.scale);
const effText = () => (cfg.lockSmall && lockedNow() ? Math.min(cfg.text, TEXT.min) : cfg.text);
function windowState() {
  return { type: 'window', expanded: !!cfg.expanded, align: cfg.align, text: effText(), wside: widthSide(), width: cfg.width, defWidth: DEFAULTS.width,
    valign: appMode ? 'top' : cfg.valign, wboth: anchoredFree(), short: !!(cfg.lockShort && lockedNow()) };
}

// ------------------------------------------------------------ 편집 모드
// On: the window may take the keyboard and takes it now; off: it may not, and gives it back (the game is next under it).
// 숙제 편집 (user 2026-11-30): a card window of its own (editor-ui.js) in place of an edit mode in the overlay - the
// overlay stays for looking and checking and never takes the keyboard; the card does while it is up.
let editorUi = null;
function editor() {
  if (!editorUi) {
    editorUi = require('./editor-ui').create({
      zoom: () => baseZoom, near: () => dialogNear(), title: NAME,
      onAct: editorAct,
      onClose: () => { editing = false; pushView(); },
    });
  }
  return editorUi;
}
function editorAct(action, arg) {
  if (action === 'do') doOp(arg);
  else if (action === 'char') { if (store && store.view().chars.some((c) => c.id === arg)) { saveCfg({ char: arg }); pushView(); } }
  else if (action === 'row-menu') { if (arg) openMenu(() => rowMenuItems(arg.char, arg.ids), (id, opt) => rowMenuAct(arg.char, arg.ids, id, opt)); }
  else if (action === 'tab-menu') openMenu(() => tabMenuItems(arg), (id) => tabMenuAct(arg, id));
  else if (action === 'cat-menu') { if (arg) openMenu(() => catMenuItems(arg.char, arg.id), (id) => catMenuAct(arg.char, arg.id, id)); }
  else if (action === 'pick-item') { const ew = editorUi && editorUi.window(); if (ew) itemPicker().open(ew, arg && arg.selected); }
}
// 아이템 선택 (비축형 - picker-ui.js, RA's picker): the name picked goes back to the form
let pickerUi = null;
const itemPicker = () => (pickerUi ??= require('./picker-ui').create({ zoom: () => baseZoom, onPick: (name) => { if (editorUi) editorUi.send({ type: 'picked', name, itemType: require('./picker-ui').typeOf(name) }); } }));
// open (with a tab to rename at once - a double-click on the overlay's tab) or close the card
function setEditing(on, rename) {
  if (!on) { if (editorUi) editorUi.close(); return; }
  if (!store) return;
  editing = true;
  if (cfg.show === 'hidden') setShow(cfg.showBefore || 'always');
  const v = store.view();
  editor().open({ type: 'view', ...v, itemTypes: stockTypes(v), char: cfg.char, leftOnly: !!cfg.leftOnly, group: cfg.group, editing, icons: iconList(), rename: rename || null,
    charSync: !!cfg.charSync, links: cfg.charSync && links ? links.view() : {} });
  if (rename) editorUi.send({ type: 'rename', char: rename });
  pushView();
}

// ------------------------------------------------------------ window tracker
function startTracker() {
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const proc = spawn(fs.existsSync(ps) ? ps : 'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'gamewin.ps1'), '-Owner', String(process.pid)],
    { windowsHide: true });
  tracker.proc = proc;
  let buf = '';
  let errBuf = '';
  let lines = 0;
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      lines += 1;
      if (tracker.dead) { tracker.dead = false; pushProblems(); }
      if (obj.type === 'keys') { dragKeys.feed(obj); continue; }      // (during a drag: the button and Esc)
      if (obj.type === 'zorder') { zorder.reply(obj); continue; }       // (the windows' real order: shared/zorder.js)
      if (obj.type === 'front') { refocus.done(); continue; }          // (the game put in front after a drag)
      const came = obj.found && !game.found;
      if (came) cli.forget();      // the game just came: a 'not found' is looked at again now
      game = obj;
      if (came && stock) stock.poke();             // (비축형: count at once)
      if (prof) prof.bump('tracker line');
      checkMode();
      place();
    }
  });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (d) => { errBuf = (errBuf + d).slice(-800); });
  proc.on('error', (e) => { tracker.error = String(e.message || e); });
  proc.on('exit', (code) => {
    tracker.proc = null;
    if (quitting) return;
    if (!lines) {
      tracker.dead = true;
      tracker.error = (errBuf.trim().split('\n').filter(Boolean).slice(-1)[0] || `코드 ${code}`).slice(0, 160);
      game = { found: false };
      pushProblems();
    }
    setTimeout(startTracker, lines ? 2000 : 30000);
  });
}

// --------------------------------------------------------------------- menus
// "5시간 뒤" / "3일 뒤" - how long to a reset
function inText(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m}분 뒤`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}시간 뒤`;
  return `${Math.floor(m / 1440)}일 뒤`;
}
function menuItems() {
  const items = [];
  for (const p of problems()) items.push({ type: 'info', label: `⚠ ${p}`, warn: true });
  if (((cfg.charSync && sync && sync.status() === 'noexe') || (stock && stock.status() === 'noexe'))) items.push({ type: 'item', id: 'cli-pick', label: '⚠ AI 커넥터를 찾지 못했습니다', tip: '눌러서 커넥터 위치 지정', warn: true });
  items.push(...(lock ? lock.topItems() : []));
  const now = Date.now();
  const nd = storeLib.nextReset('daily', now);
  items.push({ type: 'title', label: `📋 ${NAME}`, value: `초기화 ${inText(nd - now)}`,
    tip: `일간 매일 06:00 · 주간 월요일 06:00 · 이벤트(주간) 목요일 06:00 (한국 시간)` });
  items.push({ type: 'item', id: 'edit', label: editing ? '숙제 편집 닫기' : '숙제 편집', tip: '캐릭터별 숙제 넣기·빼기·순서, 내 숙제, 캐릭터 이름' });
  items.push({
    type: 'segment', id: 'leftonly', label: '보기', tip: '남은 것만: 끝낸 숙제와 \'안 함\'을 숨깁니다',
    options: [['all', '전부'], ['left', '남은 것만']].map(([id, label]) => ({ id, label, on: !!cfg.leftOnly === (id === 'left') })),
  });
  items.push({
    type: 'segment', id: 'charsync', label: '캐릭터 자동 전환', tip: 'AI 커넥터로 칭호를 읽어, 게임에서 캐릭터를 바꾸면 연결한 탭으로 한 번 바꿉니다 · 탭 오른쪽 클릭 → 지금 접속한 캐릭터와 연결',
    options: [['off', '끔'], ['on', '켬']].map(([id, label]) => ({ id, label, on: !!cfg.charSync === (id === 'on') })),
  });
  // (as words: the shared menu has no save / open picture - as bar icons they showed as empty buttons, 12-01)
  items.push({ type: 'item', id: 'export', label: '내보내기…', tip: '숙제·캐릭터·기록을 JSON 파일로' });
  items.push({ type: 'item', id: 'import', label: '가져오기…', tip: '내보낸 JSON 파일로 바꿉니다 — 바꾸기 전에 한 번 더 묻습니다' });
  items.push({ type: 'item', id: 'cli-pick', label: '커넥터 위치 지정…', tip: cli.shownPath(cfg.cliPath) ? `지정: ${cli.shownPath(cfg.cliPath)}` : '' });
  if (appMode) items.push({ type: 'item', id: 'minimize', label: '창 최소화' });
  items.push({ type: 'sep' });
  items.push({
    type: 'segment', id: 'show', label: '표시', tip: '숨기면 트레이 아이콘으로 다시 표시합니다',
    options: [['always', '항상'], ['game', '게임 앞'], ['hidden', '숨김']].map(([id, label]) => ({ id, label, on: cfg.show === id })),
  });
  items.push({
    type: 'segment', id: 'nogame', label: '게임 없을 때', tip: '게임 창을 찾지 못할 때 — 숨김: 트레이 아이콘만 · 창: 일반 창으로',
    options: [['hide', '숨김'], ['window', '창']].map(([id, label]) => ({ id, label, on: cfg.noGame === id })),
  });
  items.push(...(toast ? toast.menuItems() : []));
  items.push({ type: 'stepper', id: 'scale', label: '배율', value: cfg.scale, unit: '%', ...SCALE, tip: '목록·메뉴·말풍선 전체 크기' });
  items.push({ type: 'stepper', id: 'text', label: '글자', value: cfg.text, unit: '%', ...TEXT, tip: '목록·툴팁의 글자만' });
  // (each on or off by itself: size and content are different things - both on is the most useful)
  items.push({
    type: 'segment', id: 'lockwhen', label: '잠금 때', tip: '잠긴 동안 — 작게: 배율·글자를 가장 작게 · 짧게: 남은 필수 숙제 몇 개만 · 둘 다 켤 수 있음',
    options: [['small', '작게', cfg.lockSmall], ['short', '짧게', cfg.lockShort]].map(([id, label, on]) => ({ id, label, on: !!on })),
  });
  items.push({
    type: 'segment', id: 'opacity', label: '투명도',
    options: [1, 0.9, 0.8, 0.7, 0.6].map((o) => ({ id: String(o), label: String(Math.round(o * 100)), on: Math.abs((cfg.opacity || 1) - o) < 0.01 })),
  });
  items.push({ type: 'sep' });
  items.push(...(uui ? uui.menuItems() : []));
  items.push({ type: 'sep' });
  items.push({
    type: 'bar', end: { id: 'quit', icon: 'power', text: '종료', label: '종료' },
    buttons: [
      { id: 'notice', icon: 'info', label: '이용 안내 보기' },
      { id: 'reset-pos', icon: 'locate', label: '위치 초기화', tip: '위치 초기화 · 옮기려면 ☰를 끕니다' },
      ...(autostart ? [autostart.button()] : []),
      { id: 'applog', icon: 'log', label: '앱 로그 보기' },
      ...(toast ? toast.barButtons() : []),
    ],
  });
  return items;
}
function menuAct(id, opt) {
  if (id.startsWith('upd-')) return uui ? uui.menuAct(id) : false;
  if (id.startsWith('toast')) return toast ? toast.menuAct(id, opt) : false;
  if (id.startsWith('lock-')) return lock ? lock.menuAct(id, opt) : false;
  switch (id) {
    case 'edit': setEditing(!editing); return false;
    case 'leftonly': saveCfg({ leftOnly: opt === 'left' }); pushView(); return true;
    case 'charsync': setCharSync(opt === 'on'); return true;
    case 'minimize': if (win) win.minimize(); return false;
    // (dock undefined: place() makes the position from align + dx again, as for a new install)
    case 'reset-pos': saveCfg({ ...POS[cfg.align], valign: 'top', dock: undefined, m: undefined, cx: undefined }); toPage(windowState()); place(); return false;
    case 'show': setShow(opt); return opt !== 'hidden';
    case 'nogame': if (NO_GAME.includes(opt)) { saveCfg({ noGame: opt }); if (noGame) noGame.setting(opt); } return true;
    case 'autostart': return autostart ? autostart.set(opt === 'on') : false;
    case 'scale': saveCfg({ scale: stepped(opt, SCALE, cfg.scale) }); place(); return true;
    case 'text': saveCfg({ text: stepped(opt, TEXT, cfg.text) }); toPage(windowState()); return true;
    case 'lockwhen':
      if (opt === 'small') saveCfg({ lockSmall: !cfg.lockSmall });
      else if (opt === 'short') saveCfg({ lockShort: !cfg.lockShort });
      place();
      toPage(windowState());
      return true;
    case 'opacity': setOpacity(Number(opt)); return true;
    case 'notice': consent.ask({ dir: __dirname, iconDir: ASSETS, title: NOTICE_TITLE, mode: 'view', zoom: baseZoom, near: dialogNear }); return false;
    case 'export': exportFile(); return false;
    case 'import': importFile(); return false;
    case 'cli-pick': pickCli(); return false;
    case 'applog': logCard(); return false;
    case 'quit': app.quit(); return false;
    default: return false;
  }
}
function buildMenu() { return ctxLib.toNative(menuItems(), menuAct); }

let ctx = null;
function openMenu(build, act) {
  if (!win || win.isDestroyed()) return;
  tipAnchor = null;
  placeTip();
  if (!ctx) ctx = ctxLib.create();
  const p = screen.getCursorScreenPoint();
  toPage({ type: 'menu', open: true });
  ctx.open({
    anchor: { x: p.x, y: p.y + 6, right: cfg.align !== 'left', top: p.y - 6, up: !appMode && cfg.valign === 'bottom', beside: win.getBounds() }, zoom, build, act,
    onClose: () => toPage({ type: 'menu', open: false }),
  });
}

// a row's right-click (also in 편집 모드, for the selection): 필수 / 관심 / 안 함, and for one row its count
function rowMenuItems(cid, ids) {
  const rows = store.rows(cid).filter((r) => ids.includes(r.id));
  if (!rows.length) return [{ type: 'info', label: '없는 숙제' }];
  const one = rows.length === 1 ? rows[0] : null;
  const items = [{ type: 'title', label: one ? one.name : `${rows.length}개 선택`, ...(one && one.memo ? { tip: one.memo } : {}) }];
  const lv = rows.every((r) => r.level === rows[0].level) ? rows[0].level : null;
  items.push({ type: 'segment', id: 'level', label: '표시', tip: '관심: 흐리게, 남은 수에 안 셈 · 안 함: 숨김 (편집 모드에서는 보임)',
    options: [['must', '필수'], ['want', '관심'], ['skip', '안 함']].map(([id, label]) => ({ id, label, on: lv === id })) });
  if (one && !one.gone) {
    items.push({ type: 'item', id: 'full', label: one.kind === 'count' ? `다 했음 (${one.goal}/${one.goal})` : '다 했음', disabled: one.done });
    items.push({ type: 'item', id: 'zero', label: '안 한 것으로', disabled: one.n === 0 });
  }
  if (one && one.gone) items.push({ type: 'info', label: '더 이상 제공하지 않는 기본 숙제 — 편집 모드에서 뺄 수 있습니다' });
  return items;
}
function rowMenuAct(cid, ids, id, opt) {
  if (id === 'level') { doOp({ op: 'level', char: cid, ids, level: opt }); return true; }
  const r = store.rows(cid).find((x) => x.id === ids[0]);
  if (!r) return false;
  if (id === 'full') doOp({ op: 'set', char: cid, id: r.id, n: r.goal });
  if (id === 'zero') doOp({ op: 'set', char: cid, id: r.id, n: 0 });
  return false;
}

// a tab's right-click (편집 모드): 이름 바꾸기 (the page edits it in place), 앞으로 / 뒤로, 삭제 (asks once more)
function tabMenuItems(cid) {
  const all = store.view().chars;
  const i = all.findIndex((c) => c.id === cid);
  if (i < 0) return [{ type: 'info', label: '없는 캐릭터' }];
  return [
    { type: 'title', label: all[i].name },
    { type: 'item', id: 'rename', label: '이름 바꾸기', tip: '탭을 두 번 클릭해도 됩니다' },
    { type: 'item', id: 'left', label: '앞으로', disabled: i === 0 },
    { type: 'item', id: 'right', label: '뒤로', disabled: i === all.length - 1 },
    { type: 'item', id: 'add', label: '캐릭터 추가', disabled: all.length >= storeLib.CHAR_MAX },
    ...linkItems(cid),
    { type: 'sep' },
    { type: 'item', id: 'delete', label: '캐릭터 삭제', disabled: all.length <= 1, tip: all.length <= 1 ? '마지막 캐릭터는 지울 수 없습니다' : '숙제 목록과 진행 기록이 같이 지워집니다 — 한 번 더 묻습니다' },
  ];
}
function tabMenuAct(cid, id) {
  const all = store.view().chars;
  const i = all.findIndex((c) => c.id === cid);
  if (id === 'rename') setEditing(true, cid);
  else if (id === 'left') doOp({ op: 'char-move', char: cid, to: i - 1 });
  else if (id === 'right') doOp({ op: 'char-move', char: cid, to: i + 1 });
  else if (id === 'add') { const r = doOp({ op: 'char-add' }); if (r && r.ok) setEditing(true, r.id); }
  else if (id === 'delete') askDeleteChar(cid);
  else if (id === 'link') { const now = sync && sync.current(); if (now && links) { links.link(cid, now); pushView(); } }
  else if (id === 'unlink') { if (links) { links.unlink(cid); pushView(); } }
  return false;
}

// ------------------------------------------------------------ 캐릭터 자동 전환 (user 2026-12-01, off unless turned on)
// charsync.js reads the game character (get_my_info: title + server - read only) every ~15 s while on and the game
// window is there; when what it reads changes (and once at the first read), the one tab linked to it is chosen - once:
// a tab the user picks afterwards stays until the character changes again. Quiet when it cannot read (no toast; a log
// line when the state changes - never the title itself: the log keeps no character names).
// ☰ → 커넥터 위치 지정… (user 12-06): where MabinogiMobile_CLI.exe is - the 커넥터 위치 card (shared/clicard.js, user
// 12-07: state line · path box · 🔍 찾기 · 자동 감지); a pick is kept in the settings (cfg.cliPath) and tried right after
// MOBINGI_CLI (shared/findcli.js); 자동 감지 that finds it drops the pick (null). Inside mobingi-addon the host's card.
let cliCard = null;
const connectorCard = () => (cliCard ??= require('./shared/clicard').create({ get: () => cfg.cliPath || null,
  set: (file) => { saveCfg({ cliPath: file || null }); cli.setChosen(() => cfg.cliPath || null); },
  near: () => dialogNear(), zoom: () => baseZoom, title: NAME, log: (level, text) => logLine(level, '캐릭터 자동 전환', '커넥터 위치', text) }));
let picking = false;
async function pickCli() {
  if (picking) return;
  picking = true;
  try {
    // inside mobingi-addon the host's one path and its card; the app's own cliPath unused
    const host = cli.hostCli();
    const r = host ? await host.pick() : await connectorCard().open();
    if (!r || r.picked === false || r.changed === false) return;
    logLine('info', '캐릭터 자동 전환', '커넥터 위치 지정', r.path || '자동 감지');
    if (sync && cfg.charSync) sync.tick();
  } catch (e) {
    logLine('warn', '캐릭터 자동 전환', '커넥터 위치 지정 실패', String((e && e.message) || e));
  } finally {
    picking = false;
  }
}

const SYNC_STATUS = { ok: '읽는 중', notitle: '칭호 없음', off: '커넥터 꺼짐', noexe: 'CLI 없음', blocked: '게임이 잠시 막음', timeout: '응답 없음', bad: '응답 이상', refused: '보내지 않는 명령' };
let sync = null;
function startCharSync() {
  if (sync) return;
  sync = charsyncLib.create({
    on: () => !!cfg.charSync && !!game.found && !!store && !!links,
    run: process.env.HH_FAKE_CLI ? fakeCli(process.env.HH_FAKE_CLI) : undefined,
    interval: process.env.HH_FAKE_CLI && Number(process.env.HH_SYNC_MS) ? Number(process.env.HH_SYNC_MS) : undefined,
    onChange: (id) => {
      const cid = links ? links.target(id, cfg.char) : null;
      if (cid) { saveCfg({ char: cid }); pushView(); }
    },
    onStatus: (st, detail) => logLine(st === 'ok' || st === 'notitle' ? 'info' : 'warn', '캐릭터 자동 전환', SYNC_STATUS[st] || st, st === 'ok' || st === 'notitle' ? '' : detail),
  });
  sync.start();
}
// ------------------------------------------------------------ 비축형 (user 12-15)
// stockread.js counts each 비축형 task's item every 15 s while some tab has one and the game window is there (free reads:
// get_my_info + get_items); the rows redraw after each read. Quiet when it cannot read: the rows show the broken plug and
// why (their tooltips), a log line when the state changes.
const STOCK_STATUS = { ok: '읽는 중', nogame: '게임 없음', off: '커넥터 꺼짐', noexe: 'CLI 없음', timeout: '응답 없음', bad: '응답 이상', refused: '보내지 않는 명령' };
// the items some tab's list asks for (비축형 tasks placed anywhere)
function stockWanted() {
  const out = new Set();
  if (!store) return out;
  for (const list of Object.values(store.data().lists || {})) {
    for (const e of list || []) {
      const t = store.task(e.id);
      if (t && !t.retired && t.kind === 'stock' && t.item) out.add(t.item);
    }
  }
  return out;
}
let stockShown = '';
function startStock() {
  if (stock) return;
  stock = stockreadLib.create({
    file: path.join(app.getPath('userData'), 'stockreads.json'),
    run: process.env.HH_FAKE_CLI ? fakeCli(process.env.HH_FAKE_CLI) : (c) => charsyncLib.runCli(c),
    interval: process.env.HH_FAKE_CLI && Number(process.env.HH_SYNC_MS) ? Number(process.env.HH_SYNC_MS) : undefined,
    wanted: stockWanted, game: () => !!game.found, visible: () => cfg.char || null, links,
    onRead: () => pushView(),
    onStatus: (st, detail) => {
      logLine(st === 'ok' ? 'info' : 'warn', '비축형', STOCK_STATUS[st] || st, st === 'ok' ? '' : detail);
      if (st !== stockShown) { stockShown = st; pushView(); }
    },
  });
  stock.start();
}

// the AI agent channel (user 2026-12-02, docs/agent-channel-design.md): always on - 127.0.0.1 standalone, or registered
// in the mobingi-addon host (shared/agent.js decides). Commands: agent-commands.js, every change through doOp (the
// screen's own path) or, for the deletes the screen confirms with a card, the same store call + a redraw.
let channel = null;
function startAgent() {
  const agentLib = require('./shared/agent');
  channel = agentLib.create({ app: 'homework-helper', name: NAME, version: app.getVersion(), dev: DEV, dir: path.join(app.getPath('appData'), 'mobingi-agent'),
    log: (level, src, msg, detail) => logLine(level, src, msg, detail || ''), applog: appLog(),
    consent: () => (cfg.notice || 0) >= consent.noticeVersion(__dirname),
    show: () => setShow(cfg.show === 'hidden' ? (cfg.showBefore || 'always') : cfg.show), hide: () => setShow('hidden'),
    updates: uui,
    commands: agentCommands.create({ fail: agentLib.fail,
      view: () => store.view(), current: () => cfg.char, store,
      op: (a) => doOp(a),
      remove: (fn) => { const r = fn(); pushView(); return r; },
      select: (id) => { saveCfg({ char: id }); pushView(); },
      charSync: () => ({ on: !!cfg.charSync }), setCharSync }) });
  channel.start();
}

function setCharSync(on) {
  saveCfg({ charSync: !!on });
  if (on && sync) { sync.reset(); sync.tick(); }     // (turned on: the next read picks the tab once)
  pushView();
}
function linkItems(cid) {
  if (!cfg.charSync || !links) return [];
  const now = sync && sync.current();
  const have = links.get(cid);
  const out = [{ type: 'sep' }, {
    type: 'item', id: 'link', label: '지금 접속한 캐릭터와 연결', disabled: !now,
    tip: now ? `칭호 ${charlinksLib.label(now)} — 이 칭호의 캐릭터로 바꾸면 이 탭으로` : '아직 읽지 못함 — 게임의 "MM AI 에이전트 활성화"와 칭호를 확인하세요',
  }];
  if (have) out.push({ type: 'item', id: 'unlink', label: '연결 끊기', tip: `연결: ${charlinksLib.label(have)}` });
  return out;
}
// test only (HH_SYNC_SMOKE): two tabs linked to A / B, the stand-in connector's answer changed step by step; what was
// chosen after each step -> the file, then quit
async function syncSmoke(out) {
  const ms = Number(process.env.HH_SYNC_MS) || 200;
  const wait = (n) => new Promise((r) => setTimeout(r, ms * n));
  const say = (body) => fs.writeFileSync(process.env.HH_FAKE_CLI, JSON.stringify(body));
  const calls = () => { try { return Number(fs.readFileSync(`${process.env.HH_FAKE_CLI}.calls`, 'utf8')) || 0; } catch { return 0; } };
  const tabs = store.view().chars.map((c) => c.id);
  const A = { Title: '시험 칭호 가', RealmName: '시험 서버' };
  const B = { Title: '시험 칭호 나', RealmName: '시험 서버' };
  const r = { tabs };
  try {
    say(A);
    links.link(tabs[1], { title: A.Title, realm: A.RealmName });
    links.link(tabs[0], { title: B.Title, realm: B.RealmName });
    saveCfg({ char: tabs[0] });
    await wait(5);
    r.offCalls = calls();
    r.menu = menuItems().some((i) => i.id === 'charsync');
    r.tabMenuOff = tabMenuItems(tabs[0]).some((i) => i.id === 'link');
    setCharSync(true);
    await wait(3);
    r.onFirst = cfg.char;
    saveCfg({ char: tabs[0] });               // the user looks at the other tab
    pushView();
    const c0 = calls();
    await wait(6);
    r.stay = cfg.char;
    r.stayCalls = calls() - c0;
    say(B);
    saveCfg({ char: tabs[1] });
    await wait(3);
    r.changed = cfg.char;
    say({ exit: 5 });
    saveCfg({ char: tabs[1] });
    await wait(4);
    r.closed = cfg.char;
    const lm = tabMenuItems(tabs[0]);
    r.tabMenuOn = lm.filter((i) => i.id === 'link' || i.id === 'unlink').map((i) => [i.id, !!i.disabled]);
    r.tip = await win.webContents.executeJavaScript("[...document.querySelectorAll('.ctab')].map((t) => (t.tipModel.rows.find((x) => x[0] === '연결') || [])[1] || null)");
    r.exported = JSON.stringify(store.exportData ? store.exportData() : {}).includes('시험 칭호');
    r.linksFile = fs.existsSync(path.join(app.getPath('userData'), 'charlinks.json'));
  } catch (e) {
    r.error = String(e && e.stack || e);
  }
  fs.writeFileSync(out, JSON.stringify(r));
  app.quit();
}
// test only (HH_STOCK_SMOKE): 비축형 in the running app - a task put in the first tab, the stand-in connector's answers
// (one per command), the row as the page draws it after reads; then the connector closed; what was seen -> the file, quit
async function stockSmoke(outFile) {
  const ms = Number(process.env.HH_SYNC_MS) || 200;
  const wait = (n) => new Promise((r) => setTimeout(r, ms * n));
  const answer = (byCommand) => fs.writeFileSync(process.env.HH_FAKE_CLI, JSON.stringify({ byCommand }));
  const calls = () => { try { return Number(fs.readFileSync(`${process.env.HH_FAKE_CLI}.calls`, 'utf8')) || 0; } catch { return 0; } };
  const me = { Title: '시험 칭호 가', RealmName: '시험 서버' };
  const rowJs = "(() => { const r = [...document.querySelectorAll('#list .row')].find((x) => x.querySelector('.nm').textContent === '시험 비축'); return r ? { cnt: r.querySelector('.cnt').textContent, cls: [...r.classList], plug: !!r.querySelector('.cnt .plug'), pic: !!r.querySelector('.gi.item svg') } : null; })()";
  const r = {};
  try {
    const tabs = store.view().chars.map((c) => c.id);
    saveCfg({ char: tabs[0] });
    answer({ get_my_info: me, get_items: [{ DisplayName: '강철괴', Location: 'inventory', Count: 30 }, { DisplayName: '강철괴', Location: 'account_storage', Count: 500 },
      { DisplayName: '철괴', Location: 'inventory', Count: 9 }] });
    r.before = calls();
    await wait(3);
    r.idleCalls = calls() - r.before;                       // no 비축형 yet: nothing read
    doOp({ op: 'task-save', fields: { name: '시험 비축', type: 'goal', kind: 'stock', item: '강철괴', goal: 500 }, place: true, char: tabs[0] });
    await wait(8);
    r.calls = calls();
    r.row = await win.webContents.executeJavaScript(rowJs);
    r.status = stock.status();
    answer({ get_my_info: { exit: 5 }, get_items: { exit: 5 } });
    await wait(8);
    r.lost = await win.webContents.executeJavaScript(rowJs);
    r.lostStatus = stock.status();
    r.file = (() => { try { return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'stockreads.json'), 'utf8')); } catch { return null; } })();
    r.exported = JSON.stringify(store.exportData()).includes('시험 칭호');
  } catch (e) {
    r.error = String((e && e.stack) || e);
  }
  fs.writeFileSync(outFile, JSON.stringify(r));
  app.quit();
}
// tests: the connector's answer from a file (HH_FAKE_CLI) - its body as JSON, or { "exit": 5 } for a closed one; each
// call counted in <file>.calls
function fakeCli(file) {
  return async (command) => {
    if (!charsyncLib.ALLOWED.has(command)) throw Object.assign(new Error(command), { status: 'refused' });
    let n = 0;
    try { n = Number(fs.readFileSync(`${file}.calls`, 'utf8')) || 0; } catch { /* first */ }
    fs.writeFileSync(`${file}.calls`, String(n + 1));
    let j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && j.byCommand) j = j.byCommand[command] ?? {};          // (비축형 tests: one answer per command)
    if (j.exit === 5) throw Object.assign(new Error('exit 5'), { status: 'off' });
    return j;
  };
}
// 캐릭터 삭제: a modal card (user 2026-11-30 - the other overlays' dialog card, confirm-ui.js); 취소 is the default.
// The last tab cannot go (greyed in its menu, store.removeChar refuses too).
let confirmUi = null;
function confirmCard() {
  if (!confirmUi) {
    confirmUi = require('./confirm-ui').create({ zoom: () => baseZoom, near: () => editorCard() || dialogNear(), title: NAME,
      onClose: () => { toPage({ type: 'menu', open: false }); if (editorUi && editorUi.window()) editorUi.window().focus(); } });
  }
  return confirmUi;
}
function deleteModel(cid) {
  const c = store.view().chars.find((x) => x.id === cid);
  if (!c) return null;
  const n = c.rows.length;
  return { title: `${c.name} 삭제`, body: n ? `숙제 ${n}개와 진행 기록이 같이 지워집니다.` : '이 캐릭터 탭이 지워집니다.', yes: '삭제', danger: true };
}
async function askDeleteChar(cid) {
  const m = deleteModel(cid);
  if (!m) return;
  const yes = await askCard(m);
  if (!yes) return;
  const r = store.removeChar(cid);
  if (!r.ok) say(r.why, 'warn');
  pushView();
}

// a catalog task's right-click (편집 모드): 넣기 / 고치기 / 복제 / 지우기 - the app's own: 넣기 and 복제 only
function catMenuItems(cid, tid) {
  const t = store.task(tid);
  if (!t) return [{ type: 'info', label: '없는 숙제' }];
  const placed = store.rows(cid).some((r) => r.id === tid);
  const items = [{ type: 'title', label: t.variant && t.memo ? `${t.name} - ${t.memo}` : t.name, ...(t.memo ? { tip: t.memo } : {}) }];
  items.push({ type: 'item', id: 'place', label: '이 캐릭터에 넣기', disabled: placed, ...(placed ? { tip: '이미 있음' } : {}) });
  if (t.builtin) {
    items.push({ type: 'item', id: 'edit', label: '아이콘·색', tip: '기본 숙제 — 이름·유형·목표는 내 숙제로 복제해서 고칩니다' });
    items.push({ type: 'item', id: 'variant', label: '메모 붙여 복제', tip: '예: 레이드 - 화이트 서큐버스 · 이름·유형·목표는 기본 숙제를 따라감' });
    items.push({ type: 'item', id: 'clone', label: '내 숙제로 복제', tip: '이름·유형·목표까지 고칠 수 있는 내 숙제로' });
    items.push({ type: 'item', id: 'remove', label: '지우기', disabled: true, tip: '기본 숙제' });
  } else {
    items.push({ type: 'item', id: 'edit', label: t.variant ? '메모·아이콘·색' : '고치기', ...(t.variant ? { tip: '메모 변형 — 이름·유형·목표는 기본 숙제를 따라갑니다' } : {}) });
    items.push({ type: 'item', id: 'clone', label: '복제' });
    items.push({ type: 'item', id: 'remove', label: '지우기', tip: '모든 캐릭터의 목록에서도 빠집니다' });
  }
  return items;
}
function catMenuAct(cid, tid, id) {
  if (id === 'place') doOp({ op: 'place', char: cid, id: tid });
  else if (id === 'edit') { setEditing(true); editorUi.send({ type: 'form', id: tid }); }
  else if (id === 'clone') { const r = doOp({ op: 'task-clone', id: tid }); if (r && r.ok) { setEditing(true); editorUi.send({ type: 'form', id: r.id }); } }
  else if (id === 'variant') { setEditing(true); editorUi.send({ type: 'form', variantOf: tid }); }
  else if (id === 'remove') askRemoveTask(tid);
  return false;
}
// 내 숙제 지우기: the confirm card (user 2026-11-30: "한 번 더 묻기" is always the card, never a second menu)
function removeModel(tid) {
  const t = store.task(tid);
  if (!t) return null;
  const n = store.view().chars.filter((c) => c.rows.some((r) => r.id === tid)).length;
  return { title: `'${t.name}' 지우기`, body: n ? `캐릭터 ${n}명의 목록에서도 빠지고 진행 기록이 같이 지워집니다.` : '어느 캐릭터 목록에도 없습니다.', yes: '지우기', danger: true };
}
async function askRemoveTask(tid) {
  const m = removeModel(tid);
  if (!m) return;
  if (!(await askCard(m))) return;
  const r = store.removeTask(tid);
  if (!r.ok) say(r.why, 'warn');
  pushView();
}
// a confirm card over everything; the overlay takes no clicks meanwhile -> true = the action
async function askCard(m) {
  toPage({ type: 'menu', open: true });
  return confirmCard().ask(m);
}

// ------------------------------------------------------- 내보내기 / 가져오기
async function exportFile() {
  const stamp = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const r = await dialog.showSaveDialog(fileParent(), { title: `${NAME} 내보내기`, defaultPath: `숙제도우미-${stamp}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return;
  try {
    fs.writeFileSync(r.filePath, JSON.stringify(store.exportData(), null, 1));
    say('내보냈습니다');
  } catch (e) {
    const l = logLine('error', '내보내기', '파일을 쓰지 못했습니다', String(e.message || e));
    say('내보내지 못했습니다 — 앱 로그', 'warn');
    if (l) notify({ text: '내보내지 못했습니다', level: 'warn', by: NAME, log: l.id });
  }
}
// 가져오기: the file first, then the confirm card says what it replaces with what (the current data is kept as
// homework.json.before-import.bak - store.importData)
async function importFile() {
  const r = await dialog.showOpenDialog(fileParent(), { title: `${NAME} 가져오기`, properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return;
  let raw;
  try { raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch { say('JSON 파일이 아닙니다', 'warn'); return; }
  if (!raw || raw.app !== 'homework-helper' || !Array.isArray(raw.chars)) { say('숙제도우미 내보내기 파일이 아닙니다', 'warn'); return; }
  const now = store.view();
  const mine = (raw.custom || []).length;
  const yes = await askCard({ title: '가져오기', yes: '바꾸기', danger: true,
    body: `지금의 캐릭터 ${now.chars.length}명 · 기록을 이 파일의 캐릭터 ${raw.chars.length}명 · 내 숙제 ${mine}개로 바꿉니다. 지금 것은 homework.json.before-import.bak으로 남습니다.` });
  if (!yes) return;
  const res = store.importData(raw);
  say(res.ok ? `가져왔습니다 · 캐릭터 ${res.chars}` : res.why, res.ok ? 'info' : 'warn');
  pushView();
}

function setShow(v) {
  if (v === 'hidden' && cfg.show !== 'hidden') saveCfg({ showBefore: cfg.show });
  saveCfg({ show: v });
  if (v === 'hidden' && editing) setEditing(false);
  if (v !== 'hidden' && noGame) noGame.reveal();
  updateTray();
  updateVisibility();
}
function trayClick() {
  if (cfg.show === 'hidden') setShow(cfg.showBefore || 'always');
  else if (autoHidden()) setShow(cfg.show);
  else setShow('hidden');
}
function setOpacity(o) {
  saveCfg({ opacity: o });
  if (win && !appMode) win.setOpacity(o);
}

// ------------------------------------------------------------------- window
function createWindow() {
  win = new BrowserWindow({
    width: cfg.width, height, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    hasShadow: false, resizable: false,
    focusable: false,          // never take keyboard focus away from the game (편집 모드 turns it on)
    skipTaskbar: true, alwaysOnTop: true, title: NAME,
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setOpacity(cfg.opacity || 1);
  win.on('closed', () => { win = null; app.quit(); });
  win.on('moved', () => { if (appMode && !isDragging()) { const b = win.getBounds(); saveCfg({ appPos: { x: b.x, y: b.y } }); } });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => {
    win.webContents.setZoomFactor(zoom);
    toPage(windowState());
    toPage({ type: 'mode', app: appMode });
    barsOn = false;
    room = undefined;
    lastProblems = '';
    pushProblems();
    pushView();
    if (uui) uui.pageState();
    // an update waits for this, else it rolls back (a developer's copy takes none: it leaves the file alone)
    if (!DEV) updater.markHealthy(path.join(app.getPath('userData'), 'update-ok.json'), app.getVersion());
    place();
  });
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
  trayUi = trayState.create({ tray, dir: ASSETS, name: NAME });
  updateTray();
  tray.on('click', trayClick);
  tray.on('right-click', () => tray.popUpContextMenu(buildMenu()));
}

ipcMain.on('ui', (_e, action, arg) => {
  if (!win || win.isDestroyed()) return;
  if (action === 'hits') {
    if (hits) hits.setRects(arg);
  } else if (action === 'near') {
    if (hits) hits.setNear(arg);
  } else if (action === 'keep') {
    if (hits) hits.setKeep(arg);
  } else if (action === 'tip') {
    tipAnchor = arg ? arg.rect : null;
    tipReady = false;
    placeTip();
    if (arg && tipWin && !tipWin.isDestroyed()) {
      tipSeq += 1;
      tipWin.webContents.send('feed', { type: 'tip', model: arg.model, seq: tipSeq, text: cfg.text / 100 });
    }
  } else if (action === 'menu') {
    openMenu(menuItems, menuAct);
  } else if (action === 'drag-start') {
    tipAnchor = null;
    placeTip();
    if (dock) dock.start();
  } else if (action === 'drag-end' || action === 'drop') {
    if (dock) dock.end();
  } else if (action === 'height') {
    const h = Math.max(24, Math.ceil(Number(arg) || 0));
    if (h !== height) { height = h; place(); }
  } else if (action === 'expanded') {
    saveCfg({ expanded: !!arg });
  } else if (action === 'char') {
    if (store && store.view().chars.some((c) => c.id === arg)) { saveCfg({ char: arg }); pushView(); }
  } else if (action === 'group') {
    if (GROUPS.includes(arg)) { saveCfg({ group: arg }); pushView(); }
  } else if (action === 'do') {
    doOp(arg);
  } else if (action === 'edit') {
    setEditing(!!arg, arg && arg.rename);
  } else if (action === 'row-menu') {
    if (arg && store) openMenu(() => rowMenuItems(arg.char, arg.ids), (id, opt) => rowMenuAct(arg.char, arg.ids, id, opt));
  } else if (action === 'tab-menu') {
    if (store) openMenu(() => tabMenuItems(arg), (id) => tabMenuAct(arg, id));
  } else if (action === 'cat-menu') {
    if (arg && store) openMenu(() => catMenuItems(arg.char, arg.id), (id) => catMenuAct(arg.char, arg.id, id));
  } else if (action === 'height-drag') {
    if (arg && arg.on) {
      sizing = true;
      tipAnchor = null;
      placeTip();
      const g = !appMode && gameRectDip();
      if (dock) {
        dock.heightStart({
          up: !!g && cfg.valign === 'bottom', zoom, base: Math.round(Number(arg.base) || 0),
          min: Math.max(40, Math.round(Number(arg.min) || 80)), max: g ? dockLib.areaRect(g, cfg, zoom).room : 4000,
          onHeight: (h, done, moved) => {
            if (moved) { cfg.maxH = h; place(); }
            if (done) { sizing = false; if (moved) saveCfg({ maxH: h }); showBars(hits ? hits.isNear() : false); }
          },
        });
      }
    } else if (dock) dock.heightEnd();
    showBars(hits ? hits.isNear() : false);
  } else if (action === 'width-drag') {
    sizing = !!(arg && arg.on);
    widthDrag(!!(arg && arg.on), arg && arg.min, arg && arg.edge);
    showBars(hits ? hits.isNear() : false);
  } else if (action === 'width-reset') {
    saveCfg({ width: DEFAULTS.width });
    place();
    toPage({ type: 'width', width: cfg.width, live: false });
  } else if (action === 'maxh') {
    saveCfg({ maxH: arg == null ? null : Math.max(80, Math.round(Number(arg) || 0)) });
    place();
  } else if (action === 'update-open') {
    if (uui) uui.show();
  }
});

app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => { if (!autostartLib.quiet(argv)) setShow(cfg.show === 'hidden' ? (cfg.showBefore || 'always') : cfg.show); });
  app.whenReady().then(async () => {
    cfg = loadCfg();
    cli.setChosen(() => cfg.cliPath || null);
    uui = makeUpdateUi();
    if (process.env.UPDATE_DEMO) { await uui.demo(process.env.UPDATE_DEMO); app.quit(); return; }
    if (process.env.MOBINGI_UPDATE_SELFTEST) { await uui.selfTest(process.env.MOBINGI_UPDATE_SELFTEST); return; }
    logLine('info', NAME, `시작 · ${app.getVersion()}`);
    const noticeV = consent.noticeVersion(__dirname);
    if (!FAKE_GAME && (cfg.notice || 0) < noticeV) {
      // first run, or this version's notice is newer than the agreed one: ask before anything starts; with the old
      // version kept aside (an update), offer going back instead of quitting
      const guard = app.isPackaged && !DEV && uui.hasPrevious();
      const onShown = () => { if (!DEV) updater.markHealthy(path.join(app.getPath('userData'), 'update-ok.json'), app.getVersion()); };
      const answer = await consent.ask({ dir: __dirname, iconDir: ASSETS, title: NOTICE_TITLE, mode: guard ? 'guard' : 'ask', onShown, zoom: cfg.scale / 100, seen: cfg.notice || 0, near: dialogNear });
      if (answer === 'rollback') { uui.rollback(); return; }
      if (answer !== true) { app.quit(); return; }
      saveCfg({ notice: noticeV, noticeAt: new Date().toISOString() });
    }
    openStore();
    startCharSync();
    startStock();
    if (!FAKE_GAME) startAgent();
    autostart = autostartLib.create({
      name: 'mobingi-homework-helper', installed: () => app.isPackaged, exe: () => process.execPath,
      want: () => cfg.autostart === true, save: (on) => saveCfg({ autostart: on }),
      onFail: (_kind, text) => say(text, 'warn', 10),
      login: { get: (o) => app.getLoginItemSettings(o), set: (o) => app.setLoginItemSettings(o) },
    });
    if (!FAKE_GAME) autostart.sync();
    noGame = makeNoGame(!FAKE_GAME && autostartLib.quiet(process.argv));
    createTray();
    createWindow();
    starting = false;
    createTipWindow();
    lock = lockLib.create({
      win, zoom: () => zoom, ipc: ipcMain, toPage,
      enabled: () => cfg.lock === true, save: (on) => saveCfg({ lock: on }),
      appMode: () => appMode,
      blocked: () => !!(ctx && ctx.isOpen()) || isDragging() || sizing || editing || !!(confirmUi && confirmUi.isOpen()),
      onState: () => { if (cfg.lockSmall || cfg.lockShort) { place(); toPage(windowState()); } },   // 잠금 때 작게 / 짧게 - at once
      opacity: () => cfg.opacity || 1, side: () => (cfg.align === 'left' ? 'left' : 'right'),
    });
    hits = hitpoll.create({
      win, zoom: () => zoom,
      sample: (p) => lock.sample(p), locked: () => lock.locked(),
      hold: () => isDragging() || sizing || appMode,
      onNear: showBars,
      get: () => interactive,
      set: (on) => {
        interactive = on;
        win.setIgnoreMouseEvents(!on);
        if (!on) {
          toPage({ type: 'hover-reset' });
          if (tipAnchor) { tipAnchor = null; placeTip(); }
        }
      },
    });
    toast = toastLib.create({
      title: `${NAME} 알림`, source: NAME,
      settings: () => cfg.toast, save: (p) => saveCfg({ toast: { ...cfg.toast, ...p } }),
      gameRect: gameRectDip, gameVisible, zoom: () => baseZoom, always: false,
      under: raiseDialogs,               // (dialogs > toasts - user 2026-11-30)
      onLog: (id) => logCard(id),
    });
    dock = dockLib.create({
      win, name: FAKE_GAME ? 'homework-helper-test' : 'homework-helper', title: NAME,
      gameRect: gameRectDip, appMode: () => appMode, valign: () => cfg.valign, dock: () => cfg.dock,
      cursor: () => screen.getCursorScreenPoint(),
      onState: (s) => toPage({ type: 'movemode', ...s }),
      onDrop, keys: dragKeys, onCancel: afterCancel, refocus,     // (a release over the game; Esc - user 2026-12-01)
    });
    checkPeriod();
    setInterval(checkPeriod, 15 * 1000);
    if (FAKE_GAME) {
      game = { found: true, rect: FAKE_GAME.split(',').map(Number), minimized: false, front: 'game' };
      place();
      // HH_SYNC_SMOKE=<file> (+ HH_FAKE_CLI, HH_SYNC_MS): 캐릭터 자동 전환 as the app runs it - test/unit/charsync-app.test.js
      if (process.env.HH_SYNC_SMOKE) { syncSmoke(process.env.HH_SYNC_SMOKE); return; }
      // HH_STOCK_SMOKE=<file> (+ HH_FAKE_CLI, HH_SYNC_MS): 비축형 as the app runs it - test/unit/stock-app.test.js
      if (process.env.HH_STOCK_SMOKE) { stockSmoke(process.env.HH_STOCK_SMOKE); return; }
      // HH_SMOKE=<file>: what the start test reads back - the window, the page, the menu - then quit
      if (process.env.HH_SMOKE) {
        setTimeout(async () => {
          const page = await win.webContents.executeJavaScript(
            "({ tabs: document.querySelectorAll('.ctab').length, rows: document.querySelectorAll('#list .row').length, groups: document.querySelectorAll('.gbtn').length, text: document.body.innerText })").catch((e) => ({ error: String(e) }));
          let menu = null;
          try { menu = menuItems().map((i) => i.label || i.type); } catch (e) { menu = String(e); }
          // 숙제 편집: its own card window (the overlay never takes the keyboard), its page drawn, gone when closed
          setEditing(true);
          await new Promise((r) => setTimeout(r, 1500));
          const ew = editorUi && editorUi.window();
          const editorPage = ew ? await ew.webContents.executeJavaScript(
            "({ chips: document.querySelectorAll('.chip[data-id]').length, cats: document.querySelectorAll('#cats .item').length })").catch((e) => ({ error: String(e) })) : null;
          const edit = { open: !!(editorUi && editorUi.isOpen()), overlayFocusable: win.isFocusable(), page: editorPage, bounds: ew ? ew.getBounds() : null };
          setEditing(false);
          edit.closed = !(editorUi && editorUi.isOpen());
          fs.writeFileSync(process.env.HH_SMOKE, JSON.stringify({ bounds: win.getBounds(), visible: win.isVisible(), page, menu, edit,
            data: fs.existsSync(path.join(app.getPath('userData'), 'homework.json')) }));
          app.quit();
        }, 2500);
      }
      return;
    }
    startTracker();
    uui.start();
    setTimeout(() => uui.afterStart(), 4000);      // "x.y.z로 업데이트됨" / "되돌렸습니다" once the toasts are up
    if (app.isPackaged) setTimeout(() => updater.cleanup(path.join(process.resourcesPath, '.update'), app.getVersion()), 90 * 1000);
    setInterval(() => zorder.arrange(raise), 2000);          // (only what is out of place moves - no flicker)
    setInterval(checkMode, 1000);
    setInterval(() => {
      if (!tipAnchor || !win || win.isDestroyed()) return;
      const p = screen.getCursorScreenPoint();
      const b = win.getBounds();
      if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) {
        tipAnchor = null;
        placeTip();
      }
    }, 100);
  });
  app.on('before-quit', () => {
    quitting = true;
    if (channel) channel.stop();
    if (applog) applog.close();
    try { if (tracker.proc) tracker.proc.kill(); } catch { /* gone */ }
  });
  app.on('window-all-closed', () => { if (!starting && !BrowserWindow.getAllWindows().length) app.quit(); });
}
