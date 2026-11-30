// Dialog placement in 숙제도우미 (user 2026-12-01, every program alike - the rule itself is shared/place.js): the game
// window's exact middle (P1), the primary monitor's without one or with it minimized (P2), the parent dialog's (P3);
// never stepping aside for the overlays. Here: shared/place.js on stand-in screens, and that the app's cards use it.
const fs = require('fs');
const { file } = require('../lib/env');
const suite = require('../lib/check')();
const check = (what, cond, extra) => suite.check(what, cond, extra === undefined ? '' : JSON.stringify(extra));
const { center, gameAnchor } = require(file('shared/place.js'));

const primary = { x: 0, y: 0, width: 1920, height: 1040 };
const second = { x: 1920, y: 0, width: 2560, height: 1400 };
const scr = {
  getPrimaryDisplay: () => ({ workArea: primary }),
  getDisplayMatching: (r) => ({ workArea: r.x >= 1920 ? second : primary }),
};
const mid = (r) => JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]);
const same = (r) => r;

const game = { found: true, minimized: false, rect: [100, 80, 1600, 900] };
const g = gameAnchor(game, same);
let r = center(340, 140, g, { scr });
check('P1: the exact middle of the game window', mid(r) === mid(g), r);
check('P2: a minimized game -> no anchor (not its last place)', gameAnchor({ ...game, minimized: true }, same) === null);
check('P2: no game -> no anchor', gameAnchor({ found: false }, same) === null);
r = center(340, 140, null, { scr });
check('P2: the middle of the primary work area', mid(r) === mid(primary), r);
const parent = { x: 610, y: 240, width: 700, height: 560 };
r = center(340, 160, parent, { scr });
check('P3: the middle of the parent dialog (the 편집 card)', mid(r) === mid(parent), r);
const g2 = gameAnchor({ found: true, rect: [2000, 100, 1280, 720] }, same);
r = center(700, 560, g2, { scr });
check('P1 on another monitor', mid(r) === mid(g2), r);

// the app's cards: the shared rule, nothing of their own, no stepping aside
for (const name of ['editor-ui.js', 'confirm-ui.js']) {
  const src = fs.readFileSync(file(name), 'utf8');
  check(`${name}: placed by shared/place.js`, /require\('\.\/shared\/place'\)/.test(src));
  check(`${name}: no clearOf, no third / quarter down`, !/clearOf|\/ 3\b|\/ 4\b/.test(src));
}
const main = fs.readFileSync(file('main.js'), 'utf8');
check('main.js: the confirm card over the 편집 card when it is up', /near: \(\) => editorCard\(\) \|\| dialogNear\(\)/.test(main));
check('main.js: file dialogs have an owner', /showSaveDialog\(fileParent\(\),/.test(main) && /showOpenDialog\(fileParent\(\),/.test(main));
check('main.js: the first-run notice placed too', /seen: cfg\.notice \|\| 0, near: dialogNear \}/.test(main));

process.exit(suite.done() ? 0 : 1);
