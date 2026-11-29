// The app's files: src/shared is a byte-for-byte copy of the other overlays' (the 망호 스캐너 beside this folder, when it
// is there), the icons (assets/icons/game: index.json and one currentColor SVG each, nothing else in them), the
// presets' icons exist, the notice (a version, its <style> under the CSP hash), .ps1 ASCII + CRLF.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ROOT, SRC, SHARED, ASSETS } = require('../lib/env');
const t = require('../lib/check')();

// ------------------------------------------------------------- shared copy
const other = path.join(ROOT, '..', 'mangho-scanner', 'src', 'shared');
if (fs.existsSync(other)) {
  const mine = fs.readdirSync(SHARED).sort();
  const theirs = fs.readdirSync(other).sort();
  t.check('src/shared: the same files as 망호 스캐너\'s', mine.join() === theirs.join(), `${mine.filter((f) => !theirs.includes(f))} / ${theirs.filter((f) => !mine.includes(f))}`);
  const diff = mine.filter((f) => theirs.includes(f) && !fs.readFileSync(path.join(SHARED, f)).equals(fs.readFileSync(path.join(other, f))));
  t.check('src/shared: byte for byte', diff.length === 0, diff.join());
} else {
  t.check('src/shared: there (no 망호 스캐너 beside to compare)', fs.existsSync(path.join(SHARED, 'dock.js')));
}

// ------------------------------------------------------------------ icons
const IC = path.join(ASSETS, 'icons', 'game');
const idx = JSON.parse(fs.readFileSync(path.join(IC, 'index.json'), 'utf8'));
const ids = idx.icons.map((i) => i.id);
t.check('icons: index.json lists ids and labels, ids unique', ids.length >= 30 && new Set(ids).size === ids.length && idx.icons.every((i) => /^[a-z0-9-]+$/.test(i.id) && i.label));
const files = fs.readdirSync(IC).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4));
t.check('icons: one SVG per id, no strays', ids.every((id) => files.includes(id)) && files.every((f) => ids.includes(f)), files.filter((f) => !ids.includes(f)).join());
const bad = ids.filter((id) => {
  const s = fs.readFileSync(path.join(IC, `${id}.svg`), 'utf8');
  return !/viewBox="0 0 24 24"/.test(s) || !/fill="currentColor"/.test(s) || /<image|<script|href=|#[0-9a-fA-F]{3,6}\b|rgb\(/.test(s);
});
t.check('icons: 24 box, currentColor only, no pictures / scripts / links / colours', bad.length === 0, bad.join());
t.check('icons: the fan-work note', /팬 창작/.test(idx.note || ''));
t.check('icons: the game screenshots stay out of the repo', !fs.readdirSync(path.join(ASSETS, 'icons')).some((f) => /\.(png|jpe?g)$/i.test(f))
  && !fs.readdirSync(IC).some((f) => /\.(png|jpe?g)$/i.test(f)));

const presets = JSON.parse(fs.readFileSync(path.join(SRC, 'presets.json'), 'utf8'));
const missing = presets.items.filter((i) => i.icon && !ids.includes(i.icon)).map((i) => i.icon);
t.check('presets: every default icon exists', missing.length === 0, missing.join());

// ----------------------------------------------------------------- notice
const notice = fs.readFileSync(path.join(SRC, 'notice.html'), 'utf8');
t.check('notice: a version', /<meta name="notice-version" content="\d+">/.test(notice));
const style = /<style>([\s\S]*?)<\/style>/.exec(notice)[1];
const hash = crypto.createHash('sha256').update(style).digest('base64');
t.check('notice: its <style> under the CSP hash', notice.includes(`'sha256-${hash}'`), hash);
t.check('notice: says no external connection, where it saves, how to delete, the icons are fan work',
  /외부 연결/.test(notice) && /homework\.json/.test(notice) && /삭제/.test(notice) && /팬 창작/.test(notice));

// ---------------------------------------------------------------- window titles: this app's name (11-30: the tooltip
// window still said 망호 스캐너 툴팁 - tip.html came over from the scanner)
const titles = fs.readdirSync(SRC).filter((f) => f.endsWith('.html')).map((f) => [f, (/<title>([^<]*)<\/title>/.exec(fs.readFileSync(path.join(SRC, f), 'utf8')) || [])[1] || '']);
const foreign = titles.filter(([, x]) => /망호|스캐너|납품|mangho|widget/i.test(x));
t.check('every page title of this app (none of the other overlays\' names)', foreign.length === 0, JSON.stringify(foreign));
const mainSrc = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
t.check('main.js window titles: this app\'s NAME', !/title: '[^']*(망호|스캐너)/.test(mainSrc));

// ---------------------------------------------------------------- scripts
for (const f of ['gamewin.ps1']) {
  const b = fs.readFileSync(path.join(SRC, f));
  t.check(`${f}: ASCII, CRLF`, b.every((c) => c < 128) && b.includes(Buffer.from('\r\n')) && !/[^\r]\n/.test(b.toString('latin1')));
}
t.check('package.json: main src/main.js', require(path.join(ROOT, 'package.json')).main === 'src/main.js');

process.exit(t.done() ? 0 : 1);
