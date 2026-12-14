// 비축형 in the running app (main.js, its own Electron run - offscreen as start.test.js, a stand-in game window, a
// stand-in connector HH_FAKE_CLI with one answer per command: never the real CLI). Made-up title only.
// - no 비축형 anywhere: the connector is not called
// - a 비축형 task put in the first tab: read at once and every interval; the row shows the count (인벤토리 30 + 계정 500 =
//   530 of 500: 만족) with the item's picture
// - the connector closed: the broken plug in the count's place
// - stockreads.json keeps only the item asked for; the title is not in 내보내기
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT } = require('../lib/env');
const t = require('../lib/check')();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-stockapp-'));
const out = path.join(dir, 'stock.json');
const fake = path.join(dir, 'cli.json');
fs.writeFileSync(fake, '{}');
const env = { ...process.env, HH_OFFSCREEN: '1', HH_USER_DATA: path.join(dir, 'ud'), HH_GAME_RECT: '100,100,1280,720', HH_STOCK_SMOKE: out, HH_FAKE_CLI: fake, HH_SYNC_MS: '200' };
delete env.ELECTRON_RUN_AS_NODE;
delete env.MOBINGI_CLI;
const r = spawnSync(require(path.join(ROOT, 'node_modules', 'electron')), [ROOT], { env, encoding: 'utf8', timeout: 90000, windowsHide: true });
let s = null;
try { s = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* none */ }
t.check('started, ran the steps, quit by itself', r.status === 0 && !!s && !s.error, `${r.status} ${s && s.error} ${(r.stderr || '').slice(-300)}`);
if (s && !s.error) {
  t.check('no 비축형 anywhere: the connector not called', s.idleCalls === 0, String(s.idleCalls));
  t.check('a 비축형 put in: read (get_my_info, get_items, get_my_info a round), more than once', s.calls - s.before >= 6, String(s.calls - s.before));
  t.check('the row: 530/500, 만족, the item\'s picture', s.row && s.row.cnt === '530/500' && s.row.cls.includes('ok') && s.row.pic && s.status === 'ok', JSON.stringify([s.row, s.status]));
  t.check('the connector closed: the broken plug, "/500"', s.lost && s.lost.plug && s.lost.cnt === '/500' && s.lostStatus === 'off', JSON.stringify([s.lost, s.lostStatus]));
  t.check('stockreads.json: only the item asked for (강철괴), the tab in view written', s.file && Object.keys(s.file.account.items).join() === '강철괴'
    && Object.values(s.file.tabs).length === 1 && Object.values(s.file.tabs)[0].items.강철괴.inventory === 30, JSON.stringify(s.file));
  t.check('the title is not in 내보내기', !s.exported);
}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(t.done() ? 0 : 1);
