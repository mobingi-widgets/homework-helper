// 캐릭터 자동 전환 (user 2026-12-01): charsync.js reads the game character from the connector (get_my_info only - read
// only) and charlinks.js says which tab it is. With a stand-in connector (never the real CLI):
// - off (the switch, or no game window): 0 calls, however long
// - on: the first read picks the linked tab once; the same character read again and again -> nothing (a tab the user
//   picked by hand stays: user 2026-12-01 "일회성"); another character -> its tab, once
// - the connector closed / blocked / odd / no exe: nothing switches, one status line per change, the last character kept
// - two tabs linked to one title: neither is chosen (dup on both); a deleted tab's link is dropped; links kept on disk
// - nothing but get_my_info is sent: a paid command is refused before a process starts
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SRC } = require('../lib/env');
const t = require('../lib/check')();
const syncLib = require(path.join(SRC, 'charsync.js'));
const linksLib = require(path.join(SRC, 'charlinks.js'));

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-charsync-'));
  try {
    // ---------------------------------------------------------------- reading an answer
    const { identityOf } = syncLib;
    t.check('an answer: Title + RealmName as strings', JSON.stringify(identityOf({ Title: '용감한', RealmName: '데이안', Level: 50 })) === '{"title":"용감한","realm":"데이안"}');
    t.check('...or as { DisplayName, Value } objects', identityOf({ Title: { DisplayName: '칭호', Value: '용감한' }, RealmName: { DisplayName: '서버', Value: '데이안' } }).title === '용감한');
    t.check('...no title worn ("" or null) -> null (a character without one: no tab for it)', identityOf({ Title: '', RealmName: '데이안' }) === null
      && identityOf({ Title: null, RealmName: '데이안' }) === null && identityOf({ Title: null, RealmName: null }) === null);
    const st = (b) => { try { identityOf(b); return 'ok'; } catch (e) { return e.status; } };
    t.check('...blocked (the game\'s hourly AI check) / an error / no fields -> not an answer', st({ error: 'blocked', kind: 'continuous_run_limit' }) === 'blocked' && st({ error: 'x' }) === 'bad' && st({ Level: 1 }) === 'bad' && st(null) === 'bad');

    // ------------------------------------------- free reads only: get_my_info, and get_items for 비축형 (12-15)
    t.check('only get_my_info and get_items may be sent', [...syncLib.ALLOWED].join() === 'get_my_info,get_items');
    const refused = await syncLib.runCli('execute_crafting', { exe: path.join(tmp, 'must-not-start.exe') }).then(() => 'sent', (e) => e.status);
    t.check('...a paid command refused before anything starts', refused === 'refused');
    const noexe = await syncLib.runCli('get_my_info', { exe: path.join(tmp, 'no-such-cli.exe'), timeout: 3000 }).then(() => 'ok', (e) => e.status);
    t.check('...no CLI -> noexe (quiet)', noexe === 'noexe', noexe);
    // where the exe is: findcli.js (findcli.test.js); here that a read asks it and a missing one says where it looked
    const looked = await syncLib.runCli('get_my_info', { locate: async () => path.join(tmp, 'no-such-cli.exe'), searched: () => '찾아본 곳: 레지스트리 없음 · PATH', timeout: 3000 })
      .then(() => null, (e) => e);
    t.check('...the exe from findcli; a missing one: noexe with where it looked', looked?.status === 'noexe'
      && looked.message === 'MabinogiMobile_CLI.exe를 찾지 못함 · 찾아본 곳: 레지스트리 없음 · PATH', looked?.message);

    // ---------------------------------------------------------------- the tabs
    const file = path.join(tmp, 'charlinks.json');
    let L = linksLib.create({ file });
    const A = { title: '용감한', realm: '데이안' };
    const B = { title: '수줍은', realm: '데이안' };
    L.link('t1', A);
    L.link('t2', B);
    t.check('links kept on this PC (its own file) and read back', linksLib.create({ file }).get('t1').title === '용감한' && JSON.parse(fs.readFileSync(file, 'utf8')).v === 1);

    // a host's glue as main.js has it: onChange -> links.target(id, chosen) -> choose it
    let answer = { Title: A.title, RealmName: A.realm };
    let on = false;
    let chosen = 't3';
    const statuses = [];
    let calls = 0;
    const s = syncLib.create({
      on: () => on,
      run: async (c) => { calls += 1; if (answer instanceof Error) throw answer; return answer; },
      onChange: (id) => { const cid = L.target(id, chosen); if (cid) chosen = cid; },
      onStatus: (x) => statuses.push(x),
      setTimer: () => 1, clearTimer: () => {},          // (ticks by hand)
    });
    s.start();
    for (let i = 0; i < 5; i += 1) await s.tick();
    t.check('switch off: 0 calls to the connector, however many rounds', calls === 0 && s.calls() === 0);
    on = true;
    await s.tick();
    t.check('on: the first read -> the tab linked to that character, once', chosen === 't1' && calls === 1, chosen);
    chosen = 't2';                                           // the user looks at another character's tab
    for (let i = 0; i < 6; i += 1) await s.tick();
    t.check('...viewing another tab while it keeps polling (6 reads of the same character) -> the tab stays', chosen === 't2' && calls === 7);
    answer = { Title: B.title, RealmName: B.realm };
    chosen = 't1';
    await s.tick();
    t.check('...the character changes in the game -> its tab, once', chosen === 't2');
    chosen = 't3';
    await s.tick();
    await s.tick();
    t.check('...and not again for the same one', chosen === 't3');

    // quiet when it cannot read
    const before = statuses.length;
    answer = Object.assign(new Error('exit 5'), { status: 'off' });
    for (let i = 0; i < 4; i += 1) await s.tick();
    answer = { error: 'blocked', kind: 'continuous_run_limit' };
    await s.tick();
    t.check('the connector closed (4 rounds), then blocked: nothing switched, one status line per change', chosen === 't3' && statuses.slice(before).join() === 'off,blocked', statuses.join());
    answer = { Title: B.title, RealmName: B.realm };
    await s.tick();
    t.check('...back, the same character as before: no switch (the last read kept), status ok again', chosen === 't3' && statuses[statuses.length - 1] === 'ok');
    answer = { Title: '', RealmName: '데이안' };
    await s.tick();
    t.check('...a character without a title: nothing chosen', chosen === 't3' && s.current() === null);
    answer = { Title: A.title, RealmName: A.realm };
    await s.tick();
    t.check('...then A again: its tab', chosen === 't1');
    chosen = 't3';
    s.reset();                                               // (turned off and on again)
    await s.tick();
    t.check('turned on again: the next read picks once more', chosen === 't1');

    // two tabs, one title
    L.link('t3', A);
    chosen = 't2';
    answer = { Title: B.title, RealmName: B.realm };
    await s.tick();
    answer = { Title: A.title, RealmName: A.realm };
    await s.tick();
    const v = L.view();
    t.check('two tabs linked to one title: neither chosen, both marked dup (the other one not)', chosen === 't2' && v.t1.dup && v.t3.dup && !v.t2.dup && v.t1.label === '용감한 · 데이안', JSON.stringify(v));
    L.prune(['t1', 't2']);
    t.check('a deleted tab\'s link dropped (and the dup with it)', !L.get('t3') && !L.view().t1.dup && linksLib.create({ file }).get('t3') === null);
    L.unlink('t2');
    t.check('unlink', !L.get('t2') && !linksLib.create({ file }).get('t2'));
    fs.writeFileSync(file, '{ not json');
    L = linksLib.create({ file });
    t.check('a broken links file: none (no crash)', JSON.stringify(L.view()) === '{}');
    s.stop();
  } catch (e) {
    t.fail('exception', e);
  }
  // the mobingi-addon host's game broker may answer get_my_info from a 5 s cache once the app says so: the sync needs
  // no fresh read (a character chosen a few seconds late is fine) - docs/game-broker-design.md
  t.check('package.json declares the game broker cache (mobingi.gameCache 1)', require('../../package.json').mobingi?.gameCache === 1);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(t.done() ? 0 : 1);
})();
