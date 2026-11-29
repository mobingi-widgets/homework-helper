// The event badges' words, three ways side by side, for the user to pick (11-30: "한번 글자로 구분해 보시죠") - the real
// overlay page offscreen, one list with every type (일간 · 주간 · 이벤트(주간) · 이벤트 · 목표), the badges' text (and for
// C the badge width) swapped in the page only. The app keeps its own text until the user picks.
//   A: 이벤트(주간) "이주" / 이벤트 "이벤"
//   B: 이벤트(주간) "주" (pink) / 이벤트 "이벤" - the colour says the kind, the word the reset
//   C: 이벤트(주간) "이벤주" / 이벤트 "이벤" - three letters: every badge wider
// Pictures: <MOBINGI_TEST_OUT>/badges/app.png (what the app draws: 주벤 - the user's pick), A.png, B.png, C.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, SRC, out: OUTDIR } = require('../lib/env');
const t = require('../lib/check')();
const out = OUTDIR('badges');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const storeLib = require(path.join(SRC, 'store.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-badges-'));
    const store = storeLib.create({ file: path.join(dir, 'homework.json'), presets: path.join(SRC, 'presets.json') });
    store.load();
    const icons = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', 'game', 'index.json'), 'utf8')).icons;
    const P = Object.fromEntries(store.catalog().map((x) => [x.name, x.id]));
    const A = store.view().chars[0].id;
    for (const n of ['일일 미션 보상', '던전', '주간 미션 보상', '레이드', '필드 보스', '이벤트 출석', '이벤트 주간 미션', '이벤트 교환', '목표']) store.place(A, P[n]);
    store.toggle(A, P['일일 미션 보상']);
    const win = new BrowserWindow({ width: 300, height: 330, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'preload.js'), contextIsolation: true, sandbox: false } });
    await win.loadFile(path.join(SRC, 'index.html'));
    const feed = (d) => win.webContents.send('feed', d);
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 300, defWidth: 300, valign: 'top' });
    feed({ type: 'mode', app: false });
    feed({ type: 'view', ...store.view(), char: A, leftOnly: false, group: 'all', editing: false, icons });
    await wait(400);
    const js = (c) => win.webContents.executeJavaScript(c);
    // the app's own (the user's pick, 11-30: 이벤트(주간) "주벤", 이벤트 "이벤", both pink) - as drawn, nothing swapped
    const own = await js("({ ew: [...document.querySelectorAll('.ty.t-event-weekly')].map((e) => e.textContent), ev: [...document.querySelectorAll('.ty.t-event')].map((e) => e.textContent), fit: [...document.querySelectorAll('.ty')].every((e) => e.scrollWidth <= e.clientWidth + 1) })");
    t.check('the app: 이벤트(주간) "주벤", 이벤트 "이벤", every badge\'s word fits', own.ew.length === 2 && own.ew.every((x) => x === '주벤') && own.ev.every((x) => x === '이벤') && own.fit, JSON.stringify(own));
    fs.writeFileSync(path.join(out, 'app.png'), (await win.webContents.capturePage()).toPNG());
    const OPTS = { A: ['이주', '이벤', null], B: ['주', '이벤', null], C: ['이벤주', '이벤', 34] };
    for (const [k, [ew, ev, width]] of Object.entries(OPTS)) {
      const got = await js(`(() => {
        for (const e of document.querySelectorAll('.ty.t-event-weekly')) e.textContent = ${JSON.stringify(ew)};
        for (const e of document.querySelectorAll('.ty.t-event')) e.textContent = ${JSON.stringify(ev)};
        let s = document.getElementById('opt-style');
        if (!s) { s = document.createElement('style'); s.id = 'opt-style'; document.head.append(s); }
        s.textContent = ${width ? `'.row .ty { width: calc(var(--text) * ${width}px); }'` : "''"};
        const fit = [...document.querySelectorAll('.ty')].every((e) => e.scrollWidth <= e.clientWidth + 1);
        return { ew: [...document.querySelectorAll('.ty.t-event-weekly')].map((e) => e.textContent), fit };
      })()`);
      await wait(200);
      t.check(`${k}: 이벤트(주간) reads "${ew}", every badge's word fits its badge`, got.ew.length === 2 && got.ew.every((x) => x === ew) && got.fit, JSON.stringify(got));
      fs.writeFileSync(path.join(out, `${k}.png`), (await win.webContents.capturePage()).toPNG());
    }
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
