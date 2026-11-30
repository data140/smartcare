#!/usr/bin/env node
/* AI 비서 버튼 끌기: 화면 배율(130%)에서도 버튼이 커서를 따라가는지 시험
 *   python3 tools/build.py local-staff && node tests/ai-fab.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const PORT = 8979, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    for (const z of ['1', '1.3']) {
      const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errs = []; p.on('pageerror', e => errs.push(e.message));
      await p.addInitScript((v) => { try { localStorage.setItem('sc.uiScale', v); localStorage.removeItem('sc.aiFab.v1'); } catch (e) {} }, z);
      await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
      await p.locator('input[autocomplete="username"]').first().fill('100101');
      await p.locator('input[autocomplete="current-password"]').first().fill('1234');
      await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 });
      await sleep(1000);
      const f = p.locator('.sc-ai-fab').first(); const r0 = await f.boundingBox();
      const sx = r0.x + r0.width / 2, sy = r0.y + r0.height / 2, tx = 600, ty = 400;
      await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(sx - 50, sy - 50, { steps: 5 }); await p.mouse.move(tx, ty, { steps: 10 }); await p.mouse.up(); await sleep(400);
      const r1 = await f.boundingBox(); const dx = r1.x + r1.width / 2 - tx, dy = r1.y + r1.height / 2 - ty;
      check('화면 배율 ' + z + ': 끌어 놓은 곳에 버튼 중심이 놓임 (오차 12px 이내)', Math.abs(dx) <= 12 && Math.abs(dy) <= 12, Math.round(dx) + ', ' + Math.round(dy));
      check('화면 배율 ' + z + ': 화면 오류 없음', errs.length === 0, errs[0] || '');
      await p.close();
    }
  } catch (e) { check('시험 진행', false, e.message); }
  await browser.close(); srv.kill();
  console.log('스마트케어 AI 비서 버튼 끌기 시험\n' + results.join('\n')); process.exit(failed ? 1 : 0);
})();
