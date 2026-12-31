// Plays a whole practice game in a phone-sized browser. Usage: node test/play.mjs [screenshot folder]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname, shots = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = createServer(async (q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  try { const f = join(root, p === '/' ? 'index.html' : p); r.setHeader('Content-Type', types[extname(f)] || 'text/plain'); r.end(await readFile(f)); } catch { r.statusCode = 404; r.end(); }
}).listen(0);
const N = +(process.env.PLAYERS || 10), last = N - 1;
const base = `http://localhost:${srv.address().port}/?demo=${N}`;
const ok = (c, m) => { if (!c) throw new Error(`FAILED: ${m}`); console.log('ok', m); };
const b = await chromium.launch();
const size = (process.env.SIZE || '390x760').split('x').map(Number);
const ctx = await b.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: true, isMobile: true });
const errs = [];
const p = await ctx.newPage(), h = await ctx.newPage();
for (const x of [p, h]) x.on('pageerror', (e) => errs.push(e.message));
let n = 0;
const snap = async (pg, name) => {
  await pg.waitForTimeout(350);
  const o = await pg.evaluate(() => ({ w: document.documentElement.scrollWidth > innerWidth, h: document.documentElement.scrollHeight - innerHeight }));
  if (o.w || o.h > 0) console.log('  overflow', name, JSON.stringify(o));
  if (shots) await pg.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-${name}.png` });
};
const png = { name: 's.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
try {
  await p.goto(base); await p.waitForSelector('#name'); await snap(p, 'join');
  await p.fill('#name', 'Nora'); await p.click('text=Join in'); await p.waitForSelector('.rows');
  for (const k of ['song', 'age', 'place', 'artists']) { await p.setInputFiles(`[data-kind=${k}]`, png); await p.waitForSelector(`.file.on [data-kind=${k}]`); }
  await snap(p, 'submit'); await p.click('[data-do=none][data-id=podcast]'); await p.click('text=I’m done'); await p.waitForSelector('.wait'); await snap(p, 'waiting');
  await h.goto(`${base}#host`); await h.fill('#code', 'demo'); await h.click('text=Open controls'); await h.waitForSelector('.pl'); await snap(h, 'host-lobby');
  await p.reload(); await p.click('text=Start top songs');
  let songs = 0;
  for (;;) {
    await p.waitForSelector('.song'); if (!songs) await snap(p, 'song');
    await p.locator('.nm').nth(songs % N).click(); if (!songs) await snap(h, 'host-open');
    await p.click('[data-do=lock]'); await p.waitForSelector('.ring', { timeout: 60000 }); if (!songs) await snap(p, 'song-answer');
    songs++;
    await p.waitForSelector('text=/Start listening age|Next song$/');
    if (await p.locator('text=Start listening age').count()) break;
    await p.click('.stay');
  }
  ok(songs === N - 1, `${N - 1} distinct songs for ${N} players, one shared`);
  for (const [label, name] of [['Start listening age', 'age'], ['Start listening place', 'place'], ['Start artists', 'artists'], ['Start podcasts', 'podcast']]) {
    await p.click(`text=${label}`);
    if (name === 'age' || name === 'artists') {
      await p.waitForSelector('.lines');
      const drag = async (from, to) => {
        const a = await from.boundingBox(), c = await to.boundingBox();
        await p.mouse.move(a.x + 30, a.y + 15); await p.mouse.down(); await p.mouse.move(a.x + 60, a.y + 20, { steps: 3 });
        await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(120);
      };
      const text = (i) => p.locator('.slot').nth(i).innerText();
      const first = p.locator('[data-chip]').first(), who = await first.innerText();
      await drag(first, p.locator('.slot').nth(last)); ok((await text(last)) === who, `${name}: dragged ${who} to a slot`);
      await p.waitForTimeout(2300); ok((await text(last)) === who, `${name}: survives a refresh from the server`);
      const second = p.locator('.line>div:first-child [data-chip]').first(), w2 = await second.innerText();
      await drag(second, p.locator('.slot').nth(last)); ok((await text(last)) === w2 && (await p.locator('.slot [data-chip]').count()) === 1, `${name}: replacing sends the first name home`);
      await snap(p, name);
      for (let i = 0; i < N; i++) if (!(await text(i))) { await p.locator('.line>div:first-child [data-chip]').first().click(); await p.locator('.num').nth(i).click(); }
    } else {
      await p.waitForSelector('[data-car]');
      const c = await p.locator('[data-car]').boundingBox();
      await p.locator('.nm').first().click();
      await p.mouse.move(c.x + 250, c.y + 100); await p.mouse.down(); await p.mouse.move(c.x + 120, c.y + 100, { steps: 5 }); await p.mouse.up();
      await p.waitForTimeout(400); ok(/ 2 of /.test(await p.locator('.k').first().innerText()), `${name}: swiped to the second card`);
      await snap(p, name);
      { while (await p.locator('[data-do=next]').isEnabled()) await p.click('[data-do=next]'); await snap(p, `${name}-none`); }
      while (await p.locator('[data-do=prev]').isEnabled()) await p.click('[data-do=prev]');
      for (;;) {
        const cap = +(await p.locator('.card[aria-hidden=false] small').innerText()).slice(5);
        while ((await p.locator('.nm.on').count()) < cap) await p.locator('.nm:not(.on):not(.used)').first().click();
        if (await p.locator('[data-do=next]').isDisabled()) break;
        await p.click('[data-do=next]');
      }
    }
    await p.click('text=Lock it in');
    if (name === 'age' && N > 2) {
      await p.waitForSelector('text=/without Henrik$/', { timeout: 60000 }); await snap(p, 'age-waiting');
      ok(!(await p.locator('.res').count()), 'the round waits for Henrik');
      await p.click('text=/without Henrik$/'); await p.click('text=Show the answer now?');
    }
    await p.waitForSelector('.res', { timeout: 60000 }); await snap(p, `${name}-answer`);
  }
  await snap(h, 'host-end'); await p.click('text=Show the winner'); await p.waitForSelector('.win'); await p.waitForTimeout(800); await snap(p, 'win'); await p.click('text=See the full ranking'); await p.waitForSelector('.scores'); await snap(p, 'scores');
  ok((await p.locator('.scores li').count()) === N, `${N} players on the scoreboard`);
  await p.click('text=Back to the winner'); await p.reload(); await p.waitForSelector('.win'); ok(true, 'reload keeps the player');
  ok(!errs.length, `no page errors ${errs.join('; ')}`);
} catch (e) { console.error(e.message, errs); await p.screenshot({ path: '/tmp/fail-p.png' }); await h.screenshot({ path: '/tmp/fail-h.png' }); process.exitCode = 1; }
await b.close(); srv.close();
