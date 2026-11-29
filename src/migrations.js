// migrations.js - homework.json from an older shape to the newest (user 2026-11-30: "지금부터 영속성을 갖기는 해야
// 합니다" - the user's data lives on through every version). The file's `version` is its shape; MIGRATIONS[v] takes a
// version-v object to v + 1, and they run one after another, so a file several versions old comes up step by step.
// Each step is pure (an object in, an object out; no files, no clock) and gets the presets the app has now.
// A new shape = a new step here + a fixture of the old shape in test/fixtures (test/unit/migrate.test.js runs them all).
'use strict';

const SCHEMA = 2;

// The app's tasks whose kind or goal changed in presets edition 2 (user 2026-11-30): what they were in edition 1.
// (Every other task kept its kind and goal - read from the presets as they are.)
const EDITION1 = {
  'default-070aa794-e490-4108-bbe0-0d59994389c8': { kind: 'count', goal: 1 },   // 검은 구멍 -> 검은 구멍 (일일), 수행형
  'default-889916b6-c39e-46d5-bfc1-f9953abf3d16': { kind: 'count', goal: 1 },   // 소환결계 -> 불길한 소환의 결계, 7
  'default-2a974c23-509e-4856-98bc-0fd67bbc9a2e': { kind: 'count', goal: 3 },   // 뱅가드 브리치 -> 수행형 1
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
      const t = ctx.presets.find((p) => p.id === id) || (d.custom || []).find((c) => c.id === id);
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
