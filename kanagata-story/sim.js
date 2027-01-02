(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};
  const data = (typeof module !== 'undefined' && module.exports && typeof require === 'function' && !KG.data)
    ? require('./data.js')
    : KG.data;

  const {
    FLOOR_TYPES, FACILITIES, FACILITY_SYNERGIES, SPECIALTY_AREAS, FACILITY_ADDONS, RD_TECHS,
    CLIENT_RANKS, CERT_LEVELS, TRENDS,
    OEMS, TOOL_BREAK_BY_OEM, METHODS, PARTS, PART_BUG_POOLS, COMBO_TABLE, POLICIES,
    TREATMENTS, STD_PARTS, OUTSOURCE_OPTS, DIRECTIONS, JOBS, PHASE_JOB_MAP,
    STAFF_TRAITS, TRAININGS, FACTORIES, INITIAL_STAFF_DEFS, HIRE_POOL,
    SPOT_JOBS, AWARD_BENCHMARKS, MISSIONS, RUSH_TEMPLATES, BUG_NAMES, BUBBLES,
    MATURATION_TIERS, MEASUREMENT_SPECS, MATURATION_METHODS
  } = data;

  const SCHEMA_VERSION = 9;
  const SAVE_KEY = 'kanagata_story_v5';

  /* ==================== LOOKUP HELPERS ==================== */
  function getFacility(type) { return FACILITIES.find(f => f.id === type) || FACILITIES[0]; }
  function getFactory(G) { return FACTORIES[G.factoryLv] || FACTORIES[0]; }
  function getFloorType(id) { return FLOOR_TYPES.find(f => f.id === id) || FLOOR_TYPES[0]; }
  function getAddon(id) { return FACILITY_ADDONS.find(a => a.id === id) || null; }
  function getRdTech(id) { return RD_TECHS.find(t => t.id === id) || null; }
  function getJob(id) { return JOBS.find(j => j.id === id) || JOBS[0]; }
  function getTrait(id) { return STAFF_TRAITS.find(t => t.id === id) || STAFF_TRAITS[0]; }
  function getCertLevel(lv) { return CERT_LEVELS[Math.max(0, Math.min(CERT_LEVELS.length - 1, lv || 0))]; }
  function getOem(id) { return OEMS.find(o => o.id === id) || OEMS[0]; }
  function getMethod(id) { return METHODS.find(m => m.id === id) || METHODS[0]; }
  function getPart(id) { return PARTS.find(p => p.id === id) || PARTS[0]; }
  function getPolicy(id) { return POLICIES.find(p => p.id === id) || POLICIES[0]; }
  function getTreatment(id) { return TREATMENTS.find(t => t.id === id) || TREATMENTS[0]; }
  function getMaturationTier(part) {
    const s = Math.max(1, Math.min(5, (part && part.stars) || 1));
    return (MATURATION_TIERS && MATURATION_TIERS[s]) || { baseAcc: 78, deadlineAdd: 0, payMult: 1.0, stdBudget: 0, stdWeeks: 1, defaultMode: 'auto' };
  }
  function getMeasurementSpec(part) {
    const cat = (part && part.category) || 'small';
    return (MEASUREMENT_SPECS && MEASUREMENT_SPECS[cat]) || MEASUREMENT_SPECS.small;
  }
  function getMaturationMethod(id) { return (MATURATION_METHODS || []).find(m => m.id === id) || null; }
  function getComboRank(m, p) { return COMBO_TABLE[`${m}:${p}`] || 'B'; }

  function getStaffTraits(s) {
    const out = [];
    if (s?.trait) out.push(getTrait(s.trait));
    if (s?.subTrait && s.subTrait !== s.trait) out.push(getTrait(s.subTrait));
    return out;
  }
  function staffHasTrait(s, traitId) {
    return s?.trait === traitId || s?.subTrait === traitId;
  }

  function getEffectiveSize(type, rot = 0) {
    const f = getFacility(type);
    const bw = f.w || 1, bh = f.h || 1;
    return rot === 1 ? { w: bh, h: bw } : { w: bw, h: bh };
  }

  function getClientRankInfo(G, oemId) {
    const rep = Math.max(0, (G.clientRep && G.clientRep[oemId]) || 0);
    let cur = CLIENT_RANKS[0];
    let next = CLIENT_RANKS[1] || null;
    for (let i = 0; i < CLIENT_RANKS.length; i++) {
      if (rep >= CLIENT_RANKS[i].min) {
        cur = CLIENT_RANKS[i];
        next = CLIENT_RANKS[i + 1] || null;
      }
    }
    const oem = getOem(oemId);
    return { rep, rank: cur.rank, label: cur.label, cls: cur.cls, payMult: cur.payMult, nextMin: next ? next.min : null, nextRank: next ? next.rank : null, makerName: oem.makerName || oem.name };
  }

  function isSeriesOrderEligible(G, oemId, partId) {
    const rk = getClientRankInfo(G, oemId);
    if (rk.rank !== 'A' && rk.rank !== 'S') return false;
    const recentSame = (G.lastOemId === oemId && G.lastPartId && G.lastPartId !== partId);
    const activeSame = (G.projects || []).some(p => p.type === 'main' && p.oemId === oemId && p.partId !== partId);
    return !!(recentSame || activeSame);
  }

  function getCompanyTechGrade(G) {
    let maxStars = 1;
    PARTS.forEach(pt => {
      if (G.unlockedParts && G.unlockedParts[pt.id]) {
        maxStars = Math.max(maxStars, pt.stars || 1);
      }
    });
    const table = {
      1: { level: 1, title: 'Lv.1 小物プレス型工房', stars: 1 },
      2: { level: 2, title: 'Lv.2 内板・機能部品金型メーカー', stars: 2 },
      3: { level: 3, title: 'Lv.3 骨格・構造部品金型メーカー', stars: 3 },
      4: { level: 4, title: 'Lv.4 Aクラス外板認定マイスター', stars: 4 },
      5: { level: 5, title: 'Lv.5 次世代超大型金型マザー工場', stars: 5 }
    };
    return table[maxStars] || table[1];
  }

  function evaluatePartEquipFit(G, partId) {
    const part = getPart(partId);
    const hasType = (ids) => (G.placed || []).some(p => ids.includes(p.type));
    const cat = part.category || 'small';
    if (cat === 'small') {
      return { level: 'optimal', spdMult: 1.0, bugMult: 1.0, qualMult: 1.0, label: '◎小型ライン最適', cls: 'tag-a' };
    }
    if (cat === 'inner') {
      const hasPress = hasType(['press', 'servo', 'tandem_press', 'spotting_press']);
      return hasPress
        ? { level: 'optimal', spdMult: 1.04, bugMult: 0.96, qualMult: 1.0, label: '◎内板プレス適合', cls: 'tag-a' }
        : { level: 'ok', spdMult: 0.90, bugMult: 1.12, qualMult: 0.96, label: '△自社プレス推奨', cls: 'tag-b' };
    }
    if (cat === 'frame') {
      const frameTypes = ['cae_soft', 'wire', 'mc5', 'gantry_mc', 'spotting_press', 'servo', 'tandem_press', 'heat_furnace', 'smart_line'];
      const distinct = new Set((G.placed || []).map(p => p.type).filter(t => frameTypes.includes(t))).size;
      if (distinct >= 2) return { level: 'master', spdMult: 1.06, bugMult: 0.90, qualMult: 1.05, label: '◎大物・骨格体制', cls: 'tag-s' };
      if (distinct === 1) return { level: 'ok', spdMult: 1.0, bugMult: 1.0, qualMult: 1.0, label: '○骨格対応可', cls: 'tag-a' };
      return { level: 'strained', spdMult: 0.82, bugMult: 1.25, qualMult: 0.92, label: '⚠大物設備不足(減速)', cls: 'tag-e' };
    }
    if (cat === 'outer') {
      const p1 = hasType(['mc5', 'gantry_mc', 'smart_line']);
      const p2 = hasType(['spotting_press', 'servo', 'tandem_press']);
      const p3 = hasType(['cmm', 'cae_soft']) || !!(G.researched && G.researched.outer_surface_rd);
      const cnt = (p1 ? 1 : 0) + (p2 ? 1 : 0) + (p3 ? 1 : 0);
      if (cnt === 3) return { level: 'master', spdMult: 1.10, bugMult: 0.78, qualMult: 1.08, label: '👑外板フルライン完備!', cls: 'tag-s' };
      if (cnt === 2) return { level: 'optimal', spdMult: 1.0, bugMult: 0.95, qualMult: 1.0, label: '◎外板対応ライン', cls: 'tag-a' };
      return { level: 'strained', spdMult: 0.76, bugMult: 1.38, qualMult: 0.88, label: '⚠外板用大型機不足(面歪み増)', cls: 'tag-e' };
    }
    const m1 = hasType(['gantry_mc', 'smart_line']);
    const m2 = hasType(['servo', 'tandem_press', 'giga_cast']);
    const m3 = hasType(['cmm', 'cae_soft']);
    const mCnt = (m1 ? 1 : 0) + (m2 ? 1 : 0) + (m3 ? 1 : 0);
    if (mCnt === 3) return { level: 'master', spdMult: 1.12, bugMult: 0.80, qualMult: 1.08, label: '👑超大型マザー体制!', cls: 'tag-s' };
    if (mCnt === 2) return { level: 'optimal', spdMult: 1.0, bugMult: 0.95, qualMult: 1.0, label: '◎大型対応', cls: 'tag-a' };
    return { level: 'strained', spdMult: 0.72, bugMult: 1.40, qualMult: 0.86, label: '⚠超大型設備不足', cls: 'tag-e' };
  }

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
      schemaVersion: SCHEMA_VERSION,
      journal: [{week:12,category:'会社',text:'町工場で創業',ids:[1,2]}],
      reports:{}, mode:'standard', loan:0, successor:null, cleared30:false,
      rankings:(carry?.rankings||[]).map(row=>({...row})),
      contacts: {}, referral: null,
      serviceOrders: [], handoffs: [], retirees: [], vendorStats: {}, vendorIndex: 0,
      dies: {}, nextEventSeq: 1,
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
      completedTrainings: {},
      researched: carry?.researched ? { ...carry.researched } : {},
      clientRep: { g1: 0, g2: 0, g3: 0, g4: 0, g5: 0, g6: 0, ...(carry?.clientRep || {}) },
      lastOemId: null,
      lastPartId: null,
      stampingRuns: [],
      nextStampId: 1,
      activeTrend: null,
      floorPaint: {},
      placed: [
        { id: 1, type: 'cad', c: 0, r: 1, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
        { id: 2, type: 'mc', c: 1, r: 0, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
        { id: 3, type: 'polish', c: 2, r: 2, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
        { id: 4, type: 'plant', c: 0, r: 3, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] }
      ],
      nextPlaceId: 5,
      staff: INITIAL_STAFF_DEFS.map((d, idx) => ({
        ...d, joinedWeek:12, birthWeek:12-(idx===0?32:28)*48,
        c: idx === 0 ? 1.0 : 1.0,
        r: idx === 0 ? 1.0 : 2.0,
        tc: idx === 0 ? 1.0 : 1.0,
        tr: idx === 0 ? 1.0 : 2.0,
        dir: idx === 0 ? 'se' : 'sw',
        workT: 0,
        workDir: idx === 0 ? 'ne' : 'nw',
        jobLv: { ...(d.jobLv || { [d.job]: 1 }) },
        certLv: 0,
        subTrait: null,
        assignedProjId: null,
        fire: 0, bubble: '', bubbleT: 0
      })),
      nextStaffId: INITIAL_STAFF_DEFS.length + 1,
      projects: [],
      nextProjId: 1,
      activeProjId: null,
      office: {},
      milestoneQueue: [], pendingAudits: [], pendingTickEvents: [],
      royalties: [],
      history: [],
      awards: [],
      hallOfFameCount: 0,
      cleared15: false,
      ngPlusCount: carry?.ngPlusCount || 0,
      detailedMenus: !!carry?.ngPlusCount, guidesSeen: [],
      ticker: '🏭 4×4の小さな町工場から創業！',
      eventCooldown: 8,
      rushOffer: null,
      rushCooldown: 5,
      stats: { maxConcurrent: 0, rushCleared: 0, totalProfit: 0 },
      draft: {
        oemId: 'g1', methodId: 'single', partId: 'bracket', policyId: 'normal', treatmentId: 'none',
        dirs: { tol: 2, yield: 2, speed: 2, dura: 2, light: 0, cost: 2, setup: 0, safety: 0 }
      }
    };
  }

  function dieNumber(id) {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid project ID');
    return 'D-' + String(id).padStart(4, '0');
  }

  function weekIndex(G) {
    return (G.year - 1) * 48 + (G.month - 1) * 4 + G.week - 1;
  }

  // Never reconstruct historical estimates using today's costs or staff.
  function copyQuote(q) {
    if (q == null) return null;
    return { ...q, dirs: { ...q.dirs } };
  }

  function checkDieRecord(record, id) {
    if (record.dieId !== dieNumber(id)) throw new Error('Invalid die ID');
    const q = record.quoteAtOrder;
    if (q === null && record.partialRecord === true) return;
    if (q?.premium!=null && (!Number.isFinite(q.premium) || q.premium<=0)) throw new Error('Invalid order premium');
    if (!q || ![q.orderWeek, q.deadlineWeeks, q.revenue, q.material, q.extra, q.rework, q.labor, q.profit].every(Number.isSafeInteger) ||
        q.profit !== record.initialProfit || q.revenue - q.material - q.extra - q.rework - q.labor !== q.profit)
      throw new Error('Invalid order estimate');
  }

  const leadStyles = {
    normal: { name:'標準', desc:'同じ工程が続くと徐々に低下', rates:[1.25,1.15,1,0.85,0.7] },
    steady: { name:'職人気質', desc:'同じ工程でも2回目までは低下なし', rates:[1.25,1.25,1.15,1,0.85,0.7] },
    restless: { name:'飽き性', desc:'同じ工程で低下が早い。2回目で1.00倍', rates:[1.25,1,0.85,0.7] },
    curious: { name:'好奇心旺盛', desc:'工程を替えたときは1.40倍', switchRate:1.4 },
    specialist: { name:'専門家肌', desc:'同じ工程で習熟。最大1.40倍', rates:[1.25,1.3,1.35,1.4] }
  };
  function leadStyle(staff) {
    return Object.hasOwn(leadStyles,staff.leadStyle) ? leadStyles[staff.leadStyle] : leadStyles.normal;
  }
  function validLeadRun(run) {
    return ['design','machining','finishing','tryout'].includes(run?.phase) &&
      Number.isSafeInteger(run.count) && run.count>0 && run.count<Number.MAX_SAFE_INTEGER;
  }
  // Preview, automatic selection and actual assignment must use the same rates.
  function previewLead(staff, phase) {
    const style=leadStyle(staff), rates=style.rates || leadStyles.normal.rates;
    const last=validLeadRun(staff.leadRun) ? staff.leadRun : null;
    const changed=!!last && last.phase!==phase;
    const count=last && !changed ? last.count+1 : 1;
    const mult=changed && style.switchRate || rates[Math.min(count,rates.length)-1];
    return {count,changed,mult};
  }

  // The phase in a queued assignment can differ from p.phase after an outsource jump.
  function assignPhaseLead(G, p, phase, staffId) {
    const staff = G.staff.find(s => s.id === staffId);
    if (!staff || !G.projects.includes(p) || p.type !== 'main' ||
        !['design', 'machining', 'finishing', 'tryout'].includes(phase)) return false;
    if (p.phaseLeads[phase]) return false;
    const {count,mult}=previewLead(staff,phase);
    staff.leadRun={phase,count};
    p.phaseLeads[phase] = { staffId, name: staff.name };
    p.leadId = staffId;
    p.leadMult = mult;
    return true;
  }

  // Store aggregates only. Older saves have no evidence of who worked in earlier weeks.
  function copyWorkRecord(p) {
    const phaseLeads = {}, workByPhase = {};
    for (const phase of ['design', 'machining', 'finishing', 'tryout']) {
      const lead = p.phaseLeads?.[phase];
      if (lead) phaseLeads[phase] = { staffId: lead.staffId, name: lead.name };
      const row = p.workByPhase?.[phase];
      if (!row) continue;
      workByPhase[phase] = {
        ...row,
        byStaff: Object.fromEntries(Object.entries(row.byStaff).map(([id, entry]) => [id, { ...entry }]))
      };
    }
    return { phaseLeads, workByPhase, workStartElapsed: p.workStartElapsed ?? (p.elapsedWeeks || 0) };
  }

  function recordWorkWeek(p, assigned) {
    const row = p.workByPhase[p.phase] ||= {
      workedWeeks: 0, personWeeks: 0, byStaff: {},
      holdWeeks: 0, vendorWaitWeeks: 0, unstaffedWeeks: 0
    };
    // Match stepWeek's precedence so each elapsed week is counted exactly once.
    if (p.waitWeeks > 0) { row.vendorWaitWeeks++; return; }
    if (p.priority === 'hold') { row.holdWeeks++; return; }
    if (!assigned.length) { row.unstaffedWeeks++; return; }
    row.workedWeeks++;
    row.personWeeks += assigned.length;
    for (const staff of assigned) {
      const member = row.byStaff[staff.id] ||= { name: staff.name, weeks: 0 };
      member.weeks++;
    }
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
        rp: raw.rp ?? 6, serviceOrderId: raw.serviceOrderId ?? null,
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
      matMode: ['auto', 'semi', 'manual'].includes(raw.matMode) ? raw.matMode : null,
      maturation: raw.maturation ? copyMaturationState(raw.maturation) : null,
      ...copyWorkRecord(raw),
      leadId: raw.leadId || null,
      leadMult: raw.leadMult || 1.0,
      challengeDone: !!raw.challengeDone,
      isRush: !!raw.isRush,
      isLowball: !!raw.isLowball,
      isSeriesOrder: !!raw.isSeriesOrder,
      priority: raw.priority || (raw.isRush ? 'high' : 'normal'),
      deadlineWeeks,
      elapsedWeeks: raw.elapsedWeeks || 0,
      baseContractPay,
      upfrontPay,
      materialCost,
      extraCost: raw.extraCost || 0,
      reworkCost: raw.reworkCost || 0,
      risks:(raw.risks||[]).map(r=>({...r})),
      incidentLog: Array.isArray(raw.incidentLog) ? raw.incidentLog : [],
      initialProfit: raw.initialProfit,
      dieId: raw.dieId,
      quoteAtOrder: copyQuote(raw.quoteAtOrder),
      partialRecord: raw.partialRecord === true,
      waitWeeks: raw.waitWeeks || 0,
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
    const prevSchema = parsed.schemaVersion ?? 0;
    if (!Number.isInteger(prevSchema) || prevSchema < 0 || prevSchema > SCHEMA_VERSION)
      throw new Error('Unsupported save version');
    const G = { ...base, ...parsed };
    G.schemaVersion = SCHEMA_VERSION;
    // A global previous ID cannot reconstruct each person's assignment order.
    delete G.lastAssignedId;
    G.detailedMenus = typeof parsed.detailedMenus === 'boolean' ? parsed.detailedMenus : G.ngPlusCount > 0;
    G.guidesSeen = Array.isArray(parsed.guidesSeen) ? parsed.guidesSeen.filter(k=>typeof k==='string') : [];
    if (prevSchema < 9) {
      G.dies = {};
      G.nextEventSeq = 1;
    } else if (!parsed.dies || typeof parsed.dies !== 'object' || Array.isArray(parsed.dies) ||
               !Array.isArray(parsed.projects) || !Array.isArray(parsed.history)) {
      throw new Error('Missing die ledger');
    }
    G.pendingAudits = Array.isArray(parsed.pendingAudits) ? parsed.pendingAudits : [];
    G.pendingTickEvents = Array.isArray(parsed.pendingTickEvents) ? parsed.pendingTickEvents : [];
    G.stats = { maxConcurrent: 0, rushCleared: 0, totalProfit: 0, ...(parsed.stats || {}) };
    G.discoveredDirParts = { ...(parsed.discoveredDirParts || {}) };
    G.claimedMissions = { ...(parsed.claimedMissions || {}) };
    G.completedTrainings = { ...(parsed.completedTrainings || {}) };
    G.researched = { ...(parsed.researched || {}) };
    G.unlockedParts = { ...base.unlockedParts, ...(parsed.unlockedParts || {}), hinge_stay: true };
    G.clientRep = { g1: 0, g2: 0, g3: 0, g4: 0, g5: 0, g6: 0, ...(parsed.clientRep || {}) };
    G.lastOemId = parsed.lastOemId || null;
    G.lastPartId = parsed.lastPartId || null;
    G.stampingRuns = Array.isArray(parsed.stampingRuns)
      ? parsed.stampingRuns.filter(r => r && r.weeksLeft > 0).map((r, i) => ({
        id: r.id || (i + 1),
        dieId: r.dieId,
        title: r.title || '量産プレス品',
        oemId: r.oemId || 'g1',
        weeksLeft: r.weeksLeft,
        totalWeeks: r.totalWeeks || r.weeksLeft,
        perWeek: r.perWeek || 30,
        capUsed: r.capUsed || 0.7
      }))
      : [];
    G.nextStampId = parsed.nextStampId || (G.stampingRuns.length + 1);
    G.milestoneQueue = Array.isArray(parsed.milestoneQueue) ? parsed.milestoneQueue : [];
    G.eventCooldown = typeof parsed.eventCooldown === 'number' ? Math.max(2, parsed.eventCooldown) : 8;
    G.rushOffer = parsed.rushOffer && typeof parsed.rushOffer === 'object' ? parsed.rushOffer : null;
    G.rushCooldown = typeof parsed.rushCooldown === 'number' ? Math.max(0, parsed.rushCooldown) : 5;

    // Normalize & safely relocate enlarged multi-tile facilities so zero overlaps/OOB happen
    const rawPlaced = Array.isArray(parsed.placed) ? parsed.placed : base.placed;
    const placedFinal = [];
    const refunds = [];
    const grid = getFactory(G).grid;
    const tempG = { ...G, placed: placedFinal };
    let nextPId = parsed.nextPlaceId || 1;
    // Place smaller ones last or keep order so existing machines stay put when possible
    rawPlaced.forEach(item => {
      if (!item || !item.type) return;
      const f = getFacility(item.type);
      const norm = {
        id: item.id || nextPId++,
        type: f.id,
        c: typeof item.c === 'number' ? item.c : 0,
        r: typeof item.r === 'number' ? item.r : 0,
        rot: item.rot ? 1 : 0,
        lv: Math.max(1, Math.min(5, item.lv || 1)),
        xp: Math.max(0, item.xp || 0),
        cond: typeof item.cond === 'number' ? Math.max(0, Math.min(100, item.cond)) : 100,
        addons: Array.isArray(item.addons) ? item.addons.slice(0, 2) : []
      };
      if (norm.id >= nextPId) nextPId = norm.id + 1;
      if (canPlaceAt(tempG, norm.c, norm.r, norm.type, null, norm.rot)) {
        placedFinal.push(norm);
        return;
      }
      // Try auto-relocation (both rotations)
      let placedOk = false;
      for (const tryRot of [norm.rot, norm.rot ? 0 : 1]) {
        for (let r = 0; r < grid && !placedOk; r++) {
          for (let c = 0; c < grid && !placedOk; c++) {
            if (canPlaceAt(tempG, c, r, norm.type, null, tryRot)) {
              norm.c = c; norm.r = r; norm.rot = tryRot;
              placedFinal.push(norm);
              placedOk = true;
            }
          }
        }
      }
      if (!placedOk) {
        G.money = (G.money || 0) + f.cost;
        refunds.push(f.name);
      }
    });
    G.placed = placedFinal;
    G.nextPlaceId = nextPId;
    if (refunds.length) {
      G.ticker = `♻ 大型化に伴い空き不足の「${refunds.join('・')}」を100%返金しました`;
    }

    // Staff trait, certLv, subTrait, assignedProjId & safe tile rescue migration
    const occStaff = new Set();
    G.placed.forEach(p => {
      getFootprint(p.c, p.r, p.type, p.rot || 0).forEach(fc => occStaff.add(`${fc.c},${fc.r}`));
    });
    const isStaffCoordValid = (c, r) => {
      if (typeof c !== 'number' || typeof r !== 'number' || !Number.isFinite(c) || !Number.isFinite(r)) return false;
      if (c < -0.2 || c > grid - 0.8 || r < -0.2 || r > grid - 0.8) return false;
      const rc = Math.max(0, Math.min(grid - 1, Math.round(c)));
      const rr = Math.max(0, Math.min(grid - 1, Math.round(r)));
      return !occStaff.has(`${rc},${rr}`);
    };
    G.staff = (Array.isArray(parsed.staff) ? parsed.staff : base.staff).map((s, idx) => {
      const poolDef = HIRE_POOL.find(h => h.name === s.name) || INITIAL_STAFF_DEFS.find(h => h.name === s.name);
      const safeTile = findFreeFloorTile(G, 1 + (idx % 2), 1 + Math.floor(idx / 2));
      const cOk = isStaffCoordValid(s.c, s.r);
      const c = cOk ? s.c : safeTile.c;
      const r = cOk ? s.r : safeTile.r;
      const tOk = isStaffCoordValid(s.tc, s.tr);
      const tc = tOk ? s.tc : c;
      const tr = tOk ? s.tr : r;
      return {
        ...s,
        id: s.id || (idx + 1),
        c, r, tc, tr,
        dir: ['sw', 'se', 'nw', 'ne'].includes(s.dir) ? s.dir : 'se',
        workT: 0,
        jobLv: s.jobLv || { [s.job || 'cad']: 1 },
        certLv: s.certLv || 0,
        subTrait: s.subTrait || null,
        leadStyle: poolDef?.leadStyle || 'normal',
        leadRun: validLeadRun(s.leadRun) ? {...s.leadRun} : null,
        trait: s.trait || poolDef?.trait || STAFF_TRAITS[idx % STAFF_TRAITS.length].id,
        assignedProjId: s.assignedProjId ?? null,
        fire: s.fire || 0, bubble: s.bubble || '', bubbleT: s.bubbleT || 0
      };
    });

    // Legacy hires must not reuse an ID already held by another employee.
    for (const staff of G.staff) G.nextStaffId = Math.max(G.nextStaffId, staff.id + 1);

    if (!Array.isArray(G.journal) || G.journal.some(e=>!Number.isSafeInteger(e.week) ||
        !Array.isArray(e.ids) || typeof e.text!=='string')) throw new Error('Invalid journal');
    if (!parsed.journal) G.journal[0].ids=[];
    for (const r of G.retirees) {
      if (!Number.isSafeInteger(r.id) || r.profile && (r.profile.id!==r.id || r.profile.name!==r.name))
        throw new Error('Invalid former employee');
      G.nextStaffId=Math.max(G.nextStaffId,r.id+1);
    }
    const ids=[...G.staff,...G.retirees].map(s=>s.id);
    if (new Set(ids).size!==ids.length) throw new Error('Duplicate staff ID');

    // Migrate legacy single G.project -> G.projects[]
    const rawProjects = Array.isArray(parsed.projects) ? parsed.projects.filter(Boolean) :
      (parsed.project ? [parsed.project] : []);
    let nextId = parsed.nextProjId || 1;
    const used = new Set();
    function reserve(id) {
      if (!Number.isSafeInteger(id) || id < 1 || used.has(id)) throw new Error('Invalid or duplicate project ID');
      used.add(id);
      nextId = Math.max(nextId, id + 1);
    }
    // Reserve explicit IDs before assigning any missing legacy IDs.
    for (const raw of rawProjects) if (raw.id != null) reserve(raw.id);
    const list = rawProjects.map(raw => {
      if (raw.id == null && prevSchema >= 9) throw new Error('Missing project ID');
      const p = normalizeProject(raw, nextId);
      if (raw.id == null) reserve(p.id);
      if (p.type === 'main') {
        if (prevSchema < 9) {
          p.dieId = dieNumber(p.id);
          p.quoteAtOrder = null;
          p.partialRecord = true;
        }
        if (p.quoteAtOrder && p.quoteAtOrder.premium==null)
          p.quoteAtOrder.premium=trendPremium(G,p.partId);
        checkDieRecord(p, p.id);
      }
      return p;
    });
    G.projects = list;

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

    const delivered = new Set();
    for (const h of G.history) {
      if (h.dieId == null) continue; // A pre-v9 delivery has no reliable identity.
      reserve(h.projectId);
      checkDieRecord(h, h.projectId);
      if (G.dies[h.dieId]?.sourceProjectId !== h.projectId ||
          h.profit !== h.revenue - h.materialCost - h.extraCost - h.reworkCost - h.laborCostAcc)
        throw new Error('Invalid delivery record');
      delivered.add(h.dieId);
    }
    if (Object.keys(G.dies).length !== delivered.size ||
        !Number.isSafeInteger(nextId) || nextId < 1) throw new Error('Invalid die ledger');
    G.nextProjId = nextId;

    if (!Array.isArray(G.retirees) || !Array.isArray(G.handoffs) || !Array.isArray(G.serviceOrders) ||
        !Number.isSafeInteger(G.nextEventSeq) || G.nextEventSeq<1 ||
        G.serviceOrders.filter(o=>o.state==='offered').length>1) throw new Error('Invalid operations');
    if (G.transfer && (!delivered.has(G.transfer.dieId) || !['local','visit'].includes(G.transfer.route) ||
        G.dies[G.transfer.dieId].state!==(G.transfer.finished==null?'shipping':'transferred')))
      throw new Error('Invalid transfer');
    const live = new Set();
    for (const [i,o] of G.serviceOrders.entries()) {
      if (o.id!==i+1 || !delivered.has(o.dieId) || !['offered','accepted','declined','expired','settled'].includes(o.state) ||
          ![o.terms.pay,o.terms.cost,o.terms.outside,o.terms.weeks,o.expiresWeek].every(n=>Number.isSafeInteger(n)&&n>0))
        throw new Error('Invalid service order');
      if (['accepted','offered'].includes(o.state)) {
        if (live.has(o.dieId)) throw new Error('Duplicate service');
        live.add(o.dieId);
      }
      if (o.state==='accepted' && (G.dies[o.dieId].state!=='repair' ||
          (o.mode==='internal' ? list.filter(p=>p.serviceOrderId===o.id).length!==1 :
           o.mode!=='external' || !(o.weeksLeft>0)))) throw new Error('Invalid repair');
    }
    if (list.some(p=>p.serviceOrderId && !G.serviceOrders.some(o=>o.id===p.serviceOrderId &&
        o.state==='accepted' && o.mode==='internal'))) throw new Error('Orphan repair');
    if (!Number.isInteger(G.vendorIndex) || !vendors[G.vendorIndex]) G.vendorIndex=0;
    for (const id of delivered) {
      const state=G.dies[id].state;
      if (!['active','stored','repair','shipping','transferred','scrapped'].includes(state) ||
          (state==='repair' && !G.serviceOrders.some(o=>o.state==='accepted' && o.dieId===id)) ||
          (['shipping','transferred'].includes(state) && G.transfer?.dieId!==id)) throw new Error('Invalid die state');
    }

    if (!['easy','standard','hard'].includes(G.mode) || !Number.isSafeInteger(G.loan) || G.loan<0 ||
        !G.reports || typeof G.reports!=='object' || Array.isArray(G.reports) || !Array.isArray(G.rankings) ||
        G.rankings.some(r=>!Number.isSafeInteger(r.score) || ![15,30].includes(r.year)) ||
        (G.successor && !G.staff.some(s=>s.id===G.successor.id))) throw new Error('Invalid management record');
    for (const [key,report] of Object.entries(G.reports)) {
      const h=G.history.find(row=>row.dieId===report.dieId);
      if (!h || qualityKey(h,key.split(':')[2])!==key || !Object.hasOwn(checks,key.split(':')[2]) || !delivered.has(report.dieId) ||
          !Number.isSafeInteger(report.uses) || report.uses<0) throw new Error('Invalid quality report');
    }
    for (const p of G.projects) if (p.risks?.some(r=>!Object.hasOwn(checks,r.id) || !delivered.has(r.dieId)))
      throw new Error('Invalid project risk');
    for (const a of Object.values(G.vendorStats)) if (a.state &&
      (!['raised','crisis','backed','owned','closed'].includes(a.state) ||
       (a.state==='crisis' && !Number.isSafeInteger(a.until)))) throw new Error('Invalid vendor status');
    checkContacts(G);
    // Migration to v8 difficulty system: small 4x4 shops start at ★1 small parts (unless actively working on outer panels)
    if (prevSchema < 8 && G.factoryLv === 0) {
      const activeOuter = new Set(G.projects.filter(p => p.type === 'main').map(p => p.partId));
      ['door', 'hood', 'fender'].forEach(pid => {
        if (!activeOuter.has(pid)) G.unlockedParts[pid] = false;
      });
    }
    checkUnlocks(G);

    return G;
  }

  /* ==================== LAYOUT, SYNERGY, FLOOR & CAPACITY ==================== */
  function getFootprint(c, r, type, rot = 0) {
    const { w, h } = getEffectiveSize(type, rot);
    const cells = [];
    for (let dc = 0; dc < w; dc++) for (let dr = 0; dr < h; dr++) cells.push({ c: c + dc, r: r + dr });
    return cells;
  }

  function getPlacedAt(G, c, r) {
    return G.placed.find(p => getFootprint(p.c, p.r, p.type, p.rot || 0).some(cell => cell.c === c && cell.r === r));
  }

  function canPlaceAt(G, c, r, type, ignoreId = null, rot = 0) {
    const grid = getFactory(G).grid;
    for (const cell of getFootprint(c, r, type, rot)) {
      if (cell.c < 0 || cell.c >= grid || cell.r < 0 || cell.r >= grid) return false;
      const hit = G.placed.find(p => p.id !== ignoreId && getFootprint(p.c, p.r, p.type, p.rot || 0).some(o => o.c === cell.c && o.r === cell.r));
      if (hit) return false;
    }
    return true;
  }

  function findFreeFloorTile(G, preferC = 1, preferR = 1) {
    const grid = getFactory(G).grid;
    const occ = new Set();
    (G.placed || []).forEach(p => {
      getFootprint(p.c, p.r, p.type, p.rot || 0).forEach(fc => occ.add(`${fc.c},${fc.r}`));
    });
    let best = null;
    let bestDist = Infinity;
    for (let r = 0; r < grid; r++) {
      for (let c = 0; c < grid; c++) {
        if (occ.has(`${c},${r}`)) continue;
        const d = (c - preferC) * (c - preferC) + (r - preferR) * (r - preferR);
        if (d < bestDist) {
          bestDist = d;
          best = { c, r };
        }
      }
    }
    if (best) return best;
    return {
      c: Math.min(grid - 1, Math.max(0, Math.round(preferC))),
      r: Math.min(grid - 1, Math.max(0, Math.round(preferR)))
    };
  }

  function minItemDist(a, b) {
    const ca = getFootprint(a.c, a.r, a.type, a.rot || 0);
    const cb = getFootprint(b.c, b.r, b.type, b.rot || 0);
    let best = 999;
    for (const x of ca) for (const y of cb) {
      const d = Math.max(Math.abs(x.c - y.c), Math.abs(x.r - y.r));
      if (d < best) best = d;
    }
    return best;
  }

  function itemHasAdjacentFloor(G, item, floorId) {
    const grid = getFactory(G).grid;
    const fp = getFootprint(item.c, item.r, item.type, item.rot || 0);
    const fpSet = new Set(fp.map(x => `${x.c},${x.r}`));
    for (const cell of fp) {
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = cell.c + dc, nr = cell.r + dr;
        if (nc < 0 || nc >= grid || nr < 0 || nr >= grid) continue;
        const key = `${nc},${nr}`;
        if (fpSet.has(key)) continue;
        if ((G.floorPaint && G.floorPaint[key]) === floorId) return true;
      }
    }
    return false;
  }

  function itemOnFloor(G, item, floorId) {
    const fp = getFootprint(item.c, item.r, item.type, item.rot || 0);
    return fp.some(cell => (G.floorPaint && G.floorPaint[`${cell.c},${cell.r}`]) === floorId);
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
    let safetyLinkedCount = 0, epoxyLinkedCount = 0, cleanLinkedCount = 0;
    let addonSpdBonus = 0, addonBugMult = 1.0, toolBreakMult = 1.0;
    let spottingBugCut = 0;

    list.forEach(p => {
      const f = getFacility(p.type);
      const lvMult = 1 + ((p.lv || 1) - 1) * 0.20;
      if (f.bonus.des) desBonus += Math.round(f.bonus.des * lvMult);
      if (f.bonus.mac) macBonus += Math.round(f.bonus.mac * lvMult);
      if (f.bonus.fin) finBonus += Math.round(f.bonus.fin * lvMult);
      if (f.bonus.adj) adjBonus += Math.round(f.bonus.adj * lvMult);
      if (f.bonus.energy) energyBonus += Math.round(f.bonus.energy * lvMult);

      // Facility addons
      (p.addons || []).forEach(aid => {
        const ad = getAddon(aid);
        if (!ad) return;
        if (ad.bonus?.des) desBonus += ad.bonus.des;
        if (ad.bonus?.mac) macBonus += ad.bonus.mac;
        if (ad.bonus?.fin) finBonus += ad.bonus.fin;
        if (ad.bonus?.adj) adjBonus += ad.bonus.adj;
        if (ad.spdAdd) addonSpdBonus += ad.spdAdd;
        if (ad.bugMult) addonBugMult *= ad.bugMult;
        if (ad.toolBreakMult) toolBreakMult *= ad.toolBreakMult;
      });

      // Floor tile practical bonuses
      if (itemHasAdjacentFloor(G, p, 'safety')) {
        safetyLinkedCount++;
        adjBonus += 1;
      }
      if (itemOnFloor(G, p, 'epoxy') && ['mc', 'mc5', 'gantry_mc', 'wire', 'polish', 'weld', 'heat_furnace', 'spotting_press'].includes(p.type)) {
        epoxyLinkedCount++;
        if (f.phase === 'machining') macBonus += 2;
        else finBonus += 2;
      }
      if (itemOnFloor(G, p, 'clean') && ['cad', 'cae_soft', 'cmm', 'wire', 'shelf'].includes(p.type)) {
        cleanLinkedCount++;
        desBonus += 3;
        addonBugMult *= 0.96;
      }
      if (p.type === 'spotting_press') {
        spottingBugCut += (p.lv || 1) >= 3 ? 2 : 1;
      }
    });

    const aisleSpdMult = 1 + Math.min(0.16, safetyLinkedCount * 0.02);
    let synMult = 1 + Math.min(0.8, activeSynergies.length * 0.08);
    activeSpecs.forEach(sp => { synMult *= sp.bonus.mult; });
    return {
      counts, activeSynergies, activeSpecs,
      desBonus, macBonus, finBonus, adjBonus, energyBonus, synMult,
      safetyLinkedCount, epoxyLinkedCount, cleanLinkedCount, aisleSpdMult,
      addonSpdBonus, addonBugMult: Math.max(0.5, addonBugMult), toolBreakMult: Math.max(0.35, toolBreakMult),
      hasCmm: (counts.cmm || 0) > 0,
      hasHeatFurnace: (counts.heat_furnace || 0) > 0,
      spottingBugCut
    };
  }

  function getStampingCapUsed(G) {
    return (G.stampingRuns || []).reduce((sum, r) => sum + (r.capUsed || 0.7), 0);
  }

  function getMaxStampingSlots(G) {
    const hasHeavyPress = G.placed.some(p => ['servo', 'tandem_press', 'giga_cast'].includes(p.type));
    const hasAnyPress = G.placed.some(p => ['press', 'servo', 'tandem_press', 'giga_cast', 'smart_line'].includes(p.type));
    if (!hasAnyPress) return 0;
    return 1 + (hasHeavyPress ? 1 : 0) + (G.researched?.stamping_iatf ? 1 : 0);
  }

  function computeMachineCapacities(G) {
    const raw = { design: 0, machining: 0, finishing: 0, tryout: 0 };
    G.placed.forEach(p => {
      const f = getFacility(p.type);
      const lvMult = 1 + ((p.lv || 1) - 1) * 0.12;
      const cond = typeof p.cond === 'number' ? p.cond : 100;
      const condMult = cond >= 60 ? 1.0 : (cond >= 35 ? 0.85 : 0.65);
      let addonCap = 0;
      (p.addons || []).forEach(aid => { const ad = getAddon(aid); if (ad?.capAdd) addonCap += ad.capAdd; });

      if (f.capMap) {
        Object.entries(f.capMap).forEach(([k, v]) => { raw[k] = (raw[k] || 0) + (v + addonCap * 0.5) * lvMult * condMult; });
      } else if (f.phase && f.phase !== 'any' && f.cap) {
        raw[f.phase] = (raw[f.phase] || 0) + (f.cap + addonCap) * lvMult * condMult;
      }
    });
    const stampingCapUsed = getStampingCapUsed(G);
    return {
      design: raw.design > 0 ? raw.design : 0.5,
      machining: raw.machining > 0 ? raw.machining : 0.45,
      finishing: raw.finishing > 0 ? raw.finishing : 0.6,
      tryout: Math.max(0, raw.tryout - stampingCapUsed),
      rawTryout: raw.tryout,
      stampingCapUsed,
      hasOwnPress: raw.tryout > 0
    };
  }

  /* ==================== FACILITY GROWTH, ADDONS & MAINTENANCE ==================== */
  function getFacilityUpgradeCost(G, item) {
    const f = getFacility(item.type);
    const lv = item.lv || 1;
    if (lv >= 5) return { max: true, cost: 0, rp: 0, discounted: false, reqXp: 0 };
    const reqXp = lv * 16;
    const discounted = (item.xp || 0) >= reqXp;
    const baseCost = Math.round(f.cost * (0.42 + lv * 0.18));
    const cost = discounted ? Math.round(baseCost * 0.75) : baseCost;
    const rp = 4 + lv * 3;
    return { max: false, cost, rp, discounted, reqXp };
  }

  function upgradeFacility(G, placeId) {
    const item = G.placed.find(p => p.id === placeId);
    if (!item) return { ok: false, reason: '設備が見つかりません' };
    const info = getFacilityUpgradeCost(G, item);
    if (info.max) return { ok: false, reason: 'すでに最大Lv5です' };
    if (G.money < info.cost || G.rp < info.rp) return { ok: false, reason: '資金または研究Pが不足しています' };
    G.money -= info.cost;
    G.rp -= info.rp;
    item.lv = (item.lv || 1) + 1;
    item.cond = 100;
    return { ok: true, item, cost: info.cost, rp: info.rp, discounted: info.discounted };
  }

  function getAvailableAddonsForFacility(G, item) {
    if (!item) return [];
    const owned = item.addons || [];
    return FACILITY_ADDONS.filter(ad => ad.targets.includes(item.type) && !owned.includes(ad.id));
  }

  function equipFacilityAddon(G, placeId, addonId) {
    const item = G.placed.find(p => p.id === placeId);
    const ad = getAddon(addonId);
    if (!item || !ad) return { ok: false, reason: '対象が見つかりません' };
    item.addons = item.addons || [];
    if (item.addons.length >= 2) return { ok: false, reason: '装着枠(最大2枠)がいっぱいです' };
    if (item.addons.includes(addonId)) return { ok: false, reason: 'すでに装着済みです' };
    if (!ad.targets.includes(item.type)) return { ok: false, reason: 'この設備には適合しません' };
    if (ad.reqRd && !(G.researched && G.researched[ad.reqRd])) {
      const rd = getRdTech(ad.reqRd);
      return { ok: false, reason: `要R&D「${rd ? rd.name : ad.reqRd}」` };
    }
    if (G.money < ad.cost) return { ok: false, reason: '資金が不足しています' };
    G.money -= ad.cost;
    item.addons.push(addonId);
    return { ok: true, item, addon: ad };
  }

  function removeFacilityAddon(G, placeId, addonId) {
    const item = G.placed.find(p => p.id === placeId);
    if (!item || !(item.addons || []).includes(addonId)) return { ok: false };
    item.addons = item.addons.filter(id => id !== addonId);
    return { ok: true, item };
  }

  function getFacilityMaintCost(G, item) {
    const f = getFacility(item.type);
    const wear = Math.max(0, 100 - (typeof item.cond === 'number' ? item.cond : 100));
    if (wear <= 0) return 0;
    const raw = Math.max(5, Math.round((wear * (0.35 + f.cost / 2400))));
    return G.researched?.tpm_kaizen ? Math.max(3, Math.round(raw * 0.7)) : raw;
  }

  function maintainFacility(G, placeId) {
    const item = G.placed.find(p => p.id === placeId);
    if (!item) return { ok: false, reason: '設備が見つかりません' };
    const cost = getFacilityMaintCost(G, item);
    if (cost === 0) return { ok: false, reason: 'すでに絶好調(100%)です' };
    if (G.money - cost < getFactory(G).creditLimit) return { ok: false, reason: '資金が不足しています' };
    G.money -= cost;
    item.cond = 100;
    return { ok: true, item, cost };
  }

  function maintainAllFacilities(G) {
    let totalCost = 0, count = 0;
    const targets = G.placed.filter(p => (p.cond ?? 100) < 98);
    targets.forEach(p => { totalCost += getFacilityMaintCost(G, p); });
    if (targets.length === 0) return { ok: false, reason: '点検が必要な設備はありません' };
    if (G.money - totalCost < getFactory(G).creditLimit) return { ok: false, reason: `資金不足（必要:${totalCost}万）` };
    G.money -= totalCost;
    targets.forEach(p => { p.cond = 100; count++; });
    return { ok: true, count, totalCost };
  }

  /* ==================== R&D TECH TREE ==================== */
  function researchTech(G, techId) {
    const t = getRdTech(techId);
    if (!t) return { ok: false, reason: '技術が見つかりません' };
    G.researched = G.researched || {};
    if (G.researched[techId]) return { ok: false, reason: '研究開発済みです' };
    if (G.factoryLv < t.reqFactoryLv) return { ok: false, reason: `工場Lv${t.reqFactoryLv + 1}(${FACTORIES[t.reqFactoryLv].grid}×${FACTORIES[t.reqFactoryLv].grid})が必要` };
    if (G.rp < t.rp || G.money < t.cost) return { ok: false, reason: '研究Pまたは資金が不足しています' };
    G.rp -= t.rp;
    G.money -= t.cost;
    G.researched[techId] = true;
    const msgs = [];
    if (techId === 'method_tandem_rd') {
      G.unlockedMethods.tandem = true;
      G.unlockedMethods.transfer = true;
      G.methodLv.tandem = Math.min(5, (G.methodLv.tandem || 1) + 1);
      G.methodLv.transfer = Math.min(5, (G.methodLv.transfer || 1) + 1);
      msgs.push('方式「タンデム」「トランスファー」解禁！');
    } else if (techId === 'method_hot_rd') {
      G.unlockedMethods.hot = true;
      msgs.push('方式「ホットスタンプ型」解禁！');
    } else if (techId === 'giga_die_rd') {
      G.unlockedMethods.giga = true;
      msgs.push('方式「大型ダイカスト型」＆「ギガキャスト大型成形機」解禁！');
    } else if (techId === 'outer_surface_rd') {
      msgs.push('Aクラス外板サーフェス技術確立！外板の面ひずみ発生-25%');
    }
    const unlocks = checkUnlocks(G);
    unlocks.forEach(u => msgs.push(u));
    return { ok: true, tech: t, msgs };
  }

  /* ==================== IN-HOUSE STAMPING CONTRACTS ==================== */
  function buildStampingOffer(G, p, totalScore) {
    if (totalScore < 24 || p.bugs > 1) return null;
    const maxSlots = getMaxStampingSlots(G);
    if (maxSlots <= 0 || (G.stampingRuns || []).length >= maxSlots) return null;
    const oem = getOem(p.oemId);
    const rk = getClientRankInfo(G, p.oemId);
    const feederMult = G.placed.some(pl => (pl.addons || []).includes('coil_feeder')) ? 1.30 : 1.0;
    const iatfMult = G.researched?.stamping_iatf ? 1.25 : 1.0;
    const gigaMult = G.placed.some(pl => pl.type === 'giga_cast') ? 1.18 : 1.0;
    const dieQual = Math.max(0.9, Math.min(1.8, (p.stats.prod + p.stats.dura) / (75 * oem.mult)));
    const capUsed = oem.tier >= 5 ? 1.3 : (oem.tier >= 3 ? 1.0 : 0.7);
    const weeks = 8;
    const perWeek = Math.max(28, Math.round((oem.basePay * 0.62 * dieQual * rk.payMult * feederMult * iatfMult * gigaMult) / weeks));
    return {
      dieId: p.dieId,
      title: `${p.title} 量産`,
      oemId: p.oemId,
      weeks,
      perWeek,
      totalIncome: perWeek * weeks,
      capUsed
    };
  }

  function startStampingContract(G, offer) {
    if (!offer) return { ok: false, reason: 'オファーがありません' };
    G.stampingRuns = G.stampingRuns || [];
    if (G.stampingRuns.length >= getMaxStampingSlots(G)) return { ok: false, reason: '量産受託枠が上限です' };
    const run = {
      id: G.nextStampId++,
      dieId: offer.dieId,
      title: offer.title,
      oemId: offer.oemId,
      weeksLeft: offer.weeks,
      totalWeeks: offer.weeks,
      perWeek: offer.perWeek,
      capUsed: offer.capUsed
    };
    G.stampingRuns.push(run);
    return { ok: true, run };
  }

  function cancelStampingContract(G, runId) {
    G.stampingRuns = (G.stampingRuns || []).filter(r => r.id !== runId);
    return { ok: true };
  }

  /* ==================== NATIONAL CERTIFICATION EXAMS ==================== */
  function getCertExamInfo(G, staff) {
    if (!staff) return null;
    const curLv = staff.certLv || 0;
    if (curLv >= 3) return { max: true, curLv };
    const next = getCertLevel(curLv + 1);
    const statSum = (staff.des || 0) + (staff.mac || 0) + (staff.fin || 0) + (staff.adj || 0);
    const eligible = statSum >= next.reqStatSum;
    const passRate = eligible ? Math.min(98, 72 + Math.floor((statSum - next.reqStatSum) * 0.8)) : Math.max(20, 45 - Math.floor((next.reqStatSum - statSum) * 0.8));
    return { max: false, curLv, nextLv: next.lv, next, statSum, eligible, passRate };
  }

  function challengeCertExam(G, staffId, rng = Math.random) {
    const s = G.staff.find(x => x.id === staffId);
    const info = getCertExamInfo(G, s);
    if (!s || !info || info.max) return { ok: false, reason: '受験できません' };
    if (G.money < info.next.cost || G.rp < info.next.rp) return { ok: false, reason: '受験料または研究Pが不足' };
    G.money -= info.next.cost;
    G.rp -= info.next.rp;
    const passed = rng() * 100 < info.passRate;
    if (!passed) {
      s.bubble = '惜しい…!'; s.bubbleT = 2.0;
      return { ok: true, passed: false, staff: s, next: info.next, passRate: info.passRate };
    }
    remember(G,'人材',s.name+'が'+info.next.name+'に合格',[s.id]);
    s.certLv = info.nextLv;
    s.des += info.next.gainAll;
    s.mac += info.next.gainAll;
    s.fin += info.next.gainAll;
    s.adj += info.next.gainAll;
    G.trust += info.next.trust;
    let gainedSubTrait = null;
    if (info.next.grantsSubTrait && !s.subTrait) {
      const cands = STAFF_TRAITS.filter(t => t.id !== s.trait);
      if (cands.length) {
        gainedSubTrait = cands[Math.floor(rng() * cands.length)];
        s.subTrait = gainedSubTrait.id;
      }
    }
    s.fire = 3.0; s.bubble = '合格だ!'; s.bubbleT = 2.5;
    return { ok: true, passed: true, staff: s, next: info.next, gainedSubTrait, passRate: info.passRate };
  }

  /* ==================== 玉成（製品精度・測定・見込みノウハウ蓄積） ==================== */
  function clampNum(lo, hi, v) { return Math.max(lo, Math.min(hi, v)); }

  function copyMaturationState(m) {
    if (!m || typeof m !== 'object') return null;
    return {
      ...m,
      items: Array.isArray(m.items) ? m.items.map(it => ({ ...it })) : [],
      logs: Array.isArray(m.logs) ? m.logs.map(l => ({ ...l })) : [],
      pendingEffect: m.pendingEffect ? { ...m.pendingEffect } : null
    };
  }

  function computeTargetAccuracy(oem, part) {
    const spec = getMeasurementSpec(part);
    const tier = (oem && oem.tier) || 1;
    const oemAdd = tier <= 1 ? 0 : tier === 2 ? 1 : tier <= 4 ? 2 : 3;
    return Math.min(96, spec.reqAcc + oemAdd);
  }

  // 見込みノウハウ蓄積：経験者・OJT継承で100%発揮。未継承退職時は形式知(基本35%+対策書30%+標準書20%)のみ残存
  function computeMaturationKnowhow(G, partId, oemId, methodId = null) {
    const part = getPart(partId);
    const hist = G.history || [];
    let effectiveK = 0;
    let rawK = 0;
    let sameCount = 0;
    let lostTacitCount = 0;
    let hasReport = false;
    const reports = G.reports || {};
    const reportKeys = Object.keys(reports);
    const manualBonus = G.manual ? 0.20 : 0;

    for (const h of hist) {
      if (!h || !h.partId) continue;
      let baseW = 0;
      if (h.partId === partId && h.oemId === oemId) {
        sameCount++;
        const extra = (h.maturation && typeof h.maturation.knowhowExtra === 'number')
          ? h.maturation.knowhowExtra
          : ((h.maturation && h.maturation.tryCount > 0) ? 0.15 : 0.10);
        baseW = 1.0 + extra;
      } else if (h.partId === partId) {
        baseW = 0.45;
      } else if (getPart(h.partId).category === part.category && h.oemId === oemId) {
        baseW = 0.15;
      }
      if (baseW <= 0) continue;

      rawK += baseW;
      const hMethod = h.methodId || methodId || '';
      const matchedReport = reportKeys.some(k => {
        const parts = k.split(':');
        return parts[1] === h.partId && (!hMethod || parts[0] === hMethod);
      });
      if (matchedReport && h.partId === partId) hasReport = true;

      let retention = 1.0;
      if (h.dieId && !(G.staff || []).some(s => knows(G, h, s))) {
        retention = Math.min(0.85, 0.35 + (matchedReport ? 0.30 : 0) + manualBonus);
        if (h.partId === partId) lostTacitCount++;
      }
      effectiveK += baseW * retention;
    }

    const knowhowBonus = Math.round(36 * (1 - Math.exp(-0.42 * effectiveK)));
    return {
      effectiveK: Math.round(effectiveK * 100) / 100,
      rawK: Math.round(rawK * 100) / 100,
      knowhowBonus,
      sameCount,
      lostTacitCount,
      hasReport
    };
  }

  function computeInitialAccuracy(G, p) {
    const oem = getOem(p.oemId);
    const part = getPart(p.partId);
    const tier = getMaturationTier(part);
    const kh = computeMaturationKnowhow(G, p.partId, p.oemId, p.methodId);
    const scale = oem.mult * Math.max(0.96, part.qualReqMult || 1.0);
    let dirMatch = 0;
    part.pref.forEach(k => { dirMatch += (p.dirs?.[k] || 0); });
    const dirBonus = Math.min(1.25, 1 + dirMatch * 0.02);
    const upstreamSum = (p.stats?.prec || 0) + (p.stats?.form || 0) + (p.stats?.prod || 0) + (p.stats?.dura || 0);
    let upstreamMod = 1.0;
    if (upstreamSum > 0) {
      const eff = ((p.stats?.prec || 0) * 0.65 + (p.stats?.form || 0) * 0.35) * dirBonus;
      upstreamMod = clampNum(0.82, 1.15, 0.85 + 0.15 * (eff / Math.max(1, 44 * scale)));
    }
    const layout = computeLayoutBonuses(G);
    const hasType = (ids) => (G.placed || []).some(pl => ids.includes(pl.type));
    const hasAddon = (id) => (G.placed || []).some(pl => (pl.addons || []).includes(id));
    let equipCaeBonus = 0;
    if (layout.counts.cae_soft) equipCaeBonus += 5;
    if (hasAddon('ai_spring')) equipCaeBonus += 3;
    if ((G.staff || []).some(s => s.job === 'cae')) equipCaeBonus += 3;
    if (hasType(['mc5', 'gantry_mc', 'smart_line'])) equipCaeBonus += 3;
    if (hasAddon('laser_probe')) equipCaeBonus += 2;
    if (layout.counts.spotting_press) equipCaeBonus += 2;
    if (p.comboRank === 'S') equipCaeBonus += 2;
    else if (p.comboRank === 'A') equipCaeBonus += 1;
    else if (p.comboRank === 'E') equipCaeBonus -= 5;
    equipCaeBonus = Math.min(16, equipCaeBonus);

    const acc0 = Math.round(clampNum(38, 98, tier.baseAcc * upstreamMod + equipCaeBonus + kh.knowhowBonus));
    return { acc0, kh, equipCaeBonus, upstreamMod };
  }

  function getWeeklyTryThroughput(G) {
    const hasType = (ids) => (G.placed || []).some(pl => ids.includes(pl.type));
    if (hasType(['spotting_press', 'servo', 'tandem_press', 'giga_cast'])) return 3;
    if (computeMachineCapacities(G).hasOwnPress) return 2;
    return 1;
  }

  function recalcMaturationAvg(m) {
    if (!m.items || !m.items.length) return m.acc;
    const sum = m.items.reduce((s, it) => s + it.acc, 0);
    m.acc = Math.round(clampNum(30, 99, sum / m.items.length));
    return m.acc;
  }

  function ensureMaturation(G, p) {
    if (p.maturation && Array.isArray(p.maturation.items) && p.maturation.items.length === 5) {
      p.maturation.effReqAcc = Math.max(60, p.maturation.reqAcc - (p.maturation.relaxAcc || 0));
      recalcMaturationAvg(p.maturation);
      return p.maturation;
    }
    const oem = getOem(p.oemId);
    const part = getPart(p.partId);
    const tier = getMaturationTier(part);
    const spec = getMeasurementSpec(part);
    const reqAcc = computeTargetAccuracy(oem, part);
    const { acc0 } = computeInitialAccuracy(G, p);
    const seed = (p.id || 1) * 17 + (part.stars || 1) * 31;
    const rawItems = spec.items.map((def, i) => {
      const jitter = ((seed + i * 7) % 5) - 2; // -2..+2
      const noise = ((seed + i * 11) % 7) - 3; // -3..+3 (CMM未導入時のみ表示に反映)
      const val = Math.round(clampNum(34, 98, acc0 + (def.offset || 0) + jitter));
      return {
        id: def.id,
        name: def.name,
        spec: def.spec,
        tol: def.tol,
        unit: def.unit,
        kind: def.kind,
        absOnly: !!def.absOnly,
        sign: ((seed + i * 3) % 2 === 0) ? 1 : -1,
        acc: val,
        noise
      };
    });
    // 平均を acc0 に揃える
    const diff = acc0 - Math.round(rawItems.reduce((s, it) => s + it.acc, 0) / rawItems.length);
    if (diff !== 0) {
      const step = diff > 0 ? 1 : -1;
      for (let i = 0; i < Math.abs(diff); i++) {
        const idx = i % rawItems.length;
        rawItems[idx].acc = Math.round(clampNum(34, 98, rawItems[idx].acc + step));
      }
    }
    const m = {
      acc0,
      acc: acc0,
      reqAcc,
      relaxAcc: 0,
      effReqAcc: reqAcc,
      tryCount: 0,
      matWeeks: 0,
      matCost: 0,
      matBudget: tier.stdBudget,
      slotsUsed: 0,
      busyWeeks: 0,
      busyLabel: '',
      pendingEffect: null,
      mode: p.matMode || tier.defaultMode,
      concession: false,
      concessionTried: false,
      cmmChecked: false,
      knowhowExtra: 0,
      items: rawItems,
      logs: []
    };
    recalcMaturationAvg(m);
    p.maturation = m;
    return m;
  }

  function formatMeasDeviation(it, shownAcc, effReqAcc) {
    let ratio;
    if (shownAcc >= effReqAcc) {
      ratio = Math.max(0.18, 0.90 - (shownAcc - effReqAcc) * 0.045);
    } else if (shownAcc >= effReqAcc - 10) {
      ratio = 1.05 + ((effReqAcc - shownAcc) / 10) * 0.45;
    } else {
      ratio = 1.55 + Math.min(1.25, ((effReqAcc - 10 - shownAcc) / 25) * 1.25);
    }
    const raw = it.tol * ratio;
    const dec = it.tol < 0.1 ? 3 : 2;
    const numStr = raw.toFixed(dec);
    if (it.absOnly) return `${numStr}${it.unit}`;
    return `${it.sign >= 0 ? '+' : '-'}${numStr}${it.unit}`;
  }

  function recommendMethodForItem(kind, status) {
    if (status === 'ok') return '';
    if (status === 'warn') return kind === 'spring' ? 'シム/見込' : 'シム/手仕上';
    if (kind === 'spring') return '見込変更';
    if (kind === 'surf') return '手仕上/肉盛';
    return '肉盛再加工';
  }

  function inspectMeasurements(G, p) {
    const m = ensureMaturation(G, p);
    const hasCmm = computeLayoutBonuses(G).hasCmm;
    const exact = hasCmm || !!m.cmmChecked;
    const items = m.items.map(it => {
      const shownAcc = exact ? it.acc : Math.round(clampNum(30, 99, it.acc + (it.noise || 0)));
      const status = shownAcc >= m.effReqAcc ? 'ok' : (shownAcc >= m.effReqAcc - 10 ? 'warn' : 'ng');
      return {
        ...it,
        shownAcc,
        status,
        valueText: formatMeasDeviation(it, shownAcc, m.effReqAcc),
        hint: hasCmm ? recommendMethodForItem(it.kind, status) : ''
      };
    });
    const shownAvg = Math.round(items.reduce((s, it) => s + it.shownAcc, 0) / Math.max(1, items.length));
    const ngCount = items.filter(it => it.status === 'ng').length;
    const warnCount = items.filter(it => it.status === 'warn').length;
    const okCount = items.filter(it => it.status === 'ok').length;
    const realNgCount = m.items.filter(it => it.acc < m.effReqAcc - 10).length;
    return { items, shownAcc: shownAvg, realAcc: m.acc, reqAcc: m.reqAcc, effReqAcc: m.effReqAcc, hasCmm, exact, ngCount, warnCount, okCount, realNgCount };
  }

  function boostMaturationItems(m, totalGain, targetCount, halfOnSevere = false, preferKinds = null) {
    const before = m.acc;
    const sorted = [...m.items].sort((a, b) => {
      const aPref = preferKinds && preferKinds.includes(a.kind) ? -8 : 0;
      const bPref = preferKinds && preferKinds.includes(b.kind) ? -8 : 0;
      return (a.acc + aPref) - (b.acc + bPref);
    });
    const targets = sorted.slice(0, Math.max(1, Math.min(m.items.length, targetCount)));
    targets.forEach((it, idx) => {
      const severe = it.acc < m.effReqAcc - 10;
      let delta = idx === 0 ? Math.ceil(totalGain * 1.15) : totalGain;
      if (halfOnSevere && severe) delta = Math.max(1, Math.round(delta * 0.5));
      it.acc = Math.round(clampNum(34, 99, it.acc + delta));
    });
    recalcMaturationAvg(m);
    return m.acc - before;
  }

  function getMaturationMethodQuote(G, p, methodId) {
    const def = getMaturationMethod(methodId);
    if (!def) return null;
    const m = ensureMaturation(G, p);
    const layout = computeLayoutBonuses(G);
    const hasMcHi = (G.placed || []).some(pl => ['mc5', 'gantry_mc', 'smart_line'].includes(pl.type));
    const hasDirChief = (G.staff || []).some(s => s.job === 'dir' || s.job === 'chief');
    let cost = def.cost;
    let weeks = def.weeks;
    let successProb = 1.0;
    if (methodId === 'weld_rework' && layout.counts.weld) {
      cost = 25;
      weeks = 1;
    } else if (methodId === 'comp_cam' && layout.counts.cae_soft && hasMcHi) {
      weeks = 2;
    } else if (methodId === 'proc_redesign' && hasDirChief) {
      weeks = 3;
    } else if (methodId === 'concession') {
      const b = buyer(G, p.oemId);
      const rk = getClientRankInfo(G, p.oemId);
      const rkBonus = { C: 0, B: 0.05, A: 0.10, S: 0.15 }[rk.rank] || 0;
      successProb = clampNum(0.30, 0.88, 0.35 + Math.min(0.20, (G.trust || 0) * 0.004) + b.score * 0.06 + rkBonus);
    }
    const tp = getWeeklyTryThroughput(G);
    const instant = !!(def.lightSlot && m.slotsUsed < tp && m.busyWeeks === 0);
    return { ...def, cost, weeks, instant, successProb, throughput: tp };
  }

  function applyMaturationEffect(G, p, eff, rng = Math.random) {
    const m = ensureMaturation(G, p);
    const def = getMaturationMethod(eff.methodId);
    const layout = computeLayoutBonuses(G);
    const hasMatReport = Object.keys(G.reports || {}).some(k => k.endsWith(':mat_drift') && k.startsWith(`${p.methodId}:${p.partId}:`));
    const sideMult = hasMatReport ? 0.5 : 1.0;
    let gainApplied = 0;
    let sideEffect = '';

    if (eff.methodId === 'shim') {
      gainApplied = boostMaturationItems(m, eff.gain, 2, true, ['pos', 'trim']);
      m.tryCount++;
    } else if (eff.methodId === 'hand_spot') {
      gainApplied = boostMaturationItems(m, eff.gain, 2, false, ['surf', 'trim']);
      if (p.bugs > 0) p.bugs--;
      m.tryCount++;
      if (rng() < 0.12 * sideMult) {
        const best = [...m.items].sort((a, b) => b.acc - a.acc)[0];
        if (best) best.acc = Math.round(clampNum(34, 99, best.acc - 2));
        recalcMaturationAvg(m);
        sideEffect = `隣接部(${best?.name || ''})が-2%ズレ`;
      }
    } else if (eff.methodId === 'weld_rework') {
      gainApplied = boostMaturationItems(m, eff.gain, 2, false, ['surf', 'pos', 'trim']);
      m.tryCount++;
      const heatRisk = (layout.hasHeatFurnace ? 0.09 : 0.18) * sideMult;
      if (rng() < heatRisk) {
        p.stats.dura = Math.max(0, (p.stats.dura || 0) - 5);
        sideEffect = '肉盛り部に焼きが入り加工硬化（型寿命-5）';
        p.incidentLog = p.incidentLog || [];
        p.incidentLog.push({ week: p.elapsedWeeks || 0, eventId: 'mat_drift', phase: 'tryout', title: '玉成時の焼き硬化・再調整', action: def.name, cost: eff.cost || 0 });
      }
    } else if (eff.methodId === 'comp_cam') {
      gainApplied = boostMaturationItems(m, eff.gain, 3, false, ['spring', 'surf']);
      m.knowhowExtra = Math.round(((m.knowhowExtra || 0) + (def.khBonus || 0.25)) * 100) / 100;
      m.tryCount++;
      const crackRisk = (layout.counts.cae_soft ? 0.07 : 0.15) * sideMult;
      if (rng() < crackRisk) {
        p.bugs++;
        sideEffect = '精度追込で材料流入が変わり割れ発生（不具合+1）';
        p.incidentLog = p.incidentLog || [];
        p.incidentLog.push({ week: p.elapsedWeeks || 0, eventId: 'mat_drift', phase: 'tryout', title: '見込み変更後の割れ再発', action: def.name, cost: eff.cost || 0 });
      }
    } else if (eff.methodId === 'proc_redesign') {
      gainApplied = boostMaturationItems(m, eff.gain, 5, false);
      p.bugs = 0;
      m.knowhowExtra = Math.round(((m.knowhowExtra || 0) + (def.khBonus || 0.45)) * 100) / 100;
      m.tryCount++;
    }

    m.logs = m.logs || [];
    m.logs.push({
      week: p.elapsedWeeks || 0,
      methodId: eff.methodId,
      name: def?.name || eff.methodId,
      cost: eff.cost || 0,
      accAfter: m.acc,
      note: sideEffect
    });
    return { gainApplied, sideEffect, acc: m.acc };
  }

  function applyMaturationMethod(G, projId, methodId, rng = Math.random, opts = {}) {
    const p = (G.projects || []).find(x => x.id === projId && x.type === 'main');
    if (!p || p.phase !== 'tryout') return { ok: false, reason: '現在は玉成工程ではありません' };
    const m = ensureMaturation(G, p);
    if (m.busyWeeks > 0 && !opts.fromAuto) return { ok: false, reason: `${m.busyLabel || '改修'}の完了待ち（残${m.busyWeeks}週）` };
    const q = getMaturationMethodQuote(G, p, methodId);
    if (!q) return { ok: false, reason: '不明な玉成方法です' };
    if (G.money - q.cost < getFactory(G).creditLimit) return { ok: false, reason: '与信限度額を超えるため実行できません' };

    if (methodId === 'concession') {
      if (p.bugs > 0) return { ok: false, reason: '成形不具合を0件にしてから交渉してください' };
      const meas = inspectMeasurements(G, p);
      if (meas.ngCount > 0) return { ok: false, reason: '🔴要改修項目が残っているため特採交渉できません' };
      if (m.concession) return { ok: false, reason: 'すでに客先特採が承認されています' };
      m.concessionTried = true;
      m.slotsUsed = q.throughput;
      m.busyWeeks = Math.max(m.busyWeeks, 1);
      m.busyLabel = '特採回答待ち';
      const ok = rng() < q.successProb;
      if (ok) {
        m.concession = true;
        m.relaxAcc = 5;
        m.effReqAcc = Math.max(60, m.reqAcc - 5);
        m.logs.push({ week: p.elapsedWeeks || 0, methodId, name: q.name, cost: 0, accAfter: m.acc, note: '承認(要求-5%/売上-4%)' });
        return { ok: true, concessionApproved: true, prob: q.successProb, effReqAcc: m.effReqAcc };
      }
      G.trust = Math.max(0, G.trust - 1);
      m.logs.push({ week: p.elapsedWeeks || 0, methodId, name: q.name, cost: 0, accAfter: m.acc, note: '却下(信頼-1)' });
      return { ok: true, concessionApproved: false, prob: q.successProb, reason: '客先品質保証に却下されました（信頼-1）' };
    }

    // 費用計上（reworkCost に合算しつつ maturation.matCost にも独立集計）
    G.money -= q.cost;
    p.reworkCost = (p.reworkCost || 0) + q.cost;
    m.matCost = (m.matCost || 0) + q.cost;

    let gain = q.gain;
    if (methodId === 'hand_spot') {
      const staffPool = (p.assignedStaffIds?.length ? G.staff.filter(s => p.assignedStaffIds.includes(s.id)) : G.staff);
      const bestStaff = staffPool.reduce((best, s) => (!best || (s.fin + s.adj) > (best.fin + best.adj) ? s : best), null);
      const skill = bestStaff ? (bestStaff.fin + bestStaff.adj) : 30;
      const lead = p.leadId ? G.staff.find(s => s.id === p.leadId) : null;
      const lMult = lead ? (p.leadMult || 1.0) : 1.0;
      gain = Math.max(5, Math.round((4 + skill / 10) * lMult));
    }

    const eff = { methodId, gain, cost: q.cost };
    if (q.lightSlot) {
      const res = applyMaturationEffect(G, p, eff, rng);
      m.slotsUsed++;
      if (!opts.fromAuto && m.slotsUsed >= q.throughput) {
        m.busyWeeks = 1;
        m.busyLabel = '今週の試打枠完了';
      }
      return { ok: true, instant: true, cost: q.cost, gainApplied: res.gainApplied, sideEffect: res.sideEffect, acc: m.acc };
    }

    // 複数週改修：期間消化後に結果反映
    m.busyWeeks = q.weeks;
    m.busyLabel = q.name;
    m.pendingEffect = eff;
    return { ok: true, instant: false, queued: true, weeks: q.weeks, cost: q.cost };
  }

  function setMaturationMode(G, projId, mode) {
    if (!['auto', 'semi', 'manual'].includes(mode)) return false;
    const p = (G.projects || []).find(x => x.id === projId && x.type === 'main');
    if (!p) return false;
    p.matMode = mode;
    if (p.maturation) p.maturation.mode = mode;
    return true;
  }

  function approveMaturationDelivery(G, projId, rng = Math.random) {
    const p = (G.projects || []).find(x => x.id === projId && x.type === 'main' && x.phase === 'tryout');
    if (!p) return { ok: false, reason: '対象案件が見つかりません' };
    if (p.bugs > 0) return { ok: false, reason: `不具合が残っています（残${p.bugs}件）` };
    const m = ensureMaturation(G, p);
    if (m.busyWeeks > 0 && m.pendingEffect) return { ok: false, reason: `${m.busyLabel}が完了するまでお待ちください` };
    const hasCmm = computeLayoutBonuses(G).hasCmm;
    const part = getPart(p.partId);
    // CMM未導入かつ★3以上：真の精度が要求未満、または境界ギリギリ時に客先測定差し戻し
    if (!hasCmm && (part.stars || 1) >= 3 && !m.cmmChecked) {
      if (m.acc < m.effReqAcc || (m.acc < m.effReqAcc + 2 && rng() < 0.25)) {
        m.cmmChecked = true;
        if (m.acc >= m.effReqAcc) {
          const worst = [...m.items].sort((a, b) => a.acc - b.acc)[0];
          if (worst) worst.acc = Math.round(clampNum(34, 99, worst.acc - 4));
          recalcMaturationAvg(m);
        }
        m.busyWeeks = 1;
        m.busyLabel = '客先測定差戻し';
        m.logs.push({ week: p.elapsedWeeks || 0, methodId: 'cmm_bounce', name: '客先測定不一致', cost: 0, accAfter: m.acc, note: 'CMMなし・再玉成' });
        return { ok: false, bounced: true, reason: `客先三次元測定と誤差が判明！（実測 ${m.acc}% / 要求 ${m.effReqAcc}%）再玉成が必要です` };
      }
    }
    const done = finishProject(G, p, rng);
    return { ok: true, done };
  }

  /* ==================== QCD CALCULATION ==================== */
  function computeAuditPillars(stats, oem, part, dirs, comboRank, bugs = 0) {
    const scale = oem.mult * Math.max(0.96, part.qualReqMult || 1.0);
    let dirMatch = 0;
    part.pref.forEach(k => { dirMatch += (dirs?.[k] || 0); });
    const dirBonus = Math.min(1.28, 1 + dirMatch * 0.025);
    const cAdd = comboRank === 'S' ? 0.5 : (comboRank === 'A' ? 0.25 : (comboRank === 'E' ? -0.75 : 0));
    const prec = stats?.prec || 0, prod = stats?.prod || 0, dura = stats?.dura || 0, form = stats?.form || 0;
    const eff = [
      prec * 0.72 + form * 0.28, // 設計監査(精)
      prod * 0.72 + prec * 0.28, // 量産監査(生)
      dura * 0.75 + prod * 0.25, // 耐久品証(寿)
      form * 0.72 + dura * 0.28  // 成形購買(成)
    ];
    const targets = [52 * scale, 36 * scale, 33 * scale, 40 * scale];
    const scores = eff.map((v, i) => {
      let sc = 2.0 + ((v * dirBonus) / targets[i]) * 5.6 + cAdd;
      if (sc > 7.6) sc = 7.6 + (sc - 7.6) * 0.55;
      return Math.max(1, Math.min(10, Math.round(sc)));
    });
    let pen = Math.min(24, (bugs || 0) * 2);
    let idx = 0;
    while (pen > 0 && scores.some(s => s > 1)) {
      const i = idx % 4;
      if (scores[i] > 1) { scores[i]--; pen--; }
      idx++;
    }
    const estTotal = Math.max(4, Math.min(40, scores.reduce((a, b) => a + b, 0)));
    return { scores, estTotal, dirMatch, dirBonus };
  }

  function estimateProjectScore(p) {
    const oem = getOem(p.oemId), part = getPart(p.partId);
    return computeAuditPillars(p.stats, oem, part, p.dirs, p.comboRank, p.bugs);
  }

  function baseProgressSpeed(staffCount, layout, pol, eff, nightMult, equipFit, part) {
    const mcBoost = ((layout.counts.mc || 0) + (layout.counts.mc5 || 0) + (layout.counts.gantry_mc || 0) * 2) * 0.25;
    return (5.0 + staffCount * 2.05 + mcBoost) * pol.spd * eff * layout.aisleSpdMult *
      (1 + layout.addonSpdBonus) * nightMult * equipFit.spdMult / (part.workMult || 1.0);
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
    const equipFit = evaluatePartEquipFit(G, p.partId);
    const hasChief = G.staff.some(s => s.job === 'chief');
    const eff = p.priority === 'hold' ? 0.5 : (p.machEff || 1.0);
    const nightMult = (G.researched?.night_unmanned && (p.progress || 0) < 80) ? 1.08 : 1.0;
    let estSpd = baseProgressSpeed(n, layout, pol, Math.max(0.45, eff), nightMult, equipFit, part);
    if (hasChief) estSpd *= 1.1;
    if ((p.isRush || p.deadlineWeeks - p.elapsedWeeks <= 2) && staffPool.some(s => staffHasTrait(s, 'firefighter'))) estSpd *= 1.22;
    estSpd = Math.max(2.5, estSpd);

    const remPct = Math.max(0, 100 - (p.progress || 0));
    const estRemWeeks = Math.ceil(remPct / estSpd) + (p.waitWeeks || 0);
    const estTotalWeeks = (p.elapsedWeeks || 0) + estRemWeeks;

    // Estimate final total stats (actual so far + projected gain for remaining progress)
    const activeCount = Math.max(1, (G.projects || []).filter(x => x.priority !== 'hold').length);
    const weeklyFixedShare = Math.max(4, Math.round((G.staff.reduce((sum, s) => sum + (s.sal || 20), 0) + getFactory(G).upkeep) / 4 / activeCount));
    const estRemLabor = Math.round(estRemWeeks * weeklyFixedShare);

    const avgPower = ((avgDes * 0.4 + avgMac * 0.4 + avgFin * 0.2) / 9.2) * cMeta.mult * layout.synMult * pol.qual * ((trt.duraMult + trt.formMult) * 0.5);
    const expectedGainTotal = Math.max(66, avgPower * Math.max(1, staffPool.length) * 9.5);
    const fracRem = remPct / 100;
    const remGain = expectedGainTotal * fracRem;
    const projStats = {
      prec: (p.stats?.prec || 0) + remGain * 0.37,
      prod: (p.stats?.prod || 0) + remGain * 0.22,
      dura: (p.stats?.dura || 0) + remGain * 0.16 * trt.duraMult,
      form: (p.stats?.form || 0) + remGain * 0.25 * trt.formMult
    };
    const pillars = computeAuditPillars(projStats, oem, part, p.dirs, p.comboRank, p.bugs || 0);
    return { estScore: pillars.estTotal, estRemWeeks, estTotalWeeks, estRemLabor, dirMatch: pillars.dirMatch, dirBonus: pillars.dirBonus };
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

    const trendMult = p.quoteAtOrder?.premium ?? trendPremium(G,p.partId);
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

  function standardDeadline(G, oem, part, policy) {
    return Math.max(6, oem.deadlineWeeks + (part.deadlineAdd || 0) + getMaturationTier(part).deadlineAdd + (policy.deadlineDelta || 0)) +
      (G.office?.schedule ? 1 : 0) + (G.mode==='easy'?2:G.mode==='hard' && weekIndex(G)>=60?-1:0);
  }

  function initialProgress(G, seriesOrder) {
    return (G.researched?.cad_std ? 6 : 0) + (seriesOrder ? 5 : 0) + (G.office?.macro ? 4 : 0);
  }

  function previewNewProjectQuote(G, draft) {
    const oem = getOem(draft.oemId);
    const method = getMethod(draft.methodId);
    const part = getPart(draft.partId);
    const pol = getPolicy(draft.policyId);
    const trt = getTreatment(draft.treatmentId || 'none');
    const layout = computeLayoutBonuses(G);
    const rk = getClientRankInfo(G, draft.oemId);
    const seriesOrder = isSeriesOrderEligible(G, draft.oemId, draft.partId);
    const equipFit = evaluatePartEquipFit(G, draft.partId);
    const trtCost = layout.hasHeatFurnace ? Math.round(trt.cost * 0.6) : trt.cost;
    const trendCost = G.activeTrend ? G.activeTrend.costMult : 1.0;
    const trendPay = trendPremium(G,draft.partId);
    const materialCost = Math.round(method.cost * (part.costMult || 1.0) * oem.mult * pol.costMult * trendCost) + trtCost;
    const deal = draft.negotiated && !draft.isRush ? buyer(G,draft.oemId) : null;
    const deadlineWeeks = standardDeadline(G, oem, part, pol)+(deal?.weeks || 0);
    const seriesMult = seriesOrder ? 1.10 : 1.0;
    const payPolicyMult = draft.isRush ? (draft.rushPayMult || 1.55) : pol.payMult;
    const matTier = getMaturationTier(part);
    const baseContractPay = Math.round(oem.basePay * (part.payMult || 1.0) * matTier.payMult * payPolicyMult * rk.payMult * seriesMult * (deal?.pay || 1) * marketPay(G,draft.isRush));
    const upfrontPay = Math.round(baseContractPay * 0.25);
    // 新規案件を按分対象に含め、未発見の組み合わせは標準倍率で見積もる。
    const known = G.discoveredCombos?.[`${draft.methodId}:${draft.partId}`];
    const candidate = { ...draft, deadlineWeeks, comboRank: known, elapsedWeeks: 0, progress: initialProgress(G, seriesOrder)+designReuse(G,draft) };
    const projection = estimateCompletionProjection({ ...G, projects: [...G.projects, candidate] }, candidate);
    const estRevenueStd = Math.round(baseContractPay * trendPay * comboMeta(known).mult * (draft.isLowball ? 0.72 : 1.0));
    const estProfitStd = estRevenueStd - materialCost - projection.estRemLabor;
    return { materialCost, deadlineWeeks, baseContractPay, upfrontPay, estRevenueStd, estProfitStd, trendPay, clientRank: rk, seriesOrder, equipFit, trtCostDiscounted: layout.hasHeatFurnace && trt.cost > 0 };
  }

  /* ==================== PROJECT CREATION & MILESTONE QUEUE ==================== */
  function startMainProject(G, draftOpts = null, opts = {}) {
    const d = draftOpts || G.draft;
    const isRush = !!opts.isRush;
    if (!canAcceptProject(G, isRush)) return { ok: false, reason: '受注枠がいっぱいです' };
    const oem = getOem(d.oemId), method = getMethod(d.methodId), part = getPart(d.partId);
    const pol = getPolicy(d.policyId || 'normal'), trt = getTreatment(d.treatmentId || 'none');
    const layout = computeLayoutBonuses(G);
    const rk = getClientRankInfo(G, d.oemId);
    const seriesOrder = !isRush && isSeriesOrderEligible(G, d.oemId, d.partId);
    const trtCost = layout.hasHeatFurnace ? Math.round(trt.cost * 0.6) : trt.cost;
    const trendCost = G.activeTrend ? G.activeTrend.costMult : 1.0;
    const materialCost = opts.materialCost ?? (Math.round(method.cost * (part.costMult || 1.0) * oem.mult * pol.costMult * trendCost) + trtCost);
    const deal = d.negotiated && !isRush ? buyer(G,d.oemId) : null;
    const matTier = getMaturationTier(part);
    const deadlineWeeks = opts.deadlineWeeks ?? (isRush
      ? Math.max(6, oem.deadlineWeeks + (part.deadlineAdd || 0) + Math.floor(matTier.deadlineAdd / 2) + (pol.deadlineDelta || 0) - 3)
      : standardDeadline(G, oem, part, pol)+(deal?.weeks || 0));
    const seriesMult = seriesOrder ? 1.10 : 1.0;
    const payPolicyMult = isRush ? (opts.rushPayMult || 1.55) : pol.payMult;
    const baseContractPay = opts.baseContractPay ?? Math.round(oem.basePay * (part.payMult || 1.0) * matTier.payMult * payPolicyMult * rk.payMult * seriesMult * (deal?.pay || 1) * marketPay(G,isRush));
    const upfrontPay = opts.upfrontPay ?? Math.round(baseContractPay * 0.25);
    const initProg = initialProgress(G, seriesOrder)+designReuse(G,d);

    if (!opts.ignoreFunds && G.money - materialCost + upfrontPay < getFactory(G).creditLimit) {
      return { ok: false, reason: '与信限度額を超えるため受注できません' };
    }


    const rank = getComboRank(d.methodId, d.partId);
    const p = normalizeProject({
      id: G.nextProjId,
      type: 'main',
      title: `${isRush ? '【特急】' : ''}${seriesOrder ? '【連鎖】' : ''}${method.name}×${part.name}`,
      oemId: d.oemId,
      methodId: d.methodId,
      partId: d.partId,
      policyId: d.policyId || 'normal',
      treatmentId: d.treatmentId || 'none',
      dirs: { ...(d.dirs || G.draft.dirs) },
      comboRank: rank,
      phase: 'design',
      progress: initProg,
      isRush,
      isLowball: !!opts.isLowball,
      isSeriesOrder: seriesOrder,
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
    // Use the actual order and workload for the pre-acceptance forecast, without committing it.
    // A referral keeps the premium quoted by the buyer until the offer expires.
    if (opts.premium!=null) p.quoteAtOrder={premium:opts.premium};
    const forecast = computeProjectQCD({ ...G, projects: [...G.projects, p] }, p);
    p.initialProfit = forecast.estProfit;
    if (opts.previewOnly) return { ok: true, forecast };
    p.dieId = dieNumber(p.id);
    p.risks=lessons(G,p).map(({id,dieId})=>({id,dieId}));
    p.quoteAtOrder = {
      premium:opts.premium ?? trendPremium(G,d.partId), marketPct:isRush?0:(opts.marketPct ?? market(G).percent),
      buyerKey: buyer(G,d.oemId).key, buyerName: buyer(G,d.oemId).name,
      negotiatedBy: deal?.name || null,
      orderWeek: weekIndex(G), deadlineWeeks, baseContractPay, upfrontPay,
      policyId: p.policyId, treatmentId: p.treatmentId, dirs: { ...p.dirs },
      revenue: forecast.estRevenue, material: p.materialCost, extra: p.extraCost,
      labor: forecast.totalCost - forecast.spentCost + p.laborCostAcc,
      rework: p.reworkCost, profit: forecast.estProfit,
      matBudget: matTier.stdBudget
    };
    G.money = G.money - materialCost + upfrontPay;
    G.nextProjId++;
    G.projects.push(p);
    G.activeProjId = p.id;
    G.lastOemId = d.oemId;
    G.lastPartId = d.partId;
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
    const part = getPart(partId);
    const matTier = getMaturationTier(part);
    const rk = getClientRankInfo(G, oem.id);
    const deadlineWeeks = Math.max(6, oem.deadlineWeeks + (part.deadlineAdd || 0) + Math.floor(matTier.deadlineAdd / 2) + tpl.deadlineDelta);
    const estPay = Math.round(oem.basePay * (part.payMult || 1.0) * matTier.payMult * rk.payMult * tpl.payMult);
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
      const layout = computeLayoutBonuses(G);
      if (layout.spottingBugCut > 0 && p.bugs > 0) {
        p.bugs = Math.max(0, p.bugs - layout.spottingBugCut);
      }
      ensureMaturation(G, p);
      const gate = { type: 'shot100', projId: p.id };
      enqueueGate(G, gate);
      triggered.push(gate);
    }
    return triggered;
  }

  function outsourceCost(G, op) {
    return Math.round(op.cost * vendorInfo(G,G.vendorIndex).rate * (G.office?.access ? 0.9 : 1)) + (G.supportUntil>weekIndex(G)?10:0);
  }

  function applyOutsource(G, projId, optId, rng = Math.random) {
    const p = G.projects.find(x => x.id === projId && x.type === 'main');
    const op = OUTSOURCE_OPTS.find(x => x.id === optId);
    if (!p || !op || p.phase === 'tryout') return { ok: false, reason: '外注できない工程です' };
    if (p.waitWeeks) return { ok: false, reason: '外注の遅れを解消してから発注してください' };
    const vendor=vendorInfo(G,G.vendorIndex);
    if (vendor.state==='closed') return {ok:false,reason:'倒産した加工所には発注できません'};
    const cost = outsourceCost(G, op);
    if (G.money - cost < getFactory(G).creditLimit) return { ok: false, reason: '資金不足（与信限度）' };

    G.money -= cost;
    p.extraCost = (p.extraCost || 0) + cost;
    p.stats.prec += op.prec;
    p.stats.prod += op.prod;
    const layout = computeLayoutBonuses(G);
    const bugChance = layout.hasCmm ? op.bugChance * 0.5 : op.bugChance;
    const bugAdded = rng() < bugChance ? 1 : 0;
    if (bugAdded) p.bugs += bugAdded;
    const gates = advanceProjectProgress(G, p, op.prog);
    // A delivered batch can hide a late remainder. Never block a completed die.
    const stats = G.vendorStats[G.vendorIndex] ||= {orders:0,late:0,incorrect:0,bugs:0};
    stats.orders++;
    stats.bugs+=bugAdded;
    if (p.phase !== 'tryout' && p.priority !== 'hold' && rng()*100 < vendor.risk) {
      stats.late++;
      stats.incorrect++;
      G.pendingTickEvents.push({ type: 'random', event: { id: 'vendor_lie', projId: p.id } });
    }
    return { ok: true, project: p, opt: op, cost, bugAdded, gates, news:updateVendor(G,G.vendorIndex) };
  }

  /* ==================== WEEKLY RESOURCE & MACHINE CONTENTION ==================== */
  function resolveWeeklyAssignments(G) {
    const active = (G.projects || []).filter(p => p.priority !== 'hold' && !p.waitWeeks);
    for (const p of G.projects) if (p.waitWeeks) p.assignedStaffIds = [];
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
      const hasSetupPro = staffList.some(s => staffHasTrait(s, 'setup_pro'));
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
          p.bottleneck = (p.phase === 'tryout' && capLeft.stampingCapUsed > 0) ? '⚙プレス量産稼働中!' : `⚙${phaseLabel[p.phase]}取り合い!`;
        } else {
          p.machEff = Math.min(1.0, 0.35 + (hasSetupPro ? 0.15 : 0));
          p.bottleneck = (p.phase === 'tryout' && capLeft.stampingCapUsed > 0) ? '⚙プレス量産稼働中!' : `⚙${phaseLabel[p.phase]}渋滞!`;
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
    G.completedTrainings = G.completedTrainings || {};
    G.completedTrainings[t.id] = true;
    const prevUnlocked = { ...G.unlockedParts };
    const unlocks = checkUnlocks(G);
    const unlockedPart = Object.keys(G.unlockedParts).find(pid => G.unlockedParts[pid] && !prevUnlocked[pid]) || null;
    return { ok: true, target, training: t, unlockedPart, unlocks };
  }

  function checkUnlocks(G) {
    const messages = [];
    const hasType = (ids) => (G.placed || []).some(p => ids.includes(p.type));
    const hasBig2x2 = hasType(['spotting_press', 'gantry_mc', 'servo', 'smart_line', 'tandem_press', 'giga_cast']);
    const hasOwnPress = hasType(['press', 'servo', 'tandem_press', 'giga_cast', 'smart_line']);
    const hasHiMc = hasType(['mc5', 'gantry_mc', 'smart_line']);
    const hasBigPress = hasType(['servo', 'tandem_press', 'spotting_press']);
    const tr = G.completedTrainings || {};
    const histLen = (G.history || []).length;

    const hasMc3 = G.staff.some(s => (s.jobLv.mc || 0) >= 3);
    const hasCad3 = G.staff.some(s => (s.jobLv.cad || 0) >= 3);
    const hasCae = G.staff.some(s => s.job === 'cae' || (s.jobLv.cae || 0) >= 1);
    if (hasMc3 && !G.unlockedMethods.tandem) { G.unlockedMethods.tandem = true; messages.push('🎉 新方式「タンデム型」をひらめいた！'); }
    if (hasCad3 && !G.unlockedMethods.transfer) { G.unlockedMethods.transfer = true; messages.push('🎉 新方式「トランスファー型」をひらめいた！'); }
    if (hasCae && !G.unlockedMethods.hot) { G.unlockedMethods.hot = true; messages.push('🎉 新方式「ホットスタンプ型」をひらめいた！'); }
    if (G.factoryLv >= 3 && !G.unlockedMethods.giga) { G.unlockedMethods.giga = true; messages.push('🎉 新方式「大型ダイカスト型」が解放！'); }

    const unlockPart = (id, msg) => {
      if (!G.unlockedParts[id]) { G.unlockedParts[id] = true; messages.push(msg); }
    };
    if (hasOwnPress && histLen >= 1) {
      unlockPart('inner_panel', '🎉 ★2 中型インナ「ドアインナパネル」受注可能！');
    }
    if (hasOwnPress && (tr.cut || histLen >= 2)) {
      unlockPart('seat', '🎉 ★2 中型インナ「シートフレーム」受注可能！');
    }
    if (G.factoryLv >= 1 && (tr.hand || G.unlockedMethods.tandem || G.unlockedMethods.transfer)) {
      unlockPart('floor', '🎉 ★3 大物・骨格「フロアパン」受注可能！');
    }
    if (G.factoryLv >= 1 && G.trust >= 30) {
      unlockPart('sill', '🎉 ★3 大物・骨格「サイドシル」受注可能！');
    }
    if (G.factoryLv >= 1 && (tr.cae_sem || hasType(['cae_soft']))) {
      unlockPart('bpillar', '🎉 ★3 大物・骨格「Bピラー」受注可能！');
    }
    if (G.factoryLv >= 1 && (tr.tour || hasBig2x2)) {
      unlockPart('cross', '🎉 ★3 大物・骨格「クロスメンバー」受注可能！');
    }
    if (G.factoryLv >= 1 && G.trust >= 50) {
      unlockPart('bumper', '🎉 ★3 大物・骨格「バンパービーム」受注可能！');
    }
    if (G.factoryLv >= 1 && G.hallOfFameCount >= 1 && (hasHiMc || hasBigPress)) {
      unlockPart('fender', '✨ ★4 Aクラス外板「フロントフェンダー」参入！');
    }
    if (G.factoryLv >= 1 && (G.hallOfFameCount >= 2 || G.researched?.outer_surface_rd) && hasHiMc && hasBigPress) {
      unlockPart('door', '🏆 【悲願達成】Aクラス外板「ドアアウター」の受注資格を獲得！');
    }
    const hasFinMaster = G.staff.some(s => (s.fin || 0) >= 38 || (s.certLv || 0) >= 2);
    if (G.unlockedParts.door && (hasType(['spotting_press', 'tandem_press']) || hasFinMaster)) {
      unlockPart('hood', '👑 ★4 Aクラス外板「ボンネットアウター」受注可能！');
    }
    if (G.factoryLv >= 2 && (tr.abroad || G.researched?.giga_die_rd) && hasBig2x2) {
      unlockPart('battery', '🚀 ★5 超大型一体「EVバッテリーケース」受注可能！');
    }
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
    if (p.type !== 'main' || !G.projects.includes(p) || G.dies[p.dieId])
      throw new Error('No active die to deliver');
    checkDieRecord(p, p.id);
    const oem = getOem(p.oemId), part = getPart(p.partId), cMeta = comboMeta(p.comboRank);
    const { scores: rawScores, dirMatch } = estimateProjectScore(p);
    const scores = rawScores.slice();
    const m = p.maturation ? copyMaturationState(p.maturation) : null;
    // 二重減点防止：客先要求を満たして通常承認出荷した場合は減点ゼロ。
    // 十分に追い込んだ高精度型のみ +1（特採や創業初期の無強化1発目では付与しない）。
    let matMult = 1.0;
    let matQuality = 'standard';
    if (m) {
      if (m.concession) {
        matMult = 0.96;
        matQuality = 'concession';
      } else if (m.acc < m.effReqAcc) {
        matMult = Math.max(0.68, 1 - (m.effReqAcc - m.acc) * 0.015);
        matQuality = 'unapproved';
      } else if (m.acc >= Math.min(98, m.reqAcc + 6) && (m.matWeeks >= 1 || m.tryCount >= 1 || computeMaturationKnowhow(G, p.partId, p.oemId, p.methodId).sameCount >= 1)) {
        matQuality = 'high';
        if (scores[0] < 10) scores[0]++;
        else if (scores[3] < 10) scores[3]++;
      }
    }
    const total = scores.reduce((a, b) => a + b, 0);
    const isHof = total >= 32 && !m?.concession;

    const weeksLeft = p.deadlineWeeks - p.elapsedWeeks;
    const delayed = weeksLeft < 0;
    const delayWeeks = delayed ? Math.abs(weeksLeft) : 0;
    const earlyBonus = weeksLeft >= 2;
    const delayPenaltyPct = delayed ? Math.min(0.36, delayWeeks * 0.06) : 0;
    const timeMult = earlyBonus ? 1.08 : (1 - delayPenaltyPct);
    const trendMult = p.quoteAtOrder?.premium ?? trendPremium(G,p.partId);
    const bugMult = p.bugs > 0 ? Math.max(0.25, 1 - p.bugs * 0.08) : 1.0;
    const qualityMult = Math.max(0.65, total / 25);
    const lowballMult = p.isLowball ? 0.72 : 1.0;

    const revenue = Math.max(40, Math.round(p.baseContractPay * qualityMult * cMeta.mult * trendMult * timeMult * bugMult * matMult * lowballMult * (isHof ? 1.15 : 1.0)));
    const settlement = revenue - (p.upfrontPay || 0);
    const totalCost = Math.round((p.materialCost || 0) + (p.extraCost || 0) + (p.reworkCost || 0) + (p.laborCostAcc || 0));
    const profit = revenue - totalCost;

    // Repeat/maintenance income: ONLY quality molds (total >= 26 && bugs <= 1), balanced down ~50%
    const perWeek = (total >= 26 && p.bugs <= 1) ? Math.max(8, Math.round((oem.basePay * qualityMult * 0.35) / 8)) : 0;
    if (perWeek > 0) G.royalties.push({ dieId: p.dieId, name: p.title, weeksLeft: 8, perWeek });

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
    const assignedSet = new Set(p.assignedStaffIds || []);
    G.staff.forEach(s => {
      const cur = s.jobLv[s.job] || 1;
      const isActive = (s.id === p.leadId || assignedSet.has(s.id));
      const lvChance = isActive ? 0.25 : 0.10;
      if (cur < 5 && rng() < lvChance) {
        s.jobLv[s.job] = cur + 1;
        if (s.job === 'cad' || s.job === 'cae') { s.des += 2; s.adj += 1; }
        else if (s.job === 'mc' || s.job === 'dir') { s.mac += 2; s.adj += 1; }
        else if (s.job === 'polish') { s.fin += 2; s.adj += 1; }
        else { s.adj += 2; s.fin += 1; }
      }
      if (s.assignedProjId === p.id) s.assignedProjId = null;
    });
    let hofCounted = false;
    let hofCapNote = '';
    if (isHof) {
      const isIntroPart = (oem.tier || 1) === 1 && (part.stars || 1) <= 1;
      const isMidOrLower = (oem.tier || 1) <= 2 && (part.stars || 1) <= 2;
      if (isIntroPart && G.hallOfFameCount >= 1) {
        hofCapNote = '※入門(G1×★1)での認定実績は上限1回（次は★2部品またはG2以上へ挑戦！）';
      } else if (isMidOrLower && G.hallOfFameCount >= 3) {
        hofCapNote = '※さらなる認定実績には★3部品またはG3以上が必要です';
      } else {
        G.hallOfFameCount++;
        hofCounted = true;
      }
    }
    if (p.isRush) G.stats.rushCleared = (G.stats.rushCleared || 0) + 1;
    G.stats.totalProfit = (G.stats.totalProfit || 0) + profit;

    // Grow individual automaker supplier reputation rank
    G.clientRep = G.clientRep || { g1: 0, g2: 0, g3: 0, g4: 0, g5: 0, g6: 0 };
    const prevRank = getClientRankInfo(G, p.oemId).rank;
    const repGain = Math.max(3, Math.round(total / 4) + (isHof ? 8 : 0) + (delayed ? -3 : 4) + (p.isRush && !delayed ? 6 : 0));
    G.clientRep[p.oemId] = Math.max(0, (G.clientRep[p.oemId] || 0) + repGain);
    const newRankInfo = getClientRankInfo(G, p.oemId);
    const rankUpMsg = newRankInfo.rank !== prevRank ? `🤝 ${newRankInfo.makerName}との信頼がRank ${newRankInfo.rank}へ昇格！` : '';

    const stampingOffer = buildStampingOffer(G, p, total);

    const record = {
      projectId: p.id, dieId: p.dieId, deliveredWeek: weekIndex(G),
      elapsedWeeks: p.elapsedWeeks, ...copyWorkRecord(p),
      partId: p.partId, methodId: p.methodId, policyId: p.policyId, treatmentId: p.treatmentId,
      quoteAtOrder: copyQuote(p.quoteAtOrder), partialRecord: p.partialRecord,
      year: G.year, month: G.month, title: p.title, oemId: p.oemId, oem: oem.name,
      total, isHof, bugsLeft: p.bugs, revenue, settlement,
      upfrontPay: p.upfrontPay || 0,
      materialCost: p.materialCost || 0,
      extraCost: p.extraCost || 0,
      reworkCost: p.reworkCost || 0,
      risks:p.risks.map(r=>({...r})),
      incidentLog: (p.incidentLog || []).map(entry => ({ ...entry })),
      initialProfit: p.initialProfit,
      laborCostAcc: p.laborCostAcc || 0,
      profit, delayed, delayWeeks, earlyBonus,
      isRush: !!p.isRush,
      stats: { ...p.stats },
      comboRank: p.comboRank,
      maturation: m ? {
        acc0: m.acc0,
        accFinal: m.acc,
        reqAcc: m.reqAcc,
        effReqAcc: m.effReqAcc,
        tryCount: m.tryCount,
        matWeeks: m.matWeeks,
        matCost: m.matCost,
        matBudget: m.matBudget,
        concession: !!m.concession,
        knowhowExtra: m.knowhowExtra || 0,
        matQuality,
        logs: (m.logs || []).slice(-12)
      } : null
    };
    G.dies[p.dieId] = { sourceProjectId: p.id, state: 'active', lastServiceWeek: null, matQuality };
    recordBuyer(G,record);
    G.history.unshift(record);
    G.projects = G.projects.filter(x => x.id !== p.id);
    if (G.activeProjId === p.id) G.activeProjId = G.projects[0]?.id ?? null;

    const unlocks = checkUnlocks(G);
    const doneMissions = checkMissions(G);
    return {
      record, scores, settlement, perWeek, firstDiscover, lvUpMsg,
      isTrend: trendMult > 1, trustDelta, unlocks, doneMissions,
      repGain, rankUpMsg, stampingOffer, hofCounted, hofCapNote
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
        remember(G,'会社',b.label+' ／ '+hit.title);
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
  // Each eligible incident gets one slot even when several jobs qualify.
  const pressTry = p => p.phase === 'tryout' && p.methodId !== 'giga';
  const officeUpgrades = [
    {
      id: 'macro', icon: '📊', title: 'Excelマクロの改修',
      text: '「見積書から工程表へ、まだ一行ずつ転記してるの？」設計の若手が、品番と工数をまとめて転記するマクロに直したいそうだ。',
      cost: 55, effect: '以降の金型は初期進捗＋4ポイント'
    },
    {
      id: 'access', icon: '🗃️', title: 'Accessの導入',
      text: '「外注単価の最新版、誰のパソコンにある？」Accessで発注台帳を一本化すれば、過去の単価を比べて交渉できる。',
      cost: 90, effect: '以降の外注加工費を10%削減'
    },
    {
      id: 'schedule', icon: '📅', title: '日程管理システムの導入',
      text: '「来週、同じプレスに3件入ってます！」受注前に負荷を共有して、営業が客先と余裕のある納期を交渉できるようにしよう。',
      cost: 120, effect: '以降の通常受注は契約納期＋1週'
    }
  ];

  const shopIncidents = [
    {
      id: 'quote_crash', when: p => p.phase === 'design',
      icon: '💻', title: '見積もりExcelが壊れた！',
      text: '「開くと修復しますかって出て、修復したら計算式が消えました……」明日の原価会議までに、受注時の積算を復元しよう。',
      choices: [
        { label: '専門業者に復旧を頼む', cost: 32 },
        { label: '紙の控えから全員で打ち直す', energy: 15 }
      ]
    },
    {
      id: 'mystery_factor', when: p => p.phase === 'design',
      icon: '🧮', title: '見積もりの「×0.82」って何？',
      text: '「先代の頃からこの式です。Excelがそう言うなら合ってますよ」設計工数に謎の係数。営業はこの数字を信じ切って受注していた。',
      choices: [
        { label: '実績と照合し、追加費を交渉', cost: 18 },
        { label: '係数を盲信（50%で原価超過）', riskCost: 75 }
      ]
    },
    {
      id: 'vendor_lie', icon: '📞', title: '外注先の「予定どおり」は嘘だった！',
      text: '先に届いた分は使えるが、残りは「加工済み」と聞いていたのに、現地で見たらまだ黒皮のまま。今のままでは次工程が2週止まる。',
      choices: [
        { label: '別の加工屋に特急で振り替える', cost: 85 },
        { label: '現地で進捗を確認しながら待つ', wait: 2 }
      ]
    },
    {
      id: 'pierce_break', when: p => pressTry(p) && p.methodId !== 'hot',
      icon: '💥', title: '特注ピアスパンチが破損！',
      text: '穴抜きの途中で刃先が欠けた。「これ、カタログ品じゃないぞ。予備ももうない！」',
      choices: [
        { label: '特急で新作して交換', cost: 65 },
        { label: '通常便で取り寄せて再調整', cost: 28, bugs: 2 }
      ]
    },
    {
      id: 'wrong_part_no', when: p => ['design', 'machining'].includes(p.phase),
      icon: '📦', title: '設計が品番を間違えて発注！',
      text: '「末尾の一桁、違ってます……」届いたのは長さ違いの部品。正しい品番で手配し直そう。',
      choices: [
        { label: '正規品を特急で再発注', cost: 42 },
        { label: '返品して交換を待つ', cost: 8, setback: 7 }
      ]
    },
    {
      id: 'wrong_destination', when: p => ['finishing', 'tryout'].includes(p.phase),
      icon: '🚚', title: 'トラックの行き先が違う！',
      text: '「依頼書どおり本社に着きましたよ」運転手から電話だ。荷物を待っているのは隣県の工場だ！',
      choices: [
        { label: '別便を手配して時間に間に合わせる', cost: 48 },
        { label: '先方に遅れを詫びて転送', cost: 15, trustLoss: 2 }
      ]
    },
    {
      id: 'trial_stock', when: pressTry,
      icon: '📋', title: 'トライ材を使い切った！',
      text: '条件を振って何度も打つうちに、確認用の一枚まで使ってしまった。同じ規格の材料を追加注文しよう。',
      choices: [
        { label: '特急で切り板を追加注文', cost: 55 },
        { label: '定期便で追加して条件を再調整', cost: 24, bugs: 1 }
      ]
    },
    {
      id: 'draw_split', when: p => pressTry(p) && p.methodId !== 'hot' &&
        ['inner_panel', 'floor', 'fender', 'door', 'hood'].includes(p.partId),
      icon: '⚡', title: 'ドロー型の割れが止まらない！',
      text: '何度打っても同じ角で製品が割れる。仕上げ担当が「型に表面処理をかければ止まりますよ」。処理後に寸法が変わるリスクもある。どうする？',
      choices: [
        { id: 'coat', label: '表面処理に賭ける（30%で再改修）', cost: 80, coat: true, next: 'coat_drift' },
        { id: 'adjust', label: '型を改修して材料の流れを調整', cost: 35, bugs: 2 }
      ]
    },
    {
      id: 'coat_drift',
      icon: '📏', title: '表面処理後に精度が変わった！',
      text: '割れは止まった。ところが検具に載せると寸法が公差外だ。型を再改修して、もう一度表面処理をかけよう。',
      choices: [
        { id: 'express', label: '特急で再改修・再処理', cost: 125, bugs: 1 },
        { id: 'inhouse', label: '社内で再改修して再処理に出す', cost: 85, bugs: 3 }
      ]
    },
    {
      id: 'product_rust', when: pressTry,
      icon: '🧽', title: '置き場がなくて製品に錆！',
      text: '製品棚がいっぱいで、搬入口に仮置きしたトライ品に赤錆が浮いた。錆を落として検査し直そう。',
      choices: [
        { label: '専門業者に錆取りと再検査を依頼', cost: 32 },
        { label: '全員で錆取りと置き場の整理', energy: 12 }
      ]
    },
    {
      id: 'casting_rust', when: p => ['machining', 'finishing'].includes(p.phase) &&
        ['inner', 'frame', 'outer'].includes(getPart(p.partId).category),
      icon: '🔧', title: '金型の鋳物に錆が出た！',
      text: '「シートをめくったら、鋳物の合わせ面まで真っ赤です！」錆取りと防錆のやり直しだ。',
      choices: [
        { label: '応援を呼んで錆取り・防錆', cost: 38 },
        { label: '作業を止めて自社で錆取り', setback: 6 }
      ]
    },
    {
      id: 'prototype_warp', when: pressTry,
      icon: '📐', title: '保管中に部得品が変形！',
      text: '重ね置きした一番下の部得品が反って、検具に収まらない。もう一度打って取り直し、今度は専用の台に載せよう。',
      choices: [
        { label: '臨時のプレス枠で再取得', cost: 68 },
        { label: '次のトライで再取得・再検査', cost: 22, bugs: 2 }
      ]
    }
  ];

  function installOfficeUpgrade(G, id) {
    const upgrade = officeUpgrades.find(item => item.id === id);
    if (!upgrade || G.office?.[id] || G.money < upgrade.cost) return false;
    G.money -= upgrade.cost;
    remember(G,'会社',upgrade.title+'を実施');
    (G.office ||= {})[id] = true;
    G.ownerId ??= G.staff[0]?.id;
    return true;
  }

  function getShopIncident(id) {
    return shopIncidents.find(item => item.id === id) || officeUpgrades.find(item => item.id === id);
  }

  function validateIncidents(items) {
    const ids = new Map(items.map(item => [item.id, item]));
    if (ids.size !== items.length) throw new Error('Duplicate event');
    const visited = new Set(), visiting = new Set();
    function check(id) {
      if (visited.has(id)) return;
      if (!id || !ids.has(id) || visiting.has(id)) throw new Error('Invalid incident chain');
      visiting.add(id);
      const item = ids.get(id);
      if (!(Number.isFinite(item.weight ?? 1) && (item.weight ?? 1) >= 0)) throw new Error('Invalid weight');
      const choices = new Set();
      for (const ch of item.choices || []) {
        if (ch.id && choices.has(ch.id)) throw new Error('Duplicate choice');
        if (ch.id) choices.add(ch.id);
        if (ch.next) check(ch.next);
      }
      visiting.delete(id);
      visited.add(id);
    }
    for (const id of ids.keys()) check(id);
  }
  validateIncidents([...shopIncidents, ...officeUpgrades]);

  function beginIncident(G, id, projId, rng = Math.random) {
    const a = G.activeIncident;
    if (a?.instanceId && a.id === id && a.projId === projId) return a;
    return G.activeIncident = { id, projId, instanceId: G.nextEventSeq++, version: 1,
      week: weekIndex(G), roll: id === 'draw_split' ? rng() : null };
  }

  // Produce the next state without touching the live save. Commit it only after storage succeeds.
  function resolveIncident(G, instanceId, choiceId) {
    const a = G.activeIncident;
    if (!a || a.instanceId !== instanceId || a.version !== 1 ||
        !['draw_split','coat_drift'].includes(a.id)) return null;
    const choice = getShopIncident(a.id)?.choices.find(c => c.id === choiceId);
    if (!choice?.id) return null;
    const state = { ...G };
    delete state.activeIncident;
    const original = G.projects.find(p => p.id === a.projId && p.type === 'main');
    if (!original) return state;
    const p = { ...original, incidentLog: [...original.incidentLog] };
    state.projects = G.projects.map(job => job === original ? p : job);
    const next = resolveShopChoice(state, p, choice, () => a.roll);
    Object.assign(p.incidentLog.at(-1), { instanceId, eventId: a.id, choiceId, phase: p.phase,
      outcome: next ? next.id : 'resolved' });
    if (next) beginIncident(state, next.id, p.id);
    return state;
  }

  function resolveShopChoice(G, p, choice, rng = Math.random) {
    const { bugs = 0, setback = 0, energy = 0, trustLoss = 0 } = choice;
    const cost = choice.riskCost && rng() < 0.5 ? choice.riskCost : (choice.cost || 0);
    if (choice.wait) p.waitWeeks = choice.wait;
    G.money -= cost;
    p.reworkCost = (p.reworkCost || 0) + cost;
    p.bugs += bugs;
    p.progress = Math.max(0, p.progress - setback);
    G.trust = Math.max(0, G.trust - trustLoss);
    if (energy) G.staff.forEach(st => { st.energy = Math.max(0, st.energy - energy); });
    const incident = shopIncidents.find(item => item.choices.includes(choice));
    if (incident) {
      (p.incidentLog ||= []).push({ eventId:incident.id, week: p.elapsedWeeks, title: incident.title, action: choice.wait ? choice.label + "（" + choice.wait + "週停止）" : choice.label, cost });
    }
    if (choice.coat && rng() < 0.30) return getShopIncident(choice.next);
    return null;
  }

  function chooseWeighted(pool,rng) {
    let cursor = rng()*pool.reduce((n,x)=>n+(x.weight ?? 1),0);
    const choice=pool.find(x=>(cursor-=x.weight ?? 1)<0) || pool.at(-1);
    const {weight,...event}=choice;
    return event;
  }

  function pickContextualEvent(G, rng = Math.random) {
    const mainProjs = (G.projects || []).filter(p => p.type === 'main' && p.priority !== 'hold');
    const machiningProjs = mainProjs.filter(p => p.phase === 'machining');
    const layout = computeLayoutBonuses(G);
    const heatProjs = layout.hasHeatFurnace
      ? []
      : mainProjs.filter(p => (p.phase === 'machining' || p.phase === 'finishing') && p.treatmentId && p.treatmentId !== 'none');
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
    if (machiningProjs.length > 0 && rng() < layout.toolBreakMult) {
      pool.push({ id: 'tool_break', projId: machiningProjs[0].id }, { id: 'tool_break', projId: machiningProjs[0].id });
    }
    if (heatProjs.length > 0) {
      pool.push({ id: 'heat_crack', projId: heatProjs[0].id });
      if (!G.researched?.method_hot_rd) pool.push({ id: 'heat_crack', projId: heatProjs[0].id });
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

    for (const upgrade of officeUpgrades) {
      if (!G.office?.[upgrade.id]) pool.push({ id: upgrade.id });
    }
    for (const item of shopIncidents) {
      if (!item.when) continue; // Follow-up cards only open from the preceding choice.
      const target = mainProjs.find(p=>item.when(p) && !p.risks?.some(r=>r.id===item.id));
      if (target) pool.push({ id: item.id, projId: target.id, weight:item.weight ?? 1 });
    }
    const chosen = chooseWeighted(pool,rng);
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

    // In-house stamping production runs (occupies press capacity for steady weekly revenue!)
    G.stampingRuns = G.stampingRuns || [];
    const maxStampSlots = getMaxStampingSlots(G);
    if (maxStampSlots <= 0 && G.stampingRuns.length > 0) {
      G.stampingRuns = [];
      res.triggers.push('⚠ 自社プレス機がなくなったため量産受託を中止しました');
    }
    for (let i = G.stampingRuns.length - 1; i >= 0; i--) {
      const run = G.stampingRuns[i];
      G.money += run.perWeek;
      run.weeksLeft--;
      res.popups.push({ text: `量産+${run.perWeek}万`, color: '#0f766e', c: 1.5 + rng() * 2, r: 1.8 });
      // Slight press wear during mass production
      const pressItem = G.placed.find(pl => ['press', 'servo', 'tandem_press', 'giga_cast', 'smart_line'].includes(pl.type));
      if (pressItem) {
        const wearBase = G.researched?.tpm_kaizen ? 0.6 : 1.0;
        pressItem.cond = Math.max(10, Math.round((pressItem.cond ?? 100) - 0.8 * wearBase));
        pressItem.xp = (pressItem.xp || 0) + 1;
      }
      if (run.weeksLeft <= 0) {
        res.triggers.push(`🏭 量産受託完了：「${run.title}」(+${run.perWeek * run.totalWeeks}万)`);
        G.stampingRuns.splice(i, 1);
      }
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
      if (G.loan>0) {
        const pay=Math.min(G.loan,28);
        G.money-=pay; G.loan-=pay;
        if (!G.loan) res.triggers.push('運転資金の返済が完了しました');
      }
      if (G.bailoutDebt > 0) {
        const pay = Math.min(G.bailoutDebt, 25);
        G.money -= pay; G.bailoutDebt -= pay;
      }
      res.popups.push({ text: `固定費 -${total}万`, color: '#e02828', c: 2.2, r: 1.4 });
      const chiefBonus = G.staff.some(s => s.job === 'chief') ? 10 : 0;
      G.staff.forEach(s => { s.energy = Math.min(100, s.energy + 18 + chiefBonus + layout.energyBonus); });

      if (G.month === 4 && G.year >= 2) {
        const roll=Math.floor(rng()*TRENDS.length);
        const focus=G.year%4===3?'steel_up':G.year%4===0?'ev_boom':null;
        const t=TRENDS.find(t=>t.id===focus)||TRENDS[roll];
        remember(G,'会社',market(G).name+' ／ '+t.name+' '+t.desc);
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
          if (p.serviceOrderId) settleService(G,p.serviceOrderId,res);
          else {
            G.money += p.pay; G.rp += p.rp; G.trust += 2;
            res.completedSpots.push(p);
          }
          G.staff.forEach(s => { if (s.assignedProjId === p.id) s.assignedProjId = null; });
          G.projects = G.projects.filter(x => x.id !== p.id);
          if (G.activeProjId === p.id) G.activeProjId = G.projects[0]?.id ?? null;
        }
        return;
      }

      // Main project: deadline always advances (even when held!)
      const assigned = projStaffMap.get(p.id) || [];
      recordWorkWeek(p, assigned);
      p.elapsedWeeks = (p.elapsedWeeks || 0) + 1;
      if (p.waitWeeks > 0) {
        p.waitWeeks--;
        if (p.priority !== 'hold') p.laborCostAcc += Math.max(4, Math.round(weeklyFixedShare / activeCount));
        if (!p.waitWeeks) res.triggers.push('外注の残りが到着！ ' + p.title);
        return;
      }
      if (p.priority === 'hold') return;

      p.laborCostAcc = (p.laborCostAcc || 0) + Math.max(4, Math.round(weeklyFixedShare / activeCount));
      if (assigned.length === 0) return;

      const pol = getPolicy(p.policyId), oem = getOem(p.oemId), cMeta = comboMeta(p.comboRank);
      if (reviewRisks(G,p,res,rng)) return;
      const isUrgent = p.isRush || (p.deadlineWeeks - p.elapsedWeeks <= 2);

      if (p.phase !== 'tryout') {
        const part = getPart(p.partId);
        const equipFit = evaluatePartEquipFit(G, p.partId);
        const nightMult = (p.phase === 'machining' && G.researched?.night_unmanned) ? 1.18 : 1.0;
        const baseSpd = baseProgressSpeed(assigned.length, layout, pol, p.machEff || 1.0, nightMult, equipFit, part);
        let spd = baseSpd;
        if (hasChief) spd *= 1.1;
        if (isUrgent && assigned.some(s => staffHasTrait(s, 'firefighter'))) spd *= 1.22;

        // Machine XP gain & accuracy condition wear for active phase facilities
        const activeFacs = G.placed.filter(pl => {
          const f = getFacility(pl.type);
          return f.phase === p.phase || (f.capMap && f.capMap[p.phase]);
        });
        const tpmMult = G.researched?.tpm_kaizen ? 0.6 : 1.0;
        const oemWear = 0.8 + (oem.tier - 1) * 0.25;
        activeFacs.forEach(pl => {
          pl.xp = (pl.xp || 0) + 1;
          const epoxyMult = itemOnFloor(G, pl, 'epoxy') ? 0.75 : 1.0;
          let adWear = 1.0;
          (pl.addons || []).forEach(aid => { const ad = getAddon(aid); if (ad?.wearMult) adWear *= ad.wearMult; });
          const wear = Math.max(0.3, 1.35 * oemWear * tpmMult * epoxyMult * adWear);
          pl.cond = Math.max(10, Math.round(((pl.cond ?? 100) - wear) * 10) / 10);
        });

        // Veteran x Rookie OJT pairing detection
        const staffSum = (st) => (st.des || 0) + (st.mac || 0) + (st.fin || 0) + (st.adj || 0);
        const mentor = assigned.find(st => (st.jobLv?.[st.job] || 1) >= 3 || (st.certLv || 0) >= 1);
        const mentorSum = mentor ? staffSum(mentor) : 0;

        assigned.forEach(s => {
          const traits = getStaffTraits(s);
          const isLead = s.id === p.leadId;
          const leadMult = isLead ? p.leadMult : 0.78;
          const energyMult = 0.6 + (s.energy / 100) * 0.5;
          const jobMult = s.job === 'micron' ? 1.45 : 1.0;
          const certMult = getCertLevel(s.certLv).outputMult || 1.0;
          const traitMult = traits.reduce((m, tr) => m * ((tr.phase && tr.phase === p.phase) ? tr.gainMult : 1.0), 1.0);
          const isOjtRookie = mentor && mentor.id !== s.id && (mentorSum - staffSum(s) >= 15);
          const ojtMult = isOjtRookie ? 1.15 : 1.0;
          const rnd = 0.85 + rng() * 0.3;

          let baseVal = s.des + layout.desBonus, targetKey = 'prec', col = '#1a56b0', trainStat = 'des';
          if (p.phase === 'design') {
            baseVal = s.des + layout.desBonus;
            targetKey = rng() < 0.55 ? 'prec' : 'form';
            col = targetKey === 'prec' ? '#1a56b0' : '#7a3ec8';
            trainStat = 'des';
          } else if (p.phase === 'machining') {
            baseVal = s.mac + layout.macBonus;
            targetKey = rng() < 0.55 ? 'prod' : 'prec';
            col = targetKey === 'prod' ? '#d47c00' : '#1a56b0';
            trainStat = 'mac';
            res.sparks.push({ c: s.c, r: s.r, count: 4 });
          } else {
            baseVal = s.fin + layout.finBonus;
            targetKey = rng() < 0.55 ? 'dura' : 'form';
            col = targetKey === 'dura' ? '#1e8a42' : '#7a3ec8';
            trainStat = 'fin';
          }

          if (isOjtRookie && rng() < 0.35) {
            s[trainStat] = (s[trainStat] || 10) + 1;
            res.popups.push({ text: '📚OJT+1', color: '#0f766e', c: s.c - 0.2, r: s.r + 0.1 });
          }

          const trt = getTreatment(p.treatmentId);
          const trtGainMult = targetKey === 'dura' ? trt.duraMult : (targetKey === 'form' ? trt.formMult : 1.0);
          const gain = Math.max(1, Math.round((baseVal / 9.2) * cMeta.mult * layout.synMult * pol.qual * leadMult * energyMult * jobMult * certMult * traitMult * ojtMult * equipFit.qualMult * rnd * trtGainMult));
          p.stats[targetKey] += gain;
          const ecoMult = traits.reduce((m, tr) => m * (tr.energyCostMult || 1.0), 1.0);
          const eCost = Math.max(1, Math.round(3 * ecoMult));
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
        const traitBugMult = assigned.some(s => staffHasTrait(s, 'stethoscope')) ? 0.75 : 1.0;
        const trt = getTreatment(p.treatmentId);
        let outerBugMult = 1.0;
        if (part.category === 'outer') {
          if (G.researched?.outer_surface_rd) outerBugMult *= 0.75;
          if (assigned.some(s => (s.fin || 0) >= 40) || layout.counts.spotting_press) outerBugMult *= 0.85;
        }
        const bugProb = (oem.bugRate * trt.bugMult * traitBugMult * layout.addonBugMult * equipFit.bugMult * outerBugMult) / (1 + totalAdj / 110);
        if (rng() < bugProb) {
          p.bugs++;
          const bugPool = (PART_BUG_POOLS && PART_BUG_POOLS[part.category]) || BUG_NAMES;
          const bName = bugPool[Math.floor(rng() * bugPool.length)];
          res.popups.push({ text: `👾${bName}!`, color: '#e02828', c: 2.8, r: 2.2 });
          const bugLabel = bName.endsWith('発生') ? bName : `${bName}発生`;
          res.triggers.push(`⚠ ${p.title}：${bugLabel}（残${p.bugs}件）`);
        }

        // Advance progress after current-phase work & bug check so phase transition (and spottingBugCut at 100%) stays clean
        advanceProjectProgress(G, p, spd);

        if (!p.challengeDone && p.progress >= 55 && p.progress <= 78 && rng() < 0.16) {
          p.challengeDone = true;
          res.events.push({ type: 'challenge', projId: p.id });
        }
      } else {
        // Tryout & Maturation (玉成) phase
        const m = ensureMaturation(G, p);
        const assignedNow = projStaffMap.get(p.id) || [];
        m.matWeeks = (m.matWeeks || 0) + 1;
        m.slotsUsed = 0;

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

        if (m.busyWeeks > 0) {
          m.busyWeeks--;
          if (m.busyWeeks === 0) {
            const pend = m.pendingEffect;
            const prevLbl = m.busyLabel;
            m.busyLabel = '';
            m.pendingEffect = null;
            if (pend) {
              const effRes = applyMaturationEffect(G, p, pend, rng);
              res.popups.push({ text: `玉成+${effRes.gainApplied}%`, color: '#0f766e', c: 2.5, r: 1.8 });
              res.triggers.push(`📐 ${p.title}：${prevLbl}完了（製品精度 ${m.acc}% / 要求 ${m.effReqAcc}%）`);
              if (effRes.sideEffect) res.triggers.push(`⚠ ${effRes.sideEffect}`);
              if (m.mode !== 'auto' && !(p.bugs <= 0 && m.acc >= m.effReqAcc)) {
                res.events.push({ type: 'maturation', projId: p.id });
              }
            }
          }
        } else if (m.acc < m.effReqAcc) {
          // 現場スタッフによる週次当たり出し（追加キャッシュ0万）
          const tp = getWeeklyTryThroughput(G);
          const avgSkill = assignedNow.length
            ? assignedNow.reduce((s, st) => s + (st.fin || 12) + (st.adj || 12), 0) / assignedNow.length
            : 24;
          const lMult = (p.leadId && assignedNow.some(s => s.id === p.leadId)) ? (p.leadMult || 1.0) : 1.0;
          const gap = m.effReqAcc - m.acc;
          const tries = Math.min(tp, gap > 10 ? tp : Math.max(1, Math.ceil(gap / 6)));
          const baseGain = Math.max(4, Math.round((5 + avgSkill / 12) * lMult * (0.7 + tp * 0.3)));
          let applied = 0;
          for (let i = 0; i < tries && m.acc < m.effReqAcc; i++) {
            const stepGain = Math.max(2, Math.round(baseGain / tries) + (i === 0 ? 1 : 0));
            const r = boostMaturationItems(m, stepGain, 2, false);
            applied += r;
            m.tryCount++;
          }
          // おまかせモードかつ ★2以上で大きく足りない場合は軽微調整を1回自動実行
          if (m.mode === 'auto' && (getPart(p.partId).stars || 1) >= 2 && m.effReqAcc - m.acc >= 12 && G.money - 5 >= getFactory(G).creditLimit) {
            const rAuto = applyMaturationMethod(G, p.id, 'hand_spot', rng, { fromAuto: true });
            if (rAuto.ok) applied += rAuto.gainApplied || 0;
          }
          if (applied > 0) {
            res.popups.push({ text: `精度${m.acc}%`, color: '#1a56b0', c: 2.5, r: 1.7 });
          }
        }

        if (p.bugs <= 0 && m.busyWeeks === 0 && m.acc >= m.effReqAcc) {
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

    tickOperations(G,res);
    const doneMissions = checkMissions(G);
    res.doneMissions = doneMissions;
    return res;
  }

  // Post-delivery cash flows never change the original audit or GP score.
  const vendors = [
    {name:'町工精機', rate:1, risk:15},
    {name:'立会加工所', rate:1.25, risk:3},
    {name:'共同加工便', rate:0.85, risk:30}
  ];
  // A buyer is identified by the employer and posting at the time of the order.
  // Corporate rank stays with the OEM even after the buyer leaves.
  const buyerNames = ['西野','森','林','三宅','藤井','原田','安田','大橋','関','矢野','村瀬','水野'];
  function buyer(G,id,week=weekIndex(G)) {
    const term=Math.floor(week/96), office=getOem(id).tier-1;
    const key=id+'-'+term, person=G.contacts[key];
    const profile=[
      {want:'価格重視',pay:0.92,weeks:3},
      {want:'短納期',pay:1.12,weeks:-2},
      {want:'早期立上げ',pay:1.06,weeks:-1}
    ][(term+office+1)%3];
    const name=buyerNames[(term*5+office)%buyerNames.length];
    return {...profile,key,name,until:(term+1)*96,score:person?.score||0,
      role:person?.promoted?'購買課長':'購買担当',pay:profile.pay+(person?.promoted?0.05:0)};
  }
  function recordBuyer(G,h) {
    const q=h.quoteAtOrder;
    if (!q?.buyerKey) return;
    const b=buyer(G,h.oemId,q.orderWeek);
    const c=G.contacts[b.key] ||= {key:b.key,name:b.name,origin:h.oemId,until:b.until,
      score:0,orders:0,onTime:0};
    c.orders++;
    const before=c.score;
    // Use the buyer at order time, even when the contact has since rotated.
    const expedited = q.negotiatedBy && b.weeks < 0;
    const change = h.delayed ? -1 : expedited ? 2 : 1;
    c.score=Math.max(0,Math.min(5,c.score+change));
    if (!h.delayed) {
      c.onTime++;
      c.source=h.dieId;
    }
    let note=b.name+'氏の信頼 '+before+' → '+c.score+' / 5';
    if (expedited && !h.delayed) note+=' ／ 短納期達成';
    if (c.score>=2 && !c.promoted && weekIndex(G)<c.until) {
      c.promoted=true;
      note+=' ／ 購買課長に昇進！ 交渉時の単価補正＋5ポイント';
      remember(G,'顧客',getOem(c.origin).makerName+'の'+c.name+'氏が購買課長に昇進');
    }
    h.buyerNote=note;
  }
  function tickBuyers(G,res) {
    const now=weekIndex(G);
    if (G.referral && now>=G.referral.expires) answerReferral(G,G.referral.key,'expire');
    for (const c of Object.values(G.contacts)) {
      if (c.outcome || now<c.until) continue;
      if (!c.moved) {
        c.moved=true;
        const message=getOem(c.origin).makerName+'の'+c.name+'氏が社内異動。後任は'+buyer(G,c.origin,c.until).name+'氏';
        remember(G,'顧客',message);
        res.triggers.push(message);
      }
      if (now<c.until+12 || c.score<2 || !c.source) continue;
      if (!c.destination) {
        const candidates=OEMS.filter(o=>o.id!==c.origin && o.year<=G.year);
        const dest=candidates.find(o=>G.unlockedOems[o.id]) || candidates[0];
        if (!dest) continue;
        c.destination=dest.id;
        const message=c.name+'氏が'+dest.makerName+'に転職'+(G.unlockedOems[dest.id]?'':'。認定取得で紹介案件の候補に');
        remember(G,'顧客',message);
        res.triggers.push(message);
      }
      if (G.referral || !G.unlockedOems[c.destination] || now<(G.nextReferralWeek||0)) continue;
      const source=G.history.find(h=>h.dieId===c.source);
      if (!source || !G.unlockedParts[source.partId] || !G.unlockedMethods[source.methodId]) continue;
      const draft={oemId:c.destination,methodId:source.methodId,partId:source.partId,
        policyId:'normal',treatmentId:'none',dirs:{...source.quoteAtOrder.dirs}};
      const q=previewNewProjectQuote(G,draft);
      const pay=Math.round(q.baseContractPay*1.15);
      G.referral={key:c.key,source:c.source,draft,expires:now+12,terms:{baseContractPay:pay,premium:trendPremium(G,draft.partId),marketPct:market(G).percent,
        upfrontPay:Math.round(pay*0.25),materialCost:q.materialCost,deadlineWeeks:q.deadlineWeeks}};
      const msg=c.name+'氏から転職先の指名案件。'+c.source+'の実績で単価＋15%';
      remember(G,'顧客',msg);
      res.triggers.push(msg);
    }
  }
  function referralQuote(G) {
    const a=G.referral;
    if (!a) return null;
    const result=startMainProject(G,a.draft,{...a.terms,previewOnly:true,ignoreFunds:true});
    const cash=G.money+a.terms.upfrontPay-a.terms.materialCost;
    const reason=!G.unlockedOems[a.draft.oemId]?'認定が必要':!result.ok?result.reason:
      cash<getFactory(G).creditLimit?'与信限度額を超えます':'';
    return {cash,reason,forecast:result.forecast};
  }
  function answerReferral(G,key,choice) {
    const a=G.referral;
    if (!a || a.key!==key || (weekIndex(G)>=a.expires)!==(choice==='expire')) return false;
    const c=G.contacts[key];
    if (choice==='accept') {
      if (referralQuote(G).reason) return false;
      const result=startMainProject(G,a.draft,a.terms);
      if (!result.ok) return false;
      const p=result.project;
      p.title='【指名】'+p.title;
      p.quoteAtOrder.referredBy=c.name;
      p.quoteAtOrder.sourceDie=a.source;
      c.orderId=p.dieId;
    } else if (!['decline','expire'].includes(choice)) return false;
    c.outcome=choice;
    remember(G,'顧客',c.name+'氏の指名案件を'+(choice==='accept'?'受注 '+c.orderId:choice==='decline'?'辞退':'期限満了で終了'));
    G.referral=null;
    G.nextReferralWeek=weekIndex(G)+8;
    return true;
  }
  function checkContacts(G) {
    if (!G.contacts || typeof G.contacts!=='object' || Array.isArray(G.contacts)) throw new Error('Invalid contacts');
    for (const [key,c] of Object.entries(G.contacts)) {
      if (!OEMS.some(o=>o.id===c.origin) || !Number.isSafeInteger(c.until) || c.until<96 ||
          buyer(G,c.origin,c.until-1).key!==key || key!==c.key || !Number.isInteger(c.score) ||
          c.score<0 || c.score>5 || (c.destination && !OEMS.some(o=>o.id===c.destination && o.id!==c.origin)))
        throw new Error('Invalid buyer');
    }
    const a=G.referral;
    if (!a) return;
    const c=G.contacts[a.key],h=G.history.find(x=>x.dieId===a.source);
    if ((a.terms.premium!=null && (!Number.isFinite(a.terms.premium) || a.terms.premium<=0)) ||
        !c || c.outcome || c.destination!==a.draft.oemId || !G.unlockedOems[c.destination] ||
        !h || h.oemId!==c.origin || h.partId!==a.draft.partId || h.methodId!==a.draft.methodId ||
        ![a.expires,a.terms.baseContractPay,a.terms.upfrontPay,a.terms.deadlineWeeks,a.terms.materialCost]
          .every(n=>Number.isSafeInteger(n)&&n>=0) || a.terms.upfrontPay!==Math.round(a.terms.baseContractPay*0.25))
      throw new Error('Invalid referral');
  }
  function variance(h) {
    const q = h.quoteAtOrder;
    if (!q) return [];
    return [['売上',h.revenue-q.revenue],['材料費',q.material-h.materialCost],
      ['外注・追加費',q.extra-h.extraCost],['労務費',q.labor-h.laborCostAcc],
      ['手戻り費',q.rework-h.reworkCost]].sort((a,b)=>a[1]-b[1]);
  }
  function previousDie(G,d) {
    return G.history.find(h=>h.dieId && h.oemId===d.oemId && h.methodId===d.methodId && h.partId===d.partId);
  }
  function workedOn(h,id) {
    return Object.values(h.phaseLeads || {}).some(l=>l.staffId===id) ||
      Object.values(h.workByPhase || {}).some(w=>w.byStaff[id]);
  }
  function knows(G,h,s) {
    return workedOn(h,s.id) || G.handoffs.some(a=>a.to===s.id && a.dies.includes(h.dieId));
  }
  // Personnel records use stable staff IDs, including after someone returns.
  function remember(G,category,text,ids=[]) {
    G.journal.push({week:weekIndex(G),category,text,ids});
  }
  function career(G,s) {
    const count=G.history.filter(h=>h.dieId && workedOn(h,s.id)).length;
    const elapsed=Number.isInteger(s.joinedWeek)?weekIndex(G)-s.joinedWeek:null;
    const age=Number.isInteger(s.birthWeek)?Math.floor((weekIndex(G)-s.birthWeek)/48):null;
    const rank=s.rank||0;
    const needed=[3,10][rank];
    return {count,age,elapsed,title:['社員','主任','工長'][rank],next:['主任','工長'][rank],
      needed,eligible:count>=needed && (rank===0 || G.handoffs.some(a=>a.from===s.id))};
  }
  function canTeach(G,s,target) {
    return s!==target && G.history.some(h=>h.dieId && knows(G,h,s) &&
      (!knows(G,h,target) || !G.handoffs.some(a=>a.from===s.id && a.to===target.id)));
  }
  function partner(G,dieId) {
    const h=G.history.find(h=>h.dieId===dieId);
    return h && (G.retirees.find(r=>r.decision==='acquire') ||
      G.retirees.find(r=>r.independent && !r.closed && knows(G,h,r)));
  }
  function partnerCost(terms,shop) {
    return terms.outside-(shop.decision==='acquire'?45:20);
  }
  function rehireReason(G,r) {
    if (!r.profile) return '能力記録なし';
    if (G.staff.length>=getFactory(G).maxStaff) return '社員枠が満員';
    if (G.money<80) return '資金不足';
    return '';
  }
  function alumni(G,action,id) {
    const r=G.retirees.find(a=>a.id===id);
    if (!r?.profile || G.staff.some(s=>s.id===id)) return false;
    const call=r.independent && r.called && !r.decision;
    if (action==='rehire' && (!r.independent || call) && !rehireReason(G,r)) {
      const {c,r:row}=findFreeFloorTile(G,1,2);
      G.money-=80;
      G.staff.push({...r.profile,leadRun:null,leadStyle:HIRE_POOL.find(h=>h.name===r.profile.name)?.leadStyle || 'normal',joinedWeek:weekIndex(G),assignedProjId:null,c,r:row,tc:c,tr:row,
        energy:100,fire:0,workT:0,bubble:'ただいま！',bubbleT:2});
      G.retirees=G.retirees.filter(a=>a!==r);
      remember(G,'人材',r.name+'を再雇用（−80万）',[id]);
    } else if (call && action==='support' && G.money>=120) {
      G.money-=120;
      r.decision='support';
      G.trust+=8;
      remember(G,'人材',r.name+'の工場に加工を発注（−120万・信頼＋8）',[id]);
    } else if (call && action==='acquire' && G.money>=500) {
      G.money-=500;
      r.decision='acquire';
      remember(G,'会社',r.name+'の事業を取得（−500万）。修理の協力先に加わった',[id]);
    } else if (call && action==='pass') {
      r.decision='pass'; r.closed=true;
      remember(G,'人材',r.name+'の工場が廃業。今後の外注を終了',[id]);
    } else return false;
    return true;
  }
  function chronicle(G) {
    const events=[...G.journal];
    for (const h of G.history) {
      if (!Number.isInteger(h.deliveredWeek)) continue;
      const ids=Object.values(h.phaseLeads||{}).map(a=>a.staffId);
      for (const w of Object.values(h.workByPhase||{})) ids.push(...Object.keys(w.byStaff).map(Number));
      events.push({week:h.deliveredWeek,category:'納品',ids,text:h.dieId+' '+h.title+' ／ 粗利 '+(h.profit>=0?'+':'')+h.profit+'万'});
    }
    return events.sort((a,b)=>b.week-a.week);
  }
  function personnel(G,action,id,to) {
    const s = G.staff.find(x=>x.id===id);
    if (!s) return false;
    if (G.successor?.id===id && ['independent','notice'].includes(action)) return false;
    if (action==='promote') {
      const profile=career(G,s);
      if (!profile.eligible) return false;
      s.rank=(s.rank||0)+1;
      s.sal+=3;
      for (const stat of ['des','mac','fin','adj']) s[stat]+=3;
      remember(G,'人材',s.name+'が'+profile.next+'に昇進（月給＋3万）',[id]);
    } else if ((action==='notice' || (action==='independent' && s.rank>=1)) && !G.departure && G.staff.length>1) {
      G.departure = {id,week:weekIndex(G)+12,independent:action==='independent'};
    } else if (action==='retain' && G.departure?.id===id) {
      G.departure = null;
    } else if (action==='mentor' && G.rp>=8 && id!==to && G.staff.some(x=>x.id===to)) {
      const target = G.staff.find(x=>x.id===to);
      const dies = G.history.filter(h=>h.dieId && knows(G,h,s) && !knows(G,h,target)).map(h=>h.dieId);
      if (!canTeach(G,s,target)) return false;
      const first=!G.handoffs.some(a=>a.from===id && a.to===to);
      if (first) target.adj+=2;
      remember(G,'人材',s.name+'が'+target.name+'を指導（'+dies.length+'型を継承'+(first?'・調整＋2':'')+'）',[id,to]);
      G.rp-=8;
      G.handoffs.push({from:id,to,dies,week:weekIndex(G)});
    } else if (action==='owner' && Object.values(G.office).some(Boolean)) {
      G.ownerId=id;
    } else if (action==='manual' && G.ownerId===id && !G.manual && G.rp>=15) {
      G.rp-=15;
      G.manual=true;
    } else return false;
    return true;
  }
  function contracted(G,id) {
    return [...G.royalties,...G.stampingRuns].some(r=>r.dieId===id && r.weeksLeft>0);
  }
  function serviceTerms(G,h) {
    const familiar = G.staff.some(s=>knows(G,h,s));
    const stored = G.dies[h.dieId].state==='stored';
    const mod = h.reworkCost>=100;
    const highQual = !stored && (getPart(h.partId).stars || 1) >= 3 && h.maturation?.matQuality === 'high';
    if (highQual) {
      return {kind:'設変・増産改修', pay:260, cost:95, outside:165,
        weeks:3-(familiar || G.manual?1:0), basis:familiar?'完全玉成・経験者あり':G.manual?'標準書あり':'記録の読解が必要'};
    }
    return {kind:stored?'補給品製作':mod?'再改修':'修理', pay:stored?185:mod?240:155,
      cost:stored?90:mod?105:65, outside:stored?135:mod?175:115,
      weeks:(mod?4:3)-(familiar || G.manual?1:0), basis:familiar?'経験者・後任あり':G.manual?'標準書あり':'記録の読解が必要'};
  }
  function closeOrder(G,o,state) {
    o.state=state;
    o.settledWeek=weekIndex(G);
    G.dies[o.dieId].lastServiceWeek=o.settledWeek;
  }
  // Run the same scheduler twice on disposable jobs. Never reserve people in a preview.
  function previewService(G,o) {
    function allocation(extra) {
      const projects=G.projects.map(p=>({...p}));
      if (extra) projects.push({id:G.nextProjId,type:'spot',weeksLeft:o.terms.weeks,priority:'normal'});
      return resolveWeeklyAssignments({...G,projects}).projStaffMap;
    }
    const current=allocation(false), proposed=allocation(true);
    const staff=proposed.get(G.nextProjId) || [];
    const affected=[];
    for (const p of G.projects) {
      const before=current.get(p.id)?.length || 0, after=proposed.get(p.id)?.length || 0;
      if (after<before) affected.push({name:p.title||p.name,before,after,
        left:p.type==='main'?p.deadlineWeeks-p.elapsedWeeks:null});
    }
    return {staff:staff.length,affected};
  }
  function serviceBalance(G,dieId) {
    return G.serviceOrders.reduce((total,o)=>o.state==='settled' && (!dieId || o.dieId===dieId)
      ? total+o.terms.pay-o.cost : total,0);
  }
  function answerService(G,id,mode,rng=Math.random) {
    const o=G.serviceOrders.find(x=>x.id===id && x.state==='offered');
    if (!o || weekIndex(G)>=o.expiresWeek || contracted(G,o.dieId)) return false;
    const die=G.dies[o.dieId];
    if (!['active','stored'].includes(die.state)) return false;
    if (mode==='decline') { closeOrder(G,o,'declined'); return true; }
    const t=o.terms, internal=mode==='internal';
    const shop=mode==='partner' && partner(G,o.dieId);
    if (internal ? !canAcceptProject(G,false) : mode!=='external' && !shop) return false;
    const cost=internal?t.cost:shop?partnerCost(t,shop):t.outside;
    if (G.money-cost<getFactory(G).creditLimit) return false;
    G.money-=cost;
    if (shop) {
      o.partnerName=shop.name;
      mode='external';
      remember(G,'会社',o.dieId+'の'+t.kind+'を'+shop.name+'の加工所に依頼',[shop.id]);
    }
    Object.assign(o,{mode,cost,prior:die.state,state:'accepted',acceptedWeek:weekIndex(G)});
    die.state='repair';
    if (internal) {
      const p=normalizeProject({id:G.nextProjId++,type:'spot',name:t.kind+' '+o.dieId,
        serviceOrderId:id,weeksLeft:t.weeks,pay:t.pay,rp:0});
      G.projects.push(p);
      if (!G.activeProjId) G.activeProjId=p.id;
    } else o.weeksLeft=shop?2:rng()<0.2?4:2;
    return true;
  }
  function settleService(G,id,res) {
    const o=G.serviceOrders.find(x=>x.id===id && x.state==='accepted');
    if (!o || G.dies[o.dieId].state!=='repair') return;
    closeOrder(G,o,'settled');
    G.dies[o.dieId].state=o.prior;
    G.money+=o.terms.pay;
    res.triggers.push(o.dieId+' '+o.terms.kind+'完了 ＋'+o.terms.pay+'万');
  }
  const routes={
    store:{name:'保管',cost:20}, scrap:{name:'廃型',cost:0},
    local:{name:'現地委託',cost:90,risk:35}, visit:{name:'防錆梱包＋出張',cost:145,risk:5}
  };
  function moveDie(G,id,route,rng=Math.random) {
    const d=G.dies[id], plan=routes[route];
    if (!Object.hasOwn(routes,route) || !['active','stored'].includes(d?.state) ||
        contracted(G,id) || G.money-plan.cost<getFactory(G).creditLimit ||
        (plan.risk && G.transfer) || (route==='store' && d.state==='stored')) return false;
    const offer=G.serviceOrders.find(o=>o.dieId===id && o.state==='offered');
    if (offer) closeOrder(G,offer,'expired');
    G.money-=plan.cost;
    if (plan.risk) {
      d.state='shipping';
      G.transfer={dieId:id,route,cost:plan.cost,started:weekIndex(G),rust:rng()*100<plan.risk};
    } else if (route==='store') {
      d.state='stored';
      d.storageCost=plan.cost;
    } else d.state='scrapped';
    return true;
  }
  function tickOperations(G,res) {
    const now=weekIndex(G);
    tickBuyers(G,res);
    tickVendors(G,res);
    if (G.departure && now>=G.departure.week) {
      const s=G.staff.find(x=>x.id===G.departure.id);
      if (s && G.staff.length>1) {
        const independent=!!G.departure.independent;
        G.retirees.push({id:s.id,name:s.name,week:now,independent,profile:{...s,jobLv:{...s.jobLv}}});
        remember(G,'人材',s.name+(independent?'が独立して加工所を開業':'が退職'),[s.id]);
        G.staff=G.staff.filter(x=>x!==s);
        for (const p of G.projects) {
          if (p.leadId===s.id) { p.leadId=null; p.leadMult=1; }
          if (p.assignedStaffIds) p.assignedStaffIds=p.assignedStaffIds.filter(id=>id!==s.id);
        }
        res.triggers.push(s.name+(independent?'が独立しました':'が退職しました'));
        if (s.id===G.ownerId) {
          G.ownerId=null;
          if (!G.manual) G.supportUntil=now+8;
        }
      }
      G.departure=null;
    }
    for (const r of G.retirees) {
      if (r.independent && !r.called && now-r.week>=8*48) {
        r.called=true;
        remember(G,'人材',r.name+'から経営相談の電話が届いた',[r.id]);
        res.triggers.push(r.name+'から経営相談です。社員画面で回答できます');
      }
    }
    const t=G.transfer;
    if (t && t.finished==null && now-t.started>=4) {
      t.finished=now;
      t.paid=t.rust?110:260;
      G.money+=t.paid;
      remember(G,'会社',t.dieId+' 海外移管完了（入金＋'+t.paid+'万）');
      G.dies[t.dieId].state='transferred';
      res.triggers.push(t.dieId+' 海外移管完了 '+(t.rust?'錆取り後に再トライ ':'現地トライ成功 ')+'＋'+t.paid+'万');
    }
    for (const o of G.serviceOrders) {
      if (o.state==='offered' && now>=o.expiresWeek) closeOrder(G,o,'expired');
      if (o.state==='accepted' && o.mode==='external' && --o.weeksLeft<=0) settleService(G,o.id,res);
    }
    // Saves keep the normal 12-week deadline. Apply the current cycle at evaluation
    // time so the extra work starts and stops with the fiscal year.
    const {serviceGap, repeatGap}=market(G);
    if (G.serviceOrders.some(o=>o.state==='offered') ||
        now < (G.nextRequestWeek || 0) - 12 + serviceGap) return;
    const h=G.history.find(h=>{
      const d=G.dies[h.dieId];
      return d && ['active','stored'].includes(d.state) && now-h.deliveredWeek>=12 &&
        (d.lastServiceWeek==null || now-d.lastServiceWeek>=repeatGap) && !contracted(G,h.dieId);
    });
    if (h) {
      G.serviceOrders.push({id:G.serviceOrders.length+1,dieId:h.dieId,state:'offered',
        terms:serviceTerms(G,h),expiresWeek:now+4});
      G.nextRequestWeek=now+12;
      res.triggers.push(h.dieId+'の依頼が届きました。回答は4週以内です');
    }
  }

  // Quality records are shared across customers, but only for matching methods and parts.
  const checks = {
    quote_crash:'見積台帳を毎日複製し、月初に復元を確認',
    mystery_factor:'係数の根拠と改訂者を残し、実績原価と照合',
    pierce_break:'特注パンチの交換基準と予備品を確認',
    wrong_part_no:'図面と発注品番を末尾まで二人で照合',
    wrong_destination:'出荷前に工場名・住所・荷受人を復唱',
    trial_stock:'試打ごとの使用枚数と検査用の取り置きを記録',
    draw_split:'割れ位置と材料流入量を記録し、処理前後の寸法を測定',
    product_rust:'防錆処置と屋内の専用棚を確認',
    casting_rust:'鋳物の防錆日と保管期限を表示',
    prototype_warp:'専用受け台の支持点を確認し、積み重ねを禁止',
    mat_drift:'玉成前後の測定値と見込み補正量を台帳に標準記録'
  };
  function qualityKey(p,id) { return [p.methodId,p.partId,id].join(':'); }
  function lessons(G,p=null) {
    const seen=new Set(), list=[];
    for (const h of G.history) {
      if (!h.dieId || (p && (h.methodId!==p.methodId || h.partId!==p.partId))) continue;
      for (const e of h.incidentLog||[]) {
        const id=e.eventId || shopIncidents.find(item=>item.title===e.title)?.id;
        const key=qualityKey(h,id);
        if (!Object.hasOwn(checks,id) || seen.has(key)) continue;
        seen.add(key);
        list.push({key,id,dieId:h.dieId,title:e.title,action:e.action,cost:e.cost,
          check:checks[id],report:G.reports[key]});
      }
    }
    return list;
  }
  function writeReport(G,key) {
    const item=lessons(G).find(x=>x.key===key);
    if (!item || item.report || G.rp<6) return false;
    G.rp-=6;
    G.reports[key]={dieId:item.dieId,week:weekIndex(G),uses:0};
    remember(G,'会社',item.dieId+' 対策書を標準化 ／ '+item.check);
    return true;
  }
  function reviewRisks(G,p,res,rng) {
    for (const risk of p.risks) {
      if (risk.checked || !getShopIncident(risk.id)?.when?.(p)) continue;
      risk.checked=true;
      const report=G.reports[qualityKey(p,risk.id)];
      if (report) {
        report.uses++;
        risk.prevented=true;
        res.triggers.push(p.dieId+' 対策書で再発防止 ／ '+checks[risk.id]);
      } else if (rng()<0.35) {
        risk.repeated=true;
        res.events.push({type:'random',event:{id:risk.id,projId:p.id}});
        return true;
      }
    }
    return false;
  }
  function designReuse(G,d) {
    const prefix=d.methodId+':'+d.partId+':';
    return Object.keys(G.reports).some(key=>key.startsWith(prefix))?5:0;
  }
  function vendorInfo(G,i) {
    const v=vendors[i], stats=G.vendorStats[i]||{};
    const state=stats.state||'normal';
    const factor={normal:1,raised:1.15,crisis:1.15,backed:1,owned:0.75,closed:1}[state];
    return {...v,state,rate:Math.round(v.rate*factor*100)/100,
      risk:state==='owned'?0:state==='backed'?Math.floor(v.risk/2):v.risk,
      remaining:stats.until-weekIndex(G)};
  }
  function vendorChange(G,i,state,text,res) {
    G.vendorStats[i].state=state;
    const msg=vendors[i].name+' '+text;
    remember(G,'会社',msg);
    if (res) res.triggers.push(msg);
    return msg;
  }
  function updateVendor(G,i) {
    const a=G.vendorStats[i];
    if (a.orders>=5 && (!a.state || a.state==='raised')) {
      a.until=weekIndex(G)+24;
      return vendorChange(G,i,'crisis','後継者不足で資金難。24週以内に支援を検討してください');
    }
    if (a.orders>=3 && !a.state)
      return vendorChange(G,i,'raised','次の発注から加工単価を15%値上げ');
    return '';
  }
  function manageVendor(G,i,choice) {
    if (!Number.isInteger(i) || !vendors[i]) return false;
    const state=vendorInfo(G,i).state;
    if (state!=='crisis' && !(state==='closed' && choice==='buy')) return false;
    const cost=choice==='support'?120:choice==='buy'?(state==='closed'?500:380):null;
    if (!cost || G.money<cost) return false;
    G.money-=cost;
    if (choice==='buy') vendorChange(G,i,'owned','事業買収・自社傘下で操業（−'+cost+'万）');
    else vendorChange(G,i,'backed','後継者育成を支援（−120万）');
    return true;
  }
  function tickVendors(G,res) {
    vendors.forEach((v,i)=>{
      const a=G.vendorStats[i];
      if (a?.state==='crisis' && weekIndex(G)>=a.until) {
        vendorChange(G,i,'closed','資金繰りが続かず倒産。新規発注停止',res);
        if (G.vendorIndex===i) {
          const next=vendors.findIndex((_,k)=>vendorInfo(G,k).state!=='closed');
          if (next>=0) G.vendorIndex=next;
        }
      }
    });
  }

  // The business cycle changes new normal contracts. Trend premiums are fixed at order.
  const cycle=[
    {name:'平常',percent:0}, {name:'設備投資ブーム',percent:8},
    {name:'自動車不況',percent:-10}, {name:'生産回復',percent:4}
  ];
  function market(G) {
    const year=G.year-(G.month<4?1:0);
    const i=Math.max(0,year-1)%cycle.length;
    const downturn = cycle[i].percent < 0;
    return {...cycle[i],serviceGap:downturn?6:12,repeatGap:downturn?24:48,next:cycle[(i+1)%cycle.length],weeks:48-((weekIndex(G)+36)%48)};
  }
  function marketPay(G,rush) {
    return rush?1:1+market(G).percent/100;
  }
  function trendPremium(G,id) {
    return G.activeTrend?.parts.includes(id)?G.activeTrend.payMult:1;
  }
  function monthlyCash(G) {
    const salary=G.staff.reduce((total,s)=>total+(s.sal||20),0);
    const interest=G.money<0?Math.max(5,Math.round(-G.money*0.03)):0;
    const fixed=salary+getFactory(G).upkeep;
    const repayment=Math.min(25,G.bailoutDebt||0)+Math.min(28,G.loan||0);
    return {fixed,interest,repayment,after:G.money-fixed-interest-repayment};
  }
  function borrow(G) {
    if (G.loan || G.money>=monthlyCash(G).fixed*2) return false;
    G.loan=336;
    G.money+=300;
    remember(G,'会社','運転資金融資 ＋300万 ／ 月28万を12回返済');
    return true;
  }
  function handOver(G,id) {
    const s=G.staff.find(s=>s.id===id);
    if (!s || !G.cleared15 || G.year<15 || G.year>=30 || G.successor || G.departure?.id===id) return false;
    const expert=career(G,s).count>=3;
    G.successor={id,name:s.name,week:weekIndex(G),expert};
    G.rp+=expert?30:10;
    remember(G,'会社',s.name+'が二代目社長に就任。創業者は会長へ',[id]);
    return true;
  }
  function milestone(G) {
    if (G.year===15 && !G.cleared15) return 15;
    if (G.year===30 && !G.cleared30) return 30;
    return 0;
  }
  function completeTerm(G) {
    const year=milestone(G);
    if (!year || !G.activeAward || G.month!==12) return false;
    G['cleared'+year]=true;
    G.activeEnding=true;
    delete G.activeAward;
    const score=calcClearScore(G);
    G.rankings.push({year,score,name:G.companyName,round:G.ngPlusCount+1,
      deliveries:G.history.length,mode:G.mode});
    G.rankings.sort((a,b)=>b.score-a.score);
    G.rankings=G.rankings.slice(0,10);
    remember(G,'会社',year+'年目の総括 ／ '+score+'点');
    return true;
  }

  function calcClearScore(G) {
    return Math.floor(
      Math.max(0, G.money-G.loan-G.bailoutDebt) * 2 +
      G.trust * 150 +
      G.hallOfFameCount * 3000 +
      G.awards.length * 5000 +
      Object.keys(G.discoveredCombos).length * 400 +
      Object.keys(G.discoveredSpecs).length * 1500 +
      G.placed.length * 250 +
      Math.max(0, G.stats?.totalProfit || 0) * 1.2
    );
  }

  // Derive availability from the ledger, not from which screens the player visited.
  function menuAccess(G) {
    const all = G.detailedMenus;
    const delivered = G.history.length > 0;
    const people = G.handoffs.length || G.retirees.length || G.departure || G.ownerId ||
      G.manual || Object.values(G.office).some(Boolean) || G.staff.some(s=>s.rank);
    return {
      buyer: all || delivered || !!G.draft?.negotiated || !!G.referral || Object.keys(G.contacts).length > 0,
      market: all || G.year >= 2,
      quality: all || Object.keys(G.reports).length > 0 || lessons(G).length > 0,
      supply: all || Object.values(G.vendorStats).some(v=>v.orders > 0 || v.state),
      people: all || !!people || delivered,
      story: all || !!people || G.history.length >= 2 || G.journal.length > 1,
      ceo: all || !!G.cleared15 || !!G.successor
    };
  }

  function negotiation(G, draft) {
    const normal = previewNewProjectQuote(G, {...draft, negotiated:false});
    const deal = previewNewProjectQuote(G, {...draft, negotiated:true});
    return {normal, deal, difference:deal.baseContractPay-normal.baseContractPay,
      weeks:deal.deadlineWeeks-normal.deadlineWeeks};
  }

  KG.sim = {
    menuAccess, negotiation,
    lessons, writeReport, designReuse, vendorInfo, manageVendor, market, monthlyCash, borrow,
    handOver, milestone, completeTerm,
    career, canTeach, alumni, partner, partnerCost, rehireReason, remember, chronicle,
    referralQuote, answerReferral,
    weekIndex, buyer, vendors, variance, previousDie, workedOn, knows, personnel,
    contracted, answerService, previewService, serviceBalance, routes, moveDie,
    SAVE_KEY, SCHEMA_VERSION,
    getFacility, getFactory, getFloorType, getAddon, getRdTech, getJob, getTrait, getCertLevel,
    getStaffTraits, staffHasTrait, getEffectiveSize, getClientRankInfo, isSeriesOrderEligible,
    getOem, getMethod, getPart, getPolicy, getTreatment, getCompanyTechGrade, evaluatePartEquipFit,
    getComboRank, comboMeta, getMaxProjects, canAcceptProject,
    createInitialState, normalizeProject, migrateSave,
    getFootprint, getPlacedAt, canPlaceAt, findFreeFloorTile, minItemDist, itemHasAdjacentFloor, itemOnFloor,
    computeLayoutBonuses, computeMachineCapacities, getStampingCapUsed, getMaxStampingSlots,
    getFacilityUpgradeCost, upgradeFacility, getAvailableAddonsForFacility, equipFacilityAddon, removeFacilityAddon,
    getFacilityMaintCost, maintainFacility, maintainAllFacilities,
    researchTech, buildStampingOffer, startStampingContract, cancelStampingContract,
    getCertExamInfo, challengeCertExam,
    computeAuditPillars, estimateProjectScore, estimateCompletionProjection, computeProjectQCD, previewNewProjectQuote,
    getMaturationTier, getMeasurementSpec, getMaturationMethod,
    computeTargetAccuracy, computeMaturationKnowhow, computeInitialAccuracy,
    getWeeklyTryThroughput, ensureMaturation, inspectMeasurements,
    getMaturationMethodQuote, applyMaturationMethod, setMaturationMode, approveMaturationDelivery,
    startMainProject, startSpotProject, generateRushOffer, acceptRushOffer, declineRushOffer,
    enqueueGate, advanceProjectProgress, applyOutsource, outsourceCost, officeUpgrades, installOfficeUpgrade,
    resolveWeeklyAssignments, leadStyle, previewLead, assignPhaseLead, trainStaff, checkUnlocks, checkMissions,
    finishProject, evaluateYearAwards, getShopIncident, resolveShopChoice, validateIncidents, beginIncident, resolveIncident, pickContextualEvent, stepWeek, calcClearScore
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = KG.sim;
  }
})();
