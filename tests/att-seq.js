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
    // 성별·나이가 각각의 열
    check('성별과 나이가 각각의 열로 나뉨 (성별·나이 한 칸이 아님)', a && a.heads.some(h => /^성별/.test(h)) && a.heads.some(h => /^나이/.test(h)) && !a.heads.some(h => /성별\s*·\s*나이/.test(h)), JSON.stringify(a && a.heads));
    const col = (name) => p.evaluate((n) => { const t = [...document.querySelectorAll('table')].filter(x => x.offsetParent)[0]; const hs = [...t.querySelectorAll('thead tr:first-child th')].map(x => x.innerText.trim()); const i = hs.findIndex(h => h.indexOf(n) === 0); return [...t.querySelectorAll('tbody tr')].map(r => (r.children[i] || {}).innerText || '').map(x => x.trim()); }, name);
    const sortBy = (name) => p.evaluate((n) => { const b = [...document.querySelectorAll('table thead th button')].find(x => x.offsetParent && x.innerText.trim() === n); if (b) b.click(); }, name);
    await sortBy('나이'); await sleep(400); const ages1 = await col('나이');
    check('[나이] 머리를 누르면 오름차순 정렬', ages1.length >= 2 && ages1.every((v, i) => i === 0 || Number(v) >= Number(ages1[i - 1])), ages1.join(','));
    await sortBy('나이'); await sleep(400); const ages2 = await col('나이');
    check('한 번 더 누르면 내림차순', ages2.every((v, i) => i === 0 || Number(v) <= Number(ages2[i - 1])), ages2.join(','));
    check('정렬해도 번호는 1부터 다시 매겨짐', (await col('번호')).every((v, i) => v === String(i + 1)));
    await sortBy('나이'); await sleep(400);   // 정렬 해제
    check('[열 필터] 단추는 없음', (await p.locator('button:has-text("열 필터")').count()) === 0);
    // 가운데 정렬: 머리·값 모두
    const al = await p.evaluate(() => { const t = [...document.querySelectorAll('table')].filter(x => x.offsetParent)[0]; const th = [...t.querySelectorAll('thead tr:first-child th')].map(x => getComputedStyle(x).textAlign); const td = [...t.querySelectorAll('tbody tr:first-child td')].map(x => getComputedStyle(x).textAlign); return { th, td }; });
    check('열 이름이 모두 가운데 정렬', al.th.length > 3 && al.th.every(v => v === 'center'), al.th.join(','));
    check('값(이름·병실·성별·나이·유사도 등)이 모두 가운데 정렬', al.td.length > 3 && al.td.every(v => v === 'center'), al.td.join(','));
    // 열 순서 변경 (끌어서): [프로그램]을 [이름] 앞으로
    const headsOf = () => p.evaluate(() => [...document.querySelectorAll('table')].filter(x => x.offsetParent)[0] && [...document.querySelectorAll('table')].filter(x => x.offsetParent)[0].querySelector('thead tr:first-child') && [...[...document.querySelectorAll('table')].filter(x => x.offsetParent)[0].querySelectorAll('thead tr:first-child th')].map(x => x.innerText.trim()));
    const before = await headsOf();
    await p.locator('table thead tr:first-child th', { hasText: '프로그램' }).first().dragTo(p.locator('table thead tr:first-child th', { hasText: '이름' }).first()); await sleep(500);
    const after = await headsOf();
    check('열 이름을 끌어 놓으면 열 순서가 바뀜 (프로그램이 이름 앞으로)', after.findIndex(h => h.indexOf('프로그램') === 0) < after.findIndex(h => h.indexOf('이름') === 0) && before.findIndex(h => h.indexOf('프로그램') === 0) > before.findIndex(h => h.indexOf('이름') === 0), after.join(' | '));
    check('번호 열은 항상 맨 앞', after[0] === '번호');
    const saved = await p.evaluate(() => localStorage.getItem('smartcare.attCols.v1'));
    check('바꾼 열 순서가 저장됨(다음에 열어도 유지)', !!saved && /program/.test(saved), saved);
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /보기 초기화/.test(x.innerText)); if (b) b.click(); }); await sleep(400);
    const reset = await headsOf();
    check('[보기 초기화]로 처음 순서로 돌아옴', reset.findIndex(h => h.indexOf('이름') === 0) < reset.findIndex(h => h.indexOf('프로그램') === 0), reset.join(' | '));
    // 열 너비 조절: 머리 오른쪽 끝을 끌어 [이름] 열을 넓힘
    const wOf = (name) => p.evaluate((n) => { const t = [...document.querySelectorAll('table')].filter(x => x.offsetParent)[0]; const th = [...t.querySelectorAll('thead tr:first-child th')].find(x => x.innerText.trim().indexOf(n) === 0); return th ? Math.round(th.getBoundingClientRect().width) : 0; }, name);
    const w0 = await wOf('이름');
    const hnd = p.locator('table thead tr:first-child th', { hasText: '이름' }).first().locator('span[title*="열 너비"]');
    const hb = await hnd.boundingBox(); const hx = hb.x + hb.width / 2, hy = hb.y + hb.height / 2;
    await p.mouse.move(hx, hy); await p.mouse.down(); await p.mouse.move(hx + 40, hy, { steps: 4 }); await p.mouse.move(hx + 90, hy, { steps: 4 }); await p.mouse.up(); await sleep(500);
    const w1 = await wOf('이름');
    check('열 이름 오른쪽 끝을 끌면 그 열이 넓어짐', w1 >= w0 + 60, w0 + ' → ' + w1);
    const wSaved = await p.evaluate(() => localStorage.getItem('smartcare.attColW.v1'));
    check('정한 열 너비가 저장됨', !!wSaved && /"name":\d+/.test(wSaved), wSaved);
    const fixedCls = await p.evaluate(() => /att-fixed/.test([...document.querySelectorAll('table')].filter(x => x.offsetParent)[0].className));
    check('너비를 정하면 표가 고정 너비 방식으로 바뀜(글자는 …로 줄임)', fixedCls);
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent && /보기 초기화/.test(x.innerText)); if (b) b.click(); }); await sleep(500);
    const w2 = await wOf('이름');
    check('[보기 초기화]로 열 너비도 처음으로', Math.abs(w2 - w0) <= 4 && !(await p.evaluate(() => localStorage.getItem('smartcare.attColW.v1') && /name/.test(localStorage.getItem('smartcare.attColW.v1')))), w2 + ' (처음 ' + w0 + ')');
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
