// picker-ui.js - 아이템 선택 for a 비축형 task (user 12-15: 극악무도한 자동화's item picker as it is - item-picker.html /
// .js / .css, item-icons.js and catalog.json are copies of that app's). A modal card over 숙제 편집 (shared/cardwin.js:
// the card and its shadow margin passing the mouse), in that card's middle (shared/place.js). Its page speaks the RA
// picker's words (window.widget.scenario('pick-item' | 'cancel'), onFeed 'scenario-init') - picker-preload.js.
'use strict';
const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const cardwin = require('./shared/cardwin');
const placeLib = require('./shared/place');

const W = 500;
const H = 520;
let catalog = null;
// catalog.json -> { items: [[name, methods, type, grade, equip]], grades }
function items() {
  if (!catalog) {
    try {
      const c = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'catalog.json'), 'utf8'));
      catalog = { items: Array.isArray(c.items) ? c.items : [], grades: Array.isArray(c.grades) ? c.grades : [] };
    } catch { catalog = { items: [], grades: [] }; }
  }
  return catalog;
}
// an item's type in the catalog (item-icons.js draws by name + type), or ''
let types = null;
const typeOf = (name) => ((types ??= new Map(items().items.map((r) => [r[0], r[2]]))).get(name) || '');
// a name the stock read can count: in the catalog and not equipment (get_items does not list equipment)
const countable = (name) => items().items.some((r) => r[0] === name && r[4] !== 1);

// create({ zoom(), onPick(name) })
function create(o) {
  let win = null;
  ipcMain.on('item-picker', (e, action, input) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
    if (action === 'cancel') win.close();
    if (action === 'pick-item' && input && typeof input.name === 'string' && countable(input.name)) {
      const name = input.name;
      win.close();
      o.onPick(name);
    }
  });
  function open(parent, selected) {
    if (win && !win.isDestroyed()) { win.focus(); return; }
    const { l, r, t, b } = cardwin.MARGIN;
    const layout = () => {
      const anchor = cardwin.toCard(parent.getBounds(), parent.webContents.getZoomFactor());
      const area = placeLib.areaOf(anchor);
      const zoom = Math.min(o.zoom(), area.width / (W + l + r), area.height / (H + t + b));
      const card = placeLib.center(W * zoom, H * zoom, anchor, { pad: Math.ceil(Math.max(l, r, t, b) * zoom) });
      return { zoom, bounds: cardwin.toWindow(card, zoom) };
    };
    const mine = new BrowserWindow({ ...layout().bounds, title: '아이템 선택', parent, modal: true, show: false,
      frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
      webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    win = mine;
    cardwin.clickThrough(mine, { zoom: () => mine.webContents.getZoomFactor() });
    mine.setAlwaysOnTop(true, 'screen-saver');
    mine.webContents.on('will-navigate', (e) => e.preventDefault());
    mine.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mine.on('closed', () => { if (win === mine) win = null; });
    mine.loadFile(path.join(__dirname, 'item-picker.html')).then(() => {
      if (mine.isDestroyed()) return;
      const { zoom, bounds } = layout();
      mine.webContents.setZoomFactor(zoom);
      mine.setBounds(bounds);
      mine.webContents.send('item-picker-feed', { type: 'scenario-init', ...items(), mode: 'stockpile', selected: typeof selected === 'string' ? selected : null });
      mine.show();
      mine.moveTop();
    }).catch(() => { if (!mine.isDestroyed()) mine.destroy(); });
  }
  return { open, close: () => { if (win && !win.isDestroyed()) win.close(); }, window: () => win, isOpen: () => !!(win && !win.isDestroyed()) };
}

module.exports = { create, items, countable, typeOf, W, H };
