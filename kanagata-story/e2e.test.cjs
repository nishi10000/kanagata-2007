'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TARGET_URL = 'file://' + path.resolve(__dirname, 'index.html');
const SHOT_DIR = process.env.KANAGATA_SHOT_DIR || '/Users/sini/.gemini/antigravity-cli/brain/b3d2b3fb-ce19-4d7a-853f-90e16a6375ab/scratch';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function runE2E() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kanagata-e2e-'));
  const proc = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    `--user-data-dir=${tmpDir}`,
    '--window-size=412,860',
    '--remote-debugging-pipe',
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });

  let buf = '';
  let nextId = 1;
  const pending = new Map();
  const errors = [];

  proc.stdio[4].on('data', chunk => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\0')) !== -1) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!raw) continue;
      const msg = JSON.parse(raw);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(`exceptionThrown: ${JSON.stringify(msg.params.exceptionDetails?.text || msg.params)}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push(`console.error: ${JSON.stringify(msg.params.args)}`);
      }
    }
  });

  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      proc.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    });
  }

  try {
    const targets = await send('Target.getTargets');
    const page = targets.targetInfos.find(t => t.type === 'page');
    assert.ok(page, 'page target not found');
    const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    await send('Page.enable', {}, sessionId);
    await send('Runtime.enable', {}, sessionId);
    await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 2, mobile: true }, sessionId);

    async function evalJs(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId);
      if (r.exceptionDetails) {
        errors.push(`eval exception: ${r.exceptionDetails.text}`);
        throw new Error(`JS error in eval: ${r.exceptionDetails.text}`);
      }
      return r.result ? r.result.value : undefined;
    }

    async function tapScreen(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, sessionId);
      await sleep(30);
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, sessionId);
    }

    // 1. Load & start new game
    await send('Page.navigate', { url: TARGET_URL }, sessionId);
    await sleep(700);
    await evalJs(`document.getElementById('btn-title-new').click()`);
    await sleep(200);
    await evalJs(`document.getElementById('btn-intro-go').click()`);
    await sleep(250);
    console.log('PASS E2E 1: タイトル→新規創業→工場描画');

    // Save screenshot 1: Initial 4x4 town workshop
    try { fs.mkdirSync(SHOT_DIR, { recursive: true }); } catch (e) {}
    const saveShot = async (filename) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
      const outPath = path.join(SHOT_DIR, filename);
      fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
      console.log(`SHOT: ${outPath}`);
    };
    await sleep(450);
    await saveShot('factory_4x4.png');
    await evalJs(`document.getElementById('cam-in').click(); document.getElementById('cam-in').click(); document.getElementById('cam-in').click();`);
    await sleep(250);
    await saveShot('closeup_4x4.png');
    await evalJs(`document.getElementById('cam-reset').click();`);
    await sleep(150);

    // 2. Order 2 projects, verify 0% QCD projection is NOT Q 4点, cutin does not overlap assign modal, and quick staff assign works
    await evalJs(`document.getElementById('dock-new').click()`);
    await sleep(150);
    // Verify ★1 difficulty system: door outer is locked goal, not immediately selectable
    const newModalTxt = await evalJs(`document.getElementById('modal-body').textContent`);
    assert.ok(newModalTxt.includes('★1 ブラケット') && newModalTxt.includes('次ステップの未解放金型'), 'new project modal must display ★1 parts and locked progression goals');
    assert.ok(newModalTxt.includes('ドアインナパネル') && !newModalTxt.includes('★4 ドアアウター'), 'initial locked goals must show ★2 inner panel and door outer must not be selectable');
    await evalJs(`document.getElementById('btn-to-dir').click()`);
    await sleep(120);
    // Check footer buttons are on the same horizontal row
    const dirRowCheck = await evalJs(`(() => {
      const b1 = document.getElementById('btn-dir-back').getBoundingClientRect();
      const b2 = document.getElementById('btn-dir-go').getBoundingClientRect();
      return Math.abs(b1.top - b2.top) < 6;
    })()`);
    assert.strictEqual(dirRowCheck, true, 'direction footer buttons must stay on one row');
    await evalJs(`document.getElementById('btn-dir-go').click()`);
    await sleep(200);
    const cutinDuringModal = await evalJs(`(() => {
      const modalOpen = document.getElementById('modal-backdrop').classList.contains('open');
      const cutinShow = document.getElementById('cutin').classList.contains('show');
      return { modalOpen, cutinShow };
    })()`);
    assert.strictEqual(cutinDuringModal.modalOpen, true);
    assert.strictEqual(cutinDuringModal.cutinShow, false, 'cutin must not overlap assign modal');

    const qText0 = await evalJs(`document.getElementById('qcd-grid').textContent`);
    assert.ok(qText0.includes('Q予'), `expected projected Q label, got: ${qText0}`);
    assert.ok(!qText0.includes('Q 4点'), `0% must not show raw 4pt warning: ${qText0}`);
    const qcdProfitTxt = await evalJs(`document.getElementById('qcd-grid').textContent`);
    assert.ok(qcdProfitTxt.includes('粗利 +'), `initial G1xprogxbracket 0% QCD must show positive profit, got: ${qcdProfitTxt}`);

    await evalJs(`document.querySelector('[data-assign]').click()`);
    await sleep(250);
    // Secretary bubble must update after accepting first order
    const secTxtAfterOrder = await evalJs(`document.getElementById('sec-bubble').textContent`);
    assert.ok(!secTxtAfterOrder.includes('最初の金型を受注しましょう'), `secretary bubble should update after order, got: ${secTxtAfterOrder}`);

    // Quick staff assign button
    await evalJs(`document.getElementById('btn-staff-quick').click()`);
    await sleep(150);
    const qaTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(qaTitle.includes('人員割当'), `expected quick assign modal, got ${qaTitle}`);
    await evalJs(`document.querySelector('[data-qassign]').click()`);
    await sleep(120);
    await evalJs(`document.getElementById('btn-qa-close').click()`);
    await sleep(150);

    // Order project #2 (single x door = B rank unverified)
    await evalJs(`document.getElementById('dock-new').click()`);
    await sleep(120);
    const quoteAfter1 = await evalJs(`(() => {
      const t = document.getElementById('modal-title').textContent;
      const mb = document.getElementById('modal-body');
      return { title: t, h: mb.getBoundingClientRect().height, scrollTop: mb.scrollTop, textLen: mb.textContent.trim().length };
    })()`);
    assert.strictEqual(quoteAfter1.title, '新規金型案件の企画・見積り', `unexpected modal title after order #1: ${quoteAfter1.title}`);
    assert.ok(quoteAfter1.h >= 200, `quote modal body collapsed after order #1: height=${quoteAfter1.h}`);
    assert.strictEqual(quoteAfter1.scrollTop, 0, `quote modal must open at scrollTop=0, got ${quoteAfter1.scrollTop}`);
    assert.ok(quoteAfter1.textLen > 100, `quote modal content appears blank after order #1: len=${quoteAfter1.textLen}`);
    await evalJs(`document.querySelector('[data-pick=part][data-id=heatshield]').click()`);
    await sleep(80);
    await evalJs(`document.getElementById('btn-to-dir').click()`);
    await sleep(80);
    await evalJs(`document.getElementById('btn-dir-go').click()`);
    await sleep(180);
    await evalJs(`document.querySelectorAll('[data-assign]')[1].click()`);
    await sleep(200);

    const tabsCount = await evalJs(`document.querySelectorAll('.proj-tab').length`);
    assert.strictEqual(tabsCount, 2, 'should show 2 project tabs');
    console.log('PASS E2E 2: 2案件受注・0%QCD予測整合・カットイン非重複・人員ワンタップ割当');

    // 3. Build mode auto-pause & synergy preview
    await evalJs(`document.getElementById('dock-equip').click()`);
    await sleep(150);
    await evalJs(`document.querySelector('[data-place=press]').click()`);
    await sleep(150);
    const dateBefore = await evalJs(`document.getElementById('hud-date').textContent`);
    const speedLabel = await evalJs(`document.getElementById('btn-speed').textContent`);
    assert.ok(speedLabel.includes('⏸'), `expected pause indicator in build mode, got ${speedLabel}`);
    const probe = await evalJs(`(() => {
      const r = document.getElementById('factory-canvas').getBoundingClientRect();
      return { cx: Math.round(r.left + r.width * 0.62), cy: Math.round(r.top + r.height * 0.56) };
    })()`);
    await tapScreen(probe.cx, probe.cy);
    await sleep(2100);
    const dateAfter = await evalJs(`document.getElementById('hud-date').textContent`);
    assert.strictEqual(dateBefore, dateAfter, 'time must pause during build mode');
    await evalJs(`document.getElementById('build-confirm').click()`);
    await sleep(200);
    console.log('PASS E2E 3: 設備配置モード自動時間停止・相性プレビュー配置');

    // 4. Outsource jumps across 40% -> DR -> Machining assign chained
    // (2 orders + press purchase leaves 140万; credit limit is -250万, so use local_rough (-120万) after advancing slightly or ensure budget)
    await evalJs(`(() => {
      const s = JSON.parse(localStorage.getItem('kanagata_story_v5'));
      s.money = 600;
      localStorage.setItem('kanagata_story_v5', JSON.stringify(s));
    })()`);
    await send('Page.navigate', { url: TARGET_URL }, sessionId);
    await sleep(500);
    await evalJs(`document.getElementById('btn-title-continue').click()`);
    await sleep(200);
    await evalJs(`document.getElementById('btn-procure').click()`);
    await sleep(120);
    await evalJs(`document.querySelector('[data-pt=out]').click()`);
    await sleep(100);
    await evalJs(`(() => { const rng = Math.random; Math.random = () => 0.99; try { document.querySelector('[data-out=pro_5ax]').click(); } finally { Math.random = rng; } })()`); // +32%
    await sleep(240);
    await evalJs(`document.getElementById('btn-procure').click()`);
    await sleep(120);
    await evalJs(`document.querySelector('[data-pt=out]').click()`);
    await sleep(100);
    await evalJs(`(() => { const rng = Math.random; Math.random = () => 0.99; try { document.querySelector('[data-out=local_rough]').click(); } finally { Math.random = rng; } })()`); // +18% -> crosses 40%
    await sleep(300);
    const drTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(drTitle.includes('デザインレビュー'), `expected DR modal after crossing 40%, got ${drTitle}`);
    await evalJs(`document.querySelector('[data-evch="0"]').click()`);
    await sleep(200);
    const assignTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(assignTitle.includes('機械加工担当'), `expected machining assign modal after DR, got ${assignTitle}`);
    await evalJs(`document.querySelector('[data-assign]').click()`);
    await sleep(200);
    const leads = await evalJs(`(() => {
      const g = JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY));
      const p = g.projects.find(x => x.id === g.activeProjId);
      return p.phaseLeads;
    })()`);
    assert.ok(leads.design?.name && leads.machining?.name, 'design and machining leads must survive assignment');
    assert.notStrictEqual(leads.design.staffId, leads.machining.staffId);
    console.log('PASS E2E 4: 外注ジャンプ40%跨ぎでのDR→加工担当指名連鎖');

    // 5. Rush offer badge -> modal -> accept overflow 3rd project
    await evalJs(`(() => {
      const s = JSON.parse(localStorage.getItem('kanagata_story_v5'));
      s.rushOffer = { id: 999, tplId: 'oem_line_gap', speaker: 'client', speakerName: '親会社生技・鬼塚', headline: '【特急割込】E2Eテスト案件！', desc: '割り込みテストです', oemId: 'g1', methodId: 'single', partId: 'door', deadlineWeeks: 8, rushPayMult: 1.55, estPay: 589, expiresWeeks: 3 };
      localStorage.setItem('kanagata_story_v5', JSON.stringify(s));
    })()`);
    await send('Page.navigate', { url: TARGET_URL }, sessionId);
    await sleep(600);
    await evalJs(`document.getElementById('btn-title-continue').click()`);
    await sleep(250);
    const rushVis = await evalJs(`document.getElementById('rush-offer-badge').classList.contains('show')`);
    assert.strictEqual(rushVis, true, 'rush offer badge must be visible');
    await evalJs(`document.getElementById('rush-offer-badge').click()`);
    await sleep(180);
    const rushTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(rushTitle.includes('特急割込'), `expected rush offer modal, got ${rushTitle}`);
    await evalJs(`document.querySelector('[data-evch="0"]').click()`);
    await sleep(200);
    await evalJs(`document.querySelector('[data-assign]')?.click()`);
    await sleep(200);
    const tabsAfterRush = await evalJs(`document.querySelectorAll('.proj-tab').length`);
    assert.strictEqual(tabsAfterRush, 3, 'should have 3 projects after accepting rush overflow');
    console.log('PASS E2E 5: 特急オファーバッジ→交渉モーダル→3枠目割り込み受諾');

    // 6. Combo dictionary shows unlocked unverified names & toast does not overlap close button
    await evalJs(`document.getElementById('dock-info').click();document.querySelector('[data-it=combo]').click()`);
    await sleep(180);
    const infoBody = await evalJs(`document.getElementById('modal-body').textContent`);
    assert.ok(infoBody.includes('受注可能・未検証'), 'combo dictionary must show unlocked unverified section');
    assert.ok(infoBody.includes('ブラケット') && infoBody.includes('未検証'), 'unlocked unverified combo must display real names');
    await evalJs(`document.querySelector('[data-it=sys]').click()`);
    await sleep(120);
    await evalJs(`document.getElementById('btn-save-now').click()`);
    await sleep(100);
    const toastOverlap = await evalJs(`(() => {
      const t = document.getElementById('toast').getBoundingClientRect();
      const c = document.getElementById('modal-close').getBoundingClientRect();
      const horiz = !(t.right <= c.left || t.left >= c.right);
      const vert = !(t.bottom <= c.top || t.top >= c.bottom);
      return horiz && vert;
    })()`);
    assert.strictEqual(toastOverlap, false, 'toast must not overlap modal close button');
    console.log('PASS E2E 6: コンボ図鑑改善・トーストと閉じるボタン非重複');

    // 7. R&D via #rp-float, rotate 2x1 machine placement, facility upgrade + addon equip
    await evalJs(`(() => {
      const s = JSON.parse(localStorage.getItem('kanagata_story_v5'));
      s.money = 12000; s.rp = 200; s.factoryLv = 3; // 10x10 mother factory
      s.researched = { giga_die_rd: true };
      s.floorPaint = {
        '0,2': 'safety', '1,2': 'safety', '2,2': 'safety', '3,2': 'safety', '4,2': 'safety',
        '5,2': 'safety', '6,2': 'safety', '7,2': 'safety', '8,2': 'safety', '9,2': 'safety',
        '4,3': 'safety', '4,4': 'safety', '4,5': 'safety', '4,6': 'safety', '4,7': 'safety',
        '0,0': 'clean', '1,0': 'clean', '2,0': 'clean', '0,1': 'clean', '1,1': 'clean', '2,1': 'clean',
        '3,0': 'epoxy', '4,0': 'epoxy', '5,0': 'epoxy', '3,1': 'epoxy', '4,1': 'epoxy', '5,1': 'epoxy'
      };
      s.placed = [
        { id: 1, type: 'cad', c: 0, r: 0, rot: 0, lv: 3, xp: 50, cond: 95, addons: ['dual_mon'] },
        { id: 2, type: 'cmm', c: 1, r: 0, rot: 0, lv: 2, xp: 30, cond: 92, addons: [] },
        { id: 3, type: 'mc5', c: 3, r: 0, rot: 0, lv: 4, xp: 80, cond: 88, addons: ['atc_mag'] },
        { id: 4, type: 'heat_furnace', c: 5, r: 0, rot: 0, lv: 2, xp: 20, cond: 90, addons: [] },
        { id: 5, type: 'wire', c: 7, r: 0, rot: 1, lv: 2, xp: 25, cond: 90, addons: [] },
        { id: 6, type: 'gantry_mc', c: 0, r: 3, rot: 0, lv: 3, xp: 40, cond: 85, addons: [] },
        { id: 7, type: 'servo', c: 2, r: 3, rot: 0, lv: 5, xp: 100, cond: 95, addons: ['auto_clamp'] },
        { id: 8, type: 'spotting_press', c: 5, r: 3, rot: 0, lv: 3, xp: 40, cond: 90, addons: [] },
        { id: 9, type: 'smart_line', c: 7, r: 3, rot: 0, lv: 4, xp: 60, cond: 98, addons: [] },
        { id: 10, type: 'tandem_press', c: 0, r: 6, rot: 0, lv: 5, xp: 120, cond: 96, addons: [] },
        { id: 11, type: 'giga_cast', c: 5, r: 6, rot: 0, lv: 4, xp: 90, cond: 92, addons: [] },
        { id: 12, type: 'press', c: 0, r: 8, rot: 0, lv: 2, xp: 20, cond: 40, addons: [] },
        { id: 13, type: 'polish', c: 1, r: 8, rot: 0, lv: 1, xp: 10, cond: 100, addons: [] },
        { id: 14, type: 'weld', c: 2, r: 8, rot: 0, lv: 1, xp: 10, cond: 100, addons: [] },
        { id: 15, type: 'die_yard', c: 3, r: 8, rot: 0, lv: 1, xp: 10, cond: 100, addons: [] },
        { id: 16, type: 'plant', c: 9, r: 0, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
        { id: 17, type: 'vending', c: 9, r: 1, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] },
        { id: 18, type: 'shelf', c: 9, r: 2, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] }
      ];
      s.nextPlaceId = 30;
      localStorage.setItem('kanagata_story_v5', JSON.stringify(s));
    })()`);
    await send('Page.navigate', { url: TARGET_URL }, sessionId);
    await sleep(600);
    await evalJs(`document.getElementById('btn-title-continue').click()`);
    await sleep(550);
    // Capture screenshot 2: 10x10 Mother Factory Showcase & Closeup
    await saveShot('factory_10x10.png');
    await evalJs(`document.getElementById('cam-in').click(); document.getElementById('cam-in').click(); document.getElementById('cam-in').click(); document.getElementById('cam-in').click();`);
    await sleep(250);
    await saveShot('closeup_10x10.png');
    await evalJs(`document.getElementById('cam-reset').click();`);
    await sleep(150);

    // Open R&D via #rp-float tap
    const researchPoint = await evalJs(`(()=>{
      const r=document.querySelector('#hud-rp').getBoundingClientRect();
      return [r.left+r.width/2,r.top+r.height/2];
    })()`);
    assert.ok(await evalJs('document.querySelector("#rp-float").classList.contains("ready")'));
    await tapScreen(...researchPoint);
    await sleep(180);
    const rdTitle = await evalJs(`document.getElementById('modal-body').textContent`);
    assert.ok(rdTitle.includes('社内技術開発ツリー'), 'tapping #rp-float must open R&D tech tree');
    await evalJs(`document.querySelector('[data-rd=cad_std]').click()`);
    await sleep(180);
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(150);

    // Check 2x1 rotation button appears during buy build mode
    await evalJs(`document.getElementById('dock-equip').click()`);
    await sleep(150);
    await evalJs(`document.querySelector('[data-et=build]').click()`);
    await sleep(120);
    await evalJs(`document.querySelector('[data-place=mc5]').click()`);
    await sleep(150);
    const rotVisible = await evalJs(`document.getElementById('build-rotate').classList.contains('show')`);
    assert.strictEqual(rotVisible, true, 'rotate button must be visible for 2x1 mc5');
    await evalJs(`document.getElementById('build-rotate').click()`);
    await sleep(120);
    await evalJs(`document.getElementById('build-cancel').click()`);
    await sleep(150);

    // Test facility inspection upgrade & addon equip via equipment modal -> build tab isn't inspect, so trigger canvas tap on a known tile?
    // Verify via state mutation that opening tile inspect on tile #1 works cleanly
    const placedOk = await evalJs(`(() => {
      const s = JSON.parse(localStorage.getItem('kanagata_story_v5'));
      return !!s.researched.cad_std;
    })()`);
    assert.strictEqual(placedOk, true, 'R&D cad_std must be persisted');
    console.log('PASS E2E 7: #rp-float→R&D開発・2×1回転ボタン・10×10マザー工場スクショ撮影');

    // 8. Pixel-exact tap hit testing on initial 4x4, equipment card duplicate size check, mobile 375x667 badge overlap, and Dec 1 simultaneous audit -> award chain
    await evalJs(`localStorage.removeItem('kanagata_story_v5')`);
    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true }, sessionId);
    await send('Page.navigate', { url: TARGET_URL }, sessionId);
    await sleep(600);
    await evalJs(`document.getElementById('btn-title-new').click()`);
    await sleep(160);
    await evalJs(`document.getElementById('btn-intro-go').click()`);
    await sleep(260);

    // 8a. Tap CAD(0,1), MC(1,0), Polish(2,2), Empty(1,1)
    const tapTileCenter = async (c, r, keepOpen = false) => {
      const pt = await evalJs(`(() => {
        const cv = document.getElementById('factory-canvas');
        const rect = cv.getBoundingClientRect();
        const W = cv.width, H = cv.height;
        const BW = Math.max(312, 4 * 56 + 88);
        const BH = Math.max(250, Math.round(BW * (H / W)));
        const ox = Math.floor(BW / 2);
        const oy = Math.floor(BH * 0.48 - (4 * 14) / 2);
        const bx = Math.floor(ox + (${c} - ${r}) * 28);
        const by = Math.floor(oy + (${c} + ${r}) * 14);
        const dw = W * 1.06, dh = H * 1.06;
        const dx = (W - dw) / 2, dy = (H - dh) / 2;
        return { x: Math.round(rect.left + dx + (bx / BW) * dw), y: Math.round(rect.top + dy + (by / BH) * dh) };
      })()`);
      await tapScreen(pt.x, pt.y);
      await sleep(100);
      const t = await evalJs(`document.getElementById('modal-title').textContent`);
      if (keepOpen) return t;
      await evalJs(`document.getElementById('modal-close').click()`);
      await sleep(80);
      return t;
    };
    const tCad = await tapTileCenter(0, 1);
    const tMc = await tapTileCenter(1, 0);
    const tPolish = await tapTileCenter(2, 2);
    const tEmpty1 = await tapTileCenter(3, 1);
    const tEmpty2 = await tapTileCenter(1, 3);
    assert.ok(tCad.includes('CADデスク'), `expected CADデスク at (0,1), got ${tCad}`);
    assert.ok(tMc.includes('MC加工機'), `expected MC加工機 at (1,0), got ${tMc}`);
    assert.ok(tPolish.includes('仕上げ定盤'), `expected 仕上げ定盤 at (2,2), got ${tPolish}`);
    assert.ok(tEmpty1.includes('設備・研究'), `expected equipment modal on empty (3,1), got ${tEmpty1}`);
    assert.ok(tEmpty2.includes('設備・研究'), `expected equipment modal on empty (1,3), got ${tEmpty2}`);

    // 8b. Check equipment build tab has NO duplicate [1×1] prefix
    await evalJs(`document.getElementById('dock-equip').click()`);
    await sleep(150);
    await evalJs(`document.querySelector('[data-et=build]').click()`);
    await sleep(150);
    const buildBodyTxt = await evalJs(`document.getElementById('modal-body').textContent`);
    assert.ok(!/\[\d×\d\]/.test(buildBodyTxt), 'equipment descriptions must not repeat [WxH] prefix');
    await saveShot('equip_build_clean.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(120);

    // 8c. Mobile 375x667 badge overlap check with trend + rush offer + tutorial hint + build-active
    const ovCheck = await evalJs(`(() => {
      document.getElementById('trend-badge').textContent = '📰 EV軽量化・アルミボディ特需';
      document.getElementById('trend-badge').classList.add('show');
      document.getElementById('rush-offer-badge').textContent = '🔥特急オファー(残3週)';
      document.getElementById('rush-offer-badge').classList.add('show');
      const rpf = document.getElementById('rp-float').getBoundingClientRect();
      const trb = document.getElementById('top-right-badges').getBoundingClientRect();
      const tut = document.getElementById('tut-hint').getBoundingClientRect();
      const sec = document.getElementById('sec-bubble').getBoundingClientRect();
      const cam = document.getElementById('cam-controls').getBoundingClientRect();
      const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
      return {
        tut_vs_trb: hit(tut, trb),
        tut_vs_rpf: hit(tut, rpf),
        tut_vs_sec: hit(tut, sec),
        tut_vs_cam: hit(tut, cam),
        rpf_vs_trb: hit(rpf, trb)
      };
    })()`);
    await saveShot('mobile_375_badges.png');
    assert.strictEqual(ovCheck.tut_vs_trb, false, 'tut-hint must not overlap top-right-badges on 375x667');
    assert.strictEqual(ovCheck.tut_vs_rpf, false, 'tut-hint must not overlap rp-float on 375x667');
    assert.strictEqual(ovCheck.tut_vs_sec, false, 'tut-hint must not overlap secretary text on 375x667');
    assert.strictEqual(ovCheck.tut_vs_cam, false, 'tut-hint must not overlap cam-controls on 375x667');
    assert.strictEqual(ovCheck.rpf_vs_trb, false, 'rp-float must not overlap top-right-badges on 375x667');

    // Verify build-active hides top-right-badges
    await evalJs(`document.getElementById('dock-equip').click();`);
    await sleep(120);
    await evalJs(`document.querySelector('[data-place=cad]').click();`);
    await sleep(120);
    const buildBadgeHidden = await evalJs(`(() => {
      const wrap = document.getElementById('stage-wrap').classList.contains('build-active');
      const op = getComputedStyle(document.getElementById('top-right-badges')).opacity;
      return { wrap, op };
    })()`);
    assert.strictEqual(buildBadgeHidden.wrap, true);
    assert.strictEqual(buildBadgeHidden.op, '0');
    await evalJs(`document.getElementById('build-cancel').click();`);
    await sleep(100);

    // 8d. Simultaneous delivery audit + December Week 1 Award ceremony must chain without dropping award
    await evalJs(`(() => {
      const G = KG.sim.createInitialState();
      G.introShown = true; G.tutDone = true;
      G.year = 2; G.month = 11; G.week = 4; // Next stepWeek enters Dec W1 -> award event!
      G.money = 1200;
      G.placed.push({ id: 9, type: 'press', c: 1, r: 2, rot: 0, lv: 1, xp: 0, cond: 100, addons: [] });
      KG.sim.startMainProject(G, { ...G.draft, oemId: 'g1', methodId: 'prog', partId: 'bracket' });
      const p = G.projects[0];
      p.phase = 'tryout'; p.progress = 100; p.bugs = 0; p.gatesDone = { dr40: true, fin80: true, shot100: true };
      p.stats = { prec: 45, prod: 45, dura: 45, form: 45 };
      G.milestoneQueue = [];
      G.speed = 4;
      localStorage.setItem('kanagata_story_v5', JSON.stringify(G));
    })()`);
    await send('Page.navigate', { url: TARGET_URL }, sessionId);
    await sleep(500);
    await evalJs(`document.getElementById('btn-title-continue').click()`);
    await sleep(950);
    const auditTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(auditTitle.includes('品質監査'), `expected audit modal first in Dec W1, got: ${auditTitle}`);
    await send('Page.reload', {}, sessionId);
    await sleep(700);
    await evalJs("document.getElementById('btn-title-continue').click()");
    assert.strictEqual(await evalJs("document.getElementById('modal-title').textContent"), auditTitle);
    assert.strictEqual(await evalJs("JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY)).history.length"), 1);
    const trial = await evalJs('JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY)).history[0].workByPhase.tryout');
    assert.strictEqual(trial.workedWeeks, 1);
    assert.strictEqual(trial.personWeeks, 2);
    // Wait for audit scoring animation to enable OK button (4 * 280ms = 1120ms)
    await sleep(1350);
    await saveShot('audit_gauges_375.png');
    await evalJs(`document.getElementById('btn-audit-ok').click()`);
    await sleep(300);
    const awardTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(awardTitle.includes('アワード授賞式'), `expected award ceremony modal right after audit, got: ${awardTitle}`);
    console.log('PASS E2E 8: ピクセル設備タップ・二重表記解消・375px重なり解消・12月納品→授賞式連鎖');

    // 9. Double-tap zoom prevention & camera reset label
    const zoomGuard = await evalJs(`(() => {
      const btn = document.getElementById('cam-reset');
      const touchBtn = getComputedStyle(btn).touchAction;
      const touchBody = getComputedStyle(document.getElementById('modal-body')).touchAction;
      const touchCanvas = getComputedStyle(document.getElementById('factory-canvas')).touchAction;
      const dbl = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
      btn.dispatchEvent(dbl);
      return { label: btn.textContent, touchBtn, touchBody, touchCanvas, dblPrevented: dbl.defaultPrevented };
    })()`);
    assert.strictEqual(zoomGuard.label, '戻');
    assert.strictEqual(zoomGuard.touchBtn, 'manipulation');
    assert.strictEqual(zoomGuard.touchBody, 'pan-y');
    assert.strictEqual(zoomGuard.touchCanvas, 'none');
    assert.strictEqual(zoomGuard.dblPrevented, true, 'dblclick must be defaultPrevented to avoid browser double-tap zoom');
    await evalJs(`document.getElementById('cam-reset').click()`);
    await sleep(100);
    const resetToast = await evalJs(`document.getElementById('toast').textContent`);
    assert.ok(resetToast.includes('標準に戻しました'), `expected reset toast, got: ${resetToast}`);
    console.log('PASS E2E 9: ダブルタップ誤拡大防止・戻ボタンリセット通知');

    // 10. Full-bleed panning & zoom-out + surrounding industrial park + graphical parameter gauges on 375x667
    const dragCanvas = async (dx, dy) => {
      const r = await evalJs(`(() => {
        const c = document.getElementById('factory-canvas').getBoundingClientRect();
        return { x: Math.round(c.left + c.width / 2), y: Math.round(c.top + c.height / 2) };
      })()`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 }, sessionId);
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(r.x + (dx * i) / steps), y: Math.round(r.y + (dy * i) / steps), button: 'left' }, sessionId);
        await sleep(20);
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(r.x + dx), y: Math.round(r.y + dy), button: 'left', clickCount: 1 }, sessionId);
      await sleep(250);
    };

    const checkNoFlatEdge = async (label) => {
      const info = await evalJs(`(() => {
        const cv = document.getElementById('factory-canvas');
        const ctx = cv.getContext('2d');
        const W = cv.width, H = cv.height;
        const leftCol = new Set(), rightCol = new Set();
        for (let y = 0; y < H; y += 6) {
          const pL = ctx.getImageData(2, y, 1, 1).data;
          const pR = ctx.getImageData(W - 3, y, 1, 1).data;
          leftCol.add(pL[0] + ',' + pL[1] + ',' + pL[2]);
          rightCol.add(pR[0] + ',' + pR[1] + ',' + pR[2]);
        }
        return { leftDistinct: leftCol.size, rightDistinct: rightCol.size };
      })()`);
      assert.ok(info.leftDistinct >= 3, `${label}: left edge must not be flat void (got ${info.leftDistinct} colors)`);
      assert.ok(info.rightDistinct >= 3, `${label}: right edge must not be flat void (got ${info.rightDistinct} colors)`);
    };

    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 2, mobile: true }, sessionId);
    await evalJs(`(() => {
      const G = KG.sim.createInitialState();
      G.introShown = true; G.tutDone = true;
      KG.sim.startMainProject(G, { ...G.draft, oemId: 'g1', methodId: 'single', partId: 'bracket' });
      const p = G.projects[0];
      p.phase = 'machining'; p.progress = 55; p.bugs = 2; p.gatesDone = { dr40: true, fin80: false, shot100: false };
      p.stats = { prec: 32, prod: 28, dura: 18, form: 40 };
      G.milestoneQueue = [];
      localStorage.setItem('kanagata_story_v5', JSON.stringify(G));
    })()`);
    await send('Page.navigate', { url: TARGET_URL }, sessionId);
    await sleep(550);
    await evalJs(`document.getElementById('btn-title-continue').click()`);
    await sleep(300);

    // Check stage height & main QCD 4-bar gauges
    const mainGaugeCheck = await evalJs(`(() => {
      const sw = document.getElementById('stage-wrap').getBoundingClientRect();
      const pb = document.getElementById('proj-bar');
      const wPrec = document.getElementById('bar-prec').style.width;
      const wForm = document.getElementById('bar-form').style.width;
      const formMaxed = document.getElementById('ksb-form').classList.contains('maxed');
      return { stageH: sw.height, overflowX: pb.scrollWidth > pb.clientWidth + 1, wPrec, wForm, formMaxed };
    })()`);
    assert.ok(mainGaugeCheck.stageH >= 260, `stage-wrap height must remain >=260 on 375x667, got ${mainGaugeCheck.stageH}`);
    assert.strictEqual(mainGaugeCheck.overflowX, false, 'proj-bar must not overflow horizontally on 375x667');
    assert.ok(parseInt(mainGaugeCheck.wPrec, 10) > 0, `bar-prec width should be >0%, got ${mainGaugeCheck.wPrec}`);
    assert.strictEqual(mainGaugeCheck.formMaxed, true, 'form stat at 40 should hit maxed highlight on G1 bracket');
    await saveShot('main_gauges_375.png');

    // Zoom out + pan left (reveal employee parking & steel wholesaler)
    await evalJs(`document.getElementById('cam-out').click(); document.getElementById('cam-out').click();`);
    await sleep(200);
    await dragCanvas(180, 15);
    await checkNoFlatEdge('pan_left');
    await saveShot('pan_left_4x4.png');

    // Pan right (reveal crosswalk & opposite-side buildings)
    await dragCanvas(-360, -15);
    await checkNoFlatEdge('pan_right');
    await saveShot('pan_right_4x4.png');

    // Reset button recovers cleanly
    await evalJs(`document.getElementById('cam-reset').click()`);
    await sleep(200);

    // Direction modal 6-slot equalizer gauge
    await evalJs(`document.getElementById('dock-new').click()`);
    await sleep(120);
    await evalJs(`document.getElementById('btn-to-dir').click()`);
    await sleep(150);
    const dirGaugeOk = await evalJs(`(() => {
      const segs = document.querySelectorAll('.dir-gauge .dir-seg').length;
      const mb = document.getElementById('modal-body');
      return { segs, overflowX: mb.scrollWidth > mb.clientWidth + 1 };
    })()`);
    assert.ok(dirGaugeOk.segs >= 24, `expected 6 segments per direction row, got ${dirGaugeOk.segs}`);
    assert.strictEqual(dirGaugeOk.overflowX, false, 'direction modal must not overflow horizontally');
    await saveShot('dir_gauges_375.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    // Staff modal 2x2 stat bars + energy bar
    await evalJs(`document.getElementById('dock-staff').click()`);
    await sleep(150);
    const staffGaugeOk = await evalJs(`(() => {
      const bars = document.querySelectorAll('.staff-stat-grid .ss-fill').length;
      const eng = document.querySelectorAll('.ss-energy .ss-fill').length;
      const mb = document.getElementById('modal-body');
      return { bars, eng, overflowX: mb.scrollWidth > mb.clientWidth + 1 };
    })()`);
    assert.ok(staffGaugeOk.bars >= 8 && staffGaugeOk.eng >= 2, 'staff modal must render stat bars and energy bars');
    assert.strictEqual(staffGaugeOk.overflowX, false, 'staff modal must not overflow horizontally');
    await saveShot('staff_gauges_375.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    // Equipment modal 4-phase capacity mini-gauges
    await evalJs(`document.getElementById('dock-equip').click()`);
    await sleep(150);
    await evalJs(`document.querySelector('[data-et=build]').click()`);
    await sleep(150);
    const capGaugeOk = await evalJs(`(() => {
      const cols = document.querySelectorAll('.cap-bars .cap-col').length;
      const mb = document.getElementById('modal-body');
      return { cols, overflowX: mb.scrollWidth > mb.clientWidth + 1 };
    })()`);
    assert.strictEqual(capGaugeOk.cols, 4, 'equipment tab must render 4 phase capacity mini-gauges');
    assert.strictEqual(capGaugeOk.overflowX, false, 'equipment modal must not overflow horizontally');
    await saveShot('equip_gauges_375.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    console.log('PASS E2E 10: フルブリード描画・周辺工業団地・全5種パラメーターゲージ(375pxオーバーフローなし)');

    // 11. 4-direction cars & visual card UX modals (spot / new project / procure / staff train)
    await evalJs(`document.getElementById('cam-reset').click()`);
    await sleep(300);
    await saveShot('road_cars_4x4.png');

    // Spot modal visual cards & zero overflow
    await evalJs(`document.getElementById('dock-spot').click()`);
    await sleep(160);
    const spotCheck = await evalJs(`(() => {
      const cards = document.querySelectorAll('.spot-card').length;
      const effBars = document.querySelectorAll('.spot-eff-fill').length;
      const mb = document.getElementById('modal-body');
      return { cards, effBars, overflowX: mb.scrollWidth > mb.clientWidth + 1 };
    })()`);
    assert.strictEqual(spotCheck.cards, 4, `expected 4 spot cards, got ${spotCheck.cards}`);
    assert.strictEqual(spotCheck.effBars, 4, `expected 4 spot efficiency bars, got ${spotCheck.effBars}`);
    assert.strictEqual(spotCheck.overflowX, false, 'spot modal must not overflow horizontally');
    await saveShot('spot_ux_375.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    // Verify quote modal resets scrollTop after scrolling another modal (#dock-equip) and preserves scroll on option pick
    await evalJs(`document.getElementById('dock-equip').click()`);
    await sleep(140);
    await evalJs(`(() => { const mb = document.getElementById('modal-body'); mb.scrollTop = mb.scrollHeight; })()`);
    await sleep(60);
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);
    await evalJs(`document.getElementById('dock-new').click()`);
    await sleep(160);
    const npCheck = await evalJs(`(() => {
      const title = document.getElementById('modal-title').textContent;
      const kpis = document.querySelectorAll('.quote-kpi-grid .quote-kpi').length;
      const fold = document.querySelector('details.goal-fold');
      const mb = document.getElementById('modal-body');
      const foot = document.getElementById('modal-foot').getBoundingClientRect();
      return {
        title,
        h: mb.getBoundingClientRect().height,
        scrollTop: mb.scrollTop,
        textLen: mb.textContent.trim().length,
        kpis,
        hasFold: !!fold,
        foldOpen: fold ? fold.open : false,
        overflowX: mb.scrollWidth > mb.clientWidth + 1,
        footVisible: foot.bottom <= window.innerHeight + 2
      };
    })()`);
    assert.strictEqual(npCheck.title, '新規金型案件の企画・見積り');
    assert.ok(npCheck.h >= 200, `new project modal body height too small: ${npCheck.h}`);
    assert.strictEqual(npCheck.scrollTop, 0, `new project modal must reset scrollTop after equip modal scroll, got ${npCheck.scrollTop}`);
    assert.ok(npCheck.textLen > 100, `new project modal body appears blank: len=${npCheck.textLen}`);
    assert.strictEqual(npCheck.kpis, 4, `expected 4 quote KPI cells, got ${npCheck.kpis}`);
    assert.strictEqual(npCheck.hasFold, true, 'expected collapsible goal-fold for locked parts');
    assert.strictEqual(npCheck.overflowX, false, 'new project modal must not overflow horizontally');
    assert.strictEqual(npCheck.footVisible, true, 'new project modal footer must stay within viewport');
    await saveShot('newproj_ux_375.png');
    const scrollPreserve = await evalJs(`(() => {
      const mb = document.getElementById('modal-body');
      mb.scrollTop = 180;
      const before = mb.scrollTop;
      document.querySelector('[data-pick=policy][data-id=quality]').click();
      return { before, after: mb.scrollTop };
    })()`);
    assert.ok(scrollPreserve.before > 0 && Math.abs(scrollPreserve.after - scrollPreserve.before) <= 20, `expected scroll preservation on option pick, got ${JSON.stringify(scrollPreserve)}`);
    // Compare the lower quote options, move a point, undo and return to the same section.
    const comparison = await evalJs(`(() => {
      const get = selector => document.querySelector(selector);
      const mb = get('#modal-body');
      get('[data-jump="quote-treatment"]').click();
      const before = get('.quote-live').textContent;
      get('[data-pick="treat"]:not(.selected)').click();
      const summary = get('.quote-live');
      const changed = summary.textContent !== before;
      const visible = summary.getBoundingClientRect().bottom <= innerHeight;
      const scroll = mb.scrollTop;
      const footerProfit = get('.quote-live b').textContent;
      get('#btn-to-dir').click();
      const matches = get('#modal-sec-note').textContent.includes('予想粗利 ' + footerProfit);
      const values = () => Array.from(mb.querySelectorAll('.dir-val'), x => x.textContent).join(',');
      const original = values();
      const blocked = get('[data-v="1"]').disabled && get('#dir-reset').disabled;
      get('[data-v="-1"]:enabled').click();
      get('[data-d="setup"][data-v="1"]').click();
      const moved = original !== values();
      get('#dir-reset').click();
      const restored = original === values();
      get('#btn-dir-back').click();
      return {changed, visible, matches, blocked, moved, restored, scrolled:scroll>0,
        returned:Math.abs(mb.scrollTop-scroll)<2, fits:mb.scrollWidth<=mb.clientWidth+1};
    })()`);
    for (const [key, ok] of Object.entries(comparison)) assert.ok(ok, 'quote UX: ' + key);
    await saveShot('quote-comparison.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    // Procure modal stat pills
    await evalJs(`document.getElementById('btn-procure').click()`);
    await sleep(160);
    const procCheck = await evalJs(`(() => {
      const pills = document.querySelectorAll('.stat-pill').length;
      const mb = document.getElementById('modal-body');
      return { pills, overflowX: mb.scrollWidth > mb.clientWidth + 1 };
    })()`);
    assert.ok(procCheck.pills >= 4, `expected colored stat pills in procure modal, got ${procCheck.pills}`);
    assert.strictEqual(procCheck.overflowX, false, 'procure modal must not overflow horizontally');
    await saveShot('procure_ux_375.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    // Staff train tab visual chips
    await evalJs(`document.getElementById('dock-staff').click()`);
    await sleep(140);
    await evalJs(`document.querySelector('[data-st=train]').click()`);
    await sleep(160);
    const trainCheck = await evalJs(`(() => {
      const pills = document.querySelectorAll('.stat-pill').length;
      const chips = document.querySelectorAll('.kpi-chip').length;
      const mb = document.getElementById('modal-body');
      return { pills, chips, overflowX: mb.scrollWidth > mb.clientWidth + 1 };
    })()`);
    assert.ok(trainCheck.pills >= 4 && trainCheck.chips >= 8, `expected visual pills/chips in train tab, got ${JSON.stringify(trainCheck)}`);
    assert.strictEqual(trainCheck.overflowX, false, 'staff train tab must not overflow horizontally');
    await saveShot('train_ux_375.png');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    // Equip expand tab Before -> After comparison
    await evalJs(`document.getElementById('dock-equip').click()`);
    await sleep(140);
    await evalJs(`document.querySelector('[data-et=move]').click()`);
    await sleep(160);
    const expCheck = await evalJs(`(() => {
      const rows = document.querySelectorAll('.expand-cmp .expand-row').length;
      const mb = document.getElementById('modal-body');
      return { rows, overflowX: mb.scrollWidth > mb.clientWidth + 1 };
    })()`);
    assert.strictEqual(expCheck.rows, 4, `expected 4 Before->After rows in expand tab, got ${expCheck.rows}`);
    assert.strictEqual(expCheck.overflowX, false, 'expand tab must not overflow horizontally');
    await evalJs(`document.getElementById('modal-close').click()`);
    await sleep(100);

    console.log('PASS E2E 11: 4方向車両描画・スポット/新規見積り/部品/教育/拡張のビジュアルカードUX');

    // The guide now sits alongside the secretary's speech. Exercise the new controls on a short screen.
    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true }, sessionId);
    async function reloadGame() {
      await send('Page.reload', {}, sessionId);
      await sleep(700);
    }
    const press = selector => evalJs("document.querySelector(" + JSON.stringify(selector) + ").click()");
    await evalJs('localStorage.removeItem(KG.sim.SAVE_KEY)');
    await reloadGame();
    await press('#btn-title-new'); await press('#btn-intro-go');
    for (const speed of ['1x','2x','4x']) {
      await press('#btn-pause');
      assert.ok(await evalJs('JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY)).paused'));
      await press('#btn-pause');
      assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'), speed);
      await press('#btn-speed');
    }
    await press('#btn-pause');
    await press('#dock-new'); await press('#btn-to-dir');
    await saveShot('forecast.png');
    const forecastNote = await evalJs('document.querySelector("#modal-sec-note").textContent');
    await press('#btn-dir-go');
    for (let n = 0; n < 30 && !await evalJs('!!document.querySelector("[data-assign]")'); n++) await sleep(50);
    await press('[data-assign]');
    await sleep(250);
    const forecastValue = await evalJs('document.querySelector("#profit-detail b").textContent');
    assert.ok(forecastNote.includes('予想粗利 '+forecastValue));
    await saveShot('active.png');
    await press('#profit-detail');
    assert.ok(await evalJs('document.querySelector("#modal-body").textContent.includes("予想原価")'));
    await saveShot('ledger.png');
    await press('#modal-close');
    await press('#project-list');
    await saveShot('project-list.png');
    await press('[data-project]');
    await evalJs('Storage.prototype.setItem = () => { throw new Error("quota"); }');
    await press('#btn-pause');
    assert.ok(await evalJs('!document.querySelector("#save-alert").hidden'));
    await reloadGame();
    await evalJs('window.confirm = () => false');
    await press('#btn-title-new');
    assert.ok(await evalJs('!document.querySelector("#title-screen").classList.contains("hidden")'));
    await evalJs('window.confirm = () => true');
    await press('#btn-title-new');
    assert.strictEqual(await evalJs('JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY)).projects.length'),1);
    await reloadGame();
    await press('#btn-title-continue');
    assert.ok(await evalJs('!!document.querySelector("#profit-detail")'));
    console.log('PASS E2E 12: pause, profit, project list, save errors and overwrite protection');

    await evalJs(`(() => {
      const g = JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY));
      const p = g.projects[0];
      p.phase = 'tryout'; p.progress = 100; p.partId = 'door';
      KG.sim.beginIncident(g, 'draw_split', p.id, () => 0.1);
      g.milestoneQueue = []; g.paused = true;
      localStorage.setItem(KG.sim.SAVE_KEY, JSON.stringify(g));
    })()`);
    await reloadGame(); await press('#btn-title-continue');
    await evalJs('Math.random=()=>0.99; window.originalSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw Error("quota") }');
    await press('[data-evch="0"]');
    assert.ok(await evalJs('document.querySelector("#modal-title").textContent.includes("ドロー型")'));
    await evalJs('Storage.prototype.setItem = window.originalSet');
    await press('[data-evch="0"]');
    await reloadGame(); await press('#btn-title-continue');
    assert.ok(await evalJs('document.querySelector("#modal-title").textContent.includes("精度")'));
    await press('[data-evch="0"]');
    await reloadGame(); await press('#btn-title-continue');
    await press('#profit-detail'); await press('.ledger summary');
    assert.ok(await evalJs('document.querySelector(".ledger").textContent.includes("205万")'));
    await saveShot('incident.png');
    console.log('PASS E2E 13: resume coating follow-up and charge only once');

    // Company-wide decisions can occur even before the first order.
    await evalJs(`(() => {
      const g = KG.sim.createInitialState();
      g.introShown = true; g.paused = true;
      g.pendingTickEvents = ['macro','access','schedule'].map(id => ({type:'random', event:{id}}));
      localStorage.setItem(KG.sim.SAVE_KEY, JSON.stringify(g));
    })()`);
    await reloadGame(); await press('#btn-title-continue');
    const saved = () => evalJs('JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY))');
    for (const id of ['macro','access','schedule']) {
      assert.strictEqual((await saved()).activeIncident.id, id);
      await press('[data-evch="0"]'); await sleep(240);
    }
    assert.strictEqual(Object.keys((await saved()).office).length, 3);
    await press('#dock-info'); await press('[data-it="sys"]');
    await saveShot('office.png');
    await evalJs(`(() => {
      const g = JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY));
      const {project:p} = KG.sim.startMainProject(g);
      g.milestoneQueue = [];
      g.pendingTickEvents = ['quote_crash','mystery_factor'].map(id => ({type:'random',event:{id,projId:p.id}}));
      localStorage.setItem(KG.sim.SAVE_KEY, JSON.stringify(g));
    })()`);
    await reloadGame(); await press('#btn-title-continue');
    await press('[data-evch="0"]'); await sleep(240);
    await saveShot('factor.png');
    await evalJs('Math.random=()=>0.1');
    await press('[data-evch="1"]'); await sleep(240);
    assert.strictEqual((await saved()).projects[0].reworkCost,107);
    await press('#btn-procure'); await press('[data-pt=out]'); await press('[data-out=local_rough]');
    await sleep(300);
    assert.strictEqual((await saved()).activeIncident.id,'vendor_lie');
    await saveShot('vendor.png');
    await press('[data-evch="1"]');
    assert.strictEqual((await saved()).projects[0].waitWeeks,2);
    assert.ok(await evalJs('document.querySelector("#proj-bottleneck").textContent.includes("外注待ち")'));
    console.log('PASS E2E 14: office investments, Excel incidents and supplier delay');

    // Load a v8 in-flight job, deliver it, then resume the same audit without charging twice.
    const legacy = await evalJs(`(() => {
      const g = KG.sim.createInitialState();
      g.introShown = true; g.paused = true; g.tutDone = true;
      const p = KG.sim.startMainProject(g).project;
      g.schemaVersion = 8; delete g.dies; delete g.nextEventSeq;
      delete p.workByPhase; delete p.phaseLeads; delete p.workStartElapsed;
      delete p.quoteAtOrder; delete p.dieId; delete p.partialRecord;
      p.phase='tryout'; p.progress=100; p.bugs=1;
      g.milestoneQueue=[];
      const raw = JSON.stringify(g);
      localStorage.setItem(KG.sim.SAVE_KEY,raw);
      return raw;
    })()`);
    await reloadGame();
    assert.ok(await evalJs('!!document.querySelector("#btn-original-save").offsetHeight'));
    assert.strictEqual(await evalJs('localStorage.getItem(KG.sim.SAVE_KEY)'),legacy);
    await saveShot('v8-backup.png');
    await press('#btn-title-continue'); await press('#btn-ship-now');
    const delivered = await saved();
    assert.strictEqual(delivered.schemaVersion,9);
    assert.deepStrictEqual(Object.keys(delivered.dies),['D-0001']);
    assert.strictEqual(delivered.history[0].quoteAtOrder,null);
    assert.ok(delivered.history[0].partialRecord);
    assert.deepStrictEqual(delivered.history[0].workByPhase, {}, 'shipping immediately adds no fictitious trial work');
    await reloadGame(); await press('#btn-title-continue');
    const resumed = await saved();
    assert.strictEqual(resumed.history.length,1);
    assert.strictEqual(resumed.money,delivered.money);
    assert.strictEqual(resumed.activeAudit.record.dieId,'D-0001');
    for (const raw of ['{invalid', JSON.stringify({...resumed,schemaVersion:10})]) {
      await evalJs('localStorage.setItem(KG.sim.SAVE_KEY,' + JSON.stringify(raw) + ')');
      await reloadGame();
      assert.ok(await evalJs('document.querySelector("#btn-title-new").disabled'));
      assert.strictEqual(await evalJs('localStorage.getItem(KG.sim.SAVE_KEY)'),raw);
    }
    console.log('PASS E2E 15: v8 backup, ledger migration, audit resume and overwrite protection');

    const seedLife = async (extra='', year=1) => {
      await evalJs(`(()=>{
        const s=KG.sim, g=s.createInitialState();
        g.year=${year}; g.money=30000; g.introShown=true; g.tutDone=true; g.rp=100;
        const p=s.startMainProject(g).project;
        s.assignPhaseLead(g,p,'design',g.staff[0].id);
        p.phase='tryout'; p.progress=100; p.bugs=2;
        s.resolveShopChoice(g,p,s.getShopIncident('draw_split').choices[0],()=>0);
        s.resolveShopChoice(g,p,s.getShopIncident('coat_drift').choices[0]);
        s.finishProject(g,p);
        for(let i=0;i<12;i++) s.stepWeek(g,{rng:()=>0.99});
        g.milestoneQueue=[]; g.pendingTickEvents=[]; g.paused=true;
        ${extra}
        localStorage.setItem(s.SAVE_KEY,JSON.stringify(g));
      })()`);
      await reloadGame(); await press('#btn-title-continue');
    };
    for (const width of [320,375,412]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:667,deviceScaleFactor:1,mobile:true},sessionId);
      await seedLife('g.speed=4;');
      assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'1x');
      assert.ok(await evalJs('document.querySelector("#inbox").innerText.includes("等速中")'));
      await press('#dock-new');
      assert.ok(await evalJs('!document.querySelector("#buyer-deal").open'));
      await press('#buyer-deal summary'); await press('#negotiate'); await press('#previous summary');
      assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("個人信頼＋2")'));
      assert.ok(await evalJs('document.querySelector("#previous").innerText.includes("205万")'));
      const fits = () => evalJs('document.querySelector("#modal-body").scrollWidth <= document.querySelector("#modal-body").clientWidth+1');
      assert.ok(await fits(),'quote '+width);
      await press('#modal-close'); await press('#inbox');
      assert.ok(await fits(),'service '+width);
      assert.ok(await evalJs('document.querySelector("[data-service=internal]").innerText.includes("支払後")'));
      assert.ok(await evalJs('document.querySelector(".allocation").innerText.includes("次週")'));
      await saveShot('service-'+width+'.png');
      await press('[data-service=internal]');
      await reloadGame(); await press('#btn-title-continue');
      assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'4x');
      assert.strictEqual((await saved()).projects[0].serviceOrderId,1);
      await press('#dock-info'); await press('[data-it=hist]'); await press('.ops summary');
      assert.ok(await fits(),'ledger '+width);
      assert.ok(await evalJs('!document.querySelector("[data-move]")'));
    }
    console.log('PASS E2E 16: quote, service and ledger across 320/375/412');
    await seedLife('g.office.macro=true;');
    await press('#dock-staff'); await press('#succession');
    await press('[data-hr=mentor]'); await press('[data-hr=owner]'); await press('[data-hr=manual]');
    await press('[data-hr=notice]'); await press('#modal-close');
    await press('#dock-info'); await press('[data-it=hist]');
    await press('.ops summary'); await press('.ops details:has([data-move=visit]) > summary');
    assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("1プレイにつき1件限り")'));
    await press('[data-move=visit]');
    const moved=await saved();
    assert.ok(moved.manual && moved.departure && moved.handoffs.length===1);
    assert.strictEqual(moved.transfer.route,'visit');
    assert.strictEqual(moved.serviceOrders[0].state,'expired');
    console.log('PASS E2E 17: succession, manual and transfer');
    for (const choice of ['cont','ng']) {
      await seedLife('g.year=15; g.month=12; g.activeAward=s.evaluateYearAwards(g);');
      await sleep(350*(await saved()).activeAward.rows.length+100);
      await press('#aw-summary');
      assert.ok((await saved()).activeEnding);
      await reloadGame(); await press('#btn-title-continue');
      await press('#ending-story'); await press('#story-back');
      await press('#end-'+choice);
      if(choice==='ng') await press('#btn-intro-go');
      const endSave=await saved();
      assert.strictEqual(endSave.history.length,choice==='ng'?0:1);
      assert.strictEqual(endSave.serviceOrders.length,choice==='ng'?0:1);
      assert.ok(!endSave.activeEnding);
    }
    console.log('PASS E2E 18: 15-year continuation and new game plus');

    const timings=await evalJs(`(()=>{
      const s=KG.sim,g=s.createInitialState(),samples=[];
      g.money=100000; g.introShown=true; g.tutDone=true;
      for(let i=1;i<=1440;i++){
        if(!g.projects.length) s.startMainProject(g);
        g.milestoneQueue=[];
        s.stepWeek(g,{rng:()=>0.73});
        if(i%720===0){
          const start=performance.now(), json=JSON.stringify(g);
          localStorage.setItem(s.SAVE_KEY,json);
          const mid=performance.now(), copy=s.migrateSave(JSON.parse(localStorage.getItem(s.SAVE_KEY)));
          samples.push({weeks:i,count:copy.history.length,bytes:new Blob([json]).size,saveMs:mid-start,loadMs:performance.now()-mid});
        }
      }
      return samples;
    })()`);
    console.log('Long saves',JSON.stringify(timings));
    await reloadGame(); await press('#btn-title-continue');
    await press('#dock-info'); await press('[data-it=hist]');
    assert.strictEqual(await evalJs('document.querySelectorAll("#modal-body .item-info > details.ops").length'),timings[1].count);
    const countVisible=async(text,filter='')=>evalJs(`(()=>{
      const input=document.querySelector('#die-search'),select=document.querySelector('#die-filter');
      input.value=${JSON.stringify(text)}; select.value=${JSON.stringify(filter)};
      input.dispatchEvent(new Event('input'));
      return document.querySelectorAll('#die-list > :not([hidden])').length;
    })()`);
    assert.strictEqual(await countVisible('Ｄ０００１'),1);
    assert.strictEqual(await countVisible('存在しない型'),0);
    assert.strictEqual(await countVisible('','loss'),(await saved()).history.filter(h=>h.profit<0).length);
    assert.strictEqual(await countVisible(''),timings[1].count);
    await saveShot('ledger-filter.png');
    console.log('PASS E2E 19: 1440-week ledger load');

    await send('Emulation.setDeviceMetricsOverride',{width:320,height:667,deviceScaleFactor:1,mobile:true},sessionId);
    await seedLife(`for(let i=0;i<2;i++){
      const job=s.startMainProject(g).project;
      s.assignPhaseLead(g,job,'design',1);
      job.phase='tryout';job.progress=100;job.bugs=2;
      s.finishProject(g,job);
    }
    g.milestoneQueue=[];`);
    await press('#dock-staff'); await press('#succession'); await press('[data-profile="1"] summary');
    await press('[data-hr=promote]'); await press('[data-hr=mentor]');
    assert.strictEqual((await saved()).staff[0].rank,1);
    await saveShot('career.png');
    await press('[data-career="1"]'); await press('[data-category="納品"]');
    assert.strictEqual(await evalJs('document.querySelectorAll(".story-entry").length'),3);
    await press('#story-back'); await press('[data-profile="1"] details summary');
    await press('[data-hr=independent]');
    const advanceSaved = n=>evalJs(`(()=>{
      const s=KG.sim,g=s.migrateSave(JSON.parse(localStorage.getItem(s.SAVE_KEY)));
      g.paused=false;
      for(let i=0;i<${n};i++)s.stepWeek(g,{rng:()=>0.99});
      g.paused=true;
      localStorage.setItem(s.SAVE_KEY,JSON.stringify(g));
    })()`);
    await advanceSaved(12);
    await reloadGame(); await press('#btn-title-continue');
    await press('#inbox'); await press('[data-service=partner]');
    assert.strictEqual((await saved()).serviceOrders.at(-1).partnerName,(await saved()).retirees[0].name);
    await advanceSaved(384);
    await reloadGame(); await press('#btn-title-continue');
    await press('#dock-staff'); await press('#succession');
    assert.ok(await evalJs('document.querySelector("[data-alumni=rehire]").offsetHeight>0'));
    assert.ok(await evalJs('document.querySelector("#modal-body").scrollWidth<=document.querySelector("#modal-body").clientWidth+1'));
    await saveShot('alumni.png');
    await press('[data-alumni=rehire]');
    await reloadGame(); await press('#btn-title-continue');
    const returned=await saved();
    assert.strictEqual(returned.retirees.length,0);
    assert.strictEqual(returned.staff.find(s=>s.id===1).rank,1);
    await press('#dock-info'); await press('[data-it=hist]'); await press('#chronicle'); await press('[data-category="人材"]');
    assert.ok(await evalJs('document.querySelector("#story-rows").textContent.includes("再雇用")'));
    await saveShot('chronicle.png');
    console.log('PASS E2E 20: promotion, mentorship, spin-off, repair partner, eight-year call, rehire and chronicle');

    await seedLife(`const job=s.startMainProject(g).project;
      job.phase='tryout';job.progress=100;job.bugs=0;
      s.finishProject(g,job);
      g.milestoneQueue=[];g.speed=4;`);
    await press('#dock-new'); await press('#buyer-deal summary');
    assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("購買課長")'));
    await press('#modal-close');
    await advanceSaved(84);
    await reloadGame(); await press('#btn-title-continue');
    assert.ok(!(await saved()).referral);
    await press('#dock-equip'); await press('[data-et=oem]'); await press('#buyers summary');
    assert.ok(await evalJs('document.querySelector("#buyers").innerText.includes("認定が必要")'));
    await saveShot('buyers.png');
    await press('[data-buyoem=g2]'); await press('#modal-close');
    await advanceSaved(1);
    await reloadGame(); await press('#btn-title-continue');
    assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'1x');
    assert.ok(await evalJs('document.querySelector("#inbox").innerText.includes("等速中")'));
    const offer=(await saved()).referral;
    assert.strictEqual(offer.draft.oemId,'g2');
    await press('#inbox');
    assert.ok(await evalJs('document.querySelector(".referral").innerText.includes("D-0002")'));
    assert.ok(await evalJs('document.querySelector("#modal-body").scrollWidth<=document.querySelector("#modal-body").clientWidth+1'));
    await saveShot('referral.png');
    await evalJs('window.saveRef=Storage.prototype.setItem; Storage.prototype.setItem=()=>{throw Error("quota")}');
    await press('[data-refer=accept]');
    assert.strictEqual((await saved()).projects.length,0);
    await evalJs('Storage.prototype.setItem=window.saveRef');
    await press('[data-refer=accept]'); await press('[data-assign]');
    await reloadGame(); await press('#btn-title-continue');
    const ordered=await saved();
    assert.strictEqual(ordered.referral,null);
    assert.strictEqual(ordered.projects.length,1);
    assert.strictEqual(ordered.projects[0].baseContractPay,offer.terms.baseContractPay);
    assert.strictEqual(ordered.projects[0].quoteAtOrder.sourceDie,'D-0002');
    await press('#dock-info'); await press('[data-it=hist]'); await press('#chronicle'); await press('[data-category="顧客"]');
    assert.ok(await evalJs('document.querySelector("#story-rows").innerText.includes("指名案件を受注")'));
    await saveShot('referral-story.png');
    console.log('PASS E2E 21: promotion, transfer, certification, referral, storage retry and customer timeline');

    // Phase 9: a documented cause crosses customers and survives reopening the quote.
    await seedLife(`const p2=s.startMainProject(g).project;
      s.resolveShopChoice(g,p2,s.getShopIncident('wrong_part_no').choices[0]);
      p2.phase='tryout';p2.progress=100;p2.bugs=0;s.finishProject(g,p2);
      g.milestoneQueue=[];`);
    await press('#dock-new'); await press('#quote-risk summary');
    const beforeReport=await saved();
    await press('#quote-risk [data-report$=wrong_part_no]');
    assert.strictEqual((await saved()).rp,beforeReport.rp-6);
    await press('#modal-close'); await reloadGame(); await press('#btn-title-continue');
    await press('#hud-money-wrap'); await press('[data-desk=quality]');
    assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("標準化済み")'));
    await saveShot('quality.png'); await press('#modal-close');
    await press('#dock-new'); await press('#btn-to-dir'); await press('#btn-dir-go');
    await sleep(350); await press('[data-assign]');
    assert.strictEqual((await saved()).projects[0].progress,5);
    await advanceSaved(1);
    assert.ok((await saved()).projects[0].risks.some(r=>r.id==='wrong_part_no' && r.prevented));
    console.log('PASS E2E 22: report, design reuse and prevention');
    await seedLife(`g.vendorStats[0]={state:'crisis',orders:5,until:s.weekIndex(g)+6,late:1,incorrect:1,bugs:0};
      g.vendorStats[1]={state:'closed',orders:6,late:0,incorrect:0,bugs:2};g.money=1500;`);
    await press('#dock-info'); await press('.urgent [data-manage=supply]');
    await saveShot('supply.png');
    await press('[data-supply=support]'); await press('[data-supply=buy][data-index="1"]');
    const company=await saved();
    assert.strictEqual(company.money,880);
    assert.strictEqual(company.vendorStats[0].state,'backed');
    assert.strictEqual(company.vendorStats[1].state,'owned');
    await press('[data-desk=cash]'); await saveShot('finance.png');
    await seedLife('g.money=0;');
    await press('#hud-money-wrap'); await press('#borrow');
    assert.strictEqual((await saved()).money,300);
    assert.strictEqual((await saved()).loan,336);
    await advanceSaved(4); assert.strictEqual((await saved()).loan,308);
    console.log('PASS E2E 23: supplier rescue, acquisition and cash flow');
    await seedLife('g.year=15;g.month=12;g.activeAward=s.evaluateYearAwards(g);');
    await sleep(350*(await saved()).activeAward.rows.length+100);
    await press('#aw-summary'); await press('#passing > summary');
    await press('#passing .ops summary'); await saveShot('president.png');
    await press('[data-president="1"]');
    const inherited=await saved();
    assert.strictEqual(inherited.successor.id,1);
    assert.strictEqual(inherited.rankings.length,1);
    assert.ok(!inherited.activeEnding);
    await evalJs(`(()=>{
      const s=KG.sim,g=s.migrateSave(JSON.parse(localStorage.getItem(s.SAVE_KEY)));
      g.year=30;g.month=11;g.week=4;g.paused=false;
      const events=s.stepWeek(g,{rng:()=>0.73}).events;
      g.pendingTickEvents=events;g.paused=true;
      localStorage.setItem(s.SAVE_KEY,JSON.stringify(g));
    })()`);
    await reloadGame(); await press('#btn-title-continue');
    await sleep(350*(await saved()).activeAward.rows.length+100);
    await press('#aw-summary');
    assert.ok(await evalJs('document.querySelector("#modal-title").textContent.includes("30年")'));
    assert.strictEqual((await saved()).rankings.length,2);
    await saveShot('thirty.png');
    await reloadGame(); await press('#btn-title-continue'); await press('#end-ng');
    assert.ok(await evalJs('document.querySelector("#intro-detail").checked'));
    await evalJs('document.querySelector("#game-mode").value="easy"');
    await press('#btn-intro-go');
    const round=await saved();
    assert.strictEqual(round.detailedMenus,true);
    assert.strictEqual(round.money,1200);
    assert.strictEqual(round.successor,null);
    assert.strictEqual(round.rankings.length,2);
    assert.strictEqual(round.cleared30,false);
    console.log('PASS E2E 24: second generation, year 30, rankings and difficulty');

    await seedLife(`const second=s.startMainProject(g).project;
      s.resolveShopChoice(g,second,s.getShopIncident('wrong_part_no').choices[0]);
      second.phase='tryout';second.progress=100;second.bugs=0;s.finishProject(g,second);
      const third=s.startMainProject(g).project;
      g.milestoneQueue=[];g.paused=false;
      const tick=s.stepWeek(g,{rng:()=>0.1});
      g.paused=true;g.pendingTickEvents=tick.events;`);
    assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("再発 ／ D-0002")'));
    await reloadGame(); await press('#btn-title-continue');
    await press('[data-evch="0"]'); await sleep(200);
    assert.strictEqual((await saved()).projects[0].reworkCost,42);
    await reloadGame(); await press('#btn-title-continue');
    assert.strictEqual((await saved()).projects[0].incidentLog.length,1);
    console.log('PASS E2E 25: recurring issue retains prior die ID and charges once');

    await send('Emulation.setDeviceMetricsOverride', {width:412,height:860,deviceScaleFactor:1,mobile:true},sessionId);
    await seedLife(`g.month=12;g.history[0].delayWeeks=4;g.history[0].year=g.year;
      g.activeAward=s.evaluateYearAwards(g);`);
    await sleep(320*(await saved()).activeAward.rows.length+300);
    assert.ok(await evalJs('document.querySelector(".aw-row.recall .aw-badge")?.textContent.includes("💀")'));
    assert.ok(await evalJs('!document.querySelector("#aw-ok").disabled'));
    assert.ok(await evalJs('document.querySelector("#aw-sum-t").textContent.includes("リコール大賞")'));
    assert.ok(await evalJs('document.querySelector("#aw-sum-s").textContent.includes("反省で研究+12P")'));
    await saveShot('recall.png');
    await press('#aw-ok');
    assert.ok(!(await saved()).activeAward);
    console.log('PASS E2E 26: recall winner revealed and award dismissed');

    await seedLife('g.money=-1100;');
    assert.ok(await evalJs('document.querySelector("#dock-spot").classList.contains("recovery")'));
    await press('#dock-new');
    assert.ok(await evalJs('document.querySelector("#btn-to-dir").disabled'));
    await press('#credit-spot'); await press('[data-spot=repair]');
    assert.strictEqual((await saved()).projects[0].type,'spot');
    assert.strictEqual((await saved()).money,-1100);
    console.log('PASS E2E 27: recovery order below credit limit');

    await seedLife('g.year=2;');
    await press('#dock-staff'); await press('#auto-lead');
    assert.strictEqual((await saved()).autoLead,true);
    await reloadGame(); await press('#btn-title-continue');
    await press('#dock-new'); await press('#btn-to-dir'); await press('#btn-dir-go');
    await sleep(250);
    const autoOrder=(await saved()).projects[0];
    assert.ok(autoOrder.phaseLeads.design.staffId);
    const welcome=await evalJs('document.querySelector("#sec-bubble").innerText');
    assert.ok(welcome.includes(autoOrder.phaseLeads.design.name) && welcome.includes("おまかせ") && welcome.includes("205万"),welcome);
    assert.ok(await evalJs('!document.querySelector("#modal-backdrop.open")'));
    assert.ok(await evalJs('document.querySelector(".proj-tab").innerText.includes("ブラケ ")'));
    await press('#dock-new');
    assert.ok(await evalJs('document.querySelector(".capacity-warning").innerText.includes("遅延")'));
    assert.ok(await evalJs('document.querySelector("#modal-sec-note").scrollWidth<=document.querySelector("#modal-sec-note").clientWidth+1'));
    await saveShot('parallel.png');
    await press('#modal-close');
    await evalJs(`(()=>{
      const g=JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY)),p=g.projects[0];
      g.milestoneQueue=['dr40','fin80'].map(type=>({type,projId:p.id}));
      localStorage.setItem(KG.sim.SAVE_KEY,JSON.stringify(g));
    })()`);
    await reloadGame(); await press('#btn-title-continue');
    await press('[data-evch="0"]'); await sleep(300);
    const leaders=(await saved()).projects[0].phaseLeads;
    assert.ok(leaders.machining.staffId && leaders.finishing.staffId);
    await press('#dock-staff'); await press('#auto-lead');
    assert.strictEqual((await saved()).autoLead,false);
    console.log('PASS E2E 28: automatic leads, manual review, workload warning and short tab');

    await seedLife(`const job=s.startMainProject(g).project;
      s.resolveShopChoice(g,job,s.getShopIncident('wrong_part_no').choices[0]);
      job.phase='tryout';job.progress=100;job.bugs=0;s.finishProject(g,job);
      g.milestoneQueue=[];`);
    assert.ok(await evalJs('document.querySelector("#dock-info").classList.contains("has-notice")'));
    await press('#dock-info'); await press('.urgent [data-manage=quality]');
    assert.ok(await evalJs('!!document.querySelector("[data-report]")'));
    await press('#modal-close'); await press('#cam-reset');
    assert.ok(await evalJs('document.querySelector("#toast.show").getBoundingClientRect().top>=document.querySelector("#hud").getBoundingClientRect().bottom'));
    console.log('PASS E2E 29: report notice, meeting shortcut and toast below HUD');

    await seedLife(`g.speed=4;
      g.vendorStats[0]={orders:4,state:'raised',late:0,incorrect:0,bugs:0};
      const job=s.startMainProject(g).project;job.progress=25;g.milestoneQueue=[];`,3);
    await press('#btn-speed');
    assert.ok(await evalJs('!document.querySelector("#inbox").innerText.includes("等速中")'));
    await press('#dock-new');
    assert.ok(await evalJs('document.querySelector(".market-strip").innerText.includes("最短6週")'));
    await press('#modal-close');await press('#btn-procure');await press('[data-pt=out]');
    await evalJs(`(()=>{const rng=Math.random;Math.random=()=>0.99;
      try {document.querySelector('[data-out=local_rough]').click()} finally {Math.random=rng}})()`);
    assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("あと24週")'));
    await saveShot('vendor-crisis.png');
    const afterFifth=await saved();
    await press('#vendor-meeting');
    assert.ok(await evalJs('!!document.querySelector("[data-supply=support]")'));
    await press('#modal-close');await sleep(200);
    assert.ok(await evalJs('!!document.querySelector("[data-evch]")'),'DR after vendor meeting');
    await press('[data-evch="0"]');await press('[data-assign]');
    await reloadGame();await press('#btn-title-continue');
    assert.ok(await evalJs('!document.querySelector("#vendor-meeting")'));
    assert.strictEqual((await saved()).vendorStats[0].orders,5);
    assert.strictEqual((await saved()).money,afterFifth.money);
    await seedLife(`g.vendorStats[0]={orders:4,state:'raised',late:0,incorrect:0,bugs:0};
      const job=s.startMainProject(g).project;job.progress=0;g.milestoneQueue=[];`);
    await press('#btn-procure');await press('[data-pt=out]');await press('[data-out=local_rough]');
    await press('#vendor-later');
    assert.strictEqual((await saved()).vendorStats[0].state,'crisis');
    assert.ok(await evalJs('!document.querySelector("#vendor-later") || !document.querySelector("#modal-backdrop.open")'));
    console.log('PASS E2E 30: downturn, speed override, supplier crisis and queued review');

    for (const width of [320,412]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===320?568:860,deviceScaleFactor:1,mobile:true},sessionId);
      await seedLife(`g.companyName='浜風精密金型工業株式会社';
        g.serviceOrders=[];g.nextRequestWeek=0;g.speed=4;`);
      await press('#btn-pause');
      for (let i=0;i<40 && !await evalJs('document.querySelector("#toast.show")?.textContent.includes("修理・補給")');i++) await sleep(100);
      const bounds=await evalJs(`(()=>{
        const toast=document.querySelector('#toast.show');
        if (!toast) return null;
        const box=toast.getBoundingClientRect();
        const obstacles=['#hud','#rp-float','#rank-badge','#inbox'].map(sel=>document.querySelector(sel).getBoundingClientRect().bottom);
        return {text:toast.textContent,clear:box.top>=Math.max(...obstacles),fits:box.left>=0&&box.right<=innerWidth&&toast.scrollWidth<=toast.clientWidth+1};
      })()`);
      assert.ok(bounds?.text.includes('修理・補給') && bounds.clear && bounds.fits,JSON.stringify(bounds));
      await saveShot('offer-toast-'+width+'.png');
    }
    console.log('PASS E2E 31: wrapped service toast clears money, research, inbox and factory name');

    await seedLife(`for(let i=0;i<2;i++){
      const job=s.startMainProject(g).project;
      job.phase='tryout';job.progress=100;job.bugs=0;s.finishProject(g,job);
    }
    g.milestoneQueue=[];`,3);
    await press('#dock-new');
    assert.ok(await evalJs('document.querySelector("#growth-hint").innerText.includes("480万")'));
    await evalJs('document.querySelector("#growth-hint").scrollIntoView({block:"center"})');
    await saveShot('growth.png');
    console.log('PASS E2E 32: equipment hint for repeated small parts in year three');

    await seedLife(`g.speed=4;g.serviceOrders=[];g.nextRequestWeek=999;
      g.placed[0].cond=35;g.placed[1].cond=40;g.rp=0;`);
    assert.ok(await evalJs('!document.querySelector("#rp-float.ready")'));
    await press('#btn-pause');
    const dateIdle=await evalJs('document.querySelector("#hud-date").textContent');
    await sleep(900);
    assert.strictEqual(await evalJs('document.querySelector("#hud-date").textContent'),dateIdle);
    assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'1x');
    assert.strictEqual((await saved()).speed,4);
    await saveShot('idle.png');
    await press('#btn-speed');
    assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'4x');
    await press('#btn-pause');
    await tapTileCenter(1,0,true);
    const costs=await evalJs(`(()=>{
      const s=KG.sim,g=JSON.parse(localStorage.getItem(s.SAVE_KEY));
      return g.placed.filter(p=>p.cond<98).reduce((sum,p)=>sum+s.getFacilityMaintCost(g,p),0);
    })()`);
    const beforeMaint=await saved();
    await saveShot('maintenance.png');
    await press('#btn-maint-all');
    const repaired=await saved();
    assert.ok(repaired.placed.every(p=>p.cond===100));
    assert.strictEqual(beforeMaint.money-repaired.money,costs);
    await press('#modal-close');
    await press('#idle-order');await press('#btn-to-dir');await press('#btn-dir-go');await press('[data-assign]');
    assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'4x');
    await seedLife('g.money=-1100;');
    await press('#idle-order');assert.ok(await evalJs('!!document.querySelector("[data-spot]")'));
    console.log('PASS E2E 33: idle slowdown and override, credit shortcut, point inspection and bulk maintenance');

    await send('Emulation.setDeviceMetricsOverride',{width:320,height:568,deviceScaleFactor:1,mobile:true},sessionId);
    await seedLife(`g.speed=4;g.serviceOrders=[];g.nextRequestWeek=999;
      const job=s.startMainProject(g).project;
      job.phase='tryout';job.bugs=1;job.progress=100;
      job.gatesDone={dr40:true,fin80:true,shot100:true};g.milestoneQueue=[];`);
    assert.ok(await evalJs('document.querySelector("#trial-note").innerText.includes("残1件")'));
    assert.ok(await evalJs('document.querySelector("#btn-ship-now").innerText.includes("減点")'));
    assert.ok(await evalJs(`(()=>{
      const cell=document.querySelector('#profit-detail'), value=cell.querySelector('b');
      return cell.scrollWidth<=cell.clientWidth && cell.scrollHeight<=cell.clientHeight &&
        value.textContent.endsWith('万') && value.getClientRects().length===1;
    })()`),'profit and unit must fit together at 320px');
    await saveShot('trial-320.png');
    assert.ok(await evalJs('document.querySelector("#proj-bar").scrollWidth<=document.querySelector("#proj-bar").clientWidth+1'));
    await press('#btn-pause');
    for(let i=0;i<35 && !await evalJs('!!document.querySelector("#btn-audit-next:not(:disabled)")');i++) await sleep(100);
    assert.strictEqual((await saved()).projects.length,0);
    await saveShot('audit-next.png');
    await press('#btn-audit-next');
    assert.ok(await evalJs('!!document.querySelector("#btn-to-dir")'));
    await press('#modal-close');
    assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'1x');
    assert.strictEqual((await saved()).history.length,2);
    await press('#idle-order'); await press('#btn-to-dir'); await press('#btn-dir-go'); await press('[data-assign]');
    assert.strictEqual(await evalJs('document.querySelector("#btn-speed").textContent'),'4x');
    console.log('PASS E2E 34: automatic repair, next quote, idle after audit and speed restoration');

    await send('Emulation.setDeviceMetricsOverride',{width:412,height:860,deviceScaleFactor:1,mobile:true},sessionId);
    await seedLife(`const a=s.startMainProject(g).project,b=s.startMainProject(g).project;
      a.elapsedWeeks=a.deadlineWeeks-3;a.bugs=1;b.waitWeeks=2;g.activeProjId=a.id;g.milestoneQueue=[];`);
    await press('#btn-prio');await press('#btn-prio');
    assert.ok(await evalJs('document.querySelector("#sec-bubble").textContent.includes("納期まであと3週")'));
    await press('.proj-tab:not(.active)');
    assert.ok(await evalJs('document.querySelector(".proj-tab.hold.due").textContent.startsWith("⏸")'));
    assert.ok(await evalJs('document.querySelector(".proj-tab.hold").textContent.includes("🐞")'));
    assert.ok(await evalJs('document.querySelector(".proj-tab.active").textContent.includes("⏳")'));
    await saveShot('held.png');
    console.log('PASS E2E 35: held deadline alert and status markers for background projects');

    await send('Emulation.setDeviceMetricsOverride',{width:412,height:860,deviceScaleFactor:1,mobile:true},sessionId);
    await evalJs(`(()=>{
      const s=KG.sim,g=s.createInitialState();
      g.introShown=true;g.tutDone=true;g.paused=true;
      localStorage.setItem(s.SAVE_KEY,JSON.stringify(g));
    })()`);
    await reloadGame(); await press('#btn-title-continue'); await press('#dock-new');
    assert.ok(await evalJs('!document.querySelector("#buyer-deal,.market-strip,#quote-risk,#previous,#quote-options[open]")'));
    await saveShot('first-quote.png');
    await press('[data-jump="quote-treatment"]');
    assert.ok(await evalJs('document.querySelector("#quote-options").open'));
    await press('#modal-close'); await press('#dock-info');
    assert.ok(await evalJs('!document.querySelector(".urgent,#chronicle,[data-manage=supply],[data-manage=quality],[data-manage=ceo]")'));
    await saveShot('first-menu.png');
    await press('#modal-close'); await press('#dock-staff');
    assert.ok(await evalJs('!document.querySelector("#auto-lead,#succession")'));
    await press('[data-st=hire]');
    assert.ok(await evalJs('document.querySelector("[data-hire]").getBoundingClientRect().height>0'));
    await press('#modal-close'); await press('#dock-equip');
    assert.ok(await evalJs('!!document.querySelector("[data-place]")'));
    await press('[data-et=oem]');
    assert.ok(await evalJs('!document.querySelector("#buyers")'));
    await press('#modal-close'); await press('#dock-info');
    await press('[data-it=sys]'); await press('#menu-detail'); await press('#to-menu');
    assert.ok(await evalJs('!!document.querySelector("[data-manage=supply]")'));
    await press('#modal-close'); await press('#dock-new');
    assert.ok(await evalJs('document.querySelector("#quote-options").open && !!document.querySelector("#buyer-deal")'));
    console.log('PASS E2E 36: first order and detailed menu preference');

    await seedLife(`delete g.guidesSeen;delete g.detailedMenus;
      g.vendorStats[0]={state:'crisis',orders:5,until:s.weekIndex(g)+6,late:0,incorrect:0,bugs:0};`,2);
    await press('#dock-new');
    assert.ok(await evalJs('!!document.querySelector("[data-guide=buyer]") && !!document.querySelector(".market-strip")'));
    await press('#buyer-deal summary');
    assert.ok(await evalJs('document.querySelector("#negotiate").innerText.includes("納期-2週")'));
    await saveShot('buyer-quote.png');
    const normalTerms=await evalJs('document.querySelector("#quote-start").innerText');
    await press('#negotiate');
    assert.notStrictEqual(await evalJs('document.querySelector("#quote-start").innerText'),normalTerms);
    await press('#negotiate');
    assert.strictEqual(await evalJs('document.querySelector("#quote-start").innerText'),normalTerms);
    await reloadGame(); await press('#btn-title-continue'); await press('#dock-new');
    assert.ok(await evalJs('!document.querySelector("[data-guide=buyer]")'));
    await press('#modal-close'); await press('#dock-info');
    assert.ok(await evalJs('document.querySelector(".urgent").innerText.includes("あと6週") && !!document.querySelector("[data-manage=quality]")'));
    await saveShot('urgent-menu.png');
    await send('Emulation.setDeviceMetricsOverride',{width:320,height:568,deviceScaleFactor:1,mobile:true},sessionId);
    assert.ok(await evalJs('document.querySelector("#modal-body").scrollWidth<=document.querySelector("#modal-body").clientWidth+1'));
    await press('[data-manage=cash]'); await press('#to-menu'); await press('[data-manage=oem]');
    assert.ok(await evalJs('!!document.querySelector("#buyers")'));
    console.log('PASS E2E 37: legacy unlocks, one-time guide, reversible negotiation and management routes');

    await seedLife(`const a=s.startMainProject(g).project,b=s.startMainProject(g).project;
      s.assignPhaseLead(g,a,'finishing',1);
      s.assignPhaseLead(g,b,'machining',2);
      b.phase='finishing'; b.progress=80;g.milestoneQueue=[{type:'fin80',projId:b.id}];`);
    const leadLabel=id=>evalJs(`document.querySelector('[data-lead="${id}"]').innerText`);
    assert.ok((await leadLabel(1)).includes('仕上2回連続') && (await leadLabel(1)).includes('1.15倍'));
    assert.ok((await leadLabel(2)).includes('リフレッシュ') && (await leadLabel(2)).includes('1.25倍'));
    assert.ok(await evalJs('document.querySelector("#modal-body").scrollWidth<=document.querySelector("#modal-body").clientWidth+1'));
    await saveShot('finish-lead-320.png');
    await press('[data-assign="1"]');
    const assigned=await saved();
    assert.deepStrictEqual(assigned.staff[0].leadRun,{phase:'finishing',count:2});
    assert.strictEqual(assigned.projects.find(p=>p.phaseLeads.machining).leadMult,1.15);
    await reloadGame(); await press('#btn-title-continue'); await press('#dock-staff');
    assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("仕上げ × 2回")'));
    await press('[data-st=hire]');
    assert.ok(await evalJs('document.querySelector("#modal-body").innerText.includes("好奇心旺盛")'));
    await press('[data-hire]');
    assert.strictEqual((await saved()).staff[2].leadStyle,'curious');
    console.log('PASS E2E 38: independent finishing streak, refresh, reload and hire traits');

    await seedLife(`g.autoLead=true;
      const job=s.startMainProject(g).project;
      job.phase='finishing'; job.progress=80;
      g.staff[0].fin=22;g.staff[1].fin=17;g.staff.forEach(x=>x.energy=100);
      g.staff[0].leadRun={phase:'finishing',count:4};
      g.staff[1].leadRun={phase:'machining',count:2};
      g.milestoneQueue=[{type:'fin80',projId:job.id}];`,2);
    const automatic=await saved();
    assert.strictEqual(automatic.projects[0].phaseLeads.finishing.staffId,2);
    assert.strictEqual(automatic.projects[0].leadMult,1.25);
    assert.strictEqual(automatic.staff[0].leadRun.count,4);
    console.log('PASS E2E 39: automatic assignment weighs personal streak and energy');

    // E2E 40: 玉成（製品測定5項目→調整→承認出荷→型台帳→次回見積の前回実績＆ノウハウ予測）
    for (const width of [375, 320]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 667, deviceScaleFactor: 1, mobile: true }, sessionId);
      await seedLife(`
        g.factoryLv = 1; g.money = 12000; g.unlockedOems.g3 = true; g.unlockedParts.door = true;
        g.unlockedMethods.tandem = true;
        g.placed.push({ id: 50, type: 'press', c: 0, r: 4, rot: 0, lv: 1, cond: 100, addons: [] });
        g.placed.push({ id: 51, type: 'cmm', c: 2, r: 4, rot: 0, lv: 1, cond: 100, addons: [] });
        const d = { oemId: 'g3', methodId: 'tandem', partId: 'door', policyId: 'normal', treatmentId: 'none', dirs: g.draft.dirs };
        const door = s.startMainProject(g, d, { ignoreFunds: true }).project;
        door.phase = 'tryout'; door.progress = 100; door.bugs = 0; door.gatesDone = { dr40: true, fin80: true, shot100: true };
        s.ensureMaturation(g, door);
        door.maturation.items.forEach(it => { it.acc = 80; });
        door.maturation.acc = 80;
        g.milestoneQueue = [];
      `, 4);
      await press('#btn-maturation');
      await sleep(160);
      const matInfo = await evalJs(`(() => {
        const mb = document.getElementById('modal-body');
        const rows = document.querySelectorAll('.meas-table tbody tr').length;
        const methods = document.querySelectorAll('[data-mat-method]').length;
        return {
          title: document.getElementById('modal-title').textContent,
          rows, methods,
          overflowX: mb.scrollWidth > mb.clientWidth + 1,
          hasReq: mb.textContent.includes('要求')
        };
      })()`);
      assert.ok(matInfo.title.includes('製品測定・玉成'), matInfo.title);
      assert.strictEqual(matInfo.rows, 5, 'must show 5 measurement items');
      assert.strictEqual(matInfo.methods, 6, 'must show 6 maturation methods');
      assert.strictEqual(matInfo.overflowX, false, 'maturation modal must not overflow at ' + width + 'px');
      if (width === 375) {
        await saveShot('gyokusei_modal_375.png');
        const beforeAcc = await evalJs(`document.querySelector('.mat-acc-big').textContent`);
        await press('[data-mat-method="hand_spot"]');
        await sleep(120);
        const afterAcc = await evalJs(`document.querySelector('.mat-acc-big').textContent`);
        assert.notStrictEqual(afterAcc, beforeAcc, 'hand_spot must change product accuracy');
        await press('[data-mat-method="shim"]');
        await sleep(120);
        // 仕上げて承認出荷 → 次回見積りの前回実績表示を確認
        await evalJs(`(() => {
          const g = JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY));
          const p = g.projects[0];
          p.maturation.items.forEach(it => { it.acc = 96; });
          p.maturation.acc = 96; p.maturation.busyWeeks = 0; p.maturation.pendingEffect = null;
          localStorage.setItem(KG.sim.SAVE_KEY, JSON.stringify(g));
        })()`);
        await reloadGame(); await press('#btn-title-continue');
        await press('#btn-maturation');
        await sleep(120);
        await press('#btn-mat-approve');
        await sleep(1400);
        await press('#btn-audit-ok');
        await sleep(160);
        await evalJs(`(() => {
          const g = JSON.parse(localStorage.getItem(KG.sim.SAVE_KEY));
          g.draft.oemId = 'g3'; g.draft.methodId = 'tandem'; g.draft.partId = 'door';
          localStorage.setItem(KG.sim.SAVE_KEY, JSON.stringify(g));
        })()`);
        await reloadGame(); await press('#btn-title-continue');
        await press('#dock-new');
        await sleep(150);
        await press('#previous summary');
        const prevTxt = await evalJs(`document.getElementById('previous').textContent`);
        assert.ok(prevTxt.includes('前回玉成') && prevTxt.includes('今回予測') && prevTxt.includes('玉成費'), prevTxt);
        await saveShot('gyokusei_prev_quote_375.png');
      }
      await press('#modal-close');
    }
    console.log('PASS E2E 40: 玉成（製品測定5項目・6手法・承認出荷・前回実績＆ノウハウ予測・320/375px）');

    assert.strictEqual(errors.length, 0, `JS errors detected: ${JSON.stringify(errors)}`);
    console.log('ALL E2E TESTS PASSED (0 JS errors)');
  } finally {
    proc.kill();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  }
}

runE2E().catch(err => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
