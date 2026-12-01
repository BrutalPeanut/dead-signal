// A brand-new phone player's first run, headless: checks the first-run funnel events (stats.ftue) fire in order.
// Needs `npm run dev` on :5173. node scripts/ftuecheck.mjs
import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e.stack || e)));
await page.addInitScript(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://localhost:5173/?r=2d');
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const st = window.__ds.app.stats; window.__feat = [];
  const of = st.feature.bind(st); st.feature = (n, x) => { window.__feat.push(n); return of(n, x); };
});
const s0 = await page.evaluate(() => ({ mode: window.__ds.app.mode, tut: window.__ds.app.tutorialOn, pickup: window.__ds.app.game.pickupR }));
console.log('after load:', JSON.stringify(s0));
await page.screenshot({ path: 'screens/ftue-0.png' });
// a real drag to move
await page.mouse.move(195, 600); await page.mouse.down(); await page.mouse.move(260, 560, { steps: 12 });
await page.waitForTimeout(1500); await page.mouse.up();
await page.waitForTimeout(500);
for (const t of [10, 25, 30, 30, 40]) { await page.evaluate((s) => window.__ds.advance(s), t); await page.waitForTimeout(300); }
await page.screenshot({ path: 'screens/ftue-1.png' });
await page.waitForTimeout(4000);
const end = await page.evaluate(() => ({ feats: window.__feat, mode: window.__ds.app.mode, modal: window.__ds.app.modalFor, state: window.__ds.app.game.state, t: Math.round(window.__ds.app.game.time) }));
console.log('end:', JSON.stringify(end));
await page.screenshot({ path: 'screens/ftue-2.png' });
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors');
await browser.close();
