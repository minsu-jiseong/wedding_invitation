import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium, webkit } from '@playwright/test';

const port = 4193;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  cwd: new URL('../', import.meta.url), env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe']
});
await once(server.stdout, 'data');
const pixel = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="40" height="60" fill="#457c61"/></svg>';
const scenarios = [
  { name: 'fast', api: 0, photo: 0 },
  { name: 'slow gallery', api: 1500, photo: 0 },
  { name: 'slow decode source', api: 0, photo: 1500 },
  { name: 'near deadline', api: 0, photo: 2600 },
  { name: 'explicit retry restores cover', api: 0, photo: 0, retry: true, fallback: true },
  { name: 'late gallery stays fallback', api: 4100, photo: 0, fallback: true },
  { name: 'late photograph stays fallback', api: 0, photo: 4100, fallback: true },
  { name: 'broken photo', api: 0, photo: 0, broken: true, fallback: true },
  { name: 'no selected photo', api: 0, photo: 0, absent: true, fallback: true },
  { name: 'reduced motion', api: 0, photo: 0, reduced: true }
];
try {
  for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await type.launch({ headless: true, ...(engine === 'chromium' && process.platform === 'win32' ? { channel: 'chrome' } : {}), ...(engine === 'webkit' && process.env.COVER_WEBKIT_EXE ? { executablePath: process.env.COVER_WEBKIT_EXE } : {}) });
    try {
      for (const scenario of scenarios) {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: scenario.reduced ? 'reduce' : 'no-preference' });
        const errors = [];
        let listingRequests = 0;
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.pathname.endsWith('/photo.config.js')) return route.fulfill({ contentType: 'text/javascript', body: 'window.WEDDING_PHOTOS={url:"https://cover-fixture.invalid",publishableKey:"sb_publishable_SYNTHETIC_KEY_ONLY",bucket:"fixtures"};' });
          if (url.hostname === 'cover-fixture.invalid') {
            if (url.pathname.startsWith('/rest/v1/wedding_photos')) {
              if (scenario.retry && ++listingRequests === 1) return route.fulfill({ status: 503, body: 'unavailable' });
              await new Promise(resolve => setTimeout(resolve, scenario.api));
              return route.fulfill({ json: scenario.absent ? [] : [{ id: 'fixture', kind: 'gallery', object_path: 'cover.jpg', caption: 'Synthetic cover', is_cover: true, sort_order: 0 }] });
            }
            if (url.pathname === '/storage/v1/object/sign/fixtures') return route.fulfill({ json: [{ path: 'cover.jpg', signedURL: '/object/sign/fixtures/cover.jpg?fixture=1' }] });
            if (url.pathname.startsWith('/storage/v1/object/sign/fixtures/cover.jpg')) {
              await new Promise(resolve => setTimeout(resolve, scenario.photo));
              return scenario.broken ? route.fulfill({ status: 404, body: 'unavailable' }) : route.fulfill({ contentType: 'image/svg+xml', body: pixel });
            }
            return route.fulfill({ json: [] });
          }
          if (url.origin !== origin) return route.abort();
          if (url.pathname.endsWith('/cover.jpg')) return route.fulfill({ contentType: 'image/svg+xml', body: pixel });
          if (url.pathname.endsWith('/music.mp3')) return route.fulfill({ status: 404, body: '' });
          return route.continue();
        });
        await page.addInitScript(() => {
          window.coverChecks = [];
          requestAnimationFrame(function sample() {
            const image = document.querySelector('#cover-image');
            if (document.querySelector('#cover-lettering svg')) return;
            if (image && !image.hidden && image.complete && image.naturalWidth > 0 && Number(getComputedStyle(image).opacity) === 1) window.coverVisibleInPriorFrame = true;
            requestAnimationFrame(sample);
          });
          const record = () => {
            const svg = document.querySelector('#cover-lettering svg');
            if (!svg) return;
            const image = document.querySelector('#cover-image');
            window.coverChecks.push({ photo: document.querySelector('.cover').classList.contains('has-cover-photo'), decoded: image.complete && image.naturalWidth > 0, visible: !image.hidden && Number(getComputedStyle(image).opacity) === 1 });
          };
          new MutationObserver(record).observe(document, { childList: true, subtree: true });
        });
        await page.goto(origin + '/wedding_invitation/', { waitUntil: 'domcontentloaded' });
        if (scenario.api >= 1000 || scenario.photo >= 1000) {
          await page.waitForTimeout(450);
          assert.equal(await page.locator('#cover-lettering svg').count(), 0, engine + ': lettering waited for photo');
        }
        await page.waitForFunction(() => document.querySelector('#cover-lettering svg'), null, { timeout: 6500 });
        if (scenario.fallback) {
          await page.waitForTimeout(Math.max(scenario.api, scenario.photo) > 3500 ? 1100 : 0);
          assert.equal(await page.locator('.cover.has-cover-photo').count(), 0, engine + ': no late image swap');
        } else {
          const checks = await page.evaluate(() => window.coverChecks);
          assert.equal(await page.evaluate(() => window.coverVisibleInPriorFrame), true, engine + ': visible image in a frame before SVG');
          assert.ok(checks.length && checks.every(check => check.photo && check.decoded && check.visible), engine + ': photo painted before lettering');
        }
        if (scenario.retry) {
          await page.waitForFunction(() => !document.documentElement.classList.contains('lettering-lock'));
          await page.evaluate(() => new MutationObserver(() => document.querySelector('#rsvp-dialog[open]')?.close()).observe(document.querySelector('#rsvp-dialog'), { attributes: true, attributeFilter: ['open'] }));
          await page.evaluate(() => document.querySelector('#rsvp-dialog[open]')?.close());
          const svg = await page.locator('#cover-lettering svg').elementHandle();
          // A real key press releases the app's first-load hold-at-top guard.
          await page.keyboard.press('PageDown');
          const retry = page.locator('#gallery-retry');
          await retry.evaluate(button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await retry.click();
          await page.waitForFunction(() => document.querySelector('.cover').classList.contains('has-cover-photo'));
          assert.equal(await svg.evaluate(node => node === document.querySelector('#cover-lettering svg')), true, 'retry does not restart handwriting');
        }
        if (scenario.reduced) assert.equal(await page.locator('html.lettering-lock').count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        assert.deepEqual(errors, []);
        console.log('PASS', engine, scenario.name);
        await page.close();
      }
    } finally { await browser.close(); }
  }
} finally { server.kill(); }
