(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};
  const data = (typeof module !== 'undefined' && module.exports && typeof require === 'function' && !KG.data)
    ? require('./data.js')
    : KG.data;

  const {
    FLOOR_TYPES, FACILITIES, FACILITY_SYNERGIES, SPECIALTY_AREAS, TRENDS,
    OEMS, TOOL_BREAK_BY_OEM, METHODS, PARTS, COMBO_TABLE, POLICIES,
    TREATMENTS, STD_PARTS, OUTSOURCE_OPTS, DIRECTIONS, JOBS, PHASE_JOB_MAP,
    STAFF_TRAITS, TRAININGS, FACTORIES, INITIAL_STAFF_DEFS, HIRE_POOL,
    SPOT_JOBS, AWARD_BENCHMARKS, MISSIONS, RUSH_TEMPLATES, BUG_NAMES, BUBBLES
  } = data;

  const SAVE_KEY = 'kanagata_story_v5';

  /* ==================== LOOKUP HELPERS ==================== */
  function getFacility(type) { return FACILITIES.find(f => f.id === type) || FACILITIES[0]; }
  function getFactory(G) { return FACTORIES[G.factoryLv] || FACTORIES[0]; }
  function getFloorType(id) { return FLOOR_TYPES.find(f => f.id === id) || FLOOR_TYPES[0]; }
  function getJob(id) { return JOBS.find(j => j.id === id) || JOBS[0]; }
  function getTrait(id) { return STAFF_TRAITS.find(t => t.id === id) || STAFF_TRAITS[0]; }
  function getOem(id) { return OEMS.find(o => o.id === id) || OEMS[0]; }
  function getMethod(id) { return METHODS.find(m => m.id === id) || METHODS[0]; }
  function getPart(id) { return PARTS.find(p => p.id === id) || PARTS[0]; }
  function getPolicy(id) { return POLICIES.find(p => p.id === id) || POLICIES[0]; }
  function getTreatment(id) { return TREATMENTS.find(t => t.id === id) || TREATMENTS[0]; }
  function getComboRank(m, p) { return COMBO_TABLE[`${m}:${p}`] || 'B'; }

  function comboMeta(rank) {
    if (rank === 'S') return { label: '傑作!!', mult: 1.4, cls: 'tag-s' };
    if (rank === 'A') return { label: '上々!', mult: 1.18, cls: 'tag-a' };
    if (rank === 'E') return { label: '微妙…', mult: 0.72, cls: 'tag-e' };
    return { label: '普通', mult: 1.0, cls: 'tag-b' };
  }

  function getMaxProjects(G, allowRushOverflow = false) {
    const base = getFactory(G).maxProjects || 2;
    return allowRushOverflow ? base + 1 : base;
  }

  function canAcceptProject(G, isRush = false) {
    const list = G.projects || [];
    const max = getMaxProjects(G, isRush);
    return list.length < max;
  }

  /* ==================== INITIAL STATE & SAVE MIGRATION ==================== */
  function createInitialState(carry = null) {
    const unlockedMethods = {}; METHODS.forEach(m => { unlockedMethods[m.id] = m.unlock; });
    const unlockedParts = {}; PARTS.forEach(p => { unlockedParts[p.id] = p.unlock; });
    const methodLv = {}; METHODS.forEach(m => { methodLv[m.id] = carry?.methodLv?.[m.id] || 1; });

    return {
      schemaVersion: 6,
      companyName: '浜風金型工業',
      tutStep: 0, tutDone: false, bailoutDebt: 0, lastBailoutYr: 0,
      introShown: false,
      year: 1, month: 4, week: 1,
      money: 850, rp: 15, trust: 5,
      factoryLv: 0, speed: 1, paused: false,
      unlockedOems: { g1: true },
      unlockedMethods: carry ? { ...unlockedMethods, ...carry.unlockedMethods } : unlockedMethods,
      unlockedParts: carry ? { ...unlockedParts, ...carry.unlockedParts } : unlockedParts,
      methodLv,
      dirPoints: carry?.dirPoints || 10,
      discoveredCombos: carry?.discoveredCombos || {},
      discoveredSpecs: carry?.discoveredSpecs || {},
      discoveredDirParts: carry?.discoveredDirParts || {},
      claimedMissions: carry?.claimedMissions || {},
      activeTrend: null,
      floorPaint: {},
      placed: [
        { id: 1, type: 'cad', c: 0, r: 1 },
        { id: 2, type: 'mc', c: 1, r: 0 },
        { id: 3, type: 'polish', c: 2, r: 2 },
        { id: 4, type: 'plant', c: 0, r: 3 }
      ],
      nextPlaceId: 5,
      staff: INITIAL_STAFF_DEFS.map(d => ({
        ...d,
        jobLv: { ...(d.jobLv || { [d.job]: 1 }) },
        assignedProjId: null,
        fire: 0, bubble: '', bubbleT: 0
      })),
      nextStaffId: INITIAL_STAFF_DEFS.length + 1,
      lastAssignedId: null,
      projects: [],
      nextProjId: 1,
      activeProjId: null,
      milestoneQueue: [],
      royalties: [],
      history: [],
      awards: [],
      hallOfFameCount: 0,
      cleared15: false,
      ngPlusCount: carry?.ngPlusCount || 0,
      ticker: '🏭 4×4の小さな町工場から創業！',
      eventCooldown: 8,
      rushOffer: null,
      rushCooldown: 5,
      stats: { maxConcurrent: 0, rushCleared: 0, totalProfit: 0 },
      draft: {
        oemId: 'g1', methodId: 'prog', partId: 'bracket', policyId: 'normal', treatmentId: 'none',
        dirs: { tol: 2, yield: 2, speed: 2, dura: 2, light: 0, cost: 2, setup: 0, safety: 0 }
      }
    };
  }

  function normalizeProject(raw, fallbackId) {
    const id = raw.id || fallbackId || 1;
    if (raw.type === 'spot') {
      return {
        id,
        type: 'spot',
        name: raw.name || 'スポット補修',
        weeksLeft: typeof raw.weeksLeft === 'number' ? raw.weeksLeft : 3,
        totalWeeks: raw.totalWeeks || raw.weeksLeft || 3,
        pay: raw.pay || 140,
        rp: raw.rp || 6,
        priority: raw.priority || 'normal',
        bottleneck: ''
      };
    }
    const oem = getOem(raw.oemId || 'g1');
    const pol = getPolicy(raw.policyId || 'normal');
    const method = getMethod(raw.methodId || 'prog');
    const trt = getTreatment(raw.treatmentId || 'none');
    const prog = Math.max(0, Math.min(100, raw.progress || 0));
    const phase = raw.phase || (prog >= 100 ? 'tryout' : (prog >= 80 ? 'finishing' : (prog >= 40 ? 'machining' : 'design')));
    const baseContractPay = raw.baseContractPay || Math.round(oem.basePay * pol.payMult * (raw.isRush ? (raw.rushPayMult || 1.5) : 1.0));
    const materialCost = typeof raw.materialCost === 'number' ? raw.materialCost : Math.round(method.cost * oem.mult * pol.costMult) + trt.cost;
    const upfrontPay = typeof raw.upfrontPay === 'number' ? raw.upfrontPay : Math.round(baseContractPay * 0.25);
    const deadlineWeeks = raw.deadlineWeeks || Math.max(6, oem.deadlineWeeks + (pol.deadlineDelta || 0));
    const gatesDone = raw.gatesDone || {
      dr40: prog >= 40 && phase !== 'design',
      fin80: prog >= 80 && (phase === 'finishing' || phase === 'tryout'),
      shot100: phase === 'tryout'
    };
    return {
      id,
      type: 'main',
      title: raw.title || `${method.name}×${getPart(raw.partId || 'bracket').name}`,
      oemId: raw.oemId || 'g1',
      methodId: raw.methodId || 'prog',
      partId: raw.partId || 'bracket',
      policyId: raw.policyId || 'normal',
      treatmentId: raw.treatmentId || 'none',
      dirs: { ...(raw.dirs || {}) },
      orderedParts: { ...(raw.orderedParts || {}) },
      comboRank: raw.comboRank || getComboRank(raw.methodId || 'prog', raw.partId || 'bracket'),
      phase,
      progress: prog,
      stats: {
        prec: raw.stats?.prec || 0,
        prod: raw.stats?.prod || 0,
        dura: raw.stats?.dura || 0,
        form: raw.stats?.form || 0
      },
      bugs: raw.bugs || 0,
      leadId: raw.leadId || null,
      leadMult: raw.leadMult || 1.0,
      challengeDone: !!raw.challengeDone,
      isRush: !!raw.isRush,
      isLowball: !!raw.isLowball,
      priority: raw.priority || (raw.isRush ? 'high' : 'normal'),
      deadlineWeeks,
      elapsedWeeks: raw.elapsedWeeks || 0,
      baseContractPay,
      upfrontPay,
      materialCost,
      extraCost: raw.extraCost || 0,
      reworkCost: raw.reworkCost || 0,
      laborCostAcc: raw.laborCostAcc || 0,
      gatesDone,
      bottleneck: '',
      assignedStaffIds: [],
      machEff: 1.0
    };
  }

  function migrateSave(parsed) {
    const base = createInitialState();
    if (!parsed || typeof parsed !== 'object') return base;
    const G = { ...base, ...parsed };
    G.schemaVersion = 6;
    G.stats = { maxConcurrent: 0, rushCleared: 0, totalProfit: 0, ...(parsed.stats || {}) };
    G.discoveredDirParts = { ...(parsed.discoveredDirParts || {}) };
    G.claimedMissions = { ...(parsed.claimedMissions || {}) };
    G.milestoneQueue = Array.isArray(parsed.milestoneQueue) ? parsed.milestoneQueue : [];
    G.eventCooldown = typeof parsed.eventCooldown === 'number' ? Math.max(2, parsed.eventCooldown) : 8;
    G.rushOffer = parsed.rushOffer && typeof parsed.rushOffer === 'object' ? parsed.rushOffer : null;
    G.rushCooldown = typeof parsed.rushCooldown === 'number' ? Math.max(0, parsed.rushCooldown) : 5;

    // Staff trait & assignedProjId migration
    G.staff = (Array.isArray(parsed.staff) ? parsed.staff : base.staff).map((s, idx) => {
      const poolDef = HIRE_POOL.find(h => h.name === s.name) || INITIAL_STAFF_DEFS.find(h => h.name === s.name);
      return {
        ...s,
        id: s.id || (idx + 1),
        jobLv: s.jobLv || { [s.job || 'cad']: 1 },
        trait: s.trait || poolDef?.trait || STAFF_TRAITS[idx % STAFF_TRAITS.length].id,
        assignedProjId: s.assignedProjId ?? null,
        fire: s.fire || 0, bubble: s.bubble || '', bubbleT: s.bubbleT || 0
      };
    });

    // Migrate legacy single G.project -> G.projects[]
    let nextId = parsed.nextProjId || 1;
    const list = [];
    if (Array.isArray(parsed.projects)) {
      parsed.projects.forEach(pr => {
        if (!pr) return;
        const np = normalizeProject(pr, nextId);
        if (np.id >= nextId) nextId = np.id + 1;
        list.push(np);
      });
    } else if (parsed.project) {
      const np = normalizeProject(parsed.project, nextId);
      if (np.id >= nextId) nextId = np.id + 1;
      list.push(np);
    }
    G.projects = list;
    G.nextProjId = nextId;
    G.activeProjId = list.some(x => x.id === parsed.activeProjId) ? parsed.activeProjId : (list[0]?.id ?? null);
    delete G.project;

    // Ensure history entries have QCD fields
    G.history = (Array.isArray(parsed.history) ? parsed.history : []).map(h => ({
      ...h,
      profit: typeof h.profit === 'number' ? h.profit : 0,
      delayed: !!h.delayed,
      delayWeeks: h.delayWeeks || 0,
      oemId: h.oemId || 'g1',
      isRush: !!h.isRush
    }));

    return G;
  }

  /* ==================== LAYOUT, SYNERGY & CAPACITY ==================== */
  function getFootprint(c, r, type) {
    const f = getFacility(type), w = f.w || 1, h = f.h || 1, cells = [];
    for (let dc = 0; dc < w; dc++) for (let dr = 0; dr < h; dr++) cells.push({ c: c + dc, r: r + dr });
    return cells;
  }

  function getPlacedAt(G, c, r) {
    return G.placed.find(p => getFootprint(p.c, p.r, p.type).some(cell => cell.c === c && cell.r === r));
  }

  function canPlaceAt(G, c, r, type, ignoreId = null) {
    const grid = getFactory(G).grid;
    for (const cell of getFootprint(c, r, type)) {
      if (cell.c < 0 || cell.c >= grid || cell.r < 0 || cell.r >= grid) return false;
      const hit = G.placed.find(p => p.id !== ignoreId && getFootprint(p.c, p.r, p.type).some(o => o.c === cell.c && o.r === cell.r));
      if (hit) return false;
    }
    return true;
  }

  function minItemDist(a, b) {
    const ca = getFootprint(a.c, a.r, a.type), cb = getFootprint(b.c, b.r, b.type);
    let best = 999;
    for (const x of ca) for (const y of cb) {
      const d = Math.max(Math.abs(x.c - y.c), Math.abs(x.r - y.r));
      if (d < best) best = d;
    }
    return best;
  }

  function computeLayoutBonuses(G, extraItem = null, ignoreId = null) {
    const baseList = ignoreId != null ? G.placed.filter(p => p.id !== ignoreId) : G.placed;
    const list = extraItem ? [...baseList, extraItem] : baseList;
    const counts = {};
    list.forEach(p => { counts[p.type] = (counts[p.type] || 0) + 1; });

    const activeSynergies = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (minItemDist(a, b) <= 2) {
          FACILITY_SYNERGIES.forEach(syn => {
            if ((a.type === syn.a && b.type === syn.b) || (a.type === syn.b && b.type === syn.a)) {
              const key = `${syn.name}:${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
              if (!seen.has(key)) { seen.add(key); activeSynergies.push({ ...syn, a, b }); }
            }
          });
        }
      }
    }

    const activeSpecs = [];
    SPECIALTY_AREAS.forEach(sp => {
      const [t1, t2, t3] = sp.req;
      const a1 = list.filter(p => p.type === t1);
      const a2 = list.filter(p => p.type === t2);
      const a3 = list.filter(p => p.type === t3);
      let found = false;
      for (const x of a1) {
        if (found) break;
        for (const y of a2) {
          if (minItemDist(x, y) > 3) continue;
          for (const z of a3) {
            if (minItemDist(x, z) <= 3 && minItemDist(y, z) <= 3) {
              activeSpecs.push(sp); found = true; break;
            }
          }
          if (found) break;
        }
      }
    });

    let desBonus = 0, macBonus = 0, finBonus = 0, adjBonus = 0, energyBonus = 0;
    list.forEach(p => {
      const f = getFacility(p.type);
      if (f.bonus.des) desBonus += f.bonus.des;
      if (f.bonus.mac) macBonus += f.bonus.mac;
      if (f.bonus.fin) finBonus += f.bonus.fin;
      if (f.bonus.adj) adjBonus += f.bonus.adj;
      if (f.bonus.energy) energyBonus += f.bonus.energy;
    });
    let synMult = 1 + Math.min(0.8, activeSynergies.length * 0.08);
    activeSpecs.forEach(sp => { synMult *= sp.bonus.mult; });
    return { counts, activeSynergies, activeSpecs, desBonus, macBonus, finBonus, adjBonus, energyBonus, synMult };
  }

  function computeMachineCapacities(G) {
    const raw = { design: 0, machining: 0, finishing: 0, tryout: 0 };
    G.placed.forEach(p => {
      const f = getFacility(p.type);
      if (f.capMap) {
        Object.entries(f.capMap).forEach(([k, v]) => { raw[k] = (raw[k] || 0) + v; });
      } else if (f.phase && f.phase !== 'any' && f.cap) {
        raw[f.phase] = (raw[f.phase] || 0) + f.cap;
      }
    });
    return {
      design: raw.design > 0 ? raw.design : 0.5,
      machining: raw.machining > 0 ? raw.machining : 0.45,
      finishing: raw.finishing > 0 ? raw.finishing : 0.6,
      tryout: raw.tryout > 0 ? raw.tryout : 0,
      hasOwnPress: raw.tryout > 0
    };
  }

  /* ==================== QCD CALCULATION ==================== */
  function estimateProjectScore(p) {
    const oem = getOem(p.oemId), part = getPart(p.partId), cMeta = comboMeta(p.comboRank);
    let dirMatch = 0;
    part.pref.forEach(k => { dirMatch += (p.dirs[k] || 0); });
    const dirBonus = Math.min(1.35, 1 + dirMatch * 0.035);
    const raw = (p.stats.prec + p.stats.prod + p.stats.dura + p.stats.form) * dirBonus;
    const expected = 115 * oem.mult;
    let baseScore = Math.round((raw / expected) * 28);
    if (p.comboRank === 'S') baseScore += 4;
    if (p.comboRank === 'A') baseScore += 2;
    if (p.comboRank === 'E') baseScore -= 3;
    const estTotal = Math.max(4, Math.min(40, baseScore - Math.min(24, p.bugs * 2)));
    return { estTotal, dirMatch, dirBonus };
  }

  function estimateCompletionProjection(G, p) {
    const oem = getOem(p.oemId), pol = getPolicy(p.policyId), cMeta = comboMeta(p.comboRank);
    const part = getPart(p.partId);
    const layout = computeLayoutBonuses(G);
    const staffPool = (p.assignedStaffIds && p.assignedStaffIds.length > 0)
      ? G.staff.filter(s => p.assignedStaffIds.includes(s.id))
      : G.staff;
    const n = Math.max(1, staffPool.length);
    const avgDes = staffPool.reduce((s, x) => s + x.des, 0) / n + layout.desBonus;
    const avgMac = staffPool.reduce((s, x) => s + x.mac, 0) / n + layout.macBonus;
    const avgFin = staffPool.reduce((s, x) => s + x.fin, 0) / n + layout.finBonus;
    const trt = getTreatment(p.treatmentId || 'none');

    // Estimate weekly speed based on current state
    const mcBoost = ((layout.counts.mc || 0) + (layout.counts.mc5 || 0) + (layout.counts.gantry_mc || 0) * 2) * 0.25;
    const hasChief = G.staff.some(s => s.job === 'chief');
    const eff = p.priority === 'hold' ? 0.5 : (p.machEff || 1.0);
    let estSpd = (3.4 + Math.max(1, staffPool.length) * 1.45 + mcBoost) * pol.spd * Math.max(0.45, eff);
    if (hasChief) estSpd *= 1.1;
    if ((p.isRush || p.deadlineWeeks - p.elapsedWeeks <= 2) && staffPool.some(s => s.trait === 'firefighter')) estSpd *= 1.22;
    estSpd = Math.max(2.5, estSpd);

    const remPct = Math.max(0, 100 - (p.progress || 0));
    const estRemWeeks = Math.ceil(remPct / estSpd);
    const estTotalWeeks = (p.elapsedWeeks || 0) + estRemWeeks;

    // Estimate final total stats (actual so far + projected gain for remaining progress)
    const activeCount = Math.max(1, (G.projects || []).filter(x => x.priority !== 'hold').length);
    const weeklyFixedShare = Math.max(4, Math.round((G.staff.reduce((sum, s) => sum + (s.sal || 20), 0) + getFactory(G).upkeep) / 4 / activeCount));
    const estRemLabor = Math.round(estRemWeeks * weeklyFixedShare);

    const avgPower = ((avgDes * 0.4 + avgMac * 0.4 + avgFin * 0.2) / 9.2) * cMeta.mult * layout.synMult * pol.qual * ((trt.duraMult + trt.formMult) * 0.5);
    const expectedGainTotal = Math.max(60, avgPower * Math.max(1, staffPool.length) * 8.2);
    const curSum = (p.stats?.prec || 0) + (p.stats?.prod || 0) + (p.stats?.dura || 0) + (p.stats?.form || 0);
    const fracRem = remPct / 100;
    const projSum = curSum + expectedGainTotal * fracRem;

    let dirMatch = 0;
    part.pref.forEach(k => { dirMatch += (p.dirs?.[k] || 0); });
    const dirBonus = Math.min(1.35, 1 + dirMatch * 0.035);
    const expected = 115 * oem.mult;
    let baseScore = Math.round(((projSum * dirBonus) / expected) * 28);
    if (p.comboRank === 'S') baseScore += 4;
    if (p.comboRank === 'A') baseScore += 2;
    if (p.comboRank === 'E') baseScore -= 3;
    const estScore = Math.max(4, Math.min(40, baseScore - Math.min(24, (p.bugs || 0) * 2)));

    return { estScore, estRemWeeks, estTotalWeeks, estRemLabor, dirMatch, dirBonus };
  }

  function computeProjectQCD(G, p) {
    if (p.type === 'spot') {
      return {
        weeksLeft: p.weeksLeft,
        delayed: false,
        delayWeeks: 0,
        estScore: 0,
        estRevenue: p.pay,
        spentCost: 0,
        totalCost: 0,
        estProfit: p.pay,
        earlyBonus: false,
        delayPenaltyPct: 0,
        trendMult: 1.0,
        isHof: false,
        isProjected: false
      };
    }
    const isTryout = p.phase === 'tryout';
    const proj = isTryout ? null : estimateCompletionProjection(G, p);
    const estTotal = isTryout ? estimateProjectScore(p).estTotal : proj.estScore;
    const cMeta = comboMeta(p.comboRank);
    const weeksLeft = p.deadlineWeeks - p.elapsedWeeks;
    const delayed = weeksLeft < 0;
    const delayWeeks = delayed ? Math.abs(weeksLeft) : 0;

    // Timing factor uses actual remaining at tryout, or projected completion week before tryout
    const projWeeksLeft = isTryout ? weeksLeft : (p.deadlineWeeks - proj.estTotalWeeks);
    const earlyBonus = projWeeksLeft >= 2;
    const projDelayWeeks = projWeeksLeft < 0 ? Math.abs(projWeeksLeft) : 0;
    const delayPenaltyPct = projDelayWeeks > 0 ? Math.min(0.36, projDelayWeeks * 0.06) : 0;
    const timeMult = earlyBonus ? 1.08 : (1 - delayPenaltyPct);

    const trendMult = (G.activeTrend && G.activeTrend.parts.includes(p.partId)) ? G.activeTrend.payMult : 1.0;
    const isHof = estTotal >= 32;
    const bugMult = p.bugs > 0 ? Math.max(0.25, 1 - p.bugs * 0.08) : 1.0;
    const qualityMult = Math.max(0.65, estTotal / 25);
    const lowballMult = p.isLowball ? 0.72 : 1.0;

    const estRevenue = Math.max(40, Math.round(p.baseContractPay * qualityMult * cMeta.mult * trendMult * timeMult * bugMult * lowballMult * (isHof ? 1.15 : 1.0)));
    const spentCost = Math.round((p.materialCost || 0) + (p.extraCost || 0) + (p.reworkCost || 0) + (p.laborCostAcc || 0));
    const totalCost = isTryout ? spentCost : (spentCost + proj.estRemLabor);
    const estProfit = estRevenue - totalCost;

    return {
      weeksLeft, delayed, delayWeeks, estScore: estTotal,
      estRemWeeks: isTryout ? 0 : proj.estRemWeeks,
      estRevenue, spentCost, totalCost, estProfit, earlyBonus, delayPenaltyPct,
      trendMult, isHof, isProjected: !isTryout
    };
  }

  function previewNewProjectQuote(G, draft) {
    const oem = getOem(draft.oemId);
    const method = getMethod(draft.methodId);
    const pol = getPolicy(draft.policyId);
    const trt = getTreatment(draft.treatmentId || 'none');
    const trendCost = G.activeTrend ? G.activeTrend.costMult : 1.0;
    const trendPay = (G.activeTrend && G.activeTrend.parts.includes(draft.partId)) ? G.activeTrend.payMult : 1.0;
    const materialCost = Math.round(method.cost * oem.mult * pol.costMult * trendCost) + trt.cost;
    const deadlineWeeks = Math.max(6, oem.deadlineWeeks + (pol.deadlineDelta || 0));
    const baseContractPay = Math.round(oem.basePay * pol.payMult * (draft.isRush ? (draft.rushPayMult || 1.55) : 1.0));
    const upfrontPay = Math.round(baseContractPay * 0.25);
    const estRevenueStd = Math.round(baseContractPay * trendPay * (draft.isLowball ? 0.72 : 1.0));
    const estProfitStd = estRevenueStd - materialCost - Math.round(deadlineWeeks * 12);
    return { materialCost, deadlineWeeks, baseContractPay, upfrontPay, estRevenueStd, estProfitStd, trendPay };
  }

  /* ==================== PROJECT CREATION & MILESTONE QUEUE ==================== */
  function startMainProject(G, draftOpts = null, opts = {}) {
    const d = draftOpts || G.draft;
    const isRush = !!opts.isRush;
    if (!canAcceptProject(G, isRush)) return { ok: false, reason: '受注枠がいっぱいです' };
    const oem = getOem(d.oemId), method = getMethod(d.methodId), part = getPart(d.partId);
    const pol = getPolicy(d.policyId || 'normal'), trt = getTreatment(d.treatmentId || 'none');
    const trendCost = G.activeTrend ? G.activeTrend.costMult : 1.0;
    const materialCost = opts.materialCost ?? (Math.round(method.cost * oem.mult * pol.costMult * trendCost) + trt.cost);
    const deadlineWeeks = opts.deadlineWeeks ?? Math.max(6, oem.deadlineWeeks + (pol.deadlineDelta || 0) + (isRush ? -3 : 0));
    const baseContractPay = opts.baseContractPay ?? Math.round(oem.basePay * pol.payMult * (isRush ? (opts.rushPayMult || 1.55) : 1.0));
    const upfrontPay = opts.upfrontPay ?? Math.round(baseContractPay * 0.25);

    if (!opts.ignoreFunds && G.money - materialCost + upfrontPay < getFactory(G).creditLimit) {
      return { ok: false, reason: '与信限度額を超えるため受注できません' };
    }

    G.money = G.money - materialCost + upfrontPay;
    const rank = getComboRank(d.methodId, d.partId);
    const p = normalizeProject({
      id: G.nextProjId++,
      type: 'main',
      title: `${isRush ? '【特急】' : ''}${method.name}×${part.name}`,
      oemId: d.oemId,
      methodId: d.methodId,
      partId: d.partId,
      policyId: d.policyId || 'normal',
      treatmentId: d.treatmentId || 'none',
      dirs: { ...(d.dirs || G.draft.dirs) },
      comboRank: rank,
      phase: 'design',
      progress: 0,
      isRush,
      isLowball: !!opts.isLowball,
      priority: isRush ? 'high' : 'normal',
      deadlineWeeks,
      elapsedWeeks: 0,
      baseContractPay,
      upfrontPay,
      materialCost,
      extraCost: 0,
      reworkCost: 0,
      laborCostAcc: 0,
      gatesDone: { dr40: false, fin80: false, shot100: false }
    });
    G.projects.push(p);
    G.activeProjId = p.id;
    G.stats.maxConcurrent = Math.max(G.stats.maxConcurrent || 0, G.projects.length);
    G.milestoneQueue = G.milestoneQueue || [];
    G.milestoneQueue.push({ type: 'assign_design', projId: p.id });
    checkMissions(G);
    return { ok: true, project: p };
  }

  /* ==================== RUSH OFFER (NON-BLOCKING BADGE) ==================== */
  function generateRushOffer(G, rng = Math.random) {
    if (!canAcceptProject(G, true)) return null;
    const tpl = RUSH_TEMPLATES[Math.floor(rng() * RUSH_TEMPLATES.length)];
    const unlockedOems = OEMS.filter(o => G.unlockedOems[o.id]);
    const oem = unlockedOems[unlockedOems.length - 1] || OEMS[0];
    const methodId = G.unlockedMethods[tpl.methodId] ? tpl.methodId : 'single';
    const candParts = tpl.partPool.filter(pid => G.unlockedParts[pid]);
    const partId = candParts[Math.floor(rng() * candParts.length)] || 'bracket';
    const deadlineWeeks = Math.max(6, oem.deadlineWeeks + tpl.deadlineDelta);
    const estPay = Math.round(oem.basePay * tpl.payMult);
    const offer = {
      id: Date.now() + Math.floor(rng() * 1000),
      tplId: tpl.id,
      speaker: tpl.speaker,
      speakerName: tpl.speakerName,
      headline: tpl.headline,
      desc: tpl.desc,
      oemId: oem.id,
      methodId,
      partId,
      deadlineWeeks,
      rushPayMult: tpl.payMult,
      estPay,
      expiresWeeks: 3
    };
    G.rushOffer = offer;
    return offer;
  }

  function acceptRushOffer(G) {
    const offer = G.rushOffer;
    if (!offer) return { ok: false, reason: 'オファーは期限切れです' };
    if (!canAcceptProject(G, true)) return { ok: false, reason: '受注枠が上限です' };
    const res = startMainProject(G, {
      oemId: offer.oemId,
      methodId: offer.methodId,
      partId: offer.partId,
      policyId: 'rush',
      treatmentId: 'none',
      dirs: G.draft.dirs
    }, {
      isRush: true,
      rushPayMult: offer.rushPayMult,
      deadlineWeeks: offer.deadlineWeeks,
      ignoreFunds: true
    });
    if (res.ok) {
      G.rushOffer = null;
      G.rushCooldown = 7;
    }
    return res;
  }

  function declineRushOffer(G) {
    if (!G.rushOffer) return { ok: false };
    G.rushOffer = null;
    G.rushCooldown = 6;
    G.trust = Math.max(0, G.trust - 1);
    return { ok: true };
  }

  function startSpotProject(G, spotId) {
    if (!canAcceptProject(G, false)) return { ok: false, reason: '受注枠がいっぱいです' };
    const job = SPOT_JOBS.find(x => x.id === spotId);
    if (!job) return { ok: false, reason: '不明なスポット仕事です' };
    const p = normalizeProject({
      id: G.nextProjId++,
      type: 'spot',
      name: job.name,
      weeksLeft: job.weeks,
      totalWeeks: job.weeks,
      pay: job.pay,
      rp: job.rp,
      priority: 'normal'
    });
    G.projects.push(p);
    if (!G.activeProjId) G.activeProjId = p.id;
    G.stats.maxConcurrent = Math.max(G.stats.maxConcurrent || 0, G.projects.length);
    checkMissions(G);
    return { ok: true, project: p };
  }

  function enqueueGate(G, gate) {
    G.milestoneQueue = G.milestoneQueue || [];
    const exists = G.milestoneQueue.some(q => q.type === gate.type && q.projId === gate.projId);
    if (!exists) G.milestoneQueue.push(gate);
  }

  function advanceProjectProgress(G, p, deltaPct) {
    if (!p || p.type !== 'main') return [];
    const triggered = [];
    p.gatesDone = p.gatesDone || { dr40: false, fin80: false, shot100: false };
    p.progress = Math.min(100, p.progress + deltaPct);

    if (p.progress >= 40 && !p.gatesDone.dr40) {
      p.gatesDone.dr40 = true;
      if (p.phase === 'design') p.phase = 'machining';
      const gate = { type: 'dr40', projId: p.id };
      enqueueGate(G, gate);
      triggered.push(gate);
    }
    if (p.progress >= 80 && !p.gatesDone.fin80) {
      p.gatesDone.fin80 = true;
      if (p.phase === 'design' || p.phase === 'machining') p.phase = 'finishing';
      const gate = { type: 'fin80', projId: p.id };
      enqueueGate(G, gate);
      triggered.push(gate);
    }
    if (p.progress >= 100 && !p.gatesDone.shot100) {
      p.gatesDone.shot100 = true;
      p.phase = 'tryout';
      const gate = { type: 'shot100', projId: p.id };
      enqueueGate(G, gate);
      triggered.push(gate);
    }
    return triggered;
  }

  function applyOutsource(G, projId, optId, rng = Math.random) {
    const p = G.projects.find(x => x.id === projId && x.type === 'main');
    const op = OUTSOURCE_OPTS.find(x => x.id === optId);
    if (!p || !op || p.phase === 'tryout') return { ok: false, reason: '外注できない工程です' };
    if (G.money - op.cost < getFactory(G).creditLimit) return { ok: false, reason: '資金不足（与信限度）' };

    G.money -= op.cost;
    p.extraCost = (p.extraCost || 0) + op.cost;
    p.stats.prec += op.prec;
    p.stats.prod += op.prod;
    const bugAdded = rng() < op.bugChance ? 1 : 0;
    if (bugAdded) p.bugs += bugAdded;
    const gates = advanceProjectProgress(G, p, op.prog);
    return { ok: true, project: p, opt: op, bugAdded, gates };
  }

  /* ==================== WEEKLY RESOURCE & MACHINE CONTENTION ==================== */
  function resolveWeeklyAssignments(G) {
    const active = (G.projects || []).filter(p => p.priority !== 'hold');
    // Sort: high priority first -> rush -> shortest deadline first -> id
    active.sort((a, b) => {
      const pa = a.priority === 'high' ? 0 : 1;
      const pb = b.priority === 'high' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (!!a.isRush !== !!b.isRush) return a.isRush ? -1 : 1;
      const wa = a.type === 'spot' ? a.weeksLeft : (a.deadlineWeeks - a.elapsedWeeks);
      const wb = b.type === 'spot' ? b.weeksLeft : (b.deadlineWeeks - b.elapsedWeeks);
      if (wa !== wb) return wa - wb;
      return a.id - b.id;
    });

    const capLeft = computeMachineCapacities(G);
    const hasOwnPress = capLeft.hasOwnPress;
    const projStaffMap = new Map();
    active.forEach(p => {
      projStaffMap.set(p.id, []);
      p.assignedStaffIds = [];
      p.bottleneck = '';
      p.machEff = 1.0;
    });
    (G.projects || []).filter(p => p.priority === 'hold').forEach(p => {
      p.assignedStaffIds = [];
      p.bottleneck = '⏸保留中(納期は経過)';
      p.machEff = 0;
    });

    // 1. Dedicated staff assignments first
    const freeStaff = [];
    G.staff.forEach(s => {
      if (s.assignedProjId && projStaffMap.has(s.assignedProjId)) {
        projStaffMap.get(s.assignedProjId).push(s);
      } else {
        freeStaff.push(s);
      }
    });

    // 2. Ensure each active project gets at least 1 staff if available
    active.forEach(p => {
      if (projStaffMap.get(p.id).length > 0 || freeStaff.length === 0) return;
      const prefJobs = p.type === 'main' ? (PHASE_JOB_MAP[p.phase] || []) : ['mc', 'polish'];
      let pickIdx = freeStaff.findIndex(s => prefJobs.includes(s.job));
      if (pickIdx < 0) pickIdx = 0;
      const [chosen] = freeStaff.splice(pickIdx, 1);
      projStaffMap.get(p.id).push(chosen);
    });

    // 3. Distribute remaining free staff by phase match / priority
    while (freeStaff.length > 0 && active.length > 0) {
      const s = freeStaff.shift();
      let bestP = active[0], bestScore = -999;
      active.forEach((p, idx) => {
        const prefJobs = p.type === 'main' ? (PHASE_JOB_MAP[p.phase] || []) : ['mc', 'polish'];
        let score = (active.length - idx) * 2;
        if (prefJobs.includes(s.job)) score += 6;
        if (p.priority === 'high') score += 4;
        if (projStaffMap.get(p.id).length === 0) score += 10;
        if (score > bestScore) { bestScore = score; bestP = p; }
      });
      projStaffMap.get(bestP.id).push(s);
    }

    // 4. Machine capacity contention per phase
    const phaseLabel = { design: 'CAD設計', machining: 'MC加工', finishing: '仕上台', tryout: 'プレス' };
    active.forEach(p => {
      const staffList = projStaffMap.get(p.id) || [];
      p.assignedStaffIds = staffList.map(s => s.id);
      if (p.type === 'spot') {
        p.machEff = staffList.length > 0 ? 1.0 : 0.25;
        if (staffList.length === 0) p.bottleneck = '👷人手不足!';
        return;
      }
      const hasSetupPro = staffList.some(s => s.trait === 'setup_pro');
      if (p.phase === 'tryout' && !hasOwnPress) {
        p.machEff = 0.65;
        p.bottleneck = '🏭外部プレス借用(-15万/週)';
      } else {
        const avail = capLeft[p.phase] || 0;
        if (avail >= 1.0) {
          capLeft[p.phase] = Math.max(0, avail - 1.0);
          p.machEff = Math.min(1.4, 1.0 + Math.min(2, capLeft[p.phase]) * 0.15);
        } else if (avail > 0) {
          const eff = Math.max(0.45, avail);
          capLeft[p.phase] = 0;
          p.machEff = Math.min(1.0, eff + (hasSetupPro ? 0.15 : 0));
          p.bottleneck = `⚙${phaseLabel[p.phase]}取り合い!`;
        } else {
          p.machEff = Math.min(1.0, 0.35 + (hasSetupPro ? 0.15 : 0));
          p.bottleneck = `⚙${phaseLabel[p.phase]}渋滞!`;
        }
      }
      if (staffList.length === 0) {
        p.bottleneck = p.bottleneck ? `👷人手不足・${p.bottleneck}` : '👷人手不足!';
      }
    });

    return { orderedActive: active, projStaffMap, hasOwnPress };
  }

  /* ==================== STAFF TRAINING & UNLOCKS ==================== */
  function trainStaff(G, staffId, trainingId) {
    const t = TRAININGS.find(x => x.id === trainingId);
    const target = G.staff.find(x => x.id === staffId);
    if (!t || !target) return { ok: false, reason: '対象が見つかりません' };
    if (G.money < t.cost || G.rp < t.rp) return { ok: false, reason: '資金または研究Pが不足' };
    G.money -= t.cost;
    G.rp -= t.rp;
    if (t.stat === 'all') {
      target.des += t.gain; target.mac += t.gain; target.fin += t.gain; target.adj += t.gain;
    } else {
      target[t.stat] += t.gain;
    }
    target.jobLv[target.job] = Math.min(5, (target.jobLv[target.job] || 1) + 1);
    target.fire = 2.0; target.bubble = '成長した!'; target.bubbleT = 2.0;
    let unlockedPart = null;
    if (t.unlockPart && !G.unlockedParts[t.unlockPart]) {
      G.unlockedParts[t.unlockPart] = true;
      unlockedPart = t.unlockPart;
    }
    const unlocks = checkUnlocks(G);
    return { ok: true, target, training: t, unlockedPart, unlocks };
  }

  function checkUnlocks(G) {
    const messages = [];
    const hasMc3 = G.staff.some(s => (s.jobLv.mc || 0) >= 3);
    const hasCad3 = G.staff.some(s => (s.jobLv.cad || 0) >= 3);
    const hasCae = G.staff.some(s => s.job === 'cae' || (s.jobLv.cae || 0) >= 1);
    if (hasMc3 && !G.unlockedMethods.tandem) { G.unlockedMethods.tandem = true; messages.push('🎉 新方式「タンデム型」をひらめいた！'); }
    if (hasCad3 && !G.unlockedMethods.transfer) { G.unlockedMethods.transfer = true; messages.push('🎉 新方式「トランスファー型」をひらめいた！'); }
    if (hasCae && !G.unlockedMethods.hot) { G.unlockedMethods.hot = true; messages.push('🎉 新方式「ホットスタンプ型」をひらめいた！'); }
    if (G.factoryLv >= 3 && !G.unlockedMethods.giga) { G.unlockedMethods.giga = true; messages.push('🎉 新方式「大型ダイカスト型」が解放！'); }
    if (G.trust >= 35 && !G.unlockedParts.sill) { G.unlockedParts.sill = true; messages.push('🎉 新部品「サイドシル」受注可能！'); }
    if (G.trust >= 55 && !G.unlockedParts.bumper) { G.unlockedParts.bumper = true; messages.push('🎉 新部品「バンパービーム」受注可能！'); }
    return messages;
  }

  function checkMissions(G) {
    G.claimedMissions = G.claimedMissions || {};
    const newlyDone = [];
    MISSIONS.forEach(m => {
      if (G.claimedMissions[m.id]) return;
      if (m.check(G)) {
        G.claimedMissions[m.id] = true;
        if (m.pay) G.money += m.pay;
        if (m.rp) G.rp += m.rp;
        if (m.trust) G.trust += m.trust;
        newlyDone.push(m);
      }
    });
    return newlyDone;
  }

  /* ==================== FINISH PROJECT ==================== */
  function finishProject(G, p, rng = Math.random) {
    const oem = getOem(p.oemId), part = getPart(p.partId), cMeta = comboMeta(p.comboRank);
    const { estTotal, dirMatch } = estimateProjectScore(p);

    const scores = [0, 0, 0, 0];
    let rem = estTotal;
    for (let i = 0; i < 4; i++) {
      const avg = Math.round(rem / (4 - i));
      const sc = Math.max(1, Math.min(10, avg + (i < 3 ? Math.floor(rng() * 3) - 1 : 0)));
      scores[i] = sc; rem -= sc;
    }
    const total = scores.reduce((a, b) => a + b, 0);
    const isHof = total >= 32;

    const weeksLeft = p.deadlineWeeks - p.elapsedWeeks;
    const delayed = weeksLeft < 0;
    const delayWeeks = delayed ? Math.abs(weeksLeft) : 0;
    const earlyBonus = weeksLeft >= 2;
    const delayPenaltyPct = delayed ? Math.min(0.36, delayWeeks * 0.06) : 0;
    const timeMult = earlyBonus ? 1.08 : (1 - delayPenaltyPct);
    const trendMult = (G.activeTrend && G.activeTrend.parts.includes(p.partId)) ? G.activeTrend.payMult : 1.0;
    const bugMult = p.bugs > 0 ? Math.max(0.25, 1 - p.bugs * 0.08) : 1.0;
    const qualityMult = Math.max(0.65, total / 25);
    const lowballMult = p.isLowball ? 0.72 : 1.0;

    const revenue = Math.max(40, Math.round(p.baseContractPay * qualityMult * cMeta.mult * trendMult * timeMult * bugMult * lowballMult * (isHof ? 1.15 : 1.0)));
    const settlement = revenue - (p.upfrontPay || 0);
    const totalCost = Math.round((p.materialCost || 0) + (p.extraCost || 0) + (p.reworkCost || 0) + (p.laborCostAcc || 0));
    const profit = revenue - totalCost;

    // Repeat/maintenance income: ONLY quality molds (total >= 26 && bugs <= 1), balanced down ~50%
    const perWeek = (total >= 26 && p.bugs <= 1) ? Math.max(8, Math.round((oem.basePay * qualityMult * 0.35) / 8)) : 0;
    if (perWeek > 0) G.royalties.push({ name: p.title, weeksLeft: 8, perWeek });

    G.money += settlement;
    let trustDelta = Math.max(1, Math.round(total / 6)) + (isHof ? 5 : 0);
    if (earlyBonus) trustDelta += 2;
    if (delayed) trustDelta -= delayWeeks * 2;
    if (p.isRush && !delayed) trustDelta += 4;
    if (p.isLowball && !delayed && p.bugs === 0) trustDelta += 6;
    G.trust = Math.max(0, G.trust + trustDelta);

    const cKey = `${p.methodId}:${p.partId}`;
    const firstDiscover = !G.discoveredCombos[cKey];
    G.discoveredCombos[cKey] = p.comboRank;
    G.discoveredDirParts = G.discoveredDirParts || {};
    G.discoveredDirParts[p.partId] = true;

    let lvUpMsg = '';
    if (dirMatch >= 4 && (G.methodLv[p.methodId] || 1) < 5) {
      G.methodLv[p.methodId] = (G.methodLv[p.methodId] || 1) + 1;
      G.dirPoints += 2;
      lvUpMsg = '方式LvUP! 方向性ポイント+2';
    }
    G.staff.forEach(s => {
      const cur = s.jobLv[s.job] || 1;
      if (cur < 5 && rng() < 0.65) { s.jobLv[s.job] = cur + 1; s.des += 2; s.mac += 2; s.fin += 2; s.adj += 2; }
      if (s.assignedProjId === p.id) s.assignedProjId = null;
    });
    if (isHof) G.hallOfFameCount++;
    if (p.isRush) G.stats.rushCleared = (G.stats.rushCleared || 0) + 1;
    G.stats.totalProfit = (G.stats.totalProfit || 0) + profit;

    const record = {
      year: G.year, month: G.month, title: p.title, oemId: p.oemId, oem: oem.name,
      total, isHof, bugsLeft: p.bugs, revenue, settlement,
      upfrontPay: p.upfrontPay || 0,
      materialCost: p.materialCost || 0,
      extraCost: p.extraCost || 0,
      reworkCost: p.reworkCost || 0,
      laborCostAcc: p.laborCostAcc || 0,
      profit, delayed, delayWeeks, earlyBonus,
      isRush: !!p.isRush,
      stats: { ...p.stats },
      comboRank: p.comboRank
    };
    G.history.unshift(record);
    G.projects = G.projects.filter(x => x.id !== p.id);
    if (G.activeProjId === p.id) G.activeProjId = G.projects[0]?.id ?? null;

    const unlocks = checkUnlocks(G);
    const doneMissions = checkMissions(G);
    return {
      record, scores, settlement, perWeek, firstDiscover, lvUpMsg,
      isTrend: trendMult > 1, trustDelta, unlocks, doneMissions
    };
  }

  /* ==================== AWARD EVALUATION (BALANCED!) ==================== */
  function evaluateYearAwards(G) {
    const thisYear = G.history.filter(h => h.year === G.year);
    const oemTier = (h) => getOem(h.oemId || 'g1').tier || 1;
    const localCand = thisYear.find(h => !h.delayed && h.bugsLeft === 0 && h.total >= 30);
    const precCand = thisYear
      .filter(h => oemTier(h) >= 2 && (h.stats?.prec || 0) >= 95 && h.total >= 32)
      .sort((a, b) => (b.stats?.prec || 0) - (a.stats?.prec || 0))[0];
    const duraCand = thisYear
      .filter(h => oemTier(h) >= 2 && (h.stats?.dura || 0) >= 100 && h.total >= 32)
      .sort((a, b) => (b.stats?.dura || 0) - (a.stats?.dura || 0))[0];
    const recallCand = thisYear.find(h => h.bugsLeft >= 6 || (h.delayWeeks || 0) >= 4);
    const gpCand = thisYear
      .filter(h => oemTier(h) >= 3 && !h.delayed && h.bugsLeft === 0 && h.total >= 36)
      .sort((a, b) => b.total - a.total)[0];

    const cands = { local: localCand, prec: precCand, dura: duraCand, recall: recallCand, gp: gpCand };
    let prize = 0, rpBonus = 0, trustBonus = 0;

    const rows = AWARD_BENCHMARKS.map(b => {
      const hit = cands[b.id];
      const ours = !!hit;
      if (ours) {
        if (b.prize) prize += b.prize;
        if (b.rp) rpBonus += b.rp;
        trustBonus += b.trust;
        if (b.id === 'gp') G.awards.push(`${G.year}GP`);
        else if (b.id === 'prec') G.awards.push(`${G.year}精度`);
        else if (b.id === 'dura') G.awards.push(`${G.year}耐久`);
        else if (b.id === 'local') G.awards.push(`${G.year}奨励`);
      }
      return {
        id: b.id,
        label: b.label,
        reqText: b.reqText,
        winner: ours ? hit.title : b.rival,
        ours,
        prize: ours ? b.prize : 0,
        rp: ours ? b.rp : 0,
        bad: !!b.bad,
        gp: !!b.gp
      };
    });

    G.money += prize;
    G.rp += rpBonus;
    G.trust = Math.max(0, G.trust + trustBonus);
    const doneMissions = checkMissions(G);
    return { rows, prize, rpBonus, trustBonus, doneMissions };
  }

  /* ==================== CONTEXTUAL EVENT PICKER ==================== */
  function pickContextualEvent(G, rng = Math.random) {
    const mainProjs = (G.projects || []).filter(p => p.type === 'main' && p.priority !== 'hold');
    const machiningProjs = mainProjs.filter(p => p.phase === 'machining');
    const heatProjs = mainProjs.filter(p => (p.phase === 'machining' || p.phase === 'finishing') && p.treatmentId && p.treatmentId !== 'none');
    const preTryProjs = mainProjs.filter(p => p.phase !== 'tryout');

    const pool = [
      // Instant (non-blocking toast) minor positives
      { id: 'steel_scrap', instant: true },
      { id: 'calendar', instant: true },
      { id: 'neighbor_gift', instant: true },
      // Interactive choice events
      { id: 'coffee' }, { id: 'rush_repair' }, { id: 'media' }, { id: 'misumi_sale' },
      { id: 'oem_visit' }, { id: 'machine_noise' }, { id: 'safety_patrol' },
      { id: 'summer_heat' }, { id: 'school_tour' }, { id: 'veteran_note' },
      { id: 'power_cut' }, { id: 'kaizen_contest' }, { id: 'deadline_rush' },
      { id: 'cost_down' }, { id: 'flu_outbreak' }, { id: 'crane_bump' },
      { id: 'oseibo_delicious' }, { id: 'korean_nori' }, { id: 'hand_panel' }, { id: 'cf_broken' }
    ];

    if (canAcceptProject(G, true)) pool.push({ id: 'rush_order' }, { id: 'dumb_sales_lowball' });
    if (machiningProjs.length > 0) {
      pool.push({ id: 'tool_break', projId: machiningProjs[0].id }, { id: 'tool_break', projId: machiningProjs[0].id });
    }
    if (heatProjs.length > 0) {
      pool.push({ id: 'heat_crack', projId: heatProjs[0].id }, { id: 'heat_crack', projId: heatProjs[0].id });
    }
    if (preTryProjs.length > 0) {
      const pid = preTryProjs[0].id;
      pool.push(
        { id: 'design_change', projId: pid }, { id: 'design_change', projId: pid },
        { id: 'night_owl', projId: pid },
        { id: 'truck_waiting', projId: pid }, { id: 'truck_waiting', projId: pid },
        { id: 'midnight_tryout', projId: pid },
        { id: 'fake_dim_in', projId: pid }, { id: 'fake_dim_in', projId: pid },
        { id: 'fake_dim_out', projId: pid },
        { id: 'staff_idea', projId: pid }
      );
    }
    if (G.staff.length >= 3) pool.push({ id: 'poach' });
    if (G.history.length >= 1) pool.push({ id: 'claim_call' });

    const chosen = pool[Math.floor(rng() * pool.length)];
    if (chosen.id === 'tool_break') {
      const p = G.projects.find(x => x.id === chosen.projId);
      const tb = TOOL_BREAK_BY_OEM[p?.oemId || 'g1'] || TOOL_BREAK_BY_OEM.g1;
      return { ...chosen, headline: tb.headline, msg: tb.msg, mult: tb.mult };
    }
    if (chosen.id === 'heat_crack') {
      const p = G.projects.find(x => x.id === chosen.projId);
      const trt = getTreatment(p?.treatmentId || 'quench');
      return { ...chosen, treatmentName: trt.name };
    }
    return chosen;
  }

  /* ==================== WEEKLY SIMULATION TICK ==================== */
  function stepWeek(G, opts = {}) {
    const rng = opts.rng || Math.random;
    if (G.paused || opts.modalOpen || opts.isBuildMode) {
      return { skipped: true, popups: [], sparks: [], completedSpots: [], completedMains: [], events: [], triggers: [] };
    }

    const res = { skipped: false, popups: [], sparks: [], completedSpots: [], completedMains: [], events: [], triggers: [] };
    G.week++;
    let monthChanged = false;
    if (G.week > 4) {
      G.week = 1; G.month++; monthChanged = true;
      if (G.month > 12) { G.month = 1; G.year++; }
    }

    // Royalties (repeat/maintenance income for quality dies)
    for (let i = G.royalties.length - 1; i >= 0; i--) {
      const r = G.royalties[i];
      G.money += r.perWeek; r.weeksLeft--;
      if (rng() < 0.45) res.popups.push({ text: `+${r.perWeek}万`, color: '#d48c00', c: 2 + rng() * 2, r: 2 });
      if (r.weeksLeft <= 0) G.royalties.splice(i, 1);
    }

    // Monthly fixed costs + overdraft interest + recovery
    if (monthChanged) {
      const layout = computeLayoutBonuses(G);
      const sal = G.staff.reduce((sum, s) => sum + (s.sal || 20), 0);
      const upkeep = getFactory(G).upkeep;
      let interest = 0;
      if (G.money < 0) {
        interest = Math.max(5, Math.round(Math.abs(G.money) * 0.03));
      }
      const total = sal + upkeep + interest;
      G.money -= total;
      if (G.bailoutDebt > 0) {
        const pay = Math.min(G.bailoutDebt, 25);
        G.money -= pay; G.bailoutDebt -= pay;
      }
      res.popups.push({ text: `固定費 -${total}万`, color: '#e02828', c: 2.2, r: 1.4 });
      const chiefBonus = G.staff.some(s => s.job === 'chief') ? 10 : 0;
      G.staff.forEach(s => { s.energy = Math.min(100, s.energy + 18 + chiefBonus + layout.energyBonus); });

      if (G.month === 4 && G.year >= 2) {
        const t = TRENDS[Math.floor(rng() * TRENDS.length)];
        G.activeTrend = t;
        res.events.push({ type: 'trend', trend: t });
      }
      OEMS.forEach(o => {
        if (o.year === G.year && G.month === 4 && !G.unlockedOems[o.id]) {
          res.triggers.push(`📢 新時代到来！${o.name}の認定が解放！`);
        }
      });
      if (G.month === 7 && G.year >= 2) res.events.push({ type: 'expo' });
      if (G.month === 10) res.events.push({ type: 'symposium' });
      if (G.month === 12) res.events.push({ type: 'award' });
      if (G.money < getFactory(G).creditLimit && G.lastBailoutYr !== G.year) {
        G.lastBailoutYr = G.year;
        res.events.push({ type: 'bailout' });
      }
    }

    // Resolve resource & machine contention
    const { projStaffMap, hasOwnPress } = resolveWeeklyAssignments(G);
    const layout = computeLayoutBonuses(G);
    const hasChief = G.staff.some(s => s.job === 'chief');
    const activeCount = (G.projects || []).filter(p => p.priority !== 'hold').length || 1;
    const weeklyFixedShare = Math.round((G.staff.reduce((sum, s) => sum + (s.sal || 20), 0) + getFactory(G).upkeep) / 4);

    // Tick every project
    const snapshot = [...(G.projects || [])];
    snapshot.forEach(p => {
      if (p.type === 'spot') {
        if (p.priority === 'hold') return;
        const assigned = projStaffMap.get(p.id) || [];
        const step = assigned.length > 0 ? 1 : 0;
        p.weeksLeft -= step;
        if (assigned[0]) {
          res.popups.push({ text: '+作業', color: '#228b44', c: assigned[0].c, r: assigned[0].r });
          res.sparks.push({ c: assigned[0].c, r: assigned[0].r, count: 4 });
        }
        if (p.weeksLeft <= 0) {
          G.money += p.pay; G.rp += p.rp; G.trust += 2;
          G.staff.forEach(s => { if (s.assignedProjId === p.id) s.assignedProjId = null; });
          G.projects = G.projects.filter(x => x.id !== p.id);
          if (G.activeProjId === p.id) G.activeProjId = G.projects[0]?.id ?? null;
          res.completedSpots.push(p);
        }
        return;
      }

      // Main project: deadline always advances (even when held!)
      p.elapsedWeeks = (p.elapsedWeeks || 0) + 1;
      if (p.priority === 'hold') return;

      const assigned = projStaffMap.get(p.id) || [];
      p.laborCostAcc = (p.laborCostAcc || 0) + Math.max(4, Math.round(weeklyFixedShare / activeCount));
      if (assigned.length === 0) return;

      const pol = getPolicy(p.policyId), oem = getOem(p.oemId), cMeta = comboMeta(p.comboRank);
      const isUrgent = p.isRush || (p.deadlineWeeks - p.elapsedWeeks <= 2);

      if (p.phase !== 'tryout') {
        const baseSpd = (3.4 + assigned.length * 1.45 + ((layout.counts.mc || 0) + (layout.counts.mc5 || 0) + (layout.counts.gantry_mc || 0) * 2) * 0.25) * pol.spd * (p.machEff || 1.0);
        let spd = baseSpd;
        if (hasChief) spd *= 1.1;
        if (isUrgent && assigned.some(s => s.trait === 'firefighter')) spd *= 1.22;

        // Advance with milestone gate protection
        advanceProjectProgress(G, p, spd);

        assigned.forEach(s => {
          const trait = getTrait(s.trait);
          const isLead = s.id === p.leadId;
          const leadMult = isLead ? p.leadMult : 0.78;
          const energyMult = 0.6 + (s.energy / 100) * 0.5;
          const jobMult = s.job === 'micron' ? 1.45 : 1.0;
          const traitMult = (trait.phase && trait.phase === p.phase) ? trait.gainMult : 1.0;
          const rnd = 0.85 + rng() * 0.3;

          let baseVal = s.des + layout.desBonus, targetKey = 'prec', col = '#1a56b0';
          if (p.phase === 'design') {
            baseVal = s.des + layout.desBonus;
            targetKey = rng() < 0.55 ? 'prec' : 'form';
            col = targetKey === 'prec' ? '#1a56b0' : '#7a3ec8';
          } else if (p.phase === 'machining') {
            baseVal = s.mac + layout.macBonus;
            targetKey = rng() < 0.55 ? 'prod' : 'prec';
            col = targetKey === 'prod' ? '#d47c00' : '#1a56b0';
            res.sparks.push({ c: s.c, r: s.r, count: 4 });
          } else {
            baseVal = s.fin + layout.finBonus;
            targetKey = rng() < 0.55 ? 'dura' : 'form';
            col = targetKey === 'dura' ? '#1e8a42' : '#7a3ec8';
          }

          const trt = getTreatment(p.treatmentId);
          const trtGainMult = targetKey === 'dura' ? trt.duraMult : (targetKey === 'form' ? trt.formMult : 1.0);
          const gain = Math.max(1, Math.round((baseVal / 9.2) * cMeta.mult * layout.synMult * pol.qual * leadMult * energyMult * jobMult * traitMult * rnd * trtGainMult));
          p.stats[targetKey] += gain;
          const eCost = Math.max(1, Math.round(3 * (trait.energyCostMult || 1.0)));
          s.energy = Math.max(15, s.energy - eCost);
          res.popups.push({ text: `+${gain}`, color: col, c: s.c, r: s.r });

          const nearRest = G.placed.some(pl => (pl.type === 'vending' || pl.type === 'plant') && Math.hypot(pl.c - s.c, pl.r - s.r) < 1.3);
          if (nearRest && s.energy < 65) { s.energy = Math.min(100, s.energy + 12); s.bubble = '休憩中♪'; s.bubbleT = 1.6; }
          if (gain >= 6 || (pol.id === 'budget' && rng() < 0.25)) {
            s.fire = 2.4; s.bubble = BUBBLES[Math.floor(rng() * BUBBLES.length)]; s.bubbleT = 2.0;
          }
          if (rng() < 0.22 * pol.rp) {
            const rpGain = Math.max(1, Math.round(1.5 * pol.rp));
            G.rp += rpGain;
            res.popups.push({ text: `💾+${rpGain}`, color: '#1a56b0', c: s.c + 0.25, r: s.r - 0.2 });
          }
        });

        const totalAdj = assigned.reduce((sum, s) => sum + s.adj + (s.job === 'cae' ? 35 : 0), 0) + layout.adjBonus * 3;
        const traitBugMult = assigned.some(s => s.trait === 'stethoscope') ? 0.75 : 1.0;
        const trt = getTreatment(p.treatmentId);
        const bugProb = (oem.bugRate * trt.bugMult * traitBugMult) / (1 + totalAdj / 110);
        if (rng() < bugProb) {
          p.bugs++;
          const bName = BUG_NAMES[Math.floor(rng() * BUG_NAMES.length)];
          res.popups.push({ text: `👾${bName}!`, color: '#e02828', c: 2.8, r: 2.2 });
          res.triggers.push(`⚠ ${p.title}：${bName}発生（残${p.bugs}件）`);
        }

        if (!p.challengeDone && p.progress >= 55 && p.progress <= 78 && rng() < 0.16) {
          p.challengeDone = true;
          res.events.push({ type: 'challenge', projId: p.id });
        }
      } else {
        // Tryout phase
        if (!hasOwnPress) {
          // External press rental!
          G.money -= 15;
          p.reworkCost = (p.reworkCost || 0) + 15;
          res.popups.push({ text: '借用-15万', color: '#dc2626', c: 2.5, r: 1.5 });
        }
        if (p.bugs > 0) {
          const pressCap = Math.max(1, Math.round((computeMachineCapacities(G).tryout || 0.7) * 1.1));
          const fixed = Math.min(p.bugs, pressCap + (rng() < 0.35 ? 1 : 0));
          p.bugs -= fixed;
          const rpGain = fixed * 3; G.rp += rpGain;
          res.popups.push({ text: `💾+${rpGain}`, color: '#1a56b0', c: 2.5, r: 2.0 });
        }
        if (p.bugs <= 0) {
          res.completedMains.push(finishProject(G, p, rng));
        }
      }
    });

    // Rush offer badge lifecycle (non-blocking opportunity to accept rush overflow)
    if (G.rushOffer) {
      G.rushOffer.expiresWeeks = (G.rushOffer.expiresWeeks || 1) - 1;
      if (G.rushOffer.expiresWeeks <= 0) {
        G.rushOffer = null;
        G.rushCooldown = 6;
        res.triggers.push('⏰ 特急オファーの回答期限が切れました');
      }
    } else if ((G.projects || []).some(p => p.type === 'main') && canAcceptProject(G, true)) {
      G.rushCooldown = (G.rushCooldown ?? 5) - 1;
      if (G.rushCooldown <= 0 && rng() < 0.45) {
        const offer = generateRushOffer(G, rng);
        if (offer) {
          res.triggers.push(`🔥 ${offer.speakerName}から特急オファー到着！(右上バッジから確認)`);
        }
      }
    }

    // Random factory event pacing: 7-10 weeks cooldown
    const isIntroGrace = (G.year === 1 && G.month === 4 && G.week <= 3);
    if (!isIntroGrace && res.events.length === 0) {
      G.eventCooldown = (G.eventCooldown ?? 8) - 1;
      if (G.eventCooldown <= 0 && rng() < 0.42) {
        G.eventCooldown = 7 + Math.floor(rng() * 4);
        res.events.push({ type: 'random', event: pickContextualEvent(G, rng) });
      }
    }

    const doneMissions = checkMissions(G);
    res.doneMissions = doneMissions;
    return res;
  }

  function calcClearScore(G) {
    return Math.floor(
      Math.max(0, G.money) * 2 +
      G.trust * 150 +
      G.hallOfFameCount * 3000 +
      G.awards.length * 5000 +
      Object.keys(G.discoveredCombos).length * 400 +
      Object.keys(G.discoveredSpecs).length * 1500 +
      G.placed.length * 250 +
      Math.max(0, G.stats?.totalProfit || 0) * 1.2
    );
  }

  KG.sim = {
    SAVE_KEY,
    getFacility, getFactory, getFloorType, getJob, getTrait, getOem, getMethod, getPart, getPolicy, getTreatment,
    getComboRank, comboMeta, getMaxProjects, canAcceptProject,
    createInitialState, normalizeProject, migrateSave,
    getFootprint, getPlacedAt, canPlaceAt, minItemDist,
    computeLayoutBonuses, computeMachineCapacities,
    estimateProjectScore, estimateCompletionProjection, computeProjectQCD, previewNewProjectQuote,
    startMainProject, startSpotProject, generateRushOffer, acceptRushOffer, declineRushOffer,
    enqueueGate, advanceProjectProgress, applyOutsource,
    resolveWeeklyAssignments, trainStaff, checkUnlocks, checkMissions,
    finishProject, evaluateYearAwards, pickContextualEvent, stepWeek, calcClearScore
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = KG.sim;
  }
})();
