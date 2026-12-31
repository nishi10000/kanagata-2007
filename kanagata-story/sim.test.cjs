'use strict';

const assert = require('assert');
const sim = require('./sim.js');

function test(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

test('複数案件の同時受注上限と特急割り込み(maxProjects+1)', () => {
  const G = sim.createInitialState();
  assert.strictEqual(sim.getMaxProjects(G, false), 2);
  const r1 = sim.startMainProject(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  const r2 = sim.startMainProject(G, { oemId: 'g1', methodId: 'single', partId: 'heatshield', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r2.ok, true);
  // 3rd normal order must be rejected
  const r3 = sim.startMainProject(G, { oemId: 'g1', methodId: 'single', partId: 'door', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  assert.strictEqual(r3.ok, false);
  // Rush overflow (+1) must be allowed
  const rRush = sim.startMainProject(G, { oemId: 'g1', methodId: 'single', partId: 'door', policyId: 'rush', treatmentId: 'none', dirs: G.draft.dirs }, { isRush: true, ignoreFunds: true });
  assert.strictEqual(rRush.ok, true);
  assert.strictEqual(G.projects.length, 3);
  // 4th even rush must be rejected
  const rRush2 = sim.startMainProject(G, { oemId: 'g1', methodId: 'single', partId: 'hood', policyId: 'rush', treatmentId: 'none', dirs: G.draft.dirs }, { isRush: true, ignoreFunds: true });
  assert.strictEqual(rRush2.ok, false);
});

test('同一工程(machining 2件 vs MC 1台)の機械取り合いと2台目増設による解消', () => {
  const G = sim.createInitialState();
  sim.startMainProject(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  sim.startMainProject(G, { oemId: 'g1', methodId: 'single', partId: 'heatshield', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  G.projects[0].phase = 'machining'; G.projects[0].progress = 50;
  G.projects[1].phase = 'machining'; G.projects[1].progress = 50;
  sim.resolveWeeklyAssignments(G);
  const bottlenecks = G.projects.map(p => p.bottleneck);
  assert.ok(bottlenecks.some(b => b.includes('MC加工')), `expected MC contention bottleneck, got ${JSON.stringify(bottlenecks)}`);

  // Add second MC machine -> contention disappears!
  G.placed.push({ id: G.nextPlaceId++, type: 'mc', c: 2, r: 0 });
  sim.resolveWeeklyAssignments(G);
  assert.ok(G.projects.every(p => !p.bottleneck.includes('MC加工')), 'contention should be cleared with 2 MCs');
});

test('自社プレス機0台時の外部プレス賃借(-15万/週)と自社プレス導入後の解消', () => {
  const G = sim.createInitialState();
  G.money = 500;
  sim.startMainProject(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  const p = G.projects[0];
  p.phase = 'tryout'; p.progress = 100; p.bugs = 5;
  G.milestoneQueue = [];
  const moneyBefore = G.money;
  sim.stepWeek(G, { rng: () => 0.99 });
  assert.ok(p.bottleneck.includes('外部プレス借用'), `expected external press warning, got ${p.bottleneck}`);
  assert.strictEqual(p.reworkCost, 15);
  assert.strictEqual(G.money, moneyBefore - 15);

  // Add own tryout press
  G.placed.push({ id: G.nextPlaceId++, type: 'press', c: 3, r: 0 });
  p.bugs = 5;
  const rwBefore = p.reworkCost;
  sim.stepWeek(G, { rng: () => 0.99 });
  assert.ok(!p.bottleneck.includes('外部プレス借用'));
  assert.strictEqual(p.reworkCost, rwBefore);
});

test('外注ジャンプ(36→54%, 35→85%)で40%/80%ゲートがスキップされない', () => {
  const G1 = sim.createInitialState();
  sim.startMainProject(G1, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G1.draft.dirs });
  G1.milestoneQueue = [];
  const p1 = G1.projects[0];
  p1.progress = 36; p1.phase = 'design'; p1.gatesDone = { dr40: false, fin80: false, shot100: false };
  const res1 = sim.applyOutsource(G1, p1.id, 'local_rough', () => 0.99);
  assert.strictEqual(res1.ok, true);
  assert.strictEqual(p1.progress, 54);
  assert.strictEqual(p1.phase, 'machining');
  assert.ok(G1.milestoneQueue.some(q => q.type === 'dr40' && q.projId === p1.id), 'dr40 gate must be queued');

  const G2 = sim.createInitialState();
  G2.money = 1000;
  sim.startMainProject(G2, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G2.draft.dirs });
  G2.milestoneQueue = [];
  const p2 = G2.projects[0];
  p2.progress = 35; p2.phase = 'design'; p2.gatesDone = { dr40: false, fin80: false, shot100: false };
  sim.applyOutsource(G2, p2.id, 'pro_5ax', () => 0.99);
  sim.applyOutsource(G2, p2.id, 'pro_5ax', () => 0.99);
  assert.ok(p2.progress >= 85);
  const types = G2.milestoneQueue.map(q => q.type);
  assert.deepStrictEqual(types, ['dr40', 'fin80'], `expected [dr40, fin80], got ${JSON.stringify(types)}`);
});

test('文脈連動イベント：軟鋼(g1)の工具トラブルでハイテン文言が出ない／処理なしでは熱処理割れが出ない', () => {
  const G = sim.createInitialState();
  sim.startMainProject(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  const p = G.projects[0];
  p.phase = 'machining'; p.progress = 55; p.treatmentId = 'none';
  for (let i = 0; i < 120; i++) {
    const ev = sim.pickContextualEvent(G, () => (i % 100) / 100);
    if (ev.id === 'tool_break') {
      assert.ok(!ev.msg.includes('ハイテン'), `mild steel tool_break must not mention ハイテン: ${ev.msg}`);
    }
    assert.notStrictEqual(ev.id, 'heat_crack', 'heat_crack must not fire when treatmentId is none');
  }
});

test('年末アワードバランス：1年目G1(29点)で部門賞・1000万円が誤授与されない', () => {
  const G = sim.createInitialState();
  G.year = 1; G.month = 12; G.money = 100;
  G.history.push({ year: 1, month: 10, title: '順送型×ブラケット', oemId: 'g1', total: 29, bugsLeft: 0, delayed: false, stats: { prec: 50, dura: 40 } });
  const aw = sim.evaluateYearAwards(G);
  assert.strictEqual(aw.prize, 0, `expected 0 prize for 29pt G1 mold, got ${aw.prize}`);
  assert.strictEqual(G.awards.length, 0);

  // Qualify for local encouragement award (30pt, no delay, 0 bug)
  G.history.push({ year: 1, month: 11, title: '順送型×遮熱板', oemId: 'g1', total: 31, bugsLeft: 0, delayed: false, stats: { prec: 55, dura: 45 } });
  const aw2 = sim.evaluateYearAwards(G);
  assert.strictEqual(aw2.prize, 120);
  assert.ok(aw2.rows.find(r => r.id === 'local').ours);
  assert.ok(!aw2.rows.find(r => r.id === 'gp').ours);
});

test('配置モード(isBuildMode:true)中は週が一切進まない', () => {
  const G = sim.createInitialState();
  const res = sim.stepWeek(G, { isBuildMode: true });
  assert.strictEqual(res.skipped, true);
  assert.strictEqual(G.week, 1);
  assert.strictEqual(G.month, 4);
  assert.strictEqual(G.year, 1);
});

test('社員教育で指名した社員本人のみが成長する', () => {
  const G = sim.createInitialState();
  G.money = 500; G.rp = 50;
  const s1Before = G.staff[0].des;
  const s2Before = G.staff[1].des;
  const res = sim.trainStaff(G, G.staff[0].id, 'book');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(G.staff[0].des, s1Before + 6);
  assert.strictEqual(G.staff[1].des, s2Before);
});

test('旧v5形式セーブデータ(単一G.project進行中)の完全マイグレーション', () => {
  const legacyV5 = {
    companyName: 'レガシー鉄工',
    year: 2, month: 6, week: 2,
    money: 600, rp: 30, trust: 18, factoryLv: 0,
    placed: [{ id: 1, type: 'cad', c: 0, r: 1 }, { id: 2, type: 'mc', c: 1, r: 0 }],
    staff: [{ id: 1, name: '田中 一郎', job: 'cad', jobLv: { cad: 2 }, des: 25, mac: 18, fin: 16, adj: 16, sal: 16, energy: 90, c: 1, r: 1, tc: 1, tr: 1 }],
    project: {
      type: 'main', title: '順送型×ブラケット', oemId: 'g1', methodId: 'prog', partId: 'bracket',
      policyId: 'normal', treatmentId: 'none', dirs: { tol: 2 }, phase: 'machining', progress: 55,
      stats: { prec: 20, prod: 18, dura: 12, form: 10 }, bugs: 1
    },
    history: [{ year: 1, month: 10, title: '単発×ブラケット', total: 29, bugsLeft: 0 }]
  };
  const migrated = sim.migrateSave(legacyV5);
  assert.strictEqual(migrated.schemaVersion, 6);
  assert.strictEqual(migrated.projects.length, 1);
  assert.strictEqual(migrated.project, undefined);
  assert.strictEqual(migrated.projects[0].title, '順送型×ブラケット');
  assert.strictEqual(migrated.projects[0].gatesDone.dr40, true);
  assert.ok(migrated.staff[0].trait);
  assert.strictEqual(migrated.staff[0].assignedProjId, null);
  assert.strictEqual(migrated.history[0].profit, 0);
});

test('リアルタイムQCD計算：遅延・手戻り費が予想粗利に反映される', () => {
  const G = sim.createInitialState();
  sim.startMainProject(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  const p = G.projects[0];
  p.stats = { prec: 35, prod: 35, dura: 30, form: 30 };
  const qOk = sim.computeProjectQCD(G, p);
  p.reworkCost = 80;
  p.elapsedWeeks = p.deadlineWeeks + 3;
  const qBad = sim.computeProjectQCD(G, p);
  assert.strictEqual(qBad.delayed, true);
  assert.strictEqual(qBad.delayWeeks, 3);
  assert.ok(qBad.estProfit < qOk.estProfit, 'delay and rework should reduce estimated profit');
});

test('序盤0%〜50%の完成時QCD予測が連続的で赤警告4点にならない', () => {
  const G = sim.createInitialState();
  const quote = sim.previewNewProjectQuote(G, G.draft);
  const res = sim.startMainProject(G, G.draft);
  assert.strictEqual(res.ok, true);
  const p = res.project;
  const q0 = sim.computeProjectQCD(G, p);
  assert.strictEqual(q0.isProjected, true);
  assert.ok(q0.estScore >= 18, `expected realistic projected score at 0%, got ${q0.estScore}`);
  assert.ok(Math.abs(q0.estProfit - quote.estProfitStd) <= 220, `0% projected profit (${q0.estProfit}) should align reasonably with quote (${quote.estProfitStd})`);
  // When rework cost hits, projected profit must drop immediately
  p.reworkCost = 100;
  const qAfterRw = sim.computeProjectQCD(G, p);
  assert.strictEqual(qAfterRw.estProfit, q0.estProfit - 100);
});

test('特急オファー(G.rushOffer)の生成・期限切れ・受諾オーバーフロー', () => {
  const G = sim.createInitialState();
  // Fill normal 2 slots
  sim.startMainProject(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  sim.startMainProject(G, { oemId: 'g1', methodId: 'single', partId: 'heatshield', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  assert.strictEqual(G.projects.length, 2);

  // Generate rush offer and test expiry
  const o1 = sim.generateRushOffer(G, () => 0.2);
  assert.ok(o1 && o1.expiresWeeks === 3);
  o1.expiresWeeks = 1;
  G.milestoneQueue = [];
  sim.stepWeek(G, { rng: () => 0.99 });
  assert.strictEqual(G.rushOffer, null);

  // Generate rush offer and accept (should overflow to 3 projects!)
  const o2 = sim.generateRushOffer(G, () => 0.2);
  assert.ok(o2);
  const acc = sim.acceptRushOffer(G);
  assert.strictEqual(acc.ok, true);
  assert.strictEqual(G.projects.length, 3);
  assert.strictEqual(G.projects[2].isRush, true);
  assert.strictEqual(G.rushOffer, null);
});
