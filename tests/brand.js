#!/usr/bin/env node
/* 이름·로고: 어울림 — 설치 정보(이름) · 아이콘 파일 크기 · 로그인 화면 로고 · 화면 맨 위 로고(심볼+이름)
 *   python3 tools/build.py local-staff && node tests/brand.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const PORT = 8993, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pngSize = (f) => { const b = fs.readFileSync(path.join(ROOT, 'icons', f)); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };
(async () => {
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  check('설치 정보의 이름이 [어울림]', /^어울림/.test(mf.name) && mf.short_name === '어울림', mf.name + ' / ' + mf.short_name);
  for (const [f, sz] of [['icon-192.png', '192x192'], ['icon-512.png', '512x512'], ['icon-maskable-512.png', '512x512'], ['apple-touch-icon.png', '180x180'], ['favicon-32.png', '32x32'], ['favicon-48.png', '48x48']]) check('아이콘 파일 ' + f + ' 크기 ' + sz, pngSize(f) === sz, pngSize(f));
  for (const d of ['index.html', 'next/index.html']) { const h = fs.readFileSync(path.join(ROOT, d), 'utf8'); check(d + ': 앱 이름(애플)·탭 아이콘이 어울림 기준', /apple-mobile-web-app-title\\?" content=\\?"어울림/.test(h) && h.indexOf('favicon-32.png') > 0); }
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1300, height: 800 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 }); await sleep(500);
    const lg = await p.evaluate(() => { const h = [...document.querySelectorAll('h1')].find(x => x.offsetParent); return h ? { t: h.innerText.replace(/\n/g, ' '), svg: !!h.querySelector('svg') } : null; });
    check('로그인 화면 로고: 심볼 + [어울림] + 설명 줄', lg && /어울림/.test(lg.t) && /사회사업 프로그램 운영·출결·통계/.test(lg.t) && lg.svg, lg && lg.t);
    check('로그인 화면에 이전 이름(스마트 케어)이 없음', !/스마트\s*케어/.test(await p.evaluate(() => document.body.innerText)));
    await p.locator('input[autocomplete="username"]').first().fill('100101'); await p.locator('input[autocomplete="current-password"]').first().fill('1234');
    await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 }); await sleep(800);
    const nb = await p.evaluate(() => { const e = document.querySelector('.nav-brand'); return e ? { t: e.innerText.trim(), svg: !!e.querySelector('svg') } : null; });
    check('화면 맨 위: 심볼 + [어울림] (시스템 이름 기본값)', nb && nb.t === '어울림' && nb.svg, nb && nb.t);
    check('화면 오류 없음', errs.length === 0, errs.join(' | '));
  } catch (e) { check('시험 진행', false, e.message.split('\n').slice(0, 3).join(' | ')); }
  console.log('스마트케어 → 어울림 이름·로고 시험\n' + results.join('\n'));
  await browser.close(); srv.kill(); process.exit(failed ? 1 : 0);
})();
