// migrations.js - homework.json from an older shape to the newest (user 2026-11-30: "지금부터 영속성을 갖기는 해야
// 합니다" - the user's data lives on through every version). The file's `version` is its shape; MIGRATIONS[v] takes a
// version-v object to v + 1, and they run one after another, so a file several versions old comes up step by step.
// Each step is pure (an object in, an object out; no files, no clock) and gets the presets the app has now.
// A new shape = a new step here + a fixture of the old shape in test/fixtures (test/unit/migrate.test.js runs them all).
'use strict';

const SCHEMA = 3;

// Every app task's kind and goal in presets edition 1 (e7c1732's presets.json, the only edition a v1 file was ever kept
// under). A v1 progress record is stamped with these - never with the presets of the app running the migration: a later
// edition retunes tasks too (11-30: edition 3 made 던전 수행형 - read from today's presets, a v1 던전 2/3 came up done).
const EDITION1 = {
  'default-93c22926-b142-4877-93ea-eee12f398879': { kind: 'check', goal: 1 },   // 일일 미션 보상
  'default-3aa181da-396b-4ac8-8e9f-cfd631dc432b': { kind: 'count', goal: 3 },   // 던전
  'default-070aa794-e490-4108-bbe0-0d59994389c8': { kind: 'count', goal: 1 },   // 검은 구멍
  'default-9f2d47b0-bcf2-4fb5-9c12-beea2dbcd059': { kind: 'count', goal: 1 },   // 검은 덩어리 정화
  'default-8029089a-a168-4b65-bc58-f31c43d0c5d0': { kind: 'count', goal: 1 },   // 아르바이트·사이드 퀘스트
  'default-5174fc3c-7712-4a94-a00d-4291019794e9': { kind: 'count', goal: 3 },   // 연금술
  'default-2e1299f1-19fb-42d0-9dba-cc1445c43757': { kind: 'check', goal: 1 },   // 주간 미션 보상
  'default-238c7f7c-29ee-4bb8-b578-cf86b8018c49': { kind: 'check', goal: 1 },   // 모험가 길드 정기 의뢰
  'default-1d95dd8f-8ffd-46d4-9296-73a3308e29ce': { kind: 'count', goal: 3 },   // 심층 던전
  'default-7d59a2f0-8784-43f3-8bc3-e8eb634f90c8': { kind: 'count', goal: 5 },   // 사냥터
  'default-bed67046-87fc-4c5c-be23-207322a21b78': { kind: 'count', goal: 2 },   // 필드 보스
  'default-47993ff1-7d16-413d-9bc2-951f97c4b373': { kind: 'count', goal: 1 },   // 레이드
  'default-8e1ee540-8d90-43c1-8cd9-4f57dabd917c': { kind: 'count', goal: 1 },   // 어비스
  'default-889916b6-c39e-46d5-bfc1-f9953abf3d16': { kind: 'count', goal: 1 },   // 소환결계
  'default-2a974c23-509e-4856-98bc-0fd67bbc9a2e': { kind: 'count', goal: 3 },   // 뱅가드 브리치
  'default-adc574d9-3787-430e-9fbb-f9bf847fa802': { kind: 'check', goal: 1 },   // 주간 전리품 수령
  'default-ffaeebaf-0c54-49b9-ac18-7d01331183a4': { kind: 'count', goal: 7 },   // 얼음 협곡
  'default-d17cd4de-abe3-4885-820b-7a21bdfce731': { kind: 'check', goal: 1 },   // 주간 납품 스크롤 구매
  'default-f1f2500f-4718-4c4a-a71e-eadd7f90b268': { kind: 'check', goal: 1 },   // 이벤트 출석
  'default-dc82b40d-cb48-49f1-806a-7325ff1c66dc': { kind: 'check', goal: 1 },   // 이벤트 주간 미션
  'default-84cfa867-f18e-40a7-96f5-f9cb844abe42': { kind: 'check', goal: 1 },   // 이벤트 교환
  'default-f83c48b0-b6e1-4b7b-b9af-81ae8e2da6e7': { kind: 'check', goal: 1 },   // 생활 스킬 MAX
};
// 검은 구멍 split in two (edition 2): where the old one was placed, the new 주간 one goes right after it, the same level
const BLACK_HOLE_DAILY = 'default-070aa794-e490-4108-bbe0-0d59994389c8';
const BLACK_HOLE_WEEKLY = 'default-4af18551-b759-4866-91d3-9ee89f337855';

const MIGRATIONS = {
  // 1 -> 2 (e7c1732 -> the 숙제 편집 version): each progress record says the kind and goal it was kept under (k, g) -
  // so a task retuned later keeps done as done (store.js convert) - stamped with what the task was then; 검은 구멍 (주간)
  // placed beside 검은 구멍.
  1(d, ctx) {
    const kindGoal = (id) => {
      if (EDITION1[id]) return EDITION1[id];
      const t = (d.custom || []).find((c) => c.id === id);       // the user's own: as the file has it
      if (!t) return null;
      return { kind: t.kind === 'count' ? 'count' : 'check', goal: t.kind === 'count' ? t.goal : 1 };
    };
    for (const per of Object.values(d.progress || {})) {
      for (const [id, p] of Object.entries(per || {})) {
        if (!p || p.g != null) continue;
        const kg = kindGoal(id);
        if (kg) { p.k = kg.kind; p.g = kg.goal; }
      }
    }
    if (ctx.presets.some((p) => p.id === BLACK_HOLE_WEEKLY)) {
      for (const [cid, list] of Object.entries(d.lists || {})) {
        if (!Array.isArray(list)) continue;
        const i = list.findIndex((e) => e && e.id === BLACK_HOLE_DAILY);
        if (i >= 0 && !list.some((e) => e && e.id === BLACK_HOLE_WEEKLY)) list.splice(i + 1, 0, { id: BLACK_HOLE_WEEKLY, level: list[i].level || 'must' });
        d.lists[cid] = list;
      }
    }
    d.version = 2;
    return d;
  },
  // 2 -> 3 (메모 변형): the user's tasks may now be an app task + a memo (custom entries with `base`). Nothing to change
  // in a v2 file; the version says that an older app must not write over a file that has them (it would read a
  // variant as a plain task and lose that it follows its app task).
  2(d) {
    d.version = 3;
    return d;
  },
};

// raw (parsed JSON) -> { data, from, to } brought to SCHEMA; throws on a shape it cannot read
function migrate(raw, ctx) {
  const from = raw && Number.isInteger(raw.version) ? raw.version : null;
  if (!from || from < 1) throw new Error('알 수 없는 형식');
  if (from > SCHEMA) return { data: raw, from, to: from, newer: true };
  let d = JSON.parse(JSON.stringify(raw));
  for (let v = from; v < SCHEMA; v += 1) {
    if (!MIGRATIONS[v]) throw new Error(`이전 단계 없음: ${v}`);
    d = MIGRATIONS[v](d, ctx);
    if (d.version !== v + 1) throw new Error(`이전 단계 ${v}가 판을 올리지 않음`);
  }
  return { data: d, from, to: SCHEMA, newer: false };
}

module.exports = { SCHEMA, MIGRATIONS, migrate, EDITION1, BLACK_HOLE_DAILY, BLACK_HOLE_WEEKLY };
