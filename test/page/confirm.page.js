// 캐릭터 삭제's card (confirm-ui.js), offscreen: the shared dialog card's look (shared/update.css - title, a line,
// 취소 / a red 삭제), sized to the card, its shadow margin (cardwin.js); 취소 / Esc = no, 삭제 = yes, closed = no; a second
// ask answers the first no. Made-up name only.
// Picture: <MOBINGI_TEST_OUT>/confirm/delete.png
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { SRC, out: OUTDIR } = require('../lib/env');
const t = require('../lib/check')();
const out = OUTDIR('confirm');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const cardwin = require(path.join(SRC, 'shared', 'cardwin.js'));
    const ui = require(path.join(SRC, 'confirm-ui.js')).create({ zoom: () => 1, near: () => ({ x: 0, y: 0, width: 1280, height: 720 }), avoid: () => [], title: '시험' });
    const MODEL = { title: '부캐2 삭제', body: '숙제 11개와 진행 기록이 같이 지워집니다.', yes: '삭제', danger: true };
    const settled = async () => {
      for (let i = 0; i < 40 && !(ui.window() && ui.window().isVisible() && !ui.window().webContents.isLoading()); i += 1) await wait(50);
      await wait(400);
    };
    const js = (c) => ui.window().webContents.executeJavaScript(c);
    let p = ui.ask(MODEL);
    await settled();
    const look = await js(`({ title: document.getElementById('title').textContent, body: document.getElementById('body').textContent,
      yes: document.getElementById('yes').textContent, no: document.getElementById('no').textContent,
      danger: document.getElementById('yes').classList.contains('danger'), red: getComputedStyle(document.getElementById('yes')).backgroundColor,
      focus: document.activeElement && document.activeElement.id, sheet: [...document.styleSheets].map((s) => (s.href || '').split('/').slice(-2).join('/')) })`);
    t.check('the card: title, one line, 취소 · 삭제', look.title === '부캐2 삭제' && /숙제 11개/.test(look.body) && look.yes === '삭제' && look.no === '취소', JSON.stringify(look));
    t.check('...삭제 red, 취소 the default (focused)', look.danger && /rgb\(216, 73, 61\)/.test(look.red) && look.focus === 'no', JSON.stringify(look));
    t.check('...the shared dialog look (shared/update.css)', look.sheet.includes('shared/update.css'), JSON.stringify(look.sheet));
    const b = ui.window().getBounds();
    const card = cardwin.toCard(b, 1);
    const cardH = await js("Math.ceil(window.cardHeight(document.getElementById('card')))");
    t.check('the window: the card + its shadow margin, as tall as the card', Math.abs(card.height - cardH) <= 2 && card.width === 340, JSON.stringify({ b, card, cardH }));
    fs.writeFileSync(path.join(out, 'delete.png'), (await ui.window().webContents.capturePage()).toPNG());
    await js("document.getElementById('no').click()");
    t.check('취소 -> no, the card gone', (await p) === false && !ui.isOpen());
    p = ui.ask(MODEL);
    await settled();
    await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    t.check('Esc -> no', (await p) === false);
    p = ui.ask(MODEL);
    await settled();
    await js("document.getElementById('yes').click()");
    t.check('삭제 -> yes', (await p) === true);
    p = ui.ask(MODEL);
    await settled();
    ui.window().close();
    t.check('closed any other way -> no', (await p) === false);
    p = ui.ask(MODEL);
    await settled();
    const p2 = ui.ask({ ...MODEL, title: '부캐3 삭제' });
    t.check('a second ask answers the first no', (await p) === false);
    await settled();
    t.check('...and shows its own', await js("document.getElementById('title').textContent") === '부캐3 삭제');
    await js("document.getElementById('no').click()");
    await p2;
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
