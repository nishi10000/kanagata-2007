(() => {
  'use strict';

  const root = (typeof globalThis !== 'undefined' ? globalThis : window);
  const KG = root.KG = root.KG || {};

  const FLOOR_TYPES = [
    { id: 'normal', name: '通常床', cost: 0, a: '#e3c796', b: '#d8ba84', line: '#bd9e6b', desc: '標準コンクリート床' },
    { id: 'safety', name: '安全通路(黄線)', cost: 15, a: '#c4d0dc', b: '#b5c3d2', line: '#eab308', desc: '隣接設備の段取り効率+2%(最大+16%)・調整+1' },
    { id: 'epoxy', name: 'エポキシ防塵床(緑)', cost: 20, a: '#9edba8', b: '#8cd098', line: '#56a36a', desc: '加工・仕上・熱処理設備の摩耗-25%・加工/仕上+2' },
    { id: 'clean', name: '恒温検査室床(青)', cost: 25, a: '#bfe0f8', b: '#add4f2', line: '#6aa4d2', desc: '設計・CMM・ワイヤ・棚の精度(設)+3・不具合低減' }
  ];

  // cap: phase capacity units consumed at 1.0 per active project in that phase
  // 4-tier multi-tile hierarchy: 1x1 (small), 2x1 (rotatable medium), 2x2 (4-tile heavy), 3x2 (rotatable flagship)
  const FACILITIES = [
    // --- 1x1 (小型・初期4x4対応) ---
    { id: 'cad', name: 'CADデスク', cost: 160, w: 1, h: 1, phase: 'design', cap: 1.0, sprKey: 'cad', desc: '設計容量+1.0 / 速度＆精度UP', bonus: { des: 4 } },
    { id: 'mc', name: 'MC加工機', cost: 320, w: 1, h: 1, phase: 'machining', cap: 1.0, sprKey: 'mc', desc: '加工容量+1.0 / 速度＆生産性UP', bonus: { mac: 5 } },
    { id: 'polish', name: '仕上げ定盤', cost: 200, w: 1, h: 1, phase: 'finishing', cap: 1.0, sprKey: 'polish', desc: '仕上容量+1.0 / 磨き・型寿命UP', bonus: { fin: 4 } },
    { id: 'press', name: '小型トライプレス機', cost: 480, w: 1, h: 1, phase: 'tryout', cap: 1.0, sprKey: 'press', desc: '自社トライ解禁(賃借不要) / 成形性UP', bonus: { adj: 6 } },
    { id: 'shelf', name: '工具棚・測定具', cost: 140, w: 1, h: 1, phase: 'any', cap: 0, sprKey: 'shelf', desc: '隣接設備と相性発動・精度UP', bonus: { des: 2, mac: 2 } },
    { id: 'plant', name: '観葉植物', cost: 60, w: 1, h: 1, phase: 'any', cap: 0, sprKey: 'plant', desc: '癒やし・気力回復UP', bonus: { energy: 4 } },
    { id: 'vending', name: '自販機コーナー', cost: 120, w: 1, h: 1, phase: 'any', cap: 0, sprKey: 'vending', desc: '休憩で気力回復UP', bonus: { energy: 7 } },
    { id: 'die_yard', name: '金型ストッカー', cost: 220, w: 1, h: 1, phase: 'any', cap: 0, sprKey: 'die_yard', desc: '段取り効率・型寿命UP', bonus: { fin: 3, adj: 3 } },
    { id: 'weld', name: '肉盛り溶接ブース', cost: 380, w: 1, h: 1, phase: 'finishing', cap: 0.9, sprKey: 'weld', desc: '仕上容量+0.9 / 不具合低減＆寿命UP', bonus: { fin: 5, adj: 5 } },
    // --- 2x1 (中型専門設備・回転で1x2可) ---
    { id: 'wire', name: 'ワイヤー放電機', cost: 780, w: 2, h: 1, phase: 'machining', cap: 1.1, sprKey: 'wire', desc: '加工容量+1.1 / 精度・寿命大幅強化', bonus: { des: 5, fin: 6 } },
    { id: 'cae_soft', name: '3D-CAE解析クラスター', cost: 680, w: 2, h: 1, phase: 'design', cap: 1.4, sprKey: 'cae', desc: '設計容量+1.4 / 不具合低減＆設計UP', bonus: { adj: 8, des: 5 } },
    { id: 'mc5', name: '同時5軸MC加工機', cost: 1450, w: 2, h: 1, phase: 'machining', cap: 1.9, sprKey: 'mc5', desc: '加工容量+1.9 / 超高速・高精度', bonus: { mac: 12, des: 5 } },
    { id: 'cmm', name: '三次元測定機(CMM)室', cost: 920, w: 2, h: 1, phase: 'design', cap: 1.1, sprKey: 'cmm', desc: '設計容量+1.1 / DR・検査精度大幅UP＆外注寸法不良防止', bonus: { des: 9, adj: 6 } },
    { id: 'heat_furnace', name: '真空熱処理炉', cost: 1280, w: 2, h: 1, phase: 'finishing', cap: 1.1, sprKey: 'heat_furnace', desc: '仕上容量+1.1 / 熱処理費40%削減＆焼割れ防止・寿命UP', bonus: { fin: 8, adj: 5 } },
    // --- 2x2 (4マス大型主力設備) ---
    { id: 'spotting_press', name: 'ダイスポッティングプレス', cost: 1950, w: 2, h: 2, phase: 'finishing', cap: 2.2, sprKey: 'spotting_press', desc: '仕上容量+2.2 / 型合わせ高速化＆トライ初期不具合-1〜2', bonus: { fin: 15, adj: 10 } },
    { id: 'gantry_mc', name: '門型5面加工機', cost: 2400, w: 2, h: 2, phase: 'machining', cap: 2.5, sprKey: 'gantry_mc', desc: '加工容量+2.5 / 大物加工・生産性激増', bonus: { mac: 18, des: 7 } },
    { id: 'servo', name: '1000tサーボプレス', cost: 2800, w: 2, h: 2, phase: 'tryout', cap: 2.2, sprKey: 'servo', desc: 'トライ容量+2.2 / 成形性・量産力大幅UP', bonus: { adj: 15, fin: 6 } },
    { id: 'smart_line', name: '自社スマートセル', cost: 8500, w: 2, h: 2, phase: 'any', cap: 1.0, capMap: { design: 1.2, machining: 1.5, finishing: 1.2, tryout: 1.5 }, sprKey: 'smart_line', desc: '全工程の容量UP＆能力大幅強化！', bonus: { des: 11, mac: 11, fin: 11, adj: 11 } },
    // --- 3x2 (6マス超大型フラッグシップ・回転で2x3可) ---
    { id: 'tandem_press', name: '大型タンデムプレスライン', cost: 4400, w: 3, h: 2, phase: 'tryout', cap: 3.2, sprKey: 'tandem_press', desc: 'トライ容量+3.2 / 3連門型ラインで量産力激増', bonus: { adj: 24, fin: 12 } },
    { id: 'giga_cast', name: 'ギガキャスト大型成形機', cost: 9800, w: 3, h: 2, phase: 'tryout', cap: 3.4, capMap: { machining: 1.0, tryout: 3.4 }, sprKey: 'giga_cast', reqRd: 'giga_die_rd', desc: '超大型一体成形機！トライ容量+3.4・量産収益激増(要R&D)', bonus: { mac: 14, fin: 14, adj: 28 } }
  ];

  const FACILITY_SYNERGIES = [
    { a: 'cad', b: 'cae_soft', name: 'CAE解析連携' },
    { a: 'cad', b: 'cmm', name: 'リバース測定連携' },
    { a: 'mc', b: 'shelf', name: '精密加工ライン' },
    { a: 'mc', b: 'wire', name: '超精密マシニング' },
    { a: 'mc5', b: 'wire', name: '5軸超精密ライン' },
    { a: 'mc5', b: 'shelf', name: '高速測定連携' },
    { a: 'mc5', b: 'cmm', name: '超高精度保証ライン' },
    { a: 'press', b: 'polish', name: '高速トライライン' },
    { a: 'servo', b: 'polish', name: 'サーボ仕上げ連携' },
    { a: 'spotting_press', b: 'polish', name: '鏡面型合わせライン' },
    { a: 'spotting_press', b: 'servo', name: '高速トライ準備ライン' },
    { a: 'heat_furnace', b: 'weld', name: '熱処理・肉盛一貫工房' },
    { a: 'cad', b: 'plant', name: '癒やしの設計室' },
    { a: 'plant', b: 'vending', name: '快適リフレッシュ' },
    { a: 'die_yard', b: 'press', name: '金型段取り連携' },
    { a: 'die_yard', b: 'weld', name: '補修・保全エリア' },
    { a: 'weld', b: 'polish', name: '肉盛り仕上げライン' },
    { a: 'gantry_mc', b: 'die_yard', name: '大物加工ライン' },
    { a: 'tandem_press', b: 'die_yard', name: '量産出荷ライン' },
    { a: 'giga_cast', b: 'gantry_mc', name: 'ギガ金型マザーライン' }
  ];

  const SPECIALTY_AREAS = [
    { id: 'analysis', name: 'デジタル解析室', req: ['cad', 'cae_soft', 'shelf'], desc: '不具合大幅低減＆精度+12%', bonus: { mult: 1.12 } },
    { id: 'qa_lab', name: '恒温品質保証室', req: ['cmm', 'cae_soft', 'shelf'], desc: '寸法保証体制！全性能+16%', bonus: { mult: 1.16 } },
    { id: 'precision', name: '超精密加工工房', req: ['mc', 'wire', 'shelf'], desc: '生産性・型寿命+15%', bonus: { mult: 1.15 } },
    { id: 'tryout_bay', name: '高速トライ棟', req: ['press', 'polish', 'shelf'], desc: 'トライ解消・成形性+15%', bonus: { mult: 1.15 } },
    { id: 'die_spotting_bay', name: '大型型合わせ棟', req: ['spotting_press', 'gantry_mc', 'die_yard'], desc: '大物型合わせ極致！全性能+20%', bonus: { mult: 1.20 } },
    { id: 'refresh', name: '快適休憩コーナー', req: ['cad', 'plant', 'vending'], desc: '全社員の気力回復UP', bonus: { mult: 1.08 } },
    { id: 'smart_hub', name: '次世代マザー棟', req: ['mc5', 'servo', 'smart_line'], desc: '究極エリア！全性能+25%', bonus: { mult: 1.25 } },
    { id: 'yard_bay', name: '物流・保全ヤード', req: ['die_yard', 'weld', 'press'], desc: '段取り＆保全UP！全性能+16%', bonus: { mult: 1.16 } }
  ];

  const FACILITY_ADDONS = [
    { id: 'dual_mon', name: 'デュアル4Kモニタ', cost: 65, reqRd: null, targets: ['cad', 'cae_soft', 'cmm'], capAdd: 0.25, bonus: { des: 4 }, desc: '設計容量+0.25 / 設計+4' },
    { id: 'atc_mag', name: 'ATC工具マガジン増設', cost: 110, reqRd: null, targets: ['mc', 'mc5', 'gantry_mc'], capAdd: 0.35, bonus: { mac: 4 }, spdAdd: 0.05, desc: '加工容量+0.35 / 加工+4・速度+5%' },
    { id: 'auto_clamp', name: 'オートクランパー', cost: 120, reqRd: null, targets: ['press', 'servo', 'tandem_press', 'spotting_press'], capAdd: 0.35, bonus: { adj: 4 }, spdAdd: 0.05, desc: '容量+0.35 / 型替え高速化・調整+4' },
    { id: 'dust_unit', name: '集塵・温度制御ユニット', cost: 85, reqRd: null, targets: ['polish', 'weld', 'wire', 'heat_furnace'], capAdd: 0.25, bonus: { fin: 4 }, wearMult: 0.72, desc: '容量+0.25 / 仕上+4・摩耗-28%' },
    { id: 'thru_coolant', name: '高圧スルークーラント', cost: 160, reqRd: 'addon_coolant', targets: ['mc', 'mc5', 'gantry_mc', 'wire'], capAdd: 0.2, bonus: { mac: 6, fin: 3 }, wearMult: 0.65, toolBreakMult: 0.5, desc: '加工+6 仕上+3 / 摩耗-35%・工具折損半減' },
    { id: 'laser_probe', name: '機上レーザー測定器', cost: 190, reqRd: 'addon_coolant', targets: ['mc', 'mc5', 'gantry_mc', 'cmm'], capAdd: 0.15, bonus: { des: 7, adj: 4 }, bugMult: 0.85, desc: '設計+7 調整+4 / 不具合率-15%' },
    { id: 'die_cushion', name: '精密ダイクッション制御', cost: 240, reqRd: 'addon_servo_ctrl', targets: ['press', 'servo', 'tandem_press', 'giga_cast'], capAdd: 0.3, bonus: { adj: 9, fin: 4 }, bugMult: 0.82, desc: '容量+0.3 / 調整+9・割れ/シワ抑制' },
    { id: 'coil_feeder', name: '高速コイルフィーダー', cost: 260, reqRd: 'addon_servo_ctrl', targets: ['press', 'servo', 'tandem_press', 'giga_cast'], capAdd: 0.35, bonus: { mac: 5, fin: 4 }, stampingMult: 1.30, desc: '容量+0.35 / 社内量産収益+30%' },
    { id: 'ai_spring', name: 'AIスプリングバック補正', cost: 220, reqRd: 'addon_servo_ctrl', targets: ['cad', 'cae_soft', 'cmm', 'smart_line'], capAdd: 0.25, bonus: { des: 7, adj: 8 }, bugMult: 0.80, desc: '容量+0.25 / 設計+7 調整+8・不具合-20%' }
  ];

  const RD_TECHS = [
    { id: 'cad_std', name: '3D標準金型テンプレート', rp: 12, cost: 80, reqFactoryLv: 0, desc: '新規受注時の設計初期進捗+6%' },
    { id: 'misumi_contract', name: '標準部品の年間購買契約', rp: 15, cost: 100, reqFactoryLv: 0, desc: '標準部品発注コストを恒久25%割引' },
    { id: 'addon_coolant', name: '高圧クーラント＆機上計測', rp: 18, cost: 140, reqFactoryLv: 0, desc: '改造「スルークーラント」「機上レーザー測定器」解禁' },
    { id: 'addon_servo_ctrl', name: '精密クッション＆自動送材', rp: 22, cost: 180, reqFactoryLv: 1, desc: '改造「ダイクッション」「コイルフィーダー」「AI補正」解禁' },
    { id: 'method_tandem_rd', name: '多工程タンデム・トランスファー工法', rp: 25, cost: 200, reqFactoryLv: 0, desc: '方式「タンデム」「トランスファー」解禁＆Lv+1' },
    { id: 'tpm_kaizen', name: '予防保全(TPM)体制構築', rp: 24, cost: 160, reqFactoryLv: 0, desc: '全設備の摩耗速度-40%・点検オーバーホール費-30%' },
    { id: 'night_unmanned', name: '夜間無人マシニング運転(FMS)', rp: 30, cost: 280, reqFactoryLv: 1, desc: '加工工程の週次進捗スピード+18%' },
    { id: 'stamping_iatf', name: '量産プレス品質保証(IATF)', rp: 35, cost: 320, reqFactoryLv: 1, desc: '社内量産プレス受託の週単価+25%＆同時受託枠+1' },
    { id: 'method_hot_rd', name: 'ホットスタンプ急冷金型技術', rp: 38, cost: 360, reqFactoryLv: 2, desc: '方式「ホットスタンプ型」解禁＆熱処理割れ確率半減' },
    { id: 'outer_surface_rd', name: 'Aクラス外板サーフェス技術', rp: 28, cost: 260, reqFactoryLv: 1, desc: '外板の面ひずみ発生-25%＆大型設備保有でドアアウター受注を解禁' },
    { id: 'giga_die_rd', name: '一体成形ギガキャスト金型技術', rp: 55, cost: 600, reqFactoryLv: 2, desc: '方式「大型ダイカスト型」＆超大型設備「ギガキャスト成形機」解禁' }
  ];

  const CLIENT_RANKS = [
    { rank: 'C', min: 0, payMult: 1.0, label: '一般取引', cls: 'tag-b' },
    { rank: 'B', min: 25, payMult: 1.08, label: '認定協力', cls: 'tag-a' },
    { rank: 'A', min: 60, payMult: 1.16, label: '主力パートナー', cls: 'tag-s' },
    { rank: 'S', min: 100, payMult: 1.25, label: '戦略開発パートナー', cls: 'tag-s' }
  ];

  const CERT_LEVELS = [
    { lv: 0, name: '未取得', badge: '', cost: 0, rp: 0, reqStatSum: 0, gainAll: 0, trust: 0 },
    { lv: 1, name: '国家2級技能士', badge: '🥈2級', cost: 60, rp: 6, reqStatSum: 75, gainAll: 4, trust: 3, desc: '全能力+4 / 信頼+3 / OJT指導可能に' },
    { lv: 2, name: '国家1級技能士', badge: '🥇1級', cost: 140, rp: 12, reqStatSum: 115, gainAll: 7, trust: 6, grantsSubTrait: true, desc: '全能力+7 / 信頼+6 / 第2特性を習得！' },
    { lv: 3, name: '特級マイスター', badge: '👑特級', cost: 300, rp: 22, reqStatSum: 165, gainAll: 12, trust: 12, outputMult: 1.12, desc: '全能力+12 / 信頼+12 / 作業品質出力+12%' }
  ];

  const TRENDS = [
    { id: 'ev_boom', name: 'EV急拡大!', desc: 'バッテリーケース/フロアパン売価1.4倍', parts: ['battery', 'floor'], payMult: 1.4, costMult: 1.0 },
    { id: 'safety_reg', name: '衝突安全規制!', desc: 'Bピラー/バンパー売価1.35倍', parts: ['bpillar', 'bumper', 'sill'], payMult: 1.35, costMult: 1.0 },
    { id: 'steel_up', name: '鋼材価格高騰!', desc: '全案件の材料費+15%', parts: [], payMult: 1.0, costMult: 1.15 },
    { id: 'kei_hit', name: '軽自動車ブーム!', desc: 'ブラケット/ヒンジ/ドア売価1.3倍', parts: ['bracket', 'hinge_stay', 'inner_panel', 'door', 'hood'], payMult: 1.3, costMult: 1.0 }
  ];

  const OEMS = [
    { id: 'g1', tier: 1, makerName: '浜風軽工', name: 'G1: 浜風軽工・軟鋼(SPCC)', materialLabel: '軟鋼(SPCC)', year: 1, fee: 0, basePay: 380, bugRate: 0.14, mult: 1.0, deadlineWeeks: 11, desc: '入門向け。不具合が少なく納期も比較的穏やか' },
    { id: 'g2', tier: 2, makerName: '東都モータース', name: 'G2: 東都モータース・冷間ハイテン', materialLabel: '冷間ハイテン材', year: 2, fee: 350, basePay: 820, bugRate: 0.22, mult: 1.25, deadlineWeeks: 13, desc: '量産で順送・タンデムが活躍。部門賞の対象' },
    { id: 'g3', tier: 3, makerName: '極東プレミアム自工', name: 'G3: 極東プレミアム・アルミ外板', materialLabel: 'アルミ合金パネル', year: 4, fee: 1200, basePay: 1700, bugRate: 0.30, mult: 1.55, deadlineWeeks: 15, desc: '表面品質と割れ対策がシビア。大賞GPの対象' },
    { id: 'g4', tier: 4, makerName: '日本安全車体', name: 'G4: 日本安全車体・超ハイテン', materialLabel: '超ハイテン(980MPa+)', year: 6, fee: 2800, basePay: 3300, bugRate: 0.38, mult: 1.9, deadlineWeeks: 16, desc: 'スプリングバック多発。CAE必須' },
    { id: 'g5', tier: 5, makerName: '欧州シュタール自工', name: 'G5: 欧州シュタール・ホットスタンプ', materialLabel: 'ホットスタンプ材(SKD61型)', year: 9, fee: 5500, basePay: 5900, bugRate: 0.44, mult: 2.35, deadlineWeeks: 18, desc: '冷却水路と型寿命が鍵' },
    { id: 'g6', tier: 6, makerName: 'アルプスEV', name: 'G6: アルプスEV・ギガキャスト', materialLabel: 'ギガキャスト用大型アルミ材', year: 12, fee: 11000, basePay: 10800, bugRate: 0.50, mult: 2.9, deadlineWeeks: 20, desc: '最高単価の一体成形' }
  ];

  const TOOL_BREAK_BY_OEM = {
    g1: { headline: '標準鋼ポケット加工でエンドミル欠け！', msg: 'S50C/標準鋼ブロックのポケット荒加工中、切り粉噛みでエンドミルが欠けました！', mult: 0.85 },
    g2: { headline: 'ハイテン型荒加工でチップ欠損！', msg: 'ハイテン成形用SKD11ダイスの荒加工中、負荷急増でチップが欠損しました！', mult: 1.0 },
    g3: { headline: 'アルミR面切削でむしれ発生！', msg: 'アルミ外板型のR面高速切削中、構成刃先で仕上げ面がむしれました！', mult: 1.05 },
    g4: { headline: '超ハイテン高硬度重切削で工具折損！', msg: '超ハイテン用高硬度材(HAP/SKD11)の重切削中、超硬エンドミルが根元から折損！', mult: 1.2 },
    g5: { headline: '冷却水路ガンドリル折れ込み！', msg: '熱間ダイス鋼(SKD61)の深穴冷却水路加工中、ガンドリルが折れ込みました！', mult: 1.25 },
    g6: { headline: 'ギガキャスト入れ子深彫りで折損！', msg: '大型ダイカスト入れ子の深彫り加工中、ロングネック工具がビビり折損！', mult: 1.35 }
  };

  const METHODS = [
    { id: 'single', name: '単発・試作型', cost: 110, unlock: true },
    { id: 'prog', name: '順送型(プログレ)', cost: 210, unlock: true },
    { id: 'tandem', name: 'タンデム型', cost: 380, unlock: false },
    { id: 'transfer', name: 'トランスファー型', cost: 520, unlock: false },
    { id: 'hot', name: 'ホットスタンプ型', cost: 850, unlock: false },
    { id: 'giga', name: '大型ダイカスト型', cost: 1350, unlock: false }
  ];

  // 5-tier mold difficulty: ★1 small -> ★2 inner -> ★3 frame -> ★4 outer (A-class!) -> ★5 mega
  const PARTS = [
    // ★1 入門（小物・ステー：創業時から受注可能）
    { id: 'bracket', name: 'ブラケット', stars: 1, category: 'small', catLabel: '小物・ステー', unlock: true, payMult: 0.95, costMult: 0.85, workMult: 0.88, deadlineAdd: 0, qualReqMult: 0.88, pref: ['speed', 'cost'], hint: '量産ショット速度と低コスト化が鍵', reqText: '初期から受注可能' },
    { id: 'heatshield', name: '遮熱板', stars: 1, category: 'small', catLabel: '小物・ステー', unlock: true, payMult: 1.00, costMult: 0.90, workMult: 0.92, deadlineAdd: 0, qualReqMult: 0.92, pref: ['yield', 'cost'], hint: '薄板の材料歩留まりと原価低減が重要', reqText: '初期から受注可能' },
    { id: 'hinge_stay', name: 'ヒンジ・ペダルステー', stars: 1, category: 'small', catLabel: '小物・ステー', unlock: true, payMult: 1.08, costMult: 0.95, workMult: 0.96, deadlineAdd: 0, qualReqMult: 0.95, pref: ['dura', 'tol'], hint: '厚板抜きと穴ピッチ公差・耐久性が重要', reqText: '初期から受注可能' },
    // ★2 初級（中型インナ・機能部品）
    { id: 'inner_panel', name: 'ドアインナパネル', stars: 2, category: 'inner', catLabel: '中型インナ', unlock: false, payMult: 1.22, costMult: 1.10, workMult: 1.04, deadlineAdd: 1, qualReqMult: 1.02, pref: ['yield', 'setup'], hint: '複雑絞り形状の歩留まりと段取り性が鍵', reqText: '要:自社プレス機＋納品実績1件以上' },
    { id: 'seat', name: 'シートフレーム', stars: 2, category: 'inner', catLabel: '中型インナ', unlock: false, payMult: 1.28, costMult: 1.15, workMult: 1.06, deadlineAdd: 1, qualReqMult: 1.05, pref: ['speed', 'dura'], hint: '高サイクル量産と型寿命の両立が鍵', reqText: '要:自社プレス機＋(高速切削研修 or 納品2件)' },
    // ★3 中級（大物床板・衝突骨格：6×6工場以上必須）
    { id: 'floor', name: 'フロアパン', stars: 3, category: 'frame', catLabel: '大物・骨格', unlock: false, payMult: 1.48, costMult: 1.30, workMult: 1.14, deadlineAdd: 2, qualReqMult: 1.12, pref: ['yield', 'dura'], hint: '大判ブランク歩留まりと耐久性が重要', reqText: '要:6×6工場＋(手磨き合宿 or タンデム/トランスファー)' },
    { id: 'sill', name: 'サイドシル', stars: 3, category: 'frame', catLabel: '大物・骨格', unlock: false, payMult: 1.55, costMult: 1.32, workMult: 1.15, deadlineAdd: 2, qualReqMult: 1.15, pref: ['safety', 'tol'], hint: '側面衝突強度と組付公差精度が重要', reqText: '要:6×6工場＋信頼度30以上' },
    { id: 'bpillar', name: 'Bピラー', stars: 3, category: 'frame', catLabel: '大物・骨格', unlock: false, payMult: 1.65, costMult: 1.38, workMult: 1.18, deadlineAdd: 2, qualReqMult: 1.18, pref: ['safety', 'light'], hint: '衝突安全性と軽量化の両立が最優先', reqText: '要:6×6工場＋(CAE解析セミナー or 3D-CAE設置)' },
    { id: 'cross', name: 'クロスメンバー', stars: 3, category: 'frame', catLabel: '大物・骨格', unlock: false, payMult: 1.68, costMult: 1.40, workMult: 1.18, deadlineAdd: 2, qualReqMult: 1.18, pref: ['safety', 'dura'], hint: '骨格の衝突安全性と高硬度耐久が鍵', reqText: '要:6×6工場＋(大手工場視察 or 2×2以上大型機)' },
    { id: 'bumper', name: 'バンパービーム', stars: 3, category: 'frame', catLabel: '大物・骨格', unlock: false, payMult: 1.75, costMult: 1.42, workMult: 1.20, deadlineAdd: 2, qualReqMult: 1.20, pref: ['safety', 'speed'], hint: '耐衝撃性と量産ショット速度が必須', reqText: '要:6×6工場＋信頼度50以上' },
    // ★4 上級（Aクラス外板アウター：金型メーカーの花形！）
    { id: 'fender', name: 'フロントフェンダー', stars: 4, category: 'outer', catLabel: 'Aクラス外板', unlock: false, payMult: 1.88, costMult: 1.50, workMult: 1.22, deadlineAdd: 3, qualReqMult: 1.22, pref: ['tol', 'setup'], hint: '深いR面の面精度と段取り替え性が効く', reqText: '要:6×6工場＋優秀認定1回＋大型高精度機(5軸/門型/サーボ/スポッティング)' },
    { id: 'door', name: 'ドアアウター', stars: 4, category: 'outer', catLabel: 'Aクラス外板', unlock: false, payMult: 2.05, costMult: 1.60, workMult: 1.26, deadlineAdd: 3, qualReqMult: 1.26, pref: ['tol', 'light'], hint: '外観Aクラス面ひずみゼロと薄肉軽量化が命', reqText: '要:6×6工場＋(優秀認定2回 or 外板R&D)＋5軸/門型MC＋大型プレス/型合わせ機' },
    { id: 'hood', name: 'ボンネットアウター', stars: 4, category: 'outer', catLabel: 'Aクラス外板', unlock: false, payMult: 2.18, costMult: 1.68, workMult: 1.30, deadlineAdd: 3, qualReqMult: 1.30, pref: ['tol', 'light'], hint: '最大級外板！チリ隙間公差と鏡面面出しの極致', reqText: '要:ドアアウター解禁済＋(スポッティング/タンデム or 仕上38+/1級技能士)' },
    // ★5 最難関（次世代超大型一体）
    { id: 'battery', name: 'EVバッテリーケース', stars: 5, category: 'mega', catLabel: '超大型一体', unlock: false, payMult: 2.50, costMult: 1.85, workMult: 1.36, deadlineAdd: 4, qualReqMult: 1.36, pref: ['light', 'safety'], hint: '電費向け超大型一体成形と電池保護の最高峰', reqText: '要:8×8工場＋(欧州金型留学 or ギガキャストR&D)＋2×2以上大型機' }
  ];

  const PART_BUG_POOLS = {
    small: ['バリ発生', 'ピッチ送りズレ', '抜きダレ', 'かじり'],
    inner: ['シワ', 'バリ発生', '穴位置ズレ', 'かじり'],
    frame: ['スプリングバック', '割れ', 'ねじれ弾性回復', 'かじり'],
    outer: ['面ひずみ(ヒケ)', 'サーフェスうねり', 'シワ', 'チリ隙間不良'],
    mega: ['大型熱歪み', '充填・湯回り不良', 'スプリングバック', '面ひずみ(ヒケ)']
  };

  const COMBO_TABLE = {
    'single:bracket': 'A', 'single:heatshield': 'A', 'single:hinge_stay': 'A', 'single:inner_panel': 'A', 'single:fender': 'A', 'single:battery': 'E',
    'prog:bracket': 'S', 'prog:heatshield': 'S', 'prog:hinge_stay': 'S', 'prog:inner_panel': 'A', 'prog:seat': 'S', 'prog:door': 'E', 'prog:floor': 'E', 'prog:battery': 'E',
    'tandem:inner_panel': 'S', 'tandem:door': 'S', 'tandem:hood': 'S', 'tandem:fender': 'S', 'tandem:floor': 'A', 'tandem:bracket': 'E', 'tandem:heatshield': 'E', 'tandem:hinge_stay': 'E',
    'transfer:inner_panel': 'A', 'transfer:bpillar': 'S', 'transfer:cross': 'S', 'transfer:floor': 'S', 'transfer:sill': 'A', 'transfer:heatshield': 'E',
    'hot:bpillar': 'S', 'hot:bumper': 'S', 'hot:sill': 'S', 'hot:cross': 'A', 'hot:heatshield': 'E', 'hot:door': 'E',
    'giga:battery': 'S', 'giga:floor': 'S', 'giga:cross': 'A', 'giga:bracket': 'E', 'giga:fender': 'E', 'giga:hinge_stay': 'E', 'giga:inner_panel': 'E'
  };

  const POLICIES = [
    { id: 'normal', name: '通常製作', costMult: 1.0, spd: 1.0, qual: 1.0, rp: 1.0, deadlineDelta: 0, payMult: 1.0, desc: '標準バランス（契約納期・基準単価）' },
    { id: 'rush', name: '短納期優先', costMult: 1.15, spd: 1.35, qual: 0.88, rp: 0.9, deadlineDelta: -3, payMult: 1.12, desc: '納期-3週 / 単価+12% / 速度UP・品質やや↓' },
    { id: 'quality', name: '品質重視', costMult: 1.25, spd: 0.86, qual: 1.22, rp: 1.0, deadlineDelta: 2, payMult: 1.05, desc: '納期+2週 / 単価+5% / 品質大幅UP' },
    { id: 'research', name: '研究重視', costMult: 1.25, spd: 0.94, qual: 0.95, rp: 1.6, deadlineDelta: 1, payMult: 1.0, desc: '材料費+25% / 研究P大幅UP' },
    { id: 'budget', name: '予算増額', costMult: 1.65, spd: 1.18, qual: 1.25, rp: 1.25, deadlineDelta: 0, payMult: 1.0, desc: '材料費1.65倍 / 全性能・速度UP' }
  ];

  const TREATMENTS = [
    { id: 'none', name: '処理なし', cost: 0, duraMult: 1.0, formMult: 1.0, bugMult: 1.0, desc: '標準鋼材のまま（追加費用なし）' },
    { id: 'quench', name: '真空焼入れ・焼戻し', cost: 90, duraMult: 1.18, formMult: 1.0, bugMult: 0.92, desc: '型寿命+18% / 摩耗低減' },
    { id: 'nitride', name: 'ガス軟窒化処理', cost: 150, duraMult: 1.28, formMult: 1.05, bugMult: 0.85, desc: '型寿命+28% / かじり低減' },
    { id: 'chrome', name: '硬質クロムメッキ', cost: 180, duraMult: 1.12, formMult: 1.24, bugMult: 0.88, desc: '成形性+24% / 離型性・面品質UP' },
    { id: 'pvd', name: 'PVD/TDコーティング', cost: 280, duraMult: 1.45, formMult: 1.18, bugMult: 0.72, desc: '最強被膜！型寿命+45%・不具合-28%' }
  ];

  const STD_PARTS = [
    { id: 'guide_post', name: '精密ガイドポストセット', brand: 'ミスミィ標準', cost: 80, prec: 8, prod: 0, dura: 6, form: 0, desc: '型合わせ精度と寿命を底上げ' },
    { id: 'gas_spring', name: '高圧ガススプリング', brand: 'ミスミィ標準', cost: 150, prec: 0, prod: 4, dura: 4, form: 12, desc: '成形安定＆しわ抑え力UP' },
    { id: 'carbide_punch', name: '超硬パンチ・ダイブッシュ', brand: 'ミスミィ特選', cost: 220, prec: 6, prod: 12, dura: 12, form: 0, desc: '量産ショットに耐える超硬部品' },
    { id: 'cam_unit', name: '高精度エアカムユニット', brand: 'ミスミィ特選', cost: 320, prec: 12, prod: 10, dura: 6, form: 12, desc: '複雑形状を一発成形！全性能UP' }
  ];

  const OUTSOURCE_OPTS = [
    { id: 'local_rough', name: '近所の加工屋に粗加工外注', cost: 120, prog: 18, prec: 2, prod: 6, bugChance: 0.35, desc: '工期+18%短縮。稀に寸法ズレ(+1不具合)' },
    { id: 'pro_5ax', name: '大手専門工場に5軸外注', cost: 320, prog: 32, prec: 14, prod: 12, bugChance: 0.0, desc: '工期+32%短縮＆高精度で納品！' }
  ];

  const DIRECTIONS = [
    { id: 'tol', name: '公差精度' }, { id: 'yield', name: '歩留まり' }, { id: 'speed', name: '高速ショット' }, { id: 'dura', name: '型寿命' },
    { id: 'light', name: '薄肉軽量' }, { id: 'cost', name: 'コスト低減' }, { id: 'setup', name: '段取り性' }, { id: 'safety', name: '衝突安全性' }
  ];

  const JOBS = [
    { id: 'cad', name: 'CAD設計士', req: null },
    { id: 'mc', name: 'MCオペレーター', req: null },
    { id: 'polish', name: '仕上げ職人', req: null },
    { id: 'tryout', name: 'トライ調整員', req: null },
    { id: 'cae', name: 'CAE解析技師', req: { cad: 4, tryout: 2 } },
    { id: 'dir', name: '生産技術ディレクター', req: { mc: 4, cad: 2 } },
    { id: 'chief', name: '工場長', req: { polish: 4, mc: 2 } },
    { id: 'micron', name: 'ミクロン職人', req: { cae: 3, dir: 3, chief: 3 } }
  ];

  const PHASE_JOB_MAP = {
    design: ['cad', 'cae', 'dir', 'micron'],
    machining: ['mc', 'dir', 'chief', 'micron'],
    finishing: ['polish', 'chief', 'micron'],
    tryout: ['tryout', 'cae', 'chief', 'micron']
  };

  const STAFF_TRAITS = [
    { id: 'cad_ace', name: '図面の鬼', desc: '設計工程の精度+18%', phase: 'design', gainMult: 1.18 },
    { id: 'heavy_cut', name: '重切削マニア', desc: '加工工程の能率+18%', phase: 'machining', gainMult: 1.18 },
    { id: 'mirror', name: '鏡面の魔術師', desc: '仕上工程の品質+20%', phase: 'finishing', gainMult: 1.20 },
    { id: 'stethoscope', name: 'トライの聴診器', desc: '不具合発生率-25%', bugMult: 0.75 },
    { id: 'firefighter', name: '特急火消し役', desc: '特急・遅延案件の進捗+22%', rushSpdMult: 1.22 },
    { id: 'eco_worker', name: '省エネ職人', desc: '気力消費-35%', energyCostMult: 0.65 },
    { id: 'setup_pro', name: '段取り名人', desc: '設備渋滞ペナルティ軽減', contentionBonus: 0.15 }
  ];

  const TRAININGS = [
    { id: 'book', name: '専門書で学ぶ', cost: 40, rp: 4, stat: 'des', gain: 6, note: '設計基礎力を強化' },
    { id: 'cut', name: '高速切削研修', cost: 60, rp: 5, stat: 'mac', gain: 6, note: '★2シートフレーム解禁条件' },
    { id: 'hand', name: '手磨き合宿', cost: 60, rp: 5, stat: 'fin', gain: 6, note: '★3フロアパン解禁条件' },
    { id: 'cae_sem', name: 'CAE解析セミナー', cost: 110, rp: 8, stat: 'adj', gain: 8, note: '★3Bピラー解禁条件' },
    { id: 'tour', name: '大手工場視察', cost: 180, rp: 12, stat: 'all', gain: 5, note: '★3クロスメンバー解禁条件' },
    { id: 'abroad', name: '欧州金型留学', cost: 350, rp: 18, stat: 'all', gain: 10, note: '★5EVバッテリーケース解禁条件' }
  ];

  const FACTORIES = [
    { level: 0, name: '小さな町工場', grid: 4, maxStaff: 3, maxProjects: 2, upkeep: 28, creditLimit: -250, moveCost: 0, req: '' },
    { level: 1, name: '町工場(増築)', grid: 6, maxStaff: 4, maxProjects: 3, upkeep: 50, creditLimit: -450, moveCost: 900, req: '優秀認定1回以上' },
    { level: 2, name: '中堅金型工場', grid: 8, maxStaff: 6, maxProjects: 3, upkeep: 110, creditLimit: -800, moveCost: 2600, req: '優秀認定3回(2回目〜は★2/G2以上) または 大賞1回' },
    { level: 3, name: 'マザー工場', grid: 10, maxStaff: 8, maxProjects: 4, upkeep: 240, creditLimit: -1500, moveCost: 8500, req: '大賞受賞2回 または 優秀認定6回(4回目〜は★3/G3以上)' }
  ];

  const INITIAL_STAFF_DEFS = [
    { id: 1, name: '田中 一郎', job: 'cad', jobLv: { cad: 1 }, trait: 'cad_ace', des: 20, mac: 15, fin: 14, adj: 15, sal: 16, energy: 100, color: '#2f74d0', hat: '#ffffff', glass: '#1e3a8a', c: 0.6, r: 1.6, tc: 0.6, tr: 1.6 },
    { id: 2, name: '小林 健二', job: 'mc', jobLv: { mc: 1 }, trait: 'heavy_cut', des: 13, mac: 22, fin: 17, adj: 14, sal: 16, energy: 100, color: '#e67c19', hat: '#fde047', glass: '#1e293b', c: 1.5, r: 1.2, tc: 1.5, tr: 1.2 }
  ];

  const HIRE_POOL = [
    { name: '吉田 花子', leadStyle: 'curious', job: 'polish', trait: 'eco_worker', des: 14, mac: 14, fin: 23, adj: 18, sal: 18, hireCost: 110, color: '#259e5a', hat: '#e0f2fe', glass: '#1e293b', bio: '細かいバリ取りが得意な若手' },
    { name: '佐藤 健太', job: 'cad', trait: 'setup_pro', des: 24, mac: 14, fin: 12, adj: 16, sal: 22, hireCost: 140, color: '#2f74d0', hat: '#f8fafc', glass: '#2563eb', bio: '真面目なCADモデラー' },
    { name: '藤田 リキ', leadStyle: 'restless', job: 'mc', trait: 'firefighter', des: 12, mac: 25, fin: 16, adj: 14, sal: 22, hireCost: 150, color: '#ea580c', hat: '#1e293b', glass: '#facc15', bio: '元バイク屋で手先が器用' },
    { name: '鈴木 美咲', job: 'mc', trait: 'heavy_cut', des: 15, mac: 26, fin: 15, adj: 12, sal: 24, hireCost: 160, color: '#d94c8a', hat: '#fde047', glass: '#1e293b', bio: '工具選定にセンスあり' },
    { name: '森下 あかり', leadStyle: 'curious', job: 'cad', trait: 'cad_ace', des: 27, mac: 15, fin: 14, adj: 18, sal: 25, hireCost: 175, color: '#0ea5e9', hat: '#ffffff', glass: '#1e3a8a', bio: '3D設計が爆速の新鋭' },
    { name: '高橋 鉄男', leadStyle: 'steady', job: 'polish', trait: 'mirror', des: 12, mac: 18, fin: 28, adj: 16, sal: 26, hireCost: 180, color: '#e68a19', hat: '#ffffff', glass: '#1e293b', bio: '砥石にこだわる職人肌' },
    { name: '渡辺 匠', job: 'tryout', trait: 'stethoscope', des: 18, mac: 16, fin: 18, adj: 28, sal: 28, hireCost: 220, color: '#259e5a', hat: '#e0f2fe', glass: '#334155', bio: '音を聞いて当たりを読む' },
    { name: '木村 翔太', leadStyle: 'specialist', job: 'cad', trait: 'cad_ace', des: 32, mac: 20, fin: 14, adj: 26, sal: 34, hireCost: 340, color: '#4f46e5', hat: '#cbd5e1', glass: '#38bdf8', bio: '高専出身のCAEオタク' },
    { name: '松本 さくら', job: 'polish', trait: 'mirror', des: 18, mac: 22, fin: 36, adj: 24, sal: 38, hireCost: 420, color: '#ec4899', hat: '#fef08a', glass: '#831843', bio: '鏡面磨きの達人' },
    { name: '伊藤 剛史', job: 'mc', trait: 'heavy_cut', des: 22, mac: 38, fin: 24, adj: 20, sal: 42, hireCost: 480, color: '#7c52d9', hat: '#ffffff', glass: '#0f172a', bio: '重切削を恐れない男' },
    { name: '黒田 権蔵', leadStyle: 'steady', job: 'tryout', trait: 'firefighter', des: 22, mac: 26, fin: 30, adj: 38, sal: 45, hireCost: 540, color: '#475569', hat: '#fde047', glass: '#0f172a', bio: '叩き上げのベテラン親方' },
    { name: '山本 凛', leadStyle: 'steady', job: 'cad', trait: 'setup_pro', des: 42, mac: 22, fin: 20, adj: 30, sal: 48, hireCost: 620, color: '#149bb5', hat: '#fef08a', glass: '#1e3a8a', bio: '誤差0.01mmを許さない女史' },
    { name: '小林 鉄丸', job: 'mc', trait: 'heavy_cut', des: 26, mac: 48, fin: 30, adj: 28, sal: 56, hireCost: 780, color: '#1d4ed8', hat: '#93c5fd', glass: '#0f172a', bio: '同時5軸の鬼オペレーター' },
    { name: '中村 源蔵', leadStyle: 'specialist', job: 'polish', trait: 'mirror', des: 25, mac: 34, fin: 48, adj: 36, sal: 62, hireCost: 950, color: '#d63b3b', hat: '#d6d3d1', glass: '#111827', bio: '昭和の伝説的仕上げ職人' },
    { name: '井上 誠一', job: 'tryout', trait: 'stethoscope', des: 36, mac: 34, fin: 36, adj: 50, sal: 68, hireCost: 1200, color: '#0f766e', hat: '#f8fafc', glass: '#115e59', bio: '元大手OEM工場長' },
    { name: 'ハンス・マイヤー', leadStyle: 'curious', job: 'mc', trait: 'setup_pro', des: 48, mac: 62, fin: 48, adj: 52, sal: 80, hireCost: 2200, color: '#334155', hat: '#eab308', glass: '#38bdf8', bio: 'ドイツ招聘の金型マイスター', secretLv: 2 },
    { name: '鋼鉄チンパンジー', leadStyle: 'restless', job: 'polish', trait: 'eco_worker', des: 52, mac: 55, fin: 68, adj: 58, sal: 40, hireCost: 2800, color: '#78350f', hat: '#facc15', glass: '#ef4444', bio: 'なぜか図面が読める名物枠', secret: true },
    { name: 'カイロ鉄工ロボ', leadStyle: 'specialist', job: 'tryout', trait: 'firefighter', des: 68, mac: 72, fin: 65, adj: 75, sal: 95, hireCost: 3500, color: '#e6b800', hat: '#ffd43b', glass: '#ef4444', bio: '究極の自律試打ちロボット', secret: true }
  ];

  const SPOT_JOBS = [
    { id: 'repair', name: '既存金型の緊急補修', weeks: 3, pay: 140, rp: 6, desc: 'すぐ終わる日銭稼ぎ（1枠使用）' },
    { id: 'jig', name: '検査治具の単品製作', weeks: 5, pay: 280, rp: 10, desc: '安定した報酬と設計ノウハウ' },
    { id: 'spare', name: 'パンチ・ダイ予備品加工', weeks: 4, pay: 220, rp: 8, desc: 'MC加工の腕慣らしに' },
    { id: 'kaizen', name: '他社型スプリングバック対策', weeks: 7, pay: 520, rp: 18, desc: '高報酬＆研究データ大量獲得！' }
  ];

  const AWARD_BENCHMARKS = [
    { id: 'local', label: '地域ものづくり奨励賞', rival: '他社（地元鉄工所）', reqText: '無遅延・不具合0・30点以上', prize: 120, rp: 6, trust: 4 },
    { id: 'prec', label: '最優秀精度賞', rival: '他社（ライバル精機）', reqText: 'G2以上・精95以上・32点以上', prize: 250, rp: 0, trust: 5 },
    { id: 'dura', label: 'ベスト耐久・型寿命賞', rival: '他社（大京プレス）', reqText: 'G2以上・寿100以上・32点以上', prize: 280, rp: 0, trust: 5 },
    { id: 'recall', label: '話題のリコール大賞', rival: '該当なし（安心！）', reqText: '不具合6件以上 または 4週以上遅延', prize: 0, rp: 12, trust: -4, bad: true },
    { id: 'gp', label: '日本金型大賞GP', rival: '他社（帝国ダイス）', reqText: 'G3以上・無遅延・不具合0・36点以上', prize: 800, rp: 0, trust: 12, gp: true }
  ];

  const MISSIONS = [
    { id: 'm1', title: '初納品を黒字・納期内で完遂', reward: '資金+80万', check: (G) => G.history.some(h => h.profit >= 0 && !h.delayed), pay: 80 },
    { id: 'm2', title: '2案件を同時並行で動かす', reward: '研究+8P', check: (G) => (G.projects || []).length >= 2 || G.stats?.maxConcurrent >= 2, rp: 8 },
    { id: 'm3', title: '自社トライプレス機を導入', reward: '信頼+5', check: (G) => G.placed.some(p => ['press', 'servo', 'tandem_press', 'giga_cast', 'smart_line'].includes(p.type)), trust: 5 },
    { id: 'm4', title: '優秀サプライヤー認定(32点+)を獲得', reward: '資金+150万', check: (G) => G.hallOfFameCount >= 1, pay: 150 },
    { id: 'm5', title: '工場を6×6へ増築', reward: '研究+12P', check: (G) => G.factoryLv >= 1, rp: 12 },
    { id: 'm6', title: '特急割り込み案件を完遂', reward: '信頼+8', check: (G) => G.history.some(h => h.isRush), trust: 8 },
    { id: 'm7', title: '専門エリアを3種類発見', reward: '資金+300万', check: (G) => Object.keys(G.discoveredSpecs || {}).length >= 3, pay: 300 },
    { id: 'm8', title: 'G3(アルミパネル)の認定を取得', reward: '研究+20P', check: (G) => !!G.unlockedOems.g3, rp: 20 },
    { id: 'm9', title: '年末アワードで部門賞以上を受賞', reward: '信頼+12', check: (G) => (G.awards || []).length >= 1, trust: 12 },
    { id: 'm10', title: '日本金型大賞GPを受賞', reward: '資金+500万', check: (G) => (G.awards || []).some(a => String(a).includes('GP')), pay: 500 }
  ];

  const RUSH_TEMPLATES = [
    {
      id: 'oem_line_gap',
      speaker: 'client',
      speakerName: '親会社生技・鬼塚',
      headline: '【特急割込】試作ラインの穴埋め！',
      desc: '「他社が飛んだ！この型を<b>短納期</b>で捩じ込んでくれ。単価は弾むぞ！」',
      deadlineDelta: -3,
      payMult: 1.55,
      methodId: 'single',
      partPool: ['bracket', 'heatshield', 'hinge_stay', 'inner_panel', 'fender', 'door']
    },
    {
      id: 'sales_urgent',
      speaker: 'sales',
      speakerName: '営業部長・鮫島',
      headline: '【特急割込】大口顧客の緊急増産型！',
      desc: '「社長スミマセン！断れない大口から特急で頼まれちゃいまして…<b>単価1.5倍</b>で取ってきました！」',
      deadlineDelta: -2,
      payMult: 1.48,
      methodId: 'prog',
      partPool: ['bracket', 'heatshield', 'hinge_stay', 'inner_panel', 'seat']
    }
  ];

  const BUG_NAMES = ['スプリングバック', '割れ', 'シワ', 'バリ発生', 'かじり', '面ひずみ'];
  const BUBBLES = ['いいかんじ', '見込みOK!', '削るぜ!', 'ひらめいた!', 'バッチリ!', '精度よし!'];

  // 難易度別 玉成（ぎょくせい）織り込み設定
  // ★1小物は既存バランスと互換維持のため契約納期・単価補正なし（完全自動玉成）
  const MATURATION_TIERS = {
    1: { baseAcc: 78, deadlineAdd: 0, payMult: 1.00, stdBudget: 0, stdWeeks: 1, defaultMode: 'auto' },
    2: { baseAcc: 66, deadlineAdd: 2, payMult: 1.10, stdBudget: 25, stdWeeks: 2, defaultMode: 'semi' },
    3: { baseAcc: 58, deadlineAdd: 3, payMult: 1.14, stdBudget: 65, stdWeeks: 3, defaultMode: 'semi' },
    4: { baseAcc: 55, deadlineAdd: 4, payMult: 1.18, stdBudget: 110, stdWeeks: 4, defaultMode: 'manual' },
    5: { baseAcc: 50, deadlineAdd: 5, payMult: 1.22, stdBudget: 160, stdWeeks: 5, defaultMode: 'manual' }
  };

  // カテゴリ別 製品測定規格（5項目・ゲーム用仮設定）
  const MEASUREMENT_SPECS = {
    small: {
      reqAcc: 80,
      items: [
        { id: 'hole', name: '基準穴ピッチ', spec: '±0.20mm', tol: 0.20, unit: 'mm', kind: 'pos', offset: 4 },
        { id: 'trim', name: '外形トリム', spec: '±0.40mm', tol: 0.40, unit: 'mm', kind: 'trim', offset: 2 },
        { id: 'angle', name: '曲げ角度', spec: '±0.50°', tol: 0.50, unit: '°', kind: 'spring', offset: -4 },
        { id: 'flat', name: '平面度', spec: '±0.30mm', tol: 0.30, unit: 'mm', kind: 'surf', offset: -2 },
        { id: 'burr', name: 'バリ高さ', spec: '0.08mm以下', tol: 0.08, unit: 'mm', kind: 'trim', absOnly: true, offset: 0 }
      ]
    },
    inner: {
      reqAcc: 85,
      items: [
        { id: 'hole', name: '基準穴位置', spec: '±0.30mm', tol: 0.30, unit: 'mm', kind: 'pos', offset: 6 },
        { id: 'outer', name: '外周形状', spec: '±0.50mm', tol: 0.50, unit: 'mm', kind: 'spring', offset: -6 },
        { id: 'flange', name: 'フランジ角度', spec: '±0.50°', tol: 0.50, unit: '°', kind: 'spring', offset: -5 },
        { id: 'surf', name: '面精度', spec: '±0.50mm', tol: 0.50, unit: 'mm', kind: 'surf', offset: 4 },
        { id: 'trim', name: 'トリムライン', spec: '±0.50mm', tol: 0.50, unit: 'mm', kind: 'trim', offset: 1 }
      ]
    },
    frame: {
      reqAcc: 88,
      items: [
        { id: 'hole', name: '取付穴位置', spec: '±0.30mm', tol: 0.30, unit: 'mm', kind: 'pos', offset: 5 },
        { id: 'spring', name: 'スプリングバック角', spec: '±0.50°', tol: 0.50, unit: '°', kind: 'spring', offset: -8 },
        { id: 'twist', name: 'ねじれ・反り', spec: '±0.60mm', tol: 0.60, unit: 'mm', kind: 'spring', offset: -5 },
        { id: 'flange', name: 'フランジ幅', spec: '±0.50mm', tol: 0.50, unit: 'mm', kind: 'trim', offset: 4 },
        { id: 'sect', name: '断面寸法', spec: '±0.40mm', tol: 0.40, unit: 'mm', kind: 'surf', offset: 4 }
      ]
    },
    outer: {
      reqAcc: 92,
      items: [
        { id: 'distort', name: 'Aクラス面ひずみ', spec: '±0.15mm', tol: 0.15, unit: 'mm', kind: 'surf', offset: -6 },
        { id: 'gap', name: 'チリ建付隙間', spec: '±0.30mm', tol: 0.30, unit: 'mm', kind: 'trim', offset: 3 },
        { id: 'hem', name: 'ヘムフランジ角', spec: '±0.40°', tol: 0.40, unit: '°', kind: 'spring', offset: -7 },
        { id: 'char_r', name: 'キャラクターR', spec: '±0.20mm', tol: 0.20, unit: 'mm', kind: 'surf', offset: 4 },
        { id: 'hole', name: '基準穴位置', spec: '±0.25mm', tol: 0.25, unit: 'mm', kind: 'pos', offset: 6 }
      ]
    },
    mega: {
      reqAcc: 94,
      items: [
        { id: 'warp', name: '全体熱歪み', spec: '±0.40mm', tol: 0.40, unit: 'mm', kind: 'spring', offset: -8 },
        { id: 'seal', name: 'シール面精度', spec: '±0.20mm', tol: 0.20, unit: 'mm', kind: 'surf', offset: -5 },
        { id: 'boss', name: '締結ボス位置', spec: '±0.25mm', tol: 0.25, unit: 'mm', kind: 'pos', offset: 5 },
        { id: 'thick', name: '薄肉部肉厚偏差', spec: '±0.30mm', tol: 0.30, unit: 'mm', kind: 'surf', offset: 4 },
        { id: 'profile', name: '外周輪郭度', spec: '±0.50mm', tol: 0.50, unit: 'mm', kind: 'trim', offset: 4 }
      ]
    }
  };

  // 玉成（製品精度追い込み）6手法
  const MATURATION_METHODS = [
    { id: 'shim', name: 'シム調整', cost: 3, weeks: 1, lightSlot: true, gain: 5, targets: 2, desc: '安価・副作用なし。軽微なズレ向け（大ズレは効果半減）' },
    { id: 'hand_spot', name: '手仕上げ調整', cost: 5, weeks: 1, lightSlot: true, gain: 7, targets: 2, desc: '職人の仕上・調整力と玉成リーダー倍率が効く。不具合-1' },
    { id: 'weld_rework', name: '肉盛り再加工', cost: 35, weeks: 2, lightSlot: false, gain: 14, targets: 2, desc: '大ズレを大幅修正（溶接ブースで25万・1週）。焼き硬化リスク' },
    { id: 'comp_cam', name: '見込み形状変更', cost: 60, weeks: 3, lightSlot: false, gain: 20, targets: 3, khBonus: 0.25, desc: 'スプリングバック根本対策（CAE+5軸で2週）。知見+0.25' },
    { id: 'proc_redesign', name: '工程再検討', cost: 120, weeks: 4, lightSlot: false, gain: 28, targets: 5, khBonus: 0.45, desc: '抜本改善＆全不具合解消（生技/工場長で3週）。知見+0.45' },
    { id: 'concession', name: '客先特採交渉', cost: 0, weeks: 1, lightSlot: false, gain: 0, targets: 0, desc: '🔴なし・不具合0で交渉可。承認時 要求-5%（売上-4%・認定外）' }
  ];

  KG.data = {
    FLOOR_TYPES, FACILITIES, FACILITY_SYNERGIES, SPECIALTY_AREAS, FACILITY_ADDONS, RD_TECHS,
    CLIENT_RANKS, CERT_LEVELS, TRENDS,
    OEMS, TOOL_BREAK_BY_OEM, METHODS, PARTS, PART_BUG_POOLS, COMBO_TABLE, POLICIES,
    TREATMENTS, STD_PARTS, OUTSOURCE_OPTS, DIRECTIONS, JOBS, PHASE_JOB_MAP,
    STAFF_TRAITS, TRAININGS, FACTORIES, INITIAL_STAFF_DEFS, HIRE_POOL,
    SPOT_JOBS, AWARD_BENCHMARKS, MISSIONS, RUSH_TEMPLATES, BUG_NAMES, BUBBLES,
    MATURATION_TIERS, MEASUREMENT_SPECS, MATURATION_METHODS
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = KG.data;
  }
})();
