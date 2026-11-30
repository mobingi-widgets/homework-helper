// charlinks.js - which tab is which game character, for 캐릭터 자동 전환 (charsync.js): tab id -> { title, realm } as
// read when the user linked it (tab menu -> 지금 접속한 캐릭터와 연결). Kept in its own file on this PC
// (<userData>/charlinks.json), not in homework.json: not exported, no data version to raise (operator 2026-12-01).
// Two tabs linked to the same title + server: neither is switched to (dup - the editor says so); a link of a tab that is
// gone is dropped.
'use strict';

const fs = require('fs');
const { keyOf } = require('./charsync');

const label = (id) => (id.realm ? `${id.title} · ${id.realm}` : id.title);

function create({ file }) {
  let links = {};
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && j.v === 1 && j.links && typeof j.links === 'object') {
      for (const [cid, id] of Object.entries(j.links)) if (id && typeof id.title === 'string' && id.title) links[cid] = { title: id.title, realm: typeof id.realm === 'string' ? id.realm : '' };
    }
  } catch { /* none yet */ }
  const save = () => { try { fs.writeFileSync(file, JSON.stringify({ v: 1, links })); } catch { /* not fatal */ } };
  const count = (k) => Object.values(links).filter((x) => keyOf(x) === k).length;
  return {
    link(cid, id) { links[cid] = { title: id.title, realm: id.realm || '' }; save(); },
    unlink(cid) { if (links[cid]) { delete links[cid]; save(); } },
    get: (cid) => links[cid] || null,
    // the tabs that exist now: drop the others' links
    prune(ids) { const keep = new Set(ids); let n = 0; for (const cid of Object.keys(links)) if (!keep.has(cid)) { delete links[cid]; n += 1; } if (n) save(); },
    // -> the one tab linked to this identity, or null (none, or two - dup)
    match(id) { if (!id) return null; const k = keyOf(id); const hit = Object.keys(links).filter((cid) => keyOf(links[cid]) === k); return hit.length === 1 ? hit[0] : null; },
    // what a read character means for the tabs: the tab to choose now, or null (no link, two links, already chosen)
    target(id, current) { const cid = this.match(id); return cid && cid !== current ? cid : null; },
    // for the page: tab id -> { label, dup }
    view() { const out = {}; for (const [cid, id] of Object.entries(links)) out[cid] = { label: label(id), dup: count(keyOf(id)) > 1 }; return out; },
    label,
  };
}

module.exports = { create, label };
