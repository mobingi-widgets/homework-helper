// 커넥터 위치 지정… (user 12-06) in main.js - read as text (main.js needs Electron): the picked path handed to findcli.js at
// start and after a pick, the 30 s 'not found' forgotten when the game window appears, the ☰ items and words.
'use strict';
const fs = require('fs');
const path = require('path');
const t = require('../lib/check')();

const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main.js'), 'utf8');
const has = (s) => main.includes(s);

t.check('the picked path reaches findcli.js at start and after a pick', (main.match(/cli\.setChosen\(\(\) => cfg\.cliPath \|\| null\)/g) || []).length === 2);
// the 커넥터 위치 card (shared/clicard.js, user 12-07): its set() keeps the pick (null = 자동 감지 found it)
t.check('kept in the settings', has('set: (file) => { saveCfg({ cliPath: file || null }); cli.setChosen(() => cfg.cliPath || null); }') && has("c.cliPath = typeof c.cliPath === 'string'"));
t.check('the card, over the game window', has("require('./shared/clicard').create({ get: () => cfg.cliPath || null,") && has('near: () => dialogNear()'));
t.check('the card stays above the overlays', has('[uui, consent, logUi, editorUi, confirmUi, cliCard]'));
const at = main.indexOf('if (came) cli.forget();');
t.check('the game window appearing forgets a "not found" first', at > 0 && at < main.indexOf('game = obj;', at));
t.check('☰ item, always', has("items.push({ type: 'item', id: 'cli-pick', label: '커넥터 위치 지정…', tip: cli.shownPath(cfg.cliPath) ? `지정: ${cli.shownPath(cfg.cliPath)}` : '' });"));
t.check('inside mobingi-addon: the host\'s card, the app\'s own path unused', has('const r = host ? await host.pick() : await connectorCard().open();'));
t.check('☰ warning line for a connector not found (캐릭터 자동 전환 or 비축형)', has("(stock && stock.status() === 'noexe'))) items.push({ type: 'item', id: 'cli-pick', label: '⚠ AI 커넥터를 찾지 못했습니다', tip: '눌러서 커넥터 위치 지정', warn: true });"));
t.check('the item opens the picker', has("case 'cli-pick': pickCli(); return false;"));
process.exit(t.done() ? 0 : 1);
