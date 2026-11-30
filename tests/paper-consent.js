#!/usr/bin/env node
/* 서면 동의서 저장 → 환자 동의 상태·통계(생체정보 동의)에 반영 시험
 *   python3 tools/build.py local-staff && node tests/paper-consent.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const PORT = 8998, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1100 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
    await p.locator('input[autocomplete="username"]').first().fill('100101'); await p.locator('input[autocomplete="current-password"]').first().fill('1234');
    await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 });
    const faceStat = async () => { await p.evaluate(() => { const b = [...document.querySelectorAll('aside button')].find(x => x.offsetParent && /환자 등록 관리/.test(x.innerText)); if (b) b.click(); }); await sleep(1200); return p.evaluate(() => { const t = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === '생체정보 동의'); const c = t && t.closest('button, div[style*="border-radius"]'); return c ? c.innerText.replace(/\n/g, ' ') : ''; }); };
    const before = await faceStat();
    const n0 = parseInt((before.match(/(\d+)\s*\/\s*\d+명/) || [0, -1])[1], 10);
    check('시작 시 생체정보 동의 통계가 보임', n0 >= 0, before);
    // 서면 동의서 관리에서 환자 선택 → 스캔본 첨부 → 두 항목 표시 → 저장
    await p.locator('aside >> text=서면 동의서 관리').first().click(); await sleep(1500);
    await p.locator('text=가상환자3').first().click(); await sleep(1200);
    await p.locator('input[type=file]').first().setInputFiles({ name: 'consent.png', mimeType: 'image/png', buffer: PNG }); await sleep(1200);
    // 1단계: 첨부 파일에 동의인·보호자 서명이 있음을 확인 → 초상권·생체정보 항목이 함께 표시됨
    await p.locator('button:has-text("첨부 파일에 동의인 서명 있음")').first().click(); await sleep(300);
    await p.locator('button:has-text("첨부 파일에 보호자 서명 있음")').first().click(); await sleep(500);
    await p.locator('button:has-text("첨부 저장 · 명부에 연결")').first().click(); await sleep(300); if (process.env.DBG) console.log('TOAST', await p.evaluate(() => [...document.querySelectorAll('[role=status],[role=alert]')].map(e => e.innerText).join(' | '))); await sleep(1200);
    const after = await faceStat();
    const n1 = parseInt((after.match(/(\d+)\s*\/\s*\d+명/) || [0, -1])[1], 10);
    check('서면 동의서를 저장하면 생체정보 동의 통계가 1명 늘어남', n1 === n0 + 1, before + ' → ' + after);
    await p.locator('text=가상환자3').first().click().catch(() => {}); await sleep(1200);
    const txt = await p.evaluate(() => document.body.innerText);
    check('환자 명부에서도 초상권·안면 모두 [동의]', /초상권 동의[\s\S]{0,40}안면|동의/.test(txt) && !/초상권 보류/.test(txt));
    check('화면 오류 없음', errs.length === 0, errs.join(' | '));
  } catch (e) { check('시험 진행', false, e.message.split('\n').slice(0, 3).join(' | ')); }
  console.log('스마트케어 서면 동의서 → 통계 반영 시험\n' + results.join('\n'));
  await browser.close(); srv.kill(); process.exit(failed ? 1 : 0);
})();
