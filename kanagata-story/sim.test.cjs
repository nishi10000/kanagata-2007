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
  assert.strictEqual(migrated.schemaVersion, 9);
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

test('初回のG1・順送型・ブラケットは見積りと受注直後の予測がともに黒字で納期内', () => {
  const G = sim.createInitialState();
  const draft = { ...G.draft, oemId: 'g1', methodId: 'prog', partId: 'bracket' };
  const quote = sim.previewNewProjectQuote(G, draft);
  const res = sim.startMainProject(G, draft);
  assert.strictEqual(res.ok, true);
  const p = res.project;
  assert.strictEqual(p.progress, 0);
  assert.strictEqual(p.comboRank, 'S');
  const q = sim.computeProjectQCD(G, p);
  assert.ok(q.estRemWeeks <= p.deadlineWeeks);
  assert.strictEqual(q.delayPenaltyPct, 0);
  assert.ok(quote.estProfitStd > 0 && q.estProfit > 0);
  assert.strictEqual(quote.estRevenueStd - quote.estProfitStd, q.totalCost);
  assert.ok(Math.abs(q.estProfit - quote.estProfitStd) <= 220);
  G.discoveredCombos['prog:bracket'] = 'S';
  G.projects = [];
  const known = sim.previewNewProjectQuote(G, draft);
  assert.strictEqual(known.estRevenueStd, Math.round(quote.estRevenueStd * 1.4));
  assert.ok(known.estProfitStd > quote.estProfitStd && Math.abs(q.estProfit - known.estProfitStd) <= 120);
});

test('2周目に研究・取引先の評価・発見済みの部品別方針を引き継ぐ', () => {
  const carry = {
    ngPlusCount: 1, researched: { night_unmanned: true },
    clientRep: { g1: 36, g2: 12 }, discoveredDirParts: { bracket: true }
  };
  const G = sim.createInitialState(carry);
  assert.strictEqual(G.ngPlusCount, 1);
  assert.deepStrictEqual(G.researched, carry.researched);
  assert.strictEqual(G.clientRep.g1, 36);
  assert.strictEqual(G.clientRep.g2, 12);
  assert.deepStrictEqual(G.discoveredDirParts, carry.discoveredDirParts);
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

test('マルチタイル(2×1/2×2/3×2)回転配置判定と旧セーブ大型化マイグレーション保護', () => {
  const G = sim.createInitialState();
  G.factoryLv = 3; // 10x10
  G.placed = [];
  // 2x1 normal vs rotated (1x2)
  assert.strictEqual(sim.canPlaceAt(G, 9, 0, 'mc5', null, 0), false, '2x1 at col 9 must overflow');
  assert.strictEqual(sim.canPlaceAt(G, 9, 0, 'mc5', null, 1), true, '1x2 rotated at col 9 must fit');
  G.placed.push({ id: 1, type: 'mc5', c: 9, r: 0, rot: 1 });
  assert.ok(sim.getPlacedAt(G, 9, 1), 'rotated 1x2 must occupy (9,1)');
  assert.strictEqual(sim.canPlaceAt(G, 8, 1, 'mc5', null, 0), false, '2x1 at (8,1) overlaps (9,1)');

  // 3x2 rotated (2x3)
  assert.strictEqual(sim.canPlaceAt(G, 0, 8, 'tandem_press', null, 0), true, '3x2 at (0,8) fits in 10x10');
  assert.strictEqual(sim.canPlaceAt(G, 0, 8, 'tandem_press', null, 1), false, '2x3 at (0,8) overflows row 10');

  // Legacy enlarged save migration: 4x4 with servo at (3,3) must safely relocate/refund with zero overlap
  const legacyBig = {
    year: 2, month: 4, week: 1, factoryLv: 0, money: 500,
    placed: [
      { id: 1, type: 'cad', c: 0, r: 0 },
      { id: 2, type: 'servo', c: 3, r: 3 },
      { id: 3, type: 'smart_line', c: 1, r: 1 }
    ]
  };
  const mig = sim.migrateSave(legacyBig);
  assert.strictEqual(mig.schemaVersion, 9);
  const seenCells = new Set();
  mig.placed.forEach(p => {
    sim.getFootprint(p.c, p.r, p.type, p.rot || 0).forEach(fc => {
      assert.ok(fc.c >= 0 && fc.c < 4 && fc.r >= 0 && fc.r < 4, 'migrated facility must be in bounds');
      const k = `${fc.c},${fc.r}`;
      assert.ok(!seenCells.has(k), `overlapping cell after migration: ${k}`);
      seenCells.add(k);
    });
  });
  // If any enlarged item couldn't fit, refund must have increased money above 500
  if (mig.placed.length < 3) assert.ok(mig.money > 500, 'unplaceable enlarged item must refund 100%');
});

test('床塗装ボーナス(安全通路/エポキシ/検査室)と新設備(CMM/真空熱処理炉/ダイスポッティング)', () => {
  const G = sim.createInitialState();
  G.factoryLv = 2; // 8x8
  G.placed = [
    { id: 1, type: 'cad', c: 1, r: 1, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
    { id: 2, type: 'mc', c: 3, r: 1, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] }
  ];
  const baseLayout = sim.computeLayoutBonuses(G);
  // Paint safety aisle next to cad, clean under cad, epoxy under mc
  G.floorPaint['1,2'] = 'safety';
  G.floorPaint['1,1'] = 'clean';
  G.floorPaint['3,1'] = 'epoxy';
  const paintedLayout = sim.computeLayoutBonuses(G);
  assert.ok(paintedLayout.safetyLinkedCount >= 1);
  assert.ok(paintedLayout.aisleSpdMult > 1.0);
  assert.ok(paintedLayout.desBonus >= baseLayout.desBonus + 3);
  assert.ok(paintedLayout.macBonus >= baseLayout.macBonus + 2);

  // Heat furnace 40% treatment discount
  const qNoFurnace = sim.previewNewProjectQuote(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'pvd', dirs: G.draft.dirs });
  G.placed.push({ id: 3, type: 'heat_furnace', c: 5, r: 1, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] });
  const qWithFurnace = sim.previewNewProjectQuote(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'pvd', dirs: G.draft.dirs });
  assert.strictEqual(qWithFurnace.trtCostDiscounted, true);
  assert.ok(qWithFurnace.materialCost < qNoFurnace.materialCost);

  // Spotting press reduces initial tryout bugs at 100%
  G.placed.push({ id: 4, type: 'spotting_press', c: 0, r: 4, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] });
  sim.startMainProject(G, G.draft);
  const p = G.projects[0];
  p.bugs = 3; p.progress = 95; p.gatesDone = { dr40: true, fin80: true, shot100: false };
  sim.advanceProjectProgress(G, p, 10);
  assert.strictEqual(p.bugs, 2, 'spotting_press Lv1 should cut 1 bug at shot100');
});

test('設備Lv強化(XP熟練割引)・アタッチメント2枠・摩耗と一括点検', () => {
  const G = sim.createInitialState();
  G.money = 2000; G.rp = 100;
  const mc = G.placed.find(p => p.type === 'mc');
  const upNoXp = sim.getFacilityUpgradeCost(G, mc);
  mc.xp = upNoXp.reqXp;
  const upDisc = sim.getFacilityUpgradeCost(G, mc);
  assert.strictEqual(upDisc.discounted, true);
  assert.ok(upDisc.cost < upNoXp.cost);
  const upRes = sim.upgradeFacility(G, mc.id);
  assert.strictEqual(upRes.ok, true);
  assert.strictEqual(mc.lv, 2);

  // Equip 2 addons max
  G.researched.addon_coolant = true;
  assert.strictEqual(sim.equipFacilityAddon(G, mc.id, 'atc_mag').ok, true);
  assert.strictEqual(sim.equipFacilityAddon(G, mc.id, 'thru_coolant').ok, true);
  assert.strictEqual(sim.equipFacilityAddon(G, mc.id, 'laser_probe').ok, false, 'max 2 addons allowed');

  // Wear & maintain all
  mc.cond = 40;
  const capWorn = sim.computeMachineCapacities(G).machining;
  const mRes = sim.maintainAllFacilities(G);
  assert.strictEqual(mRes.ok, true);
  assert.strictEqual(mc.cond, 100);
  assert.ok(sim.computeMachineCapacities(G).machining > capWorn);
});

test('社内R&Dツリー開発(初期進捗+6%・部品割引・ギガキャスト解禁)', () => {
  const G = sim.createInitialState();
  G.money = 5000; G.rp = 300; G.factoryLv = 2;
  assert.strictEqual(sim.researchTech(G, 'cad_std').ok, true);
  assert.strictEqual(sim.researchTech(G, 'misumi_contract').ok, true);
  assert.strictEqual(sim.researchTech(G, 'giga_die_rd').ok, true);
  assert.strictEqual(G.unlockedMethods.giga, true);
  const res = sim.startMainProject(G, G.draft);
  assert.strictEqual(res.project.progress, 6, 'cad_std should start projects at 6%');
});

