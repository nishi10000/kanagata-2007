(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};
  const data = KG.data;
  const sim = KG.sim;
  const sp = KG.sprites;
  const { SFX, initStaticPixelIcons } = sp;

  let G = sim.createInitialState();
  let modalOpen = false;

  let buildMode = null; // { mode: 'buy'|'move'|'floor', type?, placeId?, ghost: {c,r}|null }
  let hasSave = false;
  let selectedTrainStaffId = null;
  let secHideTimer = null;

  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const saveAlert = document.getElementById('save-alert');
  let saveBlocked = false;
  function saveGame(state = G) {
    if (saveBlocked) return false;
    try {
      localStorage.setItem(sim.SAVE_KEY, JSON.stringify(state));
      hasSave = true;
      saveAlert.hidden = true;
      return true;
    } catch {
      saveAlert.hidden = false;
      return false;
    }
  }
  saveAlert.addEventListener('click', () => {
    if (saveGame()) return showToast('保存しました');
    // Do not replace a pending choice with a second modal.
    downloadSave(JSON.stringify(G));
    showToast('本体に保存できません。バックアップのダウンロードを確認してください');
  });

  function downloadSave(raw) {
    const url = URL.createObjectURL(new Blob([raw], {type: 'application/json'}));
    const a = document.createElement('a');
    a.download = 'kanagata-save.json'; a.href = url; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function loadGame() {
    const backup = document.getElementById('btn-original-save');
    const notes = document.querySelector('.title-notes');
    let raw;
    try {
      raw = localStorage.getItem(sim.SAVE_KEY);
      if (raw === null) return false;
      const parsed = JSON.parse(raw);
      if (!parsed?.year || !Array.isArray(parsed.placed)) throw new Error('Invalid save');
      G = sim.migrateSave(parsed);
      if (parsed.schemaVersion !== sim.SCHEMA_VERSION) {
        notes.textContent = '次の保存から新しい形式に切り替わります。元の記録が必要な場合は、先に書き出してください。';
        backup.hidden = false;
      }
      return true;
    } catch {
      saveBlocked = true;
      document.getElementById('btn-title-new').disabled = true;
      notes.textContent = 'セーブを読み込めないため上書きを停止しました。保存設定とゲームのバージョンを確認してください。';
      backup.hidden = raw == null;
      backup.textContent = '元のセーブを書き出す';
      return false;
    } finally {
      if (!backup.hidden) backup.onclick = () => downloadSave(raw);
    }
  }

  function pctLoss(pct, min = 20) { return Math.max(min, Math.round(Math.max(0, G.money) * pct)); }
  function pctTrustLoss(pct, min = 2) { return Math.max(min, Math.round(G.trust * pct)); }

  let toastTimer = null;
  const toast = document.getElementById('toast');
  const toastObstacles = ['hud', 'rp-float', 'top-right-badges', 'inbox', 'modal-close']
    .map(id => document.getElementById(id));
  function positionToast() {
    if (!toast.classList.contains('show')) return;
    const bottom = Math.max(...toastObstacles.map(el => el.getBoundingClientRect().bottom));
    toast.style.top = Math.ceil(bottom - toast.offsetParent.getBoundingClientRect().top + 6) + 'px';
  }
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(positionToast);
    toastObstacles.forEach(el => observer.observe(el));
  }
  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    positionToast();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
  }
  function setTicker(msg) {
    G.ticker = msg;
    const el = document.getElementById('ticker-text');
    if (el) el.textContent = msg;
  }

  function showSecretaryLine(html, autoCollapse = true) {
    const wrap = document.getElementById('sec-float');
    const bub = document.getElementById('sec-bubble');
    if (!wrap || !bub) return;
    bub.innerHTML = html;
    wrap.classList.remove('compact');
    clearTimeout(secHideTimer);
    if (autoCollapse) {
      secHideTimer = setTimeout(() => wrap.classList.add('compact'), 4500);
    }
  }

  let cutinTimer = null;
  function triggerCutin(main, sub) {
    const el = document.getElementById('cutin');
    if (!el) return;
    document.getElementById('cutin-main').textContent = main;
    document.getElementById('cutin-sub').textContent = sub;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(cutinTimer);
    cutinTimer = setTimeout(() => el.classList.remove('show'), 1550);
  }

  /* ==================== RENDERER SETUP ==================== */
  const canvas = document.getElementById('factory-canvas');
  const renderer = KG.render.createRenderer({
    canvas,
    getState: () => G,
    getBuildMode: () => buildMode,
    isModalOpen: () => modalOpen || !document.getElementById('title-screen').classList.contains('hidden'),
    onTileTap: handleTileTap
  });

  /* ==================== BUILD MODE (AUTO-PAUSED + ROTATION!) ==================== */
  function isRotatable(type) {
    const f = sim.getFacility(type);
    return (f.w || 1) !== (f.h || 1);
  }

  function updateBuildBannerInfo() {
    if (!buildMode || buildMode.mode === 'floor') return;
    const checkType = buildMode.mode === 'buy'
      ? buildMode.type
      : (G.placed.find(p => p.id === buildMode.placeId)?.type || 'cad');
    const rotBtn = document.getElementById('build-rotate');
    if (rotBtn) rotBtn.classList.toggle('show', isRotatable(checkType));
    const ignoreId = buildMode.mode === 'move' ? buildMode.placeId : null;
    if (buildMode.ghost) {
      const { c, r } = buildMode.ghost;
      const sz = sim.getEffectiveSize(checkType, buildMode.rot || 0);
      const preview = sim.computeLayoutBonuses(G, { id: -1, type: checkType, c, r, rot: buildMode.rot || 0 }, ignoreId);
      const syns = preview.activeSynergies.filter(s => s.a.id === -1 || s.b.id === -1);
      const newSpecs = preview.activeSpecs.filter(sp => !G.discoveredSpecs[sp.id]);
      let info = `${sim.getFacility(checkType).name}[${sz.w}×${sz.h}](${c + 1},${r + 1})`;
      if (newSpecs.length) info += ` ★専門:${newSpecs[0].name}`;
      else if (syns.length) info += ` ✨相性+${syns.length}`;
      document.getElementById('build-banner-txt').textContent = info;
    }
  }

  function rotateBuildGhost() {
    if (!buildMode || buildMode.mode === 'floor') return;
    const checkType = buildMode.mode === 'buy'
      ? buildMode.type
      : (G.placed.find(p => p.id === buildMode.placeId)?.type || 'cad');
    if (!isRotatable(checkType)) return;
    const ignoreId = buildMode.mode === 'move' ? buildMode.placeId : null;
    buildMode.rot = buildMode.rot ? 0 : 1;
    if (buildMode.ghost) {
      const grid = sim.getFactory(G).grid;
      const sz = sim.getEffectiveSize(checkType, buildMode.rot);
      const clampedC = Math.max(0, Math.min(grid - sz.w, buildMode.ghost.c));
      const clampedR = Math.max(0, Math.min(grid - sz.h, buildMode.ghost.r));
      if (sim.canPlaceAt(G, clampedC, clampedR, checkType, ignoreId, buildMode.rot)) {
        buildMode.ghost = { c: clampedC, r: clampedR };
        document.getElementById('build-confirm').classList.add('show');
      } else {
        buildMode.ghost = null;
        document.getElementById('build-confirm').classList.remove('show');
        showToast('🔄 回転しました（空きマスをタップ）');
      }
    }
    SFX.tap();
    updateBuildBannerInfo();
  }

  function enterBuildMode(modeObj, text) {
    buildMode = { rot: 0, ...modeObj, ghost: null };
    document.getElementById('build-banner-txt').textContent = text;
    document.getElementById('build-confirm').classList.remove('show');
    const rotBtn = document.getElementById('build-rotate');
    if (rotBtn) rotBtn.classList.toggle('show', modeObj.mode !== 'floor' && isRotatable(
      modeObj.mode === 'buy' ? modeObj.type : (G.placed.find(p => p.id === modeObj.placeId)?.type || 'cad')
    ));
    document.getElementById('stage-wrap')?.classList.add('build-active');
    document.getElementById('build-banner').classList.add('show');
    closeModal(false);
    updateHUD();
  }

  function exitBuildMode() {
    buildMode = null;
    document.getElementById('stage-wrap')?.classList.remove('build-active');
    document.getElementById('build-banner').classList.remove('show');
    document.getElementById('build-confirm').classList.remove('show');
    document.getElementById('build-rotate')?.classList.remove('show');
    updateHUD();
  }

  function handleTileTap(tile) {
    const existing = sim.getPlacedAt(G, tile.c, tile.r);
    if (buildMode) {
      if (buildMode.mode === 'floor') {
        const fl = sim.getFloorType(buildMode.type);
        const curFloor = G.floorPaint[`${tile.c},${tile.r}`] || 'normal';
        if (curFloor === fl.id) { showToast('すでに同じ床です'); return; }
        if (G.money < fl.cost) { SFX.bug(); showToast('資金不足'); return; }
        G.money -= fl.cost;
        G.floorPaint[`${tile.c},${tile.r}`] = fl.id;
        SFX.tap(); saveGame(); updateHUD();
        return;
      }
      const checkType = buildMode.mode === 'buy'
        ? buildMode.type
        : (G.placed.find(p => p.id === buildMode.placeId)?.type || 'cad');
      const ignoreId = buildMode.mode === 'move' ? buildMode.placeId : null;
      const rot = buildMode.rot || 0;
      let targetC = tile.c, targetR = tile.r;
      if (!sim.canPlaceAt(G, targetC, targetR, checkType, ignoreId, rot)) {
        // Auto-snap multi-tile anchor so tapping an outer/edge cell of an open area still works
        const sz = sim.getEffectiveSize(checkType, rot);
        let snapped = false;
        for (let dc = 0; dc < sz.w && !snapped; dc++) {
          for (let dr = 0; dr < sz.h && !snapped; dr++) {
            if (dc === 0 && dr === 0) continue;
            const nc = tile.c - dc, nr = tile.r - dr;
            if (sim.canPlaceAt(G, nc, nr, checkType, ignoreId, rot)) {
              targetC = nc; targetR = nr; snapped = true;
            }
          }
        }
        if (!snapped) {
          SFX.bug(); showToast('⚠ 置けないマスです（回転や端位置を確認）');
          return;
        }
      }
      buildMode.ghost = { c: targetC, r: targetR };
      updateBuildBannerInfo();
      document.getElementById('build-confirm').classList.add('show');
      SFX.tap();
      return;
    }
    SFX.tap();
    if (existing) openTileInspectModal(existing);
    else { equipTab = 'build'; openEquipModal(); }
  }

  document.getElementById('build-rotate')?.addEventListener('click', rotateBuildGhost);
  document.addEventListener('keydown', e => {
    if (buildMode && (e.key === 'r' || e.key === 'R')) rotateBuildGhost();
  });
  document.getElementById('build-cancel').addEventListener('click', () => { SFX.tap(); exitBuildMode(); });
  document.getElementById('build-confirm').addEventListener('click', () => {
    if (!buildMode || !buildMode.ghost) return;
    const { c, r } = buildMode.ghost;
    const rot = buildMode.rot ? 1 : 0;
    if (buildMode.mode === 'buy') {
      const f = sim.getFacility(buildMode.type);
      if (G.money < f.cost) { SFX.bug(); showToast('資金不足'); exitBuildMode(); return; }
      if (!sim.canPlaceAt(G, c, r, f.id, null, rot)) { SFX.bug(); showToast('範囲外か既に設備があります'); return; }
      G.money -= f.cost;
      const newItem = { id: G.nextPlaceId++, type: f.id, c, r, rot, lv: 1, xp: 0, cond: 100, addons: [] };
      G.placed.push(newItem);
      SFX.build(); renderer.addSparks(c, r, 10, '#ffffff');
      const layout = sim.computeLayoutBonuses(G);
      const newSpecs = layout.activeSpecs.filter(sp => !G.discoveredSpecs[sp.id]);
      if (newSpecs.length) {
        newSpecs.forEach(sp => { G.discoveredSpecs[sp.id] = true; });
        triggerCutin('専門エリア完成!', `「${newSpecs[0].name}」発見！`);
        SFX.fanfare();
      } else {
        const trig = layout.activeSynergies.filter(s => s.a.id === newItem.id || s.b.id === newItem.id);
        if (trig.length) { SFX.fanfare(); renderer.addPopup(`★${trig[0].name}!`, '#d48c00', c, r); showToast(`✨ 相性発動！「${trig[0].name}」`); }
        else renderer.addPopup(`${f.name}完成!`, '#1a56b0', c, r);
      }
      const unlockMsgs = sim.checkUnlocks(G);
      if (unlockMsgs.length) {
        const doorMsg = unlockMsgs.find(m => m.includes('ドアアウター'));
        if (doorMsg) {
          triggerCutin('外板参入!!', 'ドアアウター受注解禁！');
          SFX.fanfare();
        }
        unlockMsgs.forEach(m => showToast(m));
      }
      announceMissions(sim.checkMissions(G));
      buildMode.ghost = null;
      document.getElementById('build-confirm').classList.remove('show');
      saveGame(); updateHUD();
      if (G.money < f.cost) exitBuildMode();
    } else if (buildMode.mode === 'move') {
      const target = G.placed.find(p => p.id === buildMode.placeId);
      if (!target || !sim.canPlaceAt(G, c, r, target.type, target.id, rot)) { SFX.bug(); showToast('範囲外か既に設備があります'); return; }
      target.c = c; target.r = r; target.rot = rot;
      SFX.build(); renderer.addSparks(c, r, 8, '#ffffff');
      const layout = sim.computeLayoutBonuses(G);
      layout.activeSpecs.forEach(sp => {
        if (!G.discoveredSpecs[sp.id]) {
          G.discoveredSpecs[sp.id] = true;
          triggerCutin('専門エリア完成!', `「${sp.name}」発見！`);
          SFX.fanfare();
        }
      });
      sim.checkUnlocks(G).forEach(m => showToast(m));
      announceMissions(sim.checkMissions(G));
      showToast('📦 設備を移動しました！');
      saveGame(); exitBuildMode();
    }
  });

  /* ==================== SECRETARY & TUTORIAL ==================== */
  let secTipIdx = 0;
  const SEC_TIPS = [
    '複数案件が重なると<b>人・機械の取り合い</b>が発生します。優先度切替を使いましょう！',
    '自社<b>トライプレス機</b>を買うと外部プレス賃借(-15万/週)がゼロになります！',
    '設備配置中は<b>自動で時間停止</b>します。じっくり相性ラインを繋げましょう',
    '<b>社員→教育</b>で育てたい職人を指名できます',
    '赤字のまま設備投資・採用はできません。黒字受注や小仕事で立て直しましょう！'
  ];
  document.getElementById('sec-float').addEventListener('click', () => {
    SFX.tap();
    showSecretaryLine(SEC_TIPS[secTipIdx % SEC_TIPS.length], true);
    secTipIdx++;
  });

  function updateTutorialHint() {
    const hint = document.getElementById('tut-hint');
    if (!G.tutDone && G.history.length) {
      G.tutDone = true;
      document.getElementById('sec-float').classList.add('compact');
    }
    const initial = !G.tutDone && G.introShown && !G.history.length && !modalOpen && !buildMode &&
      document.getElementById('title-screen').classList.contains('hidden');
    const p = G.projects.find(x => x.id === G.activeProjId);
    const guiding = initial && (!p || p.type === 'main');
    hint.hidden = !guiding;
    document.getElementById('dock-new').classList.toggle('tut-glow', guiding && !p);
    if (!guiding) return;
    const weeks = p && p.deadlineWeeks - p.elapsedWeeks;
    const due = weeks < 0 ? '納期を' + -weeks + '週超過' : '納期まで' + weeks + '週';
    showSecretaryLine(!p ? '<b>受注</b>で最初の金型を受注！' :
      p.bottleneck ? '工程が停滞中。<b>人員・設備</b>を確認しましょう' :
      G.paused ? '停止中です。<b>▶</b> で再開できます' :
      due + '。<b>粗利</b>で内訳を確認', false);
  }
  document.getElementById('tut-skip').addEventListener('click', e => {
    e.stopPropagation(); SFX.tap(); G.tutDone = true;
    document.getElementById('sec-float').classList.add('compact');
    saveGame(); updateTutorialHint();
  });

  function announceMissions(list) {
    if (!list || !list.length) return;
    list.forEach(m => {
      SFX.fanfare();
      showToast(`🎯 目標達成！「${m.title}」(${m.reward})`);
      setTicker(`🎯 経営目標達成：${m.title}（${m.reward}）`);
    });
  }

  /* ==================== HUD & MULTI-PROJECT QCD COCKPIT ==================== */
  let projBarCollapsed = false;
  // Keep the four-week deadline, but allow time to notice new mail at high speed.
  // Idle slowdown only changes the clock, never the saved speed preference.
  let tickAcc = 0, idleOverride = false, idleWeeks = 0, wasIdle = false;
  function slowForIdle() {
    return !G.projects.length && G.speed > 1 && !idleOverride;
  }
  function effectiveSpeed() {
    return slowForOffer() || slowForIdle() ? 1 : G.speed;
  }
  function needsRecovery() {
    return G.money < sim.getFactory(G).creditLimit;
  }
  function openNextOrder() {
    exitBuildMode();
    if (needsRecovery()) openSpotModal();
    else openNewProjectModal();
  }
  function canResearch(t) {
    return !G.researched?.[t.id] && G.factoryLv >= t.reqFactoryLv && G.rp >= t.rp && G.money >= t.cost;
  }
  function heldDue(p) {
    return p.type === 'main' && p.priority === 'hold' && p.deadlineWeeks - p.elapsedWeeks <= 3;
  }
  function warnHold(p) {
    const left=p.deadlineWeeks-p.elapsedWeeks;
    const due=left>0 ? `納期まであと${left}週` : left===0 ? '今週が納期です' : `${-left}週遅れです`;
    showSecretaryLine(`<b>${escHtml(p.dieId || p.title)}は保留中</b>。${due}。保留を解除すると作業を再開します。`);
  }
  function slowForOffer() {
    const latest=G.serviceOrders.at(-1);
    return G.speed>1 && ((latest?.state==='offered' && !latest.seen) || (G.referral && !G.referral.seen));
  }
  function readOffer() {
    const latest=G.serviceOrders.at(-1);
    if (G.referral && !G.referral.seen) { G.referral.seen=true; tickAcc=0; }
    if (latest?.state==='offered' && !latest.seen) {
      latest.seen=true;
      tickAcc=0;
    }
  }
  const partLabels = {
    bracket: 'ブラケ', hinge_stay: 'ステー', inner_panel: 'インナ', seat: 'シート',
    floor: 'フロア', sill: 'シル', cross: 'クロス', bumper: 'バンパー',
    fender: 'フェンダー', door: 'ドア外板', hood: 'フード', battery: '電池箱'
  };
  function pendingReports() {
    return sim.lessons(G).some(item => !item.report);
  }

  function updateHUD() {
    const idle = !G.projects.length;
    if (wasIdle !== idle) {
      tickAcc = 0;
      idleOverride = false;
      idleWeeks = 0;
      wasIdle = idle;
    }
    const fac = sim.getFactory(G);
    const layout = sim.computeLayoutBonuses(G);
    const inbox=document.getElementById('inbox');
    const crisis=sim.vendors.map((v,i)=>sim.vendorInfo(G,i)).find(v=>v.state==='crisis');
    const active=G.serviceOrders.findLast(o=>o.state==='offered') || G.serviceOrders.findLast(o=>o.state==='accepted');
    const call=G.retirees.some(r=>r.called && !r.decision);
    inbox.hidden=!active && !G.departure && !call && !G.referral && !crisis;
    inbox.textContent=crisis && !G.referral && active?.state!=='offered'?'外注先 '+crisis.remaining+'週':G.referral ? (active?.state==='offered'?'修理＋指名':'指名 あと'+(G.referral.expires-sim.weekIndex(G))+'週') : active ? (active.state==='offered'?'依頼 あと'+(active.expiresWeek-sim.weekIndex(G))+'週':'修理・補給中') :
      call?'☎ 経営相談':G.departure?(G.departure.independent?'独立':'退職')+' あと'+(G.departure.week-sim.weekIndex(G))+'週':'';
    if (slowForOffer() && !buildMode) {
      const reason=document.createElement('small');
      reason.style.display='block';
      reason.textContent='依頼で等速中';
      inbox.append(reason);
    }
    inbox.onclick=crisis && !G.referral && active?.state!=='offered'?()=>openDesk('supply'):active||G.referral?openProjectList:()=>openSuccession();
    const isPausedEffective = G.paused || !!buildMode;

    document.getElementById('hud-date').textContent = `${G.year}年 ${G.month}月 ${G.week}週`;
    document.getElementById('hud-dot').classList.toggle('paused', isPausedEffective);
    const moneyWrap = document.getElementById('hud-money-wrap');
    document.getElementById('hud-money').textContent = Math.floor(G.money).toLocaleString();
    moneyWrap.classList.toggle('cash-risk',G.money>=0 && sim.monthlyCash(G).after<0);
    moneyWrap.classList.toggle('debt', G.money < 0);
    document.getElementById('hud-rp').textContent = Math.floor(G.rp).toLocaleString();
    const rd = document.getElementById('rp-float');
    const ready = data.RD_TECHS.some(canResearch);
    rd.classList.toggle('ready', ready);
    rd.setAttribute('aria-label', `研究開発 ${Math.floor(G.rp)}P${ready?'、開発可能な技術あり':''}`);
    const spdBtn = document.getElementById('btn-speed');
    spdBtn.textContent = buildMode ? '⏸' : effectiveSpeed() + 'x';
    spdBtn.title=slowForOffer()?'依頼を開くまで等速。タップで元の速度へ':
      slowForIdle()?'受注待ちのため等速。タップで元の速度へ':'進行速度を変更';
    inbox.classList.toggle('urgent',(active?.state==='offered' && active.expiresWeek-sim.weekIndex(G)<=1) || G.referral?.expires-sim.weekIndex(G)<=2);
    const pause = document.getElementById('btn-pause');
    pause.textContent = isPausedEffective ? '▶' : 'Ⅱ';
    pause.title = buildMode ? '配置中は停止' : G.paused ? '再開' : '一時停止';
    pause.setAttribute('aria-label', pause.title);
    pause.classList.toggle('active', isPausedEffective);
    spdBtn.classList.toggle('active', effectiveSpeed() > 1 && !isPausedEffective);
    document.getElementById('btn-bgm').classList.toggle('active', SFX.bgmOn);
    document.getElementById('btn-mute').textContent = SFX.muted ? '🔇' : '🔊';
    document.getElementById('rank-badge').textContent = `🏭 ${G.companyName || '浜風金型工業'} (${fac.grid}×${fac.grid})`;
    const tb = document.getElementById('trend-badge');
    if (G.activeTrend) { tb.textContent = `📰 ${G.activeTrend.name}`; tb.classList.add('show'); }
    else tb.classList.remove('show');
    const rb = document.getElementById('rush-offer-badge');
    if (rb) {
      if (G.rushOffer) {
        rb.textContent = `🔥特急オファー(残${G.rushOffer.expiresWeeks}週)`;
        rb.classList.add('show');
      } else rb.classList.remove('show');
    }
    document.getElementById('ticker-text').textContent = G.ticker;

    // Multi-project tabs & QCD Cockpit
    const bar = document.getElementById('proj-bar');
    bar.classList.toggle('idle', !G.projects.length);
    bar.classList.toggle('collapsed', projBarCollapsed);
    const tabsRow = document.getElementById('proj-tabs-row');
    const maxP = sim.getMaxProjects(G, false);
    const activeP = G.projects.find(p => p.id === G.activeProjId) || G.projects[0] || null;
    if (activeP && G.activeProjId !== activeP.id) G.activeProjId = activeP.id;

    const phShort = { design: '設', machining: '加', finishing: '仕', tryout: '試' };
    const late = G.projects.filter(p => p.type === 'main' && p.elapsedWeeks > p.deadlineWeeks).length;
    const lastActive = tabsRow.querySelector('.active')?.dataset.ptab;
    const oldScroll = tabsRow.querySelector('.tab-strip')?.scrollLeft || 0;
    tabsRow.innerHTML = '<div class="tab-strip">' + G.projects.map(p => {
      let label = '';
      if (p.type === 'spot') {
        label = `🔧${p.name.slice(0, 5)} 残${p.weeksLeft}w`;
      } else {
        const wl = p.deadlineWeeks - (p.elapsedWeeks || 0);
        const wTxt = wl < 0 ? `遅${Math.abs(wl)}w` : `残${wl}w`;
        label = `${p.isRush ? '🔥' : ''}${phShort[p.phase] || ''} ${partLabels[p.partId] || sim.getPart(p.partId).name} ${Math.floor(p.progress)}% ${wTxt}`;
      }
      const flags = [p.priority === 'hold' ? '⏸' : '', p.waitWeeks ? '⏳' :
        p.bottleneck && p.priority !== 'hold' ? '⚙' : '', p.bugs > 0 ? '🐞' : ''].join('');
      label = flags + label;
      const cls = ['proj-tab', heldDue(p) ? 'due' : '', p.id === activeP?.id ? 'active' : '', p.isRush ? 'rush' : '', p.priority === 'hold' ? 'hold' : ''].filter(Boolean).join(' ');
      return `<button class="${cls}" data-ptab="${p.id}">${escHtml(label)}</button>`;
    }).join('') + `</div><button id="project-list" class="proj-slot-info ${late ? 'late' : ''}">${late ? '遅延' + late : '一覧 ' + G.projects.length + '/' + maxP}</button><button aria-label="案件詳細の開閉" class="proj-collapse-btn" id="btn-qcd-fold">${projBarCollapsed ? '▲' : '▼'}</button>`;

    const strip = tabsRow.querySelector('.tab-strip');
    strip.scrollLeft = oldScroll;
    const selected = strip.querySelector('.active');
    if (selected && selected.dataset.ptab !== lastActive)
      strip.scrollLeft = selected.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2;
    document.getElementById('project-list').onclick = openProjectList;
    tabsRow.querySelectorAll('[data-ptab]').forEach(btn => btn.addEventListener('click', () => {
      SFX.tap(); G.activeProjId = parseInt(btn.dataset.ptab, 10); saveGame(); updateHUD();
    }));
    document.getElementById('btn-qcd-fold')?.addEventListener('click', () => {
      SFX.tap(); projBarCollapsed = !projBarCollapsed; updateHUD();
    });

    const titleEl = document.getElementById('proj-title');
    const bneckEl = document.getElementById('proj-bottleneck');
    const phaseEl = document.getElementById('proj-phase');
    const fillEl = document.getElementById('proj-fill');
    const qcdGrid = document.getElementById('qcd-grid');
    const actionsEl = document.getElementById('proj-actions');
    const prioBtn = document.getElementById('btn-prio');
    const procBtn = document.getElementById('btn-procure');
    const matBtn = document.getElementById('btn-maturation');
    const shipBtn = document.getElementById('btn-ship-now');

    document.getElementById('hud-trust').textContent = G.trust;
    document.getElementById('hud-syn').textContent = layout.activeSynergies.length;
    document.getElementById('hud-spec').textContent = layout.activeSpecs.length;

    const clearStatBars = () => {
      ['prec', 'prod', 'dura', 'form'].forEach(k => {
        const b = document.getElementById(`bar-${k}`);
        if (b) b.style.width = '0%';
        document.getElementById(`ksb-${k}`)?.classList.remove('maxed');
      });
    };
    const trialNote = document.getElementById('trial-note');
    trialNote.hidden = activeP?.phase !== 'tryout';
    if (!trialNote.hidden) {
      const mInfo = sim.inspectMeasurements(G, activeP);
      const m = activeP.maturation;
      const preview = sim.resolveWeeklyAssignments({...G, projects: G.projects.map(p => ({...p}))});
      const state = activeP.priority === 'hold' ? '保留を解除してください' :
        activeP.waitWeeks ? '外注待ち' :
        m.busyWeeks > 0 && m.pendingEffect ? `${m.busyLabel} 残${m.busyWeeks}週` :
        !preview.projStaffMap.get(activeP.id)?.length ? '人員配置を確認' : '玉成・調整中';
      if (activeP.bugs > 0) {
        trialNote.textContent = `不具合 残${activeP.bugs}件・${state} ／ 精度${mInfo.shownAcc}%(要求${mInfo.effReqAcc}%)`;
        shipBtn.textContent = '不具合を残して出荷（減点）';
      } else {
        trialNote.textContent = `玉成 T${m.tryCount}：製品精度 ${mInfo.shownAcc}% ／ 客先要求 ${mInfo.effReqAcc}%${m.busyWeeks ? '・' + m.busyLabel + '残' + m.busyWeeks + '週' : ''}`;
        shipBtn.textContent = mInfo.shownAcc < mInfo.effReqAcc ? '精度未達で出荷（減点）' : '強制出荷';
      }
    }
    if (!activeP) {
      titleEl.textContent = G.money < fac.creditLimit ? '与信超過 ／ 小仕事で資金回復' : '受注待ち';
      bneckEl.style.display = 'none';
      const status = isPausedEffective ? '停止中' : slowForIdle() || slowForOffer() ? '等速中' : '';
      phaseEl.textContent = `受注待ち 0/${maxP}${status ? '・'+status : ''}`;
      phaseEl.className = 'k-pct';
      document.getElementById('idle-order').textContent = needsRecovery() ? '＋ 小仕事で稼ぐ' : '＋ 次の案件を見積る';
      fillEl.style.width = '0%'; fillEl.className = 'progress-fill';
      ['st-prec', 'st-prod', 'st-dura', 'st-form', 'st-bug'].forEach(id => document.getElementById(id).textContent = '0');
      clearStatBars();
      qcdGrid.innerHTML = `<div class="qcd-cell">Q 予測 <b>-</b></div><div class="qcd-cell">C 原価 <b>-</b></div><div class="qcd-cell">D 納期 <b>-</b></div><div class="qcd-cell">利益 <b>-</b></div>`;
      actionsEl.style.display = 'none';
    } else if (activeP.type === 'spot') {
      titleEl.textContent = `🔧 ${activeP.name}`;
      bneckEl.style.display = activeP.bottleneck ? 'inline-block' : 'none';
      bneckEl.textContent = activeP.bottleneck || '';
      const pct = Math.min(100, Math.round(((activeP.totalWeeks - activeP.weeksLeft) / activeP.totalWeeks) * 100));
      phaseEl.textContent = `残${activeP.weeksLeft}週`; phaseEl.className = 'k-pct spot';
      fillEl.style.width = `${pct}%`; fillEl.className = 'progress-fill';
      ['st-prec', 'st-prod', 'st-dura', 'st-form', 'st-bug'].forEach(id => document.getElementById(id).textContent = '-');
      clearStatBars();
      qcdGrid.innerHTML = `<div class="qcd-cell good">報酬 <b>+${activeP.pay}万</b></div><div class="qcd-cell">研究 <b>+${activeP.rp}P</b></div><div class="qcd-cell">D 残<b>${activeP.weeksLeft}週</b></div><div class="qcd-cell">人数 <b>${(activeP.assignedStaffIds || []).length}人</b></div>`;
      actionsEl.style.display = 'flex';
      prioBtn.textContent = activeP.priority === 'high' ? '🔥最優先' : (activeP.priority === 'hold' ? '⏸保留中' : '▶通常');
      prioBtn.className = `prio-btn ${activeP.priority}`;
      procBtn.style.display = 'none';
      if (matBtn) matBtn.style.display = 'none';
      shipBtn.style.display = 'none';
    } else {
      const qcd = sim.computeProjectQCD(G, activeP);
      const phJp = { design: '設計', machining: '加工', finishing: '仕上', tryout: 'トライ' }[activeP.phase] || '';
      titleEl.textContent = `${activeP.isRush ? '🔥' : ''}${activeP.title}`;
      bneckEl.style.display = activeP.bottleneck ? 'inline-block' : 'none';
      bneckEl.textContent = activeP.bottleneck || '';
      if (activeP.waitWeeks) {
        bneckEl.style.display = 'inline-block';
        bneckEl.textContent = '外注待ち 残' + activeP.waitWeeks + '週';
      }
      phaseEl.textContent = `${phJp} ${activeP.phase === 'tryout' ? '' : Math.floor(activeP.progress) + '%'}`;
      phaseEl.className = 'k-pct' + (activeP.phase === 'tryout' ? ' tryout' : '');
      fillEl.style.width = activeP.phase === 'tryout' ? '100%' : `${Math.min(100, activeP.progress)}%`;
      fillEl.className = 'progress-fill' + (activeP.phase === 'tryout' ? ' tryout' : '');
      const oem = sim.getOem(activeP.oemId);
      const part = sim.getPart(activeP.partId);
      const scale = oem.mult * Math.max(0.96, part.qualReqMult || 1.0);
      const targets = { prec: 52 * scale, prod: 36 * scale, dura: 33 * scale, form: 40 * scale };
      ['prec', 'prod', 'dura', 'form'].forEach(k => {
        const val = activeP.stats[k] || 0;
        const tgt = targets[k];
        document.getElementById(`st-${k}`).textContent = Math.floor(val);
        const b = document.getElementById(`bar-${k}`);
        if (b) b.style.width = `${Math.min(100, Math.round((val / tgt) * 82))}%`;
        document.getElementById(`ksb-${k}`)?.classList.toggle('maxed', val >= tgt);
      });
      document.getElementById('st-bug').textContent = activeP.bugs;

      const dCls = qcd.delayed ? 'bad' : (qcd.weeksLeft <= 2 ? 'warn' : 'good');
      const dTxt = qcd.delayed ? `遅延${qcd.delayWeeks}週` : `残${qcd.weeksLeft}週`;
      const pCls = qcd.estProfit < 0 ? 'bad' : (qcd.estProfit >= 150 ? 'good' : '');
      const qCls = qcd.estScore >= 32 ? 'good' : (qcd.estScore < 20 ? 'bad' : '');
      const rw = (activeP.reworkCost || 0) > 0 ? `<small>(手${activeP.reworkCost})</small>` : '';
      const qPrefix = qcd.isProjected ? 'Q予' : 'Q';
      qcdGrid.innerHTML =
        `<div class="qcd-cell ${qCls}">${qPrefix} <b>${qcd.estScore}点</b></div>` +
        `<div class="qcd-cell ${(activeP.reworkCost || 0) > 0 ? 'warn' : ''}">C <b>${qcd.totalCost}万</b>${rw}</div>` +
        `<div class="qcd-cell ${dCls}">D <b>${dTxt}</b></div>` +
        `<button id="profit-detail" class="qcd-cell ${pCls}">粗利 <b>${signed(qcd.estProfit)}</b></button>`;
      document.getElementById('profit-detail').onclick = () => openProfit(activeP);

      actionsEl.style.display = 'flex';
      prioBtn.textContent = activeP.priority === 'high' ? '🔥最優先' : (activeP.priority === 'hold' ? '⏸保留中' : '▶通常');
      prioBtn.className = `prio-btn ${activeP.priority}`;
      const isTry = activeP.phase === 'tryout';
      procBtn.style.display = isTry ? 'none' : 'inline-block';
      if (matBtn) {
        matBtn.style.display = isTry ? 'inline-block' : 'none';
        if (isTry) {
          const mInfo = sim.inspectMeasurements(G, activeP);
          matBtn.textContent = `📐玉成 ${mInfo.shownAcc}%`;
        }
      }
      shipBtn.style.display = (isTry && (activeP.bugs > 0 || sim.inspectMeasurements(G, activeP).shownAcc < sim.inspectMeasurements(G, activeP).effReqAcc)) ? 'inline-block' : 'none';
    }

    const canOrder = sim.canAcceptProject(G, false);
    document.getElementById('dock-new').disabled = !canOrder;
    document.getElementById('dock-new').classList.toggle('awaiting', idle && !needsRecovery());
    const spot = document.getElementById('dock-spot');
    spot.disabled = !canOrder;
    spot.classList.toggle('recovery', canOrder && G.money < fac.creditLimit);
    const info = document.getElementById('dock-info');
    const notice = crisis ? '承継相談' : pendingReports() ? '対策書' : '';
    info.classList.toggle('has-notice', !!notice);
    info.setAttribute('aria-label', notice ? '経営 ／ 経営会議に' + notice + 'あり' : '経営');
    if (SFX.bgmOn) {
      if (G.money < 100) SFX.setBgmMode('crisis');
      else if (SFX.bgmMode !== 'award') SFX.setBgmMode('normal');
    }
    updateTutorialHint();
  }

  /* ==================== MODALS ==================== */
  const backdrop = document.getElementById('modal-backdrop');
  const mTitle = document.getElementById('modal-title');
  const mBody = document.getElementById('modal-body');
  const mFoot = document.getElementById('modal-foot');
  const mClose = document.getElementById('modal-close');

  function openModal(title, bodyHtml, footHtml = '', closable = true, secNote = '秘書・生産管理デスク') {
    mFoot.classList.remove('stack');
    modalOpen = true;
    mTitle.textContent = title;
    mFoot.innerHTML = footHtml;
    mFoot.style.display = footHtml ? 'flex' : 'none';
    mClose.style.display = closable ? 'inline-block' : 'none';
    document.getElementById('modal-sec-note').textContent = secNote;
    backdrop.classList.add('open');
    mBody.innerHTML = bodyHtml;
    mBody.scrollTop = 0;
    updateTutorialHint();
  }

  function closeModal(flushQueue = true) {
    modalOpen = false;
    backdrop.classList.remove('open');
    updateHUD();
    if (flushQueue) {
      if (G.activeAudit || G.activeAward || G.activeEnding || G.activeIncident || G.pendingAudits?.length || G.milestoneQueue?.length) {
        flushMilestoneQueue();
      } else {
        setTimeout(flushMilestoneQueue, 60);
      }
    }
  }
  mClose.addEventListener('click', () => { SFX.tap(); closeModal(); });
  backdrop.addEventListener('click', e => { if (e.target === backdrop && mClose.style.display !== 'none') { SFX.tap(); closeModal(); } });

  /* ==================== PORTRAIT HELPERS ==================== */
  function makeStaffActorWin(st, mood = 'walk', sizeCls = 'sm', tag = '') {
    const hat = st?.job === 'micron' || (st?.certLv || 0) >= 3 ? '#ffd43b' : (st?.hat || '#ffffff');
    const col = st?.color || '#2f74d0';
    const gl = st?.glass || '#1e293b';
    const nm = escHtml(st?.name || '');
    const job = escHtml(st?.job || 'cad');
    const cert = st?.certLv || 0;
    const cls = mood === 'panic' ? 'bad' : (mood === 'fire' ? 'fire' : '');
    return `<div class="px-win ${sizeCls} ${cls}"><canvas class="px-actor" width="32" height="32" data-kind="staff" data-name="${nm}" data-job="${job}" data-cert="${cert}" data-hat="${hat}" data-col="${col}" data-gl="${gl}" data-mood="${mood}"></canvas>${tag ? `<span class="px-win-tag">${tag}</span>` : ''}</div>`;
  }
  function makeStaffStatBarsHtml(st, highlightKey = null, showEnergy = true) {
    const cap = 80;
    const rows = [
      ['des', '設', st.des || 0],
      ['mac', '加', st.mac || 0],
      ['fin', '仕', st.fin || 0],
      ['adj', '調', st.adj || 0]
    ].map(([k, lbl, v]) => {
      const pct = Math.min(100, Math.round((v / cap) * 100));
      return `<div class="ss-row ${highlightKey === k ? 'hl' : ''}"><span class="ss-lbl">${lbl}</span><div class="ss-trk"><div class="ss-fill ${k}" style="width:${pct}%"></div></div><span class="ss-val">${v}</span></div>`;
    }).join('');
    let engHtml = '';
    if (showEnergy) {
      const eng = Math.max(0, Math.min(100, Math.round(st.energy ?? 100)));
      const eCls = eng >= 60 ? '' : (eng >= 35 ? 'warn' : 'bad');
      engHtml = `<div class="ss-energy"><span class="ss-lbl" style="min-width:24px;">気力</span><div class="ss-trk"><div class="ss-fill eng ${eCls}" style="width:${eng}%"></div></div><span class="ss-val" style="min-width:30px;">${eng}%</span></div>`;
    }
    return `<div class="staff-stat-grid">${rows}</div>${engHtml}`;
  }

  function makeCharWin(kind, mood = 'walk', tag = '') {
    const cls = mood === 'panic' ? 'bad' : '';
    return `<div class="px-win ${cls}"><canvas class="px-actor" width="32" height="32" data-kind="${kind}" data-mood="${mood}"></canvas>${tag ? `<span class="px-win-tag">${tag}</span>` : ''}</div>`;
  }

  function openEventCard(ico, title, htmlMsg, choices, secNote = '秘書・生産管理デスク', isBad = false, charKind = null) {
    if (isBad) { SFX.alarm(); renderer.triggerShake(3.0); } else SFX.notice();
    const actor = G.staff[Math.floor(Math.random() * Math.max(1, G.staff.length))] || { hat: '#fff', color: '#2f74d0', glass: '#1e293b' };
    let winHtml = '';
    if (charKind === 'sales' || charKind === 'client' || charKind === 'sec') {
      winHtml = makeCharWin(charKind, isBad ? 'panic' : 'wave', ico);
    } else if (['📰', '🏦', '📅', '🏫', '📺'].includes(ico)) {
      winHtml = makeCharWin('sec', isBad ? 'panic' : 'wave', ico);
    } else {
      winHtml = makeStaffActorWin(actor, isBad ? 'panic' : 'happy', '', ico);
    }
    const btns = choices.map((ch, i) => `<button class="btn ${ch.cls || 'orange'} full" data-evch="${i}" ${ch.disabled ? 'disabled' : ''}>${ch.label}</button>`).join('');
    openModal(title, `<div class="evt-hero ${isBad ? 'bad' : ''}">${winHtml}<div class="evt-msg">${htmlMsg}</div></div>`, btns, false, secNote);
    mFoot.classList.add('stack');
    mBody.parentElement.querySelectorAll('[data-evch]').forEach(btn => btn.addEventListener('click', () => {
      SFX.tap();
      const chosen = choices[parseInt(btn.dataset.evch, 10)];
      if (!btn.isConnected) return;
      if (chosen.commit) {
        if (!chosen.commit()) return;
        closeModal(true);
        return;
      }
      closeModal(false);
      if (chosen && chosen.onClick) chosen.onClick();
      saveGame(); updateHUD();
      if (!modalOpen) setTimeout(flushMilestoneQueue, 120);
    }));
  }

  /* ==================== MILESTONE QUEUE (NO SKIPPED GATES!) ==================== */
  function flushMilestoneQueue() {
    while (!modalOpen) {
      if (G.activeAudit) {
        openAuditModal(G.activeAudit);
        return;
      } else if (G.activeAward) {
        openAwardModal(G.activeAward);
        return;
      } else if (G.activeEnding) {
        openEndingSummaryModal();
        return;
      } else if (G.activeIncident) {
        const { id, projId } = G.activeIncident;
        const p = G.projects.find(x => x.id === projId);
        const item = sim.getShopIncident(id);
        if (item && (item.effect || p)) { openShopIncident(item, p); return; }
        delete G.activeIncident;
      } else if (G.pendingAudits.length) {
        const done = G.pendingAudits.shift();
        openAuditModal(done);
      } else if (G.milestoneQueue?.length) {
        openMilestone(G.milestoneQueue.shift());
      } else if (G.pendingTickEvents.length) {
        handleTickEvent(G.pendingTickEvents.shift());
        saveGame();
        updateHUD();
      } else {
        break;
      }
    }
  }

  function openMilestone(gate) {
    const p = G.projects.find(x => x.id === gate.projId);
    if (!p || p.type !== 'main') return;
    G.activeProjId = p.id;
    updateHUD();

    if (gate.type === 'assign_design') {
      openAssignModal(p, 'design', `${p.progress}%：${p.title} の設計担当を指名`);
    } else if (gate.type === 'dr40') {
      openDesignReviewEvent(p);
    } else if (gate.type === 'fin80') {
      openAssignModal(p, 'finishing', `80%到達：${p.title} の仕上げ担当を指名`);
    } else if (gate.type === 'shot100') {
      openFirstShotEvent(p);
    }
  }

  function leadStyleInfo(staff) {
    const style=sim.leadStyle(staff);
    return style.name==='標準' ? '' : `<div class="item-sub"><b>${style.name}</b>　${style.desc}</div>`;
  }

  function openAssignModal(p, phase, title) {
    if (p.phaseLeads[phase]) return;
    const key = { design: 'des', machining: 'mac', finishing: 'fin' }[phase];
    const lbl = { design: '設計', machining: '加工', finishing: '仕上' }[phase];
    function assign(st) {
      if (!st || !sim.assignPhaseLead(G, p, phase, st.id)) return false;
      st.fire = 2.5; st.bubble = 'まかせろ!'; st.bubbleT = 2.0;
      setTicker(`👷 ${st.name}が「${p.title}」の${lbl}リーダーに就任！`);
      if (p.pendingComboCutin) {
        p.pendingComboCutin = false;
        triggerCutin('傑作コンボ!!', p.title);
        SFX.fanfare();
      }
      saveGame();
      return true;
    }
    if (G.year >= 2 && G.autoLead === true) {
      const score = s => s[key] * (0.6 + s.energy / 200) * sim.previewLead(s,phase).mult;
      const candidates = G.staff.filter(s => !s.assignedProjId || s.assignedProjId === p.id);
      const lead = candidates.sort((a,b) => score(b) - score(a))[0];
      if (assign(lead)) {
        if (phase === 'design') {
          const prev = sim.previousDie(G, p);
          const tip = prev?.reworkCost > 0 ? `前回の手戻りは${prev.reworkCost}万です。`
            : `納期まで${p.deadlineWeeks - p.elapsedWeeks}週です。`;
          showSecretaryLine(`おまかせで<b>${escHtml(lead.name)}</b>が設計を開始！ ${tip}`);
        }
        return;
      }
    }
    const list = G.staff.map(s => {
      const {count,changed,mult}=sim.previewLead(s,phase);
      const state=changed ? '工程変更・リフレッシュ' : count===1 ? lbl+'初回' :
        lbl+count+'回連続'+(mult>1.25?'・習熟':mult<1.25?'・マンネリ':'');
      const badge=`<div class="lead-preview" data-lead="${s.id}"><span class="tag ${mult<1.25?'tag-prev':'tag-s'}">${state}　${mult.toFixed(2)}倍</span></div>`;
      const tr = sim.getTrait(s.trait);
      const subTr = s.subTrait ? sim.getTrait(s.subTrait) : null;
      return `<div class="item-card">${makeStaffActorWin(s, s.energy < 40 ? 'tired' : 'walk', 'sm')}<div class="item-info"><div class="item-name">${s.name} <span class="tag tag-b">${sim.getJob(s.job).name}</span><span class="tag tag-a">${tr.name}</span>${subTr ? `<span class="tag tag-s">${subTr.name}</span>` : ''}</div>${badge}${leadStyleInfo(s)}<div class="item-sub">${tr.desc}${subTr ? ` ／ ${subTr.desc}` : ''}</div>${makeStaffStatBarsHtml(s, key, true)}</div><button class="btn orange" data-assign="${s.id}">指名</button></div>`;
    }).join('');
    const hint = '本人が別の工程を担当するとリフレッシュ。倍率は今回の指名に適用されます。';
    openModal(title, `<div class="card-list">${list}</div>`, '', false, hint);
    mBody.querySelectorAll('[data-assign]').forEach(btn => btn.addEventListener('click', () => {
      SFX.tap();
      if (!assign(G.staff.find(s => s.id === Number(btn.dataset.assign)))) return;
      closeModal(false);
      setTimeout(flushMilestoneQueue, 120);
    }));
  }

  function openDesignReviewEvent(p) {
    const hasCmm = sim.computeLayoutBonuses(G).hasCmm;
    const precGain = hasCmm ? 16 : 10;
    openEventCard('📐', 'デザインレビュー（設計40%）',
      `「<b>${p.title}</b>」のCAD設計が完了しました！<br>加工に出す前に念入りなDR（図面検図）を行いますか？${hasCmm ? '<br><span class="tag tag-s">CMM室効果：精度+16</span>' : ''}`,
      [
        { label: 'そのまま加工へ（無料）', cls: 'gray', onClick: () => openAssignModal(p, 'machining', `40%到達：${p.title} の機械加工担当を指名`) },
        { label: `念入り検図（30万 / 精度+${precGain}・不具合↓・手戻り費計上）`, cls: 'orange', disabled: G.money - 30 < sim.getFactory(G).creditLimit, onClick: () => {
          G.money -= 30; p.reworkCost = (p.reworkCost || 0) + 30;
          p.stats.prec += precGain; if (p.bugs > 0) p.bugs--;
          renderer.addPopup(`精度+${precGain}`, '#1a56b0', 2, 2); showToast(`✅ DR効果で精度+${precGain}！`);
          openAssignModal(p, 'machining', `40%到達：${p.title} の機械加工担当を指名`);
        }}
      ], 'DRは手戻りを防ぐ基本です。CMM室があると検図精度が跳ね上がります！');
  }

  function openFirstShotEvent(p) {
    const m = sim.ensureMaturation(G, p);
    const meas = sim.inspectMeasurements(G, p);
    const part = sim.getPart(p.partId);
    if ((part.stars || 1) >= 2 && m.mode !== 'auto') {
      triggerCutin('初ショット!!', p.title);
      renderer.addSparks(2.5, 2.0, 10, '#ffe033');
      renderer.triggerPressAnim();
      openMaturationModal(p, true);
      return;
    }
    const hasOwnPress = sim.computeMachineCapacities(G).hasOwnPress;
    const canCoat = (!p.treatmentId || p.treatmentId === 'none') && G.money >= 150;
    const pressNote = hasOwnPress
      ? '自社プレス機で即トライ開始できます！'
      : '⚠ <b>自社トライプレス未導入</b>のため、外部プレス賃借料（<b>-15万/週</b>）が発生します。';
    const choices = [
      { label: '気合を入れて初ショット！（自動玉成）', cls: 'orange', onClick: () => {
        triggerCutin('初ショット!!', p.title);
        renderer.addSparks(2.5, 2.0, 10, '#ffe033');
        renderer.triggerPressAnim();
      }},
      { label: `📐 測定表・手動玉成を開く（精度${meas.shownAcc}%）`, cls: 'teal', onClick: () => {
        openMaturationModal(p, true);
      }}
    ];
    if (canCoat) {
      choices.push({ label: '急きょ表面処理を追加(150万 / 寿+20)', cls: 'green', onClick: () => {
        G.money -= 150; p.extraCost = (p.extraCost || 0) + 150;
        p.treatmentId = 'nitride'; p.stats.dura += 20; p.stats.form += 8;
        showToast('✨ ガス軟窒化処理を追加！');
      }});
    }
    openEventCard('🔨', `緊張の初ショット！（${p.title}）`,
      `金型が組み上がりました！不具合: <b>${p.bugs}件</b> ／ 初回製品精度: <b>${meas.shownAcc}%</b>（要求 ${meas.effReqAcc}%）<br>${pressNote}`,
      choices, '★1小物は自動で玉成＆納品できます。測定表から手動調整も可能です！');
  }

  function openMaturationModal(p, isFirstShot = false) {
    if (!p || p.type !== 'main' || p.phase !== 'tryout') return;
    const m = sim.ensureMaturation(G, p);
    const meas = sim.inspectMeasurements(G, p);
    const kh = sim.computeMaturationKnowhow(G, p.partId, p.oemId, p.methodId);
    const tp = sim.getWeeklyTryThroughput(G);
    const hasOwnPress = sim.computeMachineCapacities(G).hasOwnPress;
    const isOk = p.bugs === 0 && meas.shownAcc >= meas.effReqAcc && !(m.busyWeeks > 0 && m.pendingEffect);
    const sumCls = isOk ? 'ok' : (meas.ngCount > 0 ? '' : 'warn');
    const fillW = Math.max(4, Math.min(100, meas.shownAcc));
    const reqPos = Math.max(10, Math.min(98, meas.effReqAcc));
    const overBudget = m.matCost > m.matBudget && m.matBudget > 0;
    const canCoat = isFirstShot && (!p.treatmentId || p.treatmentId === 'none') && G.money >= 150;

    const leadRow = !p.phaseLeads?.tryout
      ? `<div class="ops" style="margin:5px 0;"><b>玉成リーダー未指名</b><div class="pill-grid" style="margin-top:3px;">` +
        G.staff.map(s => {
          const lp = sim.previewLead(s, 'tryout');
          return `<button class="pick-btn" data-mat-lead="${s.id}">${escHtml(s.name)} (${lp.mult.toFixed(2)}倍)</button>`;
        }).join('') + `</div></div>`
      : `<div class="item-sub" style="margin:3px 0;">玉成リーダー：<b>${escHtml(p.phaseLeads.tryout.name)}</b>（${(p.leadMult || 1).toFixed(2)}倍）</div>`;

    const khNote = kh.lostTacitCount > 0
      ? `<div class="mat-kh-note lost">⚠ 退職者により暗黙知の一部が喪失（現ノウハウ <b>+${kh.knowhowBonus}%</b> / ${G.manual ? '標準書で85%保全' : kh.hasReport ? '対策書で65%保全' : '形式知35%のみ'}）</div>`
      : (kh.sameCount > 0 || kh.knowhowBonus > 0
        ? `<div class="mat-kh-note">📘 見込みノウハウ蓄積：<b>+${kh.knowhowBonus}%</b>（同型経験 ${kh.sameCount}件 / 初回精度 ${m.acc0}%）</div>`
        : `<div class="mat-kh-note">🆕 初挑戦の金型（見込みノウハウ +0%）。玉成・納品実績が次回以降の初回精度を底上げします。</div>`);

    const rowsHtml = meas.items.map(it => {
      const judIco = it.status === 'ok' ? '🟢' : (it.status === 'warn' ? '🟡' : '🔴');
      const judTxt = it.status === 'ok' ? '合格' : (it.status === 'warn' ? '注意' : '改修');
      return `<tr class="meas-row ${it.status}">
        <td>${escHtml(it.name)}${it.hint ? `<span class="meas-hint">推奨:${it.hint}</span>` : ''}</td>
        <td>${escHtml(it.spec)}</td>
        <td class="val">${escHtml(it.valueText)}</td>
        <td class="jud">${judIco}${judTxt}</td>
      </tr>`;
    }).join('');

    const modeBtns = [['auto', '自動おまかせ'], ['semi', '要所のみ手動'], ['manual', 'じっくり手動']].map(([k, lbl]) =>
      `<button class="pick-btn ${m.mode === k ? 'selected' : ''}" data-mat-mode="${k}">${lbl}</button>`
    ).join('');

    const methodsHtml = data.MATURATION_METHODS.map(def => {
      const q = sim.getMaturationMethodQuote(G, p, def.id);
      const isConc = def.id === 'concession';
      const busyLock = m.busyWeeks > 0 && !isConc;
      const fundLock = G.money - q.cost < sim.getFactory(G).creditLimit;
      let disReason = '';
      if (isConc) {
        if (m.concession) disReason = '承認済';
        else if (p.bugs > 0) disReason = '要不具合0';
        else if (meas.ngCount > 0) disReason = '🔴残あり';
      } else if (m.busyWeeks > 0) {
        disReason = `残${m.busyWeeks}週`;
      } else if (fundLock) {
        disReason = '資金不足';
      }
      const timeTxt = isConc
        ? `1週・成功率${Math.round(q.successProb * 100)}%`
        : (q.instant ? `今週枠(即試打 ${m.slotsUsed}/${tp})` : `${q.weeks}週`);
      const costTxt = q.cost ? `${q.cost}万` : '無料';
      return `<div class="mat-method-card ${isConc ? 'concession' : ''}">
        <div class="item-info">
          <div class="item-name">${def.name} <span class="tag tag-b">${timeTxt}</span></div>
          <div class="spot-desc">${def.desc}</div>
        </div>
        <button class="btn ${isConc ? 'orange' : (q.lightSlot ? 'teal' : 'green')}" data-mat-method="${def.id}" ${busyLock || fundLock || !!disReason ? 'disabled' : ''}>${disReason || costTxt}</button>
      </div>`;
    }).join('');

    const logsHtml = (m.logs || []).length
      ? `<details class="ledger" style="margin-top:6px;"><summary>玉成・再トライ履歴（${m.logs.length}件）</summary>` +
        m.logs.slice().reverse().map(l => `<div class="ledger-line"><span>W${l.week} ${escHtml(l.name)}${l.note ? '<br>' + escHtml(l.note) : ''}</span><b>${l.cost ? '-' + l.cost + '万 / ' : ''}${l.accAfter}%</b></div>`).join('') +
        `</details>`
      : '';

    const footBtns = [
      isOk ? `<button class="btn green full" id="btn-mat-approve">🚚 客先承認を受ける（出荷・監査へ）</button>` : '',
      canCoat ? `<button class="btn orange full" id="btn-mat-coat">✨ 急きょ表面処理を追加(150万 / 寿+20)</button>` : '',
      `<button class="btn gray full" id="btn-mat-close">${m.busyWeeks > 0 ? '工場へ戻って完了を待つ' : '閉じる（工場で時間を進める）'}</button>`
    ].filter(Boolean).join('');

    openModal(`製品測定・玉成`,
      `<div class="item-sub" style="font-weight:700;margin-bottom:4px;">${escHtml(p.title)}</div>
       <div class="mat-summary ${sumCls}">
         <div class="mat-head-row">
           <span>製品精度 <span class="mat-acc-big">${meas.shownAcc}%</span> / 要求 <b>${meas.effReqAcc}%</b>${m.concession ? '<span class="tag tag-s">特採</span>' : ''}</span>
           <span class="tag ${p.bugs > 0 ? 'tag-e' : 'tag-a'}">${p.bugs > 0 ? `不具合 残${p.bugs}件` : '成形不具合 0件'}</span>
         </div>
         <div class="mat-bar-wrap"><div class="mat-bar-fill ${isOk ? 'ok' : ''}" style="width:${fillW}%"></div><div class="mat-req-line" style="left:${reqPos}%" title="客先要求ライン"></div></div>
         <div class="mat-kpi-row">
           <span class="kpi-chip time">トライ T${m.tryCount}</span>
           <span class="kpi-chip ${overBudget ? 'lack' : 'cost'}">玉成費 ${m.matCost}万${m.matBudget ? '/' + m.matBudget + '万' : ''}</span>
           <span class="kpi-chip rp">${hasOwnPress ? `自社週${tp}回` : '外部借用 週1回(-15万/週)'}</span>
           <span class="kpi-chip ${meas.hasCmm ? 'ok' : 'warn'}">${meas.hasCmm ? 'CMM正確' : meas.exact ? '客先実測済' : '測定誤差±3%'}</span>
         </div>
         ${m.busyWeeks > 0 ? `<div class="allocation warn" style="margin-top:5px;">⏳ ${escHtml(m.busyLabel || '作業中')}（残り${m.busyWeeks}週）</div>` : ''}
       </div>
       ${khNote}
       ${leadRow}
       <table class="meas-table">
         <thead><tr><th>測定項目</th><th>規格</th><th style="text-align:right;">測定値</th><th style="text-align:center;">判定</th></tr></thead>
         <tbody>${rowsHtml}</tbody>
       </table>
       <div class="sec-title">玉成の進め方（おまかせ切替）</div>
       <div class="mat-mode-bar">${modeBtns}</div>
       <div class="sec-title">玉成手法を選択（再トライ → 再測定）</div>
       <div class="card-list">${methodsHtml}</div>
       ${logsHtml}`,
      footBtns, true, isOk ? '客先要求をクリア！承認出荷できます' : '赤(要改修)を潰して要求精度へ引き上げましょう');
    mFoot.classList.add('stack');

    document.getElementById('btn-mat-approve')?.addEventListener('click', () => {
      SFX.tap();
      const res = sim.approveMaturationDelivery(G, p.id);
      if (res.ok) {
        saveGame();
        openAuditModal(res.done);
      } else if (res.bounced) {
        SFX.alarm();
        showToast(`⚠ ${res.reason}`);
        saveGame(); updateHUD(); openMaturationModal(p);
      } else {
        SFX.bug(); showToast(res.reason);
      }
    });
    document.getElementById('btn-mat-coat')?.addEventListener('click', () => {
      G.money -= 150; p.extraCost = (p.extraCost || 0) + 150;
      p.treatmentId = 'nitride'; p.stats.dura += 20; p.stats.form += 8;
      SFX.fanfare(); showToast('✨ ガス軟窒化処理を追加！');
      saveGame(); updateHUD(); openMaturationModal(p, false);
    });
    document.getElementById('btn-mat-close')?.addEventListener('click', () => { SFX.tap(); closeModal(); });
    mBody.querySelectorAll('[data-mat-lead]').forEach(btn => btn.addEventListener('click', () => {
      const sid = parseInt(btn.dataset.matLead, 10);
      if (sim.assignPhaseLead(G, p, 'tryout', sid)) {
        SFX.tap(); saveGame(); showToast(`玉成リーダーを指名しました`); openMaturationModal(p, isFirstShot);
      }
    }));
    mBody.querySelectorAll('[data-mat-mode]').forEach(btn => btn.addEventListener('click', () => {
      SFX.tap();
      sim.setMaturationMode(G, p.id, btn.dataset.matMode);
      saveGame(); openMaturationModal(p, false);
    }));
    mBody.querySelectorAll('[data-mat-method]').forEach(btn => btn.addEventListener('click', () => {
      const mid = btn.dataset.matMethod;
      SFX.tap();
      const res = sim.applyMaturationMethod(G, p.id, mid);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      if (mid === 'concession') {
        if (res.concessionApproved) { SFX.fanfare(); showToast(`🤝 特採承認！要求精度 ${res.effReqAcc}% に緩和`); }
        else { SFX.bug(); showToast(`💢 ${res.reason}`); }
      } else if (res.instant) {
        SFX.fix();
        showToast(`📐 精度 +${res.gainApplied}% → ${res.acc}%${res.sideEffect ? `（⚠${res.sideEffect}）` : ''}`);
      } else {
        SFX.build();
        showToast(`🔧 ${sim.getMaturationMethod(mid).name}に着手（${res.weeks}週後に再測定）`);
      }
      saveGame(); updateHUD();
      if (res.queued) closeModal();
      else openMaturationModal(p, false);
    }));
  }

  /* ==================== NEW PROJECT / SPOT / PROCURE ==================== */
  // Inline introductions never interrupt production or advance a tutorial gate.
  function introduce(key, message) {
    if (G.detailedMenus || G.guidesSeen.includes(key)) return '';
    G.guidesSeen.push(key);
    saveGame();
    return `<div class="coach" data-guide="${key}"><b>秘書</b> ${message}</div>`;
  }

  function signed(n) { return (n >= 0 ? '+' : '') + n + '万'; }

  function incidentDetails(p) {
    const entries = p.incidentLog || [];
    if (!entries.length && !p.reworkCost) return '';
    const other = p.reworkCost - entries.reduce((sum, e) => sum + e.cost, 0);
    const lines = entries.map(e => `<div class="ledger-line"><span>着手${e.week}週後　${escHtml(e.title)}<br>${escHtml(e.action)}</span><b>${e.cost}万</b></div>`).join('');
    return `<details class="ledger"><summary>手戻り明細　${p.reworkCost}万</summary>${lines}
      ${other > 0 ? '<div class="ledger-line">その他の手戻り・プレス賃借等<b>' + other + '万</b></div>' : ''}</details>`;
  }

  function openProfit(p) {
    const q = sim.computeProjectQCD(G, p);
    const lines = [
      ['契約額', p.baseContractPay + '万'],
      ['品質・相性・納期などの補正', signed(q.estRevenue - p.baseContractPay)],
      ['予想売上', q.estRevenue + '万'],
      ['材料・処理費', p.materialCost + '万'], ['外注・追加費', p.extraCost + '万'],
      ['労務費（見込み含む）', (p.laborCostAcc + q.totalCost - q.spentCost) + '万'],
      ['手戻り・賃借', p.reworkCost + '万'], ['予想原価', q.totalCost + '万']
    ];
    openModal('予想粗利の内訳', `<b>${escHtml(p.title)}</b>
      <div class="profit-note">予想粗利 <strong>${signed(q.estProfit)}</strong>
      ${Number.isFinite(p.initialProfit) ? '受注時比 ' + signed(q.estProfit - p.initialProfit) : ''}</div>
      ${lines.map(([k,v]) => '<div class="ledger-line">' + k + '<b>' + v + '</b></div>').join('')}
      ${p.maturation ? `<div class="ledger-line">うち玉成費（目標予算 ${p.maturation.matBudget}万）<b>${p.maturation.matCost}万 ／ T${p.maturation.tryCount}・${p.maturation.acc}%</b></div>` : ''}
      ${incidentDetails(p)}<p>予想粗利は売上から原価を引いた金額です。着手金は売上の一部です。</p>`);
  }

  const dieStates={active:'稼働',stored:'保管',repair:'修理中',shipping:'移管中',transferred:'移管済',scrapped:'廃型'};
  function dieReport(h) {
    const rows=sim.variance(h), q=h.quoteAtOrder;
    const names={design:'設計',machining:'加工',finishing:'仕上げ',tryout:'トライ・玉成'};
    const mt = h.maturation;
    const matLine = mt
      ? `<div class="item-sub">📐 初回精度 <b>${mt.acc0}% → 最終 ${mt.accFinal}%</b>（要求${mt.effReqAcc}%${mt.concession ? '・特採' : ''}） ／ トライ <b>${mt.tryCount}回</b>（${mt.matWeeks}週） ／ 玉成費 <b>${mt.matCost}万</b>${mt.matBudget > 0 && mt.matCost > mt.matBudget ? `（予算超過 −${mt.matCost - mt.matBudget}万）` : ''}</div>`
      : '';
    const work=Object.entries(names).map(([k,name])=>{
      const w=h.workByPhase?.[k], lead=h.phaseLeads?.[k];
      if (!w && !lead) return '';
      const people=Object.values(w?.byStaff||{}).map(a=>escHtml(a.name)+' '+a.weeks+'週');
      return `<div><b>${name}</b> ${lead?'指名 '+escHtml(lead.name)+(G.retirees.some(r=>r.id===lead.staffId)?'（退職）':''):''}
        ${w?`${w.personWeeks}人週 ／ 待ち ${w.vendorWaitWeeks+w.holdWeeks+w.unstaffedWeeks}週`:''}
        <div class="item-sub">${people.join('、')}</div></div>`;
    }).join('');
    return `<div class="ops">${q?`<b>予想 ${signed(q.profit)} → 実績 ${signed(h.profit)}</b>
      <details class="variance"><summary>差額 ${signed(h.profit-q.profit)} ／ ${rows[0][1]<0?'最大の減益要因は'+rows[0][0]:'減益要因なし'}</summary>
      ${rows.map(([k,v])=>`<div class="ledger-line">${k}による増減<b>${signed(v)}</b></div>`).join('')}
      ${incidentDetails(h)}</details>`:'受注時の見積記録なし'}
      ${matLine}
      ${(h.risks||[]).filter(r=>r.prevented||r.repeated).map(r=>`<div class="item-sub">${escHtml(r.dieId)} ／ ${r.prevented?'対策書で再発防止':'再発'}　${escHtml(sim.getShopIncident(r.id).title)}</div>`).join('')}
      ${h.buyerNote?`<div class="item-sub">${escHtml(h.buyerNote)}</div>`:''}
      ${q?.referredBy?`<div>${escHtml(q.referredBy)}氏の紹介 ／ 元の型 ${escHtml(q.sourceDie)}</div>`:''}
      <details><summary>${escHtml(h.dieId)} 工程・担当記録</summary>
      ${escHtml(sim.getPolicy(h.policyId).name)} ／ ${escHtml(sim.getTreatment(h.treatmentId).name)}
      ${q?.marketPct!=null?`<div>受注時の景気補正 ${q.marketPct}% ／ 売上倍率 ×${q.premium}</div>`:''}
      ${q?`／ 納期${q.deadlineWeeks}週 ${q.negotiatedBy?escHtml(q.negotiatedBy)+'氏と交渉':''}`:''}
      ／ ${h.delayed?h.delayWeeks+'週遅延':'納期内'}
      ${work||'<div>担当記録なし</div>'}</details>${q?'':incidentDetails(h)}</div>`;
  }
  const vendorLabels={normal:'通常',raised:'値上げ',crisis:'後継者不足',backed:'承継支援済',owned:'子会社',closed:'倒産'};
  const modes={easy:'ゆったり',standard:'標準',hard:'挑戦'};
  function marketSummary() {
    const m=sim.market(G);
    return `<div class="market-strip"><b>${m.name}</b>　新規単価 ${m.percent>0?'+':''}${m.percent}% ／ ${m.weeks}週後に${m.next.name}
      ${m.serviceGap<12?`<div>修理・補給の依頼増 ／ 最短${m.serviceGap}週ごと・同じ型は対応後${m.repeatGap}週から</div>`:''}
      ${G.activeTrend?`<div>${escHtml(G.activeTrend.name)}　${escHtml(G.activeTrend.desc)}</div>`:''}</div>`;
  }
  function qualityCards(items) {
    return items.map(x=>`<div class="ops"><b>${escHtml(x.dieId)}　${escHtml(x.title)}</b>
      <div class="item-sub">前回 ${escHtml(x.action)} ／ ${x.cost}万</div>
      <div>対策　${x.check}</div>
      ${x.report?`<div class="allocation">標準化済み ／ 適用 ${x.report.uses}件</div>`:
        `<button class="btn green" data-report="${escHtml(x.key)}" ${G.rp<6?'disabled':''}>対策書を作る −6P${G.rp<6?'（研究P不足）':''}</button>`}
      </div>`).join('');
  }
  function qualityPanel() {
    const items=sim.lessons(G);
    return `<div class="ops">研究 ${G.rp}P ／ 対策済み ${Object.keys(G.reports).length}件<br>
      同じ方式・部品では、該当工程で未対策のトラブルごとに35%で再発します。対策書で再発を防ぎ、次の設計に流用すると初期進捗＋5%（重複なし）。</div>
      ${qualityCards(items)||'<p>納品後に、再発対策の対象となるトラブルがここに並びます。</p>'}`;
  }
  function supplyPanel() {
    return `<div class="item-sub">加工を3回頼むと次回から15%値上げ。5回で承継の相談が届きます。支援期限は24週です。</div>`+
      sim.vendors.map((v,i)=>{
        const a=sim.vendorInfo(G,i), stats=G.vendorStats[i], closed=a.state==='closed', cost=closed?500:380;
        const action=(key,label,price)=>`<button class="btn green" data-supply="${key}" data-index="${i}" ${G.money<price?'disabled':''}>${label} −${price}万${G.money<price?'（資金不足）':''}</button>`;
        return `<div class="ops"><b>${a.name} ／ ${vendorLabels[a.state]}</b>
          <div>発注${stats?.orders||0}件 ／ ${closed?'新規発注停止':`単価${Math.round(a.rate*100)}% ・ 誤報率${a.risk}%`}</div>
          ${a.state==='crisis'?`<div class="allocation warn">あと${a.remaining}週で倒産。育成支援で元の単価に戻り、誤報率は半減します。</div>${action('support','後継者を育成',120)}`:''}
          ${closed||a.state==='crisis'?`買収後は元の単価の75%、誤報なし。${action('buy',closed?'事業を買収して再開':'事業買収',cost)}`:''}</div>`;
      }).join('');
  }
  function successionPanel() {
    if (G.successor) return `<div class="ops"><b>二代目社長　${escHtml(G.successor.name)}</b><br>${journalDate(G.successor.week)} 就任 ／ 創業者は会長へ。現場の仕事も継続します。</div>`;
    if (!G.cleared15 || G.year>=30) return '<p>15年目の総括から29年目の末まで、社員を二代目社長に指名できます。</p>';
    return `<div class="ops">創業者は会長に。二代目は現場を兼務し、退職・独立はできません。承継は一度限りです。担当3型以上なら研究＋30P、それ以外は＋10P。続投も可能です。</div>`+
      G.staff.map(s=>{
        const c=sim.career(G,s), pending=G.departure?.id===s.id;
        return `<details class="ops"><summary>${escHtml(s.name)} ／ ${c.title} ・ 担当${c.count}型</summary>
          <button class="btn red" data-president="${s.id}" ${pending?'disabled':''}>${pending?'退職・独立を予約中':'二代目に決定 ＋'+(c.count>=3?30:10)+'P'}</button></details>`;
      }).join('');
  }
  function standings() {
    return `<div class="sec-title">歴代成績 ／ 上位10件</div>${G.rankings.map((a,i)=>`<div class="ledger-line"><span>${i+1}位 ${escHtml(a.name)}<br>${a.round}周目・${a.year}年 ／ ${modes[a.mode]} ／ ${a.deliveries}型</span><b>${a.score.toLocaleString()}点</b></div>`).join('')||'15年目と30年目の総括で記録します。'}`;
  }
  function financePanel() {
    const cash=sim.monthlyCash(G), limit=sim.getFactory(G).creditLimit;
    const due=G.projects.filter(p=>p.type==='main' && sim.computeProjectQCD(G,p).estRemWeeks>p.deadlineWeeks-p.elapsedWeeks);
    const worn=G.placed.filter(p=>p.cond<60);
    return `${sim.menuAccess(G).market?marketSummary():''}<div class="ops"><b>次の月初まで${5-G.week}週 ／ 固定費と返済のみ</b>
      <div class="ledger-line">給与・維持費<b>−${cash.fixed}万</b></div>
      <div class="ledger-line">赤字利息・返済<b>${cash.interest+cash.repayment?'−':''}${cash.interest+cash.repayment}万</b></div>
      <div class="allocation ${cash.after<0?'warn':''}">支払後 ${cash.after}万 ／ 与信下限 ${limit}万${cash.after<limit?'　与信超過の恐れ':''}</div>
      ${G.loan?'運転資金の返済残 '+G.loan+'万 ／ 月28万':`固定費2か月分未満で融資可能。月28万×12回、返済総額336万。
      <button class="btn green" id="borrow" ${G.money>=cash.fixed*2?'disabled':''}>運転資金を借りる ＋300万</button>`}</div>
      <div class="ops">納期超過の見込み ${due.length}件 ／ 性能低下中の設備 ${worn.length}台
      ${due.map(p=>`<div>${escHtml(p.dieId)} ${escHtml(p.title)}</div>`).join('')}
      ${worn.length?'<div>工場で点検や強化を検討しましょう。</div>':''}</div>
      ${standings()}`;
  }
  function openDesk(tab='cash') {
    const pages={cash:['資金',financePanel],quality:['対策書',qualityPanel],supply:['外注先',supplyPanel],ceo:['承継',successionPanel]};
    const access=sim.menuAccess(G);
    for (const key of ['quality','supply','ceo']) if (!access[key]) delete pages[key];
    if (!pages[tab]) tab='cash';
    const tabs=Object.entries(pages).map(([id,[name]])=>`<button class="tab-btn ${tab===id?'active':''}" data-desk="${id}">${name}</button>`).join('');
    openModal('経営会議',`<button class="plain-link" id="to-menu">‹ 経営に戻る</button><div class="story-head"><b>${escHtml(G.companyName)}</b><br>${G.year}年目・${modes[G.mode]} ／ 資金${G.money}万 ／ 研究${G.rp}P</div>
      ${Object.keys(pages).length>1?`<div class="tabs-bar desk-tabs">${tabs}</div>`:''}${pages[tab][1]()}`,'',true,'上部の資金表示からも開けます');
    document.getElementById('to-menu').onclick=openManagement;
    const act=change=>{
      const y=mBody.scrollTop;
      commitOps(change,()=>{openDesk(tab);mBody.scrollTop=y;});
    };
    mBody.querySelectorAll('[data-desk]').forEach(b=>b.onclick=()=>openDesk(b.dataset.desk));
    mBody.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>act(g=>sim.writeReport(g,b.dataset.report)));
    mBody.querySelectorAll('[data-supply]').forEach(b=>b.onclick=()=>act(g=>sim.manageVendor(g,+b.dataset.index,b.dataset.supply)));
    mBody.querySelectorAll('[data-president]').forEach(b=>b.onclick=()=>act(g=>sim.handOver(g,+b.dataset.president)));
    document.getElementById('borrow')?.addEventListener('click',()=>act(sim.borrow));
  }

  function quoteQuality(d,all) {
    if (!all.length) return '';
    const open=all.filter(a=>!a.report).length;
    return `<details id="quote-risk" class="ops"><summary>未対策${open}件 ／ ${open?'各35%で再発':'全件対策済み'}${sim.designReuse(G,d)?'・設計流用＋5%':''}</summary>
      同じ方式・部品の記録 ／ 研究${G.rp}P
      ${qualityCards(all)}</details>`;
  }
  function growthHint(d) {
    if (G.year < 3 || d.oemId !== 'g1' || sim.getPart(d.partId).stars !== 1) return '';
    const count = G.history.filter(h => h.oemId === d.oemId && h.partId === d.partId).length;
    if (count < 3) return '';
    const message = !sim.computeMachineCapacities(G).hasOwnPress
      ? `外部プレスは週15万。小型トライプレス機（${sim.getFacility('press').cost}万）を置くと、賃借料が不要になり★2のドアインナパネルも狙えます。`
      : G.unlockedParts.inner_panel ? '自社プレスを活かして、★2のドアインナパネルと粗利・納期を比べてみましょう。' : '';
    return message ? `<div class="ops" id="growth-hint"><b>同じ部品を${count}型納品済み</b><br>${message}</div>` : '';
  }
  function reference(d,forecast) {
    const h=sim.previousDie(G,d);
    if (!h) return '';
    const result = h.reworkCost ? `手戻り ${h.reworkCost}万` : `粗利 ${signed(h.profit)}`;
    const mt = h.maturation;
    const oem = sim.getOem(d.oemId), part = sim.getPart(d.partId);
    const kh = sim.computeMaturationKnowhow(G, d.partId, d.oemId, d.methodId);
    const pred = sim.computeInitialAccuracy(G, { ...d, comboRank: sim.getComboRank(d.methodId, d.partId), stats: {} });
    const reqAcc = sim.computeTargetAccuracy(oem, part);
    const matPreview = mt
      ? `<div class="mat-kh-note ${kh.lostTacitCount > 0 ? 'lost' : ''}">📐 前回玉成：初回<b>${mt.acc0}% → 最終${mt.accFinal}%</b> ／ トライ<b>${mt.tryCount}回</b> ／ 玉成費<b>${mt.matCost}万</b>${mt.matBudget > 0 && mt.matCost > mt.matBudget ? `（見積超過 −${mt.matCost - mt.matBudget}万）` : ''}<br>💡 今回予測：初回精度 <b>${pred.acc0}%</b>（見込み技術 +${kh.knowhowBonus}% ／ 要求 ${reqAcc}%）${kh.lostTacitCount > 0 ? ' ※退職により暗黙知低下' : ''}</div>`
      : '';
    return `<details class="ops" id="previous"><summary>前回 ${h.dieId} ／ ${result}</summary>
      ${h.reworkCost?`<b>同じ手戻りが出た場合の粗利 ${signed(forecast.estProfit-h.reworkCost)}</b><br>今回の見積りには含みません。`:''}
      ${matPreview}
      ${dieReport(h)}</details>`;
  }

  function negotiationPanel(d) {
    const b=sim.buyer(G,d.oemId);
    const {normal,deal,difference,weeks}=sim.negotiation(G,d);
    const delta=`${signed(difference)} ／ 納期${weeks>0?'+':''}${weeks}週`;
    const action=weeks<0?'納期を縮めて増額':'金額を下げて納期を延長';
    return `<details class="ops deal" id="buyer-deal" ${d.negotiated?'open':''}>
      <summary>${d.negotiated?'適用中':'任意'}・${escHtml(b.name)}氏と交渉　${delta}</summary>
      ${buyerLine(d.oemId)}
      <div class="deal-grid"><span>受注額</span><b>${normal.baseContractPay}万 → ${deal.baseContractPay}万</b>
      <span>納期</span><b>${normal.deadlineWeeks}週 → ${deal.deadlineWeeks}週</b></div>
      <div class="item-sub">${weeks<0?'短納期を守ると個人信頼＋2（通常＋1）':'納期に余裕がほしいときに。納期厳守で個人信頼＋1'} ／ 遅延−1。信頼が上がると将来の指名案件につながります。</div>
      <button type="button" class="btn ${d.negotiated?'gray':''} full" aria-pressed="${!!d.negotiated}" id="negotiate">${d.negotiated?'通常条件に戻す':action+'（'+delta+'）'}</button>
      ${d.negotiated?'':'<button class="plain-link" id="keep-terms">通常条件のまま閉じる</button>'}
    </details>`;
  }
  function commitOps(change,again) {
    const next=structuredClone(G);
    if (!change(next)) return showToast('現在の条件では実行できません');
    if (!saveGame(next)) return showToast('保存できないため変更を保留しました');
    G=next;
    updateHUD();
    again();
  }
  function buyerLine(id) {
    const b=sim.buyer(G,id);
    return `<b>${b.role}・${b.name}氏</b>　個人信頼 ${b.score}/5
      <div class="item-sub">${b.want} ／ 交代まで${b.until-sim.weekIndex(G)}週${b.role==='購買課長'?' ／ 交渉優遇中':''}</div>`;
  }
  function contactsPanel() {
    const rows=Object.values(G.contacts).filter(c=>c.moved).reverse().map(c=>{
      const status=c.outcome?({accept:'受注 '+c.orderId,decline:'辞退',expire:'期限満了'})[c.outcome]:
        G.referral?.key===c.key?'指名案件あり':c.destination?
          (G.unlockedOems[c.destination]?'紹介待ち':'転職先の認定が必要'):c.score>=2?'異動後の近況待ち':'社内異動';
      return `<div class="buyer-history"><b>${escHtml(c.name)}氏 ・ 信頼${c.score}/5</b>　納期内${c.onTime}/${c.orders}件<br>
        ${sim.getOem(c.origin).makerName}${c.destination?' → '+sim.getOem(c.destination).makerName:''}
        <div class="item-sub">${escHtml(status)}</div></div>`;
    }).join('');
    return `<details class="ops" id="buyers"><summary>取引先の人脈 ／ 歴代の担当者</summary>
      納期内で個人信頼＋1（短納期交渉時は＋2）、遅延で−1。信頼2で購買課長に昇進すると、交渉時の単価補正が5ポイント上がります。
      信頼2以上で異動した担当者から、12週後以降に転職先の指名案件が届きます。転職先の認定が必要です。
      ${rows||'<p>異動した担当者はまだいません。</p>'}</details>`;
  }
  function referralPanel() {
    const a=G.referral;
    if (!a) return '';
    const c=G.contacts[a.key], t=a.terms, d=a.draft;
    const {cash,reason,forecast}=sim.referralQuote(G);
    return `<section class="ops referral">
      <div class="referral-title">指名案件 ／ 回答まで${a.expires-sim.weekIndex(G)}週</div>
      <b>${sim.getOem(d.oemId).makerName} ・ ${escHtml(c.name)}氏</b>
      <p>「${sim.getOem(c.origin).makerName}でお世話になった${escHtml(c.name)}です。${escHtml(a.source)}の時と同じ型を、転職先でもお願いできませんか？」</p>
      <b>${sim.getMethod(d.methodId).name} × ${sim.getPart(d.partId).name}</b>
      <div class="item-sub">${sim.getOem(d.oemId).materialLabel} ／ 標準方針・処理なし ／ 通常枠1件</div>
      <div class="ledger-line">契約額（指名＋15%込み）<b>${t.baseContractPay}万</b></div>
      <div class="ledger-line">納期 ${t.deadlineWeeks}週<b>${forecast?'所要予想 '+forecast.estRemWeeks+'週':'満枠'}</b></div>
      <div class="ledger-line">着手金 ＋${t.upfrontPay}万<b>材料 −${t.materialCost}万</b></div>
      <div class="ledger-line">受注後 ${cash}万${forecast?`<b>予想粗利 ${signed(forecast.estProfit)}</b>`:''}</div>
      <button class="btn orange full" data-refer="accept" ${reason?'disabled':''}>${reason||'指定条件で受注・設計へ'}</button>
      <button class="btn gray full" data-refer="decline">見送る（信用低下なし）</button>
    </section>`;
  }
  function serviceChoices(o,spare,cap) {
    const shop=sim.partner(G,o.dieId);
    const fee=shop && sim.partnerCost(o.terms,shop);
    const t=o.terms, preview=cap?sim.previewService(G,o):null;
    const changes=preview?.affected.map(p=>`<div>${escHtml(p.name)} ${p.before}→${p.after}人
      ${p.left==null?'':p.left<0?'遅延'+(-p.left)+'週':'納期まで'+p.left+'週'}</div>`).join('');
    const row=(mode,label,cost,reason)=>`<button class="btn full ${mode==='internal'?'green':'orange'}" data-service="${mode}" data-order="${o.id}" ${reason?'disabled':''}>
      <span>${label}</span><strong>差引 ${signed(t.pay-cost)}</strong>
      <small>支出 −${cost}万 ／ 支払後 ${G.money-cost}万${reason?'（'+reason+'）':''}</small></button>`;
    return `<div class="allocation ${!preview?.staff||changes?'warn':''}">${!cap?'社内枠が満杯です':!preview.staff?
      '次週は担当0人。社内で受ける場合は社員の割当を変更してください。':
      '次週の社内作業 '+preview.staff+'人・1枠使用'+(changes||' ／ 他案件の減員なし')}</div>
      ${row('internal','社内 '+t.weeks+'作業週',t.cost,!cap?'満枠':spare<t.cost?'資金不足':'')}
      ${row('external','外注 2週・20%で4週',t.outside,spare<t.outside?'資金不足':'')}
      ${shop?row('partner',escHtml(shop.name)+' 2週確約',fee,spare<fee?'資金不足':''):''}
      <div class="item-sub">差引は報酬から今回の支出を引いた額です。給与・維持費は別途かかります。</div>`;
  }
  function servicePanel() {
    const spare=G.money-sim.getFactory(G).creditLimit;
    return G.serviceOrders.filter(o=>['offered','accepted'].includes(o.state)).map(o=>{
      const h=G.history.find(h=>h.dieId===o.dieId), t=o.terms;
      const cap=sim.canAcceptProject(G,false);
      const left=o.weeksLeft??G.projects.find(p=>p.serviceOrderId===o.id)?.weeksLeft;
      return `<div class="ops"><b>${t.kind} ${o.dieId} ／ 完了時 ＋${t.pay}万</b><br>${escHtml(h.title)}
        ${o.state==='accepted'?`<div>${o.partnerName?escHtml(o.partnerName):o.mode==='external'?'外注':'社内'} 残り${left}週 ／ 支払済 ${o.cost}万</div>`:
        `<div>回答まで${o.expiresWeek-sim.weekIndex(G)}週 ・ ${t.basis}</div>
        <details><summary>前回の記録を見る</summary>${dieReport(h)}</details>
        ${serviceChoices(o,spare,cap)}
        <button class="btn gray full" data-service="decline" data-order="${o.id}">断る（辞退・失効のペナルティなし）</button>`}</div>`;
    }).join('');
  }
  function dieActions(h) {
    const id=h.dieId, d=G.dies[id], t=G.transfer;
    const orders=G.serviceOrders.filter(o=>o.dieId===id);
    const logs=orders.map(o=>`<div>${o.terms.kind} ${({offered:'回答待ち',accepted:'対応中',settled:'完了',declined:'辞退',expired:'失効'})[o.state]}
      ${o.cost?'支出 −'+o.cost+'万':''} ${o.state==='settled'?'入金 ＋'+o.terms.pay+'万':''}</div>`).join('');
    const transfer=t?.dieId===id?`<div>${sim.routes[t.route].name} −${t.cost}万 ／ ${t.finished?
      (t.rust?'錆取り・再トライ':'現地トライ成功')+' ＋'+t.paid+'万':
      (sim.weekIndex(G)-t.started<2?'船便で輸送中':'現地トライ中')+' 残り'+(4-sim.weekIndex(G)+t.started)+'週'}</div>`:'';
    const available=['active','stored'].includes(d.state);
    return `<details class="ops"><summary>${id} ・ ${dieStates[d.state]} ／ 型台帳</summary>
      <b>修理・補給の精算済差引 ${signed(sim.serviceBalance(G,id))}</b>
      ${dieReport(h)}${d.storageCost?'保管費 −20万':''}${logs}${transfer}
      ${!available?'':sim.contracted(G,id)?'保全・量産契約中は移動できません':`
      <details><summary>保管・海外移管・廃型を検討</summary>
      保管すると補給品の依頼対象になります。移管・廃型後は修理できません。変更時は未回答の依頼が失効します。
      <b>海外移管は全ルート合計で1プレイにつき1件限りです。</b>
      ${t?'移管枠は使用済みです。':'海外移管は4週。現地トライ合格で＋260万、錆が出ると再処理後＋110万。'}
      ${Object.entries(sim.routes).filter(([k,r])=>!(r.risk&&t||k==='store'&&d.state==='stored')).map(([k,r])=>
        `<details><summary>${r.name} −${r.cost}万 ${r.risk?'／ 錆リスク'+r.risk+'%':''}</summary>
        ${r.risk?'<div class="allocation warn">この型を移管すると、今周回は他の型を海外移管できません。</div>':''}
        <button class="btn red full" data-move="${k}" data-die="${id}" ${G.money-r.cost<sim.getFactory(G).creditLimit?'disabled':''}>${G.money-r.cost<sim.getFactory(G).creditLimit?'資金不足':r.name+'を確定（取消不可）'}</button></details>`).join('')}
      </details>`}</details>`;
  }
  function journalDate(week) {
    return `${Math.floor(week/48)+1}年${Math.floor(week%48/4)+1}月${week%4+1}週`;
  }
  function openChronicle(person=0,back=openInfoModal) {
    const all=sim.chronicle(G);
    const people=[...G.staff,...G.retirees];
    const personName=people.find(s=>s.id===person)?.name;
    const rows=person?all.filter(e=>e.ids.includes(person)):all;
    openModal(person?'社員の歩み':'会社の歩み',`<div class="story-head">
      <b>${escHtml(personName||G.companyName)}</b><br>${person?'担当した納品と人材記録':`創業${G.year}年目 ／ 納品${G.history.length}件 ／ 在籍${G.staff.length}人`}</div>
      <div class="tabs-bar" id="story-filters">${['すべて','人材','会社','顧客','納品'].map((k,i)=>`<button class="tab-btn ${!i?'active':''}" data-category="${k}">${k}</button>`).join('')}</div>
      <div id="story-rows"></div>`,'<button class="btn full" id="story-back">戻る</button>',!G.activeEnding,'記録のある出来事を新しい順に表示します');
    const filter=key=>{
      document.getElementById('story-rows').innerHTML=rows.filter(e=>key==='すべて'||e.category===key).map(e=>
        `<div class="story-entry"><small>${journalDate(e.week)}　${escHtml(e.category)}</small><br>${escHtml(e.text)}</div>`).join('')||'<p>まだ記録がありません。</p>';
      mBody.querySelectorAll('[data-category]').forEach(b=>b.classList.toggle('active',b.dataset.category===key));
    };
    mBody.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>filter(b.dataset.category));
    document.getElementById('story-back').onclick=()=>back();
    filter('すべて');
  }

  function formerCard(r) {
    const reason=sim.rehireReason(G,r);
    const pending=r.called && !r.decision;
    const button=(key,label,why='')=>`<button class="btn full ${why?'gray':key==='pass'?'red':'green'}" data-alumni="${key}" data-id="${r.id}" ${why?'disabled':''}>${label}${why?'（'+why+'）':''}</button>`;
    const status=r.closed?'廃業':r.decision==='acquire'?'事業取得済':r.independent?'独立':'退職';
    return `<details class="ops" ${pending?'open':''}><summary>${pending?'☎ 経営相談 ／ ':''}${escHtml(r.name)} ・ ${status}</summary>
      ${journalDate(r.week)}に${r.independent?'独立':'退職'}
      <button class="plain-link" data-career="${r.id}">社員の歩み</button>
      ${pending?`<b>「社長、うちの加工所、資金がもう持ちません。相談に乗ってもらえませんか」</b>
        <p>会社資金 ${G.money}万。回答は一度だけです。閉じて後から決められます。</p>
        ${button('support','加工を発注 −120万 ／ 信頼＋8',G.money<120?'資金不足':'')}
        ${button('acquire','事業取得 −500万 ／ 全型の修理外注が通常より45万安く、2週確約',G.money<500?'資金不足':'')}
        ${button('pass','見送る ／ 廃業で今後の取引終了')}`:''}
      ${(!r.independent||pending)&&r.profile?button('rehire','再雇用 −80万 ／ 月給'+r.profile.sal+'万'+(pending?'・取引終了':''),reason):
        !r.profile?'旧記録のため再雇用できません':r.closed?'':r.decision==='acquire'?'全型を2週で修理できます。':'経験のある型は通常の外注より20万安く、2週で修理できます。'}
      </details>`;
  }
  function careerActions(s) {
    const c=sim.career(G,s);
    const name=id=>escHtml([...G.staff,...G.retirees].find(a=>a.id===id)?.name||'記録なし');
    const mentors=[...new Set(G.handoffs.filter(a=>a.to===s.id).map(a=>a.from))];
    const pupils=[...new Set(G.handoffs.filter(a=>a.from===s.id).map(a=>a.to))];
    return `<div class="career-bio">${c.age==null?'年齢記録なし':c.age+'歳'} ／ ${c.elapsed==null?'入社時期不明':'勤続'+Math.floor(c.elapsed/48)+'年'+Math.floor(c.elapsed%48/4)+'か月'}
       ／ 月給${s.sal}万<br>師匠 ${mentors.map(name).join('、')||'なし'} ／ 弟子 ${pupils.map(name).join('、')||'なし'}</div>
       ${G.detailedMenus || s.rank || mentors.length || pupils.length ?
         `<button class="plain-link" data-career="${s.id}">社員の歩み ・ 担当${c.count}型</button>` : ''}
       ${c.next?`<div>${c.next}の条件　担当${c.count} / ${c.needed}型${s.rank?'・後輩指導'+(pupils.length?'済':'が必要'):''}</div>
       <button class="btn green full" data-hr="promote" data-id="${s.id}" ${c.eligible?'':'disabled'}>${c.next}へ昇進 ／ 全能力＋3・月給＋3万</button>`:''}
       ${G.successor?.id!==s.id && s.rank && !G.departure && G.staff.length>1?`<details><summary>独立を支援する</summary>
       12週後に退社し、経験のある型の修理を通常の外注より20万安く、2週で引き受けます。退社まで取消可能です。
       <button class="btn orange full" data-hr="independent" data-id="${s.id}">12週後の独立を予約</button></details>`:''}`;
  }
  function openSuccession(focusId=0) {
    const owner=G.staff.find(s=>s.id===G.ownerId);
    const installed=sim.officeUpgrades.filter(o=>G.office[o.id]).map(o=>o.title);
    openModal('社員の歩み・技能継承',`${G.retirees.filter(r=>r.called&&!r.decision).map(formerCard).join('')}<div class="ops">研究 ${G.rp}P ／ 引き継ぎ ${G.handoffs.length}件<br>
      経験者か後任がいれば次回の社内修理は1週短縮。初めての師弟指導で後輩の調整＋2。退職・独立は12週前に予約します。</div>
      ${G.staff.map(s=>{
        const pending=G.departure?.id===s.id;
        const known=G.history.filter(h=>h.dieId && sim.knows(G,h,s));
        return `<details class="ops" data-profile="${s.id}" ${s.id===focusId?'open':''}><summary>${escHtml(s.name)} ・ ${G.successor?.id===s.id?'二代目社長':sim.career(G,s).title} ／ 経験・継承 ${known.length}型 ${pending?(G.departure.independent?'独立':'退職')+'まで'+(G.departure.week-sim.weekIndex(G))+'週':''}</summary>
        ${careerActions(s)}
        ${G.staff.filter(a=>sim.canTeach(G,s,a)).map(a=>
          `<button class="btn green full" data-hr="mentor" data-id="${s.id}" data-to="${a.id}" ${G.rp<8?'disabled':''}>${escHtml(a.name)}へOJT −8P</button>`).join('')||'引き継げる型はありません'}
        ${installed.length && s!==owner?`<button class="btn full" data-hr="owner" data-id="${s.id}">保守担当にする</button>`:''}
        ${pending || (G.successor?.id!==s.id && !G.departure && G.staff.length>1)?`<button class="btn gray full" data-hr="${pending?'retain':'notice'}" data-id="${s.id}">${pending?'予定を取り消す':'12週後の退職を予約'}</button>`:''}</details>`;
      }).join('')}
      <div class="ops"><b>業務改善 ／ 保守担当 ${escHtml(owner?.name||'未定')}</b><br>${installed.join('、')||'業務改善イベントで導入できます'}
      <br>標準書があれば担当退職時の保守費（8週間、外注加工ごとに10万）を防ぎ、経験者不在の修理も1週短縮。
      ${G.manual?'標準書作成済':owner?`<button class="btn green full" data-hr="manual" data-id="${owner.id}" ${G.rp<15?'disabled':''}>標準書を作る −15P</button>`:''}
      ${G.supportUntil>sim.weekIndex(G)?'保守費発生中 残り'+(G.supportUntil-sim.weekIndex(G))+'週':''}</div>
      ${G.retirees.filter(r=>!r.called||r.decision).map(formerCard).join('')}`,
      '<button class="btn full" id="back-staff">社員一覧へ</button>');
    document.getElementById('back-staff').onclick=openStaffModal;
    mBody.querySelectorAll('[data-career]').forEach(b=>b.onclick=()=>openChronicle(+b.dataset.career,()=>openSuccession(+b.dataset.career)));
    mBody.querySelectorAll('[data-alumni]').forEach(b=>b.onclick=()=>commitOps(
      g=>sim.alumni(g,b.dataset.alumni,+b.dataset.id),()=>openSuccession(+b.dataset.id)));
    const focused=mBody.querySelector('[data-profile][open]');
    if(focused) focused.scrollIntoView({block:'nearest'});
    mBody.querySelectorAll('[data-hr]').forEach(b=>b.onclick=()=>commitOps(
      g=>sim.personnel(g,b.dataset.hr,+b.dataset.id,+b.dataset.to),()=>openSuccession(+b.dataset.id)));
  }

  function openProjectList() {
    readOffer();
    const rows = G.projects.map(p => {
      const main = p.type === 'main';
      const left = main ? p.deadlineWeeks - p.elapsedWeeks : p.weeksLeft;
      const due = left < 0 ? '遅延' + -left + '週' : '残り' + left + '週';
      const status = main ? Math.floor(p.progress) + '% ・ 粗利 ' + signed(sim.computeProjectQCD(G, p).estProfit) : (p.serviceOrderId?'完了時 ＋':'小仕事 ') + p.pay + '万';
      return `<button class="item-card full project-choice ${p.id === G.activeProjId ? 'selected' : ''}" data-project="${p.id}">
        <span>${escHtml(p.title || p.name)}<br>${status} ${p.priority === 'hold' ? '保留' : ''}</span>
        <strong class="${left < 0 ? 'late' : ''}">${due}</strong></button>`;
    }).join('');
    const key=G.referral?.key;
    const panels=G.serviceOrders.at(-1)?.state==='offered'?servicePanel()+referralPanel():referralPanel()+servicePanel();
    openModal('進行中の案件', panels + (rows || '進行中の社内案件なし'), '', true, '案件を選ぶと工場画面で確認できます');
    mBody.querySelectorAll('[data-refer]').forEach(b=>b.onclick=()=>commitOps(
      g=>sim.answerReferral(g,key,b.dataset.refer),()=>{
        if (b.dataset.refer==='accept') { SFX.coin(); closeModal(true); }
        else openProjectList();
      }));
    mBody.querySelectorAll('[data-service]').forEach(b=>b.onclick=()=>commitOps(
      g=>sim.answerService(g,+b.dataset.order,b.dataset.service),openProjectList));
    mBody.querySelectorAll('[data-project]').forEach(btn => btn.onclick = () => {
      G.activeProjId = Number(btn.dataset.project); projBarCollapsed = false;
      saveGame(); closeModal();
    });
  }

  function quoteView() {
    return {
      scroll: mBody.scrollTop, expanded: !!mBody.querySelector('.goal-fold')?.open,
      folds: Array.from(mBody.querySelectorAll('details[id][open]'), el=>el.id),
      guide: mBody.querySelector('[data-guide]')?.outerHTML || ''
    };
  }

  function openNewProjectModal(view = {}) {
    if (!sim.canAcceptProject(G, false)) {
      showToast('受注枠がいっぱいです（拡張で枠増設）'); return;
    }
    const d = G.draft || (G.draft = {
      oemId: 'g1', methodId: 'single', partId: 'bracket', policyId: 'normal', treatmentId: 'none',
      dirs: { tol: 2, yield: 2, speed: 2, dura: 2, light: 0, cost: 2, setup: 0, safety: 0 }
    });
    if (!data.OEMS.some(o => o.id === d.oemId && G.unlockedOems[o.id])) {
      d.oemId = (data.OEMS.find(o => G.unlockedOems[o.id]) || data.OEMS[0]).id;
    }
    if (!data.METHODS.some(m => m.id === d.methodId && G.unlockedMethods[m.id])) {
      d.methodId = (data.METHODS.find(m => G.unlockedMethods[m.id]) || data.METHODS[0]).id;
    }
    if (!data.PARTS.some(pt => pt.id === d.partId && G.unlockedParts[pt.id])) {
      d.partId = (data.PARTS.find(pt => G.unlockedParts[pt.id]) || data.PARTS[0]).id;
    }
    if (!data.POLICIES.some(pl => pl.id === d.policyId)) {
      d.policyId = data.POLICIES[0].id;
    }
    if (!data.TREATMENTS.some(t => t.id === d.treatmentId)) {
      d.treatmentId = data.TREATMENTS[0].id;
    }
    if (!d.dirs || typeof d.dirs !== 'object') {
      d.dirs = { tol: 2, yield: 2, speed: 2, dura: 2, light: 0, cost: 2, setup: 0, safety: 0 };
    }
    const oem = sim.getOem(d.oemId), pol = sim.getPolicy(d.policyId), trt = sim.getTreatment(d.treatmentId || 'none');
    const part = sim.getPart(d.partId);
    const access=sim.menuAccess(G);
    const quote = sim.previewNewProjectQuote(G, d);
    const known = G.discoveredCombos[`${d.methodId}:${d.partId}`];
    const knownTag = known ? `<span class="tag ${sim.comboMeta(known).cls}">${sim.comboMeta(known).label}</span>` : '<span class="tag tag-b">未検証</span>';

    const oemBtns = data.OEMS.filter(o => G.unlockedOems[o.id]).map(o => `<button class="pick-btn ${o.id === d.oemId ? 'selected' : ''}" data-pick="oem" data-id="${o.id}">${o.name}</button>`).join('');
    const methodBtns = data.METHODS.filter(m => G.unlockedMethods[m.id]).map(m => `<button class="pick-btn ${m.id === d.methodId ? 'selected' : ''}" data-pick="method" data-id="${m.id}">${m.name} Lv${G.methodLv[m.id] || 1}</button>`).join('');
    const partBtns = data.PARTS.filter(pt => G.unlockedParts[pt.id]).map(pt => {
      const hot = G.activeTrend?.parts.includes(pt.id) ? '🔥' : '';
      return `<button class="pick-btn ${pt.id === d.partId ? 'selected' : ''}" data-pick="part" data-id="${pt.id}">${hot}★${pt.stars || 1} ${pt.name}</button>`;
    }).join('');
    const lockedParts = data.PARTS.filter(pt => !G.unlockedParts[pt.id])
      .sort((a, b) => (a.stars || 1) - (b.stars || 1))
      .slice(0, 4);
    const lockedPartsHtml = lockedParts.length
      ? `<details class="goal-fold"><summary>🔒 次ステップの未解放金型（成長目標 ${lockedParts.length}件）</summary><div class="card-list">` +
        lockedParts.map(pt => `<div class="item-card locked" style="padding:4px 7px;"><div class="item-info"><div class="item-name">★${pt.stars || 1} ${pt.name} <span class="tag tag-b">${pt.catLabel || ''}</span> <span class="tag tag-s">単価×${(pt.payMult || 1).toFixed(2)}</span></div><div class="item-sub">${pt.reqText || ''}</div></div></div>`).join('') +
        `</div></details>`
      : '';
    const polBtns = data.POLICIES.map(pl => `<button class="pick-btn ${pl.id === d.policyId ? 'selected' : ''}" data-pick="policy" data-id="${pl.id}">${pl.name}</button>`).join('');
    const trtBtns = data.TREATMENTS.map(t => `<button class="pick-btn ${t.id === (d.treatmentId || 'none') ? 'selected' : ''}" data-pick="treat" data-id="${t.id}">${t.name}${t.cost ? `(+${t.cost}万)` : ''}</button>`).join('');

    const cashAfter = G.money - quote.materialCost + quote.upfrontPay;
    const shortfall = Math.max(0, sim.getFactory(G).creditLimit - cashAfter);
    const canAfford = shortfall === 0;
    const forecast = sim.startMainProject(G, d, { previewOnly: true, ignoreFunds: true }).forecast;
    const margin = quote.deadlineWeeks - forecast.estRemWeeks;
    const parallel = G.projects.filter(p => p.type === 'main' && p.priority !== 'hold' &&
      ['design','machining'].includes(p.phase)).length;
    const cap = sim.computeMachineCapacities(G);
    const contention = parallel > 0 && cap.machining < parallel + 1;
    const timing = margin < 0 ? '遅れ予想 ' + -margin + '週' : '余裕 ' + margin + '週';
    const fitBadge = quote.equipFit ? `<span class="tag ${quote.equipFit.cls}">${quote.equipFit.label}</span>` : '';
    const profCls = quote.estProfitStd < 0 ? 'bad' : 'good';

    const risks = sim.lessons(G,d);
    const quality = quoteQuality(d,risks);
    const previous = reference(d,forecast);
    const guide = view.guide ?? (
      (access.buyer && introduce('buyer','初納品を機に、購買担当から「次は条件を詰めませんか」と連絡です。')) ||
      (risks.some(x=>!x.report) && introduce('quality','前回のトラブルには対策書を。再発を防げます。')) ||
      (previous && introduce('previous','同じ型の前回実績を、今回の粗利と比べてみましょう。')) ||
      (access.market && introduce('market','次の景気の波を見て、受注時期を決められます。')) || '');
    openModal('新規金型案件の企画・見積り',
      `<nav class="quote-links" aria-label="見積りの項目">
         <button data-jump="quote-start">見積り</button><button data-jump="quote-type">型・部品</button>
         <button data-jump="quote-policy">製作方針</button><button data-jump="quote-treatment">表面処理</button>
       </nav>
       <div id="quote-start" class="quote-box ${quote.estProfitStd < 0 ? 'bad' : ''}">
         <div class="quote-head"><b>📊 事前見積り</b><span class="tag tag-s">★${part.stars || 1} ${part.catLabel || ''}</span><span class="tag ${quote.clientRank.cls}">顧客Rank ${quote.clientRank.rank}</span>${fitBadge}${quote.seriesOrder ? '<span class="tag tag-s">🔗シリーズ+10%</span>' : ''}${quote.trendPay > 1 ? `<span class="tag tag-s">トレンド×${quote.trendPay}</span>` : ''}</div>
         <div class="quote-kpi-grid">
           <div class="quote-kpi"><div class="quote-kpi-lbl">受注額</div><div class="quote-kpi-val">${quote.baseContractPay}万</div><small>着手 +${quote.upfrontPay}万</small></div>
           <div class="quote-kpi"><div class="quote-kpi-lbl">初回材料費</div><div class="quote-kpi-val">-${quote.materialCost}万</div>${quote.trtCostDiscounted ? '<small>熱処理炉 -40%</small>' : '<small>即時引落</small>'}</div>
           <div class="quote-kpi"><div class="quote-kpi-lbl">契約納期</div><div class="quote-kpi-val">${quote.deadlineWeeks}週</div><small>空き ${sim.getMaxProjects(G) - G.projects.length}枠</small></div>
           <div class="quote-kpi ${profCls}"><div class="quote-kpi-lbl">標準粗利</div><div class="quote-kpi-val">${quote.estProfitStd >= 0 ? '+' : ''}${quote.estProfitStd}万</div><small>標準品質想定</small></div>
         </div>
       </div>
       ${guide}
       ${access.buyer ? negotiationPanel(d) : ''}
       ${quality}
       ${previous}
       ${access.market ? marketSummary() : ''}
       ${growthHint(d)}
       <div class="sec-title">1. OEM・素材世代</div><div class="pill-grid">${oemBtns}</div><div class="item-sub" style="margin:3px 0 6px;">${oem.desc}</div>
       <div id="quote-type" class="sec-title">2. 金型方式</div><div class="pill-grid">${methodBtns}</div>
       <div class="sec-title">3. 対象部品 ${knownTag}</div><div class="pill-grid">${partBtns}</div><div class="item-sub" style="margin:3px 0 6px;">💡 現場ヒント: ${part.hint}</div>${lockedPartsHtml}
       <details id="quote-options" class="ops"><summary>製作方針・表面処理　${pol.name} ／ ${trt.name}</summary>
       <div id="quote-policy" class="sec-title">4. 製作方針</div><div class="pill-grid">${polBtns}</div><div class="item-sub" style="margin:3px 0 6px;">${pol.desc}</div>
       <div id="quote-treatment" class="sec-title">5. 熱処理・表面処理</div><div class="pill-grid">${trtBtns}</div><div class="item-sub" style="margin-top:3px;">${trt.desc}</div></details>`,
      `<button class="btn orange full" id="btn-to-dir" ${canAfford ? '' : 'disabled'}>${canAfford
        ? '設計へ進む（初回収支 ' + signed(quote.upfrontPay - quote.materialCost) + '）'
        : '与信枠を' + shortfall + '万円超過'}</button>
       ${canAfford ? '' : '<button class="btn orange full" id="credit-spot">小仕事で立て直す</button>'}`,
      true, '');
    if (!canAfford) {
      mFoot.classList.add('stack');
      document.getElementById('credit-spot').onclick = openSpotModal;
    }
    document.getElementById('modal-sec-note').innerHTML = `
      ${contention ? `<div class="capacity-warning">⚠ 同時加工で遅延の恐れ${cap.hasOwnPress ? '' : ' ／ 外部プレス週15万'}</div>` : ''}
      <div class="quote-live" aria-live="polite">
      <span>予想粗利<b class="${forecast.estProfit < 0 ? 'loss' : ''}">${signed(forecast.estProfit)}</b></span>
      <span>受注後資金<b class="${cashAfter < 0 ? 'loss' : ''}">${cashAfter}万</b></span>
      <span>納期 ${quote.deadlineWeeks}週<b class="${margin < 0 ? 'loss' : ''}">${timing}</b></span></div>`;
    const fold = mBody.querySelector('.goal-fold');
    if (fold) fold.open = !!view.expanded;
    if (view.folds) {
      mBody.querySelectorAll('details[id]').forEach(el=>{ el.open=view.folds.includes(el.id); });
    } else if (G.detailedMenus) document.getElementById('quote-options').open=true;
    const links = mBody.querySelector('.quote-links');
    links.querySelectorAll('button').forEach(btn => btn.onclick = () => {
      SFX.tap();
      const target = document.getElementById(btn.dataset.jump);
      const group = target.closest('details');
      if (group) group.open=true;
      mBody.scrollTop += target.getBoundingClientRect().top - links.getBoundingClientRect().bottom - 6;
    });
    mBody.scrollTop = view.scroll || 0;

    mBody.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>{
      const view=quoteView();
      commitOps(g=>sim.writeReport(g,b.dataset.report),()=>{
        openNewProjectModal(view);
        document.getElementById('quote-risk').open=true; mBody.scrollTop=view.scroll;
      });
    });
    document.getElementById('negotiate')?.addEventListener('click',()=>{
      SFX.tap(); d.negotiated=!d.negotiated; openNewProjectModal(quoteView());
    });
    document.getElementById('keep-terms')?.addEventListener('click',()=>{
      document.getElementById('buyer-deal').open=false;
    });
    mBody.querySelectorAll('[data-pick]').forEach(btn => btn.addEventListener('click', () => {
      SFX.tap(); const k = btn.dataset.pick;
      if (k === 'oem') { d.oemId = btn.dataset.id; d.negotiated=false; }
      if (k === 'method') d.methodId = btn.dataset.id;
      if (k === 'part') d.partId = btn.dataset.id;
      if (k === 'policy') d.policyId = btn.dataset.id;
      if (k === 'treat') d.treatmentId = btn.dataset.id;
      openNewProjectModal(quoteView());
    }));
    document.getElementById('btn-to-dir')?.addEventListener('click', () => { SFX.tap(); openDirectionModal(quoteView(), { ...d.dirs }); });
  }

  function openDirectionModal(view, original) {
    const d = G.draft, part = sim.getPart(d.partId);
    const knownDir = !!(G.discoveredDirParts && G.discoveredDirParts[d.partId]);
    const used = Object.values(d.dirs).reduce((a, b) => a + b, 0), rem = G.dirPoints - used;
    const rows = data.DIRECTIONS.map(dir => {
      const isPref = knownDir && part.pref.includes(dir.id);
      const val = d.dirs[dir.id] || 0;
      const segs = Array.from({ length: Math.max(6, val) }, (_, i) =>
        `<span class="dir-seg ${i < val ? 'on' : ''} ${isPref && i < val ? 'pref' : ''}"></span>`
      ).join('');
      return `<div class="dir-row"><div class="dir-name-col"><span>${dir.name} ${isPref ? '<span class="tag tag-s">◎適正</span>' : ''}</span><div class="dir-gauge">${segs}</div></div><div class="dir-ctrl"><button class="dir-btn" aria-label="${dir.name}を減らす" ${val <= 0 ? 'disabled' : ''} data-d="${dir.id}" data-v="-1">−</button><span class="dir-val">${val}</span><button class="dir-btn" aria-label="${dir.name}を増やす" ${rem <= 0 ? 'disabled' : ''} data-d="${dir.id}" data-v="1">＋</button></div></div>`;
    }).join('');
    const forecast = sim.startMainProject(G, d, {previewOnly: true}).forecast;
    const std = sim.previewNewProjectQuote(G, d).estProfitStd;
    openModal('設計方向性の決定',
      `<div class="item-sub" style="margin-bottom:6px;">💡 ${part.hint}${knownDir ? '（◎はこの部品の既知適正です）' : ''}</div>
       <div class="dir-tools"><span>残り <b>${rem}</b> / ${G.dirPoints} pt　${rem ? '＋で配分' : '−で振り替え'}</span>
         <button id="dir-reset" ${data.DIRECTIONS.every(dir => d.dirs[dir.id] === original[dir.id]) ? 'disabled' : ''}>配分を戻す</button>
       </div>${rows}`,
      `<button class="btn gray" id="btn-dir-back" style="flex:1;">戻る</button><button class="btn orange" id="btn-dir-go" style="flex:2;">受注して開始！</button>`, true,
      forecast ? `標準 ${signed(std)} → 予想粗利 ${signed(forecast.estProfit)}（品質・納期等）` : '受注条件を確認してください');
    const refresh = () => {
      const scroll = mBody.scrollTop;
      openDirectionModal(view, original);
      mBody.scrollTop = scroll;
    };
    document.getElementById('dir-reset').onclick = () => {
      SFX.tap(); d.dirs = { ...original }; refresh();
    };
    mBody.querySelectorAll('.dir-btn').forEach(btn => btn.addEventListener('click', () => {
      const id = btn.dataset.d, delta = parseInt(btn.dataset.v, 10), cur = d.dirs[id] || 0;
      if ((delta > 0 && rem <= 0) || (delta < 0 && cur <= 0)) return;
      SFX.tap(); d.dirs[id] = cur + delta; refresh();
    }));
    document.getElementById('btn-dir-back').addEventListener('click', () => { SFX.tap(); openNewProjectModal(view); });
    document.getElementById('btn-dir-go').addEventListener('click', () => {
      SFX.tap();
      const res = sim.startMainProject(G, d);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      const p = res.project;
      d.negotiated=false;
      setTicker(`📐 「${p.title}」受注！納期${p.deadlineWeeks}週 / 着手金+${p.upfrontPay}万`);
      if (G.year < 2 || G.autoLead !== true)
        showSecretaryLine('設計担当を決めたら、<b>進捗と納期</b>を確認しましょう！');
      if (p.comboRank === 'S') p.pendingComboCutin = true;
      saveGame(); closeModal(true);
    });
  }

  function openSpotModal() {
    const icoMap = { repair: '🔧', jig: '📐', spare: '⚙', kaizen: '🧪' };
    const statusBar = `<div class="spot-status-bar"><span>現在の受注枠 <b>${G.projects.length}/${sim.getMaxProjects(G)}</b></span><span class="kpi-chip time">設備不要・完了時入金</span></div>`;
    const list = data.SPOT_JOBS.map(j => {
      const ico = icoMap[j.id] || '🔧';
      const perW = Math.round(j.pay / j.weeks);
      const effPct = Math.min(100, Math.round((perW / 80) * 100));
      return `<div class="spot-card">
        <div class="spot-ico">${ico}</div>
        <div class="item-info">
          <div class="spot-head">${j.name}</div>
          <div class="spot-desc">${j.desc}</div>
          <div class="kpi-row">
            <span class="kpi-chip time">⏱ ${j.weeks}週</span>
            <span class="kpi-chip pay">💰 +${j.pay}万</span>
            <span class="kpi-chip rp">🔬 +${j.rp}P</span>
          </div>
          <div class="spot-eff-row"><span>週単価 ${perW}万/週</span><div class="spot-eff-trk"><div class="spot-eff-fill" style="width:${effPct}%"></div></div></div>
        </div>
        <button class="btn orange" data-spot="${j.id}">受注</button>
      </div>`;
    }).join('');
    openModal('小仕事（補修・治具）', statusBar + `${G.money < sim.getFactory(G).creditLimit ?
      '<div class="allocation warn">与信枠の回復まであと' + (sim.getFactory(G).creditLimit-G.money) + '万。初期費用なしで受注できます。担当者を確保し、月の固定費も見込んでください。</div>' : ''}<div class="card-list">${list}</div>`);
    mBody.querySelectorAll('[data-spot]').forEach(btn => btn.addEventListener('click', () => {
      SFX.tap();
      const res = sim.startSpotProject(G, btn.dataset.spot);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      showSecretaryLine('小仕事を受注しました！<b>人員の割り振り</b>に気をつけましょう。', true);
      setTicker(`🔧 小仕事「${res.project.name}」に着手！`);
      saveGame(); closeModal();
    }));
  }

  let procureTab = 'parts';
  function openProcureModal() {
    const p = G.projects.find(x => x.id === G.activeProjId && x.type === 'main')
      || G.projects.find(x => x.type === 'main') || null;
    const tabs = `<div class="tabs-bar">
      <button class="tab-btn ${procureTab === 'parts' ? 'active' : ''}" data-pt="parts">標準部品発注</button>
      <button class="tab-btn ${procureTab === 'out' ? 'active' : ''}" data-pt="out">機械加工の外注</button></div>`;
    let content = '';
    if (!p) {
      content = '<div class="item-sub" style="padding:10px 0;">現在進行中のメイン金型案件がありません。</div>';
    } else if (procureTab === 'parts') {
      const partDisc = G.researched?.misumi_contract ? 0.75 : 1.0;
      content = `<div class="item-sub" style="margin-bottom:6px;">対象：<b>${p.title}</b>${partDisc < 1 ? ' <span class="tag tag-a">年間契約-25%</span>' : ''}</div><div class="card-list">` +
        data.STD_PARTS.map(spItem => {
          const effCost = Math.round(spItem.cost * partDisc);
          const bought = p.orderedParts && p.orderedParts[spItem.id];
          const statPills = [
            spItem.prec ? `<span class="stat-pill prec">精 +${spItem.prec}</span>` : '',
            spItem.prod ? `<span class="stat-pill prod">生 +${spItem.prod}</span>` : '',
            spItem.dura ? `<span class="stat-pill dura">寿 +${spItem.dura}</span>` : '',
            spItem.form ? `<span class="stat-pill form">成 +${spItem.form}</span>` : ''
          ].filter(Boolean).join('');
          const dis = G.money - effCost < sim.getFactory(G).creditLimit;
          return `<div class="item-card ${bought ? 'selected' : ''}"><div class="item-info"><div class="item-name">${spItem.name} <span class="tag tag-b">${spItem.brand}</span></div><div class="spot-desc">${spItem.desc}</div><div class="kpi-row">${statPills}</div></div>${bought ? '<span class="tag tag-a">手配済</span>' : `<button class="btn orange" data-buy-part="${spItem.id}" ${dis ? 'disabled' : ''}>${effCost}万</button>`}</div>`;
        }).join('') + `</div>`;
    } else {
      const supplier=sim.vendors.map((_,i)=>{
        const a=G.vendorStats[i], v=sim.vendorInfo(G,i);
        return `<button data-vendor="${i}" ${v.state==='closed'?'disabled':''} class="pick-btn full ${i===G.vendorIndex?'selected':''}">
          ${v.name}・${vendorLabels[v.state]} ／ 単価${Math.round(v.rate*100)}% ・ 虚偽報告${v.risk}%<br>
          ${a?`納期遵守 ${a.orders-a.late}/${a.orders} ／ 誤報${a.incorrect}件 ／ ズレ${a.bugs}件`:'取引実績なし'}</button>`;
      }).join('');
      const canOut = p.phase !== 'tryout' && !p.waitWeeks && sim.vendorInfo(G,G.vendorIndex).state!=='closed';
      const hasCmm = sim.computeLayoutBonuses(G).hasCmm;
      content = `<div class="ops">${supplier}${sim.menuAccess(G).supply?'<button id="supplier-desk" class="plain-link">外注先の経営状況を見る</button>同じ外注先に5回発注すると承継の相談が届きます。<br>':''}残工程があると、未加工分を完了と報告されることがあります。立会でリスクを低減。${G.supportUntil>sim.weekIndex(G)?'保守費＋10万込み':''}</div><div class="item-sub" style="margin-bottom:6px;">対象：<b>${p.title}</b><br>${p.waitWeeks ? '外注待ち 残り' + p.waitWeeks + '週' : '誤報時は2週停止か特急費85万'}${G.office?.access ? ' ／ Access割引適用中' : ''}</div><div class="card-list">` +
        data.OUTSOURCE_OPTS.map(op => {
          const cost = sim.outsourceCost(G, op);
          const effBugPct = Math.round((hasCmm ? op.bugChance * 0.5 : op.bugChance) * 100);
          const riskChip = op.bugChance > 0
            ? `<span class="kpi-chip warn">⚠ ズレ率 ${effBugPct}%</span>`
            : `<span class="kpi-chip ok">✨ 寸法ズレなし</span>`;
          return `<div class="item-card"><div class="item-info"><div class="item-name">${op.name}</div><div class="kpi-row"><span class="kpi-chip pay">⏩ 進捗 +${op.prog}%</span>${op.prec ? `<span class="stat-pill prec">精 +${op.prec}</span>` : ''}${op.prod ? `<span class="stat-pill prod">生 +${op.prod}</span>` : ''}${riskChip}</div></div><button class="btn green" data-out="${op.id}" ${!canOut || G.money - cost < sim.getFactory(G).creditLimit ? 'disabled' : ''}>${cost}万</button></div>`;
        }).join('') + `</div>`;
    }
    openModal('部品発注・外注加工', tabs + content, '', true, 'ミスミィ当日出荷！納期が危ない時は外注を活用しよう');
    mBody.querySelectorAll('[data-pt]').forEach(b => b.addEventListener('click', () => { SFX.tap(); procureTab = b.dataset.pt; openProcureModal(); }));
    mBody.querySelectorAll('[data-buy-part]').forEach(b => b.addEventListener('click', () => {
      const item = data.STD_PARTS.find(x => x.id === b.dataset.buyPart);
      if (!item || !p) return;
      const effCost = Math.round(item.cost * (G.researched?.misumi_contract ? 0.75 : 1.0));
      G.money -= effCost; p.extraCost = (p.extraCost || 0) + effCost;
      p.orderedParts = p.orderedParts || {}; p.orderedParts[item.id] = true;
      p.stats.prec += item.prec; p.stats.prod += item.prod; p.stats.dura += item.dura; p.stats.form += item.form;
      renderer.addPopup('📦部品到着!', '#1a56b0', 2.5, 2.0);
      setTicker(`📦 標準部品「${item.name}」到着！(${p.title})`);
      SFX.coin(); showToast(`📦 ${item.name} 手配完了！`); saveGame(); updateHUD(); openProcureModal();
    }));
    document.getElementById('supplier-desk')?.addEventListener('click',()=>openDesk('supply'));
    mBody.querySelectorAll('[data-vendor]').forEach(b=>b.onclick=()=>{G.vendorIndex=+b.dataset.vendor;openProcureModal();});
    mBody.querySelectorAll('[data-out]').forEach(b => b.addEventListener('click', () => {
      const firstVendor = !sim.menuAccess(G).supply;
      const res = sim.applyOutsource(G, p.id, b.dataset.out);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      let msg = `🚚 外注納品！${p.title} 進捗+${res.opt.prog}%`;
      if (res.bugAdded) { msg += '（⚠寸法ズレ+1）'; SFX.bug(); } else SFX.coin();
      renderer.addPopup(`外注+${res.opt.prog}%`, '#1e8a42', 2.2, 2.0);
      setTicker(res.news||msg);
      if (firstVendor) showSecretaryLine('初めての外注です。<b>経営 → 外注先</b>で取引実績を確認できます。');
      const vendor=sim.vendorInfo(G,G.vendorIndex);
      if (res.news && vendor.state==='crisis') {
        saveGame();
        updateHUD();
        openModal('外注先から承継の相談',
          `<div class="ops"><b>${escHtml(vendor.name)}が後継者不足で資金難です。</b>
          <div class="allocation warn">あと${vendor.remaining}週で倒産し、発注できなくなります。</div>
          後継者の育成支援は120万、事業買収は380万。期限までは経営会議の「外注先」から判断できます。</div>`,
          '<button class="btn green full" id="vendor-meeting">経営会議で検討する</button><button class="btn gray full" id="vendor-later">あとで判断する</button>',
          false, '外注加工は完了済みです。ここでは費用は発生しません。');
        mFoot.classList.add('stack');
        document.getElementById('vendor-meeting').onclick=()=>openDesk('supply');
        document.getElementById('vendor-later').onclick=()=>closeModal();
        return;
      }
      showToast(res.news||msg);
      saveGame(); closeModal(true);
    }));
  }

  /* ==================== STAFF MODAL (WITH ASSIGN & TARGETED TRAINING!) ==================== */
  let staffTab = 'list';
  function openStaffModal() {
    if (!selectedTrainStaffId || !G.staff.some(s => s.id === selectedTrainStaffId)) {
      selectedTrainStaffId = G.staff[0]?.id ?? null;
    }
    const tabs = `<div class="tabs-bar">
      <button class="tab-btn ${staffTab === 'list' ? 'active' : ''}" data-st="list">一覧(${G.staff.length}/${sim.getFactory(G).maxStaff})</button>
      <button class="tab-btn ${staffTab === 'train' ? 'active' : ''}" data-st="train">教育</button>
      <button class="tab-btn ${staffTab === 'job' ? 'active' : ''}" data-st="job">転職</button>
      <button class="tab-btn ${staffTab === 'hire' ? 'active' : ''}" data-st="hire">採用</button></div>`;
    let content = '';
    if (staffTab === 'list') {
      content = `<div class="card-list">` + G.staff.map(s => {
        const tr = sim.getTrait(s.trait);
        const subTr = s.subTrait ? sim.getTrait(s.subTrait) : null;
        const cert = sim.getCertLevel(s.certLv || 0);
        const opts = `<option value="">自動応援</option>` + G.projects.map(p => `<option value="${p.id}" ${s.assignedProjId === p.id ? 'selected' : ''}>${escHtml(p.type === 'spot' ? '🔧' + p.name.slice(0, 6) : p.title.slice(0, 8))}</option>`).join('');
        return `<div class="item-card" style="flex-direction:column;align-items:stretch;">
          <div style="display:flex;gap:7px;align-items:center;">${makeStaffActorWin(s, s.energy < 40 ? 'tired' : (s.fire > 0 ? 'fire' : 'walk'), 'sm')}
            <div class="item-info"><div class="item-name">${s.name} ${cert.badge ? `<span class="tag tag-cert">${cert.badge}</span>` : ''}<span class="tag tag-a">${sim.getJob(s.job).name} Lv${s.jobLv[s.job] || 1}</span> <span class="tag tag-s">${tr.name}</span>${subTr ? `<span class="tag tag-s">${subTr.name}</span>` : ''}</div>
            <div class="item-sub">月給:${s.sal || 20}万 ｜ ${tr.desc}${subTr ? ` ／ ${subTr.desc}` : ''}</div>${leadStyleInfo(s)}${s.leadRun?`<div class="item-sub">直近の指名　${({design:'設計',machining:'加工',finishing:'仕上げ',tryout:'玉成'})[s.leadRun.phase]} × ${s.leadRun.count}回</div>`:''}${makeStaffStatBarsHtml(s, null, true)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;margin-top:4px;font-size:11.5px;font-weight:700;">専任割当:<select data-assign-proj="${s.id}" style="flex:1;font-family:inherit;font-size:11.5px;border:2px solid #5e84b5;padding:3px;">${opts}</select></div>
        </div>`;
      }).join('') + `</div>`;
    } else if (staffTab === 'train') {
      const target = G.staff.find(s => s.id === selectedTrainStaffId) || G.staff[0];
      const staffPills = G.staff.map(s => `<button class="pick-btn ${s.id === target?.id ? 'selected' : ''}" data-tr-staff="${s.id}">${s.name}</button>`).join('');
      const statJp = { des: '設計', mac: '加工', fin: '仕上', adj: '調整', all: '全能力' };
      const exam = target ? sim.getCertExamInfo(G, target) : null;
      const examHtml = exam
        ? (exam.max
          ? `<div class="item-card selected"><div class="item-info"><div class="item-name">👑 特級マイスター取得済み！</div><div class="item-sub">最高の技能士称号。作業品質出力+12%＆OJT指導可能</div></div></div>`
          : (() => {
            const needMoney = G.money < exam.next.cost;
            const needRp = G.rp < exam.next.rp;
            const reqPct = Math.min(100, Math.round((exam.statSum / Math.max(1, exam.next.reqStatSum)) * 100));
            return `<div class="item-card"><div class="item-info"><div class="item-name">${exam.next.badge} ${exam.next.name} 試験 <span class="tag ${exam.eligible ? 'tag-a' : 'tag-e'}">合格率 ${exam.passRate}%</span></div>
              <div class="spot-desc">${exam.next.desc}</div>
              <div class="kpi-row"><span class="kpi-chip ${needMoney ? 'lack' : 'cost'}">💰 ${exam.next.cost}万</span><span class="kpi-chip ${needRp ? 'lack' : 'rp'}">🔬 ${exam.next.rp}P</span><span class="kpi-chip time">合計能力 ${exam.statSum}/${exam.next.reqStatSum}</span></div>
              <div class="meter-wrap"><div class="meter-fill ${exam.eligible ? '' : 'warn'}" style="width:${reqPct}%"></div></div></div>
              <button class="btn teal" id="btn-cert-exam" ${needMoney || needRp ? 'disabled' : ''}>受験</button></div>`;
          })())
        : '';
      const trainUnlockPart = { cut: 'seat', hand: 'floor', cae_sem: 'bpillar', tour: 'cross', abroad: 'battery' };
      content = `<div class="sec-title">1. 教育・受験する社員を指名</div><div class="pill-grid" style="margin-bottom:6px;">${staffPills}</div>
        ${target ? `<div class="item-card selected" style="margin-bottom:6px;">${makeStaffActorWin(target, target.energy < 40 ? 'tired' : 'walk', 'sm')}<div class="item-info"><div class="item-name">${target.name}${sim.getCertLevel(target.certLv || 0).badge ? ` <span class="tag tag-cert">${sim.getCertLevel(target.certLv || 0).badge}</span>` : ''}</div>${makeStaffStatBarsHtml(target, null, true)}</div></div>` : ''}
        <div class="sec-title">2. 研修メニュー</div><div class="card-list">` +
        data.TRAININGS.map(t => {
          const needMoney = G.money < t.cost, needRp = G.rp < t.rp;
          const upPid = trainUnlockPart[t.id];
          const unlockChip = upPid
            ? (G.unlockedParts?.[upPid]
              ? `<span class="kpi-chip ok">✅ 解禁済</span>`
              : `<span class="kpi-chip warn">🔓 ${sim.getPart(upPid).name}</span>`)
            : '';
          return `<div class="item-card"><div class="item-info"><div class="item-name">${t.name}</div><div class="kpi-row"><span class="stat-pill ${t.stat}">${statJp[t.stat]} +${t.gain}</span><span class="kpi-chip ${needMoney ? 'lack' : 'cost'}">💰 ${t.cost}万</span><span class="kpi-chip ${needRp ? 'lack' : 'rp'}">🔬 ${t.rp}P</span>${unlockChip}</div></div><button class="btn green" data-train="${t.id}" ${needMoney || needRp ? 'disabled' : ''}>実施</button></div>`;
        }).join('') +
        `</div><div class="sec-title" style="margin-top:8px;">3. 国家技能検定への挑戦（1級で第2特性習得！）</div>${examHtml}`;
    } else if (staffTab === 'job') {
      const jobRoleTag = { cad: '設計', mc: '加工', polish: '仕上', tryout: '調整', cae: '解析', dir: '生技', chief: '統括', micron: '万能' };
      content = `<div class="card-list">` + G.staff.map(s => {
        const btns = data.JOBS.filter(j => j.id !== s.job).map(j => {
          let ok = true; const reqs = [];
          if (j.req) {
            for (const [rk, rv] of Object.entries(j.req)) {
              const cur = s.jobLv[rk] || 0;
              if (cur < rv) ok = false;
              reqs.push(`${sim.getJob(rk).name}Lv${rv}`);
            }
          }
          const myLv = s.jobLv[j.id] || 0;
          const metaTxt = ok ? `<div class="job-meta"><span>${jobRoleTag[j.id] || ''}</span>${myLv ? `<span>Lv${myLv}</span>` : ''}</div>` : `<span class="job-req-note">要:${reqs.join('+')}</span>`;
          return `<div class="job-cell"><button class="pick-btn ${ok ? '' : 'locked'}" data-chjob="${s.id}:${j.id}" ${ok ? '' : 'disabled'}>${j.name}</button>${metaTxt}</div>`;
        }).join('');
        return `<div class="item-card" style="flex-direction:column;align-items:stretch;"><div class="item-name">${s.name}（現：${sim.getJob(s.job).name} Lv${s.jobLv[s.job] || 1}）</div><div class="job-grid">${btns}</div></div>`;
      }).join('') + `</div>`;
    } else {
      const canHire = G.staff.length < sim.getFactory(G).maxStaff && G.money >= 0;
      const avail = data.HIRE_POOL.filter(h => !G.retirees.some(r=>r.name===h.name) && !G.staff.some(s => s.name === h.name) && (!h.secret || G.factoryLv >= 3) && (!h.secretLv || G.factoryLv >= h.secretLv));
      content = (G.money < 0 ? '<div class="quote-box bad">⚠ 赤字のため新規採用は停止中です。</div>' : '') +
        `<div class="card-list">` + (avail.length ? avail.map(h => {
          const tr = sim.getTrait(h.trait);
          return `<div class="item-card">${makeStaffActorWin(h, 'happy', 'sm')}<div class="item-info"><div class="item-name">${h.name} <span class="tag tag-b">${sim.getJob(h.job).name}</span> <span class="tag tag-s">${tr.name}</span></div><div class="item-sub">${h.bio || ''} ｜ 月給:${h.sal}万</div>${leadStyleInfo(h)}${makeStaffStatBarsHtml(h, null, false)}</div><button class="btn orange" data-hire="${h.name}" ${!canHire || G.money < h.hireCost ? 'disabled' : ''}>採用 ${h.hireCost}万</button></div>`;
        }).join('') : '<div class="item-sub">候補者はいません。</div>') + `</div>`;
    }
    const people=sim.menuAccess(G).people;
    const guide=staffTab==='list' && ((G.year>=2 && introduce('auto','担当の指名を自動化できます。検図と初ショットは手動です。')) ||
      (people && introduce('people','社員の担当実績から昇進や技能継承を検討できます。')));
    const auto = G.year >= 2 ? `<button class="pick-btn" id="auto-lead" aria-pressed="${G.autoLead === true}">担当おまかせ　${G.autoLead ? 'ON' : 'OFF'}</button>` : '';
    const link = people ? '<button class="plain-link" id="succession">育成・技能継承・改善 ›</button>' : '';
    const tools=staffTab==='list'?`${guide||''}<div class="staff-tools">${auto}${link}</div>
      ${auto?'<details class="item-sub"><summary>おまかせの選び方</summary>工程の能力、体力、本人の連続担当回数と気質による倍率で選びます。検図と初ショットは手動です。</details>':''}`:'';
    openModal('社員', tabs + tools + content);
    document.getElementById('auto-lead')?.addEventListener('click', () => {
      commitOps(g => { g.autoLead = g.autoLead !== true; return true; }, openStaffModal);
    });
    document.getElementById('succession')?.addEventListener('click',()=>openSuccession());
    mBody.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { SFX.tap(); staffTab = b.dataset.st; openStaffModal(); }));
    mBody.querySelectorAll('[data-assign-proj]').forEach(sel => sel.addEventListener('change', () => {
      const st = G.staff.find(x => x.id === parseInt(sel.dataset.assignProj, 10));
      if (st) { st.assignedProjId = sel.value ? parseInt(sel.value, 10) : null; saveGame(); showToast(`👷 ${st.name} の担当を変更`); }
    }));
    mBody.querySelectorAll('[data-tr-staff]').forEach(b => b.addEventListener('click', () => {
      SFX.tap(); selectedTrainStaffId = parseInt(b.dataset.trStaff, 10); openStaffModal();
    }));
    mBody.querySelectorAll('[data-train]').forEach(b => b.addEventListener('click', () => {
      const res = sim.trainStaff(G, selectedTrainStaffId, b.dataset.train);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      SFX.fix();
      let msg = `📚 ${res.target.name}が「${res.training.name}」で成長！`;
      if (res.unlockedPart) { msg = `💡 新部品「${sim.getPart(res.unlockedPart).name}」解放！`; SFX.fanfare(); }
      res.unlocks.forEach(u => showToast(u));
      showToast(msg); saveGame(); openStaffModal();
    }));
    document.getElementById('btn-cert-exam')?.addEventListener('click', () => {
      const res = sim.challengeCertExam(G, selectedTrainStaffId);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      if (res.passed) {
        SFX.fanfare();
        const extra = res.gainedSubTrait ? ` / 第2特性「${res.gainedSubTrait.name}」習得！` : '';
        triggerCutin('合格!!', `${res.staff.name} ${res.next.name}`);
        showToast(`🏅 ${res.staff.name}が${res.next.name}に合格！${extra}`);
        sim.checkUnlocks(G).forEach(u => showToast(u));
        announceMissions(sim.checkMissions(G));
      } else {
        SFX.bug();
        showToast(`💦 惜しくも不合格…能力を伸ばして再挑戦！`);
      }
      saveGame(); openStaffModal();
    });
    mBody.querySelectorAll('[data-chjob]').forEach(b => b.addEventListener('click', () => {
      const [sid, jid] = b.dataset.chjob.split(':');
      const st = G.staff.find(x => x.id === parseInt(sid, 10));
      if (!st) return;
      st.job = jid; st.jobLv[jid] = st.jobLv[jid] || 1;
      SFX.fanfare(); sim.checkUnlocks(G).forEach(u => showToast(u));
      showToast(`✨ ${st.name}が${sim.getJob(jid).name}に転職！`); saveGame(); openStaffModal();
    }));
    mBody.querySelectorAll('[data-hire]').forEach(b => b.addEventListener('click', () => {
      const cand = data.HIRE_POOL.find(x => x.name === b.dataset.hire);
      if (!cand || G.money < cand.hireCost || G.staff.length >= sim.getFactory(G).maxStaff) return;
      G.money -= cand.hireCost;
      const spawn = sim.findFreeFloorTile(G, 1, 2);
      G.staff.push({ id: G.nextStaffId++, joinedWeek:sim.weekIndex(G), birthWeek:sim.weekIndex(G)-(23+data.HIRE_POOL.indexOf(cand)%15)*48, name: cand.name, job: cand.job, jobLv: { [cand.job]: 1 }, certLv: 0, subTrait: null, trait: cand.trait, leadStyle: cand.leadStyle || 'normal', des: cand.des, mac: cand.mac, fin: cand.fin, adj: cand.adj, sal: cand.sal, energy: 100, color: cand.color, hat: cand.hat, glass: cand.glass, assignedProjId: null, c: spawn.c, r: spawn.r, tc: spawn.c, tr: spawn.r, dir: 'se', workT: 0, fire: 2.0, bubble: 'よろしく!', bubbleT: 2.5 });
      sim.remember(G,'人材',cand.name+'が入社',[G.staff.at(-1).id]);
      SFX.coin(); showToast(`🎉 ${cand.name}が入社！`); saveGame(); openStaffModal();
    }));
  }

  /* ==================== EQUIP / R&D / STAMPING / FLOOR / OEM / EXPANSION ==================== */
  let equipTab = 'build';
  function openEquipModal() {
    const tabs = `<div class="tabs-bar">
      <button class="tab-btn ${equipTab === 'build' ? 'active' : ''}" data-et="build">設備</button>
      <button class="tab-btn ${equipTab === 'rd' ? 'active' : ''}" data-et="rd">🔬研究</button>
      <button class="tab-btn ${equipTab === 'stamp' ? 'active' : ''}" data-et="stamp">🏭量産</button>
      <button class="tab-btn ${equipTab === 'floor' ? 'active' : ''}" data-et="floor">床塗</button>
      <button class="tab-btn ${equipTab === 'oem' ? 'active' : ''}" data-et="oem">認定</button>
      <button class="tab-btn ${equipTab === 'move' ? 'active' : ''}" data-et="move">拡張</button></div>`;
    let content = '';
    if (equipTab === 'build') {
      const layout = sim.computeLayoutBonuses(G);
      const caps = sim.computeMachineCapacities(G);

      const maxCap = Math.max(4, caps.design, caps.machining, caps.finishing, caps.rawTryout || 0);
      const capPct = v => Math.min(100, Math.round((Math.max(0, v) / maxCap) * 100));
      const pressTxt = caps.hasOwnPress ? `${caps.tryout.toFixed(1)}` : '賃借';
      const capBarsHtml = `<div class="cap-bars">
        <div class="cap-col"><div class="cap-top"><span>設計</span><span>${caps.design.toFixed(1)}</span></div><div class="cap-trk"><div class="cap-fill des" style="width:${capPct(caps.design)}%"></div></div></div>
        <div class="cap-col"><div class="cap-top"><span>加工</span><span>${caps.machining.toFixed(1)}</span></div><div class="cap-trk"><div class="cap-fill mac" style="width:${capPct(caps.machining)}%"></div></div></div>
        <div class="cap-col"><div class="cap-top"><span>仕上</span><span>${caps.finishing.toFixed(1)}</span></div><div class="cap-trk"><div class="cap-fill fin" style="width:${capPct(caps.finishing)}%"></div></div></div>
        <div class="cap-col"><div class="cap-top ${caps.hasOwnPress ? '' : 'warn'}"><span>トライ</span><span>${pressTxt}</span></div><div class="cap-trk"><div class="cap-fill ${caps.hasOwnPress ? 'try' : 'none'}" style="width:${caps.hasOwnPress ? capPct(caps.tryout) : 18}%"></div></div></div>
      </div>`;
      const specText = layout.activeSpecs.length ? layout.activeSpecs.map(s => `<span class="tag tag-s">★${s.name}</span>`).join('') : '<span class="item-sub">3つ組で専門エリア完成！</span>';
      content = (G.money < 0 ? '<div class="quote-box bad">⚠ 赤字のため新規設備購入はロックされています。</div>' : '') +
        `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
           <span class="item-sub" style="margin:0;font-weight:700;">⚙ 工程別キャパシティ</span>
           ${maintenanceButton()}
         </div>${capBarsHtml}
         <details class="item-sub"><summary>専門エリア (${layout.activeSpecs.length}/${data.SPECIALTY_AREAS.length}) / 相性(${layout.activeSynergies.length})</summary>${specText}</details><div class="card-list">` +
        data.FACILITIES.map(f => {
          const rot = (f.w || 1) !== (f.h || 1);
          const szTag = `<span class="tag tag-sz">${f.w || 1}×${f.h || 1}${rot ? '🔄' : ''}</span>`;
          const rdLocked = f.reqRd && !G.researched?.[f.reqRd];
          const rdName = rdLocked ? (sim.getRdTech(f.reqRd)?.name || f.reqRd) : '';
          const capMatch = /^((?:設計|加工|仕上|トライ)容量\+[0-9.]+)\s*\/\s*/.exec(f.desc || '');
          const capCls = { design: 'des', machining: 'mac', finishing: 'fin', tryout: 'adj' }[f.phase] || 'all';
          const capPill = capMatch ? `<span class="stat-pill ${capCls}">${capMatch[1]}</span>` : '';
          const restDesc = capMatch ? (f.desc || '').slice(capMatch[0].length) : (f.desc || '');
          return `<div class="item-card ${rdLocked ? 'locked' : ''}"><div class="item-info"><div class="item-name">${f.name} ${szTag}<span class="tag tag-b">×${layout.counts[f.id] || 0}</span></div>${rdLocked ? `<div class="kpi-row"><span class="kpi-chip lack">🔒 要R&D「${rdName}」</span></div>` : ''}<div class="kpi-row">${capPill}<span class="spot-desc" style="margin:0;">${restDesc}</span></div></div>
          <button class="btn orange" data-place="${f.id}" ${rdLocked || G.money < f.cost || G.money < 0 ? 'disabled' : ''}>配置 ${f.cost}万</button></div>`;
        }).join('') + `</div>`;
    } else if (equipTab === 'rd') {
      const doneCnt = Object.keys(G.researched || {}).length;
      content = `<div class="quote-box"><b>🔬 社内技術開発ツリー（${doneCnt}/${data.RD_TECHS.length}）</b><div class="kpi-row"><span class="kpi-chip rp">🔬 研究P ${Math.floor(G.rp)}P</span><span class="kpi-chip pay">💰 資金 ${Math.floor(G.money)}万</span></div></div><div class="card-list">` +
        data.RD_TECHS.map(t => {
          const done = !!G.researched?.[t.id];
          const facOk = G.factoryLv >= t.reqFactoryLv;
          const needRp = G.rp < t.rp, needMoney = G.money < t.cost;
          const canBuy = canResearch(t);
          const reqChips = facOk
            ? `<span class="kpi-chip ${needRp ? 'lack' : 'rp'}">🔬 ${t.rp}P</span><span class="kpi-chip ${needMoney ? 'lack' : 'cost'}">💰 ${t.cost}万</span>`
            : `<span class="kpi-chip lack">🔒 要：${data.FACTORIES[t.reqFactoryLv].name}(${data.FACTORIES[t.reqFactoryLv].grid}×${data.FACTORIES[t.reqFactoryLv].grid})</span>`;
          return `<div class="item-card ${done ? 'selected' : (!facOk ? 'locked' : '')}"><div class="item-info"><div class="item-name">${done ? '✅' : '🔬'} ${t.name} ${done ? '<span class="tag tag-a">開発済</span>' : ''}</div><div class="spot-desc">${t.desc}</div>${done ? '' : `<div class="kpi-row">${reqChips}</div>`}</div>${done ? '' : `<button class="btn green" data-rd="${t.id}" ${canBuy ? '' : 'disabled'}>開発</button>`}</div>`;
        }).join('') + `</div>`;
    } else if (equipTab === 'stamp') {
      const maxSlots = sim.getMaxStampingSlots(G);
      const runs = G.stampingRuns || [];
      const caps = sim.computeMachineCapacities(G);
      content = `<div class="quote-box"><b>🏭 社内量産プレス受託（${runs.length}/${maxSlots}枠）</b><br>プレス空き容量：<b>${caps.tryout.toFixed(1)}</b> / 総容量 ${caps.rawTryout.toFixed(1)}（量産使用中:${caps.stampingCapUsed.toFixed(1)}）<br><small>※自社プレス保有時に良品金型(24点以上・不具合1以下)を納品すると、8週間の量産受託オファーを受けられます！</small></div>` +
        (runs.length ? `<div class="card-list">` + runs.map(r => {
          const pct = Math.round(((r.totalWeeks - r.weeksLeft) / r.totalWeeks) * 100);
          return `<div class="item-card selected"><div class="item-info"><div class="item-name"><span class="tag tag-stamp">量産中</span> ${escHtml(r.title)}</div>
            <div class="item-sub">毎週 <b>+${r.perWeek}万</b> ｜ 残<b>${r.weeksLeft}週</b>/${r.totalWeeks}週 ｜ 使用プレス容量:${r.capUsed.toFixed(1)}</div>
            <div class="meter-wrap"><div class="meter-fill" style="width:${pct}%;"></div></div></div>
            <button class="btn red" data-cancel-stamp="${r.id}" style="min-height:28px;padding:3px 7px;font-size:11px;">解除</button></div>`;
        }).join('') + `</div>` : '<div class="item-sub" style="padding:8px 0;">現在稼働中の量産受託ラインはありません。まずは自社プレスを導入して良品金型を納品しよう！</div>');
    } else if (equipTab === 'floor') {
      const layout = sim.computeLayoutBonuses(G);
      content = `<div class="quote-box"><b>🎨 床塗装の工場動線ボーナス</b>（現在発動中）<br>安全通路連携:<b>${layout.safetyLinkedCount}設備</b>（速度+${Math.min(16, layout.safetyLinkedCount * 2)}%）｜防塵エポキシ:<b>${layout.epoxyLinkedCount}設備</b>｜検査室床:<b>${layout.cleanLinkedCount}設備</b></div><div class="card-list">` +
        data.FLOOR_TYPES.map(fl => `<div class="item-card"><div class="item-info"><div class="item-name"><span style="display:inline-block;width:14px;height:14px;background:${fl.a};border:2px solid ${fl.line};vertical-align:middle;margin-right:6px;"></span>${fl.name}</div><div class="item-sub">${fl.desc || ''}</div></div><button class="btn green" data-floor="${fl.id}">${fl.cost === 0 ? '無料' : fl.cost + '万'}</button></div>`).join('') + `</div>`;
    } else if (equipTab === 'oem') {
      const showBuyers=sim.menuAccess(G).buyer;
      content = (showBuyers?contactsPanel():'')+`<div class="card-list">` + data.OEMS.map(o => {
        const owned = !!G.unlockedOems[o.id], timeOk = G.year >= o.year;
        const rk = sim.getClientRankInfo(G, o.id);
        const pct = rk.nextMin ? Math.min(100, Math.round((rk.rep / rk.nextMin) * 100)) : 100;
        return `<div class="item-card ${owned ? 'selected' : (!timeOk ? 'locked' : '')}"><div class="item-info"><div class="item-name">${o.name} ${owned ? `<span class="tag ${rk.cls}">Rank ${rk.rank}</span>` : ''}</div>
          <div class="item-sub">${o.desc}<br>${timeOk ? `単価:${o.basePay}万(×${rk.payMult}) / 納期:${o.deadlineWeeks}週 / 会社評価:${rk.rep}${rk.nextMin ? `/${rk.nextMin}` : '(MAX)'}` : `${o.year}年目から解禁`}</div>
          ${owned && showBuyers?`<div class="buyer-history">${buyerLine(o.id)}</div>`:''}
          ${owned ? `<div class="meter-wrap"><div class="meter-fill xp" style="width:${pct}%;"></div></div>` : ''}</div>
          ${owned ? '' : `<button class="btn green" data-buyoem="${o.id}" ${!timeOk || G.money < o.fee ? 'disabled' : ''}>認定 ${o.fee.toLocaleString()}万</button>`}</div>`;
      }).join('') + `</div>`;
    } else {
      const next = data.FACTORIES[G.factoryLv + 1], cur = sim.getFactory(G);
      let reqOk = false;
      if (next) {
        if (next.level === 1) reqOk = G.hallOfFameCount >= 1;
        if (next.level === 2) reqOk = G.awards.length >= 1 || G.hallOfFameCount >= 3;
        if (next.level === 3) reqOk = G.awards.length >= 2 || G.hallOfFameCount >= 6;
      }
      content = next
        ? `<div class="expand-cmp">
             <div class="expand-title"><span>${cur.name} → <b>${next.name}</b></span><span class="kpi-chip ${reqOk ? 'ok' : 'warn'}">${reqOk ? '✅ 条件達成' : `🔒 ${next.req}`}</span></div>
             <div class="expand-row"><span>敷地サイズ</span><span>${cur.grid}×${cur.grid} → <b class="up">${next.grid}×${next.grid}</b></span></div>
             <div class="expand-row"><span>同時受注枠</span><span>${cur.maxProjects}枠 → <b class="up">${next.maxProjects}枠</b></span></div>
             <div class="expand-row"><span>最大社員数</span><span>${cur.maxStaff}人 → <b class="up">${next.maxStaff}人</b></span></div>
             <div class="expand-row"><span>月間維持費</span><span>${cur.upkeep}万 → <b>${next.upkeep}万</b></span></div>
           </div>
           <button class="btn green full" id="btn-move-fac" ${!reqOk || G.money < next.moveCost ? 'disabled' : ''}>🏭 工場拡張を実行（${next.moveCost.toLocaleString()}万円）</button>`
        : `<div class="expand-cmp"><div class="expand-title"><span>現在：<b>${cur.name}（${cur.grid}×${cur.grid}）</b></span><span class="kpi-chip ok">👑 最大規模</span></div>
             <div class="expand-row"><span>同時受注枠</span><b>${cur.maxProjects}枠</b></div>
             <div class="expand-row"><span>最大社員数</span><b>${cur.maxStaff}人</b></div>
             <div class="expand-row"><span>月間維持費</span><b>${cur.upkeep}万</b></div>
           </div>`;
    }
    openModal('設備・研究・量産・拡張', tabs + content, '', true, '設備配置・移動中は自動で時間停止します！');
    mBody.querySelectorAll('[data-et]').forEach(b => b.addEventListener('click', () => { SFX.tap(); equipTab = b.dataset.et; openEquipModal(); }));
    bindMaintenance(openEquipModal);
    mBody.querySelectorAll('[data-place]').forEach(b => b.addEventListener('click', () => {
      const f = sim.getFacility(b.dataset.place); if (G.money < f.cost || G.money < 0) return; SFX.tap();
      enterBuildMode({ mode: 'buy', type: f.id, rot: 0 }, `「${f.name}」の配置先をタップ`);
    }));
    mBody.querySelectorAll('[data-rd]').forEach(b => b.addEventListener('click', () => {
      const res = sim.researchTech(G, b.dataset.rd);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      SFX.fanfare();
      if (res.msgs.some(m => m.includes('ドアアウター'))) triggerCutin('外板参入!!', 'ドアアウター受注解禁！');
      else triggerCutin('研究開発完了!', res.tech.name);
      if (res.msgs.length) res.msgs.forEach(m => showToast(m));
      else showToast(`🔬 「${res.tech.name}」を確立！`);
      saveGame(); updateHUD(); openEquipModal();
    }));
    mBody.querySelectorAll('[data-cancel-stamp]').forEach(b => b.addEventListener('click', () => {
      SFX.tap(); sim.cancelStampingContract(G, parseInt(b.dataset.cancelStamp, 10));
      showToast('量産受託を解除しました（プレス枠解放）'); saveGame(); openEquipModal();
    }));
    mBody.querySelectorAll('[data-floor]').forEach(b => b.addEventListener('click', () => {
      const fl = sim.getFloorType(b.dataset.floor); SFX.tap();
      enterBuildMode({ mode: 'floor', type: fl.id }, `🎨「${fl.name}」で塗る床をタップ`);
    }));
    mBody.querySelectorAll('[data-buyoem]').forEach(b => b.addEventListener('click', () => {
      const o = sim.getOem(b.dataset.buyoem); if (G.money < o.fee) return;
      G.money -= o.fee; G.unlockedOems[o.id] = true; SFX.fanfare();
      showToast(`🎉 ${o.name} 認定取得！`); announceMissions(sim.checkMissions(G)); saveGame(); openEquipModal();
    }));
    document.getElementById('btn-move-fac')?.addEventListener('click', () => {
      const next = data.FACTORIES[G.factoryLv + 1]; if (!next || G.money < next.moveCost) return;
      sim.remember(G,'会社',next.name+'に拡張');
      G.money -= next.moveCost; G.factoryLv = next.level; SFX.fanfare();
      const unlockMsgs = sim.checkUnlocks(G);
      if (unlockMsgs.length) {
        const doorMsg = unlockMsgs.find(m => m.includes('ドアアウター'));
        if (doorMsg) {
          triggerCutin('外板参入!!', 'ドアアウター受注解禁！');
          SFX.fanfare();
        }
        unlockMsgs.forEach(m => showToast(m));
      }
      announceMissions(sim.checkMissions(G));
      triggerCutin('工場拡張!!', `${next.name}（${next.grid}×${next.grid}）`);
      renderer.resizeCanvas(); renderer.resetCamera();
      saveGame(); openEquipModal();
    });
  }

  function maintenanceButton(detail = false) {
    const targets = G.placed.filter(p => (p.cond ?? 100) < 98);
    if (!targets.length || (detail && targets.length < 2)) return '';
    const cost = targets.reduce((sum, p) => sum + sim.getFacilityMaintCost(G, p), 0);
    return `<button class="btn green${detail?' full':''}" id="btn-maint-all" style="font-size:11px;padding:4px 7px">🔧 一括点検 ${targets.length}台（${cost}万）</button>`;
  }
  function bindMaintenance(refresh) {
    document.getElementById('btn-maint-all')?.addEventListener('click', () => {
      const res = sim.maintainAllFacilities(G);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      SFX.fix(); showToast(`🔧 ${res.count}設備を一括点検完了！(-${res.totalCost}万)`);
      saveGame(); updateHUD(); refresh();
    });
  }

  function openTileInspectModal(item) {
    const f = sim.getFacility(item.type), refund = Math.floor(f.cost * 0.5), layout = sim.computeLayoutBonuses(G);
    const sz = sim.getEffectiveSize(item.type, item.rot || 0);
    const lv = item.lv || 1, xp = item.xp || 0, cond = Math.round(item.cond ?? 100);
    const up = sim.getFacilityUpgradeCost(G, item);
    const maintCost = sim.getFacilityMaintCost(G, item);
    const mySyns = layout.activeSynergies.filter(s => s.a.id === item.id || s.b.id === item.id);
    const synHtml = mySyns.length ? mySyns.map(s => `<span class="tag tag-s">${s.name}</span>`).join('') : '<span class="item-sub">なし（関連設備を2マス以内に置こう）</span>';

    const floorTags = [];
    if (sim.itemHasAdjacentFloor(G, item, 'safety')) floorTags.push('<span class="tag tag-a">安全通路連携</span>');
    if (sim.itemOnFloor(G, item, 'epoxy')) floorTags.push('<span class="tag tag-a">エポキシ床効果</span>');
    if (sim.itemOnFloor(G, item, 'clean')) floorTags.push('<span class="tag tag-b">恒温検査室床</span>');

    const condCls = cond >= 60 ? '' : (cond >= 35 ? 'warn' : 'bad');
    const xpPct = up.max ? 100 : Math.min(100, Math.round((xp / up.reqXp) * 100));

    const addonsEquipped = (item.addons || []).map(aid => {
      const ad = sim.getAddon(aid);
      return ad ? `<div class="addon-slot"><span>⚙ <b>${ad.name}</b> <small>(${ad.desc})</small></span><button class="btn gray" data-rm-addon="${aid}" style="min-height:26px;padding:2px 6px;font-size:11px;">外す</button></div>` : '';
    }).join('');
    const availAddons = sim.getAvailableAddonsForFacility(G, item);
    const addonsAvailHtml = availAddons.length ? `<div class="card-list">` + availAddons.map(ad => {
      const rdLocked = ad.reqRd && !G.researched?.[ad.reqRd];
      const full = (item.addons || []).length >= 2;
      const rdName = rdLocked ? (sim.getRdTech(ad.reqRd)?.name || ad.reqRd) : '';
      return `<div class="item-card ${rdLocked ? 'locked' : ''}"><div class="item-info"><div class="item-name">${ad.name}</div><div class="item-sub">${rdLocked ? `🔒 要R&D「${rdName}」<br>` : ''}${ad.desc}</div></div>
        <button class="btn teal" data-add-addon="${ad.id}" ${rdLocked || full || G.money < ad.cost ? 'disabled' : ''} style="min-height:30px;padding:3px 8px;font-size:11.5px;">${ad.cost}万</button></div>`;
    }).join('') + `</div>` : '<div class="item-sub">装着できる追加アタッチメントはありません。</div>';

    openModal(`${f.name} (Lv.${lv})`,
      `<div class="item-card selected" style="margin-bottom:6px;"><div class="item-info">
         <div class="item-name">${f.name} <span class="tag tag-sz">${sz.w}×${sz.h}</span> <span class="tag tag-s">Lv.${lv}/5</span></div>
         <div class="item-sub">${f.desc}</div>
         <div class="item-sub" style="margin-top:4px;">精度コンディション：<b>${cond}%</b> ${cond < 60 ? '<span class="tag tag-e">性能低下中!</span>' : ''}</div>
         <div class="meter-wrap"><div class="meter-fill ${condCls}" style="width:${cond}%;"></div></div>
         <div class="item-sub" style="margin-top:4px;">稼働実績XP：<b>${xp}</b>${up.max ? ' (MAX)' : ` / 熟練割引目標:${up.reqXp}`}</div>
         <div class="meter-wrap"><div class="meter-fill xp" style="width:${xpPct}%;"></div></div>
       </div></div>
       <div style="display:flex;gap:5px;margin-bottom:7px;">
         ${up.max ? `<button class="btn gray" style="flex:1;" disabled>最大Lv5</button>` : `<button class="btn orange" id="btn-fac-up" style="flex:1;" ${G.money < up.cost || G.rp < up.rp ? 'disabled' : ''}>⬆強化 ${up.cost}万/${up.rp}P${up.discounted ? '(割)' : ''}</button>`}
         <button class="btn green" id="btn-fac-maint" style="flex:1;" ${maintCost === 0 ? 'disabled' : ''}>🔧点検 ${maintCost ? maintCost + '万' : '良好'}</button>
       </div>
       ${maintenanceButton(true)}
       <div class="sec-title">改造アタッチメント (${(item.addons || []).length}/2枠)</div>
       <div class="card-list" style="margin-bottom:5px;">${addonsEquipped || '<div class="item-sub">未装着</div>'}</div>
       ${addonsAvailHtml}
       <div class="sec-title" style="margin-top:7px;">発動中の相性・床効果</div><div>${synHtml} ${floorTags.join(' ')}</div>`,
      `<button class="btn" id="btn-tile-move" style="flex:1;">移動${isRotatable(item.type) ? '(回転可)' : ''}</button><button class="btn red" id="btn-tile-del" style="flex:1;">撤去(+${refund}万)</button>`);

    bindMaintenance(() => openTileInspectModal(item));
    document.getElementById('btn-fac-up')?.addEventListener('click', () => {
      const res = sim.upgradeFacility(G, item.id);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      SFX.fanfare(); renderer.addPopup(`Lv.${item.lv}!`, '#d48c00', item.c, item.r);
      showToast(`⬆ ${f.name}がLv.${item.lv}に進化！`); saveGame(); updateHUD(); openTileInspectModal(item);
    });
    document.getElementById('btn-fac-maint')?.addEventListener('click', () => {
      const res = sim.maintainFacility(G, item.id);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      SFX.fix(); showToast(`🔧 点検完了！コンディション100% (-${res.cost}万)`); saveGame(); openTileInspectModal(item);
    });
    mBody.querySelectorAll('[data-add-addon]').forEach(b => b.addEventListener('click', () => {
      const res = sim.equipFacilityAddon(G, item.id, b.dataset.addAddon);
      if (!res.ok) { SFX.bug(); showToast(res.reason); return; }
      SFX.build(); showToast(`⚙ 「${res.addon.name}」を装着！`); saveGame(); updateHUD(); openTileInspectModal(item);
    }));
    mBody.querySelectorAll('[data-rm-addon]').forEach(b => b.addEventListener('click', () => {
      sim.removeFacilityAddon(G, item.id, b.dataset.rmAddon);
      SFX.tap(); showToast('アタッチメントを取り外しました'); saveGame(); openTileInspectModal(item);
    }));
    document.getElementById('btn-tile-move').addEventListener('click', () => {
      SFX.tap();
      enterBuildMode({ mode: 'move', placeId: item.id, rot: item.rot || 0 }, `「${f.name}」の移動先をタップ`);
    });
    document.getElementById('btn-tile-del').addEventListener('click', () => {
      G.placed = G.placed.filter(p => p.id !== item.id);
      G.money += refund;
      const maxSlots = sim.getMaxStampingSlots(G);
      if ((G.stampingRuns || []).length > maxSlots) {
        G.stampingRuns = G.stampingRuns.slice(0, maxSlots);
        showToast(`撤去 (+${refund}万) ※枠減少により量産受託を解除`);
      } else {
        showToast(`撤去 (+${refund}万)`);
      }
      SFX.coin(); saveGame(); closeModal();
    });
  }

  /* ==================== INFO / DICTIONARY / MISSIONS / SYSTEM ==================== */
  function openManagement() {
    const access=sim.menuAccess(G);
    const alerts=sim.vendors.map((_,i)=>sim.vendorInfo(G,i))
      .filter(v=>v.state==='crisis').sort((a,b)=>a.remaining-b.remaining)
      .map(v=>`<button data-manage="supply">${escHtml(v.name)}の承継相談　あと${v.remaining}週 ›</button>`);
    const count=sim.lessons(G).filter(x=>!x.report).length;
    if (count) alerts.push(`<button data-manage="quality">未作成の対策書　${count}件 ›</button>`);
    const guide=(access.ceo && !G.successor && G.year<30 && introduce('ceo','事業承継で次の社長を選べます。')) ||
      (access.story && introduce('story','社史に会社と社員の出来事をまとめました。')) || '';
    openModal('経営',`<div class="management">
      ${alerts.length?`<section class="urgent"><h3>今、対応が必要です</h3>${alerts.join('')}</section>`:''}
      ${guide}
      <h3>会社を経営する</h3>
      <div class="menu-grid"><button data-manage="cash">資金繰り</button><button data-manage="oem">取引先・認定</button>
        ${access.quality?'<button data-manage="quality">対策書</button>':''}
        ${access.supply?'<button data-manage="supply">外注先</button>':''}
        ${access.ceo?'<button data-manage="ceo">事業承継</button>':''}</div>
      <h3>実績を振り返る</h3>
      <div class="menu-grid records"><button data-it="hist">型台帳</button><button data-it="combo">設備図鑑</button>
        <button data-it="miss">目標</button>${access.story?'<button id="chronicle">社史</button>':''}</div>
      <button class="plain-link" data-it="sys">設定・セーブ ›</button></div>`);
    mBody.querySelectorAll('[data-manage]').forEach(b=>b.onclick=()=>{
      if (b.dataset.manage==='oem') { equipTab='oem'; openEquipModal(); }
      else openDesk(b.dataset.manage);
    });
    mBody.querySelectorAll('[data-it]').forEach(b=>b.onclick=()=>{infoTab=b.dataset.it; openInfoModal();});
    document.getElementById('chronicle')?.addEventListener('click',()=>openChronicle(0,openManagement));
  }

  let infoTab = 'combo';
  function openInfoModal() {
    const tabs = `<div class="tabs-bar">
      <button class="tab-btn ${infoTab === 'combo' ? 'active' : ''}" data-it="combo">相性</button>
      <button class="tab-btn ${infoTab === 'spec' ? 'active' : ''}" data-it="spec">専門</button>
      <button class="tab-btn ${infoTab === 'miss' ? 'active' : ''}" data-it="miss">目標</button>
      <button class="tab-btn ${infoTab === 'hist' ? 'active' : ''}" data-it="hist">型台帳</button>
      <button class="tab-btn ${infoTab === 'sys' ? 'active' : ''}" data-it="sys">設定</button></div>`;
    let content = '';
    if (infoTab === 'combo') {
      const rankOrder = { S: 0, A: 1, B: 2, E: 3 };
      const allPairs = [];
      data.METHODS.forEach(m => {
        data.PARTS.forEach(pt => {
          const k = `${m.id}:${pt.id}`;
          const found = G.discoveredCombos[k];
          const bothUnlocked = !!(G.unlockedMethods[m.id] && G.unlockedParts[pt.id]);
          allPairs.push({ k, m, pt, found, bothUnlocked });
        });
      });
      const foundList = allPairs.filter(x => x.found).sort((a, b) => (rankOrder[a.found] ?? 9) - (rankOrder[b.found] ?? 9));
      const openUnverified = allPairs.filter(x => !x.found && x.bothUnlocked);
      const lockedPairs = allPairs.filter(x => !x.found && !x.bothUnlocked);

      const foundHtml = foundList.map(x => {
        const cm = sim.comboMeta(x.found);
        return `<div class="item-card selected"><div class="item-name">${x.m.name} × ${x.pt.name}</div><span class="tag ${cm.cls}">${cm.label}</span></div>`;
      }).join('');
      const openHtml = openUnverified.map(x =>
        `<div class="item-card"><div class="item-name">${x.m.name} × ${x.pt.name}</div><span class="tag tag-b">未検証</span></div>`
      ).join('');
      const lockedHtml = lockedPairs.slice(0, 12).map(x => {
        const mTxt = G.unlockedMethods[x.m.id] ? x.m.name : '？？？';
        const pTxt = G.unlockedParts[x.pt.id] ? x.pt.name : '？？？';
        return `<div class="item-card locked"><div class="item-name">${mTxt} × ${pTxt}</div><span class="tag tag-b">未解放</span></div>`;
      }).join('');

      content = `<div class="sec-title">発見済みコンボ (${foundList.length}/${allPairs.length})</div>
        <div class="card-list">${foundHtml || '<div class="item-sub">まだ納品で検証した組み合わせはありません。</div>'}</div>
        <div class="sec-title">受注可能・未検証 (${openUnverified.length})</div>
        <div class="card-list">${openHtml || '<div class="item-sub">現在解放中の組み合わせはすべて検証済みです！</div>'}</div>
        ${lockedPairs.length ? `<div class="sec-title">未解放コンボ (残${lockedPairs.length})</div><div class="card-list">${lockedHtml}</div>` : ''}`;
    } else if (infoTab === 'spec') {
      content = `<div class="card-list">` + data.SPECIALTY_AREAS.map(spItem => {
        const found = !!G.discoveredSpecs[spItem.id];
        const reqNames = spItem.req.map(id => sim.getFacility(id).name).join(' + ');
        return `<div class="item-card ${found ? 'selected' : ''}"><div class="item-info"><div class="item-name">${found ? '★' : ''}${spItem.name} ${found ? '<span class="tag tag-s">発見済</span>' : ''}</div><div class="item-sub">${found ? reqNames : 'ヒント: ' + sim.getFacility(spItem.req[0]).name + ' ほか2種'}<br>${spItem.desc}</div></div></div>`;
      }).join('') + `</div>`;
    } else if (infoTab === 'miss') {
      const doneCnt = Object.keys(G.claimedMissions || {}).length;
      content = `<div class="sec-title">社長の経営目標 (${doneCnt}/${data.MISSIONS.length})</div><div class="card-list">` +
        data.MISSIONS.map(m => {
          const done = !!G.claimedMissions[m.id];
          return `<div class="item-card ${done ? 'selected' : ''}"><div class="item-info"><div class="item-name">${done ? '✅' : '☐'} ${m.title}</div><div class="item-sub">報酬：${m.reward}</div></div>${done ? '<span class="tag tag-a">達成</span>' : ''}</div>`;
        }).join('') + `</div><div class="sec-title" style="margin-top:8px;">年末アワード受賞基準</div><div class="card-list">` +
        data.AWARD_BENCHMARKS.map(b => `<div class="item-card"><div class="item-info"><div class="item-name">${b.label} ${b.prize ? `(+${b.prize}万)` : ''}</div><div class="item-sub">基準：${b.reqText}</div></div></div>`).join('') + `</div>`;
    } else if (infoTab === 'hist') {
      content = G.history.length ? `<div class="ledger-tools">
        <input type="search" id="die-search" placeholder="型番号・客先・部品で検索" aria-label="型台帳を検索">
        <select id="die-filter" aria-label="型台帳の絞り込み"><option value="">すべて</option><option value="loss">赤字</option><option value="late">遅延</option>
        ${Object.entries(dieStates).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="item-sub" id="die-count" aria-live="polite"></div>
        <div class="card-list" id="die-list">` + G.history.map(h => {
        const pTxt = typeof h.profit === 'number' ? `${h.profit >= 0 ? '+' : ''}${h.profit}万` : '-';
        const dTxt = h.delayed ? `遅延${h.delayWeeks}週` : '納期OK';
        return `<div class="item-card ${h.isHof ? 'selected' : ''}"><div class="item-info"><div class="item-name">${h.isRush ? '🔥' : ''}${escHtml(h.title)} ${h.isHof ? '<span class="tag tag-s">優秀認定</span>' : ''}</div><div class="item-sub">${h.year}年${h.month}月 / Q:${h.total}点 / ${dTxt} / 粗利:<b>${pTxt}</b></div>${h.dieId?dieActions(h):incidentDetails(h)}</div></div>`;
      }).join('') + `</div>` : '<div class="item-sub">まだ納品実績がありません。</div>';
    } else {
      const salTot = G.staff.reduce((s, st) => s + (st.sal || 20), 0);
      const fixTot = sim.monthlyCash(G).fixed;
      const techGrade = sim.getCompanyTechGrade(G);
      content = `<div class="item-card" style="margin-bottom:7px;"><div class="item-info"><div class="item-name">🏭 ${escHtml(G.companyName || '浜風金型工業')} <span class="tag tag-s">${techGrade.title}</span></div><div class="item-sub">${sim.getFactory(G).name}（${sim.getFactory(G).grid}×${sim.getFactory(G).grid}）</div></div><button class="btn" id="btn-rename-factory">名前変更</button></div>
        <div class="item-card" style="margin-bottom:7px;"><div class="item-info"><div class="item-name">経営スコア: ${sim.calcClearScore(G).toLocaleString()} pt</div><div class="item-sub">優秀認定:${G.hallOfFameCount}回 / 受賞:${G.awards.length}回 / 累計粗利:${(G.stats?.totalProfit || 0).toLocaleString()}万</div></div></div>
        <div class="item-card" style="margin-bottom:7px;"><div class="item-info"><div class="item-name">月固定費 ${fixTot}万（与信下限 ${sim.getFactory(G).creditLimit}万）</div><div class="item-sub">給与${salTot}万＋維持費${sim.getFactory(G).upkeep}万${G.bailoutDebt+G.loan>0?' ／ 別途返済残 '+(G.bailoutDebt+G.loan)+'万':''}</div></div></div>
        <div class="card-list">
          <div class="item-card"><div class="item-info"><div class="item-name">業務改善</div>
          ${sim.officeUpgrades.map(u => `<div class="item-sub">${G.office?.[u.id] ? '✅' : '未実施　'}${u.title}${G.office?.[u.id] ? '<br>' + u.effect : ''}</div>`).join('')}</div></div>
          <button class="btn green full" id="btn-save-now">今すぐ手動セーブ</button>
          <button class="btn full" id="btn-save-export">セーブ書き出し（バックアップ）</button>
          <button class="btn gray full" id="btn-save-import">セーブ読込（復元）</button>
          <button class="btn red full" id="btn-reset-ask">最初からやり直す</button>
        </div>`;
    }
    if (infoTab==='hist' && sim.menuAccess(G).story) content='<button class="plain-link" id="chronicle">社史を見る ›</button>'+content;
    if (infoTab==='sys') content=`<button class="pick-btn full" id="menu-detail" aria-pressed="${G.detailedMenus}">詳細メニュー　${G.detailedMenus?'ON':'OFF'}</button>
      <div class="item-sub">ONで最初から全メニューを表示。OFFで経験に応じて案内します。実行条件は共通です。</div>`+content;
    openModal('記録・設定', '<button class="plain-link" id="to-menu">‹ 経営に戻る</button>'+tabs+content);
    document.getElementById('to-menu').onclick=openManagement;
    document.getElementById('menu-detail')?.addEventListener('click',()=>commitOps(g=>{
      g.detailedMenus=!g.detailedMenus;return true;
    },openInfoModal));
    document.getElementById('chronicle')?.addEventListener('click',()=>openChronicle());
    const search=document.getElementById('die-search'), filter=document.getElementById('die-filter');
    if (search) {
      const cards=Array.from(document.getElementById('die-list').children);
      const normalize=v=>v.normalize('NFKC').toLowerCase().replace(/[\s-]/g,'');
      const apply=()=>{
        const query=normalize(search.value), key=filter.value;
        let count=0;
        G.history.forEach((h,i)=>{
          const match=!key || (key==='loss'?h.profit<0:key==='late'?h.delayed:G.dies[h.dieId]?.state===key);
          const visible=match && normalize([h.dieId,h.oem,h.title].join(' ')).includes(query);
          cards[i].hidden=!visible;
          if (visible) count++;
        });
        document.getElementById('die-count').textContent=`該当 ${count} / ${cards.length}件 ／ 全社の修理・補給差引 ${signed(sim.serviceBalance(G))}（精算済）`;
      };
      search.oninput=filter.onchange=apply;
      apply();
    }
    mBody.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{
      const scroll=mBody.scrollTop;
      commitOps(g=>sim.moveDie(g,b.dataset.die,b.dataset.move),()=>{
        openInfoModal();
        document.getElementById('die-search').value=search.value;
        const restored=document.getElementById('die-filter');
        restored.value=filter.value; restored.onchange();
        mBody.scrollTop=scroll; showToast('型台帳を更新しました');
      });
    });
    mBody.querySelectorAll('[data-it]').forEach(b => b.addEventListener('click', () => { SFX.tap(); infoTab = b.dataset.it; openInfoModal(); }));
    document.getElementById('btn-rename-factory')?.addEventListener('click', () => { SFX.tap(); openRenameFactoryModal(() => { infoTab = 'sys'; openInfoModal(); }); });
    document.getElementById('btn-save-now')?.addEventListener('click', () => { if (saveGame()) { SFX.coin(); showToast('💾 セーブしました！'); } });
    document.getElementById('btn-save-export')?.addEventListener('click', () => {
      SFX.tap(); saveGame();
      const bytes = new TextEncoder().encode(JSON.stringify(G)); let bin = ''; bytes.forEach(b => bin += String.fromCharCode(b)); const b64 = btoa(bin);
      openModal('セーブ書き出し', `<textarea class="intro-input" id="exp-text" rows="5" readonly style="font-size:11.5px;word-break:break-all;">${b64}</textarea>`, `<button class="btn green full" id="btn-exp-copy">コピー</button><button class="btn gray full" id="btn-exp-close">戻る</button>`);
      document.getElementById('btn-exp-copy')?.addEventListener('click', () => {
        document.getElementById('exp-text')?.select();
        if (navigator.clipboard) navigator.clipboard.writeText(b64).catch(() => {});
        SFX.coin(); showToast('📋 コピーしました！');
      });
      document.getElementById('btn-exp-close')?.addEventListener('click', () => { SFX.tap(); infoTab = 'sys'; openInfoModal(); });
    });
    document.getElementById('btn-save-import')?.addEventListener('click', () => {
      SFX.tap();
      openModal('セーブ読込（復元）', `<textarea class="intro-input" id="imp-text" rows="5" placeholder="書き出しコードまたはJSONの内容を貼り付け" style="font-size:11.5px;word-break:break-all;"></textarea>`, `<button class="btn green full" id="btn-imp-ok">復元する</button><button class="btn gray full" id="btn-imp-cancel">戻る</button>`);
      document.getElementById('btn-imp-ok')?.addEventListener('click', () => {
        try {
          const raw = (document.getElementById('imp-text')?.value || '').trim();
          const obj = raw.startsWith('{') ? JSON.parse(raw) :
            JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/\s+/g, '')), c => c.charCodeAt(0))));
          if (!obj || !obj.year || !Array.isArray(obj.placed)) throw new Error('invalid');
          G = sim.migrateSave(obj); if (saveGame()) { SFX.fanfare(); showToast('✅ 復元しました！'); }
          renderer.resizeCanvas(); renderer.resetCamera(); closeModal();
        } catch (e) { SFX.bug(); showToast('⚠️ データ形式が正しくありません'); }
      });
      document.getElementById('btn-imp-cancel')?.addEventListener('click', () => { SFX.tap(); infoTab = 'sys'; openInfoModal(); });
    });
    document.getElementById('btn-reset-ask')?.addEventListener('click', () => {
      openModal('データ初期化の確認', '<div class="item-sub">進行データをすべて消去して1年目からやり直します。</div>', `<button class="btn gray full" id="btn-rst-no">キャンセル</button><button class="btn red full" id="btn-rst-yes">初期化する</button>`);
      document.getElementById('btn-rst-no').addEventListener('click', () => { SFX.tap(); closeModal(); });
      document.getElementById('btn-rst-yes').addEventListener('click', () => {
        try { localStorage.removeItem(sim.SAVE_KEY); } catch (e) {}
        G = sim.createInitialState(); SFX.tap(); closeModal(false); renderer.resizeCanvas(); renderer.resetCamera(); openIntroModal();
      });
    });
  }

  function openRenameFactoryModal(onDone) {
    openModal('工場名の変更', `<input class="intro-input" id="rename-factory-input" maxlength="12" value="${escHtml(G.companyName || '浜風金型工業')}">`, `<button class="btn gray full" id="btn-ren-cancel">キャンセル</button><button class="btn green full" id="btn-ren-save">変更する</button>`);
    const inp = document.getElementById('rename-factory-input');
    const commit = () => {
      const val = (inp?.value || '').trim().slice(0, 12);
      if (!val) return;
      G.companyName = val; SFX.coin(); saveGame(); updateHUD();
      showToast(`🏭 「${val}」に変更しました！`);
      if (onDone) onDone(); else closeModal();
    };
    document.getElementById('btn-ren-cancel')?.addEventListener('click', () => { SFX.tap(); if (onDone) onDone(); else closeModal(); });
    document.getElementById('btn-ren-save')?.addEventListener('click', commit);
  }
  document.getElementById('rank-badge').addEventListener('click', () => { SFX.tap(); if (!buildMode) openRenameFactoryModal(); });

  /* ==================== AUDIT, AWARD & 15Y SUMMARY ==================== */
  function openAuditModal(done) {
    G.activeAudit = done;
    saveGame();
    const { record: rec, scores, settlement, perWeek, firstDiscover, lvUpMsg, isTrend, trustDelta, unlocks, doneMissions, rankUpMsg, stampingOffer, hofCapNote } = done;
    const names = ['設計監査(精)', '量産監査(生)', '耐久品証(寿)', '成形購買(成)'];
    const audCols = ['#1e3a8a', '#374151', '#0f766e', '#7c2d12'];
    const grid = scores.map((sc, i) => `<div class="audit-box" id="aud-b-${i}"><div class="px-win sm"><canvas class="px-actor" width="32" height="32" data-kind="auditor" data-col="${audCols[i]}" data-idx="${i}" data-mood="think" id="aud-c-${i}"></canvas></div><div class="item-sub" style="font-weight:700;">${names[i]}</div><div class="audit-score" id="aud-s-${i}">-</div><div class="audit-bar-wrap"><div class="audit-bar" id="aud-bar-${i}"></div></div></div>`).join('');
    // Keep the mandatory choice for stamping and any queued events ahead of a new order.
    const canContinue = !G.projects.length && !stampingOffer && !G.pendingAudits.length &&
      !G.pendingTickEvents.length && !G.milestoneQueue.length;
    const footHtml = stampingOffer
      ? `<button class="btn teal full" id="btn-audit-stamp" disabled>🏭 自社プレスで量産受託も開始！（+${stampingOffer.perWeek}万×${stampingOffer.weeks}週 / 受託後の空き ${Math.max(0, sim.computeMachineCapacities(G).tryout - stampingOffer.capUsed).toFixed(1)}）</button><button class="btn orange full" id="btn-audit-ok" disabled>🚚 金型のみ納品して完了</button>`
      : `<button class="btn orange full" id="btn-audit-ok" disabled>閉じる</button>` +
        (canContinue ? `<button class="btn orange full" id="btn-audit-next" disabled>${needsRecovery()?'小仕事で稼ぐ':'次の案件を見積る'}</button>` : '');
    const totalCost = (rec.materialCost || 0) + (rec.extraCost || 0) + (rec.reworkCost || 0) + (rec.laborCostAcc || 0);
    const delayChip = rec.delayed
      ? `<span class="kpi-chip cost">遅延 ${rec.delayWeeks}週</span>`
      : (rec.earlyBonus ? `<span class="kpi-chip ok">早期 +8%</span>` : `<span class="kpi-chip ok">納期通り</span>`);
    openModal('OEM品質監査＆QCD精算',
      `<div style="text-align:center;font-size:14px;font-weight:700;">${rec.isRush ? '🔥' : ''}${rec.title}</div><div class="audit-grid">${grid}</div>
       <div class="big-total" id="aud-total">採点中…</div>
       <div class="quote-box" id="aud-pay" style="opacity:0.25;">
         <div class="audit-kpi-grid">
           <div class="audit-kpi"><div class="audit-kpi-lbl">売上総額</div><div class="audit-kpi-val">${rec.revenue.toLocaleString()}万</div></div>
           <div class="audit-kpi"><div class="audit-kpi-lbl">原価合計</div><div class="audit-kpi-val">-${totalCost.toLocaleString()}万</div></div>
           <div class="audit-kpi ${rec.profit >= 0 ? 'good' : 'bad'}"><div class="audit-kpi-lbl">最終粗利</div><div class="audit-kpi-val">${rec.profit >= 0 ? '+' : ''}${rec.profit.toLocaleString()}万</div></div>
         </div>
         <div class="kpi-row">${delayChip}<span class="kpi-chip rp">信頼 ${trustDelta >= 0 ? '+' : ''}${trustDelta}</span><span class="kpi-chip time">今回精算 ${settlement >= 0 ? '+' : ''}${settlement}万</span>${isTrend ? '<span class="kpi-chip warn">🔥トレンド</span>' : ''}</div>
         <div class="item-sub" style="margin-top:3px;font-size:10.5px;">内訳：材${rec.materialCost}＋外注${rec.extraCost}＋手戻${rec.reworkCost}＋労務${rec.laborCostAcc}｜${perWeek > 0 ? `量産保全 +${perWeek}万/週×8` : '26点+・不具1以下で量産保全'}</div>
         ${Number.isFinite(rec.initialProfit) ? `<div class="item-sub">受注時の予想粗利 ${signed(rec.initialProfit)} ／ 差額 ${signed(rec.profit - rec.initialProfit)}</div>` : ''}
         ${rec.dieId?dieReport(rec):incidentDetails(rec)}
         ${hofCapNote ? `<div class="kpi-row"><span class="kpi-chip warn">${hofCapNote}</span></div>` : ''}
         ${rankUpMsg ? `<div class="item-sub">${rankUpMsg}</div>` : ''}${firstDiscover ? '<div class="kpi-row"><span class="kpi-chip ok">📘 新コンボを図鑑登録！</span></div>' : ''}${lvUpMsg ? `<div class="kpi-row"><span class="kpi-chip ok">⬆ ${lvUpMsg}</span></div>` : ''}
       </div>`,
      footHtml, false, '32点以上で優秀サプライヤー認定！');
    if (stampingOffer) mFoot.classList.add('stack');

    scores.forEach((sc, i) => {
      setTimeout(() => {
        const sEl = document.getElementById(`aud-s-${i}`), bEl = document.getElementById(`aud-b-${i}`);
        if (!sEl) return;
        sEl.innerHTML = `${sc}<span style="font-size:11px;color:#5a759e;">/10</span>`;
        const barEl = document.getElementById(`aud-bar-${i}`);
        if (barEl) {
          barEl.className = 'audit-bar ' + (sc >= 8 ? 'high' : (sc >= 6 ? 'mid' : 'low'));
          barEl.style.width = `${Math.max(6, Math.min(100, sc * 10))}%`;
        }
        bEl?.classList.add('reveal');
        const cEl = document.getElementById(`aud-c-${i}`); if (cEl) cEl.dataset.mood = sc >= 8 ? 'happy' : (sc <= 5 ? 'panic' : 'walk');
        SFX.tick();
        if (i === 3) {
          document.getElementById('aud-total').textContent = `合計 ${rec.total} / 40点 ${rec.isHof ? '🏆優秀認定!' : ''}`;
          document.getElementById('aud-pay').style.opacity = '1';
          document.getElementById('btn-audit-ok').disabled = false;
          const sBtn = document.getElementById('btn-audit-stamp');
          if (sBtn) sBtn.disabled = false;
          const next = document.getElementById('btn-audit-next');
          if (next) next.disabled = false;
          SFX.fanfare();
        }
      }, 280 * (i + 1));
    });
    document.getElementById('btn-audit-stamp')?.addEventListener('click', () => {
      delete G.activeAudit;
      const sr = sim.startStampingContract(G, stampingOffer);
      if (sr.ok) {
        SFX.fanfare();
        setTicker(`🏭 量産受託開始：「${stampingOffer.title}」毎週+${stampingOffer.perWeek}万×${stampingOffer.weeks}週！`);
        showToast(`🏭 量産ライン稼働開始！`);
      }
      unlocks.forEach(u => showToast(u));
      announceMissions(doneMissions);
      saveGame(); closeModal();
    });
    function completeDelivery(next) {
      SFX.tap();
      unlocks.forEach(u => showToast(u));
      announceMissions(doneMissions);
      delete G.activeAudit;
      renderer.triggerTruckShipment();
      saveGame(); closeModal();
      if (next && !modalOpen) openNextOrder();
    }
    document.getElementById('btn-audit-ok').onclick = () => completeDelivery(false);
    document.getElementById('btn-audit-next')?.addEventListener('click', () => completeDelivery(true));
  }

  function openAwardModal(savedRes = null) {
    const res = savedRes || sim.evaluateYearAwards(G);
    G.activeAward = res;
    saveGame();
    const listHtml = res.rows.map((r, i) => `
      <div class="aw-row ${r.gp ? 'gp-slot' : ''}" id="aw-r-${i}">
        <div><div style="font-size:11px;color:#334155;">${r.label}（${r.reqText}）</div><div id="aw-w-${i}" style="font-weight:700;">集計中…</div></div>
        <span class="aw-badge" id="aw-b-${i}">発表待ち</span>
      </div>`).join('');
    const isEnding = sim.milestone(G);
    openModal('年末アワード授賞式',
      `<div class="aw-stage">
         <div class="aw-title">🏆 ${G.year}年 日本金型大賞</div>
         <div class="aw-sub">${escHtml(G.companyName || '浜風金型工業')} ノミネート発表！</div>
         <div class="aw-canvas-wrap"><canvas class="px-actor" width="160" height="40" data-kind="award_stage" data-win="${res.prize > 0 ? 1 : 0}"></canvas></div>
       </div>
       <div class="aw-list">${listHtml}</div>
       <div class="item-card" id="aw-sum" style="margin-top:7px;opacity:0.25;">
         <div class="item-info"><div class="item-name" id="aw-sum-t">集計中…</div><div class="item-sub" id="aw-sum-s"></div></div>
       </div>`,
      isEnding ? `<button class="btn orange full" id="aw-summary" disabled>${G.year}年間の経営総括を見る</button>` : `<button class="btn orange full" id="aw-ok" disabled>新年へ！</button>`,
      false, '地道に認定・品質を磨いて大賞GPを目指そう！');
    SFX.drumroll();
    if (SFX.bgmOn) SFX.setBgmMode('award');

    res.rows.forEach((r, i) => {
      setTimeout(() => {
        const rowEl = document.getElementById(`aw-r-${i}`);
        if (!rowEl) return;
        rowEl.classList.add('show');
        if (r.ours) rowEl.classList.add(r.bad ? 'recall' : (r.gp ? 'gp' : 'win'));
        document.getElementById(`aw-w-${i}`).textContent = r.winner;
        document.getElementById(`aw-b-${i}`).textContent = r.ours ? (r.gp ? '🏆受賞!' : (r.bad ? '💀受賞' : '🥈受賞!')) : '他社';
        SFX.tick();
        if (i === res.rows.length - 1) {
          document.getElementById('aw-sum').style.opacity = '1';
          const recall = res.rows.some(row => row.ours && row.bad);
          const prize = res.prize > 0 ? `獲得賞金 +${res.prize.toLocaleString()}万円！` : '';
          document.getElementById('aw-sum-t').textContent = recall
            ? `💀 リコール大賞を受賞…${prize ? ' ／ ' + prize : ''}`
            : prize || '今年は惜しくも賞金なし…基準をチェック！';
          const research = recall && !prize ? '反省で研究' : '研究';
          document.getElementById('aw-sum-s').textContent = `信頼 ${res.trustBonus >= 0 ? '+' : ''}${res.trustBonus}`
            + (res.rpBonus ? ` / ${research}+${res.rpBonus}P` : '');
          if (res.prize > 0) SFX.fanfare();
          const b = document.getElementById(isEnding ? 'aw-summary' : 'aw-ok');
          if (b) b.disabled = false;
        }
      }, 320 * (i + 1));
    });
    if (isEnding) {
      document.getElementById('aw-summary').addEventListener('click', () => {
        SFX.tap();
        commitOps(sim.completeTerm,()=>{announceMissions(res.doneMissions); openEndingSummaryModal();});
      });
    } else {
      document.getElementById('aw-ok').addEventListener('click', () => {
        SFX.tap(); delete G.activeAward; if (SFX.bgmOn) SFX.setBgmMode('normal');
        announceMissions(res.doneMissions); saveGame(); closeModal();
      });
    }
  }

  function openEndingSummaryModal() {
    const score = sim.calcClearScore(G);
    const best = G.history.reduce((a, b) => (!a || b.total > a.total ? b : a), null);
    openModal(`🎉 ${G.year}年間 経営総括レポート`,
      `<div class="intro-banner"><div class="intro-logo">完走おめでとう！</div><div class="intro-sub">${escHtml(G.companyName)} 総合スコア ${score.toLocaleString()} pt</div></div>
       <div class="summary-kpi">
         <div class="summary-box"><div class="item-sub">累計粗利</div><div class="summary-val">${(G.stats?.totalProfit || 0).toLocaleString()}万</div></div>
         <div class="summary-box"><div class="item-sub">納品件数 / 認定</div><div class="summary-val">${G.history.length}件 / ${G.hallOfFameCount}</div></div>
         <div class="summary-box"><div class="item-sub">アワード受賞</div><div class="summary-val">${G.awards.length}回</div></div>
         <div class="summary-box"><div class="item-sub">コンボ / 専門</div><div class="summary-val">${Object.keys(G.discoveredCombos).length} / ${Object.keys(G.discoveredSpecs).length}</div></div>
       </div>
       ${G.year===15&&!G.successor?`<details class="ops" id="passing"><summary>二代目を選んで30年目へ</summary>${successionPanel()}</details>`:
         `<div class="ops">${G.successor?'二代目 '+escHtml(G.successor.name)+' 社長':'創業者が続投'} ／ 対策書${Object.keys(G.reports).length}件</div>`}
       <button class="pick-btn story-link" id="ending-story">${G.year}年間の社史を見る</button>
       <div class="item-sub">購買担当との取引 ${Object.keys(G.contacts).length}人 ／ 指名受注 ${Object.values(G.contacts).filter(c=>c.outcome==='accept').length}件</div>
       <div class="ops">修理・補給完了 ${G.serviceOrders.filter(o=>o.state==='settled').length}件 ／ 継承 ${G.handoffs.length}件 ／ 海外移管 ${G.transfer?.finished?'完了':G.transfer?'輸送・トライ中':'なし'}</div>
       ${standings()}
       ${best ? `<div class="quote-box"><b>🏆 代表作金型：</b>${escHtml(best.title)}（${best.total}点 / 粗利${best.profit}万）</div>` : ''}`,
      `<button class="btn green full" id="end-cont">このまま続ける</button><button class="btn orange full" id="end-ng">引き継ぎ周回する</button>`,
      false, '素晴らしい金型人生でした！');
    mFoot.classList.add('stack');
    mBody.querySelectorAll('[data-president]').forEach(b=>b.onclick=()=>commitOps(g=>{
      if (!sim.handOver(g,+b.dataset.president)) return false;
      delete g.activeEnding; return true;
    },()=>{if (SFX.bgmOn) SFX.setBgmMode('normal'); closeModal();}));
    document.getElementById('ending-story').onclick=()=>openChronicle(0,openEndingSummaryModal);
    document.getElementById('end-cont').onclick=()=>commitOps(g=>{delete g.activeEnding;return true;},()=>{
      SFX.tap(); if(SFX.bgmOn) SFX.setBgmMode('normal'); closeModal();
    });
    document.getElementById('end-ng').addEventListener('click', () => {
      SFX.fanfare();
      delete G.activeEnding;

      G = sim.createInitialState({ unlockedMethods: G.unlockedMethods, unlockedParts: G.unlockedParts, methodLv: G.methodLv, dirPoints: G.dirPoints, discoveredCombos: G.discoveredCombos, discoveredSpecs: G.discoveredSpecs,
        discoveredDirParts: G.discoveredDirParts, researched: G.researched, clientRep: G.clientRep,
        rankings:G.rankings, ngPlusCount: G.ngPlusCount + 1 });
      closeModal(false); renderer.resizeCanvas(); renderer.resetCamera(); openIntroModal();
    });
  }

  /* ==================== EVENTS (CONTEXTUAL, RUSH ORDERS, INSTANT!) ==================== */
  function openExpoModal() {
    openModal('オートモールド展（7月）',
      `<div class="card-list">
        <div class="item-card"><div class="item-info"><div class="item-name">小ブース出展</div><div class="item-sub">信頼度+8 / 研究+6P</div></div><button class="btn orange" id="expo-s" ${G.money < 150 ? 'disabled' : ''}>150万</button></div>
        <div class="item-card"><div class="item-info"><div class="item-name">大型実演ブース</div><div class="item-sub">信頼度+20 / 研究+14P</div></div><button class="btn orange" id="expo-l" ${G.money < 450 ? 'disabled' : ''}>450万</button></div>
      </div>`, `<button class="btn gray full" id="expo-no">今年は見送る</button>`, false);
    document.getElementById('expo-s').addEventListener('click', () => { G.money -= 150; G.trust += 8; G.rp += 6; SFX.fanfare(); sim.checkUnlocks(G).forEach(u => showToast(u)); saveGame(); closeModal(); });
    document.getElementById('expo-l').addEventListener('click', () => { G.money -= 450; G.trust += 20; G.rp += 14; SFX.fanfare(); sim.checkUnlocks(G).forEach(u => showToast(u)); saveGame(); closeModal(); });
    document.getElementById('expo-no').addEventListener('click', () => { SFX.tap(); saveGame(); closeModal(); });
  }

  function openTechSymposiumModal() {
    openEventCard('🏫', '秋季・金型技術交流会（10月）',
      '地元の工業大学・公設試から共同研究のお誘いが届きました！どちらに注力しますか？',
      [
        { label: '研究データを共有（研究+15P）', cls: 'orange', onClick: () => { G.rp += 15; showToast('💾 研究データ +15P！'); } },
        { label: '社員の技術研修（全員能力+2）', cls: 'green', onClick: () => { G.staff.forEach(s => { s.des += 2; s.mac += 2; s.fin += 2; s.adj += 2; }); showToast('📚 全社員の能力がアップ！'); } }
      ]);
  }

  function openChallengeModal(projId) {
    const p = G.projects.find(x => x.id === projId);
    if (!p) return;
    const s = G.staff[Math.floor(Math.random() * G.staff.length)];
    let boostRp = 0;
    const render = () => {
      const rate = Math.min(80, 45 + boostRp * 5);
      const maxAddRp = Math.max(0, Math.min(2, Math.floor(G.rp) - boostRp, Math.ceil((80 - rate) / 5)));
      openModal(`技術挑戦（${p.title}）`,
        `<div class="item-card" style="margin-bottom:7px;">${makeStaffActorWin(s, 'fire', '', '🔥')}<div class="item-info"><div class="item-name">${s.name}からの技術提案！</div><div class="item-sub">「スプリングバック0.1mm見込み補正に挑戦しませんか？」</div></div></div>
         <div class="item-card"><div class="item-info"><div class="item-name">成功率：<b>${rate}%</b>（研究投入:${boostRp}P）</div><div class="item-sub">失敗すると不具合 +5 件</div></div><button class="btn" id="btn-ch-rp" ${maxAddRp <= 0 ? 'disabled' : ''}>研究+${maxAddRp || 2}P</button></div>`,
        `<button class="btn gray" id="btn-ch-skip" style="flex:1;">見送る</button><button class="btn orange" id="btn-ch-go" style="flex:2;">挑戦する！(${rate}%)</button>`, false);
      document.getElementById('btn-ch-rp')?.addEventListener('click', () => { SFX.tap(); boostRp += maxAddRp; render(); });
      document.getElementById('btn-ch-skip').addEventListener('click', () => { SFX.tap(); saveGame(); closeModal(); });
      document.getElementById('btn-ch-go').addEventListener('click', () => {
        G.rp -= boostRp;
        if (Math.random() * 100 < rate) { p.stats.prec += 18; p.stats.form += 16; s.fire = 3.5; s.bubble = '大成功!!'; s.bubbleT = 3.0; SFX.fanfare(); showToast('✨ 見込み補正 大成功！'); }
        else { p.bugs += 5; SFX.bug(); showToast('💥 挑戦失敗…不具合+5件'); }
        saveGame(); closeModal();
      });
    };
    render();
  }

  function openShopIncident(item, p) {
    if (item.effect) {
      G.activeIncident = { id: item.id };
      const affordable = G.money >= item.cost;
      openEventCard(item.icon, item.title, item.text + '<br><b>' + item.effect + '</b>', [
        { label: '実施する（−' + item.cost + '万）' + (affordable ? '' : ' 資金不足'), cls: 'green', disabled: !affordable,
          onClick: () => {
            if (sim.installOfficeUpgrade(G, item.id)) {
              SFX.coin(); setTicker(item.title + '完了！ ' + item.effect); showToast(item.effect);
            }
            delete G.activeIncident;
          } },
        { label: '今回は見送る', cls: 'gray', onClick: () => { delete G.activeIncident; } }
      ], '業務改善案　会社資金 ' + G.money + '万円', false, 'sec');
      return;
    }
    const repeat=p.risks?.find(r=>r.id===item.id && r.repeated);
    if (repeat) item={...item,text:'<b>再発 ／ '+escHtml(repeat.dieId)+'の対策書なし</b><br>'+item.text};
    if (item.id === 'draw_split' || item.id === 'coat_drift') {
      const previous = G.activeIncident;
      const a = sim.beginIncident(G, item.id, p.id);
      if (previous && previous !== a) saveGame();
      const choices = item.choices.map((choice, index) => ({
        label: choice.label + '（−' + choice.cost + '万' + (choice.bugs ? '・不具合+' + choice.bugs : '') + '）',
        cls: index ? 'gray' : 'orange',
        commit: () => {
          const nextState = sim.resolveIncident(G, a.instanceId, choice.id);
          if (!nextState) return false;
          if (!saveGame(nextState)) {
            showToast('保存できません。選択は未確定です。空き容量を確認して再試行してください');
            return false;
          }
          G = nextState;
          if (!G.activeIncident) showToast((choice.coat ? '割れが止まり、寸法も合格！' : choice.label) + ' −' + choice.cost + '万');
          return true;
        }
      }));
      openEventCard(item.icon, item.title, '<b>' + escHtml(p.title) + '</b><br>' + item.text,
        choices, '現場からの連絡・手戻り原価に計上', true);
      return;
    }
    G.activeIncident = { id: item.id, projId: p.id };
    const choices = item.choices.map((choice, i) => {
      const effects = [
        choice.cost && '-' + choice.cost + '万',
        choice.wait && '工程停止' + choice.wait + '週',
        choice.riskCost && '超過時−' + choice.riskCost + '万',
        choice.bugs && '不具合+' + choice.bugs,
        choice.setback && '進捗-' + choice.setback + '%',
        choice.energy && '全員の気力-' + choice.energy,
        choice.trustLoss && '信頼-' + choice.trustLoss
      ].filter(Boolean).join('・');
      return {
        label: choice.label + '（' + effects + '）', cls: i ? 'gray' : 'orange',
        onClick: () => {
          const before = G.money;
          const next = sim.resolveShopChoice(G, p, choice);
          if (next) return openShopIncident(next, p);
          delete G.activeIncident;
          if (choice.riskCost) {
            const result = before > G.money ? '工数を過小評価！ 追加原価−' + (before - G.money) + '万' : '今回は見積もり内に収まった';
            setTicker(result); showToast(result); return;
          }
          showToast((choice.coat ? '割れが止まり、寸法も合格！' : choice.label) + ' ' + effects);
        }
      };
    });
    openEventCard(item.icon, item.title, '<b>' + p.title + '</b><br>' + item.text,
      choices, '現場からの連絡・費用は案件の手戻り原価に計上', true);
  }

  function handleRandomFactoryEvent(ev) {
    if (!ev) return;
    const s = G.staff[Math.floor(Math.random() * G.staff.length)];
    const p = ev.projId ? G.projects.find(x => x.id === ev.projId) : G.projects.find(x => x.type === 'main');

    const incident = sim.getShopIncident(ev.id);
    if (incident) {
      if (incident.effect || p) openShopIncident(incident, p);
      return;
    }

    // Non-blocking instant minor positive events!
    if (ev.id === 'steel_scrap') {
      const scrapPay = 70 + G.placed.length * 14;
      G.money += scrapPay; SFX.coin();
      renderer.addPopup(`鉄くず+${scrapPay}万`, '#d48c00', 2, 2);
      setTicker(`♻ 鉄くず回収：+${scrapPay}万円を受取！`);
      showToast(`♻ 鉄くず売却 +${scrapPay}万`);
      return;
    }
    if (ev.id === 'calendar') {
      G.trust += 4; G.money += 40; SFX.coin();
      setTicker('📅 町工場カレンダー掲載：信頼+4＆謝礼+40万！');
      showToast('📅 カレンダー掲載 +40万・信頼+4');
      return;
    }
    if (ev.id === 'neighbor_gift') {
      G.staff.forEach(x => { x.energy = Math.min(100, x.energy + 25); x.bubble = 'うまい!'; x.bubbleT = 2; });
      setTicker('🍊 隣工場の差し入れで全社員の気力+25！');
      showToast('🍊 差し入れでお茶休憩（気力+25）');
      return;
    }

    if (ev.id === 'rush_order') {
      const tpl = data.RUSH_TEMPLATES[Math.floor(Math.random() * data.RUSH_TEMPLATES.length)];
      const unlockedOems = data.OEMS.filter(o => G.unlockedOems[o.id]);
      const oem = unlockedOems[unlockedOems.length - 1] || data.OEMS[0];
      const methodId = G.unlockedMethods[tpl.methodId] ? tpl.methodId : 'single';
      const candParts = tpl.partPool.filter(pid => G.unlockedParts[pid]);
      const partId = candParts[Math.floor(Math.random() * candParts.length)] || 'bracket';
      const part = sim.getPart(partId);
      const matTier = sim.getMaturationTier(part);
      const rk = sim.getClientRankInfo(G, oem.id);
      const rushDeadline = Math.max(6, oem.deadlineWeeks + (part.deadlineAdd || 0) + Math.floor(matTier.deadlineAdd / 2) + tpl.deadlineDelta);
      const estPay = Math.round(oem.basePay * (part.payMult || 1.0) * matTier.payMult * rk.payMult * tpl.payMult);
      openEventCard('🔥', tpl.headline,
        `${tpl.speakerName}：${tpl.desc}<br><br>案件：<b>${sim.getMethod(methodId).name}×${sim.getPart(partId).name}</b>（${oem.materialLabel}）<br>契約納期:<b>${rushDeadline}週</b>｜基準単価:<b>${estPay}万</b>（既存案件と人・機械を取り合います）`,
        [
          { label: `割り込み受諾！（枠一時+1 / 単価${estPay}万）`, cls: 'orange', onClick: () => {
            const res = sim.startMainProject(G, { oemId: oem.id, methodId, partId, policyId: 'rush', treatmentId: 'none', dirs: G.draft.dirs }, { isRush: true, rushPayMult: tpl.payMult, deadlineWeeks: rushDeadline, ignoreFunds: true });
            if (res.ok) {
              SFX.fanfare();
              setTicker(`🔥 特急割込「${res.project.title}」開始！優先度管理が勝負です`);
              showToast('🔥 特急案件を割り込み受注！');
            }
          }},
          { label: 'キャパオーバーで断る（信頼-2）', cls: 'gray', onClick: () => { G.trust = Math.max(0, G.trust - 2); showToast('丁重に辞退しました（信頼-2）'); } }
        ], '受諾すると既存案件とMC・プレスを取り合います！', true, tpl.speaker);
    } else if (ev.id === 'dumb_sales_lowball') {
      const unlockedOems = data.OEMS.filter(o => G.unlockedOems[o.id]);
      const oem = unlockedOems[0];
      const partId = 'bracket';
      openEventCard('🤡', '営業部長が激安値で勝手に受注！',
        `営業部長・鮫島：「実績作りです！」と<b>採算ギリギリ(単価-28%)・短納期</b>の案件にハンコを押して帰ってきました！どう対処しますか？`,
        [
          { label: '社長が直談判で値戻し交渉（50%成功）', cls: 'green', onClick: () => {
            if (Math.random() < 0.5) {
              const res = sim.startMainProject(G, { oemId: oem.id, methodId: 'prog', partId, policyId: 'normal', treatmentId: 'none', dirs: G.draft.dirs }, { isRush: true, rushPayMult: 1.05, ignoreFunds: true });
              if (res.ok) showToast('🤝 適正価格に戻して受注！');
            } else {
              const res = sim.startMainProject(G, { oemId: oem.id, methodId: 'prog', partId, policyId: 'rush', treatmentId: 'none', dirs: G.draft.dirs }, { isRush: true, isLowball: true, rushPayMult: 1.0, ignoreFunds: true });
              if (res.ok) showToast('💦 値戻し失敗…激安案件を背負った！');
            }
          }},
          { label: '現場で受け止める（完遂で信頼+6）', cls: 'orange', onClick: () => {
            const res = sim.startMainProject(G, { oemId: oem.id, methodId: 'prog', partId, policyId: 'rush', treatmentId: 'none', dirs: G.draft.dirs }, { isRush: true, isLowball: true, rushPayMult: 1.0, ignoreFunds: true });
            if (res.ok) showToast('🔥 赤字覚悟で押し付け案件を受諾…');
          }},
          { label: '頭を下げて白紙撤回（信頼-4）', cls: 'red', onClick: () => { G.trust = Math.max(0, G.trust - 4); showToast('🙇 謝罪して撤回（信頼-4）'); } }
        ], 'これぞ町工場の営業トラブル…', true, 'sales');
    } else if (ev.id === 'tool_break' && p) {
      const mult = ev.mult || 1.0;
      const c1 = Math.round(pctLoss(0.07, 35) * mult), c2 = Math.round(pctLoss(0.035, 18) * mult);
      openEventCard('💥', ev.headline,
        `${s.name}：「${ev.msg}」<br>対象：<b>${p.title}</b>（${sim.getOem(p.oemId).materialLabel}）`,
        [
          { label: `新品超硬工具で再加工(-${c1}万 / 手戻り計上・進捗-8%)`, cls: 'orange', onClick: () => { G.money -= c1; p.reworkCost = (p.reworkCost || 0) + c1; p.progress = Math.max(5, p.progress - 8); SFX.fix(); showToast('🔧 リカバリー完了！'); } },
          { label: `応急処置で続行(-${c2}万 / 不具合+2)`, cls: 'red', onClick: () => { G.money -= c2; p.reworkCost = (p.reworkCost || 0) + c2; p.bugs += 2; showToast('⚠ 応急処置で続行（不具合+2）'); } }
        ], '素材と加工工程に応じたトラブルです', true);
    } else if (ev.id === 'heat_crack' && p) {
      const c1 = pctLoss(0.10, 45), c2 = pctLoss(0.045, 22);
      openEventCard('🔥', `熱処理トラブル（${ev.treatmentName}）！`,
        `熱処理業者から連絡！「<b>${p.title}</b>の<b>${ev.treatmentName}</b>中にコーナーへ歪み・クラックが入りました！」`,
        [
          { label: `鋼材から作り直し(-${c1}万 / 手戻り計上・進捗-12%)`, cls: 'orange', onClick: () => { G.money -= c1; p.reworkCost = (p.reworkCost || 0) + c1; p.progress = Math.max(5, p.progress - 12); SFX.fix(); showToast('💸 品質は守った！'); } },
          { label: `肉盛り溶接で延命(-${c2}万 / 型寿命-15%・不具合+2)`, cls: 'red', onClick: () => { G.money -= c2; p.reworkCost = (p.reworkCost || 0) + c2; p.stats.dura = Math.round(p.stats.dura * 0.85); p.bugs += 2; showToast('⚠ 延命処置…'); } }
        ], '熱処理トラブルは金型屋最大の悪夢です', true);
    } else if (ev.id === 'design_change' && p) {
      const c1 = pctLoss(0.08, 35);
      const canNegotiate = G.trust >= 25 || G.staff.some(x => x.job === 'chief' || x.job === 'dir');
      openEventCard('📐', '【緊急】親会社生技から急な設変！',
        `親会社生技・鬼塚：「<b>${p.title}</b>のR形状と穴位置が変わった。納期は据え置きで頼むぞ！」`,
        [
          { label: `毅然と追加費(+45万)＆納期+2週を交渉（${canNegotiate ? '80%' : '45%'}成功）`, cls: 'green', onClick: () => {
            if (Math.random() < (canNegotiate ? 0.8 : 0.45)) { G.money += 45; p.upfrontPay = (p.upfrontPay || 0) + 45; p.baseContractPay += 45; p.deadlineWeeks += 2; SFX.fanfare(); showToast('🤝 交渉成功！+45万＆納期+2週'); }
            else { G.trust = Math.max(0, G.trust - 3); p.progress = Math.max(5, p.progress - 10); showToast('💢 交渉決裂…進捗-10%'); }
          }},
          { label: `特急外注で吸収(-${c1}万 / 手戻り計上・信頼+5)`, cls: 'orange', onClick: () => { G.money -= c1; p.reworkCost = (p.reworkCost || 0) + c1; G.trust += 5; p.stats.prec += 6; showToast('💦 設変を吸収！信頼+5'); } },
          { label: '溶接改造で強行(不具合+3・進捗-8%)', cls: 'red', onClick: () => { p.bugs += 3; p.progress = Math.max(5, p.progress - 8); showToast('⚠ 溶接改造で不具合+3…'); } }
        ], 'QCDの交渉が社長の腕の見せ所！', true, 'client');
    } else if (ev.id === 'coffee') {
      openEventCard('☕', '現場への差し入れ相談', `${s.name}：「社長、現場の疲れが溜まってきてます…差し入れしませんか？」`, [
        { label: '缶コーヒー(15万 / 気力+20)', cls: 'orange', disabled: G.money < 15, onClick: () => { G.money -= 15; G.staff.forEach(x => { x.energy = Math.min(100, x.energy + 20); x.bubble = 'サンキュー!'; x.bubbleT = 2; }); showToast('☕ 気力+20！'); } },
        { label: '焼肉弁当(45万 / 気力全快&燃え!)', cls: 'green', disabled: G.money < 45, onClick: () => { G.money -= 45; G.staff.forEach(x => { x.energy = 100; x.fire = 3.0; x.bubble = '最高だぜ!'; x.bubbleT = 2.4; }); showToast('🥩 全員ヤル気MAX！'); } },
        { label: '今は我慢する', cls: 'gray', onClick: () => {} }
      ]);
    } else if (ev.id === 'rush_repair') {
      const reward = 130 + G.factoryLv * 80;
      openEventCard('📞', '飛び込みの緊急補修依頼！', `近所の工場から電話！「パンチ折れを今すぐ直してくれたら<b>+${reward}万</b>払います！」`, [
        { label: `引き受ける（+${reward}万 / 信頼+3）`, cls: 'orange', onClick: () => { G.money += reward; G.trust += 3; G.rp += 4; SFX.coin(); showToast(`💰 +${reward}万`); } },
        { label: '本業に集中する', cls: 'gray', onClick: () => {} }
      ]);
    } else if (ev.id === 'media') {
      openEventCard('📺', '町工場特集の取材依頼', '業界誌の記者が来社！「ものづくり特集に掲載しませんか？」', [
        { label: '広告枠も買う(40万 / 信頼+10)', cls: 'orange', disabled: G.money < 40, onClick: () => { G.money -= 40; G.trust += 10; SFX.fanfare(); showToast('📰 信頼+10！'); } },
        { label: '無料取材だけ受ける(信頼+4)', cls: 'green', onClick: () => { G.trust += 4; showToast('📸 信頼+4！'); } }
      ]);
    } else if (ev.id === 'misumi_sale') {
      openEventCard('📦', 'ミスミィ部品・タイムセール！', '営業マンが飛び込みで来ました！「本日限定で標準部品＆工具が半額です！」', [
        { label: 'まとめて仕入れる(40万 / 研究+10P)', cls: 'orange', disabled: G.money < 40, onClick: () => { G.money -= 40; G.rp += 10; if (p) { p.stats.prod += 8; p.stats.dura += 8; } showToast('📦 研究+10P！'); } },
        { label: '今回は見送る', cls: 'gray', onClick: () => {} }
      ]);
    } else if (ev.id === 'oem_visit') {
      const layout = sim.computeLayoutBonuses(G);
      const reports=Object.values(G.reports);
      const applied=reports.filter(r=>r.uses>0).length;
      const bonus = 60 + layout.activeSpecs.length * 100 + layout.activeSynergies.length * 20 + Math.min(100,applied*20);
      openEventCard('👔', 'OEM担当者の抜き打ち視察', `「専門エリア<b>${layout.activeSpecs.length}ヶ所</b>、相性<b>${layout.activeSynergies.length}組</b>…素晴らしい現場ですね！」<br>対策書監査 ／ 作成${reports.length}件・適用済み${applied}件（＋${Math.min(100,applied*20)}万を含む）`, [
        { label: `高評価を受け取る（信頼+5・+${bonus}万）`, cls: 'green', onClick: () => { G.trust += 5; G.money += bonus; SFX.fanfare(); showToast(`🏆 +${bonus}万＆信頼+5`); } }
      ], '親会社生技からの評価です！', false, 'client');
    } else if (ev.id === 'machine_noise') {
      openEventCard('⚠', '加工機から謎の異音…！', `${s.name}：「主軸から変な音がします！」`, [
        { label: '即メンテナンス(50万 / 信頼+2)', cls: 'orange', onClick: () => { G.money -= 50; if (p) p.reworkCost = (p.reworkCost || 0) + 50; G.trust += 2; SFX.fix(); showToast('🔧 修理完了！'); } },
        { label: '様子を見る（不具合リスク）', cls: 'red', onClick: () => { if (p) { p.bugs += 2; SFX.bug(); showToast('💥 不具合+2…'); } } }
      ], '緊急トラブル発生！', true);
    } else if (ev.id === 'deadline_rush') {
      const c1 = pctLoss(0.06, 25);
      openEventCard('⏰', 'OEMから無茶な納期前倒し！', '「量産立ち上げが早まった！2週間早く納めてくれ！」', [
        { label: `休日返上で死守(-${c1}万・気力-20% / 信頼+7)`, cls: 'orange', onClick: () => { G.money -= c1; if (p) { p.reworkCost = (p.reworkCost || 0) + c1; p.progress = Math.min(99, p.progress + 10); } G.trust += 7; G.staff.forEach(x => x.energy = Math.max(10, Math.round(x.energy * 0.8))); showToast('🔥 死守！信頼+7'); } },
        { label: '現場を守るため断る(信頼-3)', cls: 'gray', onClick: () => { G.trust = Math.max(0, G.trust - 3); showToast('信頼-3…だが社員は安堵'); } }
      ], '現場と信頼の板挟みです…', true, 'client');
    } else if (ev.id === 'cost_down') {
      const c1 = pctLoss(0.08, 35);
      openEventCard('📉', '購買部から容赦ない値引き要請', '「来期に向けて原価低減が必須です。値引きにご協力を…」', [
        { label: `泣く泣く応じる(-${c1}万 / 信頼+4)`, cls: 'red', onClick: () => { G.money -= c1; G.trust += 4; showToast(`💸 -${c1}万の値引き…`); } },
        { label: '適正価格を主張(信頼-4 / 気力+15%)', cls: 'orange', onClick: () => { G.trust = Math.max(0, G.trust - 4); G.staff.forEach(x => x.energy = Math.min(100, x.energy + 15)); showToast('💪 誇りを守った！'); } }
      ], '下請けのつらいところですね…', true, 'client');
    } else if (ev.id === 'fake_dim_in' && p) {
      const c1 = pctLoss(0.06, 30);
      const hasCmm = sim.computeLayoutBonuses(G).hasCmm;
      const choices = hasCmm
        ? [{ label: 'CMM自動測定で即看破＆無償再製作要求（無料 / 精+6）', cls: 'green', onClick: () => { p.stats.prec += 6; G.trust += 2; SFX.fanfare(); showToast('📏 CMM効果で無償修正＆精度+6！'); } }]
        : [];
      choices.push(
        { label: `自社で緊急追加工(-${c1}万・進捗-8%・精+6)`, cls: 'orange', onClick: () => { G.money -= c1; p.reworkCost = (p.reworkCost || 0) + c1; p.progress = Math.max(5, p.progress - 8); p.stats.prec += 6; showToast('🔧 自社修正完了！'); } },
        { label: 'シム噛ませて組む(精度-15%・不具合+3)', cls: 'red', onClick: () => { p.stats.prec = Math.round(p.stats.prec * 0.85); p.bugs += 3; showToast('⚠ 精度-15%＆不具合+3…'); } }
      );
      openEventCard('📏', '外注から「嘘の寸法」で納品！', `「<b>${p.title}</b>」の入子ブロックが検査成績書と全然違います！`, choices, '受入検査で気づいて良かった！', true);
    } else if (ev.id === 'fake_dim_out' && p) {
      const c1 = pctLoss(0.08, 35), pen = pctLoss(0.20, 80);
      openEventCard('😈', '悪魔のささやき「嘘の寸法で出しちゃいます？」', `「<b>${p.title}</b>」の出荷前検査で一部公差外れが発覚！`, [
        { label: `やり直す(-${c1}万・進捗-10%・信頼+6)`, cls: 'green', onClick: () => { G.money -= c1; p.reworkCost = (p.reworkCost || 0) + c1; p.progress = Math.max(5, p.progress - 10); G.trust += 6; showToast('✨ 誠実な品質管理で信頼+6！'); } },
        { label: '嘘の検査表で出荷(50%で賠償大打撃)', cls: 'red', onClick: () => { if (Math.random() < 0.5) { G.money -= pen; G.trust = Math.max(0, G.trust - 6); SFX.alarm(); showToast(`🚨 不正発覚!! 賠償-${pen}万＆信頼-6`); } else showToast('😰 今回はバレなかったが胃が痛い…'); } }
      ], '品質不正は会社が吹っ飛びます！', true);
    } else if (ev.id === 'truck_waiting' && p) {
      const c1 = pctLoss(0.06, 30);
      openEventCard('🚛', 'トラック待機中なのにまだ加工中!!', `チャーター便が門の前で待機中！<b>${p.title}</b>がまだ終わっていません！`, [
        { label: `待機料＋突貫(-${c1}万・気力-20%)`, cls: 'orange', onClick: () => { G.money -= c1; p.reworkCost = (p.reworkCost || 0) + c1; G.staff.forEach(x => x.energy = Math.max(10, x.energy - 20)); showToast('🔥 ギリギリ間に合った！'); } },
        { label: '未仕上げで強行積込(信頼-5・不具合+4)', cls: 'red', onClick: () => { G.trust = Math.max(0, G.trust - 5); p.bugs += 4; showToast('💀 現地でクレーム…不具合+4'); } }
      ], '運転手さんが腕組みして待っています…', true);
    } else if (ev.id === 'safety_patrol') {
      openEventCard('⛑', '安全パトロール巡回日',
        '地域の安全協会が巡回にやって来ました！ヘルメット＆5S整理はバッチリですか？',
        [
          { label: '徹底指導する(20万 / 信頼+7)', cls: 'green', disabled: G.money < 20, onClick: () => { G.money -= 20; G.trust += 7; SFX.fanfare(); showToast('⛑ 安全優良工場に認定！信頼+7'); } },
          { label: 'いつも通り迎える(信頼+3)', cls: 'gray', onClick: () => { G.trust += 3; showToast('ヨシ！無災害記録を更新'); } }
        ]);
    } else if (ev.id === 'summer_heat') {
      openEventCard('🥵', '工場が蒸し風呂状態！',
        'エアコンの調子が悪く、現場の温度が急上昇しています！',
        [
          { label: 'スポットクーラー導入(35万 / 気力全快&燃え)', cls: 'orange', disabled: G.money < 35, onClick: () => { G.money -= 35; G.staff.forEach(x => { x.energy = 100; x.fire = 2.8; x.bubble = '涼しい!'; x.bubbleT = 2.2; }); SFX.coin(); showToast('❄️ 涼しくなって能率UP！'); } },
          { label: '塩飴と扇風機で耐える(気力-8)', cls: 'gray', onClick: () => { G.staff.forEach(x => { x.energy = Math.max(20, x.energy - 8); }); showToast('ちょっとバテ気味…'); } }
        ]);
    } else if (ev.id === 'school_tour') {
      openEventCard('🎒', '小学生の社会科見学',
        '近所の小学生が町工場を見学に来ました！「金型ってすごーい！」と大歓声です。',
        [
          { label: '記念プレートを作って渡す(15万 / 信頼+9)', cls: 'green', disabled: G.money < 15, onClick: () => { G.money -= 15; G.trust += 9; G.staff.forEach(x => { x.energy = Math.min(100, x.energy + 25); x.bubble = '照れるな'; x.bubbleT = 2; }); SFX.fanfare(); showToast('😊 大好評！信頼+9＆気力UP'); } },
          { label: '説明だけする(信頼+4)', cls: 'gray', onClick: () => { G.trust += 4; showToast('未来の職人が生まれるかも！'); } }
        ]);
    } else if (ev.id === 'veteran_note') {
      openEventCard('📓', '先代の秘伝ノートを発見！',
        '工具棚の奥から、ボロボロの手書き絞り型ノウハウ帳が見つかりました！',
        [
          { label: 'デジタル化して共有（研究+14P）', cls: 'orange', onClick: () => { G.rp += 14; SFX.fanfare(); showToast('💾 研究データ +14P！'); } },
          { label: '全員で輪読会（全能力+2）', cls: 'green', onClick: () => { G.staff.forEach(x => { x.des += 2; x.mac += 2; x.fin += 2; x.adj += 2; }); SFX.fix(); showToast('📚 全社員の能力がアップ！'); } }
        ]);
    } else if (ev.id === 'power_cut') {
      openEventCard('⚡', 'ゲリラ豪雨で瞬停発生！',
        '工場の電気が一瞬落ちて、加工機がアラーム停止してしまいました…！',
        [
          { label: 'UPS電源を導入して復旧(55万 / 信頼+4)', cls: 'orange', disabled: G.money < 55, onClick: () => { G.money -= 55; if (p) p.reworkCost = (p.reworkCost || 0) + 55; G.trust += 4; SFX.fix(); showToast('⚡ これで停電も安心！'); } },
          { label: '手動で原点出しする（不具合リスク）', cls: 'gray', onClick: () => { if (p) { p.bugs += 1; SFX.bug(); showToast('少しズレて不具合+1…'); } else showToast('無事復帰しました！'); } }
        ], '天候トラブルも現場あるあるです', true);
    } else if (ev.id === 'kaizen_contest') {
      openEventCard('🏆', '社内カイゼン提案大会',
        '段取り時間短縮のアイデアが社員から続々と集まりました！',
        [
          { label: '優秀賞に報奨金(30万 / 全員能力+3)', cls: 'green', disabled: G.money < 30, onClick: () => { G.money -= 30; G.rp += 6; G.staff.forEach(x => { x.des += 3; x.mac += 3; x.fin += 3; x.adj += 3; x.fire = 2.5; }); SFX.fanfare(); showToast('🔥 みんなやる気満々！'); } },
          { label: '拍手で称える（研究+5P）', cls: 'gray', onClick: () => { G.rp += 5; showToast('いいアイデアが集まりました'); } }
        ]);
    } else if (ev.id === 'flu_outbreak') {
      const c1 = pctLoss(0.04, 20);
      openEventCard('🤒', '工場内でインフル大流行！',
        '現場で風邪とインフルエンザが同時流行し、みんなフラフラです！',
        [
          { label: `臨時休業＆栄養剤(-${c1}万 / 全快)`, cls: 'green', disabled: G.money < c1, onClick: () => { G.money -= c1; G.staff.forEach(x => { x.energy = 100; x.bubble = '復活!'; x.bubbleT = 2; }); showToast('💊 しっかり休んで全員復活！'); } },
          { label: '気合出勤(全員気力-25%・不具合+2)', cls: 'red', onClick: () => { G.staff.forEach(x => x.energy = Math.max(10, Math.round(x.energy * 0.75))); if (p) { p.stats.prod = Math.round(p.stats.prod * 0.9); p.bugs += 2; } showToast('😷 気力-25%・不具合+2…'); } }
        ], '無理は禁物です、社長！', true);
    } else if (ev.id === 'crane_bump') {
      const c1 = pctLoss(0.06, 30);
      openEventCard('🏗️', '玉掛けミスで金型をゴツン！',
        'ガシャン！クレーン移動中にバランスが崩れ、ダイセットの角を柱に当ててしまいました！',
        [
          { label: `三次元測定＆手修正(-${c1}万 / 手戻り計上・被害0)`, cls: 'orange', onClick: () => { G.money -= c1; if (p) p.reworkCost = (p.reworkCost || 0) + c1; SFX.fix(); showToast('🔧 綺麗に直して事なきを得た！'); } },
          { label: '目視OKで続行(成形性-15%・不具合+3)', cls: 'red', onClick: () => { if (p) { p.stats.form = Math.round(p.stats.form * 0.85); p.bugs += 3; } showToast('⚠ 当たり不良発生…成形性-15%'); } }
        ], 'ご安全に！玉掛け確認は指差し呼称で！', true);
    } else if (ev.id === 'oseibo_delicious') {
      openEventCard('🎁', '協力メーカーから絶品お歳暮！',
        '熱処理・鋼材メーカーから、<b>高級ロースハム＆ブランドみかん</b>が届きました！',
        [
          { label: 'みんなで美味しく頂く(気力+30%・信頼+2)', cls: 'green', onClick: () => { G.staff.forEach(st => { st.energy = Math.min(100, st.energy + 30); st.bubble = 'うまっ!'; st.bubbleT = 2.4; }); G.trust += 2; SFX.coin(); showToast('🍊 気力+30%！'); } },
          { label: 'お礼状＋改善提案を返す(信頼+5・研究+6P)', cls: 'orange', onClick: () => { G.trust += 5; G.rp += 6; SFX.fix(); showToast('🤝 信頼+5・研究+6P'); } }
        ]);
    } else if (ev.id === 'korean_nori') {
      openEventCard('🍙', '韓国メーカーから大量の韓国海苔！',
        '取引先の韓国金型メーカーから、ダンボールいっぱいの<b>香ばしい高級韓国海苔</b>が届きました！',
        [
          { label: '現場みんなでパリパリ食べる(気力+25%・燃え!)', cls: 'green', onClick: () => { G.staff.forEach(st => { st.energy = Math.min(100, st.energy + 25); st.fire = 2.0; st.bubble = 'パリパリ!'; st.bubbleT = 2.3; }); SFX.coin(); showToast('🍙 気力+25%！'); } },
          { label: '最新プレス事情を情報交換(研究+10P・信頼+3)', cls: 'orange', onClick: () => { G.rp += 10; G.trust += 3; SFX.fix(); showToast('🌏 研究+10P・信頼+3'); } }
        ]);
    } else if (ev.id === 'hand_panel') {
      const c2 = pctLoss(0.08, 40), bonus = pctLoss(0.05, 25);
      openEventCard('🔨', '無茶振り！ハンド加工でパネル納品！',
        '「試作車用にパネル10枚だけ明日くれ！」と無茶振り！ハンマー叩き出しで乗り切るしかありません！',
        [
          { label: `職人が一晩で叩き出し(気力-25%・信頼+8・+${bonus}万)`, cls: 'orange', onClick: () => { G.money += bonus; G.trust += 8; G.staff.forEach(st => { st.energy = Math.max(10, Math.round(st.energy * 0.75)); st.bubble = '叩き出した!'; st.bubbleT = 2.4; }); SFX.coin(); showToast(`🔨 客先感動！+${bonus}万・信頼+8`); } },
          { label: `試作板金屋へ緊急外注(-${c2}万 / 信頼+5)`, cls: 'gray', onClick: () => { G.money -= c2; if (p) p.reworkCost = (p.reworkCost || 0) + c2; G.trust += 5; showToast('🚚 なんとか間に合わせた！'); } },
          { label: '金型完成まで待ってもらう(信頼-4)', cls: 'red', onClick: () => { G.trust = Math.max(0, G.trust - 4); showToast('💦 客先がっかり…信頼-4'); } }
        ], '日本の町工場の底力！', true, 'client');
    } else if (ev.id === 'cf_broken') {
      const c1 = pctLoss(0.09, 40);
      openEventCard('💥', '検具（C/F）がフォークリフトで破壊！',
        'ガシャーン！搬送中のフォークリフトが激突し、<b>検具（チェッキングフィクスチャ）</b>の基準ピンが曲がりました！',
        [
          { label: `緊急修理＆三次元再校正(-${c1}万 / 手戻り計上・進捗-8%)`, cls: 'orange', onClick: () => { G.money -= c1; if (p) { p.reworkCost = (p.reworkCost || 0) + c1; p.progress = Math.max(5, p.progress - 8); } SFX.fix(); showToast('📏 検具を完全復旧！'); } },
          { label: '自社治具で応急復旧(気力-20%・精度-10%)', cls: 'gray', onClick: () => { G.staff.forEach(st => st.energy = Math.max(10, Math.round(st.energy * 0.8))); if (p) p.stats.prec = Math.round(p.stats.prec * 0.9); showToast('🔧 なんとか測れるようにした…'); } },
          { label: '代用ゲージで目視確認(精度-20%・不具合+4)', cls: 'red', onClick: () => { if (p) { p.stats.prec = Math.round(p.stats.prec * 0.8); p.bugs += 4; } showToast('⚠ 精度-20%・不具合+4'); } }
        ], '検具が壊れると良品判定ができません…', true);
    } else if (ev.id === 'poach') {
      const c1 = pctLoss(0.08, 40), c2 = pctLoss(0.05, 25);
      openEventCard('🕵', 'ライバル社から引き抜き工作！',
        `大手ライバル社が<b>${s.name}</b>に高年俸でヘッドハントを仕掛けています！`,
        [
          { label: `慰留ボーナス(-${c1}万・月給+5万 / 燃え!)`, cls: 'orange', onClick: () => { G.money -= c1; s.sal = (s.sal || 20) + 5; s.energy = 100; s.fire = 3.5; s.bubble = 'ついていきます!'; s.bubbleT = 2.5; SFX.fanfare(); showToast(`🤝 ${s.name}が残留！`); } },
          { label: '熱い想いで引き止める(50%で残留/失敗で-5%)', cls: 'gray', onClick: () => { s.energy = Math.max(15, Math.round(s.energy * 0.8)); if (Math.random() < 0.5) showToast('😅 なんとか残留…'); else { G.money -= c2; showToast(`💸 結局慰留費-${c2}万…`); } } }
        ], '優秀な職人ほど狙われます！', true);
    } else if (ev.id === 'claim_call') {
      const last = G.history[0];
      const c1 = pctLoss(0.07, 35), c2 = pctLoss(0.12, 55);
      openEventCard('🚨', '納品先で型かじり！緊急クレーム',
        `量産工場から怒号の電話！「<b>${last ? last.title : '納品金型'}</b>がラインでかじって止まった！すぐ来い！」`,
        [
          { label: `即・新幹線出張(-${c1}万・気力-20%)`, cls: 'orange', onClick: () => { G.money -= c1; G.staff.forEach(x => x.energy = Math.max(15, Math.round(x.energy * 0.8))); SFX.fix(); showToast('🚄 現地研磨で復旧！'); } },
          { label: `電話指示で凌ぐ(賠償-${c2}万・信頼-5)`, cls: 'red', onClick: () => { G.money -= c2; G.trust = Math.max(0, G.trust - 5); showToast(`📉 賠償-${c2}万＆信頼-5…`); } }
        ], '量産ライン停止は1分あたり莫大な損失です！', true, 'client');
    } else if (ev.id === 'night_owl' && p) {
      openEventCard('🌙', '終電間際の試打ちドラマ',
        `${s.name}：「社長！<b>${p.title}</b>、あと1回だけ見込み補正試したいです！」`,
        [
          { label: '残業代を出して応援(25万 / 精+16・成+12)', cls: 'orange', onClick: () => { G.money -= 25; p.reworkCost = (p.reworkCost || 0) + 25; p.stats.prec += 16; p.stats.form += 12; s.fire = 3.5; s.bubble = 'キタッ!'; s.bubbleT = 2.6; SFX.fanfare(); showToast('✨ 渾身の補正が決まった！'); } },
          { label: '今日は帰って寝かせる(気力+20)', cls: 'gray', onClick: () => { s.energy = Math.min(100, s.energy + 20); showToast('健康第一ですね！'); } }
        ]);
    } else if (ev.id === 'midnight_tryout' && p) {
      const c1 = pctLoss(0.05, 25);
      openEventCard('🌃', 'ライントライがまさかの深夜2時！',
        `客先の量産ラインが止まる<b>深夜2時〜早朝5時</b>しかトライ枠が取れませんでした！（<b>${p.title}</b>）`,
        [
          { label: `深夜手当＋栄養剤(-${c1}万・気力-15%・精+10)`, cls: 'orange', onClick: () => { G.money -= c1; p.reworkCost = (p.reworkCost || 0) + c1; p.stats.prec += 10; G.staff.forEach(st => { st.energy = Math.max(10, Math.round(st.energy * 0.85)); st.fire = 2.0; }); showToast('☕ 深夜トライ成功！精度+10'); } },
          { label: '気合と根性で徹夜(気力-30%・生+8)', cls: 'gray', onClick: () => { p.stats.prod += 8; G.staff.forEach(st => { st.energy = Math.max(10, Math.round(st.energy * 0.7)); st.bubble = 'ねむい…'; st.bubbleT = 2.4; }); showToast('😪 ボロボロだが生産性+8！'); } },
          { label: '別日程へ再調整(進捗-12%・信頼-3)', cls: 'red', onClick: () => { p.progress = Math.max(5, p.progress - 12); G.trust = Math.max(0, G.trust - 3); showToast('📅 トライ延期…進捗-12%'); } }
        ], '量産ライン優先は金型屋の宿命ですね…', true, 'client');
    } else if (ev.id === 'staff_idea' && p) {
      openEventCard('💡', '社員のひらめき提案！',
        `${s.name}：「<b>${p.title}</b>の逃げ形状、工夫したらもっと精度が出そうです！」`,
        [
          { label: '研究Pを投入して採用(研究-5P / 精+14・成+10)', cls: 'orange', disabled: G.rp < 5, onClick: () => { G.rp -= 5; p.stats.prec += 14; p.stats.form += 10; s.fire = 3; s.bubble = 'ひらめいた!'; s.bubbleT = 2.4; SFX.fanfare(); showToast('✨ 精度+14・成形性+10！'); } },
          { label: '今回は見送る', cls: 'gray', onClick: () => {} }
        ]);
    } else {
      openEventCard('💡', '現場のカイゼン・交流チャンス',
        `${s.name}：「現場から良い改善提案とノウハウが集まってます！」`,
        [
          { label: '採用して研究データ化（研究+10P）', cls: 'orange', onClick: () => { G.rp += 10; showToast('💾 研究データ+10P！'); } },
          { label: '全員で共有して士気UP（気力+20・信頼+3）', cls: 'green', onClick: () => { G.staff.forEach(x => x.energy = Math.min(100, x.energy + 20)); G.trust += 3; showToast('✨ 気力+20＆信頼+3！'); } }
        ]);
    }
  }

  function openRushOfferModal() {
    const offer = G.rushOffer;
    if (!offer) { showToast('オファーは期限切れです'); updateHUD(); return; }
    const mName = sim.getMethod(offer.methodId).name;
    const pName = sim.getPart(offer.partId).name;
    const matName = sim.getOem(offer.oemId).materialLabel;
    openEventCard('🔥', offer.headline,
      `${offer.speakerName}：${offer.desc}<br><br>案件：<b>${mName}×${pName}</b>（${matName}）<br>契約納期:<b>${offer.deadlineWeeks}週</b>｜基準単価:<b>${offer.estPay}万</b>（回答期限:残<b>${offer.expiresWeeks}週</b>）<br><small>※受諾すると受注枠を一時+1拡張し、既存案件とMC・プレスを取り合います。</small>`,
      [
        { label: `割り込み受諾！（単価${offer.estPay}万）`, cls: 'orange', disabled: !sim.canAcceptProject(G, true), onClick: () => {
          const res = sim.acceptRushOffer(G);
          if (res.ok) {
            SFX.fanfare();
            setTicker(`🔥 特急割込「${res.project.title}」開始！優先度管理が勝負です`);
            showToast('🔥 特急案件を割り込み受注！');
          } else showToast(res.reason);
        }},
        { label: '今回は丁重に辞退する（信頼-1）', cls: 'gray', onClick: () => {
          sim.declineRushOffer(G);
          showToast('特急オファーを辞退しました（信頼-1）');
        }}
      ], 'いつでも右上バッジから判断できます', true, offer.speaker);
  }

  function openQuickStaffAssignModal(p) {
    if (!p) return;
    const list = G.staff.map(s => {
      const tr = sim.getTrait(s.trait);
      const subTr = s.subTrait ? sim.getTrait(s.subTrait) : null;
      const isMine = s.assignedProjId === p.id;
      const isWorkingHere = (p.assignedStaffIds || []).includes(s.id);
      const badge = isMine ? '<span class="tag tag-s">専任中</span>' : (isWorkingHere ? '<span class="tag tag-a">応援中</span>' : '<span class="tag tag-b">別案件/待機</span>');
      return `<div class="item-card">${makeStaffActorWin(s, s.energy < 40 ? 'tired' : 'walk', 'sm')}
        <div class="item-info"><div class="item-name">${s.name} ${badge}</div>
        <div class="item-sub">${sim.getJob(s.job).name} / ${tr.name}${subTr ? `・${subTr.name}` : ''}</div>${makeStaffStatBarsHtml(s, null, true)}</div>
        <button class="btn ${isMine ? 'gray' : 'orange'}" data-qassign="${s.id}">${isMine ? '解除' : '専任'}</button></div>`;
    }).join('');
    openModal(`人員割当：${p.type === 'spot' ? p.name : p.title}`, `<div class="item-sub" style="margin-bottom:6px;">専任にすると他の案件へ回らずこの案件に集中します。</div><div class="card-list">${list}</div>`, `<button class="btn gray full" id="btn-qa-close">完了</button>`);
    mBody.querySelectorAll('[data-qassign]').forEach(btn => btn.addEventListener('click', () => {
      SFX.tap();
      const s = G.staff.find(x => x.id === parseInt(btn.dataset.qassign, 10));
      if (!s) return;
      s.assignedProjId = (s.assignedProjId === p.id) ? null : p.id;
      sim.resolveWeeklyAssignments(G);
      saveGame(); updateHUD(); openQuickStaffAssignModal(p);
    }));
    document.getElementById('btn-qa-close')?.addEventListener('click', () => { SFX.tap(); closeModal(); });
  }

  /* ==================== TITLE & INTRO ==================== */
  function openIntroModal(overwrite = false) {
    openModal('創業おめでとうございます！',
      `<div class="intro-banner">
         <div class="intro-logo">金型発展国++</div>
         <div class="intro-sub">自動車部品プレス金型メーカー経営シム</div>
       </div>
       <div class="evt-hero" style="margin-bottom:8px;">
         ${makeCharWin('sec', 'wave', '✨')}
         <div class="evt-msg">社長、今日から<b>小さな町工場(4×4)</b>のスタートです！<br>複数案件の<b>QCD（品質・原価・納期）</b>をやりくりして日本一の金型工場を目指しましょう。</div>
       </div>
       <div style="font-size:12px;font-weight:700;">会社名（あとでも変更できます）</div>
       <input class="intro-input" id="intro-company" maxlength="12" value="${escHtml(G.companyName || '浜風金型工業')}">
       <label class="mode-label">経営難易度
       <select id="game-mode"><option value="easy">ゆったり　1,200万・納期＋2週</option><option value="standard" selected>標準　850万・通常納期</option><option value="hard">挑戦　600万・2年4月から納期−1週</option></select></label>
       ${G.ngPlusCount?'<label class="menu-option"><input type="checkbox" id="intro-detail" checked> 最初から詳細メニューを表示</label>':''}
       <div class="intro-tips">
         ・同時に<b>2案件（拡張で最大4枠）</b>を抱え、人・機械の取り合いを裁けます<br>
         ・自社プレス機導入前は<b>外部プレス賃借(-15万/週)</b>が発生！<br>
         ・<b>設備配置・移動中は自動で時間停止</b>するので安心です
       </div>`,
      `<button class="btn orange full" id="btn-intro-go">${overwrite ? '上書きして創業' : '創業スタート！'}</button>`,
      false, '秘書：よろしくお願いしますね、社長！');
    if (overwrite) {
      const cancel = document.createElement('button');
      cancel.className = 'btn gray full'; cancel.textContent = '上書きせず戻る';
      cancel.onclick = () => location.reload();
      mFoot.prepend(cancel);
    }
    document.getElementById('btn-intro-go').addEventListener('click', () => {
      G.mode=document.getElementById('game-mode').value;
      G.detailedMenus=!!document.getElementById('intro-detail')?.checked;
      G.money={easy:1200,standard:850,hard:600}[G.mode];
      G.companyName = (document.getElementById('intro-company')?.value || '').trim() || '浜風金型工業';
      G.introShown = true;
      SFX.fanfare();
      setTicker(`🏭 「${G.companyName}」創業！　資金 ${G.money}万円`);
      showSecretaryLine('<b>受注</b>で最初の金型を受注しましょう！', true);
      saveGame(); closeModal(); updateHUD();
    });
  }

  function hideTitleScreen() {
    document.getElementById('title-screen').classList.add('hidden');
    renderer.resizeCanvas();
    renderer.resetCamera();
    updateHUD();
  }

  /* ==================== BUTTON WIRING ==================== */
  document.getElementById('btn-title-continue').addEventListener('click', () => {
    SFX.tap(); hideTitleScreen();
    if (!G.introShown) openIntroModal();
    else {
      if (G.tutDone || G.history.length) showSecretaryLine('おかえりなさい！', true);
      flushMilestoneQueue();
    }
  });
  document.getElementById('btn-title-new').addEventListener('click', () => {
    SFX.tap();
    if (hasSave) {
      const ok = window.confirm(G.companyName + '（' + G.year + '年' + G.month + '月・進行中' +
        G.projects.length + '件）を上書きしますか？ 新しい会社の創業確定まで元のデータは残ります。');
      if (!ok) return;
    }
    G = sim.createInitialState();
    hideTitleScreen(); openIntroModal(hasSave);
  });

  document.getElementById('btn-pause').addEventListener('click', () => {
    if (buildMode) return showToast('配置を終えると元の状態に戻ります');
    SFX.tap(); G.paused = !G.paused;
    saveGame(); updateHUD();
  });
  document.getElementById('btn-speed').addEventListener('click', () => {
    if (buildMode) return showToast('設備配置中は時間が停止しています');
    SFX.tap();
    const restoring = slowForOffer() || slowForIdle();
    if (slowForOffer()) readOffer();
    if (!G.projects.length) idleOverride = true;
    if (!restoring) G.speed = G.speed === 1 ? 2 : G.speed === 2 ? 4 : 1;
    tickAcc = 0;
    saveGame(); updateHUD();
  });
  document.getElementById('btn-bgm').addEventListener('click', () => { SFX.toggleBgm(); updateHUD(); });
  document.getElementById('btn-mute').addEventListener('click', () => { SFX.muted = !SFX.muted; if (!SFX.muted) SFX.tap(); updateHUD(); });
  document.addEventListener('dblclick', e => { e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', e => { e.preventDefault(); }, { passive: false });
  document.getElementById('cam-in').addEventListener('click', () => { SFX.tap(); renderer.zoomBy(0.25); });
  document.getElementById('cam-out').addEventListener('click', () => { SFX.tap(); renderer.zoomBy(-0.25); });
  document.getElementById('cam-reset').addEventListener('click', () => { SFX.tap(); renderer.resetCamera(); showToast('🔍 表示倍率を標準に戻しました'); });

  document.getElementById('btn-prio').addEventListener('click', () => {
    const p = G.projects.find(x => x.id === G.activeProjId);
    if (!p) return;
    SFX.tap();
    p.priority = p.priority === 'normal' ? 'high' : (p.priority === 'high' ? 'hold' : 'normal');
    saveGame(); updateHUD();
    if (heldDue(p)) warnHold(p);
    else if (p.priority === 'hold' && p.type === 'main') showToast('保留中も納期は進みます。もう一度押すと再開します');
  });
  document.getElementById('rush-offer-badge')?.addEventListener('click', () => { SFX.tap(); exitBuildMode(); openRushOfferModal(); });
  document.getElementById('btn-staff-quick')?.addEventListener('click', () => {
    const p = G.projects.find(x => x.id === G.activeProjId);
    if (!p) return;
    SFX.tap(); exitBuildMode(); openQuickStaffAssignModal(p);
  });
  document.getElementById('btn-procure').addEventListener('click', () => { SFX.tap(); exitBuildMode(); openProcureModal(); });
  document.getElementById('btn-maturation')?.addEventListener('click', () => {
    const p = G.projects.find(x => x.id === G.activeProjId && x.type === 'main' && x.phase === 'tryout');
    if (!p) return;
    SFX.tap(); exitBuildMode(); openMaturationModal(p);
  });
  document.getElementById('btn-ship-now').addEventListener('click', () => {
    const p = G.projects.find(x => x.id === G.activeProjId && x.type === 'main' && x.phase === 'tryout');
    if (!p) return;
    SFX.tap();
    const done = sim.finishProject(G, p);
    openAuditModal(done);
  });

  document.getElementById('rp-float')?.addEventListener('click', () => {
    SFX.tap(); exitBuildMode(); equipTab = 'rd'; openEquipModal();
  });
  document.getElementById('idle-order').onclick = () => { SFX.tap(); openNextOrder(); };
  document.getElementById('dock-new').addEventListener('click', () => { SFX.tap(); exitBuildMode(); openNewProjectModal(); });
  document.getElementById('dock-spot').addEventListener('click', () => { SFX.tap(); exitBuildMode(); openSpotModal(); });
  document.getElementById('dock-staff').addEventListener('click', () => { SFX.tap(); exitBuildMode(); staffTab='list'; openStaffModal(); });
  document.getElementById('dock-equip').addEventListener('click', () => { SFX.tap(); exitBuildMode(); equipTab='build'; openEquipModal(); });
  document.getElementById('hud-money-wrap').onclick=()=>{ if (!modalOpen) {exitBuildMode(); openDesk();} };
  document.getElementById('dock-info').addEventListener('click', () => { SFX.tap(); exitBuildMode(); openManagement(); });

  /* ==================== MAIN LOOP ==================== */
  let lastTs = 0, rafId = null;
  function processWeeklyTick() {
    const res = sim.stepWeek(G, { modalOpen, isBuildMode: !!buildMode });
    if (res.skipped) return;
    res.popups.forEach(pp => renderer.addPopup(pp.text, pp.color, pp.c, pp.r));
    res.sparks.forEach(sk => renderer.addSparks(sk.c, sk.r, sk.count));
    res.triggers.forEach(msg => setTicker(msg));
    if (slowForOffer() && G.referral?.expires-sim.weekIndex(G)===12)
      showToast('転職した担当者から指名案件です。確認まで等速になります');
    else if (slowForOffer() && G.serviceOrders.at(-1)?.expiresWeek-sim.weekIndex(G)===4)
      showToast('修理・補給の依頼です。確認まで一時的に等速になります');
    res.completedSpots.forEach(spot => {
      SFX.coin();
      setTicker(`✅ 小仕事「${spot.name}」完了！+${spot.pay}万 / 研究+${spot.rp}P`);
      showToast(`💰 ${spot.name}完了 +${spot.pay}万`);
    });
    if (res.doneMissions?.length) announceMissions(res.doneMissions);

    const due = G.projects.find(p => heldDue(p) && p.deadlineWeeks - p.elapsedWeeks === 3);
    if (due) warnHold(due);
    if (!G.projects.length && wasIdle) idleWeeks++;
    if (!G.projects.length && idleWeeks % 4 === 2 && G.staff.length) {
      const staff = G.staff[Math.floor(idleWeeks / 4) % G.staff.length];
      if (staff && !staff.bubbleT) { staff.bubble = '仕事待ち…'; staff.bubbleT = 1.8; }
    }
    G.pendingAudits.push(...res.completedMains);
    G.pendingTickEvents.push(...res.events);
    saveGame();
    updateHUD();
    flushMilestoneQueue();
  }

  function handleTickEvent(ev) {
    if (ev.type === 'trend') {
      setTicker(`📰 トレンド：${ev.trend.name}（${ev.trend.desc}）`);
      openEventCard('📰', '業界トレンド発表！（4月）', `${marketSummary()}<br>今期の新規見積もりに反映します。受注済みの条件は変わりません。`, [
        { label: 'トレンドを狙う！（研究+3P）', cls: 'orange', onClick: () => { G.rp += 3; showToast('💾 市場調査データ+3P'); } }
      ]);
    } else if (ev.type === 'expo') { openExpoModal(); }
    else if (ev.type === 'symposium') { openTechSymposiumModal(); }
    else if (ev.type === 'award') { openAwardModal(); }
    else if (ev.type === 'bailout') {
      openEventCard('🏦', '町工場緊急支援融資', '与信限度額を下回りました！信用金庫のつなぎ融資を受けますか？', [
        { label: '融資を受ける(+300万 / 月25万返済)', cls: 'green', onClick: () => { G.money += 300; G.bailoutDebt = (G.bailoutDebt || 0) + 300; SFX.coin(); showToast('🏦 +300万'); } },
        { label: '自力で乗り切る(気力+20)', cls: 'gray', onClick: () => { G.staff.forEach(x => x.energy = Math.min(100, x.energy + 20)); } }
      ], '経営サポートデスク', true, 'sec');
    } else if (ev.type === 'challenge') { openChallengeModal(ev.projId); }
    else if (ev.type === 'maturation') {
      const mp = G.projects.find(x => x.id === ev.projId && x.type === 'main' && x.phase === 'tryout');
      if (mp) openMaturationModal(mp);
    }
    else if (ev.type === 'random') {
      handleRandomFactoryEvent(ev.event);
    }
  }

  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    const onTitle = !document.getElementById('title-screen').classList.contains('hidden');
    if (!G.paused && !modalOpen && !buildMode && !onTitle) {
      const weekDur = 2 / effectiveSpeed();
      tickAcc += dt;
      while (tickAcc >= weekDur) {
        tickAcc -= weekDur;
        processWeeklyTick();
        if (modalOpen || buildMode) break;
      }
    }
    renderer.renderFactory(dt);
    renderer.renderModalPixelScenes(dt);
    rafId = requestAnimationFrame(loop);
  }

  // The stage also changes size when the first order opens or the project panel folds.
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      renderer.resizeCanvas();
      renderer.renderFactory(0);
    }).observe(document.getElementById('stage-wrap'));
  } else window.addEventListener('resize', () => {
    renderer.resizeCanvas();
    renderer.renderFactory(0);
  });
  window.addEventListener('load', () => {
    hasSave = loadGame();
    initStaticPixelIcons();
    renderer.resizeCanvas();
    renderer.resetCamera();
    const contBtn = document.getElementById('btn-title-continue');
    contBtn.style.display = hasSave ? 'block' : 'none';
    if (hasSave) {
      contBtn.textContent = `つづきから（${G.year}年${G.month}月 / ${G.companyName}）`;
    }
    updateHUD();
    showSecretaryLine('ようこそ！<b>はじめから</b>または<b>つづきから</b>で開こう', false);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  });
})();
