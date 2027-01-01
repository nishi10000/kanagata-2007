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
    let truckState = 'parked', truckT = 0;

    function getDefaultZoom(grid) {
      if (grid <= 4) return 1.06;
      if (grid <= 6) return 1.02;
      if (grid <= 8) return 1.0;
      return 1.0;
    }

    function resetCamera() {
      const G = getState();
      cam.zoom = getDefaultZoom(sim.getFactory(G).grid);
      cam.panX = 0;
      cam.panY = 0;
    }

    function zoomBy(delta) {
      cam.zoom = Math.max(0.7, Math.min(2.6, cam.zoom + delta));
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
      truckState = 'loading'; truckT = 0; SFX.horn();
    }

    function calcBufWidth(grid) {
      return Math.max(312, grid * (ISO_HW * 2) + 88);
    }

    function resizeCanvas() {
      const wrap = document.getElementById('stage-wrap');
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      W = Math.max(240, Math.floor(rect.width));
      H = Math.max(200, Math.floor(rect.height));
      canvas.width = W; canvas.height = H; ctx.imageSmoothingEnabled = false;
      const grid = sim.getFactory(getState()).grid;
      BW = calcBufWidth(grid);
      BH = Math.max(250, Math.round(BW * (H / W)));
      buf.width = BW; buf.height = BH; bctx.imageSmoothingEnabled = false;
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
      const dw = W * cam.zoom, dh = H * cam.zoom;
      const dx = (W - dw) / 2 + cam.panX, dy = (H - dh) / 2 + cam.panY;
      return { dx, dy, dw, dh };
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
          cam.panX = Math.max(-280, Math.min(280, cam.panX + mvx));
          cam.panY = Math.max(-280, Math.min(280, cam.panY + mvy));
        }
      } else if (pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (lastPinch > 0) cam.zoom = Math.max(0.7, Math.min(2.6, cam.zoom * (d / lastPinch)));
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

    function drawIsoLamp(c, x, y) {
      c.fillStyle = '#334155'; c.fillRect(x - 1, y - 28, 3, 28);
      c.fillStyle = '#475569'; c.fillRect(x - 1, y - 28, 9, 3);
      c.fillStyle = 'rgba(254,240,138,0.25)'; c.fillRect(x + 1, y - 25, 11, 8);
      c.fillStyle = '#fef08a'; c.fillRect(x + 4, y - 25, 5, 3);
    }

    function drawIsoCar(c, cc, rr, bodyCol, roofCol) {
      fillIsoPoly(c, [
        isoToPx(cc - 0.55, rr - 0.22), isoToPx(cc + 0.55, rr - 0.22),
        isoToPx(cc + 0.55, rr + 0.22), isoToPx(cc - 0.55, rr + 0.22)
      ], 'rgba(15,23,42,0.32)');
      const bTop = [
        isoToPx(cc - 0.5, rr - 0.2), isoToPx(cc + 0.5, rr - 0.2),
        isoToPx(cc + 0.5, rr + 0.2), isoToPx(cc - 0.5, rr + 0.2)
      ].map(p => ({ x: p.x, y: p.y - 11 }));
      const bSide = [isoToPx(cc - 0.5, rr + 0.2), isoToPx(cc + 0.5, rr + 0.2)];
      const bFront = [isoToPx(cc + 0.5, rr - 0.2), isoToPx(cc + 0.5, rr + 0.2)];
      fillIsoPoly(c, [bTop[3], bTop[2], bSide[1], bSide[0]], bodyCol, '#1e293b');
      fillIsoPoly(c, [bTop[1], bTop[2], bFront[1], bFront[0]], bodyCol, '#1e293b');
      fillIsoPoly(c, bTop, roofCol, '#1e293b');
      const wA = isoToPx(cc + 0.25, rr - 0.14), wB = isoToPx(cc + 0.25, rr + 0.14);
      c.fillStyle = '#bae6fd';
      c.fillRect(Math.round((wA.x + wB.x) / 2) - 4, Math.round((wA.y + wB.y) / 2) - 10, 8, 4);
      [isoToPx(cc - 0.28, rr + 0.2), isoToPx(cc + 0.28, rr + 0.2)].forEach(wp => {
        c.fillStyle = '#0f172a'; c.fillRect(Math.round(wp.x) - 2, Math.round(wp.y) - 2, 5, 5);
      });
    }

    function drawKairoWorldBackground(c, grid) {
      const skyH = Math.round(BH * 0.16);
      c.fillStyle = '#6dbcf7'; c.fillRect(0, 0, BW, Math.round(skyH * 0.55));
      c.fillStyle = '#9bd6ff'; c.fillRect(0, Math.round(skyH * 0.55), BW, skyH);
      c.fillStyle = '#ffffff';
      const cOff = (animTime * 6) % (BW + 120);
      [[110, 14, 42, 6], [118, 9, 22, 5], [260, 20, 38, 6], [270, 15, 16, 5]].forEach(([x, y, w, h]) => {
        const cx = Math.floor((x + cOff) % (BW + 120)) - 60;
        c.fillRect(cx, y, w, h);
      });
      // Distant city skyline
      c.fillStyle = '#7db9e8';
      for (let bx = 8; bx < BW; bx += 34) {
        const bh = 12 + ((bx * 7) % 16);
        c.fillRect(bx, skyH - bh + 2, 22, bh);
      }
      // Distant green ridge
      c.fillStyle = '#4aa642'; c.fillRect(0, skyH, BW, 8);
      for (let hx = 0; hx < BW; hx += 56) c.fillRect(hx + 6, skyH - 4, 38, 5);

      // Checkerboard pixel grass
      c.fillStyle = '#62bd4e'; c.fillRect(0, skyH + 6, BW, BH - skyH);
      for (let gy = skyH + 6; gy < BH; gy += 10) {
        for (let gx = 0; gx < BW; gx += 20) {
          if (((gx / 20 + gy / 10) | 0) % 2 === 0) {
            c.fillStyle = '#5ab347'; c.fillRect(gx, gy, 10, 5);
          }
        }
      }

      const rRoadStart = -16, rRoadEnd = grid + 16;
      const cMainRoad = grid + 0.85;
      const rCrossRoad = grid + 0.85;

      // Sidewalks
      fillIsoPoly(c, [
        isoToPx(cMainRoad - 1.05, rRoadStart), isoToPx(cMainRoad + 1.05, rRoadStart),
        isoToPx(cMainRoad + 1.05, rRoadEnd), isoToPx(cMainRoad - 1.05, rRoadEnd)
      ], '#d5dce3');
      fillIsoPoly(c, [
        isoToPx(rRoadStart, rCrossRoad - 1.05), isoToPx(rRoadEnd, rCrossRoad - 1.05),
        isoToPx(rRoadEnd, rCrossRoad + 1.05), isoToPx(rRoadStart, rCrossRoad + 1.05)
      ], '#d5dce3');

      // Asphalt
      fillIsoPoly(c, [
        isoToPx(cMainRoad - 0.72, rRoadStart), isoToPx(cMainRoad + 0.72, rRoadStart),
        isoToPx(cMainRoad + 0.72, rRoadEnd), isoToPx(cMainRoad - 0.72, rRoadEnd)
      ], '#4a5568');
      fillIsoPoly(c, [
        isoToPx(rRoadStart, rCrossRoad - 0.72), isoToPx(rRoadEnd, rCrossRoad - 0.72),
        isoToPx(rRoadEnd, rCrossRoad + 0.72), isoToPx(rRoadStart, rCrossRoad + 0.72)
      ], '#4a5568');

      // Center lane dashes
      for (let r = -14; r <= grid + 14; r += 1.0) {
        if (Math.abs(r - rCrossRoad) < 1.0) continue;
        fillIsoPoly(c, [
          isoToPx(cMainRoad - 0.05, r), isoToPx(cMainRoad + 0.05, r),
          isoToPx(cMainRoad + 0.05, r + 0.45), isoToPx(cMainRoad - 0.05, r + 0.45)
        ], '#f1f5f9');
      }
      for (let cc = -14; cc <= grid + 14; cc += 1.0) {
        if (Math.abs(cc - cMainRoad) < 1.0) continue;
        fillIsoPoly(c, [
          isoToPx(cc, rCrossRoad - 0.05), isoToPx(cc + 0.45, rCrossRoad - 0.05),
          isoToPx(cc + 0.45, rCrossRoad + 0.05), isoToPx(cc, rCrossRoad + 0.05)
        ], '#f1f5f9');
      }

      // Loading apron linking factory gate to road
      fillIsoPoly(c, [
        isoToPx(grid - 0.5, 0.8), isoToPx(cMainRoad - 0.72, 0.8),
        isoToPx(cMainRoad - 0.72, 2.8), isoToPx(grid - 0.5, 2.8)
      ], '#cbd5e1', '#64748b');
      fillIsoPoly(c, [
        isoToPx(grid - 0.45, 0.9), isoToPx(cMainRoad - 0.78, 0.9),
        isoToPx(cMainRoad - 0.78, 1.04), isoToPx(grid - 0.45, 1.04)
      ], '#eab308');
      fillIsoPoly(c, [
        isoToPx(grid - 0.45, 2.56), isoToPx(cMainRoad - 0.78, 2.56),
        isoToPx(cMainRoad - 0.78, 2.7), isoToPx(grid - 0.45, 2.7)
      ], '#eab308');

      // Trees & lamps
      const treeCoords = [
        [-1.3, 0.2], [-1.3, 2.6], [-1.3, 5.2], [0.5, -1.4], [2.9, -1.4], [5.4, -1.4],
        [cMainRoad + 1.45, -0.6], [cMainRoad + 1.45, 2.1], [cMainRoad + 1.7, 5.1],
        [0.4, rCrossRoad + 1.45], [3.1, rCrossRoad + 1.45]
      ];
      treeCoords.forEach(([tc, tr], i) => {
        const pt = isoToPx(tc, tr);
        if (pt.x > 8 && pt.x < BW - 8 && pt.y > skyH + 14 && pt.y < BH - 4) drawIsoTree(c, pt.x, pt.y, i * 1.7);
      });
      [[cMainRoad + 1.12, 0.5], [cMainRoad + 1.12, 3.6]].forEach(([lc, lr]) => {
        const pt = isoToPx(lc, lr);
        if (pt.x > 8 && pt.x < BW - 8 && pt.y > skyH + 10 && pt.y < BH - 4) drawIsoLamp(c, pt.x, pt.y);
      });

      // Moving cars on road
      const car1 = -5.5 + ((animTime * 1.1) % (grid + 11));
      const car2 = grid + 5.5 - (((animTime * 0.85) + 4) % (grid + 11));
      drawIsoCar(c, car1, rCrossRoad + 0.32, '#ef4444', '#fca5a5');
      drawIsoCar(c, car2, rCrossRoad - 0.32, '#f59e0b', '#fde68a');
    }

    function drawOverheadCrane(c, grid, G) {
      const pBack0 = isoToPx(-0.4, -0.4);
      const pBack1 = isoToPx(-0.4, grid - 0.6);
      const pFront0 = isoToPx(grid - 0.6, -0.4);
      const h = grid >= 8 ? 92 : 76;
      c.fillStyle = '#334155';
      c.fillRect(pBack0.x - 2, pBack0.y - h, 4, h);
      c.fillRect(pBack1.x - 2, pBack1.y - h, 4, h);
      c.fillRect(pFront0.x - 2, pFront0.y - h, 4, h);

      c.strokeStyle = '#eab308'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(pBack0.x, pBack0.y - h); c.lineTo(pBack1.x, pBack1.y - h); c.stroke();

      const craneR = -0.1 + cranePos * (grid - 0.9);
      const gA = isoToPx(-0.35, craneR);
      const gB = isoToPx(grid - 0.65, craneR);
      c.strokeStyle = '#1e293b'; c.lineWidth = 6;
      c.beginPath(); c.moveTo(gA.x, gA.y - h); c.lineTo(gB.x, gB.y - h); c.stroke();
      c.strokeStyle = '#facc15'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(gA.x, gA.y - h); c.lineTo(gB.x, gB.y - h); c.stroke();

      const tc = 0.8 + (Math.sin(animTime * 0.9) * 0.5 + 0.5) * Math.max(1.2, grid - 2.0);
      const tPt = isoToPx(tc, craneR);
      const tx = Math.round(tPt.x), ty = Math.round(tPt.y - h);
      const liftingDie = (G.projects || []).some(p => p.type === 'main' && p.priority !== 'hold' && (p.phase === 'machining' || p.phase === 'tryout')) || truckState === 'loading';
      const cableLen = liftingDie ? Math.round(24 + Math.sin(animTime * 2.2) * 5) : 14;

      c.fillStyle = '#1e293b'; c.fillRect(tx - 6, ty - 4, 12, 9);
      const blink = Math.floor(animTime * 5) % 2 === 0;
      c.fillStyle = liftingDie && blink ? '#fde047' : '#dc2626'; c.fillRect(tx - 3, ty - 1, 6, 3);
      c.fillStyle = '#475569'; c.fillRect(tx, ty + 5, 2, cableLen);
      const hy = ty + 5 + cableLen;
      c.fillStyle = '#eab308'; c.fillRect(tx - 4, hy, 9, 3);
      if (liftingDie) {
        c.fillStyle = '#f59e0b';
        c.fillRect(tx - 6, hy + 3, 2, 5); c.fillRect(tx + 5, hy + 3, 2, 5);
        c.fillStyle = '#1f2937'; c.fillRect(tx - 10, hy + 8, 21, 11);
        c.fillStyle = '#94a3b8'; c.fillRect(tx - 8, hy + 9, 17, 3);
        c.fillStyle = '#64748b'; c.fillRect(tx - 8, hy + 12, 17, 5);
      }
    }

    function drawShippingTruck(c, grid, dt) {
      if (truckState === 'loading') {
        truckT += dt;
        if (truckT > 1.8) { truckState = 'leaving'; truckT = 0; SFX.horn(); }
      } else if (truckState === 'leaving') {
        truckT += dt;
        if (truckT > 3.2) { truckState = 'arriving'; truckT = 0; }
      } else if (truckState === 'arriving') {
        truckT += dt;
        if (truckT > 2.6) { truckState = 'parked'; truckT = 0; }
      }
      const cRoad = grid + 0.85;
      let rPos = 1.8, hasDie = false;
      if (truckState === 'loading') { rPos = 1.8; hasDie = truckT > 0.6; }
      else if (truckState === 'leaving') { rPos = 1.8 + truckT * 2.8; hasDie = true; }
      else if (truckState === 'arriving') { rPos = -4.2 + (truckT / 2.6) * 6.0; hasDie = false; }

      const pt = isoToPx(cRoad, rPos);
      const tx = Math.round(pt.x), ty = Math.round(pt.y);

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

      if (hasDie) {
        const dTop = [
          isoToPx(cRoad - 0.2, rPos - 0.52), isoToPx(cRoad + 0.2, rPos - 0.52),
          isoToPx(cRoad + 0.2, rPos + 0.08), isoToPx(cRoad - 0.2, rPos + 0.08)
        ].map(p => ({ x: p.x, y: p.y - 14 }));
        const dBotR = [isoToPx(cRoad + 0.2, rPos - 0.52), isoToPx(cRoad + 0.2, rPos + 0.08)];
        fillIsoPoly(c, [dTop[1], dTop[2], dBotR[1], dBotR[0]], '#475569', '#1e293b');
        const dBotF = [isoToPx(cRoad - 0.2, rPos + 0.08), isoToPx(cRoad + 0.2, rPos + 0.08)];
        fillIsoPoly(c, [dTop[3], dTop[2], dBotF[1], dBotF[0]], '#64748b', '#1e293b');
        fillIsoPoly(c, dTop, '#cbd5e1', '#1e293b');
      }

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

      [isoToPx(cRoad + 0.32, rPos - 0.45), isoToPx(cRoad + 0.32, rPos + 0.45), isoToPx(cRoad - 0.32, rPos + 0.55)].forEach(wp => {
        c.fillStyle = '#0f172a'; c.fillRect(Math.round(wp.x) - 3, Math.round(wp.y) + 2, 7, 7);
        c.fillStyle = '#94a3b8'; c.fillRect(Math.round(wp.x) - 1, Math.round(wp.y) + 4, 3, 3);
      });
      if (truckState === 'leaving' || truckState === 'arriving') {
        const puff = Math.floor(animTime * 6) % 3;
        c.fillStyle = 'rgba(241,245,249,0.75)';
        c.fillRect(tx - 16 - puff * 4, ty - 7 - puff * 5, 5, 5);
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
      if (BW !== calcBufWidth(grid)) resizeCanvas();
      lastIso.grid = grid;
      lastIso.ox = Math.floor(BW / 2);
      lastIso.oy = Math.floor(BH * 0.48 - (grid * ISO_HH) / 2);

      drawKairoWorldBackground(bctx, grid);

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

      drawOverheadCrane(bctx, grid, G);
      drawShippingTruck(bctx, grid, dt);

      for (let i = sparks.length - 1; i >= 0; i--) {
        const sk = sparks[i]; sk.dx += sk.vx; sk.dy += sk.vy; sk.vy += 0.18; sk.life -= dt * 2.2;
        if (sk.life <= 0) { sparks.splice(i, 1); continue; }
        const pt = isoToPx(sk.c, sk.r);
        bctx.fillStyle = sk.color || '#ffe033';
        bctx.fillRect(Math.round(pt.x + sk.dx), Math.round(pt.y - 18 + sk.dy), 3, 3);
      }

      // Blit buffer to display canvas
      const { dx, dy, dw, dh } = getTransformRect();
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#62bd4e'; ctx.fillRect(0, 0, W, H);
      let sx = 0, sy = 0;
      if (shakeMag > 0.08) {
        sx = Math.round((Math.random() - 0.5) * 2 * shakeMag);
        sy = Math.round((Math.random() - 0.5) * 2 * shakeMag);
        shakeMag = Math.max(0, shakeMag - dt * 14);
      } else shakeMag = 0;
      ctx.drawImage(buf, 0, 0, BW, BH, dx + sx, dy + sy, dw, dh);

      const toDisp = (c, r) => {
        const pt = isoToPx(c, r);
        return { x: dx + (pt.x / BW) * dw, y: dy + (pt.y / BH) * dh };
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
          drawPixelSpeech(pt.x, pt.y - 20 * (dh / BH), s.bubble);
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