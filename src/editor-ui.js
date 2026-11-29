// editor-ui.js - 숙제 편집, a card window (user 2026-11-30: a modal, characters left <-> tasks right, "기존 대화 카드와
// 같게" - the parts of the 베타 받기 / 삭제 cards: shared/cardwin.js for the card and its shadow margin passing the
// mouse, shared/update.css for the look). Wider than the overlay, a fixed height (its lists scroll), over the game a
// little down, clear of the overlays, kept above them. It takes the keyboard while it is up (the overlay never does)
// and gives it back when closed. Its page sends what changed at once (main.js applies it, the view comes back) -
// nothing to save, so closing is only closing.
'use strict';
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const cardwin = require('./shared/cardwin');
const { clearOf } = require('./shared/dock');

const W = 700;
const H = 560;

// create({ zoom, near, avoid, title, onAct(action, arg) (the page's asks), onClose() })
function create(o) {
  let win = null;
  let through = null;
  let last = null;            // the last view (a reload gets it again)

  function size() {
    const z = o.zoom();
    const g = o.near() || screen.getPrimaryDisplay().workArea;
    const a = screen.getDisplayMatching(g).workArea;
    const w = Math.min(Math.round(W * z), a.width - 20);
    const h = Math.min(Math.round(H * z), Math.round(Math.max(320 * z, g.height * 0.86)), a.height - 20);
    return { z, g, a, w, h };
  }
  function place() {
    if (!win || win.isDestroyed()) return;
    const { z, g, a, w, h } = size();
    if (Math.abs(win.webContents.getZoomFactor() - z) > 0.001) win.webContents.setZoomFactor(z);
    const want = { x: Math.round(Math.max(a.x + 10, Math.min(g.x + (g.width - w) / 2, a.x + a.width - w - 10))),
      y: Math.round(Math.max(a.y + 10, Math.min(g.y + Math.max(10, (g.height - h) / 4), a.y + a.height - h - 10))), width: w, height: h };
    win.setBounds(cardwin.toWindow(clearOf(want, o.avoid ? o.avoid() : [], a), z));
  }
  ipcMain.on('editor-ui', (e, action, arg) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
    if (action === 'hold') { if (through) through.hold(arg); return; }
    if (action === 'done') { close(); return; }
    o.onAct(action, arg);
  });
  function send(m) {
    if (m.type === 'view') last = m;
    if (win && !win.isDestroyed() && !win.webContents.isLoading()) win.webContents.send('editor', m);
  }
  function open(first) {
    if (win && !win.isDestroyed()) { win.focus(); if (first) send(first); return; }
    const { z, w, h } = size();
    const b = cardwin.toWindow({ x: 0, y: 0, width: w, height: h }, z);
    win = new BrowserWindow({
      width: b.width, height: b.height, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, title: `${o.title} 숙제 편집`,
      webPreferences: { preload: path.join(__dirname, 'editor-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const mine = win;
    win.setAlwaysOnTop(true, 'screen-saver');
    through = cardwin.clickThrough(win, { zoom: o.zoom });
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.loadFile(path.join(__dirname, 'editor.html'));
    win.webContents.on('did-finish-load', () => {
      if (mine.isDestroyed()) return;
      if (first) last = first;
      if (last) mine.webContents.send('editor', last);
      place();
      mine.show();
      mine.focus();
    });
    win.on('closed', () => {
      if (win === mine) { win = null; through = null; }
      o.onClose();
    });
  }
  function close() { if (win && !win.isDestroyed()) win.destroy(); }

  return { open, close, send, place, window: () => win, isOpen: () => !!(win && !win.isDestroyed()),
    keepTop: () => { if (win && !win.isDestroyed()) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); return true; } return false; } };
}

module.exports = { create, W, H };
