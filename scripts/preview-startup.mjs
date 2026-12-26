// Run against a preview build served over HTTP. Pass its base URL (including /test/ if mounted).
import { chromium } from 'playwright';
import { strict as assert } from 'node:assert';

const root = new URL(process.argv[2] ?? 'http://127.0.0.1:4173/');
const encounter = '?playtest=2&mutants&gun=pistol&atk=18';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] });
try {
  for (const scenario of ['webgl1', 'denied', 'stale', 'offline', 'still', 'gallery', 'home']) {
    const gallery = ['still', 'gallery'].includes(scenario);
    const page = await browser.newPage({ viewport: { width: 384, height: 824 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((mode) => {
      if (mode === 'denied') {
        Object.defineProperty(window, 'localStorage', {get() { throw new DOMException('Blocked', 'SecurityError'); }});
      }
      if (['webgl1', 'still', 'denied', 'home'].includes(mode)) {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          if (type === 'webgl2') return null;
          return get.call(this, type, ...args);
        };
      }
    }, scenario);
    let docs = 0;
    await page.route('**/*', async (route) => {
      const req = route.request();
      if (new URL(req.url()).origin !== root.origin) return route.abort();
      if (req.resourceType() === 'document') docs++;
      if (req.resourceType() === 'script') {
        if (scenario === 'offline' || (scenario === 'stale' && docs === 1)) return route.abort();
        if (req.url().includes('/strains-')) return route.abort();
      }
      return route.continue();
    });
    const q = gallery ? '?strains' : scenario === 'home' ? '' : encounter + '&r=2d';
    await page.goto(new URL(scenario === 'webgl1' ? encounter : q, root).href, { waitUntil: 'commit' });
    if (scenario === 'offline') {
      await page.waitForSelector('#retry-preview a');
      assert.equal(docs, 2);
    } else {
      await page.waitForSelector('#boot', { state: 'detached' });
      if (scenario === 'still') {
        await page.waitForFunction(() => document.querySelector('#roster img')?.naturalWidth > 0);
        assert.match(await page.getAttribute('#roster a', 'href'), /r=2d/);
      } else if (gallery) {
        await page.click('#angle');
        assert.equal(await page.textContent('#angle'), 'Studio angle');
      } else {
        await page.waitForFunction(() => window.__ds?.app.mode === 'run');
        assert.equal(await page.locator('#game3d').count(), 0);
        if (scenario !== 'home') assert.equal(await page.evaluate(() => window.__ds.app.game.chapter.index), 1);
        if (scenario === 'stale') assert.equal(docs, 2);
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS', scenario);
    await page.close();
  }
} finally {
  await browser.close();
}
