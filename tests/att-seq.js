#!/usr/bin/env node
/* 출석부: 이름 앞에 일련번호(번호) 열 · CSV 에도 번호 열
 *   python3 tools/build.py local-staff && node tests/att-seq.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const PORT = 8983, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    // 확정된 일지 2건(환자 3명씩)을 서버에 미리 넣어 출석 기록을 만듦
    const dstr = (n) => { const t = new Date(Date.now() - n * 86400000); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
    const ids = [['PT-D001', '가상환자1'], ['PT-D002', '가상환자2'], ['PT-D003', '가상환자3']];
    const seedRows = [['음악치료', 2], ['미술치료', 3]].map(([pg, n]) => ({ k: 'smartcare:smartcare.wsess.' + encodeURIComponent(dstr(n) + '|' + pg), v: JSON.stringify({ review: ids.map(([id, nm]) => ({ id: id, name: nm, sim: 95, method: 'AI자동' })), confirmed: true, photos: [] }) }));
    await fetch(BASE + '/rest/v1/smartcare_kv', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'x', Authorization: 'Bearer dev-service-key' }, body: JSON.stringify(seedRows) });
    await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
    await p.locator('input[autocomplete="username"]').first().fill('100101'); await p.locator('input[autocomplete="current-password"]').first().fill('1234');
    await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 });
    await p.evaluate(() => { const b = [...document.querySelectorAll('aside button')].find(x => x.offsetParent && /출석부/.test(x.innerText)); if (b) b.click(); }); await sleep(1500);
    // 기간을 넓혀 기록이 보이게 (6개월)
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && x.innerText.trim() === '6개월'); if (b) b.click(); }); await sleep(800);
    const tbl = () => p.evaluate(() => { const t = [...document.querySelectorAll('table')].filter(x => x.offsetParent)[0]; if (!t) return null; const heads = [...t.querySelectorAll('th')].map(x => x.innerText.trim()); const firsts = [...t.querySelectorAll('tbody tr')].map(r => (r.querySelector('td') || {}).innerText || '').slice(0, 5); return { heads, firsts }; });
    const a = await tbl();
    check('전체 출석 기록: 첫 열이 [번호], 다음이 [이름]', a && a.heads[0] === '번호' && a.heads[1] === '이름', JSON.stringify(a && a.heads.slice(0, 3)));
    check('번호가 1, 2, 3… 순서로 매겨짐', a && a.firsts.length >= 2 && a.firsts.every((v, i) => v.trim() === String(i + 1)), JSON.stringify(a && a.firsts));
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /환자별 출석부/.test(x.innerText)); if (b) b.click(); }); await sleep(800);
    const b2 = await tbl();
    check('환자별 출석부도 [번호] 열이 첫 번째', b2 && b2.heads[0] === '번호' && b2.firsts[0].trim() === '1', JSON.stringify(b2 && { h: b2.heads.slice(0, 3), f: b2.firsts.slice(0, 3) }));
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /병동별 출석부/.test(x.innerText)); if (b) b.click(); }); await sleep(800);
    const c = await tbl();
    check('병동별 출석부도 [번호] 열이 첫 번째', c && c.heads[0] === '번호' && c.firsts[0].trim() === '1', JSON.stringify(c && { h: c.heads.slice(0, 3), f: c.firsts.slice(0, 3) }));
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /전체 출석 기록/.test(x.innerText)); if (b) b.click(); }); await sleep(800);
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }).catch(() => null), p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /CSV/.test(x.innerText)); if (b) b.click(); })]);
    if (dl) { const txt = require('fs').readFileSync(await dl.path(), 'utf8'); const lines = txt.replace(/^﻿/, '').split(/\r?\n/); check('CSV 첫 줄이 번호, 이름… 순서', /^"번호","이름"/.test(lines[0]), lines[0]); check('CSV 첫 데이터 줄이 1번', /^"1","/.test(lines[1]), lines[1]); check('CSV 일자에 연도가 겹쳐 나오지 않음 (2026-2026-…)', !/"\d{4}-\d{4}-/.test(lines[1]) && /"\d{4}-\d{2}-\d{2}"/.test(lines[1]), lines[1]); }
    else check('CSV 내려받기', false, '다운로드 없음');
    check('화면 오류 없음', errs.length === 0, errs.join(' | '));
  } catch (e) { check('시험 진행', false, e.message.split('\n').slice(0, 3).join(' | ')); }
  console.log('스마트케어 출석부 번호 열 시험\n' + results.join('\n'));
  await browser.close(); srv.kill(); process.exit(failed ? 1 : 0);
})();
