// 커넥터를 찾지 못할 때 (user 12-06): main.js's own menuItems (pulled out with extract.js) with stand-ins - 캐릭터 자동 전환
// on and the connector not found: the ⚠ line first (warn, opens the picker), the item always ("지정: <경로>" as its tip);
// off or found: no ⚠ line. Drawn offscreen (ctxmenu.shot).
// Pictures: <MOBINGI_TEST_OUT>/connector/*.png
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { SRC, out: OUTDIR } = require('../lib/env');
const { load } = require('../lib/extract');
const t = require('../lib/check')();
const out = OUTDIR('connector');

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const storeLib = require(path.join(SRC, 'store.js'));
    const ctx = require(path.join(SRC, 'shared', 'ctxmenu.js'));
    const picked = 'D:\\Games\\MabinogiMobile\\MabinogiMobile_CLI.exe';
    const cfg = { charSync: true, cliPath: picked, leftOnly: false, show: 'always', noGame: 'hide', scale: 100, text: 100, opacity: 1 };
    let status = 'noexe';
    const { api } = load(path.join(SRC, 'main.js'), ['NAME', 'SCALE', 'TEXT', 'inText', 'problems', 'menuItems'], {
      storeLib, cfg, cli: require(path.join(SRC, 'shared', 'findcli.js')), sync: { status: () => status }, stock: null, lock: null, editing: false, appMode: false, toast: null, uui: null, autostart: null,
      tracker: { dead: false }, store: { readOnly: () => null } });
    const items = api.menuItems();
    t.check('the ⚠ line first, red, opens the picker', items[0].id === 'cli-pick' && items[0].warn === true &&
      items[0].label === '⚠ AI 커넥터를 찾지 못했습니다' && items[0].tip === '눌러서 커넥터 위치 지정', JSON.stringify(items[0]));
    const item = items.find((x) => x.id === 'cli-pick' && x.label === '커넥터 위치 지정…');
    t.check('the item, with "지정: <경로>"', !!item && item.tip === `지정: ${picked}`);
    fs.writeFileSync(path.join(out, 'menu-noexe.png'), await ctx.shot({ items, zoom: 1 }));
    status = 'ok';
    cfg.cliPath = null;
    const found = api.menuItems();
    t.check('found: no ⚠ line; the item stays, no tip', found[0].id !== 'cli-pick' && found.some((x) => x.id === 'cli-pick' && x.tip === ''));
    status = 'noexe';
    cfg.charSync = false;
    t.check('캐릭터 자동 전환 off: no ⚠ line', api.menuItems()[0].id !== 'cli-pick');
  } catch (e) {
    t.fail('connector page', e);
  }
  app.exit(t.done() ? 0 : 1);
});
