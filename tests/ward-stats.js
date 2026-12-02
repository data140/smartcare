#!/usr/bin/env node
/* 병동별 프로그램 참여(ST-06): 차트 위 · 카드 아래, 연인원 많은 순, 참여 없는 병동은 한 줄로 접힘
 *   python3 tools/build.py local-staff && node tests/ward-stats.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const PORT = 8989, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    const dstr = (n) => { const t = new Date(Date.now() - n * 86400000); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
    const ids = [['PT-D001', '가상환자1'], ['PT-D002', '가상환자2'], ['PT-D003', '가상환자3'], ['PT-D004', '가상환자4'], ['PT-D005', '가상환자5']];
    // 3병동 쪽 환자(D001·D002)가 많은 일지 2건, 4병동 쪽 일지 1건
    const mk = (pg, n, who) => ({ k: 'smartcare:smartcare.wsess.' + encodeURIComponent(dstr(n) + '|' + pg), v: JSON.stringify({ review: ids.filter(([id]) => who.indexOf(id) >= 0).map(([id, nm]) => ({ id, name: nm, sim: 95, method: 'AI자동' })), confirmed: true, photos: [] }) });
    await fetch(BASE + '/rest/v1/smartcare_kv', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'x', Authorization: 'Bearer dev-service-key' }, body: JSON.stringify([mk('음악치료', 20, ['PT-D001', 'PT-D002', 'PT-D003']), mk('미술치료', 21, ['PT-D001', 'PT-D002']), mk('원예치료', 22, ['PT-D004'])]) });
    const p = await (await browser.newContext({ viewport: { width: 1500, height: 1400 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
    await p.locator('input[autocomplete="username"]').first().fill('100101'); await p.locator('input[autocomplete="current-password"]').first().fill('1234');
    await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 });
    const click = (txt, scope) => p.evaluate(([t, sc]) => { const b = [...document.querySelectorAll(sc || 'button')].find(x => x.offsetParent && x.innerText.trim().indexOf(t) === 0); if (b) b.click(); return !!b; }, [txt, scope]);
    await click('병동별 프로그램 참여', 'aside button'); await sleep(1500);
    // 비어 있는 기간(이번 달)에는 참여 없는 병동이 한 줄로 접혀 있음
    const zeroBtn = p.locator('button:has-text("참여 없음")').first();
    check('참여 없는 병동은 한 줄(참여 없음 N곳)로 접혀 있음', (await zeroBtn.count()) === 1 && /참여 없음\s*\d+곳/.test(await zeroBtn.innerText()), (await zeroBtn.innerText().catch(() => '')).replace(/\n/g, ' '));
    await zeroBtn.click(); await sleep(400);
    check('눌러 펼치면 그 병동 이름이 나옴', /3병동/.test(await p.locator('body').innerText()) && /눌러서 펼치기|접기/.test(await zeroBtn.innerText()));
    // 데이터가 있는 기간
    await click('최근 3개월'); await sleep(1500);
    const pos = await p.evaluate(() => { const bar = document.querySelector('[class*="chart"], svg'); const h = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.offsetParent && /^3병동$/.test(e.textContent.trim()) && e.getBoundingClientRect().top > 300); return h ? Math.round(h.getBoundingClientRect().top) : -1; });
    const cards = await p.evaluate(() => [...document.querySelectorAll('span')].filter(e => e.offsetParent && /구성 비중 \d+% · \d+위/.test(e.innerText) && e.children.length === 0).map(e => ({ t: e.innerText.trim(), y: Math.round(e.getBoundingClientRect().top), x: Math.round(e.getBoundingClientRect().left), name: (((e.closest('div[style*="border-radius"]') || {}).innerText || '').split('\n')[0] || '') })));
    check('병동 카드가 연인원 많은 순서로 놓이고 1위 표시', cards.length >= 2 && /1위/.test(cards[0].t) && /2위/.test(cards[1].t), JSON.stringify(cards.map(c => c.name + ' ' + c.t)));
    const chartTop = await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /세로 막대/.test(x.innerText)); return b ? Math.round(b.getBoundingClientRect().top) : -1; });
    const kpiBottom = await p.evaluate(() => { const e = [...document.querySelectorAll('*')].find(x => x.children.length === 0 && x.offsetParent && /^진행 회차$/.test(x.textContent.trim())); return e ? Math.round(e.getBoundingClientRect().bottom) : -1; });
    check('병동 카드가 요약 숫자 바로 아래, 차트는 그 아래', cards.length && kpiBottom > 0 && cards[0].y > kpiBottom && cards[0].y < chartTop, 'KPI ' + kpiBottom + ' → 카드 ' + (cards[0] && cards[0].y) + ' → 차트 ' + chartTop);
    // 링: 연인원·진행 회차 링에도 근거 숫자가 표시됨 (0% 로 비지 않음)
    const subs = await p.evaluate(() => [...document.querySelectorAll('div,span')].filter(e => e.offsetParent && e.children.length === 0 && /최고 주/.test(e.textContent)).map(e => e.textContent.trim()));
    check('연인원·진행 회차 링 아래에 [최근 주 N건 / 최고 주 M건]이 표시됨', subs.length >= 2 && subs.every(t => /최근 (기록 )?주 \d+(건|회) \/ 최고 주 \d+(건|회)/.test(t)), subs.join(' | '));
    // 정렬 선택
    const names = () => p.evaluate(() => [...document.querySelectorAll('span')].filter(e => e.offsetParent && /구성 비중 \d+% · \d+위/.test(e.innerText) && e.children.length === 0).map(e => (((e.closest('div[style*="border-radius"]') || {}).innerText || '').split('\n')[0] || '')));
    const n0 = await names();
    check('정렬 기준 단추(연인원·실인원·참여율·1인당·병동 순서)가 있음', (await p.locator('[aria-label="병동 정렬"] button').count()) >= 5);
    await click('내림차순'); await sleep(500); const n1 = await names();
    check('[내림차순]을 누르면 [오름차순]으로 바뀌어 순서가 거꾸로', n0.length >= 2 && n1.join() === n0.slice().reverse().join(), n0.join(',') + ' → ' + n1.join(','));
    await click('병동 순서', '[aria-label="병동 정렬"] button'); await sleep(500); const n2 = await names();
    check('[병동 순서]로 정렬하면 병동 설정 순서(3병동→4병동)', n2.length >= 2 && parseInt(n2[0]) < parseInt(n2[1]), n2.join(','));
    check('화면 오류 없음', errs.length === 0, errs.join(' | '));
  } catch (e) { check('시험 진행', false, e.message.split('\n').slice(0, 3).join(' | ')); }
  console.log('스마트케어 병동별 통계 배치 시험\n' + results.join('\n'));
  await browser.close(); srv.kill(); process.exit(failed ? 1 : 0);
})();
