// The layers (user 2026-11-30): dialogs > toasts > the overlay - a 확인 card had gone under a toast. main.js raise() /
// raiseDialogs() pulled out (extract.js) with stand-in windows that record their moveTop: the overlay first, then its
// tooltip and a toast, then every dialog that is up (update window, notice, 앱 로그, 숙제 편집, the confirm card last);
// a toast coming up puts the dialogs back over it (shared/toast-ui.js under -> raiseDialogs).
'use strict';
const fs = require('fs');
const path = require('path');
const { SRC, SHARED } = require('../lib/env');
const { load } = require('../lib/extract');
const t = require('../lib/check')();

const order = [];
const win = (name, visible = true) => ({ name, visible, isDestroyed: () => false, isVisible() { return this.visible; }, setAlwaysOnTop() {}, moveTop() { order.push(name); } });
const dialog = (name) => { const d = { up: false, keepTop() { if (!d.up) return false; order.push(name); return true; } }; return d; };
const ovl = win('overlay');
const tip = win('tooltip', false);
const toastWin = win('toast', false);
const D = { uui: dialog('update'), consent: dialog('notice'), logUi: dialog('app log'), editorUi: dialog('숙제 편집'), confirmUi: dialog('confirm'), cliCard: dialog('커넥터 위치') };
const st = { ctx: false };
const { api } = load(path.join(SRC, 'main.js'), ['raise', 'raiseDialogs'], {
  win: ovl, appMode: false, ctx: { isOpen: () => st.ctx }, tipWin: tip, toast: { window: () => toastWin }, ...D,
});
const run = () => { order.length = 0; api.raise(); return JSON.stringify(order); };

t.check('nothing else up: the overlay only', run() === '["overlay"]', run());
tip.visible = true; toastWin.visible = true;
t.check('a tooltip and a toast: above the overlay', run() === '["overlay","tooltip","toast"]', run());
D.confirmUi.up = true;
t.check('a confirm card up with a toast showing: the card last (above the toast)', run() === '["overlay","tooltip","toast","confirm"]', run());
D.editorUi.up = true;
t.check('숙제 편집 and its confirm card: the card above 숙제 편집, both above the toast', run() === '["overlay","tooltip","toast","숙제 편집","confirm"]', run());
D.uui.up = true; D.consent.up = true; D.logUi.up = true;
t.check('every dialog up: all after the toast', run() === '["overlay","tooltip","toast","update","notice","app log","숙제 편집","confirm"]', run());
st.ctx = true;
t.check('the ☰ menu open: nothing moves (it stays on top)', run() === '[]', run());
st.ctx = false;
// a toast that comes up by itself: toast-ui moves it to the top, then calls under -> the dialogs again
order.length = 0;
api.raiseDialogs();
t.check('raiseDialogs (toast-ui under): only the dialogs, in their order', JSON.stringify(order) === '["update","notice","app log","숙제 편집","confirm"]', JSON.stringify(order));
const mainSrc = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
t.check('main.js gives the toasts under: raiseDialogs', /under: raiseDialogs/.test(mainSrc));
const toastSrc = fs.readFileSync(path.join(SHARED, 'toast-ui.js'), 'utf8');
t.check('shared toast-ui.js calls under right after its moveTop', /moveTop\(\);?[\s\S]{0,80}o\.under/.test(toastSrc));
process.exit(t.done() ? 0 : 1);
