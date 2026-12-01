// Keyboard inside a portal iframe (Newgrounds / itch.io / CrazyGames): click the game, hold D and Up, check the run moves.
// Serve a portal build on :8081 and an outer page with <iframe src="http://127.0.0.1:8081/index.html?r=2d"> on :8082
// (different origins, like a real portal), then: node scripts/iframecheck.mjs
import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 600, height: 800 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(String(e)));
await page.goto('http://localhost:8082/index.html');
await page.waitForTimeout(4000);
const frame = page.frames().find(f => f.url().includes('8081'));
const st = async () => frame.evaluate(() => ({ focus: document.hasFocus(), t: +window.__ds.app.game.time.toFixed(2), moved: window.__ds.app.input.moved }));
await page.mouse.click(200, 400);
console.log('after click:', JSON.stringify(await st()));
await page.keyboard.down('d'); await page.waitForTimeout(2500); await page.keyboard.up('d');
console.log('after holding D:', JSON.stringify(await st()));
await page.keyboard.down('ArrowUp'); await page.waitForTimeout(1500); await page.keyboard.up('ArrowUp');
console.log('after holding Up:', JSON.stringify(await st()));
console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'no page errors');
await browser.close();
