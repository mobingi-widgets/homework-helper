// 모두 and the character tabs filled red -> blue by progress (user 2026-11-30) - the real overlay page offscreen, six tabs at
// 0 / 20 / 40 / 60 / 80 / 100 % and 모두, drawn the way the app does it (oklch, the shorter way round the hue circle: red
// -> violet -> blue, never the badges' green / yellow / orange). Checks: the fill turns from red to blue, its hue never in
// the badges' green-yellow-orange band, the 50 % colour apart from the event badges' pink. (No pictures - the user: no
// mock-ups needed for this.)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, SRC } = require('../lib/env');
const t = require('../lib/check')();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// rgb(a) -> hue in degrees (null for grey)
function hue(css) {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(css);
  if (!m) return null;
  const [r, g, b] = m.slice(1, 4).map((v) => Number(v) / 255);
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  if (d < 0.04) return null;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  try {
    const storeLib = require(path.join(SRC, 'store.js'));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-prog-'));
    const store = storeLib.create({ file: path.join(dir, 'homework.json'), presets: path.join(SRC, 'presets.json') });
    store.load();
    for (let i = 0; i < 4; i += 1) store.addChar();
    const icons = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'icons', 'game', 'index.json'), 'utf8')).icons;
    const win = new BrowserWindow({ width: 420, height: 120, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
      webPreferences: { offscreen: true, preload: path.join(SRC, 'preload.js'), contextIsolation: true, sandbox: false } });
    await win.loadFile(path.join(SRC, 'index.html'));
    const feed = (d) => win.webContents.send('feed', d);
    feed({ type: 'window', expanded: true, align: 'right', text: 100, wside: 'left', width: 420, defWidth: 300, valign: 'top' });
    feed({ type: 'mode', app: false });
    const v = store.view();
    feed({ type: 'view', ...v, char: v.chars[0].id, leftOnly: false, group: 'all', editing: false, icons });
    await wait(400);
    const js = (c) => win.webContents.executeJavaScript(c);
    const P = [0, 0.2, 0.4, 0.6, 0.8, 1];
    // the progress set by hand on each tab (and 모두 at 50 %), as drawTabs / drawGroups would
    const setUp = () => js(`(() => {
      const tabs = [...document.querySelectorAll('.ctab[data-id]')];
      ${JSON.stringify(P)}.forEach((p, i) => { tabs[i].style.setProperty('--p', String(p)); tabs[i].classList.toggle('full', p === 1); tabs[i].querySelector('.nm').textContent = Math.round(p * 100) + '%'; });
      const all = document.querySelector('.gbtn[data-g=all]'); all.style.setProperty('--p', '0.5'); all.textContent = '모두 50%';
      return tabs.length;
    })()`);
    t.check('six tabs', await setUp() === 6);
    await wait(150);
    // each tab's fill colour (--pc) as rgb: a probe inside the tab takes it as its colour, a canvas turns any CSS colour
    // syntax (color(srgb ...), oklch(...)) into pixels
    const colours = () => js(`[...document.querySelectorAll('.ctab[data-id]')].map((tab) => {
      const probe = document.createElement('span'); probe.style.color = 'var(--pc)'; tab.append(probe);
      const css = getComputedStyle(probe).color; probe.remove();
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d');
      x.fillStyle = css; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data;
      return 'rgb(' + d[0] + ', ' + d[1] + ', ' + d[2] + ')';
    })`);
    const c = await colours();
    const hs = c.map(hue);
    t.check('0 % red, 20 % still on the red side (hue 330..20), 80 % and 100 % blue', (hs[0] < 20 || hs[0] > 330) && (hs[1] < 20 || hs[1] >= 330) && hs[4] > 200 && hs[4] < 260 && hs[5] > 200 && hs[5] < 260, JSON.stringify({ c, hs }));
    t.check('never through the badges\' green / yellow / orange (hue 25..170)', hs.every((h) => h == null || h < 25 || h > 170), JSON.stringify(hs));
    const pink = await js("getComputedStyle(document.documentElement).getPropertyValue('--ty-event').trim()");
    const mid = hs[2] != null && hs[3] != null ? (hs[2] + hs[3]) / 2 : null;
    const pinkHue = hue(`rgb(${parseInt(pink.slice(1, 3), 16)}, ${parseInt(pink.slice(3, 5), 16)}, ${parseInt(pink.slice(5, 7), 16)})`);
    t.check('around 50 % (40 / 60 %): apart from the event pink by 15° or more', mid != null && Math.abs(mid - pinkHue) >= 15, JSON.stringify({ h40: hs[2], h60: hs[3], pinkHue }));
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    t.fail('exception', e);
  }
  app.exit(t.done() ? 0 : 1);
});
