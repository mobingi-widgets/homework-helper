// 아이템 아이콘 (user 12-07, 12-15): every item the 비축형 picker lists gets a drawn glyph and every glyph is well-formed
// SVG. 재료 (12-15): the recipe inputs that only drop (영혼석 · 마나석 · 세공된 보석 · 생가죽 …) are in the catalog as
// type 재료 - countable, in their own picker tab, one glyph per family. Season 3 (12-17) is the game's own data.
'use strict';
const fs = require('fs');
const path = require('path');
const { SRC } = require('../lib/env');
const icons = require(path.join(SRC, 'item-icons.js'));
const catalog = JSON.parse(fs.readFileSync(path.join(SRC, 'catalog.json'), 'utf8'));
const t = require('../lib/check')();

// a small XML well-formedness check: tags nest and close, attributes are quoted, nothing is left undefined
function wellFormed(markup) {
  const stack = [];
  const tag = /<(\/?)([a-z]+)((?:\s+[a-z-]+="[^"]*")*)\s*(\/?)>/gi;
  let at = 0;
  for (let m = tag.exec(markup); m; m = tag.exec(markup)) {
    if (markup.slice(at, m.index).trim() !== '') return `text between tags near ${m.index}`;
    at = tag.lastIndex;
    if (m[1]) { if (stack.pop() !== m[2]) return `closing ${m[2]}`; } else if (!m[4]) stack.push(m[2]);
  }
  if (at !== markup.length) return 'unparsed tail';
  if (stack.length) return 'unclosed tags';
  if (/undefined|NaN|null/.test(markup)) return 'a missing value in the markup';
  return '';
}

try {
  const drawn = (name, type) => { const i = icons.iconOf(name, type); return !!i && typeof icons.glyphs[i.g] === 'function'; };
  const missing = catalog.items.filter(([name, , type]) => !drawn(name, type)).map((r) => `${r[2]}:${r[0]}`);
  t.check('every catalog item has a drawn icon', missing.length === 0, missing.slice(0, 12).join(', '));

  const bad = [];
  for (const [g, draw] of Object.entries(icons.glyphs)) { const e = wellFormed(draw('#8a97a8', '#c9a14a')); if (e) bad.push(`${g}: ${e}`); }
  for (const [name, , type] of catalog.items) { const e = wellFormed(icons.svg(name, type)); if (e) bad.push(`${name}: ${e}`); }
  t.check('every glyph and every item icon is well-formed SVG', bad.length === 0, bad.slice(0, 6).join(' | '));

  // 재료
  const mats = catalog.items.filter((r) => r[2] === '재료');
  t.check('재료: the drop-only inputs are in', mats.length >= 109, String(mats.length));
  t.check('...countable, no method', mats.every((r) => r[1] === '' && r[4] === 0));
  const inputs = new Set();
  for (const v of Object.values(catalog.alter)) for (const n of Object.keys(v[4])) inputs.add(n);
  for (const v of Object.values(catalog.craft)) for (const r of v) for (const n of Object.keys(r[1])) inputs.add(n);
  const names = new Set(catalog.items.map((r) => r[0]));
  const lacking = [...inputs].filter((n) => !names.has(n));
  t.check('...every recipe input is a catalog item now', lacking.length === 0, lacking.slice(0, 8).join(', '));
  const season3 = ['동토의 영혼석', '한파의 영혼석', '복수의 영혼석', '모독의 영혼석', '탐닉의 마력석', '망집의 마력석', '복종의 마력석'];
  t.check('...season 3\'s 영혼석 and 마력석 with the game\'s grades, no "upcoming" note left', season3.every((n) => mats.some((r) => r[0] === n
    && r[3] === (n.endsWith('영혼석') ? '고급' : '레어'))) && !('upcoming' in catalog));
  t.check('...every row has a grade', mats.every((r) => catalog.grades.includes(r[3]) && r[3] !== ''), mats.filter((r) => !r[3]).map((r) => r[0]).join(', '));
  t.check('equipment: the suffix is the grade (ZZ is not Z)', catalog.items.every((r) => !r[4] || !/(SS|S|ZZ|Z)$/.test(r[0]) || r[2] === '도구'
    || r[3] === /(SS|S|ZZ|Z)$/.exec(r[0])[1]));
  const noIcon = mats.filter((r) => !drawn(r[0], '재료')).map((r) => r[0]);
  t.check('...every 재료 has a glyph', noIcon.length === 0, noIcon.join(', '));

  // one glyph per family, the kind only changes the colour
  const g = (n) => icons.iconOf(n, '재료');
  const soul = ['야생의 영혼석', '삼림의 영혼석', '파동의 영혼석', '망령의 영혼석', '동토의 영혼석', '모독의 영혼석'].map(g);
  t.check('영혼석: one glyph, a colour per kind', soul.every((i) => i.g === soul[0].g) && new Set(soul.map((i) => i.a)).size === soul.length,
    JSON.stringify(soul));
  const magic = ['허상의 마력석', '포식의 마력석', '심해의 마력석', '탐닉의 마력석', '망집의 마력석', '복종의 마력석'].map(g);
  t.check('마력석: one glyph', magic.every((i) => i.g === magic[0].g) && magic[0].g !== soul[0].g);
  const mana = ['협곡의 마나석', '변형의 마나석', '황야의 마나석', '폐허의 마나석', '생명의 마나석', '광산의 마나석'].map(g);
  t.check('마나석: one glyph', mana.every((i) => i.g === mana[0].g) && mana[0].g !== magic[0].g);
  const gems = ['세공된 가넷', '세공된 블루 스피넬SS', '세공된 지르콘Z', '세공된 페리도트ZZ'].map(g);
  t.check('세공된 보석: one glyph, the stone gives the colour', gems.every((i) => i.g === gems[0].g) && new Set(gems.map((i) => i.a)).size === 4);
  t.check('도안: one glyph for 지배의 도안 and 공명의 도안', g('상급 지배의 도안(무기)+').g === g('공명의 도안 (펫 장비)').g);

  // item-icons.js is one file in three apps. Compared only when the other apps' folders lie beside this one.
  const text = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const differs = ['relentless-automation', 'altering-queue'].map((app) => path.join(SRC, '..', '..', app, 'src', 'item-icons.js'))
    .filter((file) => fs.existsSync(file) && text(file) !== text(path.join(SRC, 'item-icons.js')));
  t.check('item-icons.js is the same file as in the other apps', differs.length === 0, differs.join(', '));

  // the picker
  const picker = fs.readFileSync(path.join(SRC, 'item-picker.js'), 'utf8');
  t.check('the picker has a 재료 tab', /const TYPES = \[[^\]]*'재료'\]/.test(picker) && picker.includes("t === '재료' ? row[2] === '재료'"));
  const html = fs.readFileSync(path.join(SRC, 'item-picker.html'), 'utf8');
  t.check('the picker page loads the icons before its own script', html.indexOf('item-icons.js') > 0 && html.indexOf('item-icons.js') < html.indexOf('item-picker.js'));
} catch (e) {
  t.fail('exception', e);
}
process.exit(t.done() ? 0 : 1);
