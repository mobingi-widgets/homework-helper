// 이용 안내 2판 (user 2026-12-01: 캐릭터 자동 전환 - the connector read; 편집 모드 -> 숙제 편집) offscreen, with its real
// preload (shared notice-preload.js) and the shared notice.css / notice.js:
// - the edition consent.js reads is 2, and an agreement to 1 is asked again at start (main.js: cfg.notice < this edition)
// - first agreement: the whole text, no marks, the ask buttons
// - agreed to 1 (the 1.0.0 users): 바뀜 on what changed - the 게임 summary row, the keyboard line, the new section's
//   four items, the charlinks.json line - the checkbox narrows to them; the same two buttons (the agreement is to
//   all of it)
// - the words the user approved are there (MM AI 에이전트 활성화 · 그 기능을 쓰는 것으로 봅니다 · 숙제 편집 창),
//   "편집 모드" is not; drawn inside the window, no console error (the inline style's CSP hash still matches)
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { SRC, SHARED, out: OUTDIR } = require('../lib/env');
const t = require('../lib/check')();
const out = OUTDIR('notice');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const STATE = `(() => {
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const main = document.querySelector('main');
  const box = document.querySelector('.diff-toggle input');
  const items = [...main.querySelectorAll('li, .summary > div')];
  return {
    ver: (document.querySelector('footer .ver') || {}).textContent || '',
    buttons: [...document.querySelectorAll('#buttons button')].map((b) => b.textContent),
    box: vis(box), checked: !!(box && box.checked),
    marks: [...document.querySelectorAll('.changed-mark')].filter(vis).length,
    items: items.length, shown: items.filter(vis).length,
    h2: [...main.querySelectorAll('h2')].filter(vis).map((e) => e.textContent),
    sideways: document.documentElement.scrollWidth > innerWidth + 1 || main.scrollWidth > main.clientWidth + 1,
    text: document.body.innerText,
  };
})()`;

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  ipcMain.on('notice', () => {});
  const open = async (query) => {
    const w = new BrowserWindow({ width: 560, height: 760, show: false,
      webPreferences: { offscreen: true, preload: path.join(SHARED, 'notice-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    const errors = [];
    w.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    // (laid out as consent.js shows it: src/notice.html beside the shared notice.css / notice.js - a copy in a temp folder)
    const d = fs.mkdtempSync(path.join(require('os').tmpdir(), 'notice-page-'));
    fs.copyFileSync(path.join(SRC, 'notice.html'), path.join(d, 'notice.html'));
    for (const f of ['notice.css', 'notice.js']) fs.copyFileSync(path.join(SHARED, f), path.join(d, f));
    await w.loadFile(path.join(d, 'notice.html'), { query });
    await w.webContents.executeJavaScript('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))');
    const st = () => w.webContents.executeJavaScript(STATE);
    const shot = async (name) => fs.writeFileSync(path.join(out, name), (await w.webContents.capturePage()).toPNG());
    return { w, errors, st, shot, d };
  };
  try {
    const consent = require(path.join(SHARED, 'consent.js'));
    t.check('this edition: consent.noticeVersion = 4', consent.noticeVersion(SRC) === 4);
    t.check('an agreement to 1 is asked again at start (main.js: cfg.notice < this edition)', /\(cfg\.notice \|\| 0\) < noticeV/.test(fs.readFileSync(path.join(SRC, 'main.js'), 'utf8')));

    let p = await open({ mode: 'ask' });
    let s = await p.st();
    t.check('first agreement: the whole text, no checkbox, no marks, the ask buttons', !s.box && s.marks === 0 && s.shown === s.items
      && JSON.stringify(s.buttons) === '["동의하지 않음 (종료)","동의하고 시작"]', JSON.stringify(s.buttons));
    t.check('the footer says 4판', s.ver.includes('4판'), s.ver);
    t.check('the approved words: 캐릭터 자동 전환 section, MM AI 에이전트 활성화, "그 기능을 쓰는 것으로 봅니다", 숙제 편집 창; no 편집 모드',
      s.h2.includes('캐릭터 자동 전환 (처음엔 꺼짐)') && s.text.includes('MM AI 에이전트 활성화') && s.text.includes('그 기능을 쓰는 것으로 봅니다')
      && s.text.includes('숙제 편집 창이 열려 있을 때만') && !s.text.includes('편집 모드') && s.text.includes('charlinks.json') && s.text.includes('게임에 명령을 보내지 않'));
    t.check('drawn inside the window, no console error (CSP included)', !s.sideways && p.errors.length === 0, p.errors.join(' | '));
    await p.shot('first.png');
    p.w.destroy();

    p = await open({ mode: 'ask', seen: '1' });
    s = await p.st();
    t.check('agreed to 1: 바뀜 on the 15 changed items (2판 6 + 3판 에이전트 창구 3 + 4판 비축형 6), the checkbox', s.box && s.marks === 15, JSON.stringify([s.box, s.marks]));
    t.check('...the same two buttons (the agreement is to all of it)', JSON.stringify(s.buttons) === '["동의하지 않음 (종료)","동의하고 시작"]');
    await p.shot('since-1.png');
    await p.w.webContents.executeJavaScript("document.querySelector('.diff-toggle input').click()");
    await wait(50);
    s = await p.st();
    t.check('...달라진 점만: the new section and the changed rows only', s.checked && s.shown < s.items && s.h2.includes('캐릭터 자동 전환 (처음엔 꺼짐)') && !s.h2.includes('접속과 업데이트'), JSON.stringify([s.shown, s.items, s.h2]));
    t.check('...no console error', p.errors.length === 0, p.errors.join(' | '));
    await p.shot('since-1-only.png');
    p.w.destroy();

    // 4판 (user 12-15): 비축형 reads get_items - asked again of who agreed to 3
    p = await open({ mode: 'ask', seen: '3' });
    s = await p.st();
    t.check('agreed to 3: 바뀜 on the 6 비축형 items (the summary card: 게임 · 이 PC too), the section and its words', s.box && s.marks === 6 && s.h2.includes('비축형 숙제 (넣었을 때만)')
      && s.text.includes('get_items') && s.text.includes('stockreads.json') && s.text.includes('나머지 아이템 목록은 남기지 않습니다'), JSON.stringify([s.box, s.marks]));
    t.check('...no console error', p.errors.length === 0, p.errors.join(' | '));
    await p.shot('since-3.png');
    p.w.destroy();
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
