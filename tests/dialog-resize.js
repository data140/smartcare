#!/usr/bin/env node
/* 창 크기 조절: 네 변·모서리를 끌어 크기 변경 · [화면 가득] · [기본 크기] · 확대 보기(창에 맞춤 · 휠 확대)
 *   python3 tools/build.py local-staff && node tests/dialog-resize.js */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const zlib = require('zlib');
const PORT = 8981, BASE = 'http://localhost:' + PORT;
const results = []; let failed = false;
const check = (name, ok, extra) => { results.push((ok ? '  ✓ ' : '  ✗ ') + name + (extra ? ' — ' + extra : '')); if (!ok) failed = true; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function png(w, h) {   // 작은 시험 사진 (그라데이션)
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const b of buf) x = t[(x ^ b) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = []; for (let y = 0; y < h; y++) { raw.push(0); for (let x = 0; x < w; x++) raw.push((x * 2) % 256, y % 256, 140); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
}
(async () => {
  const srv = spawn('node', [path.join(__dirname, '..', 'tools', 'dev-server.js'), String(PORT), '--staff'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, fail) => { srv.stdout.once('data', ok); srv.once('exit', c => fail(new Error('서버 시작 실패 ' + c))); });
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, hasTouch: true })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(BASE + '/'); await p.waitForSelector('input[autocomplete="username"]', { timeout: 60000 });
    await p.locator('input[autocomplete="username"]').first().fill('100101'); await p.locator('input[autocomplete="current-password"]').first().fill('1234');
    await p.locator('button:has-text("로그인")').last().click(); await p.waitForSelector('text=가상환자1', { timeout: 20000 });
    const nav = (re) => p.evaluate((s) => { const b = [...document.querySelectorAll('aside button')].find(x => x.offsetParent && new RegExp(s).test(x.innerText)); if (b) b.click(); }, re);
    // ── 운영일지 미리보기 창 ──
    await nav('프로그램 운영일지'); await sleep(1500);
    await p.locator('button:has-text("미리보기")').first().click({ force: true }); await sleep(1500);
    const dlg = p.locator('[data-resizable="jrn-preview"]');
    check('운영일지 미리보기 창에 크기 조절 손잡이 8개(네 변·네 모서리)', (await dlg.locator('[data-rz]').count()) === 8, String(await dlg.locator('[data-rz]').count()));
    const rect = () => dlg.evaluate(e => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; });
    const r0 = await rect();
    const drag = async (dir, dx, dy) => { const h = dlg.locator('[data-rz="' + dir + '"]'); const b = await h.boundingBox(); const sx = b.x + b.width / 2, sy = b.y + b.height / 2; await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(sx + dx / 2, sy + dy / 2, { steps: 4 }); await p.mouse.move(sx + dx, sy + dy, { steps: 4 }); await p.mouse.up(); await sleep(200); };
    await drag('e', -120, 0); const r1 = await rect();
    check('오른쪽 변을 끌면 가로가 줄어듦', r1.w === r0.w - 120 || Math.abs(r1.w - (r0.w - 120)) <= 2, r0.w + ' → ' + r1.w);
    await drag('w', 60, 0); const r2 = await rect();
    check('왼쪽 변을 끌면 왼쪽 끝이 움직이고 가로가 줄어듦', r2.l > r1.l && r2.w < r1.w, r1.l + '/' + r1.w + ' → ' + r2.l + '/' + r2.w);
    await drag('s', 0, -80); const r3 = await rect();
    check('아래쪽 변을 끌면 세로가 줄어듦', r3.h < r2.h, r2.h + ' → ' + r3.h);
    await drag('n', 0, 40); const r4 = await rect();
    check('위쪽 변을 끌면 위쪽 끝이 내려오고 세로가 줄어듦', r4.t > r3.t && r4.h < r3.h, r3.t + '/' + r3.h + ' → ' + r4.t + '/' + r4.h);
    await drag('se', 100, 60); const r5 = await rect();
    check('오른쪽 아래 모서리를 끌면 가로·세로가 함께 커짐', r5.w > r4.w && r5.h > r4.h, r4.w + 'x' + r4.h + ' → ' + r5.w + 'x' + r5.h);
    await dlg.locator('[data-dlg-fit]').click(); await sleep(300); const rf = await rect();
    check('[화면 가득]: 창이 화면 거의 전체로 커짐', rf.w >= 1400 && rf.h >= 960, rf.w + 'x' + rf.h);
    await dlg.locator('[data-dlg-reset]').click(); await sleep(300); const rr = await rect();
    check('[기본 크기]: 처음 크기로 돌아옴', Math.abs(rr.w - r0.w) <= 2 && Math.abs(rr.h - r0.h) <= 2, rr.w + 'x' + rr.h + ' (처음 ' + r0.w + 'x' + r0.h + ')');
    await drag('e', -100, 0); const rs = await rect();
    await p.locator('[aria-label="운영일지 미리보기"] button:has-text("닫기")').click(); await sleep(500);
    await p.locator('button:has-text("미리보기")').first().click({ force: true }); await sleep(1200);
    const rb = await rect();
    check('닫았다 다시 열어도 조절한 크기를 기억함', Math.abs(rb.w - rs.w) <= 2, rs.w + ' → ' + rb.w);
    await dlg.locator('[data-dlg-reset]').click(); await sleep(200);
    await p.locator('[aria-label="운영일지 미리보기"] button:has-text("닫기")').click(); await sleep(400);
    // ── 확대 보기: 작은 사진도 창에 맞춰 크게, 휠로 조금씩 확대 ──
    await nav('서면 동의서 관리'); await sleep(1200);
    await p.locator('text=가상환자3').first().click(); await sleep(900);
    await p.locator('input[type=file]').first().setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: png(120, 160) }); await sleep(1200);
    await p.locator('button[aria-label*="확대"] >> visible=true').first().click({ force: true }); await sleep(900);
    const zi = () => p.evaluate(() => { const im = [...document.querySelectorAll('img')].filter(i => i.offsetParent && i.closest('[style*="z-index: 80"]'))[0]; if (!im) return null; const box = im.parentElement.getBoundingClientRect(), r = im.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), bw: Math.round(box.width), bh: Math.round(box.height), nat: im.naturalWidth }; });
    const z0 = await zi();
    check('작은 사진(120px)도 처음부터 창 안에 맞춰 크게 보임 (넘치지 않음)', z0 && z0.w > 300 && z0.h <= z0.bh && z0.w <= z0.bw, JSON.stringify(z0));
    await p.mouse.move(720, 500); await p.mouse.wheel(0, -120); await sleep(250); const z1 = await zi();
    await p.mouse.wheel(0, -120); await sleep(250); const z2 = await zi();
    check('마우스 휠 한 칸마다 조금씩(약 20%) 확대됨', z1 && z2 && z1.w > z0.w && z2.w > z1.w && z1.w / z0.w < 1.3, [z0.w, z1.w, z2.w].join(' → '));
    await p.mouse.wheel(0, 120); await sleep(250); await p.mouse.wheel(0, 120); await sleep(250); const z3 = await zi();
    check('휠을 반대로 돌리면 다시 줄어들어 창에 맞춤으로 돌아옴', z3 && Math.abs(z3.w - z0.w) <= 3, String(z3 && z3.w));
    await p.locator('button:has-text("화면 가득")').last().click(); await sleep(500); const z4 = await zi();
    check('확대 보기 [화면 가득]: 사진 창과 사진이 더 커짐', z4 && z4.bw > z0.bw && z4.w > z0.w, JSON.stringify(z4));
    // 터치: 두 손가락 벌리기로 확대 (핀치)
    const pinch = await p.evaluate(async () => {
      const im = [...document.querySelectorAll('img')].filter(i => i.offsetParent && i.closest('[style*="z-index: 80"]'))[0]; if (!im || typeof Touch === 'undefined') return null;
      const box = im.parentElement; const r = box.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const mk = (x1, x2) => [new Touch({ identifier: 1, target: box, clientX: x1, clientY: cy }), new Touch({ identifier: 2, target: box, clientX: x2, clientY: cy })];
      const fire = (type, touches) => box.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: touches, targetTouches: touches, changedTouches: touches }));
      const before = im.getBoundingClientRect().width;
      fire('touchstart', mk(cx - 40, cx + 40)); fire('touchmove', mk(cx - 80, cx + 80)); fire('touchmove', mk(cx - 120, cx + 120)); fire('touchend', []);
      await new Promise(r => setTimeout(r, 200));
      return { before: Math.round(before), after: Math.round(im.getBoundingClientRect().width) };
    });
    check('두 손가락을 벌리면 사진이 확대됨 (핀치)', pinch && pinch.after > pinch.before * 2, JSON.stringify(pinch));
    await p.keyboard.press('Escape'); await sleep(300);
    check('화면 오류 없음', errs.length === 0, errs.join(' | '));
  } catch (e) { check('시험 진행', false, e.message.split('\n').slice(0, 3).join(' | ')); }
  console.log('스마트케어 창 크기 조절 시험\n' + results.join('\n'));
  await browser.close(); srv.kill(); process.exit(failed ? 1 : 0);
})();
