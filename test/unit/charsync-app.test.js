// 캐릭터 자동 전환 in the running app (main.js, its own Electron run - offscreen as start.test.js, a stand-in game window,
// a stand-in connector HH_FAKE_CLI: never the real CLI). Two tabs linked to characters A / B (made-up titles):
// - switch off: the connector never called; the tab menu has no 연결 item; ☰ has the switch
// - turned on: the first read (A) -> A's tab, once
// - the user looks at the other tab: 6 more reads of A -> the tab stays
// - the game's character becomes B -> B's tab
// - the connector closed (exit 5): nothing changes
// - the tab menu: 지금 접속한 캐릭터와 연결 (enabled - a character was read) and 연결 끊기; the tab tooltip says 연결: <title>
// - the titles are in charlinks.json on this PC, not in what 내보내기 writes
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT } = require('../lib/env');
const t = require('../lib/check')();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-sync-'));
const out = path.join(dir, 'sync.json');
const fake = path.join(dir, 'cli.json');
fs.writeFileSync(fake, '{}');
const env = { ...process.env, HH_OFFSCREEN: '1', HH_USER_DATA: path.join(dir, 'ud'), HH_GAME_RECT: '100,100,1280,720', HH_SYNC_SMOKE: out, HH_FAKE_CLI: fake, HH_SYNC_MS: '200' };
delete env.ELECTRON_RUN_AS_NODE;
delete env.MOBINGI_CLI;
const r = spawnSync(require(path.join(ROOT, 'node_modules', 'electron')), [ROOT], { env, encoding: 'utf8', timeout: 90000, windowsHide: true });
let s = null;
try { s = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* none */ }
t.check('started, ran the steps, quit by itself', r.status === 0 && !!s && !s.error, `${r.status} ${s && s.error} ${(r.stderr || '').slice(-300)}`);
if (s && !s.error) {
  const [t0, t1] = s.tabs;
  t.check('switch off: 0 calls to the connector, no 연결 item, the switch in ☰', s.offCalls === 0 && !s.tabMenuOff && s.menu, JSON.stringify([s.offCalls, s.tabMenuOff, s.menu]));
  t.check('turned on: the first read (A) -> A\'s tab', s.onFirst === t1);
  t.check('the user looks at the other tab: more reads of A, the tab stays', s.stay === t0 && s.stayCalls >= 3, JSON.stringify([s.stay, s.stayCalls]));
  t.check('the character becomes B -> B\'s tab', s.changed === t0);
  t.check('the connector closed: nothing changes', s.closed === t1);
  t.check('tab menu: 지금 접속한 캐릭터와 연결 (enabled) · 연결 끊기', JSON.stringify(s.tabMenuOn) === '[["link",false],["unlink",false]]', JSON.stringify(s.tabMenuOn));
  t.check('tab tooltips: 연결: <title> · <server>', s.tip[0] === '시험 칭호 나 · 시험 서버' && s.tip[1] === '시험 칭호 가 · 시험 서버', JSON.stringify(s.tip));
  t.check('titles kept in charlinks.json, not in 내보내기', s.linksFile && !s.exported);
}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(t.done() ? 0 : 1);
