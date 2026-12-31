'use strict';

const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TARGET_URL = 'file://' + path.resolve(__dirname, 'index.html');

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

    // 2. Order 2 projects, verify 0% QCD projection is NOT Q 4点, cutin does not overlap assign modal, and quick staff assign works
    await evalJs(`document.getElementById('dock-new').click()`);
    await sleep(150);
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

    await evalJs(`document.querySelector('[data-assign]').click()`);
    await sleep(250);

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
    await evalJs(`document.querySelector('[data-out=pro_5ax]').click()`); // +32%
    await sleep(240);
    await evalJs(`document.getElementById('btn-procure').click()`);
    await sleep(120);
    await evalJs(`document.querySelector('[data-pt=out]').click()`);
    await sleep(100);
    await evalJs(`document.querySelector('[data-out=local_rough]').click()`); // +18% -> crosses 40%
    await sleep(300);
    const drTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(drTitle.includes('デザインレビュー'), `expected DR modal after crossing 40%, got ${drTitle}`);
    await evalJs(`document.querySelector('[data-evch="0"]').click()`);
    await sleep(200);
    const assignTitle = await evalJs(`document.getElementById('modal-title').textContent`);
    assert.ok(assignTitle.includes('機械加工担当'), `expected machining assign modal after DR, got ${assignTitle}`);
    await evalJs(`document.querySelector('[data-assign]').click()`);
    await sleep(200);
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
    await evalJs(`document.getElementById('dock-info').click()`);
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
