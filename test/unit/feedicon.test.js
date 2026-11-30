// The release feed's icon (user 2026-12-01, the three apps alike): scripts/build_dist.py feed_icon() makes
// assets/icon.png 64x64 as "data:image/png;base64,..." for latest.json's "icon" (mobingi-addon shows it for an add-on not
// installed yet) - a PNG, 64x64, within 8 KB, made before the build (an icon too big stops a release there).
// And this app's own updater (shared/updater.js, as shipped - only its public key swapped for a throwaway test key, its
// fetch answered here, nothing on the network) reads a signed feed with that icon in it as before: the update offered,
// the same fields. The real signing key is never used.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, SHARED } = require('../lib/env');
const t = require('../lib/check')();

(async () => {
  try {
    // ---------------------------------------------------------------- the icon build_dist.py makes
    let url = '';
    try {
      url = execFileSync('python', ['-I', '-c', 'import sys; sys.path.insert(0, sys.argv[1]); import build_dist; print(build_dist.feed_icon())', path.join(ROOT, 'scripts')],
        { encoding: 'utf8', windowsHide: true }).trim();
    } catch (e) {
      t.fail('build_dist.feed_icon() ran (python with Pillow)', String(e.stderr || e.message).slice(-300));
    }
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(url);
    const png = m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0);
    t.check('feed_icon(): a data:image/png;base64 URL', !!m, url.slice(0, 60));
    t.check('...a PNG (89 50 4E 47), 64 x 64', png.subarray(0, 4).toString('hex') === '89504e47' && png.readUInt32BE(16) === 64 && png.readUInt32BE(20) === 64, png.length ? `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}` : 'none');
    t.check(`...within 8 KB (${png.length} B)`, png.length > 0 && png.length <= 8192);
    const src = fs.readFileSync(path.join(ROOT, 'scripts', 'build_dist.py'), 'utf8');
    t.check('build_dist: latest.json gets "icon", made before the build on --release', /"icon": icon,/.test(src) && /icon = feed_icon\(\) if release else None/.test(src)
      && src.indexOf('icon = feed_icon()') < src.indexOf('def main') + src.slice(src.indexOf('def main')).indexOf('run_tests()'));

    // ---------------------------------------------------------------- the updater with an icon in the feed
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const keyId = crypto.randomBytes(8);
    const pub = Buffer.concat([Buffer.from('Ed'), keyId, publicKey.export({ format: 'der', type: 'spki' }).subarray(-32)]).toString('base64');
    const sign = (data, file) => {
      const sig = crypto.sign(null, crypto.createHash('blake2b512').update(data).digest(), privateKey);
      const trusted = `timestamp:${Math.floor(Date.now() / 1000)}\tfile:${file}`;
      const glob = crypto.sign(null, Buffer.concat([sig, Buffer.from(trusted)]), privateKey);
      return `untrusted comment: test\n${Buffer.concat([Buffer.from('ED'), keyId, sig]).toString('base64')}\ntrusted comment: ${trusted}\n${glob.toString('base64')}\n`;
    };
    const file = path.join(SHARED, 'updater.js');
    const code = fs.readFileSync(file, 'utf8');
    const realKey = /const PUBLIC_KEY = '([^']+)'/.exec(code)[1];
    const mod = new Module(file, module);
    mod.filename = file;
    mod.paths = Module._nodeModulePaths(SHARED);
    mod._compile(code.replace(`'${realKey}'`, `'${pub}'`), file);
    const updater = mod.exports;
    t.check('(the test copy has the test key, the real file is untouched)', updater.PUBLIC_KEY === pub && fs.readFileSync(file, 'utf8').includes(realKey));

    const feedOf = (icon) => {
      const j = { schema: 1, app: 'homework-helper', version: '9.9.9', pub_date: '2026-11-30T00:00:00Z', notes: '시험', runtime: { electron: process.versions.electron || '45.3.1' },
        notice: { version: 2, name: 'homework-helper-notice-2.html', size: 1, sha256: '0'.repeat(64) },
        assets: { app: { name: 'homework-helper-9.9.9-app.zip', size: 10, sha256: '1'.repeat(64) }, full: { name: 'homework-helper-9.9.9-full.zip', size: 20, sha256: '2'.repeat(64) } } };
      if (icon) j.icon = icon;
      return Buffer.from(JSON.stringify(j, null, 1));
    };
    const served = new Map();
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (u) => {
      const b = served.get(String(u));
      return b ? new Response(b, { status: 200, headers: { 'content-length': String(b.length) } }) : new Response('', { status: 404 });
    };
    const ask = async (icon) => {
      const f = feedOf(icon);
      served.clear();
      served.set('https://github.com/mobingi-widgets/homework-helper/releases/latest/download/latest.json', f);
      served.set('https://github.com/mobingi-widgets/homework-helper/releases/latest/download/latest.json.minisig', Buffer.from(sign(f, 'latest.json')));
      return updater.check({ repo: 'homework-helper', app: 'homework-helper', version: '1.0.0' });
    };
    try {
      const without = await ask(null);
      const withIcon = await ask(url);
      const strip = (r) => JSON.stringify({ ...r });
      t.check('the updater with an icon in the signed feed: the update offered as without one (same answer)',
        withIcon.available && withIcon.version === '9.9.9' && strip(withIcon) === strip(without), strip(withIcon).slice(0, 200));
      const tampered = feedOf(url);
      served.set('https://github.com/mobingi-widgets/homework-helper/releases/latest/download/latest.json', Buffer.concat([tampered, Buffer.from(' ')]));
      const bad = await updater.check({ repo: 'homework-helper', app: 'homework-helper', version: '1.0.0' }).then(() => 'accepted', (e) => e.message);
      t.check('...the icon is inside the signature: a changed feed is refused', bad !== 'accepted', bad);
    } finally {
      globalThis.fetch = realFetch;
    }
  } catch (e) {
    t.fail('exception', e);
  }
  process.exit(t.done() ? 0 : 1);
})();
