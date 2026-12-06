// findcli.js (user 12-06): the shared test - findcli.shared.js, the same file as 극악무도한 자동화's and 무게추's
// test/findcli.test.js - run under node:test and reported the way this folder's suites are (test/lib/check.js).
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');
const t = require('../lib/check')();

const env = { ...process.env };
delete env.NODE_OPTIONS;      // (devmark: no window opens here)
const r = spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-reporter=tap', path.join(__dirname, 'findcli.shared.js')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000, env });
const out = r.stdout || '';
for (const line of out.split(/\r?\n/)) {
  const m = /^(not )?ok \d+ - (.*)$/.exec(line);
  if (m) t.check(m[2], !m[1]);
}
const passed = Number((/^# pass (\d+)/m.exec(out) || [])[1] || 0);
t.check('the shared test ran and passed whole', r.status === 0 && passed > 0, `status ${r.status} · pass ${passed}${r.error ? ` · ${r.error.message}` : ''}`);
process.exit(t.done() ? 0 : 1);
