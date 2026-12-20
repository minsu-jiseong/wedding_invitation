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
  { name: 'current preload', api: 0, photo: 0, preview: 'fixture' },
  { name: 'replaced cover', api: 0, photo: 0, preview: 'old' },
  { name: 'failed preload', api: 0, photo: 0, preview: 'fixture', failedPreview: true },
  { name: 'unpublished cover', api: 0, photo: 0, preview: 'fixture', absent: true, fallback: true },
  { name: 'slow gallery, fast RSVP', api: 3600, photo: 0, rsvp: true },
  { name: 'slow decode source', api: 0, photo: 1500 },
  { name: 'photo loads after 4 seconds', api: 0, photo: 4100 },
  { name: 'explicit retry restores cover', api: 0, photo: 0, retry: true, fallback: true },
  { name: 'late gallery stays fallback', api: 10500, photo: 0, fallback: true },
  { name: 'late photograph stays fallback', api: 0, photo: 10500, fallback: true },
  { name: 'broken photo', api: 0, photo: 0, broken: true, fallback: true },
  { name: 'no selected photo', api: 0, photo: 0, absent: true, fallback: true },
  { name: 'reduced motion', api: 0, photo: 0, reduced: true, rsvp: true }
];
try {
  for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const executablePath = engine === 'chromium' ? process.env.COVER_CHROMIUM_EXE : process.env.COVER_WEBKIT_EXE;
    const browser = await type.launch({ headless: true, executablePath,
      ...(!executablePath && engine === 'chromium' && process.platform === 'win32' ? { channel: 'chrome' } : {}) });
    try {
      for (const scenario of scenarios) {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: scenario.reduced ? 'reduce' : 'no-preference' });
        const errors = [];
        let listingRequests = 0;
        let signRequests = 0;
        let mapRequests = 0;
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (scenario.preview && url.pathname === '/wedding_invitation/') {
            const response = await route.fetch();
            const body = (await response.text()).replace('<!-- cover-preload -->',
              `<link rel="preload" as="image" href="./assets/share-cover.jpg" data-cover-id="${scenario.preview}">`);
            return route.fulfill({ response, body });
          }
          if (url.pathname.endsWith('/venue-map.html')) mapRequests++;
          if (url.pathname.endsWith('/share-cover.jpg')) {
            return scenario.failedPreview ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ contentType: 'image/svg+xml', body: pixel });
          }
          if (url.pathname.endsWith('/photo.config.js')) return route.fulfill({ contentType: 'text/javascript', body: 'window.WEDDING_PHOTOS={url:"https://cover-fixture.invalid",publishableKey:"sb_publishable_SYNTHETIC_KEY_ONLY",bucket:"fixtures"};' });
          if (url.hostname === 'cover-fixture.invalid') {
            if (url.pathname === '/rest/v1/rpc/wedding_rsvp_available') return route.fulfill({ json: !!scenario.rsvp });
            if (url.pathname.startsWith('/rest/v1/wedding_photos')) {
              if (scenario.retry && ++listingRequests === 1) return route.fulfill({ status: 503, body: 'unavailable' });
              await new Promise(resolve => setTimeout(resolve, scenario.api));
              return route.fulfill({ json: scenario.absent ? [] : [{ id: 'fixture', kind: 'gallery', object_path: 'cover.jpg', caption: 'Synthetic cover', is_cover: true, sort_order: 0 }] });
            }
            if (url.pathname === '/storage/v1/object/sign/fixtures') {
              signRequests++;
              return route.fulfill({ json: [{ path: 'cover.jpg', signedURL: '/object/sign/fixtures/cover.jpg?fixture=1' }] });
            }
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
          window.addEventListener('lettering-gone', () => {
            window.fadeEnd = performance.now();
            window.layersHidden = ['.cover-lettering', '.cover-dim'].every(selector =>
              document.querySelector(selector).getClientRects().length === 0);
          });
          document.addEventListener('animationstart', event => {
            if (event.target.matches('.loading_g path')) window.writeStart = performance.now();
          });
          new MutationObserver(() => {
            if (document.querySelector('#rsvp-dialog[open]')) window.rsvpOpened ??= performance.now();
          }).observe(document, { attributes: true, subtree: true, attributeFilter: ['open'] });
          requestAnimationFrame(function sample() {
            const image = document.querySelector('#cover-image');
            const loader = document.querySelector('.cover-loader:not([hidden])');
            if (loader) window.loaderStart ??= performance.now();
            if (document.querySelector('#cover-lettering svg')) return;
            if (!loader && image && !image.hidden && image.complete && image.naturalWidth > 0 && Number(getComputedStyle(image).opacity) === 1) window.coverVisibleInPriorFrame ??= performance.now();
            requestAnimationFrame(sample);
          });
          const record = () => {
            const svg = document.querySelector('#cover-lettering svg');
            if (!svg) return;
            window.inserted ??= performance.now();
            const image = document.querySelector('#cover-image');
            window.coverChecks.push({ photo: document.querySelector('.cover').classList.contains('has-cover-photo'), decoded: image.complete && image.naturalWidth > 0, visible: !image.hidden && Number(getComputedStyle(image).opacity) === 1 });
          };
          new MutationObserver(record).observe(document, { childList: true, subtree: true });
        });
        await page.goto(origin + '/wedding_invitation/', { waitUntil: 'domcontentloaded' });
        if (scenario.api >= 3000 || scenario.photo >= 3000) {
          await page.waitForTimeout(450);
          assert.equal(await page.locator('#cover-lettering svg').count(), 0, engine + ': lettering waited for photo');
          await page.locator('.cover-loader').waitFor({ state: 'visible', timeout: 4000 });
          assert.equal(await page.locator('.loader-names').textContent(), '손민수 & 전지성');
          assert.equal(await page.locator('#rsvp-dialog[open]').count(), 0);
        }
        await page.waitForFunction(() => document.querySelector('#cover-lettering svg'), null, { timeout: 13000 });
        assert.equal(await page.locator('.cover-loader').isVisible(), false);
        assert.equal(mapRequests, 0, engine + ': map waits for scroll');
        if (scenario.preview) {
          const usePreview = scenario.preview === 'fixture' && !scenario.failedPreview && !scenario.absent;
          assert.equal(await page.locator('#cover-image').evaluate(img => img.currentSrc.endsWith('/share-cover.jpg')), usePreview);
          assert.equal(signRequests, usePreview || scenario.absent ? 0 : 1);
        }
        const loaderStart = await page.evaluate(() => window.loaderStart);
        if (scenario.api + scenario.photo < 3000) assert.equal(loaderStart, undefined, engine + ': no loader before three seconds');
        if (scenario.api >= 3000 || scenario.photo >= 3000) {
          assert.ok(loaderStart >= 2990 && loaderStart < 3450, engine + ': loader appears after three seconds');
        }
        if (scenario.fallback) {
          await page.waitForTimeout(Math.max(scenario.api, scenario.photo) > 10000 ? 1100 : 0);
          assert.equal(await page.locator('.cover.has-cover-photo').count(), 0, engine + ': no late image swap');
        } else {
          const checks = await page.evaluate(() => window.coverChecks);
          assert.ok(await page.evaluate(() => window.coverVisibleInPriorFrame), engine + ': visible image in a frame before SVG');
          assert.ok(checks.length && checks.every(check => check.photo && check.decoded && check.visible), engine + ': photo painted before lettering');
        }
        if (scenario.rsvp) {
          await page.waitForFunction(() => window.rsvpOpened, null, { timeout: 8000 });
          const { photo, start, end, open } = await page.evaluate(() => ({
            photo: window.coverVisibleInPriorFrame, start: window.writeStart ?? window.inserted, end: window.fadeEnd, open: window.rsvpOpened
          }));
          assert.ok(await page.evaluate(() => window.layersHidden), engine + ': no lettering or dim layer when popup delay starts');
          assert.equal(await page.locator('#cover-lettering').isVisible(), false);
          assert.ok(start >= photo && start - photo < 300, engine + ': writing starts as soon as the cover is visible');
          assert.ok(end - start >= 4000, engine + ': writing and fade complete before signaling');
          assert.ok(open - end >= 950 && open - end < 1600, engine + ': RSVP waits one second after fade');
          console.log(engine, 'photo, writing, fade, RSVP (ms)', [photo, start, end, open].map(Math.round));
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
