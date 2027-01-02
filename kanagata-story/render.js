(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};

  function createRenderer(ctxRef) {
    const {
      canvas, getState, getBuildMode, isModalOpen, onTileTap
    } = ctxRef;
    const sim = KG.sim;
    const sp = KG.sprites;
    const { ISO_HW, ISO_HH, drawSprite, drawPixelIsoDiamond, getFacilityCanvas, SFX } = sp;

    const ctx = canvas.getContext('2d');
    const buf = document.createElement('canvas');
    const bctx = buf.getContext('2d');

    let W = 360, H = 360, BW = 312, BH = 280;
    let lastIso = { ox: 156, oy: 120, grid: 4 };
    const cam = { zoom: 1.05, panX: 0, panY: 0 };

    const popups = [], sparks = [];
    let pressAnim = 0, shakeMag = 0, lastPressBeat = 0, animTime = 0;
    let cranePos = 0.3, craneDir = 1;
    let shipmentTime = null;
    const roadOffset = 2.3, roadHalfWidth = 0.86;
    const dockInset = 0.28, dockR = 1.8, bedOffset = 0.22;
    const arriveAt = 2.4, lowerAt = 3.2, landAt = 4.3, leaveAt = 5.2;

    function getDefaultZoom(grid) {
      if (grid <= 4) return 1.06;
      if (grid <= 6) return 1.02;
      if (grid <= 8) return 1.0;
      return 1.0;
    }

    function calcBufWidth(grid) {
      return Math.max(312, grid * (ISO_HW * 2) + 88);
    }

    function clampCameraPan() {
      const G = getState();
      const grid = G ? sim.getFactory(G).grid : 4;
      const baseBW = calcBufWidth(grid);
      const scale = W / baseBW;
      const maxPanX = Math.round((grid * 26 + 95) * scale * cam.zoom);
      const maxPanY = Math.round((grid * 16 + 65) * scale * cam.zoom);
      cam.panX = Math.max(-maxPanX, Math.min(maxPanX, cam.panX));
      cam.panY = Math.max(-maxPanY, Math.min(maxPanY, cam.panY));
    }

    function resetCamera() {
      const G = getState();
      cam.zoom = getDefaultZoom(sim.getFactory(G).grid);
      cam.panX = 0;
      cam.panY = 0;
    }

    function zoomBy(delta) {
      cam.zoom = Math.max(0.85, Math.min(2.5, cam.zoom + delta));
      clampCameraPan();
    }

    function triggerShake(m = 2.0) { shakeMag = Math.max(shakeMag, m); }
    function triggerPressAnim() { pressAnim = 1.0; }
    function addPopup(text, color = '#1a479e', c = 2, r = 2) {
      popups.push({ text, color, c: c + (Math.random() - 0.5) * 0.35, r: r + (Math.random() - 0.5) * 0.35, dy: 0, life: 1.0 });
    }
    function addSparks(c, r, count = 6, color = '#ffe033') {
      for (let i = 0; i < count; i++) {
        sparks.push({ c, r, vx: (Math.random() - 0.5) * 2.2, vy: -Math.random() * 2.6 - 0.6, dx: 0, dy: 0, color, life: 0.55 + Math.random() * 0.35 });
      }
    }
    function triggerTruckShipment() {
      if (shipmentTime === null) shipmentTime = 0;
    }

    function updateBufferSize(grid) {
      const baseBW = calcBufWidth(grid);
      const targetBW = Math.max(160, Math.round(baseBW / cam.zoom));
      const targetBH = Math.max(160, Math.round(targetBW * (H / W)));
      if (BW !== targetBW || BH !== targetBH || buf.width !== targetBW || buf.height !== targetBH) {
        BW = targetBW;
        BH = targetBH;
        buf.width = BW;
        buf.height = BH;
        bctx.imageSmoothingEnabled = false;
      }
    }

    function resizeCanvas() {
      const wrap = document.getElementById('stage-wrap');
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      W = Math.max(240, Math.floor(rect.width));
      H = Math.max(200, Math.floor(rect.height));
      canvas.width = W; canvas.height = H; ctx.imageSmoothingEnabled = false;
      const grid = sim.getFactory(getState()).grid;
      updateBufferSize(grid);
      clampCameraPan();
    }

    // Center of tile (c, r) in buffer pixels
    function isoToPx(c, r) {
      return {
        x: Math.floor(lastIso.ox + (c - r) * ISO_HW),
        y: Math.floor(lastIso.oy + (c + r) * ISO_HH)
      };
    }

    // Back vertex (u=0, v=0) of footprint starting at tile (c, r)
    function isoBackCorner(c, r) {
      return isoToPx(c - 0.5, r - 0.5);
    }

    function getTransformRect() {
      return { dx: 0, dy: 0, dw: W, dh: H };
    }

    function screenToTile(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const { dx, dy, dw, dh } = getTransformRect();
      const sx = clientX - rect.left, sy = clientY - rect.top;
      const bx = ((sx - dx) / dw) * BW, by = ((sy - dy) / dh) * BH;
      const ox = bx - lastIso.ox, oy = by - lastIso.oy;
      const c = Math.floor((ox / ISO_HW + oy / ISO_HH) / 2 + 0.5);
      const r = Math.floor((oy / ISO_HH - ox / ISO_HW) / 2 + 0.5);
      return (c >= 0 && c < lastIso.grid && r >= 0 && r < lastIso.grid) ? { c, r } : null;
    }

    // Exact topological sorting for arbitrary multi-tile AABBs + workers
    function isIsoBehind(a, b) {
      if (a.u1 <= b.u0 + 0.001 && a.v0 < b.v1 - 0.001) return true;
      if (a.v1 <= b.v0 + 0.001 && a.u0 < b.u1 - 0.001) return true;
      if (a.u1 <= b.u0 + 0.001 && a.v1 <= b.v0 + 0.001) return true;
      return false;
    }

    function topoSortIso(items) {
      const n = items.length;
      if (n <= 1) return items;
      // Tie-break by midpoint iso depth
      const sorted = items.slice().sort((a, b) => a.depth - b.depth);
      const adj = Array.from({ length: n }, () => []);
      const indeg = new Array(n).fill(0);
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          if (isIsoBehind(sorted[i], sorted[j])) {
            adj[i].push(j);
            indeg[j]++;
          }
        }
      }
      const out = [];
      const used = new Array(n).fill(false);
      for (let step = 0; step < n; step++) {
        let pick = -1;
        for (let i = 0; i < n; i++) {
          if (!used[i] && indeg[i] === 0) { pick = i; break; }
        }
        if (pick < 0) {
          for (let i = 0; i < n; i++) if (!used[i]) { pick = i; break; }
        }
        used[pick] = true;
        out.push(sorted[pick]);
        for (const nxt of adj[pick]) indeg[nxt]--;
      }
      return out;
    }

    function findTappedFacilityTile(clientX, clientY) {
      const G = getState();
      const rect = canvas.getBoundingClientRect();
      const { dx, dy, dw, dh } = getTransformRect();
      const sx = clientX - rect.left, sy = clientY - rect.top;
      const bx = ((sx - dx) / dw) * BW, by = ((sy - dy) / dh) * BH;

      const entries = G.placed.map(item => {
        const f = sim.getFacility(item.type);
        const sz = sim.getEffectiveSize(item.type, item.rot || 0);
        return {
          item, f,
          u0: item.c, v0: item.r, u1: item.c + sz.w, v1: item.r + sz.h,
          depth: (item.c + sz.w * 0.5) + (item.r + sz.h * 0.5)
        };
      });
      const ordered = topoSortIso(entries).reverse(); // front-most first
      for (const e of ordered) {
        const facCv = getFacilityCanvas(e.f.sprKey || e.item.type, e.item.rot || 0, 0);
        const back = isoBackCorner(e.item.c, e.item.r);
        const drawX = back.x - facCv.anchorX;
        const drawY = back.y - facCv.anchorY;
        const lx = Math.floor(bx - drawX), ly = Math.floor(by - drawY);
        if (lx >= 0 && lx < facCv.w && ly >= 0 && ly < facCv.h &&
            facCv.hitMask && facCv.hitMask[ly * facCv.w + lx] === 1) {
          return { c: e.item.c, r: e.item.r };
        }
      }
      return null;
    }

    // Pointer drag, pinch & PC wheel zoom
    const pointers = new Map();
    let dragDist = 0, lastPinch = 0, downPos = null;
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) { dragDist = 0; downPos = { x: e.clientX, y: e.clientY }; }
      if (pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        lastPinch = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      }
    });
    canvas.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1 && !isModalOpen()) {
        const mvx = e.clientX - prev.x, mvy = e.clientY - prev.y;
        dragDist += Math.hypot(mvx, mvy);
        if (dragDist > 8) {
          cam.panX += mvx;
          cam.panY += mvy;
          clampCameraPan();
        }
      } else if (pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (lastPinch > 0) {
          cam.zoom = Math.max(0.85, Math.min(2.5, cam.zoom * (d / lastPinch)));
          clampCameraPan();
        }
        lastPinch = d; dragDist = 99;
      }
    });
    canvas.addEventListener('pointerup', e => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinch = 0;
      if (dragDist < 10 && !isModalOpen() && downPos) {
        const tile = (!getBuildMode() && findTappedFacilityTile(e.clientX, e.clientY)) || screenToTile(e.clientX, e.clientY);
        if (tile && onTileTap) onTileTap(tile);
      }
      downPos = null;
    });
    canvas.addEventListener('wheel', e => {
      if (isModalOpen()) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 0.14 : -0.14);
    }, { passive: false });

    function drawPixelSpeech(x, y, text) {
      ctx.font = 'bold 12px "BIZ UDPGothic", "Hiragino Kaku Gothic ProN", "Hiragino Sans", sans-serif';
      const w = Math.ceil(Math.max(48, ctx.measureText(text).width + 14)), h = 20;
      const bx = Math.round(x - w / 2), by = Math.round(y - h - 6);
      ctx.fillStyle = 'rgba(16,40,82,0.4)'; ctx.fillRect(bx + 2, by + 2, w, h);
      ctx.fillStyle = '#1e355e'; ctx.fillRect(bx - 2, by - 2, w + 4, h + 4);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(bx, by, w, h);
      ctx.fillStyle = '#1e355e'; ctx.fillRect(Math.round(x) - 3, by + h + 2, 6, 2);
      ctx.fillStyle = '#1e355e'; ctx.fillRect(Math.round(x) - 1, by + h + 4, 2, 2);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x) - 1, by + h, 2, 3);
      ctx.fillStyle = '#102852'; ctx.textAlign = 'center'; ctx.fillText(text, Math.round(x), by + 14);
    }

    function fillIsoPoly(c, pts, fill, stroke) {
      c.beginPath();
      c.moveTo(Math.round(pts[0].x), Math.round(pts[0].y));
      for (let i = 1; i < pts.length; i++) c.lineTo(Math.round(pts[i].x), Math.round(pts[i].y));
      c.closePath();
      if (fill) { c.fillStyle = fill; c.fill(); }
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
    }

    function drawIsoTree(c, x, y, seed = 0) {
      const sway = Math.round(Math.sin(animTime * 1.6 + seed) * 0.9);
      c.fillStyle = 'rgba(20,50,20,0.28)'; c.fillRect(x - 10, y - 2, 20, 4);
      c.fillStyle = '#5c3a1e'; c.fillRect(x - 3, y - 14, 6, 14);
      c.fillStyle = '#7c4e28'; c.fillRect(x - 2, y - 14, 2, 13);
      c.fillStyle = '#1e541c'; c.fillRect(x - 12 + sway, y - 27, 24, 15);
      c.fillStyle = '#33962e'; c.fillRect(x - 10 + sway, y - 34, 20, 18);
      c.fillStyle = '#5cc942'; c.fillRect(x - 7 + sway, y - 38, 14, 10);
      c.fillStyle = '#b4f88e'; c.fillRect(x - 5 + sway, y - 36, 6, 3);
    }

    function drawIsoLamp(c, x, y, armDir = -1) {
      c.fillStyle = '#334155'; c.fillRect(x - 1, y - 28, 3, 28);
      if (armDir >= 0) {
        c.fillStyle = '#475569'; c.fillRect(x - 1, y - 28, 9, 3);
        c.fillStyle = 'rgba(254,240,138,0.22)'; c.fillRect(x + 2, y - 25, 10, 7);
        c.fillStyle = '#fef08a'; c.fillRect(x + 4, y - 25, 5, 3);
      } else {
        c.fillStyle = '#475569'; c.fillRect(x - 7, y - 28, 9, 3);
        c.fillStyle = 'rgba(254,240,138,0.22)'; c.fillRect(x - 10, y - 25, 10, 7);
        c.fillStyle = '#fef08a'; c.fillRect(x - 8, y - 25, 5, 3);
      }
    }

    function drawIsoCar(c, cc, rr, bodyCol, roofCol, dir = 'se') {
      // 4-direction isometric car: se(+c), nw(-c), sw(+r), ne(-r)
      const isC = (dir === 'se' || dir === 'nw');
      const fwd = (dir === 'se' || dir === 'sw') ? 1 : -1;
      const toW = (longPos, latPos) => isC
        ? isoToPx(cc + longPos * fwd, rr + latPos)
        : isoToPx(cc + latPos, rr + longPos * fwd);

      const L = 0.46, Wd = 0.21;
      const bodyH = 6, roofH = 12;

      // Ground shadow
      fillIsoPoly(c, [
        toW(-L - 0.04, -Wd - 0.03), toW(L + 0.05, -Wd - 0.03),
        toW(L + 0.05, Wd + 0.03), toW(-L - 0.04, Wd + 0.03)
      ], 'rgba(15,23,42,0.34)');

      // Lower body prism corners (p_bBackL, p_bBackR, p_bFrontR, p_bFrontL)
      const b0 = toW(-L, -Wd), b1 = toW(-L, Wd), b2 = toW(L, Wd), b3 = toW(L, -Wd);
      const lift = (p, h) => ({ x: p.x, y: p.y - h });
      const u0 = lift(b0, bodyH), u1 = lift(b1, bodyH), u2 = lift(b2, bodyH), u3 = lift(b3, bodyH);

      // Visible lower side & end faces (camera looks toward -c, -r, so +r and +c faces are visible)
      if (isC) {
        // Long axis is c: +r face is always visible
        const sideL = toW(-L, Wd), sideR = toW(L, Wd);
        fillIsoPoly(c, [lift(sideL, bodyH), lift(sideR, bodyH), sideR, sideL], bodyCol, '#1e293b');
        // +c end face is always visible (front when se, rear when nw)
        const eA = isoToPx(cc + L, rr - Wd), eB = isoToPx(cc + L, rr + Wd);
        fillIsoPoly(c, [lift(eA, bodyH), lift(eB, bodyH), eB, eA], bodyCol, '#1e293b');
        // Headlights (se) or taillights (nw) on visible +c end
        const lampCol = dir === 'se' ? '#fde047' : '#ef4444';
        const l1 = isoToPx(cc + L, rr - Wd + 0.05), l2 = isoToPx(cc + L, rr + Wd - 0.09);
        c.fillStyle = lampCol;
        c.fillRect(Math.round(l1.x) - 1, Math.round(l1.y) - 4, 3, 2);
        c.fillRect(Math.round(l2.x) - 1, Math.round(l2.y) - 4, 3, 2);
      } else {
        // Long axis is r: +c face is always visible
        const sideA = toW(-L, Wd), sideB = toW(L, Wd);
        fillIsoPoly(c, [lift(sideA, bodyH), lift(sideB, bodyH), sideB, sideA], bodyCol, '#1e293b');
        // +r end face is always visible (front when sw, rear when ne)
        const eA = isoToPx(cc - Wd, rr + L), eB = isoToPx(cc + Wd, rr + L);
        fillIsoPoly(c, [lift(eA, bodyH), lift(eB, bodyH), eB, eA], bodyCol, '#1e293b');
        const lampCol = dir === 'sw' ? '#fde047' : '#ef4444';
        const l1 = isoToPx(cc - Wd + 0.05, rr + L), l2 = isoToPx(cc + Wd - 0.09, rr + L);
        c.fillStyle = lampCol;
        c.fillRect(Math.round(l1.x) - 1, Math.round(l1.y) - 4, 3, 2);
        c.fillRect(Math.round(l2.x) - 1, Math.round(l2.y) - 4, 3, 2);
      }
      // Lower body top (hood & trunk deck)
      fillIsoPoly(c, [u0, u1, u2, u3], bodyCol, '#1e293b');

      // Cabin shifted slightly toward rear so hood sits unmistakably in front
      const cBack = -L + 0.09, cFront = L - 0.24, cWd = Wd - 0.03;
      const cb0 = toW(cBack, -cWd), cb1 = toW(cBack, cWd), cb2 = toW(cFront, cWd), cb3 = toW(cFront, -cWd);
      const r0 = lift(toW(cBack + 0.04, -cWd + 0.02), roofH);
      const r1 = lift(toW(cBack + 0.04, cWd - 0.02), roofH);
      const r2 = lift(toW(cFront - 0.07, cWd - 0.02), roofH);
      const r3 = lift(toW(cFront - 0.07, -cWd + 0.02), roofH);

      const glassCol = '#bae6fd';
      if (isC) {
        // Side glass (+r side)
        fillIsoPoly(c, [r1, r2, lift(cb2, bodyH), lift(cb1, bodyH)], glassCol, '#1e293b');
        // Visible end glass: windshield for 'se', rear window for 'nw'
        if (dir === 'se') {
          fillIsoPoly(c, [r3, r2, lift(cb2, bodyH), lift(cb3, bodyH)], glassCol, '#1e293b');
        } else {
          fillIsoPoly(c, [r0, r1, lift(cb1, bodyH), lift(cb0, bodyH)], glassCol, '#1e293b');
        }
      } else {
        // Side glass (+c side)
        fillIsoPoly(c, [r1, r2, lift(cb2, bodyH), lift(cb1, bodyH)], glassCol, '#1e293b');
        // Visible end glass: windshield for 'sw', rear window for 'ne'
        if (dir === 'sw') {
          fillIsoPoly(c, [r3, r2, lift(cb2, bodyH), lift(cb3, bodyH)], glassCol, '#1e293b');
        } else {
          fillIsoPoly(c, [r0, r1, lift(cb1, bodyH), lift(cb0, bodyH)], glassCol, '#1e293b');
        }
      }
      // Roof
      fillIsoPoly(c, [r0, r1, r2, r3], roofCol, '#1e293b');

      // 2 camera-side tires only
      const w1 = toW(-0.26, Wd), w2 = toW(0.24, Wd);
      [w1, w2].forEach(wp => {
        c.fillStyle = '#0f172a'; c.fillRect(Math.round(wp.x) - 2, Math.round(wp.y) - 2, 5, 4);
        c.fillStyle = '#94a3b8'; c.fillRect(Math.round(wp.x) - 1, Math.round(wp.y) - 1, 2, 2);
      });
    }

    function drawIsoBuilding(c, c0, r0, c1, r1, h, roofCol, roofTrim, leftWallCol, rightWallCol, opts = {}) {
      // Soft ground shadow shifted down-left/right
      fillIsoPoly(c, [
        isoToPx(c0 - 0.15, r1), isoToPx(c1 + 0.12, r1),
        isoToPx(c1 + 0.18, r1 + 0.25), isoToPx(c0 - 0.08, r1 + 0.25)
      ], 'rgba(15,23,42,0.22)');

      const p00 = isoToPx(c0, r0), p10 = isoToPx(c1, r0), p11 = isoToPx(c1, r1), p01 = isoToPx(c0, r1);
      // Skip if completely off-screen
      const minX = Math.min(p00.x, p10.x, p11.x, p01.x), maxX = Math.max(p00.x, p10.x, p11.x, p01.x);
      const minY = Math.min(p00.y, p10.y, p11.y, p01.y) - h, maxY = Math.max(p00.y, p10.y, p11.y, p01.y);
      if (maxX < -10 || minX > BW + 10 || maxY < -10 || minY > BH + 10) return;

      const t00 = { x: p00.x, y: p00.y - h }, t10 = { x: p10.x, y: p10.y - h };
      const t11 = { x: p11.x, y: p11.y - h }, t01 = { x: p01.x, y: p01.y - h };

      // Left face (front-left: r=r1) & Right face (front-right: c=c1)
      fillIsoPoly(c, [t01, t11, p11, p01], leftWallCol, '#334155');
      fillIsoPoly(c, [t10, t11, p11, p10], rightWallCol, '#334155');

      // Shutter door on front-left or front-right face
      if (opts.shutterLeft) {
        const s0 = isoToPx(c0 + (c1 - c0) * 0.22, r1);
        const s1 = isoToPx(c0 + (c1 - c0) * 0.72, r1);
        const sh = Math.min(h - 6, 18);
        fillIsoPoly(c, [
          { x: s0.x, y: s0.y - sh }, { x: s1.x, y: s1.y - sh }, s1, s0
        ], '#cbd5e1', '#475569');
        for (let sy = 4; sy < sh; sy += 4) {
          c.strokeStyle = '#64748b'; c.lineWidth = 1;
          c.beginPath(); c.moveTo(s0.x + 1, s0.y - sy); c.lineTo(s1.x - 1, s1.y - sy); c.stroke();
        }
      }
      if (opts.shutterRight) {
        const s0 = isoToPx(c1, r0 + (r1 - r0) * 0.25);
        const s1 = isoToPx(c1, r0 + (r1 - r0) * 0.75);
        const sh = Math.min(h - 6, 18);
        fillIsoPoly(c, [
          { x: s0.x, y: s0.y - sh }, { x: s1.x, y: s1.y - sh }, s1, s0
        ], '#cbd5e1', '#475569');
        for (let sy = 4; sy < sh; sy += 4) {
          c.strokeStyle = '#64748b'; c.lineWidth = 1;
          c.beginPath(); c.moveTo(s0.x + 1, s0.y - sy); c.lineTo(s1.x - 1, s1.y - sy); c.stroke();
        }
      }

      // Windows row
      if (opts.windowsRight) {
        const n = opts.windowsRight;
        for (let i = 0; i < n; i++) {
          const rf = (i + 0.25) / n, rf2 = (i + 0.75) / n;
          const w0 = isoToPx(c1, r0 + (r1 - r0) * rf);
          const w1 = isoToPx(c1, r0 + (r1 - r0) * rf2);
          const wyTop = Math.round(h * 0.72), wyBot = Math.round(h * 0.42);
          fillIsoPoly(c, [
            { x: w0.x, y: w0.y - wyTop }, { x: w1.x, y: w1.y - wyTop },
            { x: w1.x, y: w1.y - wyBot }, { x: w0.x, y: w0.y - wyBot }
          ], '#bae6fd', '#334155');
        }
      }
      if (opts.windowsLeft) {
        const n = opts.windowsLeft;
        for (let i = 0; i < n; i++) {
          const cf = (i + 0.25) / n, cf2 = (i + 0.75) / n;
          const w0 = isoToPx(c0 + (c1 - c0) * cf, r1);
          const w1 = isoToPx(c0 + (c1 - c0) * cf2, r1);
          const wyTop = Math.round(h * 0.72), wyBot = Math.round(h * 0.42);
          fillIsoPoly(c, [
            { x: w0.x, y: w0.y - wyTop }, { x: w1.x, y: w1.y - wyTop },
            { x: w1.x, y: w1.y - wyBot }, { x: w0.x, y: w0.y - wyBot }
          ], '#bae6fd', '#334155');
        }
      }

      // Roof + fascia trim
      fillIsoPoly(c, [t00, t10, t11, t01], roofCol, '#1e293b');
      if (roofTrim) {
        fillIsoPoly(c, [t01, t11, { x: t11.x, y: t11.y + 3 }, { x: t01.x, y: t01.y + 3 }], roofTrim);
        fillIsoPoly(c, [t10, t11, { x: t11.x, y: t11.y + 3 }, { x: t10.x, y: t10.y + 3 }], roofTrim);
      }

      // Corrugated roof ribs
      if (opts.ribs) {
        c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 1;
        for (let k = 1; k < opts.ribs; k++) {
          const f = k / opts.ribs;
          const a = isoToPx(c0 + (c1 - c0) * f, r0);
          const b = isoToPx(c0 + (c1 - c0) * f, r1);
          c.beginPath(); c.moveTo(a.x, a.y - h); c.lineTo(b.x, b.y - h); c.stroke();
        }
      }
      // Small isometric rooftop AC/vent box
      if (opts.roofUnit) {
        const mc = (c0 + c1) * 0.5, mr = (r0 + r1) * 0.5;
        const uc0 = mc - 0.22, uc1 = mc + 0.22, ur0 = mr - 0.18, ur1 = mr + 0.18;
        const uh = 5;
        const lift = p => ({ x: p.x, y: p.y - h });
        const b00 = lift(isoToPx(uc0, ur0)), b10 = lift(isoToPx(uc1, ur0));
        const b11 = lift(isoToPx(uc1, ur1)), b01 = lift(isoToPx(uc0, ur1));
        const t00 = { x: b00.x, y: b00.y - uh }, t10 = { x: b10.x, y: b10.y - uh };
        const t11 = { x: b11.x, y: b11.y - uh }, t01 = { x: b01.x, y: b01.y - uh };
        fillIsoPoly(c, [t01, t11, b11, b01], '#94a3b8', '#334155');
        fillIsoPoly(c, [t10, t11, b11, b10], '#64748b', '#334155');
        fillIsoPoly(c, [t00, t10, t11, t01], '#cbd5e1', '#334155');
      }
    }

    function drawIsoHedge(c, c0, r0, c1, r1) {
      const a = isoToPx(c0, r0), b = isoToPx(c1, r1);
      const steps = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 9));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = Math.round(a.x + (b.x - a.x) * t);
        const y = Math.round(a.y + (b.y - a.y) * t);
        if (x < -12 || x > BW + 12 || y < -12 || y > BH + 12) continue;
        c.fillStyle = '#1e541c'; c.fillRect(x - 5, y - 6, 10, 7);
        c.fillStyle = '#33962e'; c.fillRect(x - 4, y - 8, 8, 6);
        c.fillStyle = '#65d14b'; c.fillRect(x - 2, y - 8, 4, 2);
      }
    }

    function drawKairoWorldBackground(c, grid, G) {
      const panBufX = lastIso.ox - BW / 2;
      const panBufY = lastIso.oy - (BH * 0.48 - (grid * ISO_HH) / 2);
      const skyH = Math.max(10, Math.min(Math.round(BH * 0.42), Math.round(BH * 0.16 + panBufY * 0.55)));
      const horizonY = skyH + 6;

      c.fillStyle = '#6dbcf7'; c.fillRect(0, 0, BW, Math.round(skyH * 0.55));
      c.fillStyle = '#9bd6ff'; c.fillRect(0, Math.round(skyH * 0.55), BW, skyH);

      // Parallax clouds
      const wrapSpan = BW + 160;
      const pCloud = panBufX * 0.25;
      c.fillStyle = '#ffffff';
      const cOff = (animTime * 6 + pCloud) % wrapSpan;
      [[60, 12, 42, 6], [68, 7, 22, 5], [200, 18, 38, 6], [210, 13, 16, 5], [320, 10, 44, 6]].forEach(([x, y, w, h]) => {
        if (y + h > skyH - 2) return;
        const cx = Math.floor((((x + cOff) % wrapSpan) + wrapSpan) % wrapSpan) - 80;
        c.fillRect(cx, y, w, h);
      });

      // Parallax distant city skyline
      c.fillStyle = '#7db9e8';
      const skyShift = ((Math.round(panBufX * 0.35) % 34) + 34) % 34;
      for (let bx = -34 + skyShift; bx < BW + 34; bx += 34) {
        const idx = Math.round((bx - skyShift - panBufX * 0.35) / 34);
        const bh = 12 + (((idx * 17) & 0xff) % 16);
        c.fillRect(bx, Math.max(2, skyH - bh + 2), 22, Math.min(skyH, bh));
      }

      // Parallax distant green ridge
      c.fillStyle = '#4aa642'; c.fillRect(0, skyH, BW, 8);
      const hillShift = ((Math.round(panBufX * 0.45) % 56) + 56) % 56;
      for (let hx = -56 + hillShift; hx < BW + 56; hx += 56) {
        c.fillRect(hx + 6, Math.max(0, skyH - 4), 38, 5);
      }

      // Clip all ground/roads/buildings below the horizon so roads never cut into the blue sky
      c.save();
      c.beginPath();
      c.rect(0, horizonY, BW, BH - horizonY);
      c.clip();

      // World-anchored checkerboard pixel grass (moves with factory!)
      c.fillStyle = '#62bd4e'; c.fillRect(0, horizonY, BW, BH - horizonY);
      const gOffX = ((Math.floor(lastIso.ox) % 40) + 40) % 40;
      const gOffY = ((Math.floor(lastIso.oy) % 20) + 20) % 20;
      c.fillStyle = '#5ab347';
      for (let gy = horizonY - 20 + gOffY; gy < BH + 20; gy += 10) {
        const rowIdx = Math.floor((gy - lastIso.oy) / 10);
        for (let gx = -40 + gOffX; gx < BW + 40; gx += 20) {
          const colIdx = Math.floor((gx - lastIso.ox) / 20);
          if (((colIdx + rowIdx) & 1) === 0) {
            const ry = Math.max(horizonY, gy);
            const rh = Math.min(5, gy + 5 - ry);
            if (rh > 0) c.fillRect(gx, ry, 10, rh);
          }
        }
      }

      const rRoadStart = -16, rRoadEnd = grid + 16;
      const cMainRoad = grid + roadOffset;
      const rCrossRoad = grid + 0.85;
      const cBackLane = -3.35;

      // Secondary back alley road (separates parking lot from steel wholesaler)
      fillIsoPoly(c, [
        isoToPx(cBackLane - 0.52, -10), isoToPx(cBackLane + 0.52, -10),
        isoToPx(cBackLane + 0.52, rCrossRoad), isoToPx(cBackLane - 0.52, rCrossRoad)
      ], '#cbd5e1');
      fillIsoPoly(c, [
        isoToPx(cBackLane - 0.36, -10), isoToPx(cBackLane + 0.36, -10),
        isoToPx(cBackLane + 0.36, rCrossRoad), isoToPx(cBackLane - 0.36, rCrossRoad)
      ], '#556072');

      // Sidewalks for main road & cross road
      fillIsoPoly(c, [
        isoToPx(cMainRoad - 1.12, rRoadStart), isoToPx(cMainRoad + 1.12, rRoadStart),
        isoToPx(cMainRoad + 1.12, rRoadEnd), isoToPx(cMainRoad - 1.12, rRoadEnd)
      ], '#d5dce3');
      fillIsoPoly(c, [
        isoToPx(rRoadStart, rCrossRoad - 1.08), isoToPx(rRoadEnd, rCrossRoad - 1.08),
        isoToPx(rRoadEnd, rCrossRoad + 1.08), isoToPx(rRoadStart, rCrossRoad + 1.08)
      ], '#d5dce3');

      // Asphalt
      fillIsoPoly(c, [
        isoToPx(cMainRoad - roadHalfWidth, rRoadStart), isoToPx(cMainRoad + roadHalfWidth, rRoadStart),
        isoToPx(cMainRoad + roadHalfWidth, rRoadEnd), isoToPx(cMainRoad - roadHalfWidth, rRoadEnd)
      ], '#4a5568');
      fillIsoPoly(c, [
        isoToPx(rRoadStart, rCrossRoad - 0.78), isoToPx(rRoadEnd, rCrossRoad - 0.78),
        isoToPx(rRoadEnd, rCrossRoad + 0.78), isoToPx(rRoadStart, rCrossRoad + 0.78)
      ], '#4a5568');

      // Center lane dashes
      for (let r = -14; r <= grid + 14; r += 1.0) {
        if (Math.abs(r - rCrossRoad) < 1.15) continue;
        fillIsoPoly(c, [
          isoToPx(cMainRoad + 0.04, r), isoToPx(cMainRoad + 0.14, r),
          isoToPx(cMainRoad + 0.14, r + 0.45), isoToPx(cMainRoad + 0.04, r + 0.45)
        ], '#f1f5f9');
      }
      for (let cc = -14; cc <= grid + 14; cc += 1.0) {
        if (Math.abs(cc - cMainRoad) < 1.2) continue;
        fillIsoPoly(c, [
          isoToPx(cc, rCrossRoad - 0.05), isoToPx(cc + 0.45, rCrossRoad - 0.05),
          isoToPx(cc + 0.45, rCrossRoad + 0.05), isoToPx(cc, rCrossRoad + 0.05)
        ], '#f1f5f9');
      }

      // Zebra crosswalks around intersection
      for (let s = -0.64; s <= 0.62; s += 0.25) {
        fillIsoPoly(c, [
          isoToPx(cMainRoad + s, rCrossRoad - 1.02), isoToPx(cMainRoad + s + 0.13, rCrossRoad - 1.02),
          isoToPx(cMainRoad + s + 0.13, rCrossRoad - 0.78), isoToPx(cMainRoad + s, rCrossRoad - 0.78)
        ], '#f8fafc');
        fillIsoPoly(c, [
          isoToPx(cMainRoad + s, rCrossRoad + 0.78), isoToPx(cMainRoad + s + 0.13, rCrossRoad + 0.78),
          isoToPx(cMainRoad + s + 0.13, rCrossRoad + 1.02), isoToPx(cMainRoad + s, rCrossRoad + 1.02)
        ], '#f8fafc');
      }
      for (let s = -0.62; s <= 0.56; s += 0.24) {
        fillIsoPoly(c, [
          isoToPx(cMainRoad - 1.08, rCrossRoad + s), isoToPx(cMainRoad - roadHalfWidth, rCrossRoad + s),
          isoToPx(cMainRoad - roadHalfWidth, rCrossRoad + s + 0.13), isoToPx(cMainRoad - 1.08, rCrossRoad + s + 0.13)
        ], '#f8fafc');
        fillIsoPoly(c, [
          isoToPx(cMainRoad + roadHalfWidth, rCrossRoad + s), isoToPx(cMainRoad + 1.08, rCrossRoad + s),
          isoToPx(cMainRoad + 1.08, rCrossRoad + s + 0.13), isoToPx(cMainRoad + roadHalfWidth, rCrossRoad + s + 0.13)
        ], '#f8fafc');
      }

      // === LEFT AREA: Employee Parking Lot (c in [-2.85, -0.78]) ===
      const parkR0 = 0.0, parkR1 = Math.max(3.6, grid - 0.25);
      fillIsoPoly(c, [
        isoToPx(-2.85, parkR0), isoToPx(-0.78, parkR0),
        isoToPx(-0.78, parkR1), isoToPx(-2.85, parkR1)
      ], '#64748b', '#334155');
      // Driveway apron linking parking lot to cross road
      fillIsoPoly(c, [
        isoToPx(-2.2, parkR1), isoToPx(-1.1, parkR1),
        isoToPx(-1.1, rCrossRoad - 0.78), isoToPx(-2.2, rCrossRoad - 0.78)
      ], '#94a3b8', '#475569');
      // White parking lines (4 bays along the left side)
      const bayCount = 4;
      const bayStep = (parkR1 - parkR0 - 0.2) / bayCount;
      for (let i = 0; i <= bayCount; i++) {
        const br = parkR0 + 0.1 + i * bayStep;
        c.strokeStyle = '#f8fafc'; c.lineWidth = 1;
        const a = isoToPx(-2.72, br), b = isoToPx(-1.55, br);
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      }
      // Parked employee cars (scaled by staff count: 2..4 cars)
      const staffCount = G?.staff?.length || 2;
      const parkedNum = Math.max(2, Math.min(4, Math.ceil(staffCount / 2) + 1));
      const parkedPalettes = [
        ['#3b82f6', '#bfdbfe'], ['#10b981', '#a7f3d0'], ['#f8fafc', '#e2e8f0'], ['#8b5cf6', '#ddd6fe']
      ];
      for (let i = 0; i < parkedNum; i++) {
        const cr = parkR0 + 0.1 + (i + 0.5) * bayStep;
        drawIsoCar(c, -2.14, cr, parkedPalettes[i][0], parkedPalettes[i][1], 'se');
      }
      // Hedge along top edge of parking lot & blue-white factory signboard
      drawIsoHedge(c, -2.8, parkR0 - 0.12, -0.85, parkR0 - 0.12);
      const signPt = isoToPx(-0.85, parkR1 - 0.1);
      if (signPt.x > -20 && signPt.x < BW + 20 && signPt.y > horizonY + 8 && signPt.y < BH + 10) {
        c.fillStyle = '#334155';
        c.fillRect(signPt.x - 7, signPt.y - 16, 2, 16);
        c.fillRect(signPt.x + 5, signPt.y - 16, 2, 16);
        c.fillStyle = '#1d4ed8'; c.fillRect(signPt.x - 12, signPt.y - 22, 24, 10);
        c.fillStyle = '#ffffff'; c.fillRect(signPt.x - 10, signPt.y - 20, 20, 6);
        c.fillStyle = '#1e3a8a';
        c.fillRect(signPt.x - 8, signPt.y - 18, 6, 2);
        c.fillRect(signPt.x + 1, signPt.y - 18, 7, 2);
      }

      // === BACK-LEFT: Steel Wholesaler Warehouse (c in [-6.1, -4.1], r in [-1.6, 2.0]) ===
      drawIsoBuilding(c, -6.1, -1.6, -4.1, 2.0, 34, '#3b82f6', '#1e40af', '#cbd5e1', '#e2e8f0', {
        shutterRight: true, ribs: 6, roofUnit: true
      });
      const coilPt = isoToPx(-4.0, 0.2);
      if (coilPt.x > -16 && coilPt.x < BW + 16 && coilPt.y > horizonY + 8 && coilPt.y < BH + 8) {
        c.fillStyle = '#475569'; c.fillRect(coilPt.x - 5, coilPt.y - 6, 10, 6);
        c.fillStyle = '#94a3b8'; c.fillRect(coilPt.x - 4, coilPt.y - 7, 8, 3);
        c.fillStyle = '#475569'; c.fillRect(coilPt.x + 6, coilPt.y - 4, 8, 5);
        c.fillStyle = '#cbd5e1'; c.fillRect(coilPt.x + 7, coilPt.y - 5, 6, 2);
      }

      // === BACK-RIGHT: Power Cubicle, Utility Pole & Neighbor Partner Workshop ===
      drawIsoBuilding(c, 0.1, -2.05, 0.9, -1.25, 16, '#94a3b8', '#475569', '#cbd5e1', '#e2e8f0');
      const cubPt = isoToPx(0.5, -1.65);
      if (cubPt.x > -10 && cubPt.x < BW + 10 && cubPt.y > horizonY + 6 && cubPt.y < BH + 6) {
        c.fillStyle = '#facc15'; c.fillRect(cubPt.x + 2, cubPt.y - 12, 3, 4);
      }
      const polePt = isoToPx(grid + 0.15, -1.25);
      if (polePt.x > -10 && polePt.x < BW + 10 && polePt.y > horizonY && polePt.y < BH + 10) {
        c.fillStyle = '#64748b'; c.fillRect(polePt.x - 1, polePt.y - 42, 3, 42);
        c.fillStyle = '#334155'; c.fillRect(polePt.x - 7, polePt.y - 38, 15, 2);
        c.fillStyle = '#334155'; c.fillRect(polePt.x - 5, polePt.y - 32, 11, 2);
      }
      // Cap orange partner workshop width nicely on 10x10 and add a small grey annex
      const nbrEnd = Math.min(grid - 0.1, 5.2);
      drawIsoBuilding(c, 1.3, -3.55, Math.max(3.6, nbrEnd), -1.45, 28, '#ea580c', '#9a3412', '#fef3c7', '#fde68a', {
        shutterLeft: true, windowsLeft: 2, ribs: 5, roofUnit: true
      });
      if (grid >= 8) {
        drawIsoBuilding(c, 5.7, -3.2, grid - 0.3, -1.45, 24, '#64748b', '#334155', '#e2e8f0', '#cbd5e1', {
          shutterLeft: true, ribs: 4, roofUnit: true
        });
      }
      drawIsoHedge(c, 0.95, -1.2, grid - 0.2, -1.2);

      drawShippingLot(c, grid);

      // Back-side trees (strictly behind roads & moving cars)
      const backTrees = [
        [-2.9, -0.35], [-2.9, 3.8], [-4.8, 2.55], [-4.8, 4.9],
        [-0.2, -1.55], [grid + 0.05, -2.5]
      ];
      backTrees.forEach(([tc, tr], i) => {
        const pt = isoToPx(tc, tr);
        if (pt.x > -16 && pt.x < BW + 16 && pt.y > horizonY + 8 && pt.y < BH + 16) drawIsoTree(c, pt.x, pt.y, i * 1.7);
      });

      // Moving cars on BOTH roads with synchronized phase offsets so they never collide at intersection
      const span = grid + 14;
      const u = (animTime * 0.075) % 1;
      const car1C = -6.5 + u * span;
      const car2C = (grid + 7.5) - ((u + 0.82) % 1) * span;
      const vCarR = -6.5 + ((u + 0.5) % 1) * span;
      drawIsoCar(c, car1C, rCrossRoad + 0.36, '#ef4444', '#fca5a5', 'se');
      drawIsoCar(c, car2C, rCrossRoad - 0.36, '#f59e0b', '#fde68a', 'nw');
      drawIsoCar(c, cMainRoad + 0.48, vCarR, '#3b82f6', '#93c5fd', 'sw');

      c.restore();
      return horizonY;
    }

    function drawShippingLot(c, grid) {
      // The parking apron ends at the near edge of the asphalt.
      const edge = roadOffset - roadHalfWidth;
      const rect = (left, rear, right, front, color) => fillIsoPoly(c, [
        isoToPx(grid + left, rear), isoToPx(grid + right, rear),
        isoToPx(grid + right, front), isoToPx(grid + left, front)
      ], color);
      rect(-0.5, -0.5, edge, 3.77, '#64748b');
      rect(-0.46, -0.44, edge, 3.71, '#94a3b8');
      const left = dockInset - 0.57, right = dockInset + 0.57;
      const rear = dockR - 1.08, front = dockR + 1.08;
      rect(left, rear, right, front, '#f8fafc');
      rect(left + 0.08, rear + 0.08, right - 0.08, front - 0.08, '#64748b');

      // Painted buffer between the parking space and the through lane.
      rect(0.96, rear, edge - 0.07, front, '#475569');
      for (let r = rear; r < front - 0.24; r += 0.32) {
        fillIsoPoly(c, [
          isoToPx(grid + 0.96, r), isoToPx(grid + edge - 0.07, r + 0.17),
          isoToPx(grid + edge - 0.07, r + 0.31), isoToPx(grid + 0.96, r + 0.14)
        ], '#facc15');
      }
    }

    function drawParkingSign(c, grid) {
      // Pixel parking sign at the back of the lot, outside the approach.
      const { x, y } = isoToPx(grid + 0.17, -0.22);
      c.fillStyle = '#334155'; c.fillRect(x - 1, y - 15, 3, 16);
      c.fillRect(x - 8, y - 27, 17, 17);
      c.fillStyle = '#f8fafc'; c.fillRect(x - 7, y - 26, 15, 15);
      c.fillStyle = '#1d4ed8'; c.fillRect(x - 6, y - 25, 13, 13);
      c.fillStyle = '#fff';
      c.fillRect(x - 3, y - 23, 2, 9); c.fillRect(x - 1, y - 23, 4, 2);
      c.fillRect(x + 2, y - 22, 2, 4); c.fillRect(x - 1, y - 19, 4, 2);
    }

    function drawKairoForegroundWorld(c, grid, horizonY) {
      const cMainRoad = grid + roadOffset;
      const rCrossRoad = grid + 0.85;

      c.save();
      c.beginPath();
      c.rect(0, horizonY, BW, BH - horizonY);
      c.clip();

      // Opposite-side buildings across main road (drawn in front of road vehicles)
      drawIsoBuilding(c, cMainRoad + 1.45, -0.9, cMainRoad + 3.45, 1.7, 32, '#475569', '#1e293b', '#e2e8f0', '#f1f5f9', {
        shutterLeft: true, windowsLeft: 2, ribs: 5, roofUnit: true
      });
      drawIsoBuilding(c, cMainRoad + 1.45, 2.5, cMainRoad + 3.35, 4.9, 26, '#0d9488', '#115e59', '#f0fdfa', '#ccfbf1', {
        windowsLeft: 3, shutterLeft: false, roofUnit: true
      });

      // Opposite-side buildings across cross road
      drawIsoBuilding(c, -2.5, rCrossRoad + 1.45, -0.3, rCrossRoad + 3.1, 24, '#2563eb', '#1e3a8a', '#f8fafc', '#e2e8f0', {
        windowsRight: 2, windowsLeft: 2, roofUnit: true
      });
      drawIsoBuilding(c, 0.8, rCrossRoad + 1.45, 3.0, rCrossRoad + 3.0, 22, '#64748b', '#334155', '#e2e8f0', '#cbd5e1', {
        shutterRight: true, ribs: 4
      });

      // Foreground streetlamps (opposite sidewalks only, arms angled toward the road)
      [[cMainRoad + 1.18, 0.3, -1], [cMainRoad + 1.18, 3.6, -1], [-0.4, rCrossRoad + 1.14, 1], [2.6, rCrossRoad + 1.14, 1]].forEach(([lc, lr, arm]) => {
        const pt = isoToPx(lc, lr);
        if (pt.x > -10 && pt.x < BW + 10 && pt.y > horizonY + 8 && pt.y < BH + 10) drawIsoLamp(c, pt.x, pt.y, arm);
      });
      const fgTrees = [
        [cMainRoad + 1.42, -1.45], [cMainRoad + 1.42, 2.15], [cMainRoad + 1.42, 5.45],
        [-3.0, rCrossRoad + 1.38], [0.25, rCrossRoad + 1.42], [3.6, rCrossRoad + 1.42]
      ];
      fgTrees.forEach(([tc, tr], i) => {
        const pt = isoToPx(tc, tr);
        if (pt.x > -16 && pt.x < BW + 16 && pt.y > horizonY + 10 && pt.y < BH + 16) drawIsoTree(c, pt.x, pt.y, (i + 6) * 1.7);
      });

      c.restore();
    }

    function smoothStep(x) {
      const t = Math.max(0, Math.min(1, x));
      return t * t * (3 - 2 * t);
    }

    // One clock keeps the truck bed, trolley and hook aligned, even at low FPS.
    function advanceShipment(dt, grid) {
      if (shipmentTime === null) return null;
      const prev = shipmentTime;
      shipmentTime += dt;
      const t = shipmentTime;
      if ((prev < arriveAt && t >= arriveAt) || (prev < leaveAt && t >= leaveAt)) SFX.horn();
      const drive = Math.max(0, t - leaveAt);
      const r = dockR - 8 * Math.max(0, 1 - t / arriveAt) ** 2
        + 3.6 * drive * Math.min(1, drive / 1.2);
      if (r > grid + 16) { shipmentTime = null; return null; }
      // Pull off the inner lane, straighten in the stall, then merge back after loading.
      const lane = roadOffset - 0.42;
      const turn = smoothStep((Math.abs(r - dockR) - 0.32) / 2.15);
      const c = grid + dockInset + (lane - dockInset) * turn;
      const reach = smoothStep((t - arriveAt) / (lowerAt - arriveAt));
      const retract = smoothStep((t - landAt) / (leaveAt - landAt));
      return {
        c, r, loaded: t >= landAt, moving: t < arriveAt || t >= leaveAt,
        align: smoothStep(t / arriveAt) * (1 - smoothStep(drive / 1.6)),
        reach: reach * (1 - smoothStep(drive / 1.2)),
        drop: smoothStep((t - lowerAt) / (landAt - lowerAt)) * (1 - retract)
      };
    }

    function drawOverheadCrane(c, grid, G, shipment) {
      const pBack0 = isoToPx(-0.4, -0.4);
      const pBack1 = isoToPx(-0.4, grid - 0.6);
      const pFront0 = isoToPx(grid - 0.6, -0.4);
      const pFront1 = isoToPx(grid - 0.6, grid - 0.6);
      const h = grid >= 8 ? 92 : 76;
      c.fillStyle = '#334155';
      c.fillRect(pBack0.x - 2, pBack0.y - h, 4, h);
      c.fillRect(pBack1.x - 2, pBack1.y - h, 4, h);
      c.fillRect(pFront0.x - 2, pFront0.y - h, 4, h);
      // Slim front-right support pillar & side runway beam so girder never floats
      c.fillStyle = 'rgba(51,65,85,0.75)';
      c.fillRect(pFront1.x - 1, pFront1.y - h, 2, h);

      c.strokeStyle = '#eab308'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(pBack0.x, pBack0.y - h); c.lineTo(pBack1.x, pBack1.y - h); c.stroke();
      c.strokeStyle = 'rgba(51,65,85,0.75)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(pFront0.x, pFront0.y - h); c.lineTo(pFront1.x, pFront1.y - h); c.stroke();
      c.strokeStyle = 'rgba(234,179,8,0.85)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(pFront0.x, pFront0.y - h); c.lineTo(pFront1.x, pFront1.y - h); c.stroke();

      const normalR = -0.1 + cranePos * (grid - 0.9);
      const align = shipment?.align || 0;
      const craneR = normalR + (dockR - bedOffset - normalR) * align;
      const gA = isoToPx(-0.35, craneR);
      const gB = isoToPx(grid - 0.65 + align * (0.85 + dockInset), craneR);
      c.strokeStyle = '#1e293b'; c.lineWidth = 6;
      c.beginPath(); c.moveTo(gA.x, gA.y - h); c.lineTo(gB.x, gB.y - h); c.stroke();
      c.strokeStyle = '#facc15'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(gA.x, gA.y - h); c.lineTo(gB.x, gB.y - h); c.stroke();

      const normalC = 0.8 + (Math.sin(animTime * 0.9) * 0.5 + 0.5) * Math.max(1.2, grid - 2.0);
      const tc = normalC + (grid - 0.9 + (0.9 + dockInset) * (shipment?.reach || 0) - normalC) * align;
      const tPt = isoToPx(tc, craneR);
      const tx = Math.round(tPt.x), ty = Math.round(tPt.y - h);
      const carrying = shipment && !shipment.loaded && align > 0.05;
      const liftingDie = align > 0 ? carrying : (G.projects || []).some(p => p.type === 'main' && p.priority !== 'hold' && (p.phase === 'machining' || p.phase === 'tryout'));
      // Hook + slings + die occupy 32 pixels below the trolley.
      const cableLen = align > 0 ? Math.round(6 + (h - 32 - 6) * shipment.drop + (shipment.loaded ? 8 * (1 - shipment.drop) : 0))
        : liftingDie ? Math.round(24 + Math.sin(animTime * 2.2) * 5) : 14;

      c.fillStyle = '#1e293b'; c.fillRect(tx - 6, ty - 4, 12, 9);
      const blink = Math.floor(animTime * 5) % 2 === 0;
      c.fillStyle = liftingDie && blink ? '#fde047' : '#dc2626'; c.fillRect(tx - 3, ty - 1, 6, 3);
      c.fillStyle = '#475569'; c.fillRect(tx, ty + 5, 2, cableLen);
      const hy = ty + 5 + cableLen;
      c.fillStyle = '#eab308'; c.fillRect(tx - 4, hy, 9, 3);
      if (carrying) {
        drawShippingDie(c, tc, craneR, tPt.y - hy - 27);
        c.strokeStyle = '#92400e'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(tx - 11, hy + 13); c.lineTo(tx, hy + 2);
        c.lineTo(tx + 11, hy + 13); c.stroke();
      } else if (liftingDie) {
        c.fillStyle = '#f59e0b';
        c.fillRect(tx - 6, hy + 3, 2, 5); c.fillRect(tx + 5, hy + 3, 2, 5);
        c.fillStyle = '#1f2937'; c.fillRect(tx - 10, hy + 8, 21, 11);
        c.fillStyle = '#94a3b8'; c.fillRect(tx - 8, hy + 9, 17, 3);
        c.fillStyle = '#64748b'; c.fillRect(tx - 8, hy + 12, 17, 5);
      }
    }

    function drawShippingDie(c, cRoad, centerR, lift) {
      function corner(col, row) {
        const pt = isoToPx(col, row);
        return { x: pt.x, y: pt.y - lift };
      }
      const dTop = [
        corner(cRoad - 0.2, centerR - 0.3), corner(cRoad + 0.2, centerR - 0.3),
        corner(cRoad + 0.2, centerR + 0.3), corner(cRoad - 0.2, centerR + 0.3)
      ].map(p => ({ x: p.x, y: p.y - 14 }));
      const dBotR = [corner(cRoad + 0.2, centerR - 0.3), corner(cRoad + 0.2, centerR + 0.3)];
      fillIsoPoly(c, [dTop[1], dTop[2], dBotR[1], dBotR[0]], '#475569', '#1e293b');
      const dBotF = [corner(cRoad - 0.2, centerR + 0.3), corner(cRoad + 0.2, centerR + 0.3)];
      fillIsoPoly(c, [dTop[3], dTop[2], dBotF[1], dBotF[0]], '#64748b', '#1e293b');
      fillIsoPoly(c, dTop, '#cbd5e1', '#1e293b');
    }

    function drawShippingTruck(c, shipment) {
      const { c: cRoad, r: rPos, loaded, moving } = shipment;
      fillIsoPoly(c, [
        isoToPx(cRoad - 0.36, rPos - 0.72), isoToPx(cRoad + 0.36, rPos - 0.72),
        isoToPx(cRoad + 0.36, rPos + 0.78), isoToPx(cRoad - 0.36, rPos + 0.78)
      ], 'rgba(15,23,42,0.34)');
      fillIsoPoly(c, [
        isoToPx(cRoad - 0.32, rPos - 0.68), isoToPx(cRoad + 0.32, rPos - 0.68),
        isoToPx(cRoad + 0.32, rPos + 0.25), isoToPx(cRoad - 0.32, rPos + 0.25)
      ], '#cbd5e1', '#1e293b');
      const b1 = isoToPx(cRoad + 0.32, rPos - 0.68), b2 = isoToPx(cRoad + 0.32, rPos + 0.25);
      fillIsoPoly(c, [b1, b2, { x: b2.x, y: b2.y + 7 }, { x: b1.x, y: b1.y + 7 }], '#94a3b8', '#1e293b');

      if (loaded) drawShippingDie(c, cRoad, rPos - bedOffset, 0);

      const cabH = 21;
      const cTop = [
        isoToPx(cRoad - 0.3, rPos + 0.25), isoToPx(cRoad + 0.3, rPos + 0.25),
        isoToPx(cRoad + 0.3, rPos + 0.72), isoToPx(cRoad - 0.3, rPos + 0.72)
      ].map(p => ({ x: p.x, y: p.y - cabH }));
      const cRight = [isoToPx(cRoad + 0.3, rPos + 0.25), isoToPx(cRoad + 0.3, rPos + 0.72)];
      const cFront = [isoToPx(cRoad - 0.3, rPos + 0.72), isoToPx(cRoad + 0.3, rPos + 0.72)];
      fillIsoPoly(c, [cTop[1], cTop[2], cRight[1], cRight[0]], '#e2e8f0', '#1e293b');
      fillIsoPoly(c, [cTop[3], cTop[2], cFront[1], cFront[0]], '#ffffff', '#1e293b');
      // Crisp roof window & blue front stripe on truck cab (avoid diagonal artifacts)
      fillIsoPoly(c, [
        { x: cTop[3].x + 3, y: cTop[3].y + 4 }, { x: cTop[2].x - 3, y: cTop[2].y + 4 },
        { x: cFront[1].x - 3, y: cFront[1].y - 10 }, { x: cFront[0].x + 3, y: cFront[0].y - 10 }
      ], '#7dd3fc', '#1e3a8a');
      fillIsoPoly(c, [
        { x: cFront[0].x + 2, y: cFront[0].y - 7 }, { x: cFront[1].x - 2, y: cFront[1].y - 7 },
        { x: cFront[1].x - 2, y: cFront[1].y - 4 }, { x: cFront[0].x + 2, y: cFront[0].y - 4 }
      ], '#2563eb');
      c.fillStyle = '#facc15'; c.fillRect(Math.round(cFront[0].x) + 2, Math.round(cFront[0].y) - 3, 4, 3);
      c.fillStyle = '#facc15'; c.fillRect(Math.round(cFront[1].x) - 6, Math.round(cFront[1].y) - 3, 4, 3);
      fillIsoPoly(c, cTop, '#f8fafc', '#1e293b');

      [isoToPx(cRoad + 0.32, rPos - 0.42), isoToPx(cRoad + 0.32, rPos + 0.46)].forEach(wp => {
        c.fillStyle = '#0f172a'; c.fillRect(Math.round(wp.x) - 3, Math.round(wp.y) + 2, 7, 6);
        c.fillStyle = '#94a3b8'; c.fillRect(Math.round(wp.x) - 1, Math.round(wp.y) + 4, 3, 2);
      });
      if (moving) {
        const puff = Math.floor(animTime * 6) % 3;
        const ex = isoToPx(cRoad - 0.1, rPos - 0.78);
        c.fillStyle = 'rgba(241,245,249,0.75)';
        c.fillRect(Math.round(ex.x) + puff * 3, Math.round(ex.y) - 4 - puff * 4, 5, 5);
      }
    }

    function renderFactory(dt) {
      const G = getState();
      const buildMode = getBuildMode();
      const paused = G.paused || !!buildMode;
      const modalOpen = isModalOpen();
      animTime += dt;

      if (!paused) {
        const anyActive = (G.projects || []).some(p => p.type === 'main' && p.priority !== 'hold' && p.phase !== 'design');
        const cSpd = anyActive ? 0.16 : 0.05;
        cranePos += craneDir * cSpd * dt;
        if (cranePos > 0.9) { cranePos = 0.9; craneDir = -1; }
        if (cranePos < 0.1) { cranePos = 0.1; craneDir = 1; }
      }

      const grid = sim.getFactory(G).grid;
      clampCameraPan();
      updateBufferSize(grid);
      const panBufX = cam.panX * (BW / W);
      const panBufY = cam.panY * (BH / H);
      lastIso.grid = grid;
      lastIso.ox = Math.floor(BW / 2 + panBufX);
      lastIso.oy = Math.floor(BH * 0.48 - (grid * ISO_HH) / 2 + panBufY);

      const horizonY = drawKairoWorldBackground(bctx, grid, G);

      // Factory back walls (double-density crisp pixel pillars + windows)
      const wallH = 66;
      const wL = G.factoryLv === 0 ? '#e8dac0' : (G.factoryLv === 1 ? '#f6eedc' : '#edf5fc');
      const wR = G.factoryLv === 0 ? '#d6c4a4' : (G.factoryLv === 1 ? '#e6dac2' : '#d8e7f6');
      const roofTrim = G.factoryLv === 0 ? '#64748b' : (G.factoryLv === 1 ? '#2b6cb0' : '#1d4ed8');
      for (let r = 0; r < grid; r++) {
        const pt = isoToPx(0, r);
        for (let i = 0; i < ISO_HW; i++) {
          const px = pt.x - ISO_HW + i, py = pt.y - Math.floor(i / 2);
          bctx.fillStyle = (i === 0 || i === ISO_HW - 1) ? '#94a3b8' : ((i % 7 === 0) ? '#cfc4ae' : wL);
          bctx.fillRect(px, py - wallH, 1, wallH);
          bctx.fillStyle = roofTrim; bctx.fillRect(px, py - wallH - 4, 1, 5);
          bctx.fillStyle = '#1e293b'; bctx.fillRect(px, py - wallH - 5, 1, 1);
        }
        if (r % 2 === 1) {
          for (let i = 5; i < ISO_HW - 5; i++) {
            const px = pt.x - ISO_HW + i, py = pt.y - Math.floor(i / 2);
            bctx.fillStyle = '#475569'; bctx.fillRect(px, py - 48, 1, 26);
            if (i >= 7 && i <= ISO_HW - 7) {
              bctx.fillStyle = (i === 14) ? '#475569' : '#96e0ff';
              bctx.fillRect(px, py - 46, 1, 22);
              if (i >= 8 && i <= 11) { bctx.fillStyle = '#e0f7ff'; bctx.fillRect(px, py - 44, 1, 6); }
            }
          }
        }
      }
      for (let c = 0; c < grid; c++) {
        const pt = isoToPx(c, 0);
        for (let i = 0; i < ISO_HW; i++) {
          const px = pt.x + i, py = pt.y - ISO_HH + Math.floor(i / 2);
          bctx.fillStyle = (i === 0 || i === ISO_HW - 1) ? '#7c8ea3' : ((i % 7 === 0) ? '#c2b498' : wR);
          bctx.fillRect(px, py - wallH, 1, wallH);
          bctx.fillStyle = roofTrim; bctx.fillRect(px, py - wallH - 4, 1, 5);
          bctx.fillStyle = '#1e293b'; bctx.fillRect(px, py - wallH - 5, 1, 1);
        }
        if (c === 1) {
          // Factory wall safety banner (安全第一)
          for (let i = 4; i < ISO_HW - 4; i++) {
            const px = pt.x + i, py = pt.y - ISO_HH + Math.floor(i / 2);
            bctx.fillStyle = '#334155'; bctx.fillRect(px, py - 50, 1, 24);
            if (i >= 6 && i <= ISO_HW - 6) {
              bctx.fillStyle = '#ffffff'; bctx.fillRect(px, py - 48, 1, 20);
              if (i >= 11 && i <= 16) { bctx.fillStyle = '#16a34a'; bctx.fillRect(px, py - 42, 1, 8); }
            }
          }
        } else if (c % 2 === 1) {
          for (let i = 5; i < ISO_HW - 5; i++) {
            const px = pt.x + i, py = pt.y - ISO_HH + Math.floor(i / 2);
            bctx.fillStyle = '#475569'; bctx.fillRect(px, py - 48, 1, 26);
            if (i >= 7 && i <= ISO_HW - 7) {
              bctx.fillStyle = (i === 14) ? '#475569' : '#96e0ff';
              bctx.fillRect(px, py - 46, 1, 22);
            }
          }
        }
      }
      const topC = isoToPx(0, 0), leftC = isoToPx(0, grid - 1), rightC = isoToPx(grid - 1, 0);
      bctx.fillStyle = '#1e293b';
      bctx.fillRect(topC.x, topC.y - ISO_HH - wallH, 2, wallH);
      bctx.fillRect(leftC.x - ISO_HW, leftC.y - wallH, 2, wallH + 14);
      bctx.fillRect(rightC.x + ISO_HW - 1, rightC.y - wallH, 2, wallH + 14);

      // Ghost synergy preview (buy & move, with rotation!)
      let ghostType = null, ghostIgnoreId = null, ghostRot = 0, ghostSyns = [];
      if (buildMode && buildMode.mode !== 'floor') {
        ghostType = buildMode.mode === 'buy'
          ? buildMode.type
          : (G.placed.find(p => p.id === buildMode.placeId)?.type || 'cad');
        ghostIgnoreId = buildMode.mode === 'move' ? buildMode.placeId : null;
        ghostRot = buildMode.rot ? 1 : 0;
        if (buildMode.ghost) {
          const preview = sim.computeLayoutBonuses(G, { id: -1, type: ghostType, c: buildMode.ghost.c, r: buildMode.ghost.r, rot: ghostRot }, ghostIgnoreId);
          ghostSyns = preview.activeSynergies.filter(s => s.a.id === -1 || s.b.id === -1);
        }
      }

      // Floors
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          const pt = isoToPx(c, r);
          const fId = G.floorPaint[`${c},${r}`] || 'normal';
          const fl = sim.getFloorType(fId);
          let colA = (r + c) % 2 === 0 ? fl.a : fl.b;
          let colB = fl.b, line = fl.line;
          if (buildMode && buildMode.mode !== 'floor') {
            const occupied = G.placed.find(p => p.id !== ghostIgnoreId && sim.getFootprint(p.c, p.r, p.type, p.rot || 0).some(fc => fc.c === c && fc.r === r));
            if (!occupied) {
              const isGhost = buildMode.ghost
                ? sim.getFootprint(buildMode.ghost.c, buildMode.ghost.r, ghostType, ghostRot).some(fc => fc.c === c && fc.r === r)
                : false;
              colA = isGhost ? '#ffe066' : (Math.floor(animTime * 4) % 2 === 0 ? '#b7f5c4' : '#9be8ac');
              line = isGhost ? '#d97706' : '#2f9e44';
            }
          }
          drawPixelIsoDiamond(bctx, pt.x, pt.y, colA, colB, line, buildMode && buildMode.mode !== 'floor' ? 'normal' : fId);
        }
      }

      // Floor thickness slab
      for (let c = 0; c < grid; c++) {
        const pt = isoToPx(c, grid - 1);
        for (let i = 0; i < ISO_HW; i++) {
          const px = pt.x - ISO_HW + i, py = pt.y + Math.floor(i / 2);
          bctx.fillStyle = '#9c7e58'; bctx.fillRect(px, py + 1, 1, 11);
          bctx.fillStyle = '#382a1e'; bctx.fillRect(px, py + 12, 1, 2);
        }
      }
      for (let r = 0; r < grid; r++) {
        const pt = isoToPx(grid - 1, r);
        for (let i = 0; i < ISO_HW; i++) {
          const px = pt.x + i, py = pt.y + ISO_HH - Math.floor(i / 2);
          bctx.fillStyle = '#7d6242'; bctx.fillRect(px, py + 1, 1, 11);
          bctx.fillStyle = '#382a1e'; bctx.fillRect(px, py + 12, 1, 2);
        }
      }

      // Animation states
      if (pressAnim > 0) pressAnim = Math.max(0, pressAnim - dt * 3.2);
      const anyPhase = (ph) => (G.projects || []).some(p => p.type === 'main' && p.priority !== 'hold' && p.phase === ph);
      const activeDesign = anyPhase('design');
      const activeMachine = anyPhase('machining');
      const activeFinish = anyPhase('finishing');
      const activeStamping = (G.stampingRuns || []).length > 0;
      const activeTryout = anyPhase('tryout') || activeStamping;
      const pressBeat = Math.floor(animTime * 2.0) % 2 === 0;
      const strokeDown = pressAnim > 0.35 || (!paused && activeTryout && pressBeat);

      // Build topological render list
      const renderList = G.placed.map(item => {
        const sz = sim.getEffectiveSize(item.type, item.rot || 0);
        return {
          kind: 'fac',
          u0: item.c, v0: item.r, u1: item.c + sz.w, v1: item.r + sz.h,
          depth: (item.c + sz.w * 0.5) + (item.r + sz.h * 0.5),
          item, sz,
          isMovingSource: (buildMode?.mode === 'move' && buildMode.placeId === item.id)
        };
      });
      if (buildMode?.ghost && ghostType) {
        const gsz = sim.getEffectiveSize(ghostType, ghostRot);
        renderList.push({
          kind: 'ghost',
          u0: buildMode.ghost.c, v0: buildMode.ghost.r, u1: buildMode.ghost.c + gsz.w, v1: buildMode.ghost.r + gsz.h,
          depth: (buildMode.ghost.c + gsz.w * 0.5) + (buildMode.ghost.r + gsz.h * 0.5) + 0.05,
          c: buildMode.ghost.c, r: buildMode.ghost.r, rot: ghostRot, type: ghostType
        });
      }

      // Staff BFS aisle navigation & operator-station AI (prevents bottom-right corner stuck bug!)
      const occ = new Set();
      G.placed.forEach(pl => {
        sim.getFootprint(pl.c, pl.r, pl.type, pl.rot || 0).forEach(fc => occ.add(`${fc.c},${fc.r}`));
      });
      const isFreeTile = (tc, tr) => tc >= 0 && tc < grid && tr >= 0 && tr < grid && !occ.has(`${tc},${tr}`);
      const allFreeTiles = [];
      for (let rr = 0; rr < grid; rr++) {
        for (let cc = 0; cc < grid; cc++) {
          if (!occ.has(`${cc},${rr}`)) allFreeTiles.push({ c: cc, r: rr });
        }
      }
      const dirFromIsoDelta = (dc, dr) => {
        const dx = (dc - dr) * ISO_HW;
        const dy = (dc + dr) * ISO_HH;
        if (dx >= 0 && dy >= 0) return 'se';
        if (dx < 0 && dy >= 0) return 'sw';
        if (dx < 0 && dy < 0) return 'nw';
        return 'ne';
      };
      const bfsPaths = (sc, sr) => {
        const prev = new Map();
        const startKey = `${sc},${sr}`;
        if (!isFreeTile(sc, sr)) return prev;
        prev.set(startKey, null);
        const q = [{ c: sc, r: sr }];
        let head = 0;
        while (head < q.length) {
          const cur = q[head++];
          for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nc = cur.c + dc, nr = cur.r + dr;
            const nk = `${nc},${nr}`;
            if (!isFreeTile(nc, nr) || prev.has(nk)) continue;
            prev.set(nk, cur);
            q.push({ c: nc, r: nr });
          }
        }
        return prev;
      };
      const buildPath = (prev, gc, gr) => {
        const rev = [];
        let key = `${gc},${gr}`;
        if (!prev.has(key)) return [];
        let cur = { c: gc, r: gr };
        while (cur) {
          rev.push(cur);
          cur = prev.get(`${cur.c},${cur.r}`);
        }
        rev.reverse();
        return rev.length > 1 ? rev.slice(1) : [];
      };
      const getMachineStations = (pl) => {
        const sz = sim.getEffectiveSize(pl.type || 'cad', pl.rot || 0);
        const front = [], back = [];
        for (let cc = pl.c; cc < pl.c + sz.w; cc++) {
          if (isFreeTile(cc, pl.r + sz.h)) front.push({ c: cc, r: pl.r + sz.h, workDir: 'ne', offC: 0, offR: -0.14 });
          if (isFreeTile(cc, pl.r - 1)) back.push({ c: cc, r: pl.r - 1, workDir: 'sw', offC: 0, offR: 0.14 });
        }
        for (let rr = pl.r; rr < pl.r + sz.h; rr++) {
          if (isFreeTile(pl.c + sz.w, rr)) front.push({ c: pl.c + sz.w, r: rr, workDir: 'nw', offC: -0.14, offR: 0 });
          if (isFreeTile(pl.c - 1, rr)) back.push({ c: pl.c - 1, r: rr, workDir: 'se', offC: 0.14, offR: 0 });
        }
        return { front, back };
      };

      const maxEdge = Math.max(0.05, grid - 0.82);
      const minEdge = -0.18;

      G.staff.forEach((s, idx) => {
        if (s.fire > 0) s.fire = Math.max(0, s.fire - dt);
        if (s.bubbleT > 0) s.bubbleT = Math.max(0, s.bubbleT - dt);
        if (!Array.isArray(s.path)) s.path = [];
        if (typeof s.dir !== 'string' || !['sw', 'se', 'nw', 'ne'].includes(s.dir)) s.dir = 'se';
        if (typeof s.workT !== 'number' || !Number.isFinite(s.workT)) s.workT = 0;

        // Instant rescue from out-of-bounds or occupied machine tiles (fixes legacy saves too)
        if (allFreeTiles.length > 0) {
          const curTileC = Math.round(s.c), curTileR = Math.round(s.r);
          const outOfFloor = !Number.isFinite(s.c) || !Number.isFinite(s.r) || s.c < minEdge || s.c > maxEdge || s.r < minEdge || s.r > maxEdge;
          if (outOfFloor || !isFreeTile(curTileC, curTileR)) {
            let best = allFreeTiles[0], bestD = Infinity;
            const refC = Number.isFinite(s.c) ? s.c : 1, refR = Number.isFinite(s.r) ? s.r : 1;
            for (const ft of allFreeTiles) {
              const d = (ft.c - refC) * (ft.c - refC) + (ft.r - refR) * (ft.r - refR);
              if (d < bestD) { bestD = d; best = ft; }
            }
            s.c = best.c; s.r = best.r; s.tc = best.c; s.tr = best.r;
            s.path = []; s.workT = 0; s.stuckT = 0;
          }
        } else {
          // Extreme 100%-full fallback: keep strictly inside floor bounds without trapping at (grid-0.35, grid-0.35)
          s.c = Math.max(0, Math.min(grid - 0.85, Number.isFinite(s.c) ? s.c : 0));
          s.r = Math.max(0, Math.min(grid - 0.85, Number.isFinite(s.r) ? s.r : 0));
          s.tc = s.c; s.tr = s.r;
          s.path = [];
        }

        let isWorking = false;
        if (s.workT > 0) {
          isWorking = true;
          if (s.workDir) s.dir = s.workDir;
          if (!paused) s.workT = Math.max(0, s.workT - dt);
        } else if (s.path.length > 0 && !paused) {
          const wp = s.path[0];
          const dc = wp.c - s.c, dr = wp.r - s.r;
          const dist = Math.hypot(dc, dr);
          const spMove = 0.92 * dt * (G.speed > 1 ? 1.45 : 1);
          if (dist <= spMove + 0.04) {
            s.c = Math.max(minEdge, Math.min(maxEdge, wp.c));
            s.r = Math.max(minEdge, Math.min(maxEdge, wp.r));
            s.path.shift();
            s.stuckT = 0;
            if (s.path.length === 0) {
              s.tc = s.c; s.tr = s.r;
              s.dir = s.workDir || s.dir;
              s.workT = 2.2 + (idx % 3) * 0.7 + Math.random() * 1.4;
              isWorking = true;
            }
          } else {
            const nx = s.c + (dc / dist) * spMove;
            const ny = s.r + (dr / dist) * spMove;
            s.dir = dirFromIsoDelta(dc, dr);
            const moved = Math.hypot(nx - s.c, ny - s.r);
            s.c = Math.max(minEdge, Math.min(maxEdge, nx));
            s.r = Math.max(minEdge, Math.min(maxEdge, ny));
            // Watchdog: abort stalled path and repick
            if (typeof s.lastProgC !== 'number') { s.lastProgC = s.c; s.lastProgR = s.r; s.stuckT = 0; }
            s.stuckT = (s.stuckT || 0) + dt;
            if (moved < 0.001 || s.stuckT > 0.95) {
              if (Math.hypot(s.c - s.lastProgC, s.r - s.lastProgR) < 0.06) {
                s.path = []; s.workT = 0;
              }
              s.lastProgC = s.c; s.lastProgR = s.r; s.stuckT = 0;
            }
          }
        } else if (allFreeTiles.length > 0 && !paused) {
          // Pick a new reachable operator station using BFS
          const curC = Math.max(0, Math.min(grid - 1, Math.round(s.c)));
          const curR = Math.max(0, Math.min(grid - 1, Math.round(s.r)));
          const prev = bfsPaths(curC, curR);

          let pool = G.placed;
          if (s.energy < 40) {
            const rest = G.placed.filter(pl => pl.type === 'vending' || pl.type === 'plant');
            if (rest.length) pool = rest;
          } else {
            const myProj = (G.projects || []).find(p => (p.assignedStaffIds || []).includes(s.id) && p.type === 'main' && p.priority !== 'hold')
              || (G.projects || []).find(p => p.type === 'main' && p.priority !== 'hold');
            if (myProj) {
              const matching = G.placed.filter(pl => {
                const f = sim.getFacility(pl.type);
                return f.phase === myProj.phase || (f.capMap && f.capMap[myProj.phase]);
              });
              if (matching.length && Math.random() < 0.8) pool = matching;
            }
          }

          const frontSpots = [], backSpots = [];
          const shuffled = pool.slice().sort(() => Math.random() - 0.5);
          for (const pl of shuffled) {
            const st = getMachineStations(pl);
            st.front.forEach(pt => { if (prev.has(`${pt.c},${pt.r}`)) frontSpots.push(pt); });
            st.back.forEach(pt => { if (prev.has(`${pt.c},${pt.r}`)) backSpots.push(pt); });
          }

          const spread = ((idx % 3) - 1) * 0.11;
          const chooseList = frontSpots.length ? frontSpots : backSpots;
          let target = null;
          if (chooseList.length) {
            // Avoid clustering on exact same tile if alternatives exist
            const alt = chooseList.filter(pt => !(pt.c === curC && pt.r === curR));
            const src = (alt.length && Math.random() < 0.82) ? alt : chooseList;
            target = src[Math.floor(Math.random() * src.length)];
          } else {
            const reachable = allFreeTiles.filter(ft => prev.has(`${ft.c},${ft.r}`) && !(ft.c === curC && ft.r === curR));
            if (reachable.length) {
              const rf = reachable[Math.floor(Math.random() * reachable.length)];
              target = { c: rf.c, r: rf.r, workDir: 'se', offC: 0, offR: 0 };
            }
          }

          if (target) {
            const pth = buildPath(prev, target.c, target.r);
            const latC = target.offR !== 0 ? spread : 0;
            const latR = target.offC !== 0 ? spread : 0;
            const fc = Math.max(minEdge, Math.min(maxEdge, Math.max(target.c - 0.2, Math.min(target.c + 0.2, target.c + target.offC + latC))));
            const fr = Math.max(minEdge, Math.min(maxEdge, Math.max(target.r - 0.2, Math.min(target.r + 0.2, target.r + target.offR + latR))));
            if (pth.length > 0) {
              pth[pth.length - 1] = { c: fc, r: fr };
              s.path = pth;
              s.tc = fc; s.tr = fr;
              s.workDir = target.workDir;
            } else {
              // Already at target tile: step gently onto operator side and work
              s.path = [{ c: fc, r: fr }];
              s.tc = fc; s.tr = fr;
              s.workDir = target.workDir;
            }
            s.stuckT = 0;
          } else {
            s.workT = 1.6;
          }
        }

        const su = s.c + 0.5, sv = s.r + 0.5;
        renderList.push({
          kind: 'staff',
          u0: su - 0.14, v0: sv - 0.14, u1: su + 0.14, v1: sv + 0.14,
          depth: su + sv,
          s, idx, isWorking
        });
      });

      const ordered = topoSortIso(renderList);
      ordered.forEach(entry => {
        if (entry.kind === 'fac') {
          const it = entry.item, f = sim.getFacility(it.type);
          const isPress = ['press', 'servo', 'tandem_press', 'spotting_press', 'giga_cast'].includes(it.type);
          const isMach = ['mc', 'mc5', 'gantry_mc', 'wire', 'smart_line', 'weld'].includes(it.type);
          const frame = isPress
            ? (strokeDown ? 1 : 0)
            : (isMach && !paused && (activeMachine || activeFinish) && Math.floor(animTime * 4 + it.id) % 2 === 0 ? 1 : 0);

          const facCv = getFacilityCanvas(f.sprKey || it.type, it.rot || 0, frame);
          const back = isoBackCorner(it.c, it.r);
          const dx = back.x - facCv.anchorX;
          const dy = back.y - facCv.anchorY;
          if (facCv.canvas) {
            bctx.save();
            if (entry.isMovingSource) bctx.globalAlpha = 0.32;
            bctx.drawImage(facCv.canvas, dx, dy);
            bctx.restore();
          }

          // Dynamic signal glow overlay
          if (['cad', 'cae_soft', 'mc', 'mc5', 'wire', 'cmm', 'heat_furnace', 'press', 'servo', 'spotting_press', 'gantry_mc', 'tandem_press', 'smart_line', 'giga_cast'].includes(it.type)) {
            const on = Math.floor(animTime * 3 + it.id) % 2 === 0;
            const lampCol = activeTryout && isPress ? (on ? '#ef4444' : '#7f1d1d')
              : ((activeDesign || activeMachine || activeFinish) ? (on ? '#4ade80' : '#14532d') : '#fde047');
            bctx.fillStyle = lampCol;
            bctx.fillRect(dx + facCv.lampX - 1, dy + facCv.lampY, 2, 2);
          }

          // Machine Level star badge (Lv3-4 silver, Lv5 gold) & condition warning
          const lv = it.lv || 1;
          if (lv >= 3) {
            bctx.fillStyle = '#0f172a';
            bctx.fillRect(dx + facCv.lampX - 10, dy + facCv.lampY - 2, 7, 7);
            bctx.fillStyle = lv >= 5 ? '#facc15' : '#e2e8f0';
            bctx.fillRect(dx + facCv.lampX - 8, dy + facCv.lampY, 3, 3);
          }
          if ((it.cond ?? 100) < 45 && Math.floor(animTime * 3) % 2 === 0) {
            bctx.fillStyle = '#dc2626';
            bctx.fillRect(dx + facCv.lampX + 4, dy + facCv.lampY - 2, 7, 7);
            bctx.fillStyle = '#ffffff';
            bctx.fillRect(dx + facCv.lampX + 7, dy + facCv.lampY - 1, 1, 3);
            bctx.fillRect(dx + facCv.lampX + 7, dy + facCv.lampY + 3, 1, 1);
          }
          if ((it.addons || []).length > 0) {
            for (let ai = 0; ai < Math.min(2, it.addons.length); ai++) {
              bctx.fillStyle = '#0ea5e9';
              bctx.fillRect(dx + facCv.lampX - 6 + ai * 4, dy + facCv.lampY + 6, 3, 3);
            }
          }

          // Sparks & press impact effects
          const cx = it.c + (entry.sz.w - 1) * 0.5;
          const cy = it.r + (entry.sz.h - 1) * 0.5;
          if (isPress && !paused && activeTryout) {
            const beat = Math.floor(animTime * 1.4 + it.id * 0.3);
            if (strokeDown && beat !== lastPressBeat) {
              lastPressBeat = beat;
              addSparks(cx, cy, 5, '#e2e8f0');
              addSparks(cx + 0.15, cy + 0.1, 3, '#fbbf24');
              if (!modalOpen && Math.random() < 0.35) SFX.press();
              triggerShake(1.3);
            }
          }
          if (['mc', 'mc5', 'gantry_mc'].includes(it.type) && !paused && activeMachine) {
            if (Math.random() < 0.25) addSparks(cx, cy, 2, Math.random() < 0.6 ? '#ffe033' : '#fb923c');
            if (!modalOpen && Math.random() < 0.02) SFX.spark();
          }
          if (it.type === 'polish' && !paused && activeFinish && Math.random() < 0.12) {
            addSparks(cx, cy - 0.1, 2, '#f8fafc');
          }
          if (it.type === 'weld' && !paused && (activeFinish || activeTryout) && Math.random() < 0.14) {
            addSparks(it.c, it.r, 3, Math.random() < 0.5 ? '#e0f2fe' : '#38bdf8');
            if (!modalOpen && Math.random() < 0.05) SFX.weld();
          }
        } else if (entry.kind === 'ghost') {
          const f = sim.getFacility(entry.type);
          const facCv = getFacilityCanvas(f.sprKey || entry.type, entry.rot || 0, 0);
          const back = isoBackCorner(entry.c, entry.r);
          if (facCv.canvas) {
            bctx.save();
            bctx.globalAlpha = 0.72;
            bctx.drawImage(facCv.canvas, back.x - facCv.anchorX, back.y - facCv.anchorY);
            bctx.restore();
          }
        } else {
          const s = entry.s, pt = isoToPx(s.c, s.r);
          const isWorking = !!entry.isWorking;
          const pose = paused
            ? (isWorking ? 'work0' : 'walk0')
            : (isWorking ? `work${Math.floor(animTime * 4 + entry.idx) % 2}` : `walk${Math.floor(animTime * 7 + entry.idx) % 4}`);
          if (s.fire > 0) drawSprite(bctx, sp.SPR_FIRE, sp.PAL_FIRE, pt.x, pt.y + 4, 1.5);
          // Soft rounded isometric contact shadow
          bctx.fillStyle = 'rgba(20,15,10,0.22)';
          bctx.fillRect(pt.x - 7, pt.y + 1, 14, 4);
          bctx.fillStyle = 'rgba(20,15,10,0.34)';
          bctx.fillRect(pt.x - 5, pt.y + 2, 10, 2);
          const wcv = sp.getWorkerCanvas({
            name: s.name,
            job: s.job,
            hat: s.hat || '#f8fafc',
            color: s.color || '#2f74d0',
            glass: s.glass || '#1e293b',
            certLv: s.certLv || 0,
            dir: s.dir || 'se',
            pose
          });
          if (wcv.canvas) {
            bctx.drawImage(wcv.canvas, pt.x - wcv.anchorX, pt.y + 3 - wcv.anchorY);
          }
          if (isWorking && !paused && Math.floor(animTime * 6 + entry.idx) % 2 === 0) {
            const ox = (s.dir === 'sw' || s.dir === 'nw') ? -7 : 7;
            if (s.job === 'polish') {
              bctx.fillStyle = '#fef08a'; bctx.fillRect(pt.x + ox, pt.y - 10, 2, 2);
            } else if (s.job === 'cad' || s.job === 'cae') {
              bctx.fillStyle = '#38bdf8'; bctx.fillRect(pt.x + ox, pt.y - 11, 2, 2);
            }
          }
          if (s.energy < 40) {
            const bob = paused ? 0 : (Math.floor(animTime * 4 + entry.idx) % 2);
            bctx.fillStyle = '#38bdf8'; bctx.fillRect(pt.x + 8, pt.y - 20 + bob, 2, 4);
          }
        }
      });

      drawParkingSign(bctx, grid);
      const shipment = advanceShipment(modalOpen && shipmentTime === 0 ? 0 : dt, grid);
      if (shipment) drawShippingTruck(bctx, shipment);
      drawOverheadCrane(bctx, grid, G, shipment);
      drawKairoForegroundWorld(bctx, grid, horizonY);

      for (let i = sparks.length - 1; i >= 0; i--) {
        const sk = sparks[i]; sk.dx += sk.vx; sk.dy += sk.vy; sk.vy += 0.18; sk.life -= dt * 2.2;
        if (sk.life <= 0) { sparks.splice(i, 1); continue; }
        const pt = isoToPx(sk.c, sk.r);
        bctx.fillStyle = sk.color || '#ffe033';
        bctx.fillRect(Math.round(pt.x + sk.dx), Math.round(pt.y - 18 + sk.dy), 3, 3);
      }

      // Full-bleed blit buffer to display canvas (no void exposure on pan/zoom)
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#62bd4e'; ctx.fillRect(0, 0, W, H);
      let sx = 0, sy = 0;
      if (shakeMag > 0.08) {
        sx = Math.round((Math.random() - 0.5) * 2 * shakeMag);
        sy = Math.round((Math.random() - 0.5) * 2 * shakeMag);
        shakeMag = Math.max(0, shakeMag - dt * 14);
      } else shakeMag = 0;
      ctx.drawImage(buf, 0, 0, BW, BH, sx, sy, W, H);

      const toDisp = (c, r) => {
        const pt = isoToPx(c, r);
        return { x: (pt.x / BW) * W, y: (pt.y / BH) * H };
      };

      // Synergy lines during ghost buy/move preview
      if (ghostSyns.length && buildMode?.ghost) {
        const gsz = sim.getEffectiveSize(ghostType, ghostRot);
        const gPt = toDisp(buildMode.ghost.c + (gsz.w - 1) * 0.5, buildMode.ghost.r + (gsz.h - 1) * 0.5);
        ctx.strokeStyle = '#ff922b'; ctx.lineWidth = 3; ctx.setLineDash([5, 4]);
        ghostSyns.forEach(s => {
          const other = s.a.id === -1 ? s.b : s.a;
          const osz = sim.getEffectiveSize(other.type, other.rot || 0);
          const oPt = toDisp(other.c + (osz.w - 1) * 0.5, other.r + (osz.h - 1) * 0.5);
          ctx.beginPath(); ctx.moveTo(gPt.x, gPt.y - 10); ctx.lineTo(oPt.x, oPt.y - 10); ctx.stroke();
        });
        ctx.setLineDash([]);
      }

      // Speech bubbles & popups
      G.staff.forEach(s => {
        if (s.bubbleT > 0 && s.bubble) {
          const pt = toDisp(s.c, s.r);
          drawPixelSpeech(pt.x, pt.y - 20 * (H / BH), s.bubble);
        }
      });
      ctx.font = 'bold 13.5px "BIZ UDPGothic", "Hiragino Kaku Gothic ProN", "Hiragino Sans", sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      for (let i = popups.length - 1; i >= 0; i--) {
        const pp = popups[i]; pp.dy -= dt * 32; pp.life -= dt * 0.95;
        if (pp.life <= 0) { popups.splice(i, 1); continue; }
        const pt = toDisp(pp.c, pp.r);
        const px = Math.round(pt.x), py = Math.round(pt.y - 16 + pp.dy);
        ctx.globalAlpha = Math.min(1, pp.life * 1.4);
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#ffffff'; ctx.strokeText(pp.text, px, py);
        ctx.fillStyle = pp.color; ctx.fillText(pp.text, px, py);
      }
      ctx.globalAlpha = 1;
    }

    let pxFrameAcc = 0;
    function renderModalPixelScenes(dt) {
      pxFrameAcc += dt;
      if (pxFrameAcc < 0.08) return;
      pxFrameAcc = 0;
      const G = getState();
      const t = animTime;
      const beat = Math.floor(t * 5);

      ['sec-live', 'sec-mini'].forEach((id, si) => {
        const cv = document.getElementById(id);
        if (!cv) return;
        const c = cv.getContext('2d');
        sp.drawCharacterPortrait(c, cv.width, cv.height, {
          kind: 'sec',
          mood: (G.projects || []).length > 0 ? 'happy' : 'walk',
          beat: Math.floor(t * 2.5 + si)
        });
        if ((G.projects || []).length > 0 && Math.floor(t * 4) % 3 === 0) {
          c.fillStyle = '#fde047'; c.fillRect(cv.width - 5, 2, 2, 2);
        }
      });

      if (!isModalOpen()) return;
      document.querySelectorAll('#modal-card canvas.px-actor').forEach((cv, idx) => {
        const c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        const w = cv.width, h = cv.height;
        const kind = cv.dataset.kind;
        const mood = cv.dataset.mood || 'walk';

        if (kind === 'sales' || kind === 'client' || kind === 'sec' || kind === 'auditor' || kind === 'staff') {
          sp.drawCharacterPortrait(c, w, h, {
            kind,
            mood,
            beat: beat + idx,
            name: cv.dataset.name || '',
            job: cv.dataset.job || 'cad',
            cert: cv.dataset.cert || 0,
            hat: cv.dataset.hat || '#f8fafc',
            col: cv.dataset.col || '#2f74d0',
            gl: cv.dataset.gl || '#1e293b'
          });
        } else if (kind === 'award_stage') {
          c.clearRect(0, 0, w, h);
          const won = cv.dataset.win === '1';
          c.fillStyle = '#1e3a8a'; c.fillRect(0, 0, w, h);
          c.fillStyle = '#312e81'; c.fillRect(0, 28, w, 12);
          c.fillStyle = '#f5b324'; c.fillRect(0, 28, w, 1);
          const sp1 = Math.round(44 + Math.sin(t * 2.4) * 28);
          const sp2 = Math.round(116 + Math.cos(t * 2.1) * 28);
          c.fillStyle = 'rgba(254,240,138,0.16)';
          c.beginPath(); c.moveTo(26, 0); c.lineTo(sp1 - 15, 30); c.lineTo(sp1 + 15, 30); c.fill();
          c.beginPath(); c.moveTo(134, 0); c.lineTo(sp2 - 15, 30); c.lineTo(sp2 + 15, 30); c.fill();
          c.fillStyle = '#92400e'; c.fillRect(72, 24, 16, 8);
          c.fillStyle = '#f5b324'; c.fillRect(76, 14, 8, 6);
          c.fillStyle = '#fef08a'; c.fillRect(77, 15, 2, 4);
          c.fillStyle = '#d97706'; c.fillRect(79, 20, 2, 3); c.fillRect(75, 22, 10, 2);
          const cast = G.staff.slice(0, 4);
          const xs = [26, 50, 110, 134];
          cast.forEach((st, ci) => {
            const jump = won ? ((beat + ci) % 2 === 0 ? 3 : 0) : ((beat + ci) % 4 === 0 ? 1 : 0);
            const wcv = sp.getWorkerCanvas({
              name: st.name,
              job: st.job,
              hat: st.hat || '#f8fafc',
              color: st.color || '#2f74d0',
              glass: st.glass || '#1e293b',
              certLv: st.certLv || 0,
              dir: ci < 2 ? 'se' : 'sw',
              pose: won ? ((beat + ci) % 2 === 0 ? 'work1' : 'walk1') : ((beat + ci) % 2 === 0 ? 'walk0' : 'walk2')
            });
            if (wcv.canvas) c.drawImage(wcv.canvas, xs[ci] - wcv.anchorX, 35 - jump - wcv.anchorY);
          });
          const confCols = ['#fde047', '#f472b6', '#38bdf8', '#4ade80', '#ffffff'];
          for (let k = 0; k < (won ? 22 : 10); k++) {
            const cx = (k * 23 + Math.floor(t * 18 * (k % 2 ? 1 : -1)) + 320) % w;
            const cy = (k * 13 + Math.floor(t * (16 + (k % 3) * 5))) % (h - 2);
            c.fillStyle = confCols[k % confCols.length]; c.fillRect(cx, cy, 2, 2);
          }
        }
      });
    }

    return {
      resizeCanvas, resetCamera, zoomBy,
      renderFactory, renderModalPixelScenes,
      addPopup, addSparks, triggerShake, triggerPressAnim, triggerTruckShipment
    };
  }

  KG.render = { createRenderer };
})();