// profile.js - HH_PROFILE=<seconds> (a developer's measurement, off unless set; 11-30: 숙제도우미 cost more than the
// scanner at rest). Counts, by kind: every message main sends to a page, every 'ui' / 'tipui' call a page makes, every
// file write (with its file name), the window tracker's lines, place() / setBounds; then the processes' CPU and memory
// (app.getAppMetrics) over the same time. Writes <HH_PROFILE_OUT or userData/profile.json> and quits.
'use strict';
const fs = require('fs');
const path = require('path');

function install({ app, ipcMain, BrowserWindow }) {
  const secs = Number(process.env.HH_PROFILE) || 30;
  const c = { send: {}, ui: {}, tipui: {}, writes: {}, count: {} };
  const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const fn of ['writeFileSync', 'appendFileSync', 'renameSync', 'copyFileSync', 'writeFile', 'appendFile']) {
    const real = fs[fn];
    fs[fn] = function (...a) { bump(c.writes, `${fn} ${path.basename(String(a[fn === 'renameSync' || fn === 'copyFileSync' ? 1 : 0]))}`); return real.apply(this, a); };
  }
  ipcMain.on('ui', (_e, action) => bump(c.ui, action));
  ipcMain.on('tipui', (_e, action) => bump(c.tipui, action));
  app.on('browser-window-created', (_e, w) => {
    const title = () => { try { return w.getTitle(); } catch { return '?'; } };
    const send = w.webContents.send.bind(w.webContents);
    w.webContents.send = (ch, d) => { bump(c.send, `${title()} ${ch}:${(d && d.type) || ''}`); return send(ch, d); };
    const sb = w.setBounds.bind(w);
    w.setBounds = (...a) => { bump(c.count, `setBounds ${title()}`); return sb(...a); };
    bump(c.count, `window created ${title()}`);
  });
  const t0 = Date.now();
  const cpu0 = app.getAppMetrics().map((m) => [m.pid, m.type, m.cpu.percentCPUUsage]);
  setTimeout(() => {
    const ms = Date.now() - t0;
    const per = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${v} (${(v / (ms / 1000)).toFixed(2)}/s)`]));
    const metrics = app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, name: m.name || '', cpuPct: Math.round(m.cpu.percentCPUUsage * 10) / 10,
      privateMB: m.memory && m.memory.privateBytes ? Math.round(m.memory.privateBytes / 1024) : null, wakeups: m.cpu.idleWakeupsPerSecond }));
    const windows = BrowserWindow.getAllWindows().map((w) => ({ title: w.getTitle(), visible: w.isVisible() }));
    const out = { seconds: Math.round(ms / 1000), send: per(c.send), ui: per(c.ui), tipui: per(c.tipui), writes: per(c.writes), count: per(c.count), windows, metrics, cpu0 };
    fs.writeFileSync(process.env.HH_PROFILE_OUT || path.join(app.getPath('userData'), 'profile.json'), JSON.stringify(out, null, 1));
    app.exit(0);
  }, secs * 1000);
  return { bump: (k) => bump(c.count, k) };
}

module.exports = { install };
