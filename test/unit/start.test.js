// The app itself starts (main.js, its own Electron run): offscreen (HH_OFFSCREEN - no window, no tray icon on the screen),
// a settings folder of its own (HH_USER_DATA), a stand-in game window (HH_GAME_RECT - no tracker, no notice). It reads
// back: the window placed and shown (pretend), the page drawn (2 tabs 본캐 / 부캐, 모아보기), the ☰ menu built, 편집 모드 makes the
// window focusable and gives it back -> 숙제 편집 opens as its own card (chips, the catalog) and goes, the overlay never focusable; the data file written.
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT } = require('../lib/env');
const t = require('../lib/check')();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-start-'));
const smoke = path.join(dir, 'smoke.json');
const env = { ...process.env, HH_OFFSCREEN: '1', HH_USER_DATA: path.join(dir, 'ud'), HH_GAME_RECT: '100,100,1280,720', HH_SMOKE: smoke };
delete env.ELECTRON_RUN_AS_NODE;
const r = spawnSync(require(path.join(ROOT, 'node_modules', 'electron')), [ROOT], { env, encoding: 'utf8', timeout: 60000, windowsHide: true });
let s = null;
try { s = JSON.parse(fs.readFileSync(smoke, 'utf8')); } catch { /* none */ }
t.check('started and quit by itself', r.status === 0 && !!s, `${r.status} ${(r.stderr || '').slice(-400)}`);
if (s) {
  t.check('the window: placed on the stand-in game, shown', s.visible && s.bounds.width > 100 && s.bounds.height > 20, JSON.stringify(s.bounds));
  t.check('the page: 2 tabs (본캐 / 부캐), 모아보기 3, no error', s.page && !s.page.error && s.page.tabs === 2 && /본캐/.test(s.page.text) && /부캐/.test(s.page.text) && s.page.groups === 3, JSON.stringify(s.page && (s.page.error || s.page.tabs)));
  t.check('...a new character list is empty: the hint', s.page && s.page.rows === 0 && /숙제 편집/.test(s.page.text));
  t.check('the ☰ menu builds (숙제 편집, 보기, 표시 ..., 개발 버전)', Array.isArray(s.menu) && s.menu.includes('숙제 편집') && s.menu.includes('보기'), JSON.stringify(s.menu));
  t.check('숙제 편집: its own card, drawn (2 chips, the catalog), closed again; the overlay never focusable', s.edit && s.edit.open && s.edit.closed && s.edit.overlayFocusable === false
    && s.edit.page && s.edit.page.chips === 2 && s.edit.page.cats > 10 && s.edit.bounds.width > s.bounds.width, JSON.stringify(s.edit));
  t.check('the data file written', s.data);
}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(t.done() ? 0 : 1);
