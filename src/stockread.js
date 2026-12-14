// stockread.js - 비축형's counts (user 12-15): how many of each 비축형 task's item the game holds, read with the game's
// AI connector (free reads only: get_my_info = who, get_items = what - shared with 무게추 through the host's game cache).
// - Every 15 s (INTERVAL) while some tab has a 비축형 task and the game window is there; at once on start, when the
//   game window comes back, after a task is saved and when a tab is picked (poke - never twice within 5 s). The
//   connector failing: one quiet try a minute (REST) until it answers.
// - One round = get_my_info, get_items, get_my_info again: the character changed in between -> nothing kept this round.
// - 계정 창고 is the account's: kept once, every tab reads it. 인벤토리 / 캐릭터 창고 are the character's, written to
//   one tab: the tab linked to the character (charlinks.js) if there is one; otherwise the tab in view (user 12-15),
//   unless that tab is linked to another character, or was last written for another character and the character has
//   changed since without a tab picked by hand (so a switch in the game does not pour one character's bag into
//   another's tab).
// - Kept in <userData>/stockreads.json (this PC, not exported - like charlinks.json): per tab { at, who, items:
//   { name: { inventory, character_storage } } }, account { at, items: { name: n } }. Only the names some task asks for;
//   a name asked for and not found is 0 (counted), a name not asked for at that read is unknown.
'use strict';

const fs = require('fs');
const { identityOf, keyOf } = require('./charsync');

