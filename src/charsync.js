// charsync.js - 캐릭터 자동 전환 (user 2026-12-01, off unless turned on in ☰): which character is in the game now, read
// from the game's AI connector (MabinogiMobile_CLI.exe get_my_info - Title + RealmName; the connector has no character
// name and the class changes freely, so the user wears a different title on each character).
// - Reads only: get_my_info is the one command this file sends (ALLOWED) - anything else, above all the paid execute_*,
//   is refused here, before a process starts.
// - Polls only while on() (the switch on, the game window there): one call at a time, every ~15 s; a call still running
//   or not answering in time -> that round skipped.
// - Quiet: the connector closed (exit 5 - the game's "MM AI 에이전트 활성화" off, or no game), no exe, an odd answer,
//   a blocked one (the game's hourly AI check up) -> nothing happens; onStatus only when the state changes (one log line).
// - onChange(identity | null) once each time what it read is different from the last read (the first read after start or
//   after turning on included) - never again for the same character, so a tab the user picks by hand stays.
// The exe: MOBINGI_CLI, else where the game puts it (Program Files (x86)\MabinogiMobile on C: - F:), else PATH (the
// widget's src/game.py does the same).
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ALLOWED = new Set(['get_my_info']);
const DEFAULT_EXES = 'CDEF'.split('').map((d) => `${d}:\\Program Files (x86)\\MabinogiMobile\\MabinogiMobile_CLI.exe`);
const LAST_PATH = () => path.join(process.env.LOCALAPPDATA || '', 'MabinogiMobileCLI', 'last-response.json');
const INTERVAL = 15000;
const TIMEOUT = 12000;

function findExe(env = process.env, exists = fs.existsSync) {
  if (env.MOBINGI_CLI && exists(env.MOBINGI_CLI)) return env.MOBINGI_CLI;
  for (const p of DEFAULT_EXES) if (exists(p)) return p;
  return 'MabinogiMobile_CLI.exe';           // (PATH - a missing one fails to start: 'noexe')
}

// a field as the connector gives it: a string, or { DisplayName, Value }
const text = (v) => (v == null ? '' : typeof v === 'string' ? v.trim() : typeof v === 'object' ? String(v.Value ?? v.DisplayName ?? '').trim() : String(v).trim());

// get_my_info's answer -> { title, realm } | null (no title worn) | throws (not an answer: blocked, an error, odd)
function identityOf(body) {
  if (!body || typeof body !== 'object') throw Object.assign(new Error('응답 없음'), { status: 'bad' });
  if (body.error || body.status === 'rejected' || body.status === 'blocked') throw Object.assign(new Error(String(body.error || body.status)), { status: body.kind === 'continuous_run_limit' || body.status === 'blocked' || body.error === 'blocked' ? 'blocked' : 'bad' });
  const b = body.Title !== undefined || body.RealmName !== undefined ? body : (body.data || body.result || body);
  if (b.Title === undefined && b.RealmName === undefined) throw Object.assign(new Error('칭호 · 서버 필드 없음'), { status: 'bad' });
  const title = text(b.Title);
  const realm = text(b.RealmName);
  return title ? { title, realm } : null;
}
const keyOf = (id) => (id ? `${id.realm}\u0000${id.title}` : '');

// the real call: the exe, one allowed command -> the parsed body (stdout JSON; an empty stdout -> the CLI's
// last-response.json if it was written just now) | throws { status: 'off' | 'noexe' | 'bad' | 'timeout' }
function runCli(command, { exe = findExe(), timeout = TIMEOUT, lastPath = LAST_PATH() } = {}) {
  if (!ALLOWED.has(command)) return Promise.reject(Object.assign(new Error(`보내지 않는 명령: ${command}`), { status: 'refused' }));
  const started = Date.now();
  return new Promise((resolve, reject) => {
    execFile(exe, [command], { windowsHide: true, timeout, encoding: 'buffer', maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err) {
        const st = err.code === 'ENOENT' ? 'noexe' : err.killed ? 'timeout' : err.code === 5 ? 'off' : 'bad';
        reject(Object.assign(new Error(st === 'off' ? '커넥터 꺼짐 (exit 5)' : String(err.message || err)), { status: st }));
        return;
      }
      const out = Buffer.from(stdout || '').toString('utf8').trim();
      if (out) { try { resolve(JSON.parse(out)); } catch { reject(Object.assign(new Error('JSON이 아닌 응답'), { status: 'bad' })); } return; }
      try {
        if (fs.statSync(lastPath).mtimeMs < started - 1000) throw new Error('old');
        resolve(JSON.parse(fs.readFileSync(lastPath, 'utf8')));
      } catch { reject(Object.assign(new Error('빈 응답'), { status: 'bad' })); }
    });
  });
}

// create({ on() -> poll now?, onChange(identity|null), onStatus?(status, detail), run?(command) -> Promise<body> (tests),
//          interval?, setTimer?/clearTimer? (tests) })
function create({ on, onChange, onStatus, run = (c) => runCli(c), interval = INTERVAL, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  let busy = false;
  let lastKey;                 // undefined = nothing read yet (the first read always reports)
  let current = null;          // the last identity read
  let status = null;
  let calls = 0;
  const say = (st, detail) => { if (st !== status) { status = st; if (onStatus) onStatus(st, detail || ''); } };

  async function tick() {
    if (busy || !on()) return;
    busy = true;
    calls += 1;
    try {
      const id = identityOf(await run('get_my_info'));
      say(id ? 'ok' : 'notitle');
      current = id;
      const k = keyOf(id);
      if (k !== lastKey) { lastKey = k; onChange(id); }
    } catch (e) {
      say(e.status || 'bad', e.message);          // (blocked / closed / odd: skip this round, nothing changes)
    } finally {
      busy = false;
    }
  }
  function loop() { timer = setTimer(async () => { await tick(); if (timer) loop(); }, interval); }
  return {
    start() { if (!timer) { loop(); tick(); } },
    stop() { if (timer) clearTimer(timer); timer = null; },
    // turned on again / the game back: the next read reports what it finds, once
    reset() { lastKey = undefined; },
    tick,
    current: () => current,
    status: () => status,
    calls: () => calls,
  };
}

module.exports = { create, runCli, findExe, identityOf, keyOf, ALLOWED, DEFAULT_EXES, INTERVAL };