test('社内量産プレス受託(容量消費・8週収入)と顧客ランク＆シリーズ受注ボーナス', () => {
  const G = sim.createInitialState();
  G.money = 2000; G.factoryLv = 2;
  G.placed.push({ id: 99, type: 'press', c: 5, r: 5, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] });
  sim.startMainProject(G, G.draft);
  const p = G.projects[0];
  p.stats = { prec: 40, prod: 45, dura: 40, form: 40 };
  p.bugs = 0; p.phase = 'tryout'; p.progress = 100;
  const done = sim.finishProject(G, p, () => 0.5);
  assert.ok(done.stampingOffer, 'quality die with own press must offer stamping contract');
  const sr = sim.startStampingContract(G, done.stampingOffer);
  assert.strictEqual(sr.ok, true);
  const caps = sim.computeMachineCapacities(G);
  assert.ok(caps.stampingCapUsed > 0 && caps.tryout < caps.rawTryout);
  const moneyBefore = G.money;
  G.milestoneQueue = [];
  sim.stepWeek(G, { rng: () => 0.99 });
  assert.ok(G.money >= moneyBefore + done.stampingOffer.perWeek, 'stamping weekly revenue must be added');

  // Client rank A series bonus
  G.clientRep.g1 = 65; // Rank A
  assert.strictEqual(sim.getClientRankInfo(G, 'g1').rank, 'A');
  G.lastOemId = 'g1'; G.lastPartId = 'bracket';
  const qSeries = sim.previewNewProjectQuote(G, { oemId: 'g1', methodId: 'prog', partId: 'door', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  assert.strictEqual(qSeries.seriesOrder, true);
});

test('国家技能検定(2級→1級第2特性習得)と親方×若手OJT成長', () => {
  const G = sim.createInitialState();
  G.money = 2000; G.rp = 100;
  const s = G.staff[0];
  s.des = 45; s.mac = 40; s.fin = 40; s.adj = 40; // sum=165
  const r1 = sim.challengeCertExam(G, s.id, () => 0.01);
  assert.strictEqual(r1.passed, true);
  assert.strictEqual(s.certLv, 1);
  const r2 = sim.challengeCertExam(G, s.id, () => 0.01);
  assert.strictEqual(r2.passed, true);
  assert.strictEqual(s.certLv, 2);
  assert.ok(s.subTrait && s.subTrait !== s.trait, '1st class cert must grant a distinct 2nd trait');

  // OJT pairing: rookie gains stat on mentor-paired week
  const rookie = G.staff[1];
  rookie.des = 10; rookie.mac = 10; rookie.fin = 10; rookie.adj = 10;
  sim.startMainProject(G, G.draft);
  G.milestoneQueue = [];
  const beforeDes = rookie.des;
  sim.stepWeek(G, { rng: () => 0.05 });
  assert.ok(rookie.des > beforeDes, 'OJT rookie should gain stat when paired with certified mentor');
});

test('金型難易度(★1〜★5)：創業時は★1小物のみ・40万研修で外板非解禁・大型機＋R&Dでドアアウター解禁', () => {
  const G = sim.createInitialState();
  // Initial state: only ★1 parts unlocked
  assert.strictEqual(G.unlockedParts.bracket, true);
  assert.strictEqual(G.unlockedParts.heatshield, true);
  assert.strictEqual(G.unlockedParts.hinge_stay, true);
  assert.strictEqual(G.unlockedParts.door, false, 'door outer must be locked initially');
  assert.strictEqual(G.unlockedParts.hood, false, 'hood outer must be locked initially');
  assert.strictEqual(G.unlockedParts.fender, false, 'fender outer must be locked initially');
  assert.strictEqual(sim.getCompanyTechGrade(G).level, 1);

  // Cheap 40万 'book' training must NOT unlock fender
  G.money = 500; G.rp = 50;
  const trRes = sim.trainStaff(G, G.staff[0].id, 'book');
  assert.strictEqual(trRes.ok, true);
  assert.strictEqual(G.unlockedParts.fender, false, 'book training alone must not unlock ★4 fender');

  // Legacy 4x4 save with door unlocked (no active door project) locks outer panels on migration
  const legacy4x4 = { schemaVersion: 7, factoryLv: 0, money: 500, unlockedParts: { bracket: true, heatshield: true, door: true, hood: true } };
  const mig4x4 = sim.migrateSave(legacy4x4);
  assert.strictEqual(mig4x4.unlockedParts.door, false);
  assert.strictEqual(mig4x4.unlockedParts.hood, false);
  assert.strictEqual(mig4x4.unlockedParts.hinge_stay, true);

  // Quote scaling: ★4 door costs & pays far more than ★1 bracket
  const qSmall = sim.previewNewProjectQuote(G, { oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  const qOuter = sim.previewNewProjectQuote(G, { oemId: 'g1', methodId: 'prog', partId: 'door', policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs });
  assert.ok(qOuter.baseContractPay > qSmall.baseContractPay * 1.8, '★4 door must pay much more than ★1 bracket');
  assert.ok(qOuter.materialCost > qSmall.materialCost * 1.5, '★4 door must have higher die material cost');
  assert.strictEqual(sim.evaluatePartEquipFit(G, 'door').level, 'strained');

  // Upgrading to 6x6 + mc5 + servo + outer_surface_rd unlocks door outer & reaches Lv.4 tech grade!
  G.factoryLv = 1; G.money = 10000; G.rp = 200;
  G.placed.push({ id: 50, type: 'mc5', c: 0, r: 4, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] });
  G.placed.push({ id: 51, type: 'servo', c: 2, r: 4, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] });
  const rdRes = sim.researchTech(G, 'outer_surface_rd');
  assert.strictEqual(rdRes.ok, true);
  assert.strictEqual(G.unlockedParts.door, true, 'door outer should unlock with 6x6 + mc5 + servo + outer_surface_rd');
  assert.strictEqual(sim.getCompanyTechGrade(G).level, 4);
  assert.strictEqual(sim.evaluatePartEquipFit(G, 'door').level, 'master');
});

test('空き通路探索(findFreeFloorTile)と既存セーブ右下つっかえ・設備内スタッフ座標の自動救出', () => {
  const G = sim.createInitialState();
  // Initial staff must NOT overlap initial machines (cad 0,1 / mc 1,0 / polish 2,2 / plant 0,3)
  G.staff.forEach(s => {
    const hit = G.placed.find(p => sim.getFootprint(p.c, p.r, p.type, p.rot || 0).some(fc => fc.c === Math.round(s.c) && fc.r === Math.round(s.r)));
    assert.strictEqual(hit, undefined, `initial staff ${s.name} must not stand inside machine`);
  });

  // findFreeFloorTile avoids placed machines including multi-tile ones
  G.placed.push({ id: 9, type: 'press', c: 2, r: 0, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] });
  const free = sim.findFreeFloorTile(G, 2, 2);
  assert.ok(free.c >= 0 && free.c < 4 && free.r >= 0 && free.r < 4, 'free tile must be inside 4x4 grid');
  const overlap = G.placed.find(p => sim.getFootprint(p.c, p.r, p.type, p.rot || 0).some(fc => fc.c === free.c && fc.r === free.r));
  assert.strictEqual(overlap, undefined, 'findFreeFloorTile must not overlap any machine');

  // Legacy save with stuck bottom-right (3.65, 3.65) and inside-machine (2.0, 2.0) staff gets rescued cleanly
  const stuckSave = {
    schemaVersion: 8,
    factoryLv: 0,
    placed: [
      { id: 1, type: 'cad', c: 0, r: 1, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
      { id: 2, type: 'mc', c: 1, r: 0, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
      { id: 3, type: 'polish', c: 2, r: 2, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
      { id: 4, type: 'plant', c: 0, r: 3, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] }
    ],
    staff: [
      { id: 1, name: '田中 一郎', job: 'cad', c: 3.65, r: 3.65, tc: 3.65, tr: 3.65, des: 20, mac: 15, fin: 14, adj: 15, sal: 16, energy: 100 },
      { id: 2, name: '小林 健二', job: 'mc', c: 2.0, r: 2.0, tc: 2.0, tr: 2.0, des: 13, mac: 22, fin: 17, adj: 14, sal: 16, energy: 100 }
    ]
  };
  const rescued = sim.migrateSave(stuckSave);
  rescued.staff.forEach(s => {
    assert.ok(s.c >= -0.2 && s.c <= 3.2 && s.r >= -0.2 && s.r <= 3.2, `rescued staff ${s.name} must be inside floor bounds, got (${s.c},${s.r})`);
    const hit = rescued.placed.find(p => sim.getFootprint(p.c, p.r, p.type, p.rot || 0).some(fc => fc.c === Math.round(s.c) && fc.r === Math.round(s.r)));
    assert.strictEqual(hit, undefined, `rescued staff ${s.name} must not overlap a machine`);
  });
});

test('成長バランス：初期単発型スタート・4項目バランス監査・創業直後32点インフレ防止', () => {
  const G = sim.createInitialState();
  assert.strictEqual(G.draft.methodId, 'single', 'initial draft should start with single (not S-combo prog)');

  // Un-upgraded Day-1 G1 x single x bracket and G1 x prog x bracket must NOT reach Hof (>=32)
  const runDay1 = (methodId) => {
    const S = sim.createInitialState();
    let seed = 42;
    const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const r = sim.startMainProject(S, { ...S.draft, oemId: 'g1', methodId, partId: 'bracket' });
    const p = r.project; p.leadId = S.staff[0].id; p.leadMult = 1.25;
    let done = null;
    for (let w = 0; w < 25 && !done; w++) {
      const st = sim.stepWeek(S, { rng });
      while (S.milestoneQueue.length) {
        const g = S.milestoneQueue.shift();
        if (g.type === 'dr40') { p.leadId = S.staff[1].id; p.leadMult = 1.25; }
        if (g.type === 'fin80') { p.leadId = S.staff[0].id; p.leadMult = 1.25; }
      }
      if (st.completedMains.length) done = st.completedMains[0];
    }
    return done;
  };
  const dSingle = runDay1('single');
  const dProg = runDay1('prog');
  assert.ok(dSingle && dSingle.record.total < 32 && dSingle.record.isHof === false, `Day-1 single must not Hof, got ${dSingle?.record.total}`);
  assert.ok(dProg && dProg.record.total < 32 && dProg.record.isHof === false, `Day-1 prog without upgrades must not Hof, got ${dProg?.record.total}`);

  // 4-pillar audit: neglecting durability must keep pillar #3 (耐久品証) low even when prec is huge
  const skewed = sim.computeAuditPillars(
    { prec: 120, prod: 45, dura: 4, form: 45 },
    sim.getOem('g1'),
    sim.getPart('bracket'),
    { tol: 2, yield: 2, speed: 2, dura: 2, light: 0, cost: 2, setup: 0, safety: 0 },
    'S',
    0
  );
  assert.ok(skewed.scores[0] >= 9, `high prec should score well in pillar 0, got ${skewed.scores}`);
  assert.ok(skewed.scores[2] <= 6, `neglected dura must keep pillar 2 low, got ${skewed.scores}`);

  // Balanced investment (high stats across all 4 pillars) reaches 32+
  const strong = sim.computeAuditPillars(
    { prec: 56, prod: 32, dura: 34, form: 38 },
    sim.getOem('g1'),
    sim.getPart('bracket'),
    { tol: 2, yield: 2, speed: 2, dura: 2, light: 0, cost: 2, setup: 0, safety: 0 },
    'S',
    0
  );
  assert.ok(strong.estTotal >= 32, `balanced trained die must reach Hof (>=32), got ${strong.estTotal}`);
});

test('優秀認定の段階制限：G1×★1連打は1回まで、★2/G2以上で2〜3回目をカウント', () => {
  const G = sim.createInitialState();
  G.money = 5000;
  const deliverStrong = (oemId, partId) => {
    const res = sim.startMainProject(G, { ...G.draft, oemId, methodId: 'prog', partId }, { ignoreFunds: true });
    const p = res.project;
    p.stats = { prec: 120, prod: 100, dura: 100, form: 110 };
    p.bugs = 0; p.phase = 'tryout'; p.progress = 100;
    return sim.finishProject(G, p, () => 0.5);
  };
  const r1 = deliverStrong('g1', 'bracket');
  assert.strictEqual(r1.record.isHof, true);
  assert.strictEqual(r1.hofCounted, true);
  assert.strictEqual(G.hallOfFameCount, 1);

  const r2 = deliverStrong('g1', 'bracket');
  assert.strictEqual(r2.record.isHof, true);
  assert.strictEqual(r2.hofCounted, false, 'second G1x★1 Hof must NOT increment hallOfFameCount');
  assert.ok(r2.hofCapNote.includes('上限1回'));
  assert.strictEqual(G.hallOfFameCount, 1);

  const r3 = deliverStrong('g1', 'inner_panel'); // ★2
  assert.strictEqual(r3.hofCounted, true);
  assert.strictEqual(G.hallOfFameCount, 2);
});

test('現場トラブルは対象工程・部品でのみ抽選し、保留案件と再処理単独は除外', () => {
  const G = sim.createInitialState();
  sim.startMainProject(G, { ...G.draft, methodId: 'single', partId: 'bracket' });
  const p = G.projects[0];
  G.projects.unshift({ ...p, id: 'held', priority: 'hold', phase: 'tryout', partId: 'door' });
  function incidents(phase, partId, methodId = 'tandem') {
    Object.assign(p, { phase, partId, methodId });
    const ids = new Set();
    for (let i = 0; i < 128; i++) {
      const ev = sim.pickContextualEvent(G, () => i / 128);
      if (!sim.getShopIncident(ev.id) || sim.getShopIncident(ev.id).effect) continue;
      assert.strictEqual(ev.projId, p.id);
      ids.add(ev.id);
    }
    return [...ids].sort();
  }
  assert.deepStrictEqual(incidents('design', 'bracket'), ['mystery_factor', 'quote_crash', 'wrong_part_no']);
  assert.deepStrictEqual(incidents('machining', 'floor'), ['casting_rust', 'wrong_part_no']);
  assert.deepStrictEqual(incidents('finishing', 'floor'), ['casting_rust', 'wrong_destination']);
  const trial = ['pierce_break', 'product_rust', 'prototype_warp', 'trial_stock', 'wrong_destination'];
  assert.deepStrictEqual(incidents('tryout', 'bracket', 'single'), trial);
  assert.deepStrictEqual(incidents('tryout', 'door'), ['draw_split', ...trial]);
  assert.deepStrictEqual(incidents('tryout', 'battery', 'giga'), ['wrong_destination']);
  p.priority = 'hold';
  assert.deepStrictEqual(incidents('tryout', 'door'), []);
});

test('ドロー割れの表面処理成功・精度変化と再改修の費用、別案の調整負荷', () => {
  const G = sim.createInitialState();
  sim.startMainProject(G, { ...G.draft, methodId: 'single', partId: 'bracket' });
  const p = G.projects[0], money = G.money, bugs = p.bugs;
  const [coat, adjust] = sim.getShopIncident('draw_split').choices;
  assert.strictEqual(sim.resolveShopChoice(G, p, coat, () => 0.30), null);
  const follow = sim.resolveShopChoice(G, p, coat, () => 0.29);
  assert.strictEqual(follow.id, 'coat_drift');
  assert.strictEqual(sim.resolveShopChoice(G, p, follow.choices[0]), null);
  assert.strictEqual(sim.resolveShopChoice(G, p, adjust, () => 0), null);
  assert.strictEqual(p.reworkCost, 80 + 80 + 125 + 35);
  assert.strictEqual(G.money, money - p.reworkCost);
  assert.strictEqual(p.bugs, bugs + 3);
});

test('受注前の予測は状態を変更せず、同時案件があっても受注時の粗利と一致', () => {
  const G = sim.createInitialState();
  for (const methodId of ['single', 'prog']) {
    const draft = { ...G.draft, methodId, partId: 'bracket' };
    const before = JSON.stringify(G);
    const { forecast } = sim.startMainProject(G, draft, { previewOnly: true });
    assert.strictEqual(JSON.stringify(G), before);
    const { project } = sim.startMainProject(G, draft);
    assert.strictEqual(forecast.estProfit, project.initialProfit);
    assert.strictEqual(project.initialProfit, sim.computeProjectQCD(G, project).estProfit);
  }
});

test('連鎖トラブルの手戻り明細と受注時粗利はセーブ・納品後も保持', () => {
  const G = sim.createInitialState();
  const {project} = sim.startMainProject(G);
  const next = sim.resolveShopChoice(G, project, sim.getShopIncident('draw_split').choices[0], () => 0);
  sim.resolveShopChoice(G, project, next.choices[0]);
  const saved = sim.migrateSave(JSON.parse(JSON.stringify(G)));
  const { record } = sim.finishProject(saved, saved.projects[0]);
  assert.strictEqual(record.initialProfit, project.initialProfit);
  assert.deepStrictEqual(record.incidentLog.map(e => e.cost), [80,125]);
  assert.strictEqual(record.reworkCost, 205);
  assert.strictEqual(saved.history[0].incidentLog.length, 2);
});

test('業務改善の3件は会社負担・重複なし・保存後も進捗、契約納期、外注単価に反映', () => {
  let g = sim.createInitialState();
  const quote = sim.previewNewProjectQuote(g, g.draft);
  const available = () => Array.from({length:128}, (_,i) => sim.pickContextualEvent(g, () => i/128).id);
  const before = available();
  const money = g.money;
  for (const id of ['macro','access','schedule']) {
    assert.ok(before.includes(id));
    assert.ok(sim.installOfficeUpgrade(g,id));
    assert.ok(!sim.installOfficeUpgrade(g,id));
  }
  assert.strictEqual(g.money, money - 265);
  g = sim.migrateSave(JSON.parse(JSON.stringify(g)));
  assert.ok(!available().some(id => ['macro','access','schedule'].includes(id)));
  const {project:p} = sim.startMainProject(g);
  assert.strictEqual(p.progress,4);
  assert.strictEqual(p.deadlineWeeks,quote.deadlineWeeks+1);
  assert.strictEqual(sim.previewNewProjectQuote(g,g.draft).deadlineWeeks,p.deadlineWeeks);
  const out = sim.applyOutsource(g,p.id,'local_rough',()=>0.9);
  assert.strictEqual(p.extraCost,Math.round(out.opt.cost*0.9));
  assert.strictEqual(g.pendingTickEvents.length,0);
});

test('Excel復旧と係数盲信の損失は対象案件だけに反映', () => {
  const g = sim.createInitialState();
  const {project:p} = sim.startMainProject(g);
  const cash = g.money;
  const blind = sim.getShopIncident('mystery_factor').choices[1];
  sim.resolveShopChoice(g,p,blind,()=>0.5);
  assert.strictEqual(g.money,cash);
  sim.resolveShopChoice(g,p,blind,()=>0.49);
  sim.resolveShopChoice(g,p,sim.getShopIncident('quote_crash').choices[0]);
  assert.strictEqual(p.reworkCost,107);
  assert.strictEqual(g.money,cash-107);
});

test('外注の虚偽報告は発注後のみ。待機中は作業停止、納期は進み、2週後に復帰', () => {
  let g = sim.createInitialState();
  const {project:p} = sim.startMainProject(g);
  assert.strictEqual(g.pendingTickEvents.length,0);
  sim.applyOutsource(g,p.id,'local_rough',()=>0.1);
  const {event} = g.pendingTickEvents.shift();
  assert.deepStrictEqual(event,{id:'vendor_lie',projId:p.id});
  const before = sim.computeProjectQCD(g,p);
  sim.resolveShopChoice(g,p,sim.getShopIncident(event.id).choices[1]);
  assert.strictEqual(sim.computeProjectQCD(g,p).estRemWeeks,before.estRemWeeks+2);
  g = sim.migrateSave(JSON.parse(JSON.stringify(g)));
  const q = g.projects[0];
  assert.ok(!sim.applyOutsource(g,q.id,'local_rough').ok);
  for (let n=1;n<=2;n++) {
    sim.stepWeek(g,{rng:()=>0.9});
    assert.strictEqual(q.progress,p.progress);
    assert.strictEqual(q.elapsedWeeks,n);
    assert.strictEqual(q.waitWeeks,2-n);
  }
  sim.stepWeek(g,{rng:()=>0.9});
  assert.ok(q.progress>p.progress);
});

test('特急オファーの提示金額・納期が受諾後と一致し、方針倍率が二重掛かりしない', () => {
  const g = sim.createInitialState();
  g.unlockedOems.g2 = true;
  g.unlockedParts.floor = true;
  g.clientRep = g.clientRep || {};
  g.clientRep.g2 = 65; // Rank A (payMult 1.16)
  const offer = sim.generateRushOffer(g, () => 0);
  assert.ok(offer);
  const res = sim.acceptRushOffer(g);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.project.baseContractPay, offer.estPay);
  assert.strictEqual(res.project.deadlineWeeks, offer.deadlineWeeks);
  // previewNewProjectQuote でも二重掛けされないこと
  const q = sim.previewNewProjectQuote(g, {
    oemId: offer.oemId,
    methodId: offer.methodId,
    partId: offer.partId,
    policyId: 'rush',
    treatmentId: 'none',
    isRush: true,
    rushPayMult: offer.rushPayMult,
    dirs: g.draft.dirs
  });
  assert.strictEqual(q.baseContractPay, offer.estPay);
});

test('自社プレス機撤去後はstepWeekで量産受託が中止される', () => {
  const g = sim.createInitialState();
  g.placed = g.placed.filter(pl => !['press', 'servo', 'tandem_press', 'giga_cast', 'smart_line'].includes(pl.type));
  g.stampingRuns = [{ id: 1, title: 'テスト量産', oemId: 'g1', weeksLeft: 3, totalWeeks: 8, perWeek: 50, capUsed: 0.7 }];
  const moneyBefore = g.money;
  const res = sim.stepWeek(g, { rng: () => 0.9 });
  assert.strictEqual(g.stampingRuns.length, 0);
  assert.ok(res.triggers.some(t => t.includes('量産受託を中止')));
  assert.ok(g.money <= moneyBefore);
});

test('thru_coolantアタッチメントのtoolBreakMultがpickContextualEventのtool_break候補に反映される', () => {
  const g = sim.createInitialState();
  const { project: p } = sim.startMainProject(g);
  p.phase = 'machining';
  p.progress = 45;
  const mc = g.placed.find(pl => pl.type === 'mc');
  assert.ok(mc);

  // 未装着時は toolBreakMult === 1.0 で高乱数(0.7)でも tool_break が候補に入る
  assert.strictEqual(sim.computeLayoutBonuses(g).toolBreakMult, 1.0);
  const picksNoAddon = [];
  for (let i = 0; i < 60; i++) {
    let j = 0;
    const u = i / 60;
    const ev = sim.pickContextualEvent(g, () => (j++ === 0 ? 0.7 : u));
    picksNoAddon.push(ev.id);
  }
  assert.ok(picksNoAddon.includes('tool_break'));

  // thru_coolant 装着時は toolBreakMult === 0.5 になり、0.7 >= 0.5 なら候補に入らない
  mc.addons = ['thru_coolant'];
  assert.strictEqual(sim.computeLayoutBonuses(g).toolBreakMult, 0.5);
  const picksWithAddon = [];
  for (let i = 0; i < 60; i++) {
    let j = 0;
    const u = i / 60;
    const ev = sim.pickContextualEvent(g, () => (j++ === 0 ? 0.7 : u));
    picksWithAddon.push(ev.id);
  }
  assert.ok(!picksWithAddon.includes('tool_break'));
  // rng 0.2 < 0.5 のときは候補に入りうる
  const picksLow = [];
  for (let i = 0; i < 60; i++) {
    let j = 0;
    const u = i / 60;
    const ev = sim.pickContextualEvent(g, () => (j++ === 0 ? 0.2 : u));
    picksLow.push(ev.id);
  }
  assert.ok(picksLow.includes('tool_break'));
});

test('副特性(subTrait)のfirefighterが納期見込み計算に反映される', () => {
  const g1 = sim.createInitialState();
  const { project: p1 } = sim.startMainProject(g1, { ...g1.draft }, { isRush: true });
  g1.staff.forEach(s => { s.trait = 'cad_ace'; s.subTrait = null; });
  const projWithout = sim.estimateCompletionProjection(g1, p1);

  const g2 = sim.createInitialState();
  const { project: p2 } = sim.startMainProject(g2, { ...g2.draft }, { isRush: true });
  g2.staff.forEach(s => { s.trait = 'cad_ace'; s.subTrait = null; });
  g2.staff[0].subTrait = 'firefighter';
  const projWith = sim.estimateCompletionProjection(g2, p2);

  assert.ok(projWith.estRemWeeks < projWithout.estRemWeeks);
});

test('自社プレス機判定がm3ミッション・checkUnlocks・量産枠で一貫している', () => {
  const g = sim.createInitialState();
  g.placed = [{ id: 1, type: 'smart_line', c: 0, r: 0, rot: 0, lv: 1, cond: 100 }];
  g.history = [{ id: 1, profit: 10, delayed: false }];
  assert.strictEqual(sim.computeMachineCapacities(g).hasOwnPress, true);
  assert.ok(sim.getMaxStampingSlots(g) >= 1);
  const mDone = sim.checkMissions(g);
  assert.ok(mDone.some(m => m.id === 'm3'));
  sim.checkUnlocks(g);
  assert.strictEqual(g.unlockedParts.inner_panel, true);

  const gSpot = sim.createInitialState();
  gSpot.placed = [{ id: 1, type: 'spotting_press', c: 0, r: 0, rot: 0, lv: 1, cond: 100 }];
  gSpot.history = [{ id: 1, profit: 10, delayed: false }];
  assert.strictEqual(sim.computeMachineCapacities(gSpot).hasOwnPress, false);
  assert.strictEqual(sim.getMaxStampingSlots(gSpot), 0);
  const mSpot = sim.checkMissions(gSpot);
  assert.ok(!mSpot.some(m => m.id === 'm3'));
  sim.checkUnlocks(gSpot);
  assert.strictEqual(Boolean(gSpot.unlockedParts.inner_panel), false);
});

function reloadLedger(g) {
  return sim.migrateSave(JSON.parse(JSON.stringify(g)));
}

test('型番号は同名でも別。プレビュー100回と受注失敗では採番しない', () => {
  const g = sim.createInitialState();
  const original = JSON.stringify(g);
  for (let i = 0; i < 100; i++) sim.startMainProject(g, g.draft, { previewOnly: true });
  assert.ok(!sim.startMainProject(g, g.draft, { materialCost: 99999 }).ok);
  assert.strictEqual(JSON.stringify(g), original);
  const a = sim.startMainProject(g).project, b = sim.startMainProject(g).project;
  assert.strictEqual(a.title, b.title);
  assert.deepStrictEqual([a.dieId,b.dieId], ['D-0001','D-0002']);
  assert.deepStrictEqual(g.dies, {});
  sim.finishProject(g,b);
  assert.strictEqual(g.dies[b.dieId].sourceProjectId,b.id);
  const snapshot = JSON.stringify(g);
  assert.throws(() => sim.finishProject(g,b));
  assert.strictEqual(JSON.stringify(g),snapshot);
  const spot = sim.startSpotProject(g,'repair').project;
  assert.ok(!spot.dieId && !spot.quoteAtOrder);
  assert.strictEqual(reloadLedger(g).nextProjId,4);
  const large = sim.createInitialState();
  large.nextProjId = 10001;
  assert.strictEqual(sim.startMainProject(large).project.dieId,'D-10001');
});

test('通常・シリーズ・特急・低単価の受注時見積りを確定し、変更や再読込から保護', () => {
  for (const mode of ['normal','series','rush','lowball']) {
    const g = sim.createInitialState();
    if (mode === 'series') {
      g.clientRep.g1 = 999;
      g.lastOemId = 'g1'; g.lastPartId = 'seat';
    }
    const opts = { isRush:['rush','lowball'].includes(mode), isLowball:mode === 'lowball' };
    const preview = sim.startMainProject(g,g.draft,{ ...opts, previewOnly:true }).forecast;
    const p = sim.startMainProject(g,g.draft,opts).project;
    assert.strictEqual(p.isSeriesOrder, mode === 'series');
    const q = JSON.parse(JSON.stringify(p.quoteAtOrder));
    assert.strictEqual(q.orderWeek,12);
    assert.strictEqual(q.profit,preview.estProfit);
    assert.strictEqual(q.revenue,preview.estRevenue);
    assert.strictEqual(q.profit,q.revenue-q.material-q.extra-q.labor-q.rework);
    p.dirs.tol++; p.deadlineWeeks++; p.reworkCost += 80; p.extraCost += 10;
    p.treatmentId = 'nitride'; p.baseContractPay += 55;
    const restored = reloadLedger(g);
    restored.year = 2; restored.month = 1; restored.week = 1;
    const delivered = sim.finishProject(restored,restored.projects[0]).record;
    assert.strictEqual(delivered.deliveredWeek,48);
    assert.deepStrictEqual(delivered.quoteAtOrder,q);
    restored.nextProjId = 1;
    const after = reloadLedger(restored);
    assert.strictEqual(after.nextProjId,2);
    assert.deepStrictEqual(after.history[0].quoteAtOrder,q);
    assert.deepStrictEqual(after.dies,restored.dies);
  }
});

test('版8の製作中だけに型番号を付与。履歴と不明な見積もりを復元しない', () => {
  const g = sim.createInitialState();
  g.schemaVersion = 8; delete g.dies; delete g.nextEventSeq;
  g.projects = [{type:'main',progress:52,initialProfit:98},{type:'spot',id:1}];
  g.history = [{title:'旧型',profit:50,year:1}];
  const migrated = reloadLedger(g);
  const p = migrated.projects[0];
  assert.strictEqual(p.dieId,'D-0002');
  assert.strictEqual(p.quoteAtOrder,null);
  assert.strictEqual(p.initialProfit,98);
  assert.ok(p.partialRecord && !migrated.history[0].dieId);
  sim.finishProject(migrated,p);
  const after = reloadLedger(reloadLedger(migrated));
  assert.strictEqual(after.history[0].quoteAtOrder,null);
  assert.deepStrictEqual(Object.keys(after.dies),['D-0002']);
  assert.deepStrictEqual(sim.createInitialState(after).dies,{});
});

test('新しい版、重複ID、不正な収支、履歴と台帳の不一致は読み込まない', () => {
  const g = sim.createInitialState();
  const p = sim.startMainProject(g).project;
  assert.throws(() => reloadLedger({...g,schemaVersion:10}));
  assert.throws(() => reloadLedger({...g,projects:[p,p]}));
  p.quoteAtOrder.profit++;
  assert.throws(() => reloadLedger(g));
  p.quoteAtOrder.profit--;
  sim.finishProject(g,p);
  assert.throws(() => reloadLedger({...g,dies:{}}));
  assert.throws(() => reloadLedger({...g,history:[]}));
  g.history[0].profit++;
  assert.throws(() => reloadLedger(g));
});

test('工程の指名と実際の配属を区別し、同じ社員を複数案件に二重計上しない', () => {
  const g = sim.createInitialState();
  const a = sim.startMainProject(g).project, b = sim.startMainProject(g).project;
  const [lead, worker] = g.staff;
  assert.ok(sim.assignPhaseLead(g, a, 'design', lead.id));
  assert.strictEqual(a.leadMult, 1.25);
  assert.ok(sim.assignPhaseLead(g, b, 'design', lead.id));
  assert.strictEqual(b.leadMult, 1.15);
  lead.assignedProjId = b.id;
  worker.assignedProjId = a.id;
  sim.stepWeek(g, {rng: () => 0.9});
  assert.deepStrictEqual(a.phaseLeads.design, {staffId: lead.id, name: lead.name});
  assert.deepStrictEqual(a.workByPhase.design.byStaff, {[worker.id]: {name: worker.name, weeks: 1}});
  assert.strictEqual(b.workByPhase.design.byStaff[lead.id].weeks, 1);
  assert.strictEqual(a.workByPhase.design.personWeeks + b.workByPhase.design.personWeeks, 2);
});

test('40%境界は設計週。外注で40%と80%を飛び越えても架空の人週を作らない', () => {
  const g = sim.createInitialState();
  const p = sim.startMainProject(g).project;
  p.progress = 39;
  sim.stepWeek(g, {rng: () => 0.9});
  assert.strictEqual(p.phase, 'machining');
  assert.deepStrictEqual(Object.keys(p.workByPhase), ['design']);
  assert.strictEqual(p.workByPhase.design.workedWeeks, 1);
  assert.strictEqual(p.workByPhase.design.personWeeks, 2);

  const other = sim.createInitialState();
  const q = sim.startMainProject(other).project;
  q.progress = 35;
  for (let i = 0; i < 2; i++) assert.ok(sim.applyOutsource(other, q.id, 'pro_5ax', () => 0.99).ok);
  assert.strictEqual(q.phase, 'finishing');
  assert.deepStrictEqual(q.workByPhase, {});
  sim.assignPhaseLead(other, q, 'machining', other.staff[0].id);
  sim.assignPhaseLead(other, q, 'finishing', other.staff[1].id);
  const restored = reloadLedger(other).projects[0];
  assert.strictEqual(restored.phaseLeads.machining.name, other.staff[0].name);
  assert.strictEqual(restored.phaseLeads.finishing.name, other.staff[1].name);
  assert.deepStrictEqual(restored.workByPhase, {});
});

test('外注待ち・保留・人員不足を別々に数え、停止中は記録しない', () => {
  const g = sim.createInitialState();
  const p = sim.startMainProject(g).project;
  g.paused = true;
  sim.stepWeek(g);
  assert.deepStrictEqual(p.workByPhase, {});
  g.paused = false;
  p.priority = 'hold'; p.waitWeeks = 1;
  sim.stepWeek(g); sim.stepWeek(g);
  p.priority = 'normal'; g.staff = [];
  sim.stepWeek(g);
  assert.deepStrictEqual(p.workByPhase.design, {workedWeeks:0, personWeeks:0, byStaff:{},
    holdWeeks:1, vendorWaitWeeks:1, unstaffedWeeks:1});
  assert.strictEqual(p.elapsedWeeks, 3);
});

test('旧版9は過去の指名を推定せず、再開後のトライ人週を納品時に独立保存', () => {
  const old = sim.createInitialState();
  const p = sim.startMainProject(old).project;
  p.phase = 'tryout'; p.progress = 100; p.bugs = 2; p.elapsedWeeks = 7;
  p.leadId = old.staff[0].id;
  delete p.phaseLeads; delete p.workByPhase; delete p.workStartElapsed;
  let g = reloadLedger(old);
  sim.stepWeek(g, {rng: () => 0.9});
  g = reloadLedger(g);
  const active = g.projects[0], worker = g.staff[0];
  const {record} = sim.stepWeek(g, {rng: () => 0.9}).completedMains[0];
  assert.strictEqual(record.workStartElapsed,7);
  assert.strictEqual(record.elapsedWeeks,9);
  assert.deepStrictEqual(record.phaseLeads,{});
  assert.strictEqual(record.workByPhase.tryout.workedWeeks,2);
  assert.strictEqual(record.workByPhase.tryout.personWeeks,4);
  const name = worker.name;
  worker.name = '変更後';
  active.workByPhase.tryout.byStaff[worker.id].weeks++;
  assert.deepStrictEqual(reloadLedger(g).history[0].workByPhase.tryout.byStaff[worker.id],{name,weeks:2});
});

test('強行出荷では未作業のトライを加算せず、退職した指名者の氏名を保持', () => {
  const g = sim.createInitialState(), p = sim.startMainProject(g).project;
  const staff = g.staff[0], name = staff.name;
  sim.assignPhaseLead(g,p,'finishing',staff.id);
  p.phase = 'tryout'; p.progress = 100; p.bugs = 3;
  const {record} = sim.finishProject(g,p);
  p.phaseLeads.finishing.name = '変更後';
  g.staff.shift();
  assert.strictEqual(record.workByPhase.tryout, undefined);
  assert.strictEqual(reloadLedger(g).history[0].phaseLeads.finishing.name,name);
});

function advanceLife(g,n) {
  for(let i=0;i<n;i++) sim.stepWeek(g,{rng:()=>0.99});
}
function dieShop() {
  const g=sim.createInitialState();
  g.money=30000; g.rp=100;
  const p=sim.startMainProject(g).project;
  sim.assignPhaseLead(g,p,'design',1);
  p.phase='tryout'; p.progress=100; p.bugs=2;
  sim.finishProject(g,p,()=>0.99);
  g.milestoneQueue=[];
  return g;
}

test('連鎖イベントの定義・保存失敗時の再試行・二重決済防止',()=>{
  for(const items of [[{id:'a'},{id:'a'}],[{id:'a',weight:-1}],
    [{id:'a',choices:[{id:'b'},{id:'b'}]}],[{id:'a',choices:[{next:'b'}]}],
    [{id:'a',choices:[{next:'a'}]}]]) assert.throws(()=>sim.validateIncidents(items));
  const g=sim.createInitialState(), p=sim.startMainProject(g).project;
  const a=sim.beginIncident(g,'draw_split',p.id,()=>0.1);
  const next=sim.resolveIncident(g,a.instanceId,'coat');
  assert.deepStrictEqual(next,sim.resolveIncident(g,a.instanceId,'coat'));
  assert.strictEqual(p.reworkCost,0);
  assert.strictEqual(sim.resolveIncident(next,a.instanceId,'coat'),null);
  const done=sim.resolveIncident(reloadLedger(next),next.activeIncident.instanceId,'express');
  assert.strictEqual(g.money-done.money,205);
  assert.deepStrictEqual(done.projects[0].incidentLog.map(e=>e.choiceId),['coat','express']);
  const h=sim.finishProject(done,done.projects[0]).record;
  assert.strictEqual(sim.variance(h).reduce((n,r)=>n+r[1],0),h.profit-h.quoteAtOrder.profit);
  assert.deepStrictEqual(sim.variance(h).find(r=>r[0]==='手戻り費'),['手戻り費',-205]);
  assert.strictEqual(sim.previousDie(done,g.draft),h);
  assert.ok(!sim.previousDie(done,{...g.draft,partId:'door'}));
});

test('不況以外の修理は契約終了後・12週以降、失効・辞退から48週、信用不変',()=>{
  const g=dieShop(), trust=g.trust;
  g.year=4; // 4年4月から6年夏まで、不況をまたがない期間で確認
  g.history[0].deliveredWeek=sim.weekIndex(g);
  g.royalties=[{dieId:'D-0001',weeksLeft:14,perWeek:1}];
  advanceLife(g,13); assert.strictEqual(g.serviceOrders.length,0);
  advanceLife(g,1); assert.strictEqual(g.serviceOrders.length,1);
  advanceLife(g,4); assert.strictEqual(g.serviceOrders[0].state,'expired');
  advanceLife(g,47); assert.strictEqual(g.serviceOrders.length,1);
  advanceLife(g,1); assert.ok(sim.answerService(g,2,'decline'));
  assert.strictEqual(g.trust,trust);
  advanceLife(g,47); assert.strictEqual(g.serviceOrders.length,2);
});

test('社内修理は保留中に進まず枠を消費。再開後の入金は一度だけ',()=>{
  let g=dieShop();
  advanceLife(g,12);
  const money=g.money, t=g.serviceOrders[0].terms;
  assert.ok(sim.answerService(g,1,'internal'));
  assert.ok(!sim.answerService(g,1,'internal'));
  assert.ok(!sim.moveDie(g,'D-0001','visit'));
  g.projects[0].priority='hold';
  advanceLife(g,1);
  assert.strictEqual(g.projects[0].weeksLeft,t.weeks);
  g=reloadLedger(g); g.projects[0].priority='normal';
  advanceLife(g,t.weeks);
  assert.strictEqual(g.money,money+t.pay-t.cost);
  assert.strictEqual(g.serviceOrders[0].state,'settled');
  assert.strictEqual(g.history.length,1);
  assert.strictEqual(g.dies['D-0001'].state,'active');
  assert.ok(!sim.answerService(reloadLedger(g),1,'external'));
});

test('保管型の補給品は満枠でも外注可、遅延・保管復帰・廃型',()=>{
  let g=dieShop();
  assert.ok(sim.moveDie(g,'D-0001','store'));
  advanceLife(g,12);
  sim.startMainProject(g); sim.startMainProject(g);
  assert.strictEqual(g.serviceOrders[0].terms.kind,'補給品製作');
  assert.ok(!sim.answerService(g,1,'internal'));
  assert.ok(sim.answerService(g,1,'external',()=>0));
  advanceLife(g,3); g=reloadLedger(g);
  assert.strictEqual(g.serviceOrders[0].weeksLeft,1);
  advanceLife(g,1);
  assert.strictEqual(g.dies['D-0001'].state,'stored');
  assert.ok(sim.moveDie(g,'D-0001','scrap'));
  advanceLife(g,60); assert.strictEqual(g.serviceOrders.filter(o=>o.dieId==='D-0001').length,1);
});

test('OJTと標準書は退職後も有効。担当不在で外注加工の保守費が発生',()=>{
  for(const action of ['mentor','manual','none']) {
    let g=dieShop(); g.office.macro=true;
    assert.ok(sim.personnel(g,'owner',1));
    assert.ok(sim.personnel(g,'notice',1));
    if(action!=='none') assert.ok(sim.personnel(g,action,1,2));
    advanceLife(g,11); g=reloadLedger(g);
    assert.strictEqual(g.staff.length,2);
    advanceLife(g,1);
    assert.strictEqual(g.staff.length,1);
    assert.strictEqual(g.retirees[0].name,g.history[0].phaseLeads.design.name);
    assert.strictEqual(g.serviceOrders[0].terms.weeks,action==='none'?3:2);
    assert.strictEqual(sim.outsourceCost(g,{cost:100}),action==='manual'?100:110);
  }
});

test('担当交代と交渉は客先評価を維持。外注単価と報告実績は業者別',()=>{
  const g=dieShop(), before=sim.buyer(g,'g1'), rep=g.clientRep.g1;
  g.year+=2; g.draft.negotiated=true;
  assert.notDeepStrictEqual(sim.buyer(g,'g1'),before);
  const q=sim.previewNewProjectQuote(g,g.draft), p=sim.startMainProject(g).project;
  assert.strictEqual(q.baseContractPay,p.baseContractPay);
  assert.strictEqual(q.deadlineWeeks,p.deadlineWeeks);
  assert.strictEqual(g.clientRep.g1,rep);
  g.vendorIndex=1;
  assert.ok(sim.applyOutsource(g,p.id,'local_rough',()=>0.1).ok);
  assert.strictEqual(g.vendorStats[1].late,0);
  g.vendorIndex=2;
  sim.applyOutsource(g,p.id,'local_rough',()=>0.1);
  assert.strictEqual(reloadLedger(g).vendorStats[2].incorrect,1);
});

test('海外移管は1件、輸送・現地トライ後だけ入金。再読込で錆判定を維持',()=>{
  for(const route of ['visit','local']) {
    let g=dieShop();
    advanceLife(g,12);
    assert.ok(sim.moveDie(g,'D-0001',route,()=>0.2));
    assert.strictEqual(g.serviceOrders[0].state,'expired');
    advanceLife(g,3); g=reloadLedger(g);
    assert.strictEqual(g.dies['D-0001'].state,'shipping');
    advanceLife(g,1);
    assert.strictEqual(g.transfer.paid,route==='visit'?260:110);
    assert.strictEqual(g.dies['D-0001'].state,'transferred');
    const money=g.money;
    advanceLife(g,1); assert.strictEqual(g.money,money);
    assert.ok(!sim.moveDie(g,'D-0001','visit'));
  }
});

test('社内修理の人員見通しは実配分に一致し、受注前の状態を変えない',()=>{
  const g=dieShop();
  advanceLife(g,12);
  const p=sim.startMainProject(g).project, o=g.serviceOrders[0];
  const before=JSON.stringify(g);
  const preview=sim.previewService(g,o);
  assert.strictEqual(JSON.stringify(g),before);
  assert.strictEqual(preview.staff,1);
  assert.deepStrictEqual(preview.affected,[{name:p.title,before:2,after:1,left:p.deadlineWeeks}]);
  g.staff.forEach(s=>s.assignedProjId=p.id);
  assert.strictEqual(sim.previewService(g,o).staff,0);
  g.staff.forEach(s=>s.assignedProjId=null);
  assert.ok(sim.answerService(g,o.id,'internal'));
  sim.resolveWeeklyAssignments(g);
  assert.strictEqual(g.projects.at(-1).assignedStaffIds.length,preview.staff);
});

test('旧料金の依頼を再開しても見積を維持。修理の差引は精算後のみ合算',()=>{
  const g=dieShop();
  advanceLife(g,12);
  g.serviceOrders[0].terms.cost=30;
  const saved=reloadLedger(g);
  const money=saved.money;
  assert.ok(sim.answerService(saved,1,'internal'));
  assert.strictEqual(saved.money,money-30);
  assert.strictEqual(sim.serviceBalance(saved),0);
  advanceLife(saved,3);
  assert.strictEqual(sim.serviceBalance(saved),125);
  assert.strictEqual(sim.serviceBalance(saved,'D-0002'),0);
});

function veteranShop(n=3) {
  const g=dieShop();
  for(let i=1;i<n;i++){
    const p=sim.startMainProject(g).project;
    sim.assignPhaseLead(g,p,'design',1);
    p.phase='tryout'; p.progress=100; p.bugs=2;
    sim.finishProject(g,p,()=>0.99);
  }
  g.milestoneQueue=[];
  return g;
}

test('担当経験と指導実績で昇進し二重加算せず、年齢は48週で更新',()=>{
  const g=veteranShop(10),s=g.staff[0],sal=s.sal,age=sim.career(g,s).age;
  assert.ok(!sim.personnel(dieShop(),'promote',1));
  assert.ok(sim.personnel(g,'promote',1));
  assert.ok(!sim.personnel(g,'promote',1));
  const adj=g.staff[1].adj;
  assert.ok(sim.personnel(g,'mentor',1,2));
  assert.strictEqual(g.staff[1].adj,adj+2);
  assert.ok(!sim.personnel(g,'mentor',1,2));
  assert.ok(sim.personnel(g,'promote',1));
  assert.ok(!sim.personnel(g,'promote',1));
  assert.strictEqual(s.sal,sal+6);
  advanceLife(g,48);
  assert.strictEqual(sim.career(g,s).age,age+1);
  assert.strictEqual(sim.career(reloadLedger(g),s).title,'工長');
});

test('退職予定の取消、再雇用費、社員枠、再入社後の資格・担当・社員番号',()=>{
  let g=dieShop();
  g.staff[0].certLv=2;
  assert.ok(sim.personnel(g,'notice',1));
  assert.ok(sim.personnel(g,'retain',1));
  advanceLife(g,12); assert.strictEqual(g.retirees.length,0);
  sim.personnel(g,'notice',1);
  advanceLife(g,12); g=reloadLedger(g);
  g.money=79; assert.ok(!sim.alumni(g,'rehire',1));
  g.money=80; g.staff.push({id:3},{id:4});
  assert.ok(!sim.alumni(g,'rehire',1));
  g.staff.splice(1);
  assert.ok(sim.alumni(g,'rehire',1));
  assert.ok(!sim.alumni(g,'rehire',1));
  assert.strictEqual(g.money,0);
  const s=reloadLedger(g).staff.find(a=>a.id===1);
  assert.strictEqual(s.certLv,2);
  assert.strictEqual(sim.career(g,s).count,1);
  assert.strictEqual(sim.career(g,s).elapsed,0);
});

test('独立した元社員は経験した型のみ2週で修理し、独立から8年後に一度だけ相談',()=>{
  let g=veteranShop();
  assert.ok(!sim.personnel(g,'independent',1));
  sim.personnel(g,'promote',1);
  assert.ok(sim.personnel(g,'independent',1));
  advanceLife(g,12);
  assert.ok(!sim.alumni(g,'rehire',1));
  assert.ok(!sim.partner(g,'D-9999'));
  const t=g.serviceOrders[0].terms;
  assert.ok(sim.answerService(g,1,'partner',()=>0));
  assert.strictEqual(g.serviceOrders[0].cost,t.outside-20);
  advanceLife(g,2);
  assert.strictEqual(g.serviceOrders[0].state,'settled');
  advanceLife(g,381); assert.ok(!g.retirees[0].called);
  advanceLife(g,1); g=reloadLedger(g);
  assert.ok(g.retirees[0].called);
  advanceLife(g,4);
  assert.strictEqual(g.journal.filter(e=>e.text.includes('経営相談')).length,1);
  for(const [action,cost] of [['acquire',500],['support',120],['pass',0],['rehire',80]]) {
    const copy=reloadLedger(g),money=copy.money;
    assert.ok(sim.alumni(copy,action,1));
    assert.strictEqual(copy.money,money-cost);
    assert.ok(!sim.alumni(copy,action,1));
    const shop=sim.partner(copy,'D-0001');
    if(action==='acquire') assert.strictEqual(sim.partnerCost(t,shop),t.outside-45);
    if(action==='support') assert.strictEqual(copy.trust,g.trust+8);
    if(action==='pass'||action==='rehire') assert.ok(!shop);
  }
});

test('旧社員の不明な年齢を補わず、旧退職者のIDを予約。年表は再読込で重複せず周回で初期化',()=>{
  const g=dieShop();
  delete g.journal; delete g.staff[0].birthWeek; delete g.staff[0].joinedWeek;
  g.retirees=[{name:'旧社員',id:8,week:12}];
  const old=reloadLedger(g);
  assert.strictEqual(sim.career(old,old.staff[0]).age,null);
  assert.ok(!sim.alumni(old,'rehire',8));
  assert.strictEqual(old.nextStaffId,9);
  assert.deepStrictEqual(sim.chronicle(reloadLedger(old)),sim.chronicle(old));
  assert.strictEqual(sim.chronicle(old).filter(e=>e.category==='納品').length,1);
  assert.strictEqual(sim.chronicle(sim.createInitialState(old)).length,1);
});

function referralShop() {
  const g=veteranShop(2);
  g.unlockedOems.g2=true;
  advanceLife(g,96);
  return reloadLedger(g);
}

test('個人信頼と購買課長の交渉優遇は会社評価と独立。受注時の担当を交代後も保持',()=>{
  const g=veteranShop(2), b=sim.buyer(g,'g1');
  assert.strictEqual(b.score,2);
  assert.strictEqual(b.role,'購買課長');
  const d={...g.draft,negotiated:true};
  const q=sim.previewNewProjectQuote(g,d);
  const normal=sim.previewNewProjectQuote(g,g.draft);
  assert.ok(Math.abs(q.baseContractPay-normal.baseContractPay*1.17)<=1);
  const rep=g.clientRep.g1;
  g.year=2;g.month=12;g.week=4;
  const p=sim.startMainProject(g,d).project;
  assert.strictEqual(p.baseContractPay,sim.previewNewProjectQuote(g,d).baseContractPay);
  assert.ok(p.baseContractPay>q.baseContractPay);
  advanceLife(g,1);
  assert.strictEqual(g.clientRep.g1,rep);
  assert.strictEqual(sim.buyer(g,'g1').score,0);
  assert.notStrictEqual(sim.buyer(g,'g1').name,b.name);
  p.phase='tryout';p.elapsedWeeks=p.deadlineWeeks+1;
  const h=sim.finishProject(g,p).record;
  assert.strictEqual(h.quoteAtOrder.buyerName,b.name);
  assert.strictEqual(g.contacts[b.key].score,1);
  assert.strictEqual(sim.buyer(g,'g1').score,0);
  advanceLife(g,12);
  assert.ok(!g.contacts[b.key].destination);
});

test('異動後12週で転職し、認定取得後に一度だけ提示。見積プレビューは状態を変えない',()=>{
  const g=veteranShop(2);
  advanceLife(g,95);
  assert.ok(!g.contacts['g1-0'].destination);
  advanceLife(g,1);
  assert.strictEqual(g.contacts['g1-0'].destination,'g2');
  assert.ok(!g.referral);
  g.unlockedOems.g2=true;
  advanceLife(g,1);
  const a=g.referral,before=JSON.stringify(g);
  const q=sim.previewNewProjectQuote(g,a.draft);
  assert.strictEqual(a.terms.baseContractPay,Math.round(q.baseContractPay*1.15));
  for(let i=0;i<20;i++)assert.ok(sim.referralQuote(g).forecast);
  assert.strictEqual(JSON.stringify(g),before);
  const preview=sim.referralQuote(g);
  assert.ok(sim.answerReferral(g,a.key,'accept'));
  assert.strictEqual(g.money,preview.cash);
  assert.strictEqual(g.projects[0].initialProfit,preview.forecast.estProfit);
  assert.strictEqual(g.projects[0].quoteAtOrder.referredBy,g.contacts[a.key].name);
  assert.strictEqual(g.projects[0].oemId,'g2');
  const saved=reloadLedger(g);
  assert.ok(!sim.answerReferral(saved,a.key,'accept'));
  assert.strictEqual(saved.projects.length,1);
  const p=saved.projects[0];
  p.phase='tryout';p.bugs=0;
  const h=sim.finishProject(saved,p).record;
  assert.strictEqual(h.quoteAtOrder.sourceDie,a.source);
  assert.strictEqual(saved.contacts[h.quoteAtOrder.buyerKey].origin,'g2');
  assert.strictEqual(saved.contacts[a.key].orders,2);
});

test('指名の満枠・認定なし・資金不足・古い回答を拒否し、期限内の条件を固定',()=>{
  for(const block of ['capacity','money','locked','wrongKey']) {
    const g=referralShop(), a=g.referral;
    if(block==='capacity'){sim.startMainProject(g);sim.startMainProject(g);}
    if(block==='money')g.money=-10000;
    if(block==='locked')g.unlockedOems.g2=false;
    const before=JSON.stringify(g);
    assert.ok(!sim.answerReferral(g,block==='wrongKey'?'wrong':a.key,'accept'));
    assert.strictEqual(JSON.stringify(g),before);
  }
  const g=referralShop(), a=g.referral;
  const frozen=JSON.stringify(a.terms);
  g.clientRep.g2+=100;
  advanceLife(g,11);
  assert.strictEqual(JSON.stringify(g.referral.terms),frozen);
  assert.ok(sim.answerReferral(g,a.key,'accept'));
  assert.strictEqual(g.projects[0].baseContractPay,a.terms.baseContractPay);
});

test('指名の辞退と失効は信用不変で再発なし。旧セーブから担当を推測せず周回で履歴を初期化',()=>{
  for(const choice of ['decline','expire']){
    const g=referralShop(), a=g.referral,rep={...g.clientRep},trust=g.trust;
    if(choice==='decline')assert.ok(sim.answerReferral(g,a.key,choice));
    else advanceLife(g,12);
    assert.strictEqual(g.contacts[a.key].outcome,choice);
    assert.deepStrictEqual(g.clientRep,rep);
    assert.strictEqual(g.trust,trust);
    assert.ok(!sim.answerReferral(g,a.key,'accept'));
    advanceLife(g,50);
    assert.strictEqual(g.referral,null);
    assert.deepStrictEqual(sim.createInitialState(g).contacts,{});
  }
  const g=dieShop();
  delete g.contacts; delete g.referral; delete g.history[0].quoteAtOrder.buyerKey;
  const old=reloadLedger(g);
  assert.deepStrictEqual(old.contacts,{});
  assert.strictEqual(old.referral,null);
  const broken=referralShop();
  broken.referral.terms.upfrontPay++;
  assert.throws(()=>reloadLedger(broken),/Invalid referral/);
});

function shopWithIssue() {
  const g=sim.createInitialState();
  g.money=50000;
  const p=sim.startMainProject(g).project;
  sim.resolveShopChoice(g,p,sim.getShopIncident('wrong_part_no').choices[0]);
  p.phase='tryout';p.bugs=0;
  sim.finishProject(g,p);
  return g;
}
test('対策書がないと該当工程で再発判定は1回。対象外の部品や保留中は判定しない',()=>{
  let g=shopWithIssue();
  const p=sim.startMainProject(g).project;
  p.priority='hold';
  sim.stepWeek(g,{rng:()=>0.1});
  assert.ok(!p.risks[0].checked);
  p.priority='normal';
  const out=sim.stepWeek(g,{rng:()=>0.1});
  assert.ok(out.events.some(e=>e.event?.id==='wrong_part_no' && e.event.projId===p.id));
  g=reloadLedger(g);
  assert.ok(g.projects[0].risks[0].repeated);
  assert.ok(!sim.stepWeek(g,{rng:()=>0.1}).events.some(e=>e.event?.id==='wrong_part_no'));
  assert.strictEqual(sim.lessons(g,{...p,partId:'door'}).length,0);
});
test('対策書は同方式と部品で客先をまたいで再利用し、二重課金や重複加点を防ぐ',()=>{
  let g=shopWithIssue();
  delete g.history[0].incidentLog[0].eventId;
  const key=sim.lessons(g)[0].key;
  const rp=g.rp;
  assert.ok(sim.writeReport(g,key));
  assert.ok(!sim.writeReport(g,key));
  assert.strictEqual(g.rp,rp-6);
  g=reloadLedger(g);
  g.unlockedOems.g2=true;
  const p=sim.startMainProject(g,{...g.draft,oemId:'g2'}).project;
  assert.strictEqual(p.progress,5);
  assert.strictEqual(sim.designReuse(g,{...p,methodId:'prog'}),0);
  advanceLife(g,2);
  assert.strictEqual(g.reports[key].uses,1);
  assert.ok(p.risks[0].prevented);
  const h=sim.finishProject(g,p).record;
  assert.ok(h.risks[0].prevented);
  assert.strictEqual(reloadLedger(g).history.length,2);
});

function vendorCrisis() {
  const g=sim.createInitialState();
  g.money=10000;
  for(let i=0;i<5;i++) {
    const p=sim.startMainProject(g).project;
    const res=sim.applyOutsource(g,p.id,'local_rough',()=>0.99);
    assert.ok(res.ok);
    if(i===2)assert.strictEqual(sim.vendorInfo(g,0).rate,1.15);
    p.phase='tryout';p.bugs=0;
    sim.finishProject(g,p,()=>0.99);
  }
  return reloadLedger(g);
}
test('5回発注で後継者不足。24週で倒産し発注先変更、買収再開は一度限り',()=>{
  let g=vendorCrisis();
  assert.strictEqual(sim.vendorInfo(g,0).remaining,24);
  advanceLife(g,23);g=reloadLedger(g);
  assert.strictEqual(sim.vendorInfo(g,0).state,'crisis');
  advanceLife(g,1);assert.strictEqual(g.vendorIndex,1);
  g.vendorIndex=0;
  const p=sim.startMainProject(g).project;
  assert.ok(!sim.applyOutsource(g,p.id,'local_rough').ok);
  const cash=g.money;
  assert.ok(sim.manageVendor(g,0,'buy'));
  assert.ok(!sim.manageVendor(g,0,'buy'));
  assert.strictEqual(g.money,cash-500);
  assert.strictEqual(sim.outsourceCost(g,{cost:100}),75);
  assert.ok(sim.applyOutsource(g,p.id,'local_rough',()=>0).ok);
  assert.strictEqual(g.vendorStats[0].late,0);
});
test('期限前の支援と買収で倒産回避、資金不足時は何も変えない',()=>{
  for(const action of ['support','buy']){
    const g=vendorCrisis();
    g.money=0;
    assert.ok(!sim.manageVendor(g,0,action));
    g.money=1000;assert.ok(sim.manageVendor(g,0,action));
    assert.strictEqual(g.money,action==='buy'?620:880);
    advanceLife(g,26);
    assert.strictEqual(sim.vendorInfo(g,0).state,action==='buy'?'owned':'backed');
    assert.strictEqual(sim.vendorInfo(g,0).risk,action==='buy'?0:7);
  }
});
test('4月の景気変動、不況・鋼材高騰・EVと契約済みの単価・売上補正の固定',()=>{
  const g=sim.createInitialState();
  g.money=50000;
  const initial=sim.previewNewProjectQuote(g,g.draft);
  advanceLife(g,48);
  assert.strictEqual(sim.market(g).percent,8);
  const quote=sim.previewNewProjectQuote(g,g.draft);
  const p=sim.startMainProject(g).project;
  assert.strictEqual(p.baseContractPay,quote.baseContractPay);
  assert.strictEqual(p.quoteAtOrder.premium,1.3);
  p.priority='hold';
  advanceLife(g,48);
  assert.strictEqual(sim.market(g).percent,-10);
  assert.strictEqual(g.activeTrend.id,'steel_up');
  const low=sim.previewNewProjectQuote(g,g.draft);
  assert.ok(low.materialCost>initial.materialCost);
  assert.ok(low.baseContractPay<initial.baseContractPay);
  assert.strictEqual(sim.computeProjectQCD(g,p).trendMult,1.3);
  assert.strictEqual(p.baseContractPay,quote.baseContractPay);
  advanceLife(g,48);
  assert.strictEqual(g.activeTrend.id,'ev_boom');
  assert.strictEqual(sim.previewNewProjectQuote(g,{...g.draft,partId:'battery'}).trendPay,1.4);
  assert.strictEqual(sim.finishProject(g,p).isTrend,true);
});
test('運転資金の試算は月初の支払いと一致し、12回で完済。二重融資不可',()=>{
  const g=sim.createInitialState();
  assert.ok(!sim.borrow(g));
  g.money=0;assert.ok(sim.borrow(g)); assert.ok(!sim.borrow(g));
  const after=sim.monthlyCash(g).after;
  advanceLife(g,4);assert.strictEqual(g.money,after);
  g.money=5000;advanceLife(g,44);assert.strictEqual(g.loan,0);
});
test('15年目から二代目に引継ぎ、30年目の総括を一度だけ記録して新周回へ',()=>{
  let g=veteranShop(3);
  assert.ok(!sim.handOver(g,1));
  for(const year of [15,30]){
    g.year=year;g.month=12;g.activeAward=sim.evaluateYearAwards(g);
    assert.strictEqual(sim.milestone(g),year);
    assert.ok(sim.completeTerm(g)); assert.ok(!sim.completeTerm(g));
    if(year===15){
      const rp=g.rp;
      assert.ok(sim.handOver(g,1)); assert.strictEqual(g.rp,rp+30);
      assert.ok(!sim.personnel(g,'notice',1));
      assert.ok(!sim.handOver(g,2));
    }
    g=reloadLedger(g);delete g.activeEnding;
    assert.strictEqual(g.successor.id,1);
    assert.strictEqual(g.history.length,3);
  }
  const next=sim.createInitialState(g);
  assert.strictEqual(next.rankings.length,2);
  assert.strictEqual(next.successor,null);
  assert.strictEqual(next.history.length,0);
});

test('難易度による通常納期の補正は挑戦でも創業年度を維持し、2年4月から適用',()=>{
  const g=sim.createInitialState();
  const base=sim.previewNewProjectQuote(g,g.draft).deadlineWeeks;
  g.mode='easy';
  assert.strictEqual(sim.previewNewProjectQuote(g,g.draft).deadlineWeeks,base+2);
  g.mode='hard';advanceLife(g,47);
  const p=sim.startMainProject(g).project;
  assert.strictEqual(p.deadlineWeeks,base);
  advanceLife(g,1);
  assert.strictEqual(p.deadlineWeeks,base);
  assert.strictEqual(sim.previewNewProjectQuote(g,g.draft).deadlineWeeks,base-1);
});

test('1,440週の連続経営で実際の授賞週から15年と30年を集計し、毎年の再開後も重複なし',()=>{
  let g=sim.createInitialState(); g.money=100000;
  for(let week=0;week<1440;week++){
    if(!g.projects.length) sim.startMainProject(g);
    g.milestoneQueue=[];
    const {events}=sim.stepWeek(g,{rng:()=>0.85});
    if(events.some(e=>e.type==='award')){
      g.activeAward=sim.evaluateYearAwards(g);
      if(sim.milestone(g)){
        assert.ok(sim.completeTerm(g));
        if(g.year===15)assert.ok(sim.handOver(g,1));
        delete g.activeEnding;
      } else delete g.activeAward;
    }
    if(week%48===0)g=reloadLedger(g);
  }
  assert.ok(g.cleared15 && g.cleared30 && g.successor);
  assert.deepStrictEqual(g.rankings.map(r=>r.year).sort(),[15,30]);
  assert.ok(g.history.length>50);
});

test('与信超過から初期費用のないスポット仕事で通常受注へ復帰できる', () => {
  const g = sim.createInitialState();
  g.money = -1100;
  g.paused = false;
  assert.equal(sim.startMainProject(g, null, {previewOnly:true}).ok, false);
  for (let i = 0; i < 3; i++) {
    const before = g.money;
    const order = sim.startSpotProject(g, 'kaizen');
    assert.ok(order.ok);
    assert.equal(g.money, before);
    const weeks = order.project.totalWeeks;
    for (let w = 0; w < weeks; w++) sim.stepWeek(g, {rng: () => 0.99});
    assert.equal(g.projects.length, 0);
    assert.ok(g.money > before);
  }
  assert.ok(sim.startMainProject(g).ok);
});

test('短納期交渉は納期厳守で個人信頼＋2、通常・納期延長は＋1、遅延は−1',()=>{
  let g=sim.createInitialState();
  g.money=30000;
  function deliver(negotiated,late=false) {
    const p=sim.startMainProject(g,{...g.draft,negotiated}).project;
    p.phase='tryout';p.progress=100;p.elapsedWeeks=p.deadlineWeeks+Number(late);
    g.milestoneQueue=[];
    return sim.finishProject(g,p,()=>0.99).record;
  }
  assert.match(deliver(true).buyerNote,/短納期達成/);
  g=reloadLedger(g);
  assert.equal(sim.buyer(g,'g1').score,2);
  assert.equal(sim.buyer(g,'g1').role,'購買課長');
  deliver(true,true);assert.equal(sim.buyer(g,'g1').score,1);
  deliver(false);assert.equal(sim.buyer(g,'g1').score,2);
  deliver(true);deliver(true);assert.equal(sim.buyer(g,'g1').score,5);
  g.year=5;
  assert.ok(sim.buyer(g,'g1').weeks>0);
  deliver(true);assert.equal(sim.buyer(g,'g1').score,1);
});

test('不況だけ修理・補給の間隔を短縮。保存復帰後も初回12週、同一型は対応後24週',()=>{
  let g=veteranShop(2);
  g.year=3;g.month=4;g.week=1;
  for(const h of g.history) h.deliveredWeek=sim.weekIndex(g);
  assert.ok(sim.moveDie(g,g.history[0].dieId,'store'));
  advanceLife(g,11);assert.equal(g.serviceOrders.length,0);
  advanceLife(g,1);assert.equal(g.serviceOrders[0].terms.kind,'補給品製作');
  assert.ok(sim.answerService(g,1,'decline'));
  g=reloadLedger(g);
  advanceLife(g,5);assert.equal(g.serviceOrders.length,1);
  advanceLife(g,1);assert.equal(g.serviceOrders.length,2);
  assert.notEqual(g.serviceOrders[0].dieId,g.serviceOrders[1].dieId);
  assert.ok(sim.answerService(g,2,'decline'));
  advanceLife(g,17);assert.equal(g.serviceOrders.length,2);
  advanceLife(g,1);assert.equal(g.serviceOrders[2].dieId,g.serviceOrders[0].dieId);
  advanceLife(g,12);assert.equal(sim.market(g).serviceGap,12);
  assert.equal(sim.market(g).repeatGap,48);
});

test('段階表示は設備や人員の購入条件を変えず、過去の納品と取引から復元する',()=>{
  const g=sim.createInitialState();
  assert.ok(Object.values(sim.menuAccess(g)).every(v=>v===false));
  const quote=sim.previewNewProjectQuote(g,g.draft);
  g.detailedMenus=true;
  assert.ok(Object.values(sim.menuAccess(reloadLedger(g))).every(Boolean));
  assert.deepStrictEqual(sim.previewNewProjectQuote(g,g.draft),quote);
  const old=veteranShop(2);
  delete old.guidesSeen; delete old.detailedMenus;
  old.year=2;
  old.vendorStats[0]={orders:1,late:0,incorrect:0,bugs:0};
  const restored=reloadLedger(old), access=sim.menuAccess(restored);
  assert.deepStrictEqual(restored.guidesSeen,[]);
  assert.ok(access.buyer && access.market && access.people && access.story && access.supply);
  assert.ok(!access.ceo && !access.quality);
  restored.guidesSeen.push('buyer');
  restored.cleared15=true;
  assert.ok(sim.menuAccess(restored).ceo);
  assert.deepStrictEqual(reloadLedger(restored).guidesSeen,['buyer']);
});

test('初納品から交渉、同じ型だけ前回比較、実際に手戻りがあった型に対策書',()=>{
  const g=dieShop();
  assert.ok(sim.menuAccess(g).buyer);
  assert.ok(!sim.menuAccess(g).market && !sim.menuAccess(g).supply);
  assert.strictEqual(sim.previousDie(g,g.draft).dieId,g.history[0].dieId);
  assert.ok(!sim.previousDie(g,{...g.draft,partId:'inner_panel'}));
  g.history[0].incidentLog=[{eventId:'draw_split',title:'割れ',cost:10}];
  assert.ok(sim.menuAccess(g).quality);
});

test('交渉の表示額と納期は担当交代後も契約に一致し、比較だけでは見積りを変更しない',()=>{
  for(const year of [1,3,5]){
    const g=sim.createInitialState();g.year=year;
    const before=JSON.stringify(g);
    const n=sim.negotiation(g,g.draft);
    assert.strictEqual(JSON.stringify(g),before);
    if(year===1) assert.deepStrictEqual([n.difference,n.weeks],[43,-2]);
    if(year===5) assert.ok(n.difference<0 && n.weeks===3);
    const p=sim.startMainProject(g,{...g.draft,negotiated:true}).project;
    assert.equal(p.baseContractPay,n.normal.baseContractPay+n.difference);
    assert.equal(p.deadlineWeeks,n.normal.deadlineWeeks+n.weeks);
  }
});

test('仕上げ指名は本人の担当順だけを数え、別の社員や再読込に左右されない',()=>{
  let g=sim.createInitialState();
  g.money=100000;
  for (const [i,mult] of [1.25,1.15,1,0.85,0.7,0.7].entries()) {
    const p=sim.startMainProject(g).project;
    assert.ok(sim.assignPhaseLead(g,p,'machining',2));
    const before=JSON.stringify(g);
    assert.deepStrictEqual(sim.previewLead(g.staff[0],'finishing'),{count:i+1,changed:false,mult});
    assert.strictEqual(JSON.stringify(g),before);
    assert.ok(sim.assignPhaseLead(g,p,'finishing',1));
    assert.strictEqual(p.leadMult,mult);
    assert.ok(!sim.assignPhaseLead(g,p,'finishing',1));
    assert.strictEqual(g.staff[0].leadRun.count,i+1);
    p.phase='tryout';p.progress=100;p.bugs=0;
    sim.finishProject(g,p,()=>0.99);g.milestoneQueue=[];
    g=reloadLedger(g);
  }
  const p=sim.startMainProject(g).project;
  assert.ok(sim.assignPhaseLead(g,p,'design',1));
  assert.strictEqual(p.leadMult,1.25);
  assert.deepStrictEqual(g.staff[0].leadRun,{phase:'design',count:1});
  assert.strictEqual(g.staff[1].leadRun.count,6);
});

test('4つの気質で連続指名と工程変更の効果が変わる',()=>{
  const hires=require('./data.js').HIRE_POOL;
  for(const [style,rates] of Object.entries({
    steady:[1.25,1.25,1.15,1,0.85,0.7],
    restless:[1.25,1,0.85,0.7,0.7],
    specialist:[1.25,1.3,1.35,1.4,1.4],
    curious:[1.25,1.15,1,0.85,0.7]
  })){
    const cand=hires.find(h=>h.leadStyle===style);
    assert.ok(cand);
    const g=sim.createInitialState();
    const s={...g.staff[0],...cand,id:3};
    g.staff.push(s);g.nextStaffId=4;
    rates.forEach((mult,i)=>{
      s.leadRun=i?{phase:'design',count:i}:null;
      assert.strictEqual(sim.previewLead(s,'design').mult,mult);
    });
    const restored=reloadLedger(g),p=sim.startMainProject(restored).project;
    assert.ok(sim.assignPhaseLead(restored,p,'machining',3));
    assert.strictEqual(p.leadMult,style==='curious'?1.4:1.25);
  }
});

test('旧セーブの全社共通IDは捨て、進行中の補正と担当者は維持する',()=>{
  const g=sim.createInitialState(),p=sim.startMainProject(g).project;
  sim.assignPhaseLead(g,p,'design',1);
  p.leadMult=0.7;g.lastAssignedId=1;
  delete g.staff[0].leadRun;
  g.staff[1].leadRun={phase:'finishing',count:-1};
  const r=reloadLedger(g);
  assert.ok(!('lastAssignedId' in r));
  assert.strictEqual(r.projects[0].leadMult,0.7);
  assert.strictEqual(r.projects[0].phaseLeads.design.staffId,1);
  assert.ok(r.staff.every(s=>sim.previewLead(s,'finishing').mult===1.25));
});

test('玉成：5項目測定・ノウハウ蓄積カーブ(1→2→3→10型目)と退職時の暗黙知喪失・継承保全', () => {
  const g = sim.createInitialState();
  g.money = 50000; g.rp = 200; g.factoryLv = 2;
  g.unlockedOems.g3 = true; g.unlockedParts.door = true; g.unlockedMethods.tandem = true;
  const draft = { oemId: 'g3', methodId: 'tandem', partId: 'door', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs };

  // 1型目（未経験）
  const accList = [];
  for (let i = 1; i <= 10; i++) {
    const pred = sim.computeInitialAccuracy(g, { ...draft, comboRank: 'S', stats: {} });
    accList.push(pred.acc0);
    const p = sim.startMainProject(g, draft, { ignoreFunds: true }).project;
    sim.assignPhaseLead(g, p, 'tryout', g.staff[0].id);
    p.phase = 'tryout'; p.progress = 100; p.bugs = 0;
    const m = sim.ensureMaturation(g, p);
    m.knowhowExtra = 0.25;
    m.items.forEach(it => { it.acc = 96; });
    sim.finishProject(g, p, () => 0.99);
    g.milestoneQueue = [];
  }
  assert.ok(accList[0] <= 60, `1st door mold acc0 should start low, got ${accList[0]}`);
  assert.ok(accList[1] > accList[0] + 10, `2nd mold should jump significantly: ${accList[0]} -> ${accList[1]}`);
  assert.ok(accList[2] > accList[1], `3rd mold should improve further: ${accList[1]} -> ${accList[2]}`);
  assert.ok(accList[9] >= 92, `10th mold should approach one-shot pass: ${accList[9]}`);

  // 5測定項目チェック
  const sample = sim.startMainProject(g, draft, { ignoreFunds: true }).project;
  sample.phase = 'tryout'; sample.progress = 100;
  const meas = sim.inspectMeasurements(g, sample);
  assert.strictEqual(meas.items.length, 5);
  assert.ok(meas.items.every(it => ['ok', 'warn', 'ng'].includes(it.status) && it.valueText.length > 0));

  // 未継承退職で暗黙知が喪失し初回精度が低下、標準書・OJTで回復する
  const beforeRetire = sim.computeMaturationKnowhow(g, 'door', 'g3', 'tandem');
  assert.strictEqual(beforeRetire.lostTacitCount, 0);
  g.staff = [{ id: 99, name: '新人', job: 'cad', jobLv: { cad: 1 }, des: 15, mac: 15, fin: 15, adj: 15, sal: 16, energy: 100, c: 1, r: 1, tc: 1, tr: 1 }];
  const afterRetire = sim.computeMaturationKnowhow(g, 'door', 'g3', 'tandem');
  assert.ok(afterRetire.lostTacitCount >= 1);
  assert.ok(afterRetire.effectiveK < beforeRetire.effectiveK * 0.5);
  assert.ok(afterRetire.knowhowBonus < beforeRetire.knowhowBonus);

  // 標準書(0.35+0.20=0.55) → 対策書(0.35+0.30=0.65) → 両方(0.85) で段階的に保全
  g.manual = true;
  const withManual = sim.computeMaturationKnowhow(g, 'door', 'g3', 'tandem');
  assert.ok(withManual.effectiveK > afterRetire.effectiveK);

  g.manual = false;
  g.reports['tandem:door:mat_drift'] = { dieId: g.history[0].dieId, week: 12, uses: 0 };
  const withReport = sim.computeMaturationKnowhow(g, 'door', 'g3', 'tandem');
  assert.ok(withReport.effectiveK > withManual.effectiveK);

  g.manual = true;
  const withBoth = sim.computeMaturationKnowhow(g, 'door', 'g3', 'tandem');
  assert.ok(withBoth.effectiveK > withReport.effectiveK);
});

test('玉成：6手法・トライ回転数・特採交渉・CMM誤差差し戻し・玉成リーダー気質', () => {
  const g = sim.createInitialState();
  g.money = 10000; g.factoryLv = 1;
  g.unlockedOems.g2 = true; g.unlockedParts.inner_panel = true;
  // 外部プレス借用は週1回、自社プレスは週2回、スポッティング併設で週3回
  assert.strictEqual(sim.getWeeklyTryThroughput(g), 1);
  g.placed.push({ id: 50, type: 'press', c: 0, r: 4, rot: 0, lv: 1, cond: 100, addons: [] });
  assert.strictEqual(sim.getWeeklyTryThroughput(g), 2);
  g.placed.push({ id: 51, type: 'spotting_press', c: 2, r: 4, rot: 0, lv: 1, cond: 100, addons: [] });
  assert.strictEqual(sim.getWeeklyTryThroughput(g), 3);

  // ★2インナパネルは納期・単価に玉成織り込みあり
  const q1 = sim.previewNewProjectQuote(g, { oemId: 'g1', methodId: 'single', partId: 'bracket', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs });
  const q2 = sim.previewNewProjectQuote(g, { oemId: 'g1', methodId: 'single', partId: 'inner_panel', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs });
  assert.ok(q2.deadlineWeeks >= q1.deadlineWeeks + 3);

  // 玉成リーダー（tryout）連続指名・気質倍率
  const p = sim.startMainProject(g, { oemId: 'g2', methodId: 'single', partId: 'inner_panel', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs }, { ignoreFunds: true }).project;
  assert.ok(sim.assignPhaseLead(g, p, 'tryout', g.staff[0].id));
  assert.strictEqual(p.phaseLeads.tryout.staffId, g.staff[0].id);
  p.phase = 'tryout'; p.progress = 100; p.bugs = 0;
  const m = sim.ensureMaturation(g, p);
  m.items.forEach(it => { it.acc = 72; it.noise = 0; });
  m.busyWeeks = 0;
  const money0 = g.money;

  // シム調整 & 手仕上げ調整は軽微枠で即時反映（週3回まで）
  const rShim = sim.applyMaturationMethod(g, p.id, 'shim', () => 0.99);
  assert.strictEqual(rShim.ok, true);
  assert.strictEqual(rShim.instant, true);
  assert.strictEqual(p.reworkCost, 3);
  assert.strictEqual(m.matCost, 3);
  assert.strictEqual(g.money, money0 - 3);
  const rHand = sim.applyMaturationMethod(g, p.id, 'hand_spot', () => 0.99);
  assert.strictEqual(rHand.ok, true);
  assert.strictEqual(rHand.instant, true);
  assert.ok(m.acc > 72);

  // 肉盛り再加工は複数週→stepWeek消化で完了反映
  const rWeld = sim.applyMaturationMethod(g, p.id, 'weld_rework', () => 0.99);
  assert.strictEqual(rWeld.ok, true);
  assert.strictEqual(rWeld.queued, true);
  const accBeforeWeld = m.acc;
  for (let w = 0; w < rWeld.weeks; w++) sim.stepWeek(g, { rng: () => 0.99 });
  assert.ok(m.acc > accBeforeWeld);

  // 特採交渉（🔴なし・不具合0で承認 → 売上-4%・優秀認定対象外）
  const pConc = sim.startMainProject(g, { oemId: 'g2', methodId: 'single', partId: 'inner_panel', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs }, { ignoreFunds: true }).project;
  pConc.phase = 'tryout'; pConc.progress = 100; pConc.bugs = 0;
  pConc.stats = { prec: 120, prod: 120, dura: 120, form: 120 };
  const mc = sim.ensureMaturation(g, pConc);
  mc.items.forEach(it => { it.acc = mc.reqAcc - 3; it.noise = 0; });
  const rConc = sim.applyMaturationMethod(g, pConc.id, 'concession', () => 0.01);
  assert.strictEqual(rConc.concessionApproved, true);
  assert.strictEqual(mc.effReqAcc, mc.reqAcc - 5);
  const doneConc = sim.finishProject(g, pConc, () => 0.99);
  assert.strictEqual(doneConc.record.isHof, false);
  assert.strictEqual(doneConc.record.maturation.concession, true);

  // CMM未導入×★3以上で真の精度が要求未満だと客先測定差し戻し
  g.unlockedParts.floor = true;
  const pBounce = sim.startMainProject(g, { oemId: 'g2', methodId: 'single', partId: 'floor', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs }, { ignoreFunds: true }).project;
  pBounce.phase = 'tryout'; pBounce.progress = 100; pBounce.bugs = 0;
  const mb = sim.ensureMaturation(g, pBounce);
  mb.items.forEach(it => { it.acc = mb.reqAcc - 1; it.noise = 3; });
  const bounced = sim.approveMaturationDelivery(g, pBounce.id, () => 0.5);
  assert.strictEqual(bounced.ok, false);
  assert.strictEqual(bounced.bounced, true);
  assert.strictEqual(mb.cmmChecked, true);

  // CMM導入後は測定誤差ゼロで差し戻しなし
  g.placed.push({ id: 52, type: 'cmm', c: 4, r: 4, rot: 0, lv: 1, cond: 100, addons: [] });
  assert.strictEqual(sim.inspectMeasurements(g, pBounce).hasCmm, true);
  assert.strictEqual(sim.inspectMeasurements(g, pBounce).items[0].shownAcc, mb.items[0].acc);
});

test('玉成：通常承認時の二重減点なし＆収支恒等式の厳守・版9セーブ互換', () => {
  const g = sim.createInitialState();
  g.money = 10000; g.unlockedOems.g2 = true; g.unlockedParts.inner_panel = true;
  const draft = { oemId: 'g2', methodId: 'single', partId: 'inner_panel', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs };
  const p = sim.startMainProject(g, draft, { ignoreFunds: true }).project;
  p.phase = 'tryout'; p.progress = 100; p.bugs = 0;
  const m = sim.ensureMaturation(g, p);
  m.items.forEach(it => { it.acc = m.reqAcc; });
  sim.applyMaturationMethod(g, p.id, 'shim', () => 0.99);
  const saved = reloadLedger(g);
  assert.strictEqual(saved.projects[0].maturation.matCost, 3);
  const { record } = sim.finishProject(saved, saved.projects[0], () => 0.99);
  assert.strictEqual(record.profit, record.revenue - record.materialCost - record.extraCost - record.reworkCost - record.laborCostAcc);
  assert.strictEqual(record.maturation.matCost, 3);
  assert.ok(record.quoteAtOrder.matBudget >= 25);
});
