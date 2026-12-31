(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};

  function drawSprite(ctx, grid, pal, x, y, scale = 1, alpha = 1) {
    const h = grid.length, w = grid[0].length;
    const sx = Math.floor(x - (w * scale) / 2);
    const sy = Math.floor(y - h * scale);
    ctx.globalAlpha = alpha;
    for (let r = 0; r < h; r++) {
      const row = grid[r];
      for (let c = 0; c < w; c++) {
        const ch = row[c];
        if (ch === '.' || !pal[ch]) continue;
        ctx.fillStyle = pal[ch];
        ctx.fillRect(sx + c * scale, sy + r * scale, scale, scale);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawPixelIsoDiamond(ctx, cx, cy, colA, colB, borderCol) {
    const x0 = Math.floor(cx), y0 = Math.floor(cy);
    for (let row = -7; row <= 7; row++) {
      const halfW = 15 - Math.abs(row) * 2;
      for (let dx = -halfW; dx <= halfW; dx++) {
        const isEdge = (Math.abs(dx) >= halfW - 1);
        ctx.fillStyle = (isEdge && borderCol) ? borderCol : (((x0 + dx + y0 + row) % 4 === 0) ? colB : colA);
        ctx.fillRect(x0 + dx, y0 + row, 1, 1);
      }
    }
  }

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

  // Sales manager Samejima (営業部長・鮫島)
  const SPR_SALES = [
    '..KKKKKKKK..','.KHHHHHHHHK.','KHHHHHHHHHHK','.KKKKKKKKKK.','.KSSSSSSSWK.','.KSKSSSSKSK.',
    '..KSSMMSSK..','.KBBBBBBBBK.','KBBRRWWWBBBK','KBSBBBBBBBSK','.KDDKKDDKK..','.KDD..DDK...','.KKK..KKK...'
  ];
  const PAL_SALES_NORM = { K:'#18181b', H:'#334155', S:'#ffdfb8', W:'#ffdfb8', M:'#7c2d12', B:'#334155', R:'#dc2626', D:'#1e293b' };
  const PAL_SALES_SWEAT = { K:'#18181b', H:'#334155', S:'#ffdfb8', W:'#38bdf8', M:'#1e293b', B:'#334155', R:'#dc2626', D:'#1e293b' };

  // Parent OEM production engineer Onizuka (親会社生技・鬼塚)
  const SPR_CLIENT = [
    '.KKKKKKKKKK.','KWWWWWWWWWAK','KWWWWWWWWWWK','.KKKKKKKKKK.','.KGGGGGGGGK.','.KGSKSSKSGK.',
    '..KSSSSSSK..','.KCCCCCCCTK.','KCCCWWWWCTCK','KSCCCCCCCBSK','.KPPKKPPKK..','.KPP..PPK...','.KKK..KKK...'
  ];
  const PAL_CLIENT = { K:'#111827', W:'#f8fafc', A:'#2563eb', G:'#38bdf8', S:'#f5d0a9', C:'#1e3a8a', T:'#eab308', B:'#92400e', P:'#1f2937' };

  const SPR_WORKER_A = [
    '..KKKKKK..','.KHHHHHHK.','KHHHHHHHHK','.KKKKKKKK.','.KSSSSSSK.','.KGGSSGGK.','..KSSSSK..',
    '.KUUUUUUK.','KUUUWWUUUK','KSUUUUUUSK','.KPPKKPPK.','.KPP..PPK.','.KKK..KKK.'
  ];
  const SPR_WORKER_B = [
    '..KKKKKK..','.KHHHHHHK.','KHHHHHHHHK','.KKKKKKKK.','.KSSSSSSK.','.KGGSSGGK.','..KSSSSK..',
    '.KUUUUUUK.','KSUUWWUUSK','.KUUUUUUK.','..KPKKPK..','.KPP..PPK.','.KK....KK.'
  ];

  const SPR_FIRE = [
    '....RR....','...ROOR...','..ROYYOR..','.ROYYYYOR.','.RYYWWYYR.','ROYYWWYYOR','ROYYYYYYOR','.ROYYYYOR.','..ROOOOR..','...RRRR...'
  ];
  const PAL_FIRE = { R:'#e62e1e', O:'#ff801a', Y:'#ffe033', W:'#ffffff' };

  const SPR_CAD = [
    '......KKKKKKKK........','.....KGGGGGGGGK.......','....KGCCCCCCCCGK......','....KGCWCCCCWCGK......',
    '....KGCWWWWWWCGK......','....KGCCCCCCCCGK......','....KGGGGGGGGGGK......','..KKKKKKKKKKKKKKKK....',
    '.KLLLLLLLLLLLLLLLLK...','KLLWWWWWLLBBBBLLLLLK..','KLLLLLLLLLBBBBLLLLLK..','KKKKKKKKKKKKKKKKKKKK..',
    'KDDDDDDDDDDDDDDDDDDK..','KDMMMMDDDDDDDDMMMMDK..','KDDDDDDDDDDDDDDDDDDK..','KDDKKDDDDDDDDDDKKDDK..',
    'KDDK............KDDK..','KKKK............KKKK..'
  ];
  const PAL_CAD = { K:'#261e18', G:'#b8c4d0', C:'#2b8ae0', W:'#c4f0ff', L:'#e0b070', D:'#a8743c', M:'#7d5224', B:'#4a90e2' };

  const SPR_MC = [
    '....KKKKKKKKKKKKKKKK....','...KLLLLLLLLLLLLLLLLK...','..KLLLLBBBBBBBBBBLLLLK..','.KLLLLBBBBBBBBBBBBLLLLK.',
    '.KBBBBKKKKKKKKKKKKBBBBK.','.KBBBBKDDDDDDDDDDKBBBBK.','.KBBBBKDDYYYYYYDDKBBBBK.','.KBBBBKDDYWWWWYDDKBBBBK.',
    '.KBBBBKDDDDYYDDDDKBBBBK.','.KBBBBKDDGGGGGGDDKBBBBK.','.KBBBBKKKKKKKKKKKKBBBBK.','.KBBBBBBBBBBBBBBBKCCCCK.',
    '.KBBBBBBBBBBBBBBBKCGCCK.','.KBBBBBBBBBBBBBBBKCCCCK.','.KBBBBBBBBBBBBBBBBBBBBK.','.KBBBBBBBBBBBBBBBBBBBBK.',
    '.KDDDDDDDDDDDDDDDDDDDDK.','.KDYYKKYYKKYYKKYYKKYYDK.','.KKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_MC = { K:'#182436', L:'#8ac2ff', B:'#3b7ed9', D:'#1f3654', Y:'#ffd43b', W:'#ffffff', G:'#94a3b8', C:'#2a4a78' };

  // Dedicated 5-Axis MC sprite (trunnion rotary table + signal tower)
  const SPR_MC5 = [
    '...................KRRK.','...................KGGK.','...KKKKKKKKKKKKKKKKKYYK.',
    '..KLLLLLLLLLLLLLLLLKDDK.','.KLLBBBBBBBBBBBBBBBKCCK.','.KBBWWWWKKKKKKKKWWWKCCK.',
    '.KBBKDDDDDDDDDDDDDKCKCK.','.KBBKDDCYWWWWYYCCDKCKCK.','.KBBKDDCCYYYYCCDDDKCCCK.',
    '.KBBKDDGGGGGGGGGGDKBBBK.','.KBBKDDGGLGGGGGGGDKBBBK.','.KBBKDDDDDDDDDDDDDKBBBK.',
    '.KBBKKKKKKKKKKKKKKKBBBK.','.KBBBBBBYYYYYYBBBBBBBBK.','.KBBBBBBBBBBBBBBBBBBBBK.',
    '.KDDDDDDDDDDDDDDDDDDDDK.','.KDYYKKYYKKYYKKYYKKYYDK.','.KKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_MC5 = { K:'#0f172a', R:'#ef4444', G:'#22c55e', Y:'#facc15', L:'#bfdbfe', B:'#1d4ed8', W:'#f8fafc', D:'#1e293b', C:'#38bdf8' };

  const SPR_POLISH = [
    '....KKKKK....KKKK.....','...KGGGGGK..KOOOOOK...','...KGWWWGK..KOYYOOK...','.KKKKKKKKKKKKKKKKKKKK.',
    'KLLLLLLLLLLLLLLLLLLLLK','KLLGGGGGGLLLLLBBBBLLLK','KLLGWWWWGLLLLLBBBBLLLK','KKKKKKKKKKKKKKKKKKKKKK',
    'KDDDDDDDDDDDDDDDDDDDDK','KDDKKGGGGGGGGGGGGKKDDK','KDDK.KGGGGGGGGGGK.KDDK','KDDK..KKKKKKKKKK..KDDK',
    'KDDK..............KDDK','KKKK..............KKKK'
  ];
  const PAL_POLISH = { K:'#261e18', G:'#9ca8b8', W:'#e2ecf5', O:'#e66c1a', Y:'#ffd43b', L:'#dfb072', D:'#9e6c34', B:'#475569' };

  const SPR_PRESS_UP = [
    '.....KKKKKKKKKKKKKK.....','....KRRRRRRRRRRRRRRK....','...KRRLLLLLLLLLLLLRRK...','..KRRRRRRRRRRRRRRRRRRK..',
    '..KRRRRRRRRRRRRRRRRRRK..','..KRRRKKKKKKKKKKKKRRRK..','..KRRRKGGGGGGGGGGKRRRK..','..KRRRKGGGGGGGGGGKRRRK..',
    '..KRRRKDDDDDDDDDDKRRRK..','..KRRRKDDDDDDDDDDKRRRK..','..KRRRKDDGGGGGGDDKRRRK..','..KRRRKDDGWWWWGDDKRRRK..',
    '..KRRRKKKKKKKKKKKKRRRK..','..KRRRRRRRRRRRRRRRRRRK..','.KRRRRRRRRRRRRRRRRRRRRK.','.KDDDDDDDDDDDDDDDDDDDDK.',
    '.KDYYKKYYKKYYKKYYKKYYDK.','.KKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const SPR_PRESS_DN = [
    '.....KKKKKKKKKKKKKK.....','....KRRRRRRRRRRRRRRK....','...KRRLLLLLLLLLLLLRRK...','..KRRRRRRRRRRRRRRRRRRK..',
    '..KRRRRRRRRRRRRRRRRRRK..','..KRRRKKKKKKKKKKKKRRRK..','..KRRRKDDDDDDDDDDKRRRK..','..KRRRKDDDDDDDDDDKRRRK..',
    '..KRRRKGGGGGGGGGGKRRRK..','..KRRRKGGGGGGGGGGKRRRK..','..KRRRKDDGGGGGGDDKRRRK..','..KRRRKDDYYYYYYDDKRRRK..',
    '..KRRRKKKKKKKKKKKKRRRK..','..KRRRRRRRRRRRRRRRRRRK..','.KRRRRRRRRRRRRRRRRRRRRK.','.KDDDDDDDDDDDDDDDDDDDDK.',
    '.KDYYKKYYKKYYKKYYKKYYDK.','.KKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_PRESS = { K:'#261414', R:'#d93232', L:'#ff8a8a', G:'#cbd5e1', W:'#ffffff', D:'#222b38', Y:'#ffd43b' };

  // Dedicated 1000t Servo Press sprites (heavy link-drive crown + load gauge)
  const SPR_SERVO_UP = [
    '...KKKKKKKKKKKKKKKKKK...','..KRRRRLLLLLLLLLLRRRRK..','.KRRRRRRDDDDDDDDDRRRRRK.','.KRRRDDDGCCCCCCGGDRRRRK.',
    '.KRRRDDDGCCYYCCGGDRRRRK.','.KRRRRDDDDDDDDDDDRRRRRK.','.KRRRKKKKKKKKKKKKKKRRRK.','.KRRRKGGGGGGGGGGGGKRRRK.',
    '.KRRRKGGGGGGGGGGGGKRRRK.','.KRRRKDDDDDDDDDDDDKRRRK.','.KRRRKDDGGGGGGGGDDKRRRK.','.KRRRKDDGGWWWWGGDDKRRRK.',
    '.KRRRKDDGGGGGGGGDDKRRRK.','.KRRRKKKKKKKKKKKKKKRRRK.','.KRRRRYYYYYYYYYYYYRRRRK.','.KDDDDDDDDDDDDDDDDDDDDK.',
    '.KDYYKKYYKKYYKKYYKKYYDK.','.KKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const SPR_SERVO_DN = [
    '...KKKKKKKKKKKKKKKKKK...','..KRRRRLLLLLLLLLLRRRRK..','.KRRRRRRDDDDDDDDDRRRRRK.','.KRRRDDDGCCCCCCGGDRRRRK.',
    '.KRRRDDDGCCRRCCGGDRRRRK.','.KRRRRDDDDDDDDDDDRRRRRK.','.KRRRKKKKKKKKKKKKKKRRRK.','.KRRRKDDDDDDDDDDDDKRRRK.',
    '.KRRRKDDDDDDDDDDDDKRRRK.','.KRRRKGGGGGGGGGGGGKRRRK.','.KRRRKGGGGGGGGGGGGKRRRK.','.KRRRKDDYYYYYYYYDDKRRRK.',
    '.KRRRKDDGGGGGGGGDDKRRRK.','.KRRRKKKKKKKKKKKKKKRRRK.','.KRRRRYYYYYYYYYYYYRRRRK.','.KDDDDDDDDDDDDDDDDDDDDK.',
    '.KDYYKKYYKKYYKKYYKKYYDK.','.KKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_SERVO = { K:'#181010', R:'#991b1b', L:'#fca5a5', D:'#1f2937', G:'#cbd5e1', C:'#0ea5e9', Y:'#fde047', W:'#ffffff' };

  const SPR_WIRE = [
    '...KKKKKKKKKKKKKKKK...','..KWWWWWWWWWWWWWWWWK..','.KWWTTTTTTTTTTTTTTWWK.','.KWTKKKKKKKKKKKKKKTWK.',
    '.KWTKCCCCCCCCCCCCKTWK.','.KWTKCCCWWWWWWCCCKTWK.','.KWTKCCCCYYYYCCCCKTWK.','.KWTKCCCCCCCCCCCCKTWK.',
    '.KWTKKKKKKKKKKKKKKTWK.','.KWWTTTTTTTTTTTTTTWWK.','.KWWWWWWWWWWWWWWWWWWK.','.KGGGGGGGGGGGGGGGGGGK.',
    '.KGGTTGGTTGGTTGGTTGGK.','.KKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_WIRE = { K:'#182c36', W:'#eef6fc', T:'#20a8a8', C:'#4cd6e8', Y:'#ffe033', G:'#8fa6b8' };

  // Dedicated Smart Line sprite (articulated robot arm + vision inspection cell)
  const SPR_SMART_LINE = [
    '..KKKKKKKKKKKKKKKKKK..','.KGGGGGGGGGGGGGGGGGGK.','.KGCCCCCCCCCCCCCCCCGK.','.KGCCYYYYCCOOCCCCCCGK.',
    '.KGCCCCCCCCOOKCCCCCGK.','.KGCCCCCCCCOOKKCCCCGK.','.KGCCCCCCKKKKKKKCCCGK.','.KGCCWWWWKYYYYYKWWCGK.',
    '.KGCCCCCCKKKKKKKCCCGK.','.KGGGGGGGGGGGGGGGGGGK.','.KDDDTTTTTTTTTTTTDDDK.','.KDLLDDDDDDDDDDDDLLDK.',
    '.KDDDGGGGGYYGGGGGDDDK.','.KDDDDDDDDDDDDDDDDDDK.','.KKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_SMART = { K:'#0f172a', G:'#e2e8f0', C:'#0ea5e9', Y:'#facc15', O:'#f97316', W:'#ffffff', D:'#1e293b', T:'#14b8a6', L:'#4ade80' };

  const SPR_CAE = [
    '..KKKKKKKKKKKKKK..','.KDDDDDDDDDDDDDDK.','.KDCCCCCCCCCCCCDK.','.KDCGGCCGGCCGGCDK.','.KDDDDDDDDDDDDDDK.',
    '.KDBBBBBBBBBBBBDK.','.KDBGGGBBGGGBBBDK.','.KDDDDDDDDDDDDDDK.','.KDBBBBBBBBBBBBDK.','.KDBCCCBBCYCBBDK..',
    '.KDDDDDDDDDDDDDDK.','.KDBBBBBBBBBBBBDK.','.KDBGGGBBGGGBBBDK.','.KDDDDDDDDDDDDDDK.','.KKKKKKKKKKKKKKKK.'
  ];
  const PAL_CAE = { K:'#141c2b', D:'#2c3c54', B:'#1d283a', C:'#38bdf8', G:'#4ade80', Y:'#facc15' };

  const SPR_SHELF = [
    '..KKKKKKKKKKKKKKKK..','.KLLLLLLLLLLLLLLLLK.','.KLDDRRLLBBLLGGLLDK.','.KLDDRRLLBBLLGGLLDK.',
    '.KLKKKKKKKKKKKKKKLK.','.KLDDYYLLRRLLBBLLDK.','.KLDDYYLLRRLLBBLLDK.','.KLKKKKKKKKKKKKKKLK.',
    '.KLDDGGLLYYLLGGLLDK.','.KLDDGGLLYYLLGGLLDK.','.KLLLLLLLLLLLLLLLLK.','.KDDK..........KDDK.','.KKKK..........KKKK.'
  ];
  const PAL_SHELF = { K:'#2b2016', L:'#c89054', D:'#6e4c2a', R:'#e03e3e', B:'#3b82f6', G:'#22c55e', Y:'#facc15' };

  const SPR_PLANT = [
    '...KKKKKK...','..KGGGGGGK..','.KGGLLLLGGK.','KGGLLLLLLGGK','KGGGGGGGGGGK','.KKGGGGGGKK.',
    '..KDDDDDDK..','..KBBBBBBK..','..KBBLLBBK..','..KBBBBBBK..','...KBBBBK...','...KKKKKK...'
  ];
  const PAL_PLANT = { K:'#203318', G:'#2f9e44', L:'#74e386', D:'#1b5e20', B:'#c47238' };

  const SPR_VEND = [
    '..KKKKKKKKKKKK..','.KRRRRRRRRRRRRK.','.KRWWWWWWWWWWWRK','.KRWBBWGGWRRWRK.','.KRWWWWWWWWWWWRK',
    '.KRWYYWBBWGGWRK.','.KRWWWWWWWWWWWRK','.KRRRRRRRRRRRRK.','.KRRKKKKKKKRRRK.','.KRRKDDDDDKRRRK.',
    '.KRRKKKKKKKRRRK.','.KRRRRRRRRRRRRK.','.KKKKKKKKKKKKKK.'
  ];
  const PAL_VEND = { K:'#2b1616', R:'#e03131', W:'#f8fafc', B:'#3b82f6', G:'#22c55e', Y:'#facc15', D:'#1e293b' };

  const SPR_DIEYARD = [
    '..KKKKKKKKKKKKKK..','.KLLLLLLLLLLLLLLK.','.KLSSKKSSSSKKSSLK.','.KLSSYYSSSSYYSSLK.',
    '.KLSSSSSSSSSSSSLK.','.KLKKKKKKKKKKKKLK.','.KLDDLLDDLLDDLLDK.','.KLSSKKSSSSKKSSDK.',
    '.KLSSYYSSSSYYSSDK.','.KLSSSSSSSSSSSSDK.','.KLKKKKKKKKKKKKDK.','.KBBBBBBBBBBBBBBK.',
    '.KBMMBBMMBBMMBBMK.','.KKKKKKKKKKKKKKKK.'
  ];
  const PAL_DIEYARD = { K:'#1f2937', L:'#94a3b8', S:'#cbd5e1', D:'#475569', Y:'#facc15', B:'#b47a44', M:'#7c4a1d' };

  const SPR_WELD = [
    '..KKKKKKKKKKKKKKKK..','.KOOCCCCCCCCCCCCOOK.','.KOCGGGGGGGGGGGGCOK.','.KOCGDDDDDDDDDDGCOK.',
    '.KOCGDKKKKKKKKDGCOK.','.KOCGDKBBBBBBKDGCOK.','.KOCGDKBWWWWBKDGCOK.','.KOCGDKBCYYCBKDGCOK.',
    '.KOCGDKBBBBBBKDGCOK.','.KOCGDKKKKKKKKDGCOK.','.KOOCCGGGGGGGGCCOOK.','.KRRRRDDDDDDDDYYYYK.',
    '.KRRRRDKKKKKKDYYYYK.','.KKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_WELD = { K:'#18202c', O:'#ea580c', C:'#334155', G:'#64748b', D:'#1e293b', B:'#0284c7', W:'#f0f9ff', Y:'#facc15', R:'#dc2626' };

  const SPR_GANTRY = [
    '......KKKKKKKKKKKKKKKKKKKKKKKKKK......','....KKLLLLLLLLLLLLLLLLLLLLLLLLLLKK....',
    '..KKLLLLBBBBBBBBBBBBBBBBBBBBBBBBLLKK..','.KLLLLBBBBBBBBBBBBBBBBBBBBBBBBBBBBLLK.',
    '.KBBBBKKKKKKKKKKKKKKKKKKKKKKKKKKKKBBK.','.KBBBBKDDDDDDDDYYYYYYDDDDDDDDDDDDKBBK.',
    '.KBBBBKDDDDDDDDYWWWWYDDDDDDDDDDDDKBBK.','.KBBBBKDDDDDDDDDDYYDDDDDDDDDDDDDDKBBK.',
    '.KBBBBKDDDDDDKKKKKKKKKKDDDDDDDDDDKBBK.','.KBBBBKDDDDDDKGGGGGGGGKDDDDDDDDDDKBBK.',
    '.KBBBBKDDDDDDKGGSSSSGGKDDDDDDDDDDKBBK.','.KBBBBKDDDDDDKKKKKKKKKKDDDDDDDDDDKBBK.',
    '.KBBBBKDDDDDDDDDDDDDDDDDDDDDDDDDDKBBK.','.KBBBBKKKKKKKKKKKKKKKKKKKKKKKKKKKKBBK.',
    '.KBBBBBBBBBBBBBBCCCCCCBBBBBBBBBBBBBBK.','.KBBBBBBBBBBBBBBCSCCSCBBBBBBBBBBBBBBK.',
    '.KDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDK.','.KDYYKKYYKKYYKKYYKKYYKKYYKKYYKKYYKKDK.',
    '.KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_GANTRY = { K:'#162030', L:'#93c5fd', B:'#1d4ed8', D:'#1e293b', Y:'#facc15', W:'#ffffff', G:'#94a3b8', S:'#e2e8f0', C:'#0f172a' };

  const SPR_TANDEM = [
    '.....KKKKKKKKKKKKKKKKKKKKKKKKKKKK.....','...KKRRRRRRRRRRRRRRRRRRRRRRRRRRRRKK...',
    '..KRRRRLLLLLLLLLLKKKKLLLLLLLLLLRRRRK..','.KRRRRLLLLLLLLLLLKGGKLLLLLLLLLLLRRRRK.',
    '.KRRRKKKKKKKKKKKKKGGKKKKKKKKKKKKKRRRK.','.KRRRKGGGGGGGGGGGKGGKGGGGGGGGGGGKRRRK.',
    '.KRRRKGGGGGGGGGGGKGGKGGGGGGGGGGGKRRRK.','.KRRRKDDDDDDDDDDDKYYKDDDDDDDDDDDKRRRK.',
    '.KRRRKDDGGGGGGDDDKYYKDDGGGGGGDDDKRRRK.','.KRRRKDDGWWWWGDDDKGGKDDGWWWWGDDDKRRRK.',
    '.KRRRKKKKKKKKKKKKKGGKKKKKKKKKKKKKRRRK.','.KRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRK.',
    '.KRRRRRYYYYYYYYYYYYYYYYYYYYYYYYRRRRRK.','.KDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDK.',
    '.KDYYKKYYKKYYKKYYKKYYKKYYKKYYKKYYKKDK.','.KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const SPR_TANDEM_DN = [
    '.....KKKKKKKKKKKKKKKKKKKKKKKKKKKK.....','...KKRRRRRRRRRRRRRRRRRRRRRRRRRRRRKK...',
    '..KRRRRLLLLLLLLLLKKKKLLLLLLLLLLRRRRK..','.KRRRRLLLLLLLLLLLKGGKLLLLLLLLLLLRRRRK.',
    '.KRRRKKKKKKKKKKKKKGGKKKKKKKKKKKKKRRRK.','.KRRRKDDDDDDDDDDDKGGKDDDDDDDDDDDKRRRK.',
    '.KRRRKDDDDDDDDDDDKGGKDDDDDDDDDDDKRRRK.','.KRRRKGGGGGGGGGGGKYYKGGGGGGGGGGGKRRRK.',
    '.KRRRKDDYYYYYYDDDKYYKDDYYYYYYDDDKRRRK.','.KRRRKDDGGGGGGDDDKGGKDDGGGGGGDDDKRRRK.',
    '.KRRRKKKKKKKKKKKKKGGKKKKKKKKKKKKKRRRK.','.KRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRK.',
    '.KRRRRRYYYYYYYYYYYYYYYYYYYYYYYYRRRRRK.','.KDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDK.',
    '.KDYYKKYYKKYYKKYYKKYYKKYYKKYYKKYYKKDK.','.KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK.'
  ];
  const PAL_TANDEM = { K:'#261414', R:'#c92a2a', L:'#ff8787', G:'#cbd5e1', W:'#ffffff', D:'#1f2937', Y:'#facc15' };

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

  const SPRITE_BANK = {
    cad: { up: SPR_CAD, pal: PAL_CAD },
    mc: { up: SPR_MC, pal: PAL_MC },
    mc5: { up: SPR_MC5, pal: PAL_MC5 },
    polish: { up: SPR_POLISH, pal: PAL_POLISH },
    press: { up: SPR_PRESS_UP, dn: SPR_PRESS_DN, pal: PAL_PRESS },
    servo: { up: SPR_SERVO_UP, dn: SPR_SERVO_DN, pal: PAL_SERVO },
    wire: { up: SPR_WIRE, pal: PAL_WIRE },
    smart_line: { up: SPR_SMART_LINE, pal: PAL_SMART },
    cae: { up: SPR_CAE, pal: PAL_CAE },
    shelf: { up: SPR_SHELF, pal: PAL_SHELF },
    plant: { up: SPR_PLANT, pal: PAL_PLANT },
    vending: { up: SPR_VEND, pal: PAL_VEND },
    die_yard: { up: SPR_DIEYARD, pal: PAL_DIEYARD },
    weld: { up: SPR_WELD, pal: PAL_WELD },
    gantry_mc: { up: SPR_GANTRY, pal: PAL_GANTRY },
    tandem_press: { up: SPR_TANDEM, dn: SPR_TANDEM_DN, pal: PAL_TANDEM }
  };

  function getFacilitySprite(sprKey, isDown = false) {
    const entry = SPRITE_BANK[sprKey] || SPRITE_BANK.cad;
    return { spr: (isDown && entry.dn) ? entry.dn : entry.up, pal: entry.pal };
  }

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
    drawSprite, drawPixelIsoDiamond, getFacilitySprite, initStaticPixelIcons, SFX,
    SPR_FLOPPY, PAL_FLOPPY, SPR_SEC, PAL_SEC,
    SPR_SALES, PAL_SALES_NORM, PAL_SALES_SWEAT,
    SPR_CLIENT, PAL_CLIENT,
    SPR_WORKER_A, SPR_WORKER_B, SPR_FIRE, PAL_FIRE,
    SPR_PRESS_DN, SPR_SERVO_DN, SPR_TANDEM_DN, SPRITE_BANK
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = KG.sprites;
  }
})();
