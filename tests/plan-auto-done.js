#!/usr/bin/env node
/* 출결등록이 끝난(확정된) 일정은 자동으로 [완료] · 자동 처리 뒤 사용자가 다시 [예정]으로 바꾼 것은 그대로 둠
 *   python3 tools/build.py local-staff && node tests/plan-auto-done.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const PORT = 8986, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const dstr = (n) => { const t = new Date(Date.now() - n * 86400000); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
    const D = dstr(3);
    // 확정된 출결 기록 (음악치료) 을 서버에 넣어 둠
    const rows = [{ k: 'smartcare:smartcare.wsess.' + encodeURIComponent(D + '|음악치료'), v: JSON.stringify({ review: [{ id: 'PT-D001', name: '가상환자1', sim: 95, method: 'AI자동' }], confirmed: true, photos: [] }) }];
    await fetch(BASE + '/rest/v1/smartcare_kv', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'x', Authorization: 'Bearer dev-service-key' }, body: JSON.stringify(rows) });
    await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
    await p.locator('input[autocomplete="username"]').first().fill('100101'); await p.locator('input[autocomplete="current-password"]').first().fill('1234');
    await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 });
    const mk = (id, prog) => ({ id: id, date: D, start: '14:00', end: '15:00', program: prog, place: '프로그램실', staff: ['김체험'], status: '예정', capacity: 10, repeat: '없음', until: '', memo: '' });
    await p.evaluate((a) => { const k = 'smartcare.plans.v1'; const l = JSON.parse(localStorage.getItem(k) || '[]'); localStorage.setItem(k, JSON.stringify(l.concat(a))); }, [mk('pl-done', '음악치료'), mk('pl-none', '원예치료'), Object.assign(mk('pl-manual', '음악치료'), { start: '16:00', end: '17:00', autoDoneAt: new Date().toISOString() })]);
    await sleep(1500);
    await p.reload(); await p.waitForSelector('button[aria-label="AI 비서 열기"]', { timeout: 20000 }); await sleep(2500);
    if (false) { for (let i = 0; i < 6; i++) { await sleep(1500); console.log('T', i, JSON.stringify(await p.evaluate(() => (JSON.parse(localStorage.getItem('smartcare.plans.v1') || '[]')).filter(x => /^pl-(done|none)$/.test(x.id)).map(x => [x.id, x.status, !!x.autoDoneAt])))); } }
    const plans = () => p.evaluate(() => JSON.parse(localStorage.getItem('smartcare.plans.v1') || '[]'));
    let l = await plans(); if (process.env.DBG) console.log('PLANS', JSON.stringify(l).slice(0, 600)); const a = l.find(x => x.id === 'pl-done'), b = l.find(x => x.id === 'pl-none');
    check('출결등록이 끝난 일정은 자동으로 [완료]가 됨', a && a.status === '완료', JSON.stringify(a && a.status));
    check('자동으로 바꾼 일정에는 표시(autoDoneAt)가 남음', a && !!a.autoDoneAt);
    check('출결등록 기록이 없는 일정은 [예정] 그대로', b && b.status === '예정', JSON.stringify(b && b.status));
    // 자동 완료 뒤 사용자가 [수정]에서 다시 [예정]으로 바꾼 일정(표시 autoDoneAt 가 남아 있음)은 그대로 유지
    const m = l.find(x => x.id === 'pl-manual');
    check('수동으로 다시 [예정]으로 바꾼 일정은 자동으로 되돌리지 않음 (수동 변경 우선)', m && m.status === '예정', JSON.stringify(m && m.status));
    check('화면 오류 없음', errs.length === 0, errs.join(' | '));
  } catch (e) { check('시험 진행', false, e.message.split('\n').slice(0, 3).join(' | ')); }
  console.log('스마트케어 일정 자동 완료 시험\n' + results.join('\n'));
  await browser.close(); srv.kill(); process.exit(failed ? 1 : 0);
})();
