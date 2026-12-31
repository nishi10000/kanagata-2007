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
    const { drawSprite, drawPixelIsoDiamond, getFacilitySprite, SFX } = sp;

    const ctx = canvas.getContext('2d');
    const buf = document.createElement('canvas');
    const bctx = buf.getContext('2d');

    let W = 360, H = 360, BW = 180, BH = 180;
    let lastIso = { ox: 90, oy: 70, grid: 4 };
    const cam = { zoom: 1.15, panX: 0, panY: 0 };

    const popups = [], sparks = [];
    let pressAnim = 0, shakeMag = 0, lastPressBeat = 0, animTime = 0;
    let cranePos = 0.3, craneDir = 1;
    let truckState = 'parked', truckT = 0;

    function getDefaultZoom(grid) {
      if (grid <= 4) return 1.16;
      if (grid <= 6) return 1.08;
      if (grid <= 8) return 1.0;
      return 0.96;
    }

    function resetCamera() {
      const G = getState();
      cam.zoom = getDefaultZoom(sim.getFactory(G).grid);
      cam.panX = 0;
      cam.panY = 0;
    }

    function zoomBy(delta) {
      cam.zoom = Math.max(0.75, Math.min(2.4, cam.zoom + delta));
    }

    function triggerShake(m = 2.0) { shakeMag = Math.max(shakeMag, m); }
    function triggerPressAnim() { pressAnim = 1.0; }
    function addPopup(text, color = '#1a479e', c = 2, r = 2) {
      popups.push({ text, color, c: c + (Math.random() - 0.5) * 0.35, r: r + (Math.random() - 0.5) * 0.35, dy: 0, life: 1.0 });
    }
    function addSparks(c, r, count = 6, color = '#ffe033') {
      for (let i = 0; i < count; i++) {
        sparks.push({ c, r, vx: (Math.random() - 0.5) * 1.4, vy: -Math.random() * 1.8 - 0.5, dx: 0, dy: 0, color, life: 0.55 + Math.random() * 0.35 });
      }
    }
    function triggerTruckShipment() {
      truckState = 'loading'; truckT = 0; SFX.horn();
    }

    function resizeCanvas() {
      const wrap = document.getElementById('stage-wrap');
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      W = Math.max(240, Math.floor(rect.width));
      H = Math.max(200, Math.floor(rect.height));
      canvas.width = W; canvas.height = H; ctx.imageSmoothingEnabled = false;
      const grid = sim.getFactory(getState()).grid;
      BW = Math.max(176, grid * 32 + 44);
      BH = Math.max(150, Math.round(BW * (H / W)));
      buf.width = BW; buf.height = BH; bctx.imageSmoothingEnabled = false;
    }

    function isoToPx(c, r) {
      return { x: Math.floor(lastIso.ox + (c - r) * 16), y: Math.floor(lastIso.oy + (c + r) * 8) };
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
      const c = Math.floor((ox / 16 + oy / 8) / 2 + 0.5);
      const r = Math.floor((oy / 8 - ox / 16) / 2 + 0.5);
      return (c >= 0 && c < lastIso.grid && r >= 0 && r < lastIso.grid) ? { c, r } : null;
    }

    function findTappedFacilityTile(clientX, clientY) {
      const G = getState();
      const rect = canvas.getBoundingClientRect();
      const { dx, dy, dw, dh } = getTransformRect();
      const sx = clientX - rect.left, sy = clientY - rect.top;
      const bx = ((sx - dx) / dw) * BW, by = ((sy - dy) / dh) * BH;
      // Check placed facilities from front-most to back-most
      const sorted = [...G.placed].map(item => {
        const f = sim.getFacility(item.type);
        const cx = item.c + ((f.w || 1) - 1) * 0.5;
        const cy = item.r + ((f.h || 1) - 1) * 0.5;
        return { item, f, cx, cy, depth: cx + cy };
      }).sort((a, b) => b.depth - a.depth);
      for (const entry of sorted) {
        const pt = isoToPx(entry.cx, entry.cy);
        const hw = entry.f.w === 2 ? 24 : 13;
        const top = entry.f.w === 2 ? pt.y - 24 : pt.y - 16;
        const bot = pt.y + (entry.f.w === 2 ? 11 : 7);
        if (bx >= pt.x - hw && bx <= pt.x + hw && by >= top && by <= bot) {
          return { c: entry.item.c, r: entry.item.r };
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
          cam.panX = Math.max(-220, Math.min(220, cam.panX + mvx));
          cam.panY = Math.max(-220, Math.min(220, cam.panY + mvy));
        }
      } else if (pointers.size === 2) {
        const [p1, p2] = [...pointers.values()];
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (lastPinch > 0) cam.zoom = Math.max(0.75, Math.min(2.4, cam.zoom * (d / lastPinch)));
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
      ctx.font = '12px "DotGothic16", "MS Gothic", monospace';
      const w = Math.ceil(Math.max(46, ctx.measureText(text).width + 12)), h = 18;
      const bx = Math.round(x - w / 2), by = Math.round(y - h - 6);
      ctx.fillStyle = 'rgba(16,40,82,0.4)'; ctx.fillRect(bx + 2, by + 2, w, h);
      ctx.fillStyle = '#1e355e'; ctx.fillRect(bx - 2, by - 2, w + 4, h + 4);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(bx, by, w, h);
      ctx.fillStyle = '#1e355e'; ctx.fillRect(Math.round(x) - 3, by + h + 2, 6, 2);
      ctx.fillStyle = '#1e355e'; ctx.fillRect(Math.round(x) - 1, by + h + 4, 2, 2);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x) - 1, by + h, 2, 3);
      ctx.fillStyle = '#102852'; ctx.textAlign = 'center'; ctx.fillText(text, Math.round(x), by + 13);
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
      const sway = Math.round(Math.sin(animTime * 1.6 + seed) * 0.65);
      c.fillStyle = 'rgba(20,50,20,0.3)'; c.fillRect(x - 6, y - 1, 12, 3);
      c.fillStyle = '#5c3a1e'; c.fillRect(x - 2, y - 8, 4, 8);
      c.fillStyle = '#215920'; c.fillRect(x - 7 + sway, y - 16, 14, 9);
      c.fillStyle = '#3da337'; c.fillRect(x - 6 + sway, y - 20, 12, 11);
      c.fillStyle = '#6bd44c'; c.fillRect(x - 4 + sway, y - 22, 8, 6);
      c.fillStyle = '#b4f88e'; c.fillRect(x - 3 + sway, y - 21, 3, 2);
    }

    function drawIsoLamp(c, x, y) {
      c.fillStyle = '#334155'; c.fillRect(x - 1, y - 18, 2, 18);
      c.fillStyle = '#475569'; c.fillRect(x - 1, y - 18, 5, 2);
      c.fillStyle = 'rgba(254,240,138,0.28)'; c.fillRect(x, y - 16, 7, 5);
      c.fillStyle = '#fef08a'; c.fillRect(x + 2, y - 16, 3, 2);
    }

    function drawIsoCar(c, cc, rr, bodyCol, roofCol) {
      fillIsoPoly(c, [
        isoToPx(cc - 0.55, rr - 0.25), isoToPx(cc + 0.55, rr - 0.25),
        isoToPx(cc + 0.55, rr + 0.25), isoToPx(cc - 0.55, rr + 0.25)
      ], 'rgba(15,23,42,0.35)');
      const bTop = [
        isoToPx(cc - 0.5, rr - 0.22), isoToPx(cc + 0.5, rr - 0.22),
        isoToPx(cc + 0.5, rr + 0.22), isoToPx(cc - 0.5, rr + 0.22)
      ].map(p => ({ x: p.x, y: p.y - 6 }));
      const bSide = [isoToPx(cc - 0.5, rr + 0.22), isoToPx(cc + 0.5, rr + 0.22)];
      const bFront = [isoToPx(cc + 0.5, rr - 0.22), isoToPx(cc + 0.5, rr + 0.22)];
      fillIsoPoly(c, [bTop[3], bTop[2], bSide[1], bSide[0]], bodyCol, '#1e293b');
      fillIsoPoly(c, [bTop[1], bTop[2], bFront[1], bFront[0]], bodyCol, '#1e293b');
      fillIsoPoly(c, bTop, roofCol, '#1e293b');
      const wA = isoToPx(cc + 0.25, rr - 0.16), wB = isoToPx(cc + 0.25, rr + 0.16);
      c.fillStyle = '#bae6fd';
      c.fillRect(Math.round((wA.x + wB.x) / 2) - 2, Math.round((wA.y + wB.y) / 2) - 6, 4, 2);
      [isoToPx(cc - 0.28, rr + 0.22), isoToPx(cc + 0.28, rr + 0.22)].forEach(wp => {
        c.fillStyle = '#0f172a'; c.fillRect(Math.round(wp.x) - 1, Math.round(wp.y) - 1, 3, 3);
      });
    }

    function drawKairoWorldBackground(c, grid) {
      c.fillStyle = '#6dbcf7'; c.fillRect(0, 0, BW, 20);
      c.fillStyle = '#9bd6ff'; c.fillRect(0, 20, BW, 16);
      c.fillStyle = '#ffffff';
      const cOff = (animTime * 4.5) % (BW + 60);
      [[68, 9, 24, 4], [72, 6, 12, 3], [165, 13, 20, 4], [170, 10, 9, 3]].forEach(([x, y, w, h]) => {
        const cx = Math.floor((x + cOff) % (BW + 60)) - 30;
        c.fillRect(cx, y, w, h);
      });
      c.fillStyle = '#7db9e8';
      for (let bx = 6; bx < BW; bx += 22) {
        const bh = 7 + ((bx * 7) % 9);
        c.fillRect(bx, 34 - bh, 14, bh);
      }
      c.fillStyle = '#4aa642'; c.fillRect(0, 34, BW, 5);
      for (let hx = 0; hx < BW; hx += 34) c.fillRect(hx + 4, 32, 22, 3);

      c.fillStyle = '#62bd4e'; c.fillRect(0, 38, BW, BH - 38);
      for (let gy = 38; gy < BH; gy += 6) {
        for (let gx = 0; gx < BW; gx += 12) {
          if (((gx / 12 + gy / 6) | 0) % 2 === 0) {
            c.fillStyle = '#5ab347'; c.fillRect(gx, gy, 6, 3);
          }
        }
      }

      const rRoadStart = -7, rRoadEnd = grid + 7;
      const cMainRoad = grid + 0.8;
      const rCrossRoad = grid + 0.8;

      fillIsoPoly(c, [
        isoToPx(cMainRoad - 1.05, rRoadStart), isoToPx(cMainRoad + 1.05, rRoadStart),
        isoToPx(cMainRoad + 1.05, rRoadEnd), isoToPx(cMainRoad - 1.05, rRoadEnd)
      ], '#d5dce3');
      fillIsoPoly(c, [
        isoToPx(rRoadStart, rCrossRoad - 1.05), isoToPx(rRoadEnd, rCrossRoad - 1.05),
        isoToPx(rRoadEnd, rCrossRoad + 1.05), isoToPx(rRoadStart, rCrossRoad + 1.05)
      ], '#d5dce3');

      fillIsoPoly(c, [
        isoToPx(cMainRoad - 0.72, rRoadStart), isoToPx(cMainRoad + 0.72, rRoadStart),
        isoToPx(cMainRoad + 0.72, rRoadEnd), isoToPx(cMainRoad - 0.72, rRoadEnd)
      ], '#4a5568');
      fillIsoPoly(c, [
        isoToPx(rRoadStart, rCrossRoad - 0.72), isoToPx(rRoadEnd, rCrossRoad - 0.72),
        isoToPx(rRoadEnd, rCrossRoad + 0.72), isoToPx(rRoadStart, rCrossRoad + 0.72)
      ], '#4a5568');

      for (let r = -5; r <= grid + 5; r += 1.0) {
        if (Math.abs(r - rCrossRoad) < 1.0) continue;
        fillIsoPoly(c, [
          isoToPx(cMainRoad - 0.06, r), isoToPx(cMainRoad + 0.06, r),
          isoToPx(cMainRoad + 0.06, r + 0.45), isoToPx(cMainRoad - 0.06, r + 0.45)
        ], '#f1f5f9');
      }
      for (let cc = -5; cc <= grid + 5; cc += 1.0) {
        if (Math.abs(cc - cMainRoad) < 1.0) continue;
        fillIsoPoly(c, [
          isoToPx(cc, rCrossRoad - 0.06), isoToPx(cc + 0.45, rCrossRoad - 0.06),
          isoToPx(cc + 0.45, rCrossRoad + 0.06), isoToPx(cc, rCrossRoad + 0.06)
        ], '#f1f5f9');
      }

      for (let i = -0.5; i <= 0.5; i += 0.32) {
        fillIsoPoly(c, [
          isoToPx(cMainRoad + i - 0.08, rCrossRoad - 1.15), isoToPx(cMainRoad + i + 0.08, rCrossRoad - 1.15),
          isoToPx(cMainRoad + i + 0.08, rCrossRoad - 0.8), isoToPx(cMainRoad + i - 0.08, rCrossRoad - 0.8)
        ], '#ffffff');
      }

      fillIsoPoly(c, [
        isoToPx(grid - 0.5, 0.8), isoToPx(cMainRoad - 0.72, 0.8),
        isoToPx(cMainRoad - 0.72, 2.8), isoToPx(grid - 0.5, 2.8)
      ], '#cbd5e1', '#64748b');
      fillIsoPoly(c, [
        isoToPx(grid - 0.45, 0.9), isoToPx(cMainRoad - 0.78, 0.9),
        isoToPx(cMainRoad - 0.78, 1.02), isoToPx(grid - 0.45, 1.02)
      ], '#eab308');
      fillIsoPoly(c, [
        isoToPx(grid - 0.45, 2.58), isoToPx(cMainRoad - 0.78, 2.58),
        isoToPx(cMainRoad - 0.78, 2.7), isoToPx(grid - 0.45, 2.7)
      ], '#eab308');

      const treeCoords = [
        [-1.5, 0.2], [-1.5, 2.4], [-1.5, 4.6], [0.5, -1.6], [2.8, -1.6], [5.1, -1.6],
        [cMainRoad + 1.5, -0.8], [cMainRoad + 1.5, 1.8], [cMainRoad + 1.75, 5.1],
        [0.4, rCrossRoad + 1.5], [3.0, rCrossRoad + 1.5]
      ];
      treeCoords.forEach(([tc, tr], i) => {
        const pt = isoToPx(tc, tr);
        if (pt.x > 4 && pt.x < BW - 4 && pt.y > 42 && pt.y < BH - 2) drawIsoTree(c, pt.x, pt.y, i * 1.7);
      });
      [[cMainRoad + 1.15, 0.5], [cMainRoad + 1.15, 3.6]].forEach(([lc, lr]) => {
        const pt = isoToPx(lc, lr);
        if (pt.x > 4 && pt.x < BW - 4 && pt.y > 38 && pt.y < BH - 2) drawIsoLamp(c, pt.x, pt.y);
      });
      [[0.2, -0.9, '#fff59d'], [2.1, -0.9, '#f9a8d4'], [-0.9, 1.4, '#fff59d'], [-0.9, 3.1, '#ffffff']].forEach(([fc, fr, col]) => {
        const fp = isoToPx(fc, fr);
        c.fillStyle = '#2b6e28'; c.fillRect(fp.x - 1, fp.y, 3, 2);
        c.fillStyle = col; c.fillRect(fp.x, fp.y - 1, 2, 2);
      });

      const car1 = -5.5 + ((animTime * 1.15) % (grid + 11));
      const car2 = grid + 5.5 - (((animTime * 0.9) + 4) % (grid + 11));
      drawIsoCar(c, car1, rCrossRoad + 0.3, '#ef4444', '#fca5a5');
      drawIsoCar(c, car2, rCrossRoad - 0.3, '#f59e0b', '#fde68a');
    }

    function drawOverheadCrane(c, grid, G) {
      const pBack0 = isoToPx(-0.4, -0.4);
      const pBack1 = isoToPx(-0.4, grid - 0.6);
      const pFront0 = isoToPx(grid - 0.6, -0.4);
      const h = 36;
      c.fillStyle = '#334155';
      c.fillRect(pBack0.x - 1, pBack0.y - h, 2, h);
      c.fillRect(pBack1.x - 1, pBack1.y - h, 2, h);
      c.fillRect(pFront0.x - 1, pFront0.y - h, 2, h);

      c.strokeStyle = '#eab308'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(pBack0.x, pBack0.y - h); c.lineTo(pBack1.x, pBack1.y - h); c.stroke();

      const craneR = -0.1 + cranePos * (grid - 0.9);
      const gA = isoToPx(-0.35, craneR);
      const gB = isoToPx(grid - 0.65, craneR);
      c.strokeStyle = '#1e293b'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(gA.x, gA.y - h); c.lineTo(gB.x, gB.y - h); c.stroke();
      c.strokeStyle = '#facc15'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(gA.x, gA.y - h); c.lineTo(gB.x, gB.y - h); c.stroke();

      const tc = 0.8 + (Math.sin(animTime * 0.9) * 0.5 + 0.5) * Math.max(1.2, grid - 2.0);
      const tPt = isoToPx(tc, craneR);
      const tx = Math.round(tPt.x), ty = Math.round(tPt.y - h);
      const liftingDie = (G.projects || []).some(p => p.type === 'main' && p.priority !== 'hold' && (p.phase === 'machining' || p.phase === 'tryout')) || truckState === 'loading';
      const cableLen = liftingDie ? Math.round(14 + Math.sin(animTime * 2.2) * 3) : 8;

      c.fillStyle = '#1e293b'; c.fillRect(tx - 4, ty - 2, 8, 6);
      const blink = Math.floor(animTime * 5) % 2 === 0;
      c.fillStyle = liftingDie && blink ? '#fde047' : '#dc2626'; c.fillRect(tx - 2, ty, 4, 2);
      c.fillStyle = '#475569'; c.fillRect(tx, ty + 4, 1, cableLen);
      const hy = ty + 4 + cableLen;
      c.fillStyle = '#eab308'; c.fillRect(tx - 2, hy, 5, 2);
      if (liftingDie) {
        c.fillStyle = '#f59e0b';
        c.fillRect(tx - 3, hy + 2, 1, 3); c.fillRect(tx + 3, hy + 2, 1, 3);
        c.fillStyle = '#1f2937'; c.fillRect(tx - 6, hy + 5, 13, 7);
        c.fillStyle = '#94a3b8'; c.fillRect(tx - 5, hy + 6, 11, 2);
        c.fillStyle = '#64748b'; c.fillRect(tx - 5, hy + 8, 11, 3);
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
      ], 'rgba(15,23,42,0.35)');
      fillIsoPoly(c, [
        isoToPx(cRoad - 0.32, rPos - 0.68), isoToPx(cRoad + 0.32, rPos - 0.68),
        isoToPx(cRoad + 0.32, rPos + 0.25), isoToPx(cRoad - 0.32, rPos + 0.25)
      ], '#cbd5e1', '#1e293b');
      const b1 = isoToPx(cRoad + 0.32, rPos - 0.68), b2 = isoToPx(cRoad + 0.32, rPos + 0.25);
      fillIsoPoly(c, [b1, b2, { x: b2.x, y: b2.y + 4 }, { x: b1.x, y: b1.y + 4 }], '#94a3b8', '#1e293b');

      if (hasDie) {
        const dTop = [
          isoToPx(cRoad - 0.2, rPos - 0.52), isoToPx(cRoad + 0.2, rPos - 0.52),
          isoToPx(cRoad + 0.2, rPos + 0.08), isoToPx(cRoad - 0.2, rPos + 0.08)
        ].map(p => ({ x: p.x, y: p.y - 8 }));
        const dBotR = [isoToPx(cRoad + 0.2, rPos - 0.52), isoToPx(cRoad + 0.2, rPos + 0.08)];
        fillIsoPoly(c, [dTop[1], dTop[2], dBotR[1], dBotR[0]], '#475569', '#1e293b');
        const dBotF = [isoToPx(cRoad - 0.2, rPos + 0.08), isoToPx(cRoad + 0.2, rPos + 0.08)];
        fillIsoPoly(c, [dTop[3], dTop[2], dBotF[1], dBotF[0]], '#64748b', '#1e293b');
        fillIsoPoly(c, dTop, '#cbd5e1', '#1e293b');
        c.strokeStyle = '#f59e0b'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(dTop[0].x, dTop[0].y + 2); c.lineTo(dTop[1].x, dTop[1].y + 2); c.stroke();
      }

      const cabH = 12;
      const cTop = [
        isoToPx(cRoad - 0.3, rPos + 0.25), isoToPx(cRoad + 0.3, rPos + 0.25),
        isoToPx(cRoad + 0.3, rPos + 0.72), isoToPx(cRoad - 0.3, rPos + 0.72)
      ].map(p => ({ x: p.x, y: p.y - cabH }));
      const cRight = [isoToPx(cRoad + 0.3, rPos + 0.25), isoToPx(cRoad + 0.3, rPos + 0.72)];
      const cFront = [isoToPx(cRoad - 0.3, rPos + 0.72), isoToPx(cRoad + 0.3, rPos + 0.72)];
      fillIsoPoly(c, [cTop[1], cTop[2], cRight[1], cRight[0]], '#e2e8f0', '#1e293b');
      fillIsoPoly(c, [cTop[3], cTop[2], cFront[1], cFront[0]], '#ffffff', '#1e293b');
      fillIsoPoly(c, [
        { x: cTop[3].x + 2, y: cTop[3].y + 3 }, { x: cTop[2].x - 2, y: cTop[2].y + 3 },
        { x: cFront[1].x - 2, y: cFront[1].y - 6 }, { x: cFront[0].x + 2, y: cFront[0].y - 6 }
      ], '#38bdf8');
      c.fillStyle = '#2563eb'; c.fillRect(cFront[0].x + 1, cFront[0].y - 4, 8, 2);
      c.fillStyle = '#facc15'; c.fillRect(cFront[0].x + 1, cFront[0].y - 2, 2, 2);
      c.fillStyle = '#facc15'; c.fillRect(cFront[1].x - 3, cFront[1].y - 2, 2, 2);
      fillIsoPoly(c, cTop, '#f8fafc', '#1e293b');

      [isoToPx(cRoad + 0.32, rPos - 0.45), isoToPx(cRoad + 0.32, rPos + 0.45), isoToPx(cRoad - 0.32, rPos + 0.55)].forEach(wp => {
        c.fillStyle = '#0f172a'; c.fillRect(Math.round(wp.x) - 2, Math.round(wp.y) + 1, 4, 4);
        c.fillStyle = '#94a3b8'; c.fillRect(Math.round(wp.x) - 1, Math.round(wp.y) + 2, 2, 2);
      });
      if (truckState === 'leaving' || truckState === 'arriving') {
        const puff = Math.floor(animTime * 6) % 3;
        c.fillStyle = 'rgba(241,245,249,0.75)';
        c.fillRect(tx - 10 - puff * 2, ty - 4 - puff * 3, 3, 3);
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
      if (BW !== Math.max(176, grid * 32 + 44)) resizeCanvas();
      lastIso.grid = grid;
      lastIso.ox = Math.floor(BW / 2) - 4;
      lastIso.oy = Math.floor(BH * 0.46 - (grid * 8) / 2);

      drawKairoWorldBackground(bctx, grid);

      // Walls
      const wallH = 34;
      const wL = G.factoryLv === 0 ? '#e8dac0' : (G.factoryLv === 1 ? '#f6eedc' : '#edf5fc');
      const wR = G.factoryLv === 0 ? '#d6c4a4' : (G.factoryLv === 1 ? '#e6dac2' : '#d8e7f6');
      const roofTrim = G.factoryLv === 0 ? '#64748b' : (G.factoryLv === 1 ? '#2b6cb0' : '#1d4ed8');
      for (let r = 0; r < grid; r++) {
        const pt = isoToPx(0, r);
        for (let i = 0; i < 16; i++) {
          const px = pt.x - 16 + i, py = pt.y - Math.floor(i / 2);
          bctx.fillStyle = (i % 4 === 0) ? '#d6cbb4' : wL; bctx.fillRect(px, py - wallH, 1, wallH);
          bctx.fillStyle = roofTrim; bctx.fillRect(px, py - wallH - 2, 1, 3);
          bctx.fillStyle = '#1e293b'; bctx.fillRect(px, py - wallH - 3, 1, 1);
        }
        if (r % 2 === 1) {
          for (let i = 3; i < 13; i++) {
            const px = pt.x - 16 + i, py = pt.y - Math.floor(i / 2);
            bctx.fillStyle = '#64748b'; bctx.fillRect(px, py - 26, 1, 15);
            if (i >= 4 && i <= 11) { bctx.fillStyle = (i === 7) ? '#64748b' : '#96e0ff'; bctx.fillRect(px, py - 24, 1, 11); }
          }
        }
      }
      for (let c = 0; c < grid; c++) {
        const pt = isoToPx(c, 0);
        for (let i = 0; i < 16; i++) {
          const px = pt.x + i, py = pt.y - 8 + Math.floor(i / 2);
          bctx.fillStyle = (i % 4 === 0) ? '#c9bca0' : wR; bctx.fillRect(px, py - wallH, 1, wallH);
          bctx.fillStyle = roofTrim; bctx.fillRect(px, py - wallH - 2, 1, 3);
          bctx.fillStyle = '#1e293b'; bctx.fillRect(px, py - wallH - 3, 1, 1);
        }
        if (c === 1) {
          for (let i = 2; i < 14; i++) {
            const px = pt.x + i, py = pt.y - 8 + Math.floor(i / 2);
            bctx.fillStyle = '#6c7a89'; bctx.fillRect(px, py - 26, 1, 14);
            if (i >= 3 && i <= 12) { bctx.fillStyle = '#ffffff'; bctx.fillRect(px, py - 25, 1, 12); if (i % 3 === 0) { bctx.fillStyle = '#e02828'; bctx.fillRect(px, py - 20 - Math.floor(i / 4), 1, 2); } }
          }
        } else if (c % 2 === 1) {
          for (let i = 3; i < 13; i++) {
            const px = pt.x + i, py = pt.y - 8 + Math.floor(i / 2);
            bctx.fillStyle = '#64748b'; bctx.fillRect(px, py - 26, 1, 15);
            if (i >= 4 && i <= 11) { bctx.fillStyle = (i === 7) ? '#64748b' : '#96e0ff'; bctx.fillRect(px, py - 24, 1, 11); }
          }
        }
      }
      const topC = isoToPx(0, 0), leftC = isoToPx(0, grid - 1), rightC = isoToPx(grid - 1, 0);
      bctx.fillStyle = '#1e293b';
      bctx.fillRect(topC.x, topC.y - 8 - wallH, 1, wallH);
      bctx.fillRect(leftC.x - 16, leftC.y - wallH, 1, wallH + 10);
      bctx.fillRect(rightC.x + 16, rightC.y - wallH, 1, wallH + 10);

      // Ghost synergy preview (both buy and move!)
      let ghostType = null, ghostIgnoreId = null, ghostSyns = [];
      if (buildMode && buildMode.mode !== 'floor') {
        ghostType = buildMode.mode === 'buy'
          ? buildMode.type
          : (G.placed.find(p => p.id === buildMode.placeId)?.type || 'cad');
        ghostIgnoreId = buildMode.mode === 'move' ? buildMode.placeId : null;
        if (buildMode.ghost) {
          const preview = sim.computeLayoutBonuses(G, { id: -1, type: ghostType, c: buildMode.ghost.c, r: buildMode.ghost.r }, ghostIgnoreId);
          ghostSyns = preview.activeSynergies.filter(s => s.a.id === -1 || s.b.id === -1);
        }
      }

      // Floors
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          const pt = isoToPx(c, r);
          const fl = sim.getFloorType(G.floorPaint[`${c},${r}`] || 'normal');
          let colA = (r + c) % 2 === 0 ? fl.a : fl.b;
          let colB = fl.b, line = fl.line;
          if (buildMode && buildMode.mode !== 'floor') {
            const occupied = G.placed.find(p => p.id !== ghostIgnoreId && sim.getFootprint(p.c, p.r, p.type).some(fc => fc.c === c && fc.r === r));
            if (!occupied) {
              const isGhost = buildMode.ghost
                ? sim.getFootprint(buildMode.ghost.c, buildMode.ghost.r, ghostType).some(fc => fc.c === c && fc.r === r)
                : false;
              colA = isGhost ? '#ffe066' : (Math.floor(animTime * 4) % 2 === 0 ? '#b7f5c4' : '#9be8ac');
            }
          }
          drawPixelIsoDiamond(bctx, pt.x, pt.y, colA, colB, line);
        }
      }

      // Floor thickness
      for (let c = 0; c < grid; c++) {
        const pt = isoToPx(c, grid - 1);
        for (let i = 0; i < 16; i++) { const px = pt.x - 16 + i, py = pt.y + Math.floor(i / 2); bctx.fillStyle = '#9c7e58'; bctx.fillRect(px, py + 1, 1, 6); bctx.fillStyle = '#382a1e'; bctx.fillRect(px, py + 7, 1, 1); }
      }
      for (let r = 0; r < grid; r++) {
        const pt = isoToPx(grid - 1, r);
        for (let i = 0; i < 16; i++) { const px = pt.x + i, py = pt.y + 8 - Math.floor(i / 2); bctx.fillStyle = '#7d6242'; bctx.fillRect(px, py + 1, 1, 6); bctx.fillStyle = '#382a1e'; bctx.fillRect(px, py + 7, 1, 1); }
      }

      // Depth-sorted facilities (using footprint center so 2x2 machines sort properly!)
      if (pressAnim > 0) pressAnim = Math.max(0, pressAnim - dt * 3.5);
      const anyPhase = (ph) => (G.projects || []).some(p => p.type === 'main' && p.priority !== 'hold' && p.phase === ph);
      const activeDesign = anyPhase('design');
      const activeMachine = anyPhase('machining');
      const activeFinish = anyPhase('finishing');
      const activeTryout = anyPhase('tryout');

      const renderList = G.placed.map(item => {
        const f = sim.getFacility(item.type);
        const cx = item.c + ((f.w || 1) - 1) * 0.5;
        const cy = item.r + ((f.h || 1) - 1) * 0.5;
        return { kind: 'fac', depth: cx + cy, item, cx, cy, isMovingSource: (buildMode?.mode === 'move' && buildMode.placeId === item.id) };
      });
      if (buildMode?.ghost && ghostType) {
        const gf = sim.getFacility(ghostType);
        const gcx = buildMode.ghost.c + ((gf.w || 1) - 1) * 0.5;
        const gcy = buildMode.ghost.r + ((gf.h || 1) - 1) * 0.5;
        renderList.push({ kind: 'ghost', depth: gcx + gcy + 0.01, c: buildMode.ghost.c, r: buildMode.ghost.r, cx: gcx, cy: gcy, type: ghostType });
      }

      // Staff walking AI toward their assigned project's phase facility
      G.staff.forEach((s, idx) => {
        if (s.fire > 0) s.fire = Math.max(0, s.fire - dt);
        if (s.bubbleT > 0) s.bubbleT = Math.max(0, s.bubbleT - dt);
        if (Math.hypot(s.tc - s.c, s.tr - s.r) < 0.08) {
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
              if (matching.length && Math.random() < 0.78) pool = matching;
            }
          }
          const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)] : { c: 1, r: 1 };
          s.tc = Math.max(0.35, Math.min(grid - 0.55, pick.c + (Math.random() - 0.5) * 0.9));
          s.tr = Math.max(0.35, Math.min(grid - 0.55, pick.r + (Math.random() - 0.5) * 0.9));
        } else if (!paused) {
          const spMove = 0.85 * dt * (G.speed > 1 ? 1.45 : 1);
          const dc = s.tc - s.c, dr = s.tr - s.r, dist = Math.hypot(dc, dr) || 1;
          s.c += (dc / dist) * spMove; s.r += (dr / dist) * spMove;
        }
        renderList.push({ kind: 'staff', depth: s.c + s.r + 0.15, s, idx });
      });
      renderList.sort((a, b) => a.depth - b.depth);

      renderList.forEach(entry => {
        if (entry.kind === 'fac') {
          const it = entry.item, f = sim.getFacility(it.type);
          const pt = isoToPx(entry.cx, entry.cy);
          const isPressDown = (it.type === 'press' || it.type === 'servo' || it.type === 'tandem_press') && pressAnim > 0.35;
          const { spr, pal } = getFacilitySprite(f.sprKey || it.type, isPressDown);
          const scale = (f.w === 2) ? 1.45 : 1;
          drawSprite(bctx, spr, pal, pt.x, pt.y + 7 + (f.w === 2 ? 4 : 0), scale, entry.isMovingSource ? 0.32 : 1);

          if ((it.type === 'cad' || it.type === 'cae_soft') && !paused && activeDesign) {
            const fl = Math.floor(animTime * 8 + it.id) % 3;
            bctx.fillStyle = fl === 0 ? '#38bdf8' : (fl === 1 ? '#e0f2fe' : '#0ea5e9');
            bctx.fillRect(pt.x - 4, pt.y - 10, 6, 3);
          }
          if (['cad', 'mc', 'mc5', 'wire', 'cae_soft', 'press', 'servo', 'gantry_mc', 'tandem_press', 'smart_line'].includes(it.type)) {
            const on = Math.floor(animTime * 3 + it.id) % 2 === 0;
            const lampCol = activeTryout ? (on ? '#ef4444' : '#7f1d1d')
              : ((activeDesign || activeMachine || activeFinish) ? (on ? '#22c55e' : '#14532d') : '#facc15');
            bctx.fillStyle = '#0f172a'; bctx.fillRect(pt.x + 5, pt.y - 14 - (f.w === 2 ? 5 : 0), 4, 4);
            bctx.fillStyle = lampCol; bctx.fillRect(pt.x + 6, pt.y - 13 - (f.w === 2 ? 5 : 0), 2, 2);
          }
          if ((it.type === 'press' || it.type === 'servo' || it.type === 'tandem_press') && !paused && activeTryout) {
            const beat = Math.floor(animTime * 1.4 + it.id * 0.3);
            if (pressAnim > 0.65 && beat !== lastPressBeat) {
              lastPressBeat = beat;
              addSparks(entry.cx, entry.cy, 5, '#e2e8f0');
              addSparks(entry.cx + 0.15, entry.cy + 0.1, 3, '#fbbf24');
              if (!modalOpen && Math.random() < 0.45) SFX.press();
              triggerShake(1.3);
            }
          }
          if ((it.type === 'mc' || it.type === 'mc5' || it.type === 'gantry_mc') && !paused && activeMachine) {
            if (Math.random() < 0.3) addSparks(entry.cx, entry.cy, 2, Math.random() < 0.6 ? '#ffe033' : '#fb923c');
            if (!modalOpen && Math.random() < 0.025) SFX.spark();
          }
          if (it.type === 'polish' && !paused && activeFinish && Math.random() < 0.14) {
            addSparks(entry.cx, entry.cy - 0.15, 2, '#f8fafc');
          }
          if (it.type === 'weld' && !paused && (activeFinish || activeTryout) && Math.random() < 0.15) {
            addSparks(it.c, it.r, 3, Math.random() < 0.5 ? '#e0f2fe' : '#38bdf8');
            if (!modalOpen && Math.random() < 0.07) SFX.weld();
          }
        } else if (entry.kind === 'ghost') {
          const f = sim.getFacility(entry.type);
          const pt = isoToPx(entry.cx, entry.cy);
          const { spr, pal } = getFacilitySprite(f.sprKey || entry.type, false);
          drawSprite(bctx, spr, pal, pt.x, pt.y + 7 + (f.w === 2 ? 4 : 0), f.w === 2 ? 1.45 : 1, 0.78);
        } else {
          const s = entry.s, pt = isoToPx(s.c, s.r), bob = paused ? 0 : (Math.floor(animTime * 6 + entry.idx) % 2);
          if (s.fire > 0) drawSprite(bctx, sp.SPR_FIRE, sp.PAL_FIRE, pt.x, pt.y + 4, 1);
          bctx.fillStyle = 'rgba(20,15,10,0.28)'; bctx.fillRect(pt.x - 4, pt.y + 2, 8, 2);
          const pal = { K: '#1f1a16', H: s.job === 'micron' ? '#ffd43b' : (s.hat || '#ffffff'), S: '#ffdfb8', G: s.glass || '#1e293b', U: s.color || '#2f74d0', W: '#ffffff', P: '#2c3e50' };
          drawSprite(bctx, bob === 0 ? sp.SPR_WORKER_A : sp.SPR_WORKER_B, pal, pt.x, pt.y + 3, 1);
          if (s.energy < 40) { bctx.fillStyle = '#38bdf8'; bctx.fillRect(pt.x + 4, pt.y - 10 + bob, 2, 3); }
        }
      });

      drawOverheadCrane(bctx, grid, G);
      drawShippingTruck(bctx, grid, dt);

      for (let i = sparks.length - 1; i >= 0; i--) {
        const sk = sparks[i]; sk.dx += sk.vx; sk.dy += sk.vy; sk.vy += 0.14; sk.life -= dt * 2.2;
        if (sk.life <= 0) { sparks.splice(i, 1); continue; }
        const pt = isoToPx(sk.c, sk.r); bctx.fillStyle = sk.color || '#ffe033'; bctx.fillRect(Math.round(pt.x + sk.dx), Math.round(pt.y - 8 + sk.dy), 2, 2);
      }

      // Blit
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

      // Synergy lines during ghost buy or move preview
      if (ghostSyns.length && buildMode?.ghost) {
        const gf = sim.getFacility(ghostType);
        const gPt = toDisp(buildMode.ghost.c + ((gf.w || 1) - 1) * 0.5, buildMode.ghost.r + ((gf.h || 1) - 1) * 0.5);
        ctx.strokeStyle = '#ff922b'; ctx.lineWidth = 3; ctx.setLineDash([5, 4]);
        ghostSyns.forEach(s => {
          const other = s.a.id === -1 ? s.b : s.a;
          const of = sim.getFacility(other.type);
          const oPt = toDisp(other.c + ((of.w || 1) - 1) * 0.5, other.r + ((of.h || 1) - 1) * 0.5);
          ctx.beginPath(); ctx.moveTo(gPt.x, gPt.y - 8); ctx.lineTo(oPt.x, oPt.y - 8); ctx.stroke();
        });
        ctx.setLineDash([]);
      }

      // Speech bubbles & popups
      G.staff.forEach(s => {
        if (s.bubbleT > 0 && s.bubble) {
          const pt = toDisp(s.c, s.r);
          drawPixelSpeech(pt.x, pt.y - 14 * (dh / BH), s.bubble);
        }
      });
      ctx.font = '13px "DotGothic16", "MS Gothic", monospace'; ctx.textAlign = 'center';
      for (let i = popups.length - 1; i >= 0; i--) {
        const pp = popups[i]; pp.dy -= dt * 32; pp.life -= dt * 0.95;
        if (pp.life <= 0) { popups.splice(i, 1); continue; }
        const pt = toDisp(pp.c, pp.r);
        const px = Math.round(pt.x), py = Math.round(pt.y - 12 + pp.dy);
        ctx.globalAlpha = Math.min(1, pp.life * 1.4);
        ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.strokeText(pp.text, px, py);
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
        c.imageSmoothingEnabled = false;
        c.clearRect(0, 0, cv.width, cv.height);
        const bob = (Math.floor(t * 2.5 + si) % 4 === 0) ? 1 : 0;
        drawSprite(c, sp.SPR_SEC, sp.PAL_SEC, 14, 22 + bob, 2);
        if (Math.floor(t * 2) % 7 === 0) {
          c.fillStyle = '#ffdfb8'; c.fillRect(10, 6 + bob, 8, 2);
        }
        if ((G.projects || []).length > 0 && Math.floor(t * 4) % 3 === 0) {
          c.fillStyle = '#ffe033'; c.fillRect(22, 2, 2, 2);
        }
      });

      if (!isModalOpen()) return;
      document.querySelectorAll('#modal-card canvas.px-actor').forEach((cv, idx) => {
        const c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        const w = cv.width, h = cv.height;
        c.clearRect(0, 0, w, h);
        const kind = cv.dataset.kind;
        const mood = cv.dataset.mood || 'walk';

        if (kind === 'sales') {
          const step = (beat + idx) % 2;
          const ox = mood === 'panic' ? 12 + (step ? 1 : -1) : 12;
          if (mood === 'panic' && step === 0) { c.fillStyle = 'rgba(239,68,68,0.35)'; c.fillRect(0, 0, w, h); }
          c.fillStyle = 'rgba(15,23,42,0.28)'; c.fillRect(ox - 5, 20, 10, 2);
          drawSprite(c, sp.SPR_SALES, mood === 'panic' ? sp.PAL_SALES_SWEAT : sp.PAL_SALES_NORM, ox, 21 - (mood === 'happy' && step ? 2 : 0), 1.3);
        } else if (kind === 'client') {
          const step = (beat + idx) % 2;
          const ox = mood === 'panic' ? 12 + (step ? 1 : -1) : 12;
          if (mood === 'panic' && step === 0) { c.fillStyle = 'rgba(239,68,68,0.32)'; c.fillRect(0, 0, w, h); }
          c.fillStyle = 'rgba(15,23,42,0.28)'; c.fillRect(ox - 5, 20, 10, 2);
          drawSprite(c, sp.SPR_CLIENT, sp.PAL_CLIENT, ox, 21, 1.3);
          if (mood === 'panic') { c.fillStyle = '#fef08a'; c.fillRect(19, 3 + step * 2, 2, 3); }
        } else if (kind === 'staff' || kind === 'auditor') {
          const pal = kind === 'auditor'
            ? { K: '#1f1a16', H: '#1f2937', S: '#ffdfb8', G: '#93c5fd', U: cv.dataset.col || '#1e3a8a', W: '#ffffff', P: '#111827' }
            : { K: '#1f1a16', H: cv.dataset.hat || '#ffffff', S: '#ffdfb8', G: cv.dataset.gl || '#1e293b', U: cv.dataset.col || '#2f74d0', W: '#ffffff', P: '#2c3e50' };
          const step = (beat + idx) % 2;
          let ox = 12, oy = 21;
          if (mood === 'panic') {
            ox = 12 + (step === 0 ? -1 : 1);
            if (step === 0) { c.fillStyle = 'rgba(239,68,68,0.45)'; c.fillRect(0, 0, w, h); }
            c.fillStyle = step === 0 ? '#ef4444' : '#fde047'; c.fillRect(2, 2, 4, 3);
          } else if (mood === 'happy') {
            oy = 21 - (step === 0 ? 2 : 0);
          } else if (mood === 'fire') {
            drawSprite(c, sp.SPR_FIRE, sp.PAL_FIRE, 12, 21 + (step ? 0 : 1), 1.4);
            oy = 21 - step;
          }
          c.fillStyle = 'rgba(15,23,42,0.28)'; c.fillRect(ox - 5, 20, 10, 2);
          drawSprite(c, step === 0 ? sp.SPR_WORKER_A : sp.SPR_WORKER_B, pal, ox, oy, 1.3);
          if (mood === 'panic' || mood === 'tired') {
            c.fillStyle = '#38bdf8'; c.fillRect(ox + 6, 4 + ((beat + idx) % 3) * 2, 2, 3);
          } else if (mood === 'happy') {
            c.fillStyle = step === 0 ? '#ffe033' : '#ffffff';
            c.fillRect(3, 3 + step, 2, 2); c.fillRect(19, 4 - step, 2, 2);
          } else if (mood === 'think') {
            c.fillStyle = '#1e3a8a';
            for (let d = 0; d <= (beat + idx) % 3; d++) c.fillRect(15 + d * 3, 3, 2, 2);
          }
        } else if (kind === 'sec') {
          const bob = (beat % 3 === 0) ? 1 : 0;
          if (mood === 'panic' && beat % 2 === 0) { c.fillStyle = 'rgba(239,68,68,0.35)'; c.fillRect(0, 0, w, h); }
          drawSprite(c, sp.SPR_SEC, sp.PAL_SEC, 12, 23 + bob, 1.65);
          if (mood === 'wave') {
            c.fillStyle = beat % 2 === 0 ? '#ffe033' : '#ffffff';
            c.fillRect(3, 3 + (beat % 2), 2, 2); c.fillRect(19, 4, 2, 2);
          }
        } else if (kind === 'award_stage') {
          const won = cv.dataset.win === '1';
          c.fillStyle = '#1e3a8a'; c.fillRect(0, 0, w, h);
          c.fillStyle = '#312e81'; c.fillRect(0, 22, w, 10);
          c.fillStyle = '#f5b324'; c.fillRect(0, 22, w, 1);
          const sp1 = Math.round(35 + Math.sin(t * 2.4) * 22);
          const sp2 = Math.round(95 + Math.cos(t * 2.1) * 22);
          c.fillStyle = 'rgba(254,240,138,0.16)';
          c.beginPath(); c.moveTo(20, 0); c.lineTo(sp1 - 12, 24); c.lineTo(sp1 + 12, 24); c.fill();
          c.beginPath(); c.moveTo(110, 0); c.lineTo(sp2 - 12, 24); c.lineTo(sp2 + 12, 24); c.fill();
          c.fillStyle = '#92400e'; c.fillRect(58, 19, 14, 7);
          c.fillStyle = '#f5b324'; c.fillRect(62, 11, 6, 5);
          c.fillStyle = '#fef08a'; c.fillRect(63, 12, 2, 3);
          c.fillStyle = '#d97706'; c.fillRect(64, 16, 2, 3); c.fillRect(61, 18, 8, 1);
          const cast = G.staff.slice(0, 4);
          const xs = [26, 44, 86, 104];
          cast.forEach((st, ci) => {
            const jump = won ? ((beat + ci) % 2 === 0 ? 3 : 0) : ((beat + ci) % 4 === 0 ? 1 : 0);
            const pal = { K: '#1f1a16', H: st.job === 'micron' ? '#ffd43b' : (st.hat || '#fff'), S: '#ffdfb8', G: st.glass || '#1e293b', U: st.color || '#2f74d0', W: '#fff', P: '#2c3e50' };
            drawSprite(c, (beat + ci) % 2 === 0 ? sp.SPR_WORKER_A : sp.SPR_WORKER_B, pal, xs[ci], 25 - jump, 1);
          });
          const confCols = ['#fde047', '#f472b6', '#38bdf8', '#4ade80', '#ffffff'];
          for (let k = 0; k < (won ? 18 : 8); k++) {
            const cx = (k * 19 + Math.floor(t * 16 * (k % 2 ? 1 : -1)) + 260) % w;
            const cy = (k * 11 + Math.floor(t * (14 + (k % 3) * 5))) % (h - 2);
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
