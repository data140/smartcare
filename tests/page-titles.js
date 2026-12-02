#!/usr/bin/env node
/* 프로그램 메뉴 화면 제목: 스케줄 캘린더 · 출결·검수 · 출석부 · 앨범(아카이브) · 운영일지
 *   python3 tools/build.py local-staff && node tests/page-titles.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const PORT = 8987, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
    await p.locator('input[autocomplete="username"]').first().fill('100101'); await p.locator('input[autocomplete="current-password"]').first().fill('1234');
    await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 });
    const menus = await p.evaluate(() => [...document.querySelectorAll('aside button')].filter(b => b.offsetParent).map(b => b.innerText.trim().replace(/\\s*\\d+$/, '')));
    check('왼쪽 메뉴에 [스케줄 캘린더]가 있고 [캘린더]만 있는 항목은 없음', menus.some(m => m === '스케줄 캘린더') && !menus.some(m => m === '캘린더'), menus.filter(m => /캘린더/.test(m)).join(','));
    const go = async (re) => { await p.evaluate((s) => { const b = [...document.querySelectorAll('aside button')].find(x => x.offsetParent && new RegExp(s).test(x.innerText)); if (b) b.click(); }, re); await sleep(1300); };
    const title = () => p.evaluate(() => { const h = [...document.querySelectorAll('h2')].filter(x => x.offsetParent).map(x => x.innerText.trim()); return h[0] || ''; });
    const crumb = () => p.evaluate(() => [...document.querySelectorAll('span,div,a,button')].filter(e => e.offsetParent && e.children.length === 0).filter(e => { const r = e.getBoundingClientRect(); return r.left > 300 && r.top < 220; }).map(e => e.innerText.trim()).filter(Boolean).slice(0, 12).join(' | '));
    await go('스케줄 캘린더'); check('스케줄 캘린더 화면 제목 = 프로그램 스케줄', (await title()) === '프로그램 스케줄', await title());
    check('이동 경로(프로그램 › …)에도 [스케줄 캘린더]', /스케줄 캘린더/.test(await crumb()), await crumb());
    await go('출결 목록'); check('출결 목록·검수 화면 제목 = 프로그램 출결 · 검수', (await title()) === '프로그램 출결 · 검수', await title());
    await go('출석부'); check('출석부 화면 제목 = 프로그램 출석부', (await title()) === '프로그램 출석부', await title());
    await go('앨범'); check('앨범 화면 제목 = 프로그램 앨범(아카이브)', (await title()) === '프로그램 앨범(아카이브)', await title());
    await go('프로그램 운영일지'); check('운영일지 화면 제목 = 프로그램 운영일지', (await title()) === '프로그램 운영일지', await title());
    // 휴대폰: [AI 출결] 탭의 목록 화면 제목도 같은 이름
    const mctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
    const m = await mctx.newPage(); const merrs = []; m.on('pageerror', e => merrs.push(e.message));
    await m.goto(BASE + '/'); await m.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
    await m.locator('input[autocomplete="username"]').first().fill('100101'); await m.locator('input[autocomplete="current-password"]').first().fill('1234');
    await m.locator('button:has-text("로그인")').last().tap(); await m.waitForFunction(() => /오늘/.test(document.body.innerText) && !document.querySelector('input[autocomplete="username"]'), null, { timeout: 20000 }); await sleep(1500);
    await m.evaluate(() => { const x = [...document.querySelectorAll('button')].find(b => b.offsetParent && b.querySelector('.ph-x') && /브리핑/.test((b.parentElement || {}).innerText || '')); if (x) x.click(); });
    await m.evaluate(() => [...document.querySelectorAll('.sc-dock .sc-tab')].find(b => b.offsetParent && b.innerText.trim() === 'AI 출결').click()); await sleep(1000);
    const mt = await m.evaluate(() => document.body.innerText);
    check('휴대폰 [AI 출결] 목록 화면 제목 = 프로그램 출결 · 검수', /프로그램 출결 · 검수/.test(mt) && !/프로그램 일지(?!\S)/.test(mt.split('\n').slice(0, 6).join(' ')), mt.split('\n').slice(0, 4).join(' | '));
    check('휴대폰 화면 오류 없음', merrs.length === 0, merrs.join(' | '));
    check('화면 오류 없음', errs.length === 0, errs.join(' | '));
  } catch (e) { check('시험 진행', false, e.message.split('\n').slice(0, 3).join(' | ')); }
  console.log('스마트케어 화면 제목 시험\n' + results.join('\n'));
  await browser.close(); srv.kill(); process.exit(failed ? 1 : 0);
})();