const INTERVAL = 15000;
const REST = 60000;
const COOL = 5000;
const TAB = ['inventory', 'character_storage'];
// the connector's names, compared as the catalog writes them: colour tags off, spaces as one
const norm = (name) => String(name || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
// AI 커넥터 연결 끊김 — {why} (the words of the other apps: altering-queue words.js, 무게추)
const WHY = {
  nogame: '게임이 꺼져 있습니다.',
  off: '게임 설정에서 MM AI 에이전트 활성화를 켜 주세요.',
  noexe: 'AI 커넥터를 찾지 못했습니다 · ☰ → 커넥터 위치 지정…',
  timeout: '응답 없음',
  bad: '응답 이상',
  refused: '보내지 않는 명령',
};
const LOST = new Set(Object.keys(WHY));

// get_items' answer -> Map(name -> { inventory, character_storage, account_storage }) for the names wanted
function countItems(body, wanted) {
  const rows = Array.isArray(body) ? body : body && Array.isArray(body.items) ? body.items : null;
  if (!rows) throw Object.assign(new Error('아이템 목록이 아닌 응답'), { status: 'bad' });
  const out = new Map([...wanted].map((n) => [n, { inventory: 0, character_storage: 0, account_storage: 0 }]));
  for (const r of rows) {
    if (!r || !Number.isFinite(r.Count)) continue;
    const c = out.get(norm(r.DisplayName));
    if (c && r.Location in c) c[r.Location] += r.Count;
  }
  return out;
}

// create({ file, run(command) -> Promise<body>, wanted() -> Set<name>, game() -> bool, visible() -> tab id | null,
//          links (charlinks.js), onRead()?, onStatus(status, detail)?, interval?, rest?, now?, setTimer?, clearTimer? })
function create(o) {
  const now = o.now || Date.now;
  const setTimer = o.setTimer || setTimeout;
  const clearTimer = o.clearTimer || clearTimeout;
  const interval = o.interval || INTERVAL;
  const rest = o.rest || REST;
  let d = { v: 1, tabs: {}, account: { at: 0, items: {} } };
  try {
    const j = JSON.parse(fs.readFileSync(o.file, 'utf8'));
    if (j && j.v === 1 && j.tabs && typeof j.tabs === 'object' && j.account && typeof j.account === 'object') d = j;
  } catch { /* none yet */ }
  let saved = JSON.stringify(d);
  const save = () => {
    const s = JSON.stringify(d);
    if (s === saved) return;
    try { fs.writeFileSync(o.file, s); saved = s; } catch { /* not fatal: the next read tries again */ }
  };
  let status = null;
  let detail = '';
  let lastOk = 0;             // the last round kept (its time = the 'at' of what it wrote)
  let lastKey;                // the character read last round (undefined: none yet)
  let picked = false;         // a tab picked by hand since the character last changed
  let busy = false;
  let started = -Infinity;
  let timer = null;
  let calls = 0;
  const say = (st, why) => {
    const changed = st !== status;
    status = st;
    detail = why || '';
    if (changed && o.onStatus) o.onStatus(st, detail);
  };

  // which tab this character's bag and storage go to (null: none this round)
  function target(id) {
    const key = keyOf(id);
    const linked = o.links ? o.links.match(id) : null;
    if (linked) return linked;
    const vis = o.visible();
    if (!vis) return null;
    if (o.links && o.links.get(vis)) return null;          // in view, but linked to another character
    const t = d.tabs[vis];
    if (t && t.who != null && t.who !== key && !picked) return null;
    return vis;
  }

  async function round() {
    const wanted = o.wanted();
    if (!wanted.size) return;
    if (!o.game()) { say('nogame', WHY.nogame); return; }
    busy = true;
    started = now();
    calls += 1;
    try {
      const id = identityOf(await o.run('get_my_info'));
      const counts = countItems(await o.run('get_items'), wanted);
      const again = identityOf(await o.run('get_my_info'));
      const key = keyOf(id);
      if (keyOf(again) !== key) return;                    // the character changed mid-round: nothing kept
      if (lastKey !== undefined && key !== lastKey) picked = false;
      lastKey = key;
      const at = now();
      d.account = { at, items: Object.fromEntries([...counts].map(([n, c]) => [n, c.account_storage])) };
      const cid = target(id);
      if (cid) d.tabs[cid] = { at, who: key, items: Object.fromEntries([...counts].map(([n, c]) => [n, { inventory: c.inventory, character_storage: c.character_storage }])) };
      lastOk = at;
      save();
      say('ok');
      if (o.onRead) o.onRead();
    } catch (e) {
      const st = e && e.status;
      if (st !== 'blocked') say(LOST.has(st) ? st : 'bad', WHY[st] || WHY.bad);   // (the game's hourly check up: a skipped round)
    } finally {
      busy = false;
    }
  }
  function schedule() {
    if (timer) clearTimer(timer);
    timer = setTimer(async () => { timer = null; await round(); schedule(); }, LOST.has(status) && status !== 'nogame' ? rest : interval);
  }
  // a stock row's numbers: { have (null: not counted yet), parts { source: n }, at, state: live | stale | lost | none, why }
  function of(cid, task) {
    const parts = {};
    let at = Infinity;
    let known = true;
    for (const src of task.sources || []) {
      if (src === 'account_storage') {
        const n = d.account.items[task.item];
        if (n == null) known = false; else { parts[src] = n; at = Math.min(at, d.account.at); }
      } else {
        const t = d.tabs[cid];
        const c = t && t.items[task.item];
        if (!c) known = false; else { parts[src] = c[src] || 0; at = Math.min(at, t.at); }
      }
    }
    const have = known ? Object.values(parts).reduce((a, b) => a + b, 0) : null;
    const lost = LOST.has(status);
    const state = lost ? 'lost' : have == null ? 'none' : at >= lastOk && lastOk ? 'live' : 'stale';
    return { have, parts, at: at === Infinity ? null : at, state, ...(lost ? { why: detail } : {}) };
  }

  return {
    start() { if (!timer) { schedule(); round(); } },
    stop() { if (timer) clearTimer(timer); timer = null; },
    // read now (a task saved, the game back, a tab picked) - not again within COOL
    poke() { if (!busy && now() - started >= COOL) { round().then(schedule); } },
    // a tab picked by hand: the tab in view may take this character's counts again
    selected() { picked = true; },
    prune(ids) { const keep = new Set(ids); let n = 0; for (const k of Object.keys(d.tabs)) if (!keep.has(k)) { delete d.tabs[k]; n += 1; } if (n) save(); },
    of,
    round,
    status: () => status,
    detail: () => detail,
    calls: () => calls,
    data: () => d,
  };
}

module.exports = { create, countItems, norm, WHY, TAB, INTERVAL, REST };
