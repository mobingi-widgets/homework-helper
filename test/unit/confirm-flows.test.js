// "한 번 더 묻기" is always the confirm card, never a second menu (user 2026-11-30: 내 숙제 지우기 came as a submenu).
// main.js's askRemoveTask / importFile / askDeleteChar (pulled out with extract.js) over a real store: the card is asked
// (a stand-in that records the model and answers as told) - its title, line, a red action; 취소 changes nothing, the
// action does it. And no "second menu" confirmation left in main.js.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SRC } = require('../lib/env');
const { load } = require('../lib/extract');
const t = require('../lib/check')();

(async () => {
  const S = require(path.join(SRC, 'store.js'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-confirm-'));
  const file = path.join(dir, 'homework.json');
  const store = S.create({ file, presets: path.join(SRC, 'presets.json') });
  store.load();
  const [A, B] = store.view().chars.map((c) => c.id);
  const mine = store.addTask({ name: '은동전 모두 쓰기', type: 'daily', kind: 'check' }).id;
  store.place(A, mine); store.place(B, mine); store.toggle(A, mine);

  const card = { answer: false, asked: [] };
  const said = [];
  const pageMsgs = [];
  const picked = { path: null };
  const stand = {
    store, NAME: '숙제도우미', fs,
    toPage: (m) => pageMsgs.push(m), say: (text) => said.push(text), pushView: () => {},
    confirmCard: () => ({ ask: async (m) => { card.asked.push(m); return card.answer; } }),
    // the file dialog is owned by a window of ours (the 편집 card or the overlay - user 2026-12-01: not a parentless one)
    fileParent: () => 'OWNER',
    dialog: { showOpenDialog: async (owner) => {
      picked.owner = owner;
      return picked.path ? { canceled: false, filePaths: [picked.path] } : { canceled: true, filePaths: [] };
    } },
  };
  const { api } = load(path.join(SRC, 'main.js'), ['askCard', 'removeModel', 'askRemoveTask', 'importFile', 'deleteModel', 'askDeleteChar'], stand);

  // ------------------------------------------------------------ 내 숙제 지우기
  await api.askRemoveTask(mine);
  let m = card.asked.pop();
  t.check('지우기: the card, "\'<name>\' 지우기", how many characters lose it, a red 지우기', m && m.title === "'은동전 모두 쓰기' 지우기"
    && /캐릭터 2명의 목록에서도 빠지고 진행 기록이 같이 지워집니다/.test(m.body) && m.yes === '지우기' && m.danger === true, JSON.stringify(m));
  t.check('...the overlay told a card is up (no clicks under it)', pageMsgs.some((x) => x.type === 'menu' && x.open === true));
  t.check('...취소: nothing changed', !!store.task(mine) && store.rows(A).some((r) => r.id === mine) && store.count(A, mine) === 1);
  card.answer = true;
  await api.askRemoveTask(mine);
  t.check('...지우기: gone from the catalog and every list', !store.task(mine) && !store.rows(A).some((r) => r.id === mine) && !store.rows(B).some((r) => r.id === mine));
  card.answer = false;
  const lone = store.addTask({ name: '혼자', type: 'daily', kind: 'check' }).id;
  await api.askRemoveTask(lone);
  t.check('...in no list: says so', /어느 캐릭터 목록에도 없습니다/.test(card.asked.pop().body));

  // ------------------------------------------------------------ 가져오기
  const before = fs.readFileSync(file, 'utf8');
  const exp = store.exportData();
  exp.chars = [...exp.chars, { id: 'char-00000000-0000-4000-8000-000000000001', name: '창고' }];
  const ef = path.join(dir, 'export.json');
  fs.writeFileSync(ef, JSON.stringify(exp));
  picked.path = null;
  card.asked.length = 0;
  await api.importFile();
  t.check('가져오기: no file picked -> nothing asked, nothing changed', card.asked.length === 0 && fs.readFileSync(file, 'utf8') === before);
  t.check('가져오기: the file dialog has an owner window', picked.owner === 'OWNER');
  picked.path = ef;
  await api.importFile();
  m = card.asked.pop();
  t.check('...a file picked: the card says what replaces what (2 -> 3, the .bak), a red 바꾸기', m && m.title === '가져오기' && /캐릭터 2명/.test(m.body) && /캐릭터 3명/.test(m.body)
    && /before-import\.bak/.test(m.body) && m.danger && m.yes === '바꾸기', JSON.stringify(m));
  t.check('...취소: the data untouched', fs.readFileSync(file, 'utf8') === before && store.view().chars.length === 2);
  card.answer = true;
  await api.importFile();
  t.check('...바꾸기: replaced', store.view().chars.length === 3 && fs.existsSync(`${file}.before-import.bak`));
  fs.writeFileSync(ef, '{nope');
  card.asked.length = 0;
  await api.importFile();
  t.check('...not JSON: said, nothing asked', card.asked.length === 0 && said.some((x) => /JSON 파일이 아닙니다/.test(x)));

  // ------------------------------------------------------------ 캐릭터 삭제 (the same card)
  card.answer = false;
  const c3 = store.view().chars[2].id;
  await api.askDeleteChar(c3);
  m = card.asked.pop();
  t.check('캐릭터 삭제: the same card, 취소 keeps it', m && m.title === '창고 삭제' && m.danger && store.view().chars.length === 3);

  // ------------------------------------------------------------ none left as a second menu
  const src = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  t.check('main.js: no confirmation as a second menu (setTimeout(() => openMenu ...))', !/setTimeout\(\(\) => openMenu/.test(src));

  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(t.done() ? 0 : 1);
})().catch((e) => { t.fail('exception', e); process.exit(1); });
