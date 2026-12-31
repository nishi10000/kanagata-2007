(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};

  // Double-density exact 2:1 integer isometric tile metrics (1 tile = 56x28 px)
  const ISO_HW = 28;
  const ISO_HH = 14;

  function hexToRgba(hex, alpha = 255) {
    if (!hex || hex[0] !== '#') return [0, 0, 0, alpha];
    const v = parseInt(hex.slice(1), 16);
    if (hex.length === 4) {
      return [((v >> 8) & 0xf) * 17, ((v >> 4) & 0xf) * 17, (v & 0xf) * 17, alpha];
    }
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff, alpha];
  }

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

  // Exact zero-gap, zero-overlap 56x28 isometric diamond tiling.
  // Lattice condition: u = dx + 2*dy, v = 2*dy - dx in [-28, 28) partitions the whole plane seamlessly.
  function drawPixelIsoDiamond(ctx, cx, cy, colA, colB, borderCol, floorId = 'normal') {
    const x0 = Math.floor(cx), y0 = Math.floor(cy);
    for (let dy = -14; dy <= 14; dy++) {
      for (let dx = -28; dx <= 28; dx++) {
        const u = dx + 2 * dy;
        const v = 2 * dy - dx;
        if (u < -28 || u >= 28 || v < -28 || v >= 28) continue;

        const isEdge = (u === -28 || u === 27 || v === -28 || v === 27);
        const edgeDist = Math.min(u + 28, 27 - u, v + 28, 27 - v);
        let col = ((x0 + dx + y0 + dy) & 7) === 0 ? colB : colA;

        if (floorId === 'safety') {
          if (edgeDist <= 3) col = '#eab308';
          else if (edgeDist === 4) col = '#334155';
          else if (Math.abs(dy) <= 1 && Math.abs(dx) <= 7) col = '#f8fafc';
          else if (isEdge) col = '#b45309';
        } else if (floorId === 'epoxy') {
          if (isEdge && borderCol) col = borderCol;
          else if (u + v === -12 || u + v === -11) col = '#b6edc0';
        } else if (floorId === 'clean') {
          if (isEdge && borderCol) col = borderCol;
          else if (u === 0 || v === 0) col = '#dbeefe';
          else if (edgeDist === 12) col = '#e6f4ff';
        } else if (isEdge && borderCol) {
          col = borderCol;
        }
        ctx.fillStyle = col;
        ctx.fillRect(x0 + dx, y0 + dy, 1, 1);
      }
    }
  }

  /* ==================== ANALYTICAL 3D Z-BUFFER ISOMETRIC RASTERIZER ==================== */
  // Orthographic 2:1 projection:
  //   px = ox + (a - b) * ISO_HW
  //   py = oy + (a + b) * ISO_HH - z
  // Exact view-depth along camera ray (da, db, dz) = (t, t, 28t):
  //   depth = a + b + z / 28  (strictly larger = closer to camera)
  function makeIsoZContext(w, h, ox, oy, rot = 0) {
    const data = new Uint8ClampedArray(w * h * 4);
    const depthBuf = new Float32Array(w * h);
    depthBuf.fill(-1e9);
    const map = (u, v) => (rot === 1 ? [v, u] : [u, v]);

    const pt = (u, v, z = 0) => {
      const [mu, mv] = map(u, v);
      return {
        x: Math.round(ox + (mu - mv) * ISO_HW),
        y: Math.round(oy + (mu + mv) * ISO_HH - z)
      };
    };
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

    function putPx(px, py, depth, rgba) {
      if (px < 0 || px >= w || py < 0 || py >= h) return;
      const idx = py * w + px;
      if (depth >= depthBuf[idx]) {
        depthBuf[idx] = depth;
        const o = idx * 4;
        data[o] = rgba[0];
        data[o + 1] = rgba[1];
        data[o + 2] = rgba[2];
        data[o + 3] = rgba[3];
      }
    }

    // Soft ground contact shadow (written at z = -0.2 so every box cleanly covers it)
    function shadow(u0, v0, u1, v1, alpha = 0.22) {
      const { a0, a1, b0, b1 } = toAB(u0, v0, u1, v1);
      const c0 = spt(a0, b0, 0), c1 = spt(a1, b0, 0), c2 = spt(a1, b1, 0), c3 = spt(a0, b1, 0);
      const minX = Math.max(0, Math.min(c0.x, c1.x, c2.x, c3.x) - 1);
      const maxX = Math.min(w - 1, Math.max(c0.x, c1.x, c2.x, c3.x) + 1);
      const minY = Math.max(0, Math.min(c0.y, c1.y, c2.y, c3.y) - 1);
      const maxY = Math.min(h - 1, Math.max(c0.y, c1.y, c2.y, c3.y) + 1);
      const saAlpha = Math.round(255 * alpha);
      for (let py = minY; py <= maxY; py++) {
        const sa = (py - oy) / ISO_HH;
        for (let px = minX; px <= maxX; px++) {
          const sb = (px - ox) / ISO_HW;
          const a = (sa + sb) * 0.5;
          const b = (sa - sb) * 0.5;
          if (a >= a0 && a <= a1 && b >= b0 && b <= b1) {
            const idx = py * w + px;
            if (depthBuf[idx] < -1e8) {
              depthBuf[idx] = -1000;
              const o = idx * 4;
              data[o] = 15; data[o + 1] = 23; data[o + 2] = 42; data[o + 3] = saAlpha;
            }
          }
        }
      }
    }

    function rasterTop(a0, b0, a1, b1, z, fillHex, edgeHex = null, hiHex = null, bias = 0) {
      const fill = hexToRgba(fillHex);
      const edge = edgeHex ? hexToRgba(edgeHex) : null;
      const hi = hiHex ? hexToRgba(hiHex) : null;
      const c0 = spt(a0, b0, z), c1 = spt(a1, b0, z), c2 = spt(a1, b1, z), c3 = spt(a0, b1, z);
      const minX = Math.max(0, Math.min(c0.x, c1.x, c2.x, c3.x) - 1);
      const maxX = Math.min(w - 1, Math.max(c0.x, c1.x, c2.x, c3.x) + 1);
      const minY = Math.max(0, Math.min(c0.y, c1.y, c2.y, c3.y) - 1);
      const maxY = Math.min(h - 1, Math.max(c0.y, c1.y, c2.y, c3.y) + 1);
      const eAB = 1 / 34;
      const eInner = 1 / 17;
      for (let py = minY; py <= maxY; py++) {
        const sa = (py - oy + z) / ISO_HH;
        for (let px = minX; px <= maxX; px++) {
          const sb = (px - ox) / ISO_HW;
          const a = (sa + sb) * 0.5;
          const b = (sa - sb) * 0.5;
          if (a < a0 || a > a1 || b < b0 || b > b1) continue;
          let col = fill;
          if (edge && (a - a0 < eAB || a1 - a < eAB || b - b0 < eAB || b1 - b < eAB)) {
            col = edge;
          } else if (hi && (a1 - a < eInner || b1 - b < eInner)) {
            col = hi;
          }
          putPx(px, py, a + b + z / 28 + bias, col);
        }
      }
    }

    function rasterLeft(a0, a1, b, z0, z1, fillHex, edgeHex = null, hiHex = null, bias = 0) {
      const fill = hexToRgba(fillHex);
      const edge = edgeHex ? hexToRgba(edgeHex) : null;
      const hi = hiHex ? hexToRgba(hiHex) : null;
      const c0 = spt(a0, b, z1), c1 = spt(a1, b, z1), c2 = spt(a1, b, z0), c3 = spt(a0, b, z0);
      const minX = Math.max(0, Math.min(c0.x, c1.x, c2.x, c3.x) - 1);
      const maxX = Math.min(w - 1, Math.max(c0.x, c1.x, c2.x, c3.x) + 1);
      const minY = Math.max(0, Math.min(c0.y, c1.y, c2.y, c3.y) - 1);
      const maxY = Math.min(h - 1, Math.max(c0.y, c1.y, c2.y, c3.y) + 1);
      const eA = 1 / 28;
      for (let px = minX; px <= maxX; px++) {
        const a = b + (px - ox) / ISO_HW;
        if (a < a0 || a > a1) continue;
        const onAEdge = (a - a0 < eA || a1 - a < eA);
        const onAHi = (a1 - a < eA * 2 && a1 - a >= eA);
        for (let py = minY; py <= maxY; py++) {
          const z = (a + b) * ISO_HH - (py - oy);
          if (z < z0 || z > z1) continue;
          let col = fill;
          if (edge && (onAEdge || z - z0 < 1.05 || z1 - z < 1.05)) col = edge;
          else if (hi && onAHi) col = hi;
          putPx(px, py, a + b + z / 28 + bias, col);
        }
      }
    }

    function rasterRight(b0, b1, a, z0, z1, fillHex, edgeHex = null, hiHex = null, bias = 0) {
      const fill = hexToRgba(fillHex);
      const edge = edgeHex ? hexToRgba(edgeHex) : null;
      const hi = hiHex ? hexToRgba(hiHex) : null;
      const c0 = spt(a, b0, z1), c1 = spt(a, b1, z1), c2 = spt(a, b1, z0), c3 = spt(a, b0, z0);
      const minX = Math.max(0, Math.min(c0.x, c1.x, c2.x, c3.x) - 1);
      const maxX = Math.min(w - 1, Math.max(c0.x, c1.x, c2.x, c3.x) + 1);
      const minY = Math.max(0, Math.min(c0.y, c1.y, c2.y, c3.y) - 1);
      const maxY = Math.min(h - 1, Math.max(c0.y, c1.y, c2.y, c3.y) + 1);
      const eB = 1 / 28;
      for (let px = minX; px <= maxX; px++) {
        const b = a - (px - ox) / ISO_HW;
        if (b < b0 || b > b1) continue;
        const onBEdge = (b - b0 < eB || b1 - b < eB);
        for (let py = minY; py <= maxY; py++) {
          const z = (a + b) * ISO_HH - (py - oy);
          if (z < z0 || z > z1) continue;
          let col = fill;
          if (edge && (onBEdge || z - z0 < 1.05 || z1 - z < 1.05)) col = edge;
          else if (hi && (b1 - b < eB * 2 && b1 - b >= eB)) col = hi;
          putPx(px, py, a + b + z / 28 + bias, col);
        }
      }
    }

    function abBox(a0, b0, a1, b1, z0, z1, pal) {
      if (pal.left) rasterLeft(a0, a1, b1, z0, z1, pal.left, pal.edge || null, pal.hi || null, 0);
      if (pal.right) rasterRight(b0, b1, a1, z0, z1, pal.right, pal.edge || null, null, 0);
      if (pal.top) rasterTop(a0, b0, a1, b1, z1, pal.top, pal.edge || null, pal.hi || null, 0);
    }

    function box(u0, v0, u1, v1, z0, z1, pal) {
      const { a0, a1, b0, b1 } = toAB(u0, v0, u1, v1);
      abBox(a0, b0, a1, b1, z0, z1, pal);
    }

    function faceLeft(a0, a1, b, z0, z1, fill, edge = null) {
      rasterLeft(a0, a1, b, z0, z1, fill, edge, null, 0.04);
    }
    function faceRight(b0, b1, a, z0, z1, fill, edge = null) {
      rasterRight(b0, b1, a, z0, z1, fill, edge, null, 0.04);
    }
    function topQuad(a0, b0, a1, b1, z, fill, edge = null) {
      rasterTop(a0, b0, a1, b1, z, fill, edge, null, 0.04);
    }

    function hazardLeft(a0, a1, b, z0, z1, steps = 8) {
      for (let i = 0; i < steps; i++) {
        const s0 = a0 + (a1 - a0) * (i / steps);
        const s1 = a0 + (a1 - a0) * ((i + 1) / steps);
        rasterLeft(s0, s1, b, z0, z1, i % 2 === 0 ? '#facc15' : '#1e293b', null, null, 0.04);
      }
    }
    function hazardRight(b0, b1, a, z0, z1, steps = 8) {
      for (let i = 0; i < steps; i++) {
        const s0 = b0 + (b1 - b0) * (i / steps);
        const s1 = b0 + (b1 - b0) * ((i + 1) / steps);
        rasterRight(s0, s1, a, z0, z1, i % 2 === 0 ? '#eab308' : '#0f172a', null, null, 0.04);
      }
    }

    // Flush Z-buffer to canvas context and return signal tower painter
    function flushTo(ctx) {
      if (typeof ImageData !== 'undefined') {
        const img = new ImageData(data, w, h);
        ctx.putImageData(img, 0, 0);
      }
    }

    function signalTowerPos(u, v, z, lit = 'green') {
      const p = pt(u, v, z);
      return { x: p.x, y: p.y, lit };
    }

    return { pt, spt, toAB, shadow, box, abBox, hazardLeft, hazardRight, faceLeft, faceRight, topQuad, flushTo, signalTowerPos };
  }

  function paintSignalTower(ctx, info) {
    if (!info || !info.isTower) return { x: info?.x || 0, y: info?.y || 0 };
    const { x, y, lit } = info;
    ctx.fillStyle = '#334155'; ctx.fillRect(x - 1, y - 3, 2, 4);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(x - 2, y - 11, 4, 9);
    ctx.fillStyle = lit === 'red' ? '#ef4444' : '#7f1d1d'; ctx.fillRect(x - 1, y - 10, 2, 2);
    ctx.fillStyle = lit === 'yellow' ? '#fde047' : '#713f12'; ctx.fillRect(x - 1, y - 7, 2, 2);
    ctx.fillStyle = lit === 'green' ? '#4ade80' : '#14532d'; ctx.fillRect(x - 1, y - 4, 2, 2);
    return { x, y: y - 10 };
  }

  /* ==================== PALETTES (unified industrial metallic tones) ==================== */
  const P_BASE  = { top: '#b0bccb', left: '#7d8c9e', right: '#5f6f82', edge: '#243244', hi: '#d9e3ee' };
  const P_MAT   = { top: '#6e7e91', left: '#4c5a6b', right: '#374252', edge: '#1e293b' };
  const P_STEEL = { top: '#cbd5e1', left: '#94a3b8', right: '#64748b', edge: '#243244', hi: '#f1f5f9' };
  const P_CAST  = { top: '#64748b', left: '#475569', right: '#334155', edge: '#0f172a', hi: '#94a3b8' };
  const P_DARK  = { top: '#334155', left: '#1e293b', right: '#0f172a', edge: '#020617', hi: '#475569' };
  const P_IVORY = { top: '#f8fafc', left: '#e2e8f0', right: '#c4d0df', edge: '#334155', hi: '#ffffff' };
  const P_IND_BLUE = { top: '#5fa4db', left: '#2c6ea8', right: '#1d4c78', edge: '#102844', hi: '#a3d3f7' };
  const P_TEAL  = { top: '#4ebfb4', left: '#238c84', right: '#16635e', edge: '#0d3633', hi: '#9ce6de' };
  const P_DEEP_TEAL = { top: '#2f8c85', left: '#1b6460', right: '#124644', edge: '#092625', hi: '#6ed4ca' };
  const P_PRESS_RED = { top: '#e06055', left: '#b8352a', right: '#8c2219', edge: '#3b0c09', hi: '#f5a59e' };
  const P_YELLOW = { top: '#fde047', left: '#eab308', right: '#b45309', edge: '#451a03', hi: '#fef9c3' };
  const P_ORANGE = { top: '#fb923c', left: '#ea580c', right: '#b43d09', edge: '#431407', hi: '#fed7aa' };
  const P_WOOD  = { top: '#e5b982', left: '#c28e54', right: '#996a38', edge: '#4d3115', hi: '#f5d7ad' };
  const P_GRANITE = { top: '#3f4754', left: '#2a303a', right: '#1b1f26', edge: '#0b0d10', hi: '#647082' };

  /* ==================== PROCEDURAL HIGH-RES MACHINE ARTISTS (Z-BUFFERED) ==================== */
  const facCanvasCache = new Map();

  const FAC_DIMS = {
    cad: [1, 1], mc: [1, 1], polish: [1, 1], press: [1, 1], shelf: [1, 1],
    plant: [1, 1], vending: [1, 1], die_yard: [1, 1], weld: [1, 1],
    wire: [2, 1], cae: [2, 1], mc5: [2, 1], cmm: [2, 1], heat_furnace: [2, 1],
    spotting_press: [2, 2], gantry_mc: [2, 2], servo: [2, 2], smart_line: [2, 2],
    tandem_press: [3, 2], giga_cast: [3, 2]
  };

  function drawFacilityModel(ctx, sprKey, w, h, ox, oy, rot, frame) {
    const iso = makeIsoZContext(w, h, ox, oy, rot);
    const { box, abBox, shadow, hazardLeft, hazardRight, faceLeft, faceRight, topQuad, flushTo, pt, toAB } = iso;

    const [mw, mh] = FAC_DIMS[sprKey] || [1, 1];
    const effW = rot === 1 ? mh : mw;
    const effH = rot === 1 ? mw : mh;

    let tower = { x: ox, y: oy - 24, isTower: false };
    const setTower = (u, v, z, lit = 'green') => {
      const p = pt(u, v, z);
      tower = { x: p.x, y: p.y, lit, isTower: true };
    };
    const setAnchor = (u, v, z) => {
      const p = pt(u, v, z);
      tower = { x: p.x, y: p.y, isTower: false };
    };

    if (sprKey === 'cad') {
      // Grounding anti-static floor mat matching tile diamond
      shadow(0.05, 0.05, 0.95, 0.95, 0.20);
      abBox(0.06, 0.06, 0.94, 0.94, 0, 2, P_BASE);
      // Desk at back, chair in front -> Z-buffer guarantees chair properly occludes desk!
      box(0.10, 0.10, 0.90, 0.48, 2, 12, P_WOOD);
      box(0.08, 0.08, 0.92, 0.50, 12, 14, { top: '#f5d7ad', left: '#c8955c', right: '#9f6e3a', edge: '#4d3115', hi: '#fff4df' });
      box(0.70, 0.50, 0.90, 0.84, 2, 12, P_STEEL); // PC tower
      // Dual widescreen 3D CAD monitors
      box(0.14, 0.14, 0.48, 0.22, 14, 27, P_DARK);
      box(0.52, 0.14, 0.86, 0.22, 14, 27, P_DARK);
      const ab1 = toAB(0.17, 0.22, 0.45, 0.22);
      const ab2 = toAB(0.55, 0.22, 0.83, 0.22);
      if (rot === 0) {
        faceLeft(ab1.a0, ab1.a1, ab1.b1, 16, 25, '#0284c7');
        faceLeft(ab1.a0 + 0.05, ab1.a1 - 0.05, ab1.b1, 18, 23, '#bae6fd');
        faceLeft(ab2.a0, ab2.a1, ab2.b1, 16, 25, '#0ea5e9');
        faceLeft(ab2.a0 + 0.04, ab2.a1 - 0.04, ab2.b1, 18, 23, '#e0f2fe');
      } else {
        faceRight(ab1.b0, ab1.b1, ab1.a1, 16, 25, '#0284c7');
        faceRight(ab1.b0 + 0.05, ab1.b1 - 0.05, ab1.a1, 18, 23, '#bae6fd');
        faceRight(ab2.b0, ab2.b1, ab2.a1, 16, 25, '#0ea5e9');
        faceRight(ab2.b0 + 0.04, ab2.b1 - 0.04, ab2.a1, 18, 23, '#e0f2fe');
      }
      // Blueprint sheet on desk
      topQuad(0.22, 0.30, 0.46, 0.44, 14, '#f8fafc', '#64748b');
      // Blue swivel chair in front
      box(0.32, 0.56, 0.56, 0.80, 2, 4, P_DARK);
      box(0.40, 0.64, 0.48, 0.72, 4, 8, P_CAST);
      box(0.28, 0.52, 0.60, 0.80, 8, 10, P_IND_BLUE);
      box(0.28, 0.74, 0.60, 0.82, 10, 19, P_IND_BLUE);
      setAnchor(0.5, 0.20, 28);
    } else if (sprKey === 'mc') {
      shadow(0.04, 0.04, 0.96, 0.96, 0.26);
      abBox(0.05, 0.05, 0.95, 0.95, 0, 5, P_CAST);
      hazardLeft(0.08, 0.92, 0.95, 1, 4, 6);
      abBox(0.08, 0.08, 0.92, 0.86, 5, 31, P_IVORY);
      abBox(0.08, 0.08, 0.92, 0.86, 25, 31, P_IND_BLUE);
      abBox(0.14, 0.14, 0.86, 0.80, 31, 35, P_STEEL);
      // Recessed window showing spindle & die block
      faceLeft(0.14, 0.60, 0.86, 9, 24, '#0f172a', '#475569');
      faceLeft(0.18, 0.56, 0.86, 11, 22, '#1e3a5f');
      faceLeft(0.30, 0.46, 0.86, 12, 16, '#cbd5e1');
      faceLeft(0.36, 0.41, 0.86, 16, 22, frame === 1 ? '#fde047' : '#94a3b8');
      // NC pendant projecting cleanly on right front
      abBox(0.64, 0.74, 0.95, 0.95, 11, 23, P_CAST);
      faceLeft(0.67, 0.92, 0.95, 15, 21, '#0284c7');
      faceLeft(0.70, 0.89, 0.95, 16, 20, '#7dd3fc');
      // Chip drawer on side
      faceRight(0.22, 0.66, 0.92, 6, 18, '#475569', '#1e293b');
      setTower(0.84, 0.18, 35, 'green');
    } else if (sprKey === 'polish') {
      shadow(0.05, 0.05, 0.95, 0.95, 0.22);
      abBox(0.06, 0.06, 0.94, 0.94, 0, 2, P_BASE);
      // Bench legs + shelf
      abBox(0.12, 0.14, 0.88, 0.86, 2, 12, P_STEEL);
      abBox(0.18, 0.20, 0.82, 0.80, 4, 10, P_DARK);
      // Black granite surface plate
      abBox(0.08, 0.10, 0.92, 0.90, 12, 16, P_GRANITE);
      // Machined die block & whetstone kit in foreground
      abBox(0.20, 0.26, 0.68, 0.72, 16, 24, P_STEEL);
      topQuad(0.26, 0.32, 0.62, 0.66, 24, '#e2e8f0', '#64748b');
      abBox(0.72, 0.24, 0.88, 0.50, 16, 20, P_ORANGE);
      abBox(0.68, 0.58, 0.86, 0.82, 16, 19, P_YELLOW);
      // Slim rear tool pegboard (Z-buffer ensures die block always stays in front)
      abBox(0.10, 0.10, 0.90, 0.16, 16, 24, P_CAST);
      faceLeft(0.16, 0.82, 0.16, 18, 22, '#3b82f6');
      setAnchor(0.5, 0.22, 26);
    } else if (sprKey === 'press') {
      // Authentic C-frame 150t tryout press (1x1) facing cleanly forward-left
      const slideDrop = frame === 1 ? 4 : 0;
      shadow(0.05, 0.05, 0.95, 0.95, 0.28);
      abBox(0.06, 0.06, 0.94, 0.94, 0, 5, P_CAST);
      hazardLeft(0.10, 0.90, 0.94, 1, 4, 6);
      // Solid rear C-frame spine
      abBox(0.18, 0.08, 0.82, 0.42, 5, 42, P_IVORY);
      abBox(0.16, 0.08, 0.84, 0.42, 30, 42, P_TEAL);
      // Bolster plate jutting forward
      abBox(0.14, 0.42, 0.86, 0.86, 5, 11, P_DARK);
      // Lower die & stamped panel
      abBox(0.24, 0.48, 0.76, 0.80, 11, 15, P_STEEL);
      topQuad(0.28, 0.52, 0.72, 0.76, 15, frame === 1 ? '#fde047' : '#e2e8f0', '#475569');
      // Moving upper ram & upper die
      abBox(0.24, 0.48, 0.76, 0.80, 21 - slideDrop, 26 - slideDrop, P_STEEL);
      abBox(0.20, 0.44, 0.80, 0.82, 26 - slideDrop, 32 - slideDrop, P_DEEP_TEAL);
      // Overhead C-frame crown & flywheel guard
      abBox(0.14, 0.08, 0.86, 0.84, 32, 42, P_TEAL);
      abBox(0.70, 0.14, 0.94, 0.42, 26, 46, P_YELLOW);
      // Two-hand button pedestal & safety light curtain posts
      abBox(0.14, 0.84, 0.32, 0.96, 5, 14, P_YELLOW);
      abBox(0.10, 0.78, 0.14, 0.84, 11, 32, P_YELLOW);
      abBox(0.86, 0.78, 0.90, 0.84, 11, 32, P_YELLOW);
      setTower(0.80, 0.18, 42, frame === 1 ? 'red' : 'yellow');
    } else if (sprKey === 'shelf') {
      shadow(0.06, 0.06, 0.94, 0.94, 0.22);
      abBox(0.06, 0.06, 0.94, 0.94, 0, 2, P_BASE);
      // Uprights
      abBox(0.12, 0.12, 0.19, 0.19, 2, 29, P_CAST);
      abBox(0.81, 0.12, 0.88, 0.19, 2, 29, P_CAST);
      abBox(0.12, 0.56, 0.19, 0.63, 2, 29, P_CAST);
      abBox(0.81, 0.56, 0.88, 0.63, 2, 29, P_CAST);
      [5, 14, 23].forEach((z, li) => {
        abBox(0.12, 0.12, 0.88, 0.63, z, z + 2, P_STEEL);
        abBox(0.20, 0.20, 0.38, 0.55, z + 2, z + 7, li % 2 === 0 ? P_PRESS_RED : P_IND_BLUE);
        abBox(0.42, 0.20, 0.59, 0.55, z + 2, z + 7, li === 1 ? P_YELLOW : P_TEAL);
        abBox(0.63, 0.20, 0.80, 0.55, z + 2, z + 7, li === 2 ? P_ORANGE : P_IND_BLUE);
      });
      abBox(0.22, 0.70, 0.78, 0.92, 2, 12, P_IND_BLUE);
      setAnchor(0.5, 0.4, 30);
    } else if (sprKey === 'plant') {
      shadow(0.14, 0.14, 0.86, 0.86, 0.20);
      // Subtle grounding tile mat so plant sits cleanly in its square
      abBox(0.10, 0.10, 0.90, 0.90, 0, 2, P_BASE);
      // Terracotta pot + soil
      abBox(0.26, 0.26, 0.74, 0.74, 2, 11, { top: '#78350f', left: '#c26938', right: '#9a4f26', edge: '#451a03', hi: '#e58e5e' });
      // Trunk
      abBox(0.44, 0.44, 0.56, 0.56, 11, 20, { top: '#78350f', left: '#6b4226', right: '#4a2c18', edge: '#2b180b' });
      // Organic crossed voxel canopy (not a flat box!)
      const leafD = { top: '#4ade80', left: '#22c55e', right: '#15803d', edge: '#0d4020', hi: '#86efac' };
      const leafL = { top: '#86efac', left: '#4ade80', right: '#16a34a', edge: '#0d4020', hi: '#bbf7d0' };
      abBox(0.16, 0.30, 0.84, 0.70, 18, 25, leafD);
      abBox(0.30, 0.16, 0.70, 0.84, 18, 25, leafD);
      abBox(0.24, 0.24, 0.76, 0.76, 24, 30, leafL);
      abBox(0.34, 0.34, 0.66, 0.66, 29, 34, { top: '#bbf7d0', left: '#86efac', right: '#22c55e', edge: '#14532d' });
      setAnchor(0.5, 0.5, 34);
    } else if (sprKey === 'vending') {
      shadow(0.08, 0.08, 0.92, 0.92, 0.24);
      abBox(0.06, 0.06, 0.94, 0.94, 0, 2, P_BASE);
      abBox(0.16, 0.16, 0.84, 0.72, 2, 33, P_PRESS_RED);
      abBox(0.14, 0.14, 0.86, 0.74, 30, 35, P_IVORY);
      faceLeft(0.22, 0.78, 0.72, 14, 28, '#f8fafc', '#475569');
      [16, 21, 25].forEach(z => {
        faceLeft(0.25, 0.37, 0.72, z, z + 3, '#3b82f6');
        faceLeft(0.40, 0.52, 0.72, z, z + 3, '#22c55e');
        faceLeft(0.55, 0.67, 0.72, z, z + 3, '#f59e0b');
        faceLeft(0.70, 0.76, 0.72, z, z + 3, '#ef4444');
      });
      faceLeft(0.24, 0.74, 0.72, 4, 10, '#1e293b', '#0f172a');
      abBox(0.18, 0.76, 0.44, 0.92, 2, 10, P_IND_BLUE);
      setAnchor(0.5, 0.45, 35);
    } else if (sprKey === 'die_yard') {
      shadow(0.05, 0.05, 0.95, 0.95, 0.24);
      abBox(0.05, 0.05, 0.95, 0.95, 0, 4, P_WOOD);
      abBox(0.12, 0.12, 0.84, 0.52, 4, 15, P_STEEL);
      abBox(0.16, 0.16, 0.80, 0.48, 15, 22, P_CAST);
      [[0.18, 0.18], [0.70, 0.18], [0.18, 0.38], [0.70, 0.38]].forEach(([u, v]) => {
        abBox(u, v, u + 0.08, v + 0.08, 22, 26, P_YELLOW);
      });
      abBox(0.24, 0.60, 0.86, 0.88, 4, 12, P_DARK);
      topQuad(0.30, 0.64, 0.80, 0.84, 12, '#94a3b8', '#334155');
      abBox(0.06, 0.82, 0.14, 0.92, 4, 14, P_YELLOW);
      setAnchor(0.5, 0.4, 24);
    } else if (sprKey === 'weld') {
      shadow(0.05, 0.05, 0.95, 0.95, 0.24);
      abBox(0.05, 0.05, 0.95, 0.95, 0, 2, P_MAT);
      abBox(0.06, 0.06, 0.88, 0.14, 2, 28, P_ORANGE);
      abBox(0.06, 0.06, 0.14, 0.88, 2, 28, P_ORANGE);
      faceLeft(0.16, 0.80, 0.14, 6, 24, '#9a3412');
      abBox(0.26, 0.28, 0.72, 0.74, 2, 11, P_CAST);
      abBox(0.34, 0.36, 0.64, 0.64, 11, 18, P_STEEL);
      if (frame === 1) topQuad(0.42, 0.44, 0.56, 0.58, 18, '#e0f2fe', '#38bdf8');
      abBox(0.76, 0.18, 0.90, 0.34, 2, 24, { top: '#86efac', left: '#15803d', right: '#14532d', edge: '#052e16' });
      abBox(0.74, 0.56, 0.94, 0.84, 2, 13, P_PRESS_RED);
      setAnchor(0.5, 0.45, 28);
    } else if (sprKey === 'wire') {
      shadow(0.04, 0.05, effW - 0.04, effH - 0.05, 0.24);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 4, P_CAST);
      box(0.08, 0.08, 1.15, 0.42, 4, 30, P_IVORY);
      box(0.14, 0.14, 0.48, 0.42, 18, 28, P_YELLOW);
      box(0.56, 0.14, 0.90, 0.42, 18, 28, P_YELLOW);
      box(0.10, 0.42, 1.15, 0.90, 4, 16, P_TEAL);
      const tAb = toAB(0.16, 0.46, 1.09, 0.86);
      topQuad(tAb.a0, tAb.b0, tAb.a1, tAb.b1, 16, '#38bdf8', '#0284c7');
      box(0.46, 0.38, 0.72, 0.64, 16, 26, P_STEEL);
      box(1.22, 0.14, 1.92, 0.88, 4, 25, P_IVORY);
      box(1.22, 0.14, 1.92, 0.88, 20, 25, P_TEAL);
      const pAb = toAB(1.36, 0.88, 1.78, 0.88);
      if (rot === 0) faceLeft(pAb.a0, pAb.a1, pAb.b1, 10, 18, '#0284c7', '#0f172a');
      else faceRight(pAb.b0, pAb.b1, pAb.a1, 10, 18, '#0284c7', '#0f172a');
      setTower(1.80, 0.24, 25, 'green');
    } else if (sprKey === 'cae') {
      shadow(0.04, 0.05, effW - 0.04, effH - 0.05, 0.24);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 3, P_DARK);
      [0.08, 0.56, 1.04].forEach((u, i) => {
        box(u, 0.10, u + 0.44, 0.58, 3, 33, P_DARK);
        const ab = toAB(u + 0.06, 0.58, u + 0.38, 0.58);
        [8, 14, 20, 26].forEach((z, row) => {
          const c = (row + i + frame) % 2 === 0 ? '#38bdf8' : '#4ade80';
          if (rot === 0) faceLeft(ab.a0, ab.a1, ab.b1, z, z + 2, c);
          else faceRight(ab.b0, ab.b1, ab.a1, z, z + 2, c);
        });
      });
      box(1.52, 0.18, 1.92, 0.88, 3, 13, P_STEEL);
      box(1.58, 0.24, 1.88, 0.72, 13, 24, P_DARK);
      const sAb = toAB(1.60, 0.72, 1.86, 0.72);
      if (rot === 0) {
        faceLeft(sAb.a0, sAb.a1, sAb.b1, 15, 22, '#22c55e');
        faceLeft(sAb.a0 + 0.05, sAb.a1 - 0.05, sAb.b1, 17, 20, '#ef4444');
      } else {
        faceRight(sAb.b0, sAb.b1, sAb.a1, 15, 22, '#22c55e');
        faceRight(sAb.b0 + 0.05, sAb.b1 - 0.05, sAb.a1, 17, 20, '#ef4444');
      }
      setTower(0.20, 0.18, 33, 'green');
    } else if (sprKey === 'mc5') {
      shadow(0.03, 0.05, effW - 0.03, effH - 0.05, 0.26);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 5, P_CAST);
      if (rot === 0) hazardLeft(0.08, 1.48, 0.94, 1, 4, 8);
      else hazardRight(0.08, 1.48, 0.94, 1, 4, 8);
      box(0.06, 0.08, 1.46, 0.88, 5, 34, P_IVORY);
      box(0.06, 0.08, 1.46, 0.88, 27, 34, P_IND_BLUE);
      box(0.14, 0.14, 1.38, 0.80, 34, 39, P_STEEL);
      const wAb = toAB(0.16, 0.88, 1.02, 0.88);
      if (rot === 0) {
        faceLeft(wAb.a0, wAb.a1, wAb.b1, 10, 25, '#0f172a', '#475569');
        faceLeft(wAb.a0 + 0.05, wAb.a1 - 0.05, wAb.b1, 12, 23, '#172e4d');
        faceLeft(wAb.a0 + 0.22, wAb.a1 - 0.22, wAb.b1, 13, 17, '#94a3b8');
        faceLeft(wAb.a0 + 0.36, wAb.a1 - 0.34, wAb.b1, 17, 23, frame === 1 ? '#fde047' : '#e2e8f0');
      } else {
        faceRight(wAb.b0, wAb.b1, wAb.a1, 10, 25, '#0f172a', '#475569');
        faceRight(wAb.b0 + 0.05, wAb.b1 - 0.05, wAb.a1, 12, 23, '#172e4d');
        faceRight(wAb.b0 + 0.22, wAb.b1 - 0.22, wAb.a1, 13, 17, '#94a3b8');
        faceRight(wAb.b0 + 0.36, wAb.b1 - 0.34, wAb.a1, 17, 23, frame === 1 ? '#fde047' : '#e2e8f0');
      }
      box(1.12, 0.72, 1.44, 0.96, 12, 26, P_CAST);
      box(1.46, 0.28, 1.90, 0.68, 5, 16, P_DARK);
      box(1.62, 0.24, 1.96, 0.74, 0, 11, P_YELLOW);
      setTower(1.32, 0.16, 39, 'green');
    } else if (sprKey === 'cmm') {
      shadow(0.04, 0.05, effW - 0.04, effH - 0.05, 0.24);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 2, P_IVORY);
      box(0.08, 0.12, 1.38, 0.88, 2, 13, P_CAST);
      box(0.08, 0.12, 1.38, 0.88, 13, 17, P_GRANITE);
      // Gantry bridge columns cleanly in front of granite & behind/around probe via Z-buffer
      box(0.56, 0.10, 0.76, 0.22, 17, 36, P_IVORY);
      box(0.56, 0.78, 0.76, 0.90, 17, 36, P_IVORY);
      box(0.54, 0.08, 0.78, 0.92, 32, 38, P_IND_BLUE);
      box(0.61, 0.44, 0.71, 0.56, 23, 32, P_STEEL);
      box(0.64, 0.47, 0.68, 0.53, 21, 23, P_PRESS_RED);
      box(0.86, 0.34, 1.18, 0.68, 17, 22, P_STEEL);
      box(1.48, 0.20, 1.92, 0.82, 2, 13, P_IVORY);
      box(1.56, 0.26, 1.86, 0.66, 13, 24, P_DARK);
      setTower(0.66, 0.16, 38, 'green');
    } else if (sprKey === 'heat_furnace') {
      shadow(0.04, 0.05, effW - 0.04, effH - 0.05, 0.26);
      abBox(0.04, 0.06, effW - 0.04, effH - 0.06, 0, 4, P_CAST);
      box(0.08, 0.14, 1.38, 0.86, 4, 10, P_DARK);
      box(0.06, 0.16, 1.40, 0.84, 10, 30, P_STEEL);
      box(0.14, 0.22, 1.32, 0.78, 30, 34, P_CAST);
      const dAb = toAB(0.14, 0.84, 0.80, 0.84);
      if (rot === 0) {
        faceLeft(dAb.a0, dAb.a1, dAb.b1, 11, 29, '#475569', '#0f172a');
        faceLeft(dAb.a0 + 0.16, dAb.a1 - 0.16, dAb.b1, 16, 24, '#f97316', '#7c2d12');
        faceLeft(dAb.a0 + 0.24, dAb.a1 - 0.24, dAb.b1, 18, 22, '#fef08a');
      } else {
        faceRight(dAb.b0, dAb.b1, dAb.a1, 11, 29, '#475569', '#0f172a');
        faceRight(dAb.b0 + 0.16, dAb.b1 - 0.16, dAb.a1, 16, 24, '#f97316', '#7c2d12');
        faceRight(dAb.b0 + 0.24, dAb.b1 - 0.24, dAb.a1, 18, 22, '#fef08a');
      }
      box(1.46, 0.14, 1.70, 0.44, 4, 32, P_TEAL);
      box(1.72, 0.14, 1.94, 0.44, 4, 32, P_TEAL);
      box(1.46, 0.52, 1.92, 0.88, 4, 24, P_CAST);
      setTower(1.80, 0.60, 24, 'yellow');
    } else if (sprKey === 'spotting_press') {
      // 2x2 Die-Spotting Press: slim rear 4-post frame + moving bolster pulled forward!
      const slideDrop = frame === 1 ? 6 : 0;
      shadow(0.04, 0.04, 1.96, 1.96, 0.28);
      abBox(0.04, 0.04, 1.96, 1.96, 0, 5, P_CAST);
      hazardLeft(0.08, 1.92, 1.96, 1, 4, 12);
      // Bolster rails extending forward
      abBox(0.26, 0.20, 1.74, 1.88, 5, 9, P_DARK);
      // Lower die slid partially out in foreground for spotting inspection
      abBox(0.40, 1.12, 1.60, 1.80, 9, 17, P_STEEL);
      topQuad(0.48, 1.20, 1.52, 1.72, 17, '#e2e8f0', '#475569');
      // Slimmer 4-post hydraulic frame (v = 0.18..1.28)
      [[0.16, 0.18], [1.60, 0.18], [0.16, 1.06], [1.60, 1.06]].forEach(([u, v]) => {
        abBox(u, v, u + 0.24, v + 0.22, 5, 48, P_IVORY);
      });
      // Upper die & platen inside opening
      abBox(0.42, 0.36, 1.58, 1.08, 28 - slideDrop, 35 - slideDrop, P_STEEL);
      abBox(0.32, 0.28, 1.68, 1.14, 35 - slideDrop, 42 - slideDrop, P_CAST);
      // Overhead teal crown + dual hydraulic cylinders
      abBox(0.12, 0.14, 1.88, 1.30, 44, 54, P_TEAL);
      abBox(0.48, 0.48, 0.86, 0.90, 54, 64, P_DARK);
      abBox(1.14, 0.48, 1.52, 0.90, 54, 64, P_DARK);
      setTower(1.80, 0.24, 54, 'green');
    } else if (sprKey === 'gantry_mc') {
      // 2x2 Gantry 5-Face MC (Z-buffer renders bridge cleanly in front of bed & behind tool)
      shadow(0.04, 0.04, 1.96, 1.96, 0.28);
      abBox(0.04, 0.04, 1.96, 1.96, 0, 5, P_CAST);
      hazardLeft(0.08, 1.92, 1.96, 1, 4, 12);
      abBox(0.28, 0.16, 1.72, 1.82, 5, 11, P_DARK);
      abBox(0.44, 0.48, 1.56, 1.58, 11, 22, P_STEEL);
      topQuad(0.56, 0.62, 1.44, 1.44, 22, '#64748b', '#1e293b');
      // Gantry twin columns & crossrail bridge
      box(0.08, 0.68, 0.34, 1.06, 5, 50, P_IND_BLUE);
      box(1.66, 0.68, 1.92, 1.06, 5, 50, P_IND_BLUE);
      box(0.06, 0.64, 1.94, 1.12, 40, 54, P_IVORY);
      box(0.06, 0.64, 1.94, 1.12, 48, 54, P_IND_BLUE);
      const ramOff = frame === 1 ? 0.22 : 0;
      box(0.76 + ramOff, 0.74, 1.10 + ramOff, 1.16, 24, 42, P_CAST);
      box(0.84 + ramOff, 0.84, 1.02 + ramOff, 1.08, 19, 24, P_YELLOW);
      // Operator console at front corner
      abBox(1.56, 1.56, 1.94, 1.94, 5, 22, P_CAST);
      faceLeft(1.60, 1.90, 1.94, 13, 20, '#38bdf8');
      setTower(1.80, 0.84, 54, 'green');
    } else if (sprKey === 'servo') {
      // 2x2 1000t Straight-Side Servo Press: authentic wide-frame silhouette (NOT a green hut!)
      const slideDrop = frame === 1 ? 8 : 0;
      shadow(0.04, 0.04, 1.96, 1.96, 0.32);
      // Concrete foundation pit rim + yellow/black safety border
      abBox(0.04, 0.04, 1.96, 1.96, 0, 5, P_CAST);
      hazardLeft(0.08, 1.92, 1.96, 1, 4, 12);
      hazardRight(0.08, 1.92, 1.96, 1, 4, 12);
      // Foreground moving bolster track & inspection apron (v = 1.44..1.90)
      abBox(0.28, 1.44, 1.72, 1.88, 5, 9, P_DARK);
      abBox(0.18, 0.22, 1.82, 1.44, 5, 13, P_DARK); // Heavy press bed
      // Lower die & gleaming automotive panel inside wide daylight opening
      abBox(0.42, 0.40, 1.58, 1.28, 13, 20, P_STEEL);
      topQuad(0.50, 0.48, 1.50, 1.20, 20, frame === 1 ? '#fde047' : '#e2e8f0', '#475569');
      // 4 sturdy straight-side corner columns (Ivory x Deep Teal — slim depth v = 0.22..1.44)
      [[0.14, 0.22], [1.56, 0.22], [0.14, 1.16], [1.56, 1.16]].forEach(([u, v]) => {
        abBox(u, v, u + 0.30, v + 0.28, 5, 52, P_IVORY);
        abBox(u + 0.04, v + 0.04, u + 0.26, v + 0.24, 5, 52, P_DEEP_TEAL);
      });
      // Guide posts inside opening
      [[0.46, 0.42], [1.46, 0.42], [0.46, 1.20], [1.46, 1.20]].forEach(([u, v]) => {
        abBox(u, v, u + 0.08, v + 0.08, 20, 32, P_IVORY);
      });
      // Moving slide (ram) & upper die
      abBox(0.42, 0.40, 1.58, 1.28, 29 - slideDrop, 36 - slideDrop, P_STEEL);
      abBox(0.32, 0.32, 1.68, 1.32, 36 - slideDrop, 46 - slideDrop, P_PRESS_RED);
      // Yellow safety light curtain pillars in front of press opening
      abBox(0.36, 1.46, 0.42, 1.52, 9, 44, P_YELLOW);
      abBox(1.58, 1.46, 1.64, 1.52, 9, 44, P_YELLOW);
      // Compact wide CROWN overhead (clearly distinct from columns & bed)
      abBox(0.12, 0.20, 1.88, 1.44, 50, 65, P_DEEP_TEAL);
      abBox(0.16, 0.24, 1.84, 1.40, 60, 65, P_IVORY);
      // Crown nameplate & load monitor strip
      faceLeft(0.34, 1.66, 1.44, 52, 58, '#0f172a', '#cbd5e1');
      faceLeft(0.40, 0.86, 1.44, 54, 56, '#38bdf8');
      faceLeft(0.98, 1.60, 1.44, 54, 56, '#fde047');
      // Twin servo motor housings on crown roof
      abBox(0.30, 0.42, 0.84, 1.06, 65, 76, P_DARK);
      abBox(1.16, 0.42, 1.70, 1.06, 65, 76, P_DARK);
      // Front safety catwalk rail
      abBox(0.14, 1.38, 1.86, 1.44, 65, 70, P_YELLOW);
      // Operator pedestal at front-left outside pit
      abBox(0.06, 1.62, 0.26, 1.88, 5, 23, P_CAST);
      faceLeft(0.09, 0.23, 1.88, 16, 21, '#38bdf8');
      setTower(1.80, 0.30, 65, frame === 1 ? 'red' : 'green');
    } else if (sprKey === 'smart_line') {
      shadow(0.04, 0.04, 1.96, 1.96, 0.26);
      abBox(0.04, 0.04, 1.96, 1.96, 0, 3, P_DARK);
      [[0.06, 0.06], [1.88, 0.06], [0.06, 1.88], [1.88, 1.88], [0.97, 0.06], [0.06, 0.97]].forEach(([u, v]) => {
        abBox(u, v, u + 0.06, v + 0.06, 3, 20, P_YELLOW);
      });
      abBox(0.06, 0.06, 1.94, 0.12, 6, 18, P_TEAL);
      abBox(0.06, 0.06, 0.12, 1.94, 6, 18, P_TEAL);
      abBox(0.24, 1.18, 1.78, 1.68, 3, 12, P_STEEL);
      topQuad(0.28, 1.24, 1.74, 1.62, 12, '#334155', '#0f172a');
      abBox(1.22, 1.12, 1.46, 1.74, 12, 30, P_IND_BLUE);
      faceLeft(1.26, 1.42, 1.74, 22, 27, '#7dd3fc');
      // 6-axis articulated robot arm
      abBox(0.68, 0.36, 1.16, 0.84, 3, 14, P_CAST);
      const reach = frame === 1 ? 0.18 : 0;
      abBox(0.76, 0.44, 1.08, 0.76, 14, 24, P_ORANGE);
      abBox(0.78, 0.46 + reach, 1.02, 0.72 + reach, 24, 42, P_ORANGE);
      abBox(0.76, 0.56 + reach, 1.06, 1.18 + reach, 36, 44, P_ORANGE);
      abBox(0.82, 1.06 + reach, 1.00, 1.24 + reach, 24, 36, P_DARK);
      setTower(1.80, 0.22, 24, 'green');
    } else if (sprKey === 'tandem_press') {
      // 3x2 Unified Industrial Tandem Press Line (Ivory + Deep Teal — 3 coherent portals!)
      const slideDrop = frame === 1 ? 6 : 0;
      shadow(0.03, 0.04, effW - 0.03, effH - 0.04, 0.32);
      abBox(0.04, 0.04, effW - 0.04, effH - 0.04, 0, 5, P_CAST);
      if (rot === 0) hazardLeft(0.08, 2.92, 1.96, 1, 4, 16);
      else hazardRight(0.08, 2.92, 1.96, 1, 4, 16);

      // Front yellow-railed inspection catwalk along v = 1.50..1.88
      box(0.08, 1.52, 2.92, 1.86, 5, 8, P_DARK);
      box(0.08, 1.84, 2.92, 1.90, 8, 15, P_YELLOW);

      // 3 unified straight-side portals along u axis (Draw / Trim / Flange)
      [0.14, 1.12, 2.10].forEach((u0, pi) => {
        // Bolster
        box(u0 + 0.06, 0.24, u0 + 0.72, 1.44, 5, 11, P_DARK);
        // Lower die & stamped panel flowing down the line
        box(u0 + 0.14, 0.42, u0 + 0.64, 1.26, 11, 17, P_STEEL);
        const pAb = toAB(u0 + 0.18, 0.48, u0 + 0.60, 1.20);
        topQuad(pAb.a0, pAb.b0, pAb.a1, pAb.b1, 17, '#e2e8f0', '#475569');
        // 4 clean columns (Ivory outside, Deep Teal core)
        [[u0 + 0.02, 0.20], [u0 + 0.58, 0.20], [u0 + 0.02, 1.24], [u0 + 0.58, 1.24]].forEach(([cu, cv]) => {
          box(cu, cv, cu + 0.18, cv + 0.22, 5, 44, P_IVORY);
        });
        // Moving slide + upper die
        const drop = (pi + frame) % 2 === 0 ? slideDrop : 0;
        box(u0 + 0.14, 0.42, u0 + 0.64, 1.26, 25 - drop, 31 - drop, P_STEEL);
        box(u0 + 0.10, 0.34, u0 + 0.68, 1.32, 31 - drop, 38 - drop, P_DEEP_TEAL);
        // Unified crown + drive unit
        box(u0, 0.18, u0 + 0.78, 1.48, 42, 54, P_DEEP_TEAL);
        box(u0 + 0.04, 0.22, u0 + 0.74, 1.44, 49, 54, P_IVORY);
        box(u0 + 0.20, 0.52, u0 + 0.58, 1.14, 54, 62, P_DARK);
      });
      // Orange robotic transfer bridges connecting the 3 presses
      [0.92, 1.90].forEach(u => {
        box(u, 0.70, u + 0.20, 0.98, 13, 24, P_ORANGE);
      });
      setTower(2.80, 0.28, 54, frame === 1 ? 'red' : 'green');
    } else if (sprKey === 'giga_cast') {
      // 3x2 Giga-Casting Mega Die-Casting Machine (Z-buffer renders tie-bars cleanly through platens!)
      shadow(0.03, 0.04, effW - 0.03, effH - 0.04, 0.32);
      abBox(0.04, 0.04, effW - 0.04, effH - 0.04, 0, 5, P_DARK);
      if (rot === 0) hazardLeft(0.08, 2.92, 1.96, 1, 4, 16);
      else hazardRight(0.08, 2.92, 1.96, 1, 4, 16);
      // Giant fixed & moving platens
      box(0.16, 0.22, 0.52, 1.76, 5, 54, P_CAST);
      box(0.96, 0.22, 1.30, 1.76, 5, 54, P_DEEP_TEAL);
      box(1.62, 0.28, 1.94, 1.70, 5, 50, P_DARK);
      // 4 massive tie bars
      [[0.26], [1.60]].forEach(([v]) => {
        box(0.12, v, 1.98, v + 0.14, 14, 20, P_IVORY);
        box(0.12, v, 1.98, v + 0.14, 40, 46, P_IVORY);
      });
      // Center giant aluminum die core
      const openOff = frame === 1 ? 0 : 0.10;
      box(0.52, 0.52, 0.96 - openOff, 1.46, 16, 42, P_STEEL);
      // Molten aluminum holding furnace
      box(2.04, 0.22, 2.86, 1.18, 5, 34, P_CAST);
      const mAb = toAB(2.14, 0.32, 2.76, 1.08);
      topQuad(mAb.a0, mAb.b0, mAb.a1, mAb.b1, 34, '#f97316', '#7c2d12');
      // Take-out orange robot arm
      box(2.16, 1.32, 2.66, 1.78, 5, 16, P_DARK);
      box(2.26, 1.42, 2.56, 1.68, 16, 42, P_ORANGE);
      box(1.76, 1.42, 2.46, 1.68, 36, 44, P_ORANGE);
      setTower(0.30, 0.28, 54, frame === 1 ? 'red' : 'green');
    }

    flushTo(ctx);
    return paintSignalTower(ctx, tower);
  }

  function getFacilityCanvas(sprKey, rot = 0, frame = 0) {
    const key = `${sprKey}:${rot ? 1 : 0}:${frame ? 1 : 0}`;
    if (facCanvasCache.has(key)) return facCanvasCache.get(key);

    const [mw, mh] = FAC_DIMS[sprKey] || [1, 1];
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
      const lamp = drawFacilityModel(c, sprKey, w, h, ox, oy, rot ? 1 : 0, frame ? 1 : 0);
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