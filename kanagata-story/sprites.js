(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};

  // Double-density exact 2:1 integer isometric tile metrics (1 tile = 56x28 px)
  const ISO_HW = 28;
  const ISO_HH = 14;

  function drawSprite(ctx, grid, pal, x, y, scale = 1, alpha = 1) {
    const h = grid.length, w = grid[0].length;
    const sx = Math.floor(x - (w * scale) / 2);
    const sy = Math.floor(y - h * scale);
    const sw = Math.max(1, Math.round(scale));
    ctx.globalAlpha = alpha;
    for (let r = 0; r < h; r++) {
      const row = grid[r];
      for (let c = 0; c < w; c++) {
        const ch = row[c];
        if (ch === '.' || !pal[ch]) continue;
        ctx.fillStyle = pal[ch];
        ctx.fillRect(Math.round(sx + c * scale), Math.round(sy + r * scale), sw, sw);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Exact 56x28 pixel isometric diamond with floor markings
  function drawPixelIsoDiamond(ctx, cx, cy, colA, colB, borderCol, floorId = 'normal') {
    const x0 = Math.floor(cx), y0 = Math.floor(cy);
    for (let row = -13; row <= 13; row++) {
      const absR = Math.abs(row);
      const halfW = 27 - absR * 2;
      for (let dx = -halfW; dx <= halfW; dx++) {
        const edgeDist = halfW - Math.abs(dx);
        let col = ((x0 + dx + y0 + row) & 7) === 0 ? colB : colA;
        if (floorId === 'safety') {
          if (edgeDist <= 2) col = '#eab308';
          else if (edgeDist === 3) col = '#334155';
          else if (Math.abs(row) <= 1 && Math.abs(dx) <= 6) col = '#f8fafc';
        } else if (floorId === 'epoxy') {
          if (edgeDist <= 1 && borderCol) col = borderCol;
          else if ((dx + row * 2) === -6 || (dx + row * 2) === -5) col = '#b6edc0';
        } else if (floorId === 'clean') {
          if (edgeDist <= 1 && borderCol) col = borderCol;
          else if (row === 0 || dx === 0) col = '#dbeefe';
          else if ((Math.abs(dx) + Math.abs(row)) % 10 === 0) col = '#ffffff';
        } else if (edgeDist <= 1 && borderCol) {
          col = borderCol;
        }
        ctx.fillStyle = col;
        ctx.fillRect(x0 + dx, y0 + row, 1, 1);
      }
    }
  }

  /* ==================== PIXEL-CRISP 3D ISOMETRIC TOOLKIT ==================== */
  function drawIsoLinePx(ctx, p0, p1, col) {
    let x0 = Math.round(p0.x), y0 = Math.round(p0.y);
    const x1 = Math.round(p1.x), y1 = Math.round(p1.y);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    ctx.fillStyle = col;
    for (let guard = 0; guard < 500; guard++) {
      ctx.fillRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  // Crisp anti-alias-free quad rasterizer using integer scanlines
  function fillIsoQuadPx(ctx, p0, p1, p2, p3, col) {
    const pts = [
      { x: Math.round(p0.x), y: Math.round(p0.y) },
      { x: Math.round(p1.x), y: Math.round(p1.y) },
      { x: Math.round(p2.x), y: Math.round(p2.y) },
      { x: Math.round(p3.x), y: Math.round(p3.y) }
    ];
    let minY = pts[0].y, maxY = pts[0].y;
    for (let i = 1; i < 4; i++) {
      if (pts[i].y < minY) minY = pts[i].y;
      if (pts[i].y > maxY) maxY = pts[i].y;
    }
    ctx.fillStyle = col;
    for (let y = minY; y <= maxY; y++) {
      let lx = 1e9, rx = -1e9;
      for (let i = 0; i < 4; i++) {
        const a = pts[i], b = pts[(i + 1) % 4];
        if (a.y === b.y) {
          if (y === a.y) {
            if (a.x < lx) lx = a.x;
            if (a.x > rx) rx = a.x;
            if (b.x < lx) lx = b.x;
            if (b.x > rx) rx = b.x;
          }
          continue;
        }
        const ymin = Math.min(a.y, b.y), ymax = Math.max(a.y, b.y);
        if (y >= ymin && y <= ymax) {
          const t = (y - a.y) / (b.y - a.y);
          const x = Math.round(a.x + (b.x - a.x) * t);
          if (x < lx) lx = x;
          if (x > rx) rx = x;
        }
      }
      if (rx >= lx) ctx.fillRect(lx, y, rx - lx + 1, 1);
    }
  }

  // Create axis-aware isometric projector.
  // Model space is (u in [0, baseW], v in [0, baseH], z >= 0).
  // When rot === 1, coordinates swap u <-> v so the machine occupies [0, baseH] x [0, baseW]
  // while keeping all front faces oriented cleanly toward the camera.
  function makeIsoContext(ctx, ox, oy, rot = 0) {
    const map = (u, v) => (rot === 1 ? [v, u] : [u, v]);
    const pt = (u, v, z = 0) => {
      const [mu, mv] = map(u, v);
      return {
        x: Math.round(ox + (mu - mv) * ISO_HW),
        y: Math.round(oy + (mu + mv) * ISO_HH - z)
      };
    };
    // Direct screen-aligned projection in already-rotated grid coordinates (a = screen-right axis, b = screen-left axis)
    const spt = (a, b, z = 0) => ({
      x: Math.round(ox + (a - b) * ISO_HW),
      y: Math.round(oy + (a + b) * ISO_HH - z)
    });
    const toAB = (u0, v0, u1, v1) => {
      const [a0, b0] = map(u0, v0);
      const [a1, b1] = map(u1, v1);
      return {
        a0: Math.min(a0, a1), a1: Math.max(a0, a1),
        b0: Math.min(b0, b1), b1: Math.max(b0, b1)
      };
    };

    function shadow(u0, v0, u1, v1, alpha = 0.24) {
      const { a0, a1, b0, b1 } = toAB(u0, v0, u1, v1);
      ctx.save();
      ctx.globalAlpha *= alpha;
      fillIsoQuadPx(ctx, spt(a0, b0, 0), spt(a1, b0, 0), spt(a1, b1, 0), spt(a0, b1, 0), '#0f172a');
      ctx.restore();
    }

    function box(u0, v0, u1, v1, z0, z1, pal) {
      const { a0, a1, b0, b1 } = toAB(u0, v0, u1, v1);
      const p00t = spt(a0, b0, z1), p10t = spt(a1, b0, z1), p11t = spt(a1, b1, z1), p01t = spt(a0, b1, z1);
      const p10b = spt(a1, b0, z0), p11b = spt(a1, b1, z0), p01b = spt(a0, b1, z0);

      // Left front face (b = b1)
      if (pal.left) fillIsoQuadPx(ctx, p01t, p11t, p11b, p01b, pal.left);
      // Right front face (a = a1)
      if (pal.right) fillIsoQuadPx(ctx, p10t, p11t, p11b, p10b, pal.right);
      // Top face (z = z1)
      if (pal.top) fillIsoQuadPx(ctx, p00t, p10t, p11t, p01t, pal.top);

      if (pal.hi) {
        drawIsoLinePx(ctx, p01t, p11t, pal.hi);
        drawIsoLinePx(ctx, p10t, p11t, pal.hi);
        drawIsoLinePx(ctx, p11t, p11b, pal.hi);
      }
      if (pal.edge) {
        drawIsoLinePx(ctx, p00t, p10t, pal.edge);
        drawIsoLinePx(ctx, p10t, p11t, pal.edge);
        drawIsoLinePx(ctx, p11t, p01t, pal.edge);
        drawIsoLinePx(ctx, p01t, p00t, pal.edge);
        drawIsoLinePx(ctx, p01t, p01b, pal.edge);
        drawIsoLinePx(ctx, p11t, p11b, pal.edge);
        drawIsoLinePx(ctx, p10t, p10b, pal.edge);
        drawIsoLinePx(ctx, p01b, p11b, pal.edge);
        drawIsoLinePx(ctx, p11b, p10b, pal.edge);
      }
    }

    // Raw box in rotated screen-aligned coordinates (a, b)
    function abBox(a0, b0, a1, b1, z0, z1, pal) {
      const p00t = spt(a0, b0, z1), p10t = spt(a1, b0, z1), p11t = spt(a1, b1, z1), p01t = spt(a0, b1, z1);
      const p10b = spt(a1, b0, z0), p11b = spt(a1, b1, z0), p01b = spt(a0, b1, z0);
      if (pal.left) fillIsoQuadPx(ctx, p01t, p11t, p11b, p01b, pal.left);
      if (pal.right) fillIsoQuadPx(ctx, p10t, p11t, p11b, p10b, pal.right);
      if (pal.top) fillIsoQuadPx(ctx, p00t, p10t, p11t, p01t, pal.top);
      if (pal.hi) {
        drawIsoLinePx(ctx, p01t, p11t, pal.hi);
        drawIsoLinePx(ctx, p10t, p11t, pal.hi);
        drawIsoLinePx(ctx, p11t, p11b, pal.hi);
      }
      if (pal.edge) {
        drawIsoLinePx(ctx, p00t, p10t, pal.edge);
        drawIsoLinePx(ctx, p10t, p11t, pal.edge);
        drawIsoLinePx(ctx, p11t, p01t, pal.edge);
        drawIsoLinePx(ctx, p01t, p00t, pal.edge);
        drawIsoLinePx(ctx, p01t, p01b, pal.edge);
        drawIsoLinePx(ctx, p11t, p11b, pal.edge);
        drawIsoLinePx(ctx, p10t, p10b, pal.edge);
        drawIsoLinePx(ctx, p01b, p11b, pal.edge);
        drawIsoLinePx(ctx, p11b, p10b, pal.edge);
      }
    }

    // Draw hazard stripe on front-left edge (b = b1) or front-right edge (a = a1)
    function hazardLeft(a0, a1, b, z0, z1, steps = 6) {
      for (let i = 0; i < steps; i++) {
        const s0 = a0 + (a1 - a0) * (i / steps);
        const s1 = a0 + (a1 - a0) * ((i + 1) / steps);
        fillIsoQuadPx(ctx, spt(s0, b, z1), spt(s1, b, z1), spt(s1, b, z0), spt(s0, b, z0), i % 2 === 0 ? '#facc15' : '#1e293b');
      }
    }
    function hazardRight(b0, b1, a, z0, z1, steps = 6) {
      for (let i = 0; i < steps; i++) {
        const s0 = b0 + (b1 - b0) * (i / steps);
        const s1 = b0 + (b1 - b0) * ((i + 1) / steps);
        fillIsoQuadPx(ctx, spt(a, s0, z1), spt(a, s1, z1), spt(a, s1, z0), spt(a, s0, z0), i % 2 === 0 ? '#eab308' : '#0f172a');
      }
    }

    function faceLeft(a0, a1, b, z0, z1, fill, edge = null) {
      const p0 = spt(a0, b, z1), p1 = spt(a1, b, z1), p2 = spt(a1, b, z0), p3 = spt(a0, b, z0);
      fillIsoQuadPx(ctx, p0, p1, p2, p3, fill);
      if (edge) {
        drawIsoLinePx(ctx, p0, p1, edge); drawIsoLinePx(ctx, p1, p2, edge);
        drawIsoLinePx(ctx, p2, p3, edge); drawIsoLinePx(ctx, p3, p0, edge);
      }
    }
    function faceRight(b0, b1, a, z0, z1, fill, edge = null) {
      const p0 = spt(a, b0, z1), p1 = spt(a, b1, z1), p2 = spt(a, b1, z0), p3 = spt(a, b0, z0);
      fillIsoQuadPx(ctx, p0, p1, p2, p3, fill);
      if (edge) {
        drawIsoLinePx(ctx, p0, p1, edge); drawIsoLinePx(ctx, p1, p2, edge);
        drawIsoLinePx(ctx, p2, p3, edge); drawIsoLinePx(ctx, p3, p0, edge);
      }
    }
    function topQuad(a0, b0, a1, b1, z, fill, edge = null) {
      const p0 = spt(a0, b0, z), p1 = spt(a1, b0, z), p2 = spt(a1, b1, z), p3 = spt(a0, b1, z);
      fillIsoQuadPx(ctx, p0, p1, p2, p3, fill);
      if (edge) {
        drawIsoLinePx(ctx, p0, p1, edge); drawIsoLinePx(ctx, p1, p2, edge);
        drawIsoLinePx(ctx, p2, p3, edge); drawIsoLinePx(ctx, p3, p0, edge);
      }
    }

    function signalTower(u, v, z, lit = 'green') {
      const p = pt(u, v, z);
      ctx.fillStyle = '#334155';
      ctx.fillRect(p.x - 1, p.y - 3, 2, 4);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(p.x - 2, p.y - 11, 4, 9);
      ctx.fillStyle = lit === 'red' ? '#ef4444' : '#7f1d1d';
      ctx.fillRect(p.x - 1, p.y - 10, 2, 2);
      ctx.fillStyle = lit === 'yellow' ? '#fde047' : '#713f12';
      ctx.fillRect(p.x - 1, p.y - 7, 2, 2);
      ctx.fillStyle = lit === 'green' ? '#4ade80' : '#14532d';
      ctx.fillRect(p.x - 1, p.y - 4, 2, 2);
      return { x: p.x, y: p.y - 10 };
    }

    return { pt, spt, toAB, shadow, box, abBox, hazardLeft, hazardRight, faceLeft, faceRight, topQuad, signalTower, map };
  }

  /* ==================== PALETTES (4-stage metallic industrial tones) ==================== */
  const P_STEEL = { top: '#cbd5e1', left: '#94a3b8', right: '#64748b', edge: '#243244', hi: '#f1f5f9' };
  const P_CAST  = { top: '#64748b', left: '#475569', right: '#334155', edge: '#0f172a', hi: '#94a3b8' };
  const P_DARK  = { top: '#334155', left: '#1e293b', right: '#0f172a', edge: '#020617', hi: '#475569' };
  const P_IVORY = { top: '#f8fafc', left: '#e2e8f0', right: '#cbd5e1', edge: '#334155', hi: '#ffffff' };
  const P_IND_BLUE = { top: '#5fa4db', left: '#2c6ea8', right: '#1d4c78', edge: '#102844', hi: '#a3d3f7' };
  const P_TEAL  = { top: '#4ebfb4', left: '#238c84', right: '#16635e', edge: '#0d3633', hi: '#9ce6de' };
  const P_PRESS_RED = { top: '#e06055', left: '#b8352a', right: '#8c2219', edge: '#3b0c09', hi: '#f5a59e' };
  const P_YELLOW = { top: '#fde047', left: '#eab308', right: '#b45309', edge: '#451a03', hi: '#fef9c3' };
  const P_ORANGE = { top: '#fb923c', left: '#ea580c', right: '#b43d09', edge: '#431407', hi: '#fed7aa' };
  const P_WOOD  = { top: '#e5b982', left: '#c28e54', right: '#996a38', edge: '#4d3115', hi: '#f5d7ad' };
  const P_GRANITE = { top: '#3f4754', left: '#2a303a', right: '#1b1f26', edge: '#0b0d10', hi: '#647082' };

  /* ==================== PROCEDURAL HIGH-RES MACHINE ARTISTS ==================== */
  const facCanvasCache = new Map();

  function drawFacilityModel(ctx, sprKey, ox, oy, rot, frame) {
    const iso = makeIsoContext(ctx, ox, oy, rot);
    const { box, abBox, shadow, hazardLeft, hazardRight, faceLeft, faceRight, topQuad, signalTower, pt, spt, toAB } = iso;
    let lamp = { x: ox, y: oy - 24 };

    // Swap helper for model bounds
    const dims = {
      cad: [1, 1], mc: [1, 1], polish: [1, 1], press: [1, 1], shelf: [1, 1],
      plant: [1, 1], vending: [1, 1], die_yard: [1, 1], weld: [1, 1],
      wire: [2, 1], cae: [2, 1], mc5: [2, 1], cmm: [2, 1], heat_furnace: [2, 1],
      spotting_press: [2, 2], gantry_mc: [2, 2], servo: [2, 2], smart_line: [2, 2],
      tandem_press: [3, 2], giga_cast: [3, 2]
    };
    const [mw, mh] = dims[sprKey] || [1, 1];
    const effW = rot === 1 ? mh : mw;
    const effH = rot === 1 ? mw : mh;

    if (sprKey === 'cad') {
      shadow(0.08, 0.1, 0.92, 0.9, 0.22);
      // Office chair
      box(0.32, 0.56, 0.58, 0.80, 0, 2, P_DARK);
      box(0.38, 0.62, 0.52, 0.74, 2, 7, P_DARK);
      box(0.30, 0.54, 0.60, 0.82, 7, 9, P_IND_BLUE);
      box(0.30, 0.76, 0.60, 0.84, 9, 17, P_IND_BLUE);
      // L-shaped CAD desk
      box(0.10, 0.10, 0.90, 0.50, 0, 11, P_WOOD);
      box(0.08, 0.08, 0.92, 0.52, 11, 13, { top: '#f5d7ad', left: '#c8955c', right: '#9f6e3a', edge: '#4d3115', hi: '#fff4df' });
      box(0.68, 0.48, 0.90, 0.84, 0, 11, P_STEEL); // PC tower cabinet
      // Dual widescreen 3D CAD monitors
      box(0.18, 0.16, 0.50, 0.26, 13, 25, P_DARK);
      box(0.52, 0.16, 0.82, 0.26, 13, 25, P_DARK);
      // Screen content (cyan CAD wireframe)
      const ab1 = toAB(0.20, 0.26, 0.48, 0.26);
      const ab2 = toAB(0.54, 0.26, 0.80, 0.26);
      if (rot === 0) {
        faceLeft(ab1.a0, ab1.a1, ab1.b1 + 0.01, 15, 23, '#0284c7');
        faceLeft(ab1.a0 + 0.06, ab1.a1 - 0.06, ab1.b1 + 0.015, 17, 21, '#bae6fd');
        faceLeft(ab2.a0, ab2.a1, ab2.b1 + 0.01, 15, 23, '#0ea5e9');
        faceLeft(ab2.a0 + 0.05, ab2.a1 - 0.05, ab2.b1 + 0.015, 17, 22, '#e0f2fe');
      } else {
        faceRight(ab1.b0, ab1.b1, ab1.a1 + 0.01, 15, 23, '#0284c7');
        faceRight(ab1.b0 + 0.05, ab1.b1 - 0.05, ab1.a1 + 0.015, 17, 21, '#bae6fd');
        faceRight(ab2.b0, ab2.b1, ab2.a1 + 0.01, 15, 23, '#0ea5e9');
        faceRight(ab2.b0 + 0.05, ab2.b1 - 0.05, ab2.a1 + 0.015, 17, 22, '#e0f2fe');
      }
      // Blueprint roll & mouse
      topQuad(0.22, 0.34, 0.46, 0.46, 13.5, '#f8fafc', '#64748b');
      lamp = pt(0.5, 0.22, 26);
    } else if (sprKey === 'mc') {
      shadow(0.04, 0.04, 0.96, 0.96, 0.28);
      // Heavy base pan + hazard strip
      abBox(0.06, 0.06, 0.94, 0.94, 0, 5, P_CAST);
      hazardLeft(0.10, 0.90, 0.945, 1, 4, 6);
      // Main enclosure (Ivory + industrial blue accent band)
      abBox(0.08, 0.08, 0.92, 0.88, 5, 31, P_IVORY);
      abBox(0.08, 0.08, 0.92, 0.88, 25, 31, P_IND_BLUE);
      abBox(0.12, 0.12, 0.88, 0.84, 31, 35, P_STEEL); // Spindle head roof shroud
      // Sliding splash-guard glass window on front-left
      faceLeft(0.16, 0.62, 0.885, 9, 24, '#0f172a', '#475569');
      faceLeft(0.19, 0.59, 0.89, 11, 22, '#1e3a5f');
      // Inside workpiece & spindle silhouette
      faceLeft(0.32, 0.48, 0.895, 12, 16, '#cbd5e1');
      faceLeft(0.38, 0.43, 0.895, 16, 22, '#94a3b8');
      if (frame === 1) faceLeft(0.36, 0.45, 0.898, 15, 17, '#fde047');
      // Right-side NC operator pendant panel
      abBox(0.66, 0.72, 0.96, 0.96, 12, 24, P_CAST);
      faceLeft(0.69, 0.92, 0.965, 16, 22, '#0284c7');
      faceLeft(0.72, 0.89, 0.97, 17, 21, '#7dd3fc');
      // Chip box on side
      faceRight(0.24, 0.68, 0.925, 6, 18, '#475569', '#1e293b');
      lamp = signalTower(0.84, 0.16, 35, 'green');
    } else if (sprKey === 'polish') {
      shadow(0.06, 0.06, 0.94, 0.94, 0.25);
      // Workbench legs
      abBox(0.10, 0.10, 0.90, 0.90, 0, 12, P_STEEL);
      abBox(0.14, 0.14, 0.86, 0.86, 2, 10, P_DARK);
      // Surface plate (black precision granite)
      abBox(0.08, 0.08, 0.92, 0.92, 12, 16, P_GRANITE);
      // Die block being hand-polished
      abBox(0.22, 0.24, 0.70, 0.68, 16, 24, P_STEEL);
      topQuad(0.28, 0.30, 0.64, 0.62, 24.2, '#e2e8f0', '#64748b');
      // Polishing grinder & whetstone box
      abBox(0.72, 0.20, 0.88, 0.48, 16, 20, P_ORANGE);
      abBox(0.68, 0.56, 0.86, 0.82, 16, 19, P_YELLOW);
      // Tool board frame at back (slim & crisp so die block is the star)
      abBox(0.10, 0.10, 0.90, 0.16, 16, 23, P_CAST);
      faceLeft(0.16, 0.82, 0.165, 18, 22, '#3b82f6');
      lamp = pt(0.5, 0.2, 28);
    } else if (sprKey === 'press') {
      // Authentic C-frame 150t tryout press (1x1)
      const slideDrop = frame === 1 ? 4 : 0;
      shadow(0.06, 0.06, 0.94, 0.94, 0.30);
      // Heavy cast iron base + hazard trim
      abBox(0.08, 0.08, 0.92, 0.92, 0, 6, P_CAST);
      hazardLeft(0.12, 0.88, 0.925, 1, 4, 6);
      // Rear massive C-frame spine
      abBox(0.14, 0.10, 0.86, 0.46, 6, 40, P_TEAL);
      // Bolster plate jutting forward
      abBox(0.14, 0.46, 0.86, 0.88, 6, 11, P_DARK);
      // Lower die on bolster
      abBox(0.24, 0.50, 0.76, 0.82, 11, 15, P_STEEL);
      // Orange stamped sheet panel on die
      topQuad(0.28, 0.54, 0.72, 0.78, 15.2, frame === 1 ? '#fde047' : '#cbd5e1', '#475569');
      // Upper ram & upper die (animates downward!)
      abBox(0.24, 0.50, 0.76, 0.82, 21 - slideDrop, 26 - slideDrop, P_STEEL);
      abBox(0.20, 0.46, 0.80, 0.84, 26 - slideDrop, 32 - slideDrop, P_CAST);
      // Heavy C-frame crown overhead
      abBox(0.12, 0.08, 0.88, 0.88, 32, 42, P_TEAL);
      // Top flywheel cover & safety railing
      abBox(0.68, 0.14, 0.94, 0.44, 28, 46, P_YELLOW);
      // Two-hand button stand
      abBox(0.16, 0.84, 0.34, 0.96, 6, 14, P_YELLOW);
      // Left safety light curtain rod
      abBox(0.10, 0.78, 0.15, 0.85, 11, 32, P_YELLOW);
      abBox(0.85, 0.78, 0.90, 0.85, 11, 32, P_YELLOW);
      lamp = signalTower(0.80, 0.20, 42, frame === 1 ? 'red' : 'yellow');
    } else if (sprKey === 'shelf') {
      shadow(0.10, 0.12, 0.90, 0.88, 0.22);
      // Four steel uprights
      abBox(0.12, 0.12, 0.20, 0.20, 0, 28, P_CAST);
      abBox(0.80, 0.12, 0.88, 0.20, 0, 28, P_CAST);
      abBox(0.12, 0.58, 0.20, 0.66, 0, 28, P_CAST);
      abBox(0.80, 0.58, 0.88, 0.66, 0, 28, P_CAST);
      // 3 shelf levels with colorful tool bins
      [4, 13, 22].forEach((z, li) => {
        abBox(0.12, 0.12, 0.88, 0.66, z, z + 2, P_STEEL);
        abBox(0.18, 0.20, 0.38, 0.58, z + 2, z + 7, li % 2 === 0 ? P_PRESS_RED : P_IND_BLUE);
        abBox(0.42, 0.20, 0.60, 0.58, z + 2, z + 7, li === 1 ? P_YELLOW : P_TEAL);
        abBox(0.64, 0.20, 0.82, 0.58, z + 2, z + 7, li === 2 ? P_ORANGE : P_IND_BLUE);
      });
      // Blue tool chest beside shelf
      abBox(0.24, 0.70, 0.76, 0.92, 0, 12, P_IND_BLUE);
      lamp = pt(0.5, 0.4, 29);
    } else if (sprKey === 'plant') {
      shadow(0.24, 0.24, 0.76, 0.76, 0.22);
      // Terracotta planter box
      abBox(0.26, 0.26, 0.74, 0.74, 0, 10, { top: '#78350f', left: '#c26938', right: '#9a4f26', edge: '#451a03', hi: '#e58e5e' });
      // Trunk
      abBox(0.44, 0.44, 0.56, 0.56, 10, 19, { top: '#78350f', left: '#6b4226', right: '#4a2c18', edge: '#2b180b' });
      // Layered voxel foliage crown
      abBox(0.20, 0.20, 0.80, 0.80, 17, 25, { top: '#4ade80', left: '#22c55e', right: '#15803d', edge: '#0d4020', hi: '#86efac' });
      abBox(0.28, 0.28, 0.72, 0.72, 24, 30, { top: '#86efac', left: '#4ade80', right: '#16a34a', edge: '#0d4020', hi: '#bbf7d0' });
      abBox(0.36, 0.36, 0.64, 0.64, 29, 34, { top: '#bbf7d0', left: '#86efac', right: '#22c55e', edge: '#14532d' });
      lamp = pt(0.5, 0.5, 34);
    } else if (sprKey === 'vending') {
      shadow(0.12, 0.14, 0.88, 0.84, 0.25);
      // Red/white beverage vending machine
      abBox(0.16, 0.18, 0.84, 0.76, 0, 32, P_PRESS_RED);
      abBox(0.14, 0.16, 0.86, 0.78, 30, 34, P_IVORY);
      // Illuminated display window (front-left)
      faceLeft(0.22, 0.78, 0.765, 14, 28, '#f8fafc', '#475569');
      // Colorful canned drink rows
      [16, 21, 25].forEach(z => {
        faceLeft(0.25, 0.37, 0.77, z, z + 3, '#3b82f6');
        faceLeft(0.40, 0.52, 0.77, z, z + 3, '#22c55e');
        faceLeft(0.55, 0.67, 0.77, z, z + 3, '#f59e0b');
        faceLeft(0.70, 0.76, 0.77, z, z + 3, '#ef4444');
      });
      // Pickup slot
      faceLeft(0.24, 0.74, 0.765, 3, 9, '#1e293b', '#0f172a');
      // Recycling bin next to machine
      abBox(0.20, 0.78, 0.44, 0.94, 0, 9, P_IND_BLUE);
      lamp = pt(0.5, 0.45, 34);
    } else if (sprKey === 'die_yard') {
      shadow(0.06, 0.06, 0.94, 0.94, 0.25);
      // Wooden heavy skid pallet
      abBox(0.06, 0.06, 0.94, 0.94, 0, 4, P_WOOD);
      // Heavy stacked automotive die blocks
      abBox(0.12, 0.12, 0.84, 0.54, 4, 15, P_STEEL);
      abBox(0.16, 0.16, 0.80, 0.50, 15, 22, P_CAST);
      // Yellow guide pins / lifting eyebolts
      abBox(0.18, 0.18, 0.26, 0.26, 22, 26, P_YELLOW);
      abBox(0.70, 0.18, 0.78, 0.26, 22, 26, P_YELLOW);
      abBox(0.18, 0.40, 0.26, 0.48, 22, 26, P_YELLOW);
      abBox(0.70, 0.40, 0.78, 0.48, 22, 26, P_YELLOW);
      // Second die insert in front
      abBox(0.24, 0.60, 0.86, 0.88, 4, 12, P_DARK);
      topQuad(0.30, 0.64, 0.80, 0.84, 12.2, '#94a3b8', '#334155');
      // Corner caution bollard
      abBox(0.06, 0.82, 0.14, 0.92, 4, 14, P_YELLOW);
      lamp = pt(0.5, 0.4, 24);
    } else if (sprKey === 'weld') {
      shadow(0.06, 0.06, 0.94, 0.94, 0.25);
      // Dark floor mat
      abBox(0.06, 0.06, 0.94, 0.94, 0, 2, P_DARK);
      // Translucent orange-tinted welding curtain walls (back-left & back-right)
      abBox(0.08, 0.08, 0.88, 0.15, 2, 28, P_ORANGE);
      abBox(0.08, 0.08, 0.15, 0.88, 2, 28, P_ORANGE);
      faceLeft(0.18, 0.80, 0.155, 7, 24, '#9a3412');
      // Steel welding table + die piece
      abBox(0.26, 0.28, 0.74, 0.74, 2, 11, P_CAST);
      abBox(0.34, 0.36, 0.64, 0.64, 11, 18, P_STEEL);
      // Bright arc spark glow if frame === 1
      if (frame === 1) topQuad(0.42, 0.44, 0.56, 0.58, 18.2, '#e0f2fe', '#38bdf8');
      // Argon gas cylinder (green/gray) & TIG welder box
      abBox(0.76, 0.18, 0.90, 0.34, 2, 24, { top: '#86efac', left: '#15803d', right: '#14532d', edge: '#052e16' });
      abBox(0.74, 0.56, 0.94, 0.84, 2, 13, P_PRESS_RED);
      lamp = pt(0.5, 0.45, 28);
    } else if (sprKey === 'wire') {
      // 2x1 Wire EDM (Precision dielectric tank + brass wire spool + NC chiller)
      shadow(0.04, 0.06, 1.96, 0.94, 0.25);
      abBox(0.06, 0.08, effW - 0.06, effH - 0.08, 0, 5, P_CAST);
      // Back cabinet with dual brass wire spools
      box(0.08, 0.08, 1.15, 0.44, 5, 30, P_IVORY);
      box(0.14, 0.14, 0.48, 0.44, 18, 28, P_YELLOW); // Brass spool 1
      box(0.56, 0.14, 0.90, 0.44, 18, 28, P_YELLOW); // Brass spool 2
      // Dielectric liquid open tank
      box(0.10, 0.44, 1.15, 0.90, 5, 16, P_TEAL);
      const tAb = toAB(0.16, 0.48, 1.09, 0.86);
      topQuad(tAb.a0, tAb.b0, tAb.a1, tAb.b1, 16.2, '#38bdf8', '#0284c7');
      // Wire guide head overhanging tank
      box(0.46, 0.40, 0.72, 0.66, 16, 26, P_STEEL);
      // Attached filtration chiller unit & NC panel on tile 2
      box(1.22, 0.14, 1.92, 0.88, 5, 25, P_IVORY);
      box(1.22, 0.14, 1.92, 0.88, 20, 25, P_TEAL);
      const pAb = toAB(1.36, 0.88, 1.78, 0.88);
      if (rot === 0) faceLeft(pAb.a0, pAb.a1, pAb.b1 + 0.02, 11, 19, '#0284c7', '#0f172a');
      else faceRight(pAb.b0, pAb.b1, pAb.a1 + 0.02, 11, 19, '#0284c7', '#0f172a');
      lamp = signalTower(1.80, 0.24, 25, 'green');
    } else if (sprKey === 'cae') {
      // 2x1 3D-CAE server cluster & analysis console
      shadow(0.05, 0.06, 1.95, 0.94, 0.24);
      abBox(0.05, 0.06, effW - 0.05, effH - 0.06, 0, 3, P_DARK);
      // 3 dark rack cabinets with glowing cyan/green LEDs
      [0.08, 0.56, 1.04].forEach((u, i) => {
        box(u, 0.10, u + 0.44, 0.58, 3, 33, P_DARK);
        const ab = toAB(u + 0.06, 0.58, u + 0.38, 0.58);
        [8, 14, 20, 26].forEach((z, row) => {
          const c = (row + i + frame) % 2 === 0 ? '#38bdf8' : '#4ade80';
          if (rot === 0) faceLeft(ab.a0, ab.a1, ab.b1 + 0.015, z, z + 2, c);
          else faceRight(ab.b0, ab.b1, ab.a1 + 0.015, z, z + 2, c);
        });
      });
      // Analysis workstation desk showing stress contour mesh
      box(1.52, 0.18, 1.92, 0.88, 3, 13, P_STEEL);
      box(1.58, 0.24, 1.88, 0.72, 13, 24, P_DARK);
      const sAb = toAB(1.60, 0.72, 1.86, 0.72);
      if (rot === 0) {
        faceLeft(sAb.a0, sAb.a1, sAb.b1 + 0.02, 15, 22, '#22c55e');
        faceLeft(sAb.a0 + 0.05, sAb.a1 - 0.05, sAb.b1 + 0.025, 17, 20, '#ef4444');
      } else {
        faceRight(sAb.b0, sAb.b1, sAb.a1 + 0.02, 15, 22, '#22c55e');
        faceRight(sAb.b0 + 0.05, sAb.b1 - 0.05, sAb.a1 + 0.025, 17, 20, '#ef4444');
      }
      lamp = signalTower(0.20, 0.18, 33, 'green');
    } else if (sprKey === 'mc5') {
      // 2x1 High-end 5-Axis Simultaneous MC + Chip Conveyor
      shadow(0.03, 0.05, 1.97, 0.95, 0.28);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 5, P_CAST);
      // Hazard base on front
      if (rot === 0) hazardLeft(0.08, 1.48, 0.945, 1, 4, 8);
      else hazardRight(0.08, 1.48, 0.945, 1, 4, 8);
      // Main white/navy machining enclosure
      box(0.06, 0.08, 1.46, 0.90, 5, 34, P_IVORY);
      box(0.06, 0.08, 1.46, 0.90, 27, 34, P_IND_BLUE);
      box(0.14, 0.14, 1.38, 0.82, 34, 39, P_STEEL); // Roof head unit
      // Panoramic window showing tilted trunnion table
      const wAb = toAB(0.16, 0.90, 1.02, 0.90);
      if (rot === 0) {
        faceLeft(wAb.a0, wAb.a1, wAb.b1 + 0.01, 10, 25, '#0f172a', '#475569');
        faceLeft(wAb.a0 + 0.05, wAb.a1 - 0.05, wAb.b1 + 0.015, 12, 23, '#172e4d');
        faceLeft(wAb.a0 + 0.22, wAb.a1 - 0.22, wAb.b1 + 0.02, 13, 17, '#94a3b8'); // trunnion
        faceLeft(wAb.a0 + 0.36, wAb.a1 - 0.34, wAb.b1 + 0.02, 17, 23, frame === 1 ? '#fde047' : '#e2e8f0');
      } else {
        faceRight(wAb.b0, wAb.b1, wAb.a1 + 0.01, 10, 25, '#0f172a', '#475569');
        faceRight(wAb.b0 + 0.05, wAb.b1 - 0.05, wAb.a1 + 0.015, 12, 23, '#172e4d');
        faceRight(wAb.b0 + 0.22, wAb.b1 - 0.22, wAb.a1 + 0.02, 13, 17, '#94a3b8');
        faceRight(wAb.b0 + 0.36, wAb.b1 - 0.34, wAb.a1 + 0.02, 17, 23, frame === 1 ? '#fde047' : '#e2e8f0');
      }
      // Angled NC pendant
      box(1.12, 0.72, 1.44, 0.96, 12, 26, P_CAST);
      // Chip conveyor extending into tile 2 + chip bin
      box(1.46, 0.28, 1.90, 0.68, 5, 16, P_DARK);
      box(1.62, 0.24, 1.96, 0.74, 0, 11, P_YELLOW);
      lamp = signalTower(1.32, 0.16, 39, 'green');
    } else if (sprKey === 'cmm') {
      // 2x1 Coordinate Measuring Machine (CMM) Booth on granite bed
      shadow(0.04, 0.06, 1.96, 0.94, 0.24);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 2, P_IVORY);
      // Huge black granite surface table
      box(0.08, 0.12, 1.38, 0.88, 2, 14, P_CAST);
      box(0.08, 0.12, 1.38, 0.88, 14, 18, P_GRANITE);
      // Moving white/blue portal bridge spanning across granite
      box(0.56, 0.10, 0.78, 0.22, 18, 36, P_IVORY);
      box(0.56, 0.78, 0.78, 0.90, 18, 36, P_IVORY);
      box(0.54, 0.08, 0.80, 0.92, 32, 38, P_IND_BLUE);
      // Z-quill probe with red ruby tip
      box(0.62, 0.44, 0.72, 0.56, 23, 33, P_STEEL);
      box(0.65, 0.47, 0.69, 0.53, 21, 23, P_PRESS_RED);
      // Die sample block under probe
      box(0.84, 0.34, 1.18, 0.68, 18, 23, P_STEEL);
      // Measurement PC desk on tile 2
      box(1.48, 0.20, 1.92, 0.82, 2, 13, P_IVORY);
      box(1.56, 0.26, 1.86, 0.66, 13, 24, P_DARK);
      lamp = signalTower(0.67, 0.16, 38, 'green');
    } else if (sprKey === 'heat_furnace') {
      // 2x1 Vacuum Heat Treatment Furnace
      shadow(0.04, 0.06, 1.96, 0.94, 0.26);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 4, P_CAST);
      // Main cylindrical-like chamfered chamber body
      box(0.08, 0.12, 1.38, 0.88, 4, 10, P_DARK);
      box(0.06, 0.14, 1.40, 0.86, 10, 30, P_STEEL);
      box(0.14, 0.20, 1.32, 0.80, 30, 34, P_CAST);
      // Front bolted hatch door with glowing ember viewport
      const dAb = toAB(0.14, 0.86, 0.80, 0.86);
      if (rot === 0) {
        faceLeft(dAb.a0, dAb.a1, dAb.b1 + 0.015, 11, 29, '#475569', '#0f172a');
        faceLeft(dAb.a0 + 0.16, dAb.a1 - 0.16, dAb.b1 + 0.02, 16, 24, '#f97316', '#7c2d12');
        faceLeft(dAb.a0 + 0.24, dAb.a1 - 0.24, dAb.b1 + 0.025, 18, 22, '#fef08a');
      } else {
        faceRight(dAb.b0, dAb.b1, dAb.a1 + 0.015, 11, 29, '#475569', '#0f172a');
        faceRight(dAb.b0 + 0.16, dAb.b1 - 0.16, dAb.a1 + 0.02, 16, 24, '#f97316', '#7c2d12');
        faceRight(dAb.b0 + 0.24, dAb.b1 - 0.24, dAb.a1 + 0.025, 18, 22, '#fef08a');
      }
      // Cooling N2 tanks & temperature control cabinet on tile 2
      box(1.46, 0.14, 1.70, 0.44, 4, 32, P_TEAL);
      box(1.72, 0.14, 1.94, 0.44, 4, 32, P_TEAL);
      box(1.46, 0.52, 1.92, 0.88, 4, 24, P_CAST);
      lamp = signalTower(1.80, 0.60, 24, 'yellow');
    } else if (sprKey === 'spotting_press') {
      // 2x2 Hydraulic Die-Spotting Press (4-tile heavy)
      const slideDrop = frame === 1 ? 6 : 0;
      shadow(0.05, 0.05, 1.95, 1.95, 0.30);
      abBox(0.06, 0.06, 1.94, 1.94, 0, 7, P_CAST);
      hazardLeft(0.08, 1.92, 1.945, 1, 5, 10);
      // Slide-out lower bolster track & die
      abBox(0.28, 0.30, 1.72, 1.88, 7, 13, P_DARK);
      abBox(0.42, 0.42, 1.58, 1.58, 13, 21, P_STEEL); // Lower die cavity
      // 4 sturdy white/teal hydraulic uprights
      [[0.14, 0.14], [1.62, 0.14], [0.14, 1.62], [1.62, 1.62]].forEach(([u, v]) => {
        abBox(u, v, u + 0.24, v + 0.24, 7, 50, P_IVORY);
      });
      // Upper die & slide platen
      abBox(0.42, 0.42, 1.58, 1.58, 30 - slideDrop, 38 - slideDrop, P_STEEL);
      abBox(0.32, 0.32, 1.68, 1.68, 38 - slideDrop, 45 - slideDrop, P_CAST);
      // Top teal crown + dual hydraulic cylinders
      abBox(0.10, 0.10, 1.90, 1.90, 48, 60, P_TEAL);
      abBox(0.48, 0.48, 0.86, 0.86, 60, 70, P_DARK);
      abBox(1.14, 0.48, 1.52, 0.86, 60, 70, P_DARK);
      lamp = signalTower(1.82, 0.22, 60, 'green');
    } else if (sprKey === 'gantry_mc') {
      // 2x2 Gantry 5-Face Machining Center (Twin columns + crossrail over large bed)
      shadow(0.05, 0.05, 1.95, 1.95, 0.30);
      abBox(0.05, 0.05, 1.95, 1.95, 0, 6, P_CAST);
      // Long work table moving along bed + huge die casting block
      abBox(0.28, 0.20, 1.72, 1.80, 6, 12, P_DARK);
      abBox(0.42, 0.56, 1.58, 1.60, 12, 24, P_STEEL);
      // Subtle machined pockets on workpiece
      topQuad(0.56, 0.70, 1.44, 1.46, 24.3, '#64748b', '#1e293b');
      // Massive gantry bridge (left/right columns + overhead crossrail)
      box(0.08, 0.68, 0.34, 1.06, 6, 52, P_IND_BLUE);
      box(1.66, 0.68, 1.92, 1.06, 6, 52, P_IND_BLUE);
      box(0.06, 0.64, 1.94, 1.12, 42, 56, P_IVORY);
      box(0.06, 0.64, 1.94, 1.12, 50, 56, P_IND_BLUE);
      // 5-face RAM spindle head on crossrail
      const ramOff = frame === 1 ? 0.25 : 0;
      box(0.76 + ramOff, 0.74, 1.10 + ramOff, 1.18, 25, 44, P_CAST);
      box(0.84 + ramOff, 0.84, 1.02 + ramOff, 1.08, 20, 25, P_YELLOW);
      // Operator control deck at front corner
      abBox(1.56, 1.56, 1.94, 1.94, 6, 24, P_CAST);
      faceLeft(1.60, 1.90, 1.945, 14, 21, '#38bdf8');
      lamp = signalTower(1.80, 0.84, 56, 'green');
    } else if (sprKey === 'servo') {
      // 2x2 Flagship 1000t Straight-Side Servo Press (4-tile centerpiece!)
      const slideDrop = frame === 1 ? 8 : 0;
      shadow(0.04, 0.04, 1.96, 1.96, 0.34);
      // Concrete pit foundation rim + heavy cast bed
      abBox(0.04, 0.04, 1.96, 1.96, 0, 8, P_CAST);
      hazardLeft(0.08, 1.92, 1.965, 1, 5, 12);
      hazardRight(0.08, 1.92, 1.965, 1, 5, 12);
      // Huge machined bolster plate
      abBox(0.22, 0.22, 1.78, 1.78, 8, 15, P_DARK);
      // Lower die set inside daylight opening
      abBox(0.42, 0.42, 1.58, 1.58, 15, 22, P_STEEL);
      // Stamped automotive body panel gleaming on lower die
      topQuad(0.50, 0.50, 1.50, 1.50, 22.3, frame === 1 ? '#fde047' : '#e2e8f0', '#475569');
      // 4 massive straight-side corner columns (industrial teal/ivory steel)
      [[0.12, 0.12], [1.56, 0.12], [0.12, 1.56], [1.56, 1.56]].forEach(([u, v]) => {
        abBox(u, v, u + 0.32, v + 0.32, 8, 52, P_TEAL);
      });
      // Guide posts inside opening
      [[0.46, 0.46], [1.46, 0.46], [0.46, 1.46], [1.46, 1.46]].forEach(([u, v]) => {
        abBox(u, v, u + 0.08, v + 0.08, 22, 34, P_IVORY);
      });
      // Heavy moving slide (ram) + upper die
      abBox(0.42, 0.42, 1.58, 1.58, 30 - slideDrop, 38 - slideDrop, P_STEEL);
      abBox(0.30, 0.30, 1.70, 1.70, 38 - slideDrop, 48 - slideDrop, P_PRESS_RED);
      // Safety light curtain yellow pillars on front openings
      abBox(0.34, 1.74, 0.40, 1.82, 15, 48, P_YELLOW);
      abBox(1.60, 1.74, 1.66, 1.82, 15, 48, P_YELLOW);
      // Colossal overhead CROWN housing
      abBox(0.08, 0.08, 1.92, 1.92, 50, 68, P_TEAL);
      abBox(0.14, 0.14, 1.86, 1.86, 62, 68, P_IVORY);
      // Load gauge & nameplate band on front-left of crown
      faceLeft(0.30, 1.70, 1.925, 53, 60, '#0f172a', '#cbd5e1');
      faceLeft(0.36, 0.84, 1.93, 55, 58, '#38bdf8');
      faceLeft(0.96, 1.64, 1.93, 55, 58, '#fde047');
      // Twin servo motor housings on roof + catwalk railing
      abBox(0.30, 0.30, 0.86, 0.90, 68, 79, P_DARK);
      abBox(1.14, 0.30, 1.70, 0.90, 68, 79, P_DARK);
      abBox(0.10, 1.80, 1.90, 1.88, 68, 73, P_YELLOW);
      // Operator console box
      abBox(0.04, 1.68, 0.24, 1.94, 8, 26, P_CAST);
      lamp = signalTower(1.82, 0.22, 68, frame === 1 ? 'red' : 'green');
    } else if (sprKey === 'smart_line') {
      // 2x2 Automated Smart Cell (Yellow safety fence + articulated 6-axis robot + conveyor + vision gate)
      shadow(0.04, 0.04, 1.96, 1.96, 0.26);
      abBox(0.04, 0.04, 1.96, 1.96, 0, 3, P_DARK);
      // Perimeter yellow safety fence posts
      [[0.06, 0.06], [1.88, 0.06], [0.06, 1.88], [1.88, 1.88], [0.97, 0.06], [0.06, 0.97]].forEach(([u, v]) => {
        abBox(u, v, u + 0.06, v + 0.06, 3, 20, P_YELLOW);
      });
      // Back translucent safety panels
      abBox(0.06, 0.06, 1.94, 0.12, 6, 18, P_TEAL);
      abBox(0.06, 0.06, 0.12, 1.94, 6, 18, P_TEAL);
      // Automated roller conveyor traversing cell
      abBox(0.24, 1.18, 1.78, 1.68, 3, 12, P_STEEL);
      topQuad(0.28, 1.24, 1.74, 1.62, 12.2, '#334155', '#0f172a');
      // Vision inspection blue gate arch over conveyor
      abBox(1.22, 1.12, 1.46, 1.74, 12, 30, P_IND_BLUE);
      faceLeft(1.26, 1.42, 1.745, 22, 27, '#7dd3fc');
      // Central articulated 6-axis orange industrial robot arm
      abBox(0.68, 0.36, 1.16, 0.84, 3, 14, P_CAST); // Pedestal
      const reach = frame === 1 ? 0.18 : 0;
      abBox(0.76, 0.44, 1.08, 0.76, 14, 24, P_ORANGE); // Rotating waist
      abBox(0.78, 0.46 + reach, 1.02, 0.72 + reach, 24, 42, P_ORANGE); // Lower arm
      abBox(0.76, 0.56 + reach, 1.06, 1.18 + reach, 36, 44, P_ORANGE); // Forearm
      abBox(0.82, 1.06 + reach, 1.00, 1.24 + reach, 24, 36, P_DARK); // Wrist & gripper
      lamp = signalTower(1.80, 0.22, 24, 'green');
    } else if (sprKey === 'tandem_press') {
      // 3x2 Colossal 3-Press Tandem Line with transfer loaders!
      const slideDrop = frame === 1 ? 6 : 0;
      shadow(0.04, 0.04, effW - 0.04, effH - 0.04, 0.34);
      abBox(0.04, 0.04, effW - 0.04, effH - 0.04, 0, 7, P_CAST);
      if (rot === 0) hazardLeft(0.08, 2.92, 1.965, 1, 5, 16);
      else hazardRight(0.08, 2.92, 1.965, 1, 5, 16);

      // 3 linked straight-side presses along model u axis (Draw / Trim / Flange)
      [0.08, 1.08, 2.08].forEach((u0, pi) => {
        const pal = pi === 0 ? P_PRESS_RED : (pi === 1 ? P_TEAL : P_IND_BLUE);
        // Bolster
        box(u0 + 0.08, 0.22, u0 + 0.76, 1.78, 7, 13, P_DARK);
        // Lower die
        box(u0 + 0.18, 0.42, u0 + 0.66, 1.58, 13, 19, P_STEEL);
        // 4 columns
        box(u0 + 0.04, 0.16, u0 + 0.20, 0.38, 7, 46, pal);
        box(u0 + 0.64, 0.16, u0 + 0.80, 0.38, 7, 46, pal);
        box(u0 + 0.04, 1.62, u0 + 0.20, 1.84, 7, 46, pal);
        box(u0 + 0.64, 1.62, u0 + 0.80, 1.84, 7, 46, pal);
        // Moving slide + upper die
        const drop = (pi + frame) % 2 === 0 ? slideDrop : 0;
        box(u0 + 0.18, 0.42, u0 + 0.66, 1.58, 26 - drop, 33 - drop, P_STEEL);
        box(u0 + 0.12, 0.32, u0 + 0.72, 1.68, 33 - drop, 41 - drop, P_CAST);
        // Top crown
        box(u0 + 0.02, 0.12, u0 + 0.82, 1.88, 44, 58, pal);
        // Drive motor cap
        box(u0 + 0.22, 0.56, u0 + 0.62, 1.44, 58, 66, P_DARK);
      });
      // Orange robotic transfer bridges between presses
      [0.88, 1.88].forEach(u => {
        box(u, 0.82, u + 0.22, 1.18, 16, 26, P_ORANGE);
      });
      lamp = signalTower(2.80, 0.24, 58, frame === 1 ? 'red' : 'green');
    } else if (sprKey === 'giga_cast') {
      // 3x2 Giga-Casting Mega Die-Casting Machine (platens, tie-bars, furnace & robot)
      shadow(0.04, 0.04, effW - 0.04, effH - 0.04, 0.34);
      abBox(0.04, 0.04, effW - 0.04, effH - 0.04, 0, 7, P_DARK);
      if (rot === 0) hazardLeft(0.08, 2.92, 1.965, 1, 5, 16);
      else hazardRight(0.08, 2.92, 1.965, 1, 5, 16);
      // Giant fixed & moving platens + extreme tie bars
      box(0.18, 0.20, 0.56, 1.80, 7, 56, P_CAST);
      box(0.96, 0.20, 1.32, 1.80, 7, 56, P_TEAL);
      box(1.62, 0.24, 1.96, 1.76, 7, 52, P_DARK);
      // Huge tie bars
      [[0.24, 0.24], [0.24, 1.64]].forEach(([_, v]) => {
        box(0.18, v, 1.96, v + 0.14, 14, 20, P_IVORY);
        box(0.18, v, 1.96, v + 0.14, 42, 48, P_IVORY);
      });
      // Center giant aluminum die core
      const openOff = frame === 1 ? 0 : 0.12;
      box(0.56, 0.52, 0.96 - openOff, 1.48, 16, 44, P_STEEL);
      // Molten aluminum holding furnace & dosing sleeve
      box(2.04, 0.24, 2.86, 1.18, 7, 34, P_CAST);
      const mAb = toAB(2.14, 0.34, 2.76, 1.08);
      topQuad(mAb.a0, mAb.b0, mAb.a1, mAb.b1, 34.3, '#f97316', '#7c2d12');
      // Take-out orange robot arm on front right
      box(2.16, 1.32, 2.66, 1.78, 7, 16, P_DARK);
      box(2.26, 1.42, 2.56, 1.68, 16, 42, P_ORANGE);
      box(1.76, 1.42, 2.46, 1.68, 36, 44, P_ORANGE);
      lamp = signalTower(0.30, 0.26, 56, frame === 1 ? 'red' : 'green');
    }

    return lamp;
  }

  function getFacilityCanvas(sprKey, rot = 0, frame = 0) {
    const key = `${sprKey}:${rot ? 1 : 0}:${frame ? 1 : 0}`;
    if (facCanvasCache.has(key)) return facCanvasCache.get(key);

    const dims = {
      cad: [1, 1], mc: [1, 1], polish: [1, 1], press: [1, 1], shelf: [1, 1],
      plant: [1, 1], vending: [1, 1], die_yard: [1, 1], weld: [1, 1],
      wire: [2, 1], cae: [2, 1], mc5: [2, 1], cmm: [2, 1], heat_furnace: [2, 1],
      spotting_press: [2, 2], gantry_mc: [2, 2], servo: [2, 2], smart_line: [2, 2],
      tandem_press: [3, 2], giga_cast: [3, 2]
    };
    const [mw, mh] = dims[sprKey] || [1, 1];
    const effW = rot ? mh : mw;
    const effH = rot ? mw : mh;

    const maxH = (effW + effH >= 5) ? 90 : ((effW >= 2 && effH >= 2) ? 86 : 56);
    const padX = 12, padTop = maxH + 6, padBot = 10;
    const minOffX = -effH * ISO_HW;
    const maxOffX = effW * ISO_HW;
    const w = Math.ceil((maxOffX - minOffX) + padX * 2);
    const h = Math.ceil((effW + effH) * ISO_HH + padTop + padBot);
    const ox = Math.round(-minOffX + padX);
    const oy = Math.round(padTop);

    const entry = { canvas: null, w, h, anchorX: ox, anchorY: oy, lampX: ox, lampY: oy - 24, effW, effH };
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const c = cv.getContext('2d');
      c.imageSmoothingEnabled = false;
      const lamp = drawFacilityModel(c, sprKey, ox, oy, rot ? 1 : 0, frame ? 1 : 0);
      entry.canvas = cv;
      entry.lampX = lamp.x;
      entry.lampY = lamp.y;
    }
    facCanvasCache.set(key, entry);
    return entry;
  }

  /* ==================== HIGH-RES WORKER & PORTRAIT SPRITES ==================== */
  const SPR_FLOPPY = [
    '.KKKKKKKKKK.','KBBWWWWWWBBK','KBBWWKKWWBBK','KBBWWKKWWBBK','KBBWWWWWWBBK','KBBBBBBBBBBK',
    'KBBLLLLLLBBK','KBBWWWWWWBBK','KBBWBBBBWBBK','KBBWWWWWWBBK','KBBBBBBBBBBK','.KKKKKKKKKK.'
  ];
  const PAL_FLOPPY = { K:'#162c54', B:'#2f6fd6', W:'#ffffff', L:'#9ac8ff' };

  const SPR_SEC = [
    '....KKKKKK....','...KBBBBBBK...','...KBSSSSBK...','...KBSKKSBK...','....KSSSSK....',
    '...KPPPPPPK...','.KKKKKKKKKKKK.','KDDDDDDDDDDDDK','KDLLDDDDDDLLDK','KDDDDDDDDDDDDK','.KKKKKKKKKKKK.'
  ];
  const PAL_SEC = { K:'#2b1e16', B:'#7a4522', S:'#ffe0b8', P:'#e85d75', D:'#8c5a32', L:'#c28c5c' };

  const SPR_SALES = [
    '..KKKKKKKK..','.KHHHHHHHHK.','KHHHHHHHHHHK','.KKKKKKKKKK.','.KSSSSSSSWK.','.KSKSSSSKSK.',
    '..KSSMMSSK..','.KBBBBBBBBK.','KBBRRWWWBBBK','KBSBBBBBBBSK','.KDDKKDDKK..','.KDD..DDK...','.KKK..KKK...'
  ];
  const PAL_SALES_NORM = { K:'#18181b', H:'#334155', S:'#ffdfb8', W:'#ffdfb8', M:'#7c2d12', B:'#334155', R:'#dc2626', D:'#1e293b' };
  const PAL_SALES_SWEAT = { K:'#18181b', H:'#334155', S:'#ffdfb8', W:'#38bdf8', M:'#1e293b', B:'#334155', R:'#dc2626', D:'#1e293b' };

  const SPR_CLIENT = [
    '.KKKKKKKKKK.','KWWWWWWWWWAK','KWWWWWWWWWWK','.KKKKKKKKKK.','.KGGGGGGGGK.','.KGSKSSKSGK.',
    '..KSSSSSSK..','.KCCCCCCCTK.','KCCCWWWWCTCK','KSCCCCCCCBSK','.KPPKKPPKK..','.KPP..PPK...','.KKK..KKK...'
  ];
  const PAL_CLIENT = { K:'#111827', W:'#f8fafc', A:'#2563eb', G:'#38bdf8', S:'#f5d0a9', C:'#1e3a8a', T:'#eab308', B:'#92400e', P:'#1f2937' };

  // Higher-density 14x19 Kairosoft-style factory craftsman sprites (frame A / B)
  const SPR_WORKER_A = [
    '....KKKKKK....',
    '...KHHHHHHK...',
    '..KHHHHHHHHK..',
    '.KHHLLHHLLHHK.',
    '.KKKKKKKKKKKK.',
    '..KSSSSSSSSK..',
    '..KSGGSSGGSK..',
    '..KSSSSSSSSK..',
    '...KSSMMSSK...',
    '..KKKKKKKKKK..',
    '.KUUUWWWWUUUK.',
    'KUUUUBWWBUUUUK',
    'KSSUUUUUUUUSSK',
    '.KKUYYYYYYUKK.',
    '..KPPPPPPPPK..',
    '..KPPP..PPPK..',
    '..KPPP..PPPK..',
    '..KDDK..KDDK..',
    '..KKKK..KKKK..'
  ];
  const SPR_WORKER_B = [
    '....KKKKKK....',
    '...KHHHHHHK...',
    '..KHHHHHHHHK..',
    '.KHHLLHHLLHHK.',
    '.KKKKKKKKKKKK.',
    '..KSSSSSSSSK..',
    '..KSGGSSGGSK..',
    '..KSSSSSSSSK..',
    '...KSSMMSSK...',
    '..KKKKKKKKKK..',
    '.KUUUWWWWUUUK.',
    'KSSUUBWWBUUSSK',
    '.KUUUUUUUUUUK.',
    '..KUYYYYYYUK..',
    '..KPPPPPPPPK..',
    '...KPP..PPK...',
    '..KPPK..KPPK..',
    '..KDDK..KDDK..',
    '..KKK....KKK..'
  ];

  const SPR_FIRE = [
    '....RR....','...ROOR...','..ROYYOR..','.ROYYYYOR.','.RYYWWYYR.','ROYYWWYYOR','ROYYYYYYOR','.ROYYYYOR.','..ROOOOR..','...RRRR...'
  ];
  const PAL_FIRE = { R:'#e62e1e', O:'#ff801a', Y:'#ffe033', W:'#ffffff' };

  const SPR_ICO_NEW = [
    '..KKKKKKKK..','.KYYYYYYYYK.','.KYWYYYYWYK.','.KYYYYYYYYK.','.KYYKKKKYYK.',
    '.KYYKWWKYYK.','.KYYKKKKYYK.','.KYYYYYYYYK.','.KYWWWWWWYK.','.KYYYYYYYYK.',
    '.KBBBBBBBBK.','..KKKKKKKK..'
  ];
  const PAL_ICO_NEW = { K:'#261400', Y:'#f59e0b', W:'#fff7cc', B:'#b45309' };

  const SPR_ICO_SPOT = [
    '....KKKK....','...KGGGGK...','..KGWGGWGK..','..KGGGGGGK..','...KKGGKK...',
    '....KGGK....','...KBBBBK...','...KBWWBK...','...KBBBBK...','...KBBBBK...',
    '...KBBBBK...','....KKKK....'
  ];
  const PAL_ICO_SPOT = { K:'#1e293b', G:'#94a3b8', W:'#f8fafc', B:'#2563eb' };

  const SPR_ICO_STAFF = [
    '...KKKKKK...','..KYYYYYYK..','.KYYYYYYYYK.','.KKKKKKKKKK.','..KSSSSSSK..',
    '..KSKSSKSK..','..KSSSSSSK..','.KKUUUUUUKK.','KUUUWWWWUUUK','KSUUUUUUUUSK',
    '..KPPKKPPK..','..KKK..KKK..'
  ];
  const PAL_ICO_STAFF = { K:'#1e293b', Y:'#facc15', S:'#ffdfb8', U:'#2563eb', W:'#ffffff', P:'#334155' };

  const SPR_ICO_EQUIP = [
    '.KKK....KKK.','.KRK.KKKKRK.','.KRKKRRRRRK.','.KRRRRRRRRK.','KKKKKWWKKKKK',
    'KBBBBBBBBBBK','KBWWBWWBWWBK','KBBBBBBBBBBK','KDDDDDDDDDDK','KDYYKYYKYYDK',
    'KDDDDDDDDDDK','KKKKKKKKKKKK'
  ];
  const PAL_ICO_EQUIP = { K:'#1e293b', R:'#dc2626', W:'#f8fafc', B:'#3b82f6', D:'#334155', Y:'#facc15' };

  const SPR_ICO_INFO = [
    '.KKKKKKKKKK.','KBBWWWWWWWWK','KBBWBBBBBBWK','KBBWWWWWWWWK','KBBWBBBBBBWK',
    'KBBWWWWWWWWK','KBBWBBBBBBWK','KBBWWWWWWWWK','KBBWWWWWWWWK','KBBBBBBBBBBK',
    'KLLLLLLLLLLK','.KKKKKKKKKK.'
  ];
  const PAL_ICO_INFO = { K:'#14284f', B:'#2563eb', W:'#ffffff', L:'#93c5fd' };

  const SPR_ICO_BUG = [
    '..K......K..','...K.KK.K...','..KRRRRRRK..','.KRRWRRWRRK.','.KRRKRRKRRK.',
    'KRRRRRRRRRRK','KRRKKKKKKRRK','K.KRRRRRRK.K','...K.KK.K...','..K..KK..K..',
    '............','............'
  ];
  const PAL_ICO_BUG = { K:'#450a0a', R:'#e02828', W:'#ffffff' };

  function initStaticPixelIcons() {
    if (typeof document === 'undefined') return;
    const rpC = document.getElementById('rp-icon');
    if (rpC) { const c = rpC.getContext('2d'); c.imageSmoothingEnabled = false; drawSprite(c, SPR_FLOPPY, PAL_FLOPPY, 8, 14, 1); }
    const secC = document.getElementById('sec-mini');
    if (secC) { const c = secC.getContext('2d'); c.imageSmoothingEnabled = false; drawSprite(c, SPR_SEC, PAL_SEC, 14, 22, 2); }
    const secLive = document.getElementById('sec-live');
    if (secLive) { const c = secLive.getContext('2d'); c.imageSmoothingEnabled = false; drawSprite(c, SPR_SEC, PAL_SEC, 14, 22, 2); }
    [['ico-new', SPR_ICO_NEW, PAL_ICO_NEW], ['ico-spot', SPR_ICO_SPOT, PAL_ICO_SPOT],
     ['ico-staff', SPR_ICO_STAFF, PAL_ICO_STAFF], ['ico-equip', SPR_ICO_EQUIP, PAL_ICO_EQUIP],
     ['ico-info', SPR_ICO_INFO, PAL_ICO_INFO], ['ico-bug', SPR_ICO_BUG, PAL_ICO_BUG]].forEach(([id, spr, pal]) => {
      const el = document.getElementById(id);
      if (el) { const c = el.getContext('2d'); c.imageSmoothingEnabled = false; c.clearRect(0, 0, 12, 12); drawSprite(c, spr, pal, 6, 12, 1); }
    });
  }

  const SFX = {
    ctx: null, muted: false, bgmOn: false, bgmTimer: null, bgmStep: 0, bgmMode: 'normal',
    unlock() {
      if (typeof window === 'undefined') return;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone(freq, dur, type = 'square', vol = 0.06, slide = 0) {
      if (this.muted || typeof window === 'undefined') return;
      this.unlock();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, now);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), now + dur);
      g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(now); o.stop(now + dur);
    },
    setBgmMode(mode) {
      if (this.bgmMode === mode) return;
      this.bgmMode = mode;
      if (this.bgmOn) this._startBgmLoop();
    },
    _startBgmLoop() {
      const tracks = {
        normal: { mel: [523,659,784,659,587,698,880,784,523,659,784,1046,880,784,659,587], bass: [131,131,147,147,165,165,196,196], tempo: 260, wave: 'triangle' },
        crisis: { mel: [440,415,440,523,392,370,392,466,349,330,349,440,330,294,330,392], bass: [110,110,98,98,87,87,82,82], tempo: 210, wave: 'square' },
        award:  { mel: [523,659,784,1046,784,1046,1175,1319,1046,880,784,880,1046,1319,1568,1319], bass: [131,165,196,262,175,196,262,196], tempo: 220, wave: 'triangle' }
      };
      const tr = tracks[this.bgmMode] || tracks.normal;
      clearInterval(this.bgmTimer);
      this.bgmTimer = setInterval(() => {
        if (this.muted || !this.bgmOn) return;
        const n = tr.mel[this.bgmStep % tr.mel.length];
        const b = tr.bass[Math.floor(this.bgmStep / 2) % tr.bass.length];
        this.tone(n, 0.13, tr.wave, 0.025);
        if (this.bgmStep % 2 === 0) this.tone(b, 0.2, 'square', 0.013);
        this.bgmStep++;
      }, tr.tempo);
    },
    toggleBgm() {
      this.bgmOn = !this.bgmOn;
      if (this.bgmOn) { this.unlock(); this._startBgmLoop(); }
      else clearInterval(this.bgmTimer);
    },
    tap() { this.tone(720, 0.045, 'square', 0.045); },
    build() { this.tone(240, 0.06, 'square', 0.07, 160); setTimeout(() => this.tone(480, 0.08, 'square', 0.07), 55); },
    pop() { this.tone(540 + Math.random()*240, 0.06, 'triangle', 0.055, 200); },
    coin() { this.tone(988, 0.07, 'square', 0.055); setTimeout(() => this.tone(1319, 0.14, 'square', 0.055), 70); },
    bug() { this.tone(175, 0.12, 'sawtooth', 0.055, -55); },
    fix() { this.tone(780, 0.06, 'triangle', 0.065, 260); },
    stamp() { this.tone(110, 0.09, 'sawtooth', 0.065, -45); },
    tick() { this.tone(880, 0.05, 'square', 0.05); },
    fanfare() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.13, 'square', 0.06), i * 80)); },
    horn() { this.tone(196, 0.24, 'sawtooth', 0.055); this.tone(247, 0.24, 'sawtooth', 0.045); setTimeout(() => { this.tone(196, 0.28, 'sawtooth', 0.055); this.tone(247, 0.28, 'sawtooth', 0.045); }, 290); },
    weld() { this.tone(1100 + Math.random()*500, 0.03, 'sawtooth', 0.02); },
    notice() { this.tone(587, 0.08, 'triangle', 0.06); setTimeout(() => this.tone(880, 0.12, 'triangle', 0.06), 90); },
    press() {
      if (this.muted || typeof window === 'undefined') return;
      this.unlock(); if (!this.ctx) return;
      this.tone(92, 0.14, 'sawtooth', 0.09, -58);
      setTimeout(() => this.tone(58, 0.1, 'triangle', 0.075, -24), 45);
    },
    spark() { this.tone(1400 + Math.random()*700, 0.035, 'square', 0.018, -400); },
    alarm() {
      this.tone(520, 0.1, 'square', 0.06, -90);
      setTimeout(() => this.tone(420, 0.14, 'square', 0.06, -90), 120);
    },
    drumroll() {
      for (let i = 0; i < 8; i++) {
        setTimeout(() => this.tone(160 + i * 18 + Math.random() * 40, 0.035, 'triangle', 0.045), i * 42);
      }
    }
  };

  KG.sprites = {
    ISO_HW, ISO_HH,
    drawSprite, drawPixelIsoDiamond, getFacilityCanvas, initStaticPixelIcons, SFX,
    SPR_FLOPPY, PAL_FLOPPY, SPR_SEC, PAL_SEC,
    SPR_SALES, PAL_SALES_NORM, PAL_SALES_SWEAT,
    SPR_CLIENT, PAL_CLIENT,
    SPR_WORKER_A, SPR_WORKER_B, SPR_FIRE, PAL_FIRE
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = KG.sprites;
  }
})();