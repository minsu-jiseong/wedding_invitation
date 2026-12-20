import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepare, check, withShareImage } from '../scripts/share-image.mjs';

const config = { url: 'https://example.supabase.co', publishableKey: 'key', bucket: 'wedding-photos' };
const html = '<meta property="og:url" content="https://minsu-jiseong.github.io/wedding_invitation/">\n<meta property="og:image" content="https://minsu-jiseong.github.io/wedding_invitation/assets/cover.jpg">\n<!-- cover-preload -->';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function site() {
  const dist = await mkdtemp(path.join(tmpdir(), 'share-'));
  await mkdir(path.join(dist, 'assets'));
  await writeFile(path.join(dist, 'assets', 'cover.jpg'), 'default-cover');
  await writeFile(path.join(dist, 'index.html'), html);
  return dist;
}

function fetcher(cover, live = 'default') {
  return async url => {
    if (url.includes('/rest/v1/wedding_photos')) return Response.json(cover ? [cover] : []);
    if (url.includes('/storage/v1/object/sign/wedding-photos/x.jpg')) return new Response(jpeg);
    if (url.includes('/object/sign/')) return Response.json([{ path: cover.object_path, signedURL: '/object/sign/wedding-photos/x.jpg?token=t' }]);
    if (url.includes('share-cover.txt')) return new Response(`${live}\n`);
    return new Response('', { status: 404 });
  };
}

test('link preview uses the admin cover when one is set', async () => {
  const dist = await site();
  const tag = await prepare({ dist, config, fetcher: fetcher({ id: '1234abcd-ef56-7890', object_path: 'gallery/x.jpg' }), log() {} });
  assert.equal(tag, '1234abcdef56');
  assert.deepEqual(await readFile(path.join(dist, 'assets', 'share-cover.jpg')), jpeg);
  assert.match(await readFile(path.join(dist, 'index.html'), 'utf8'), /assets\/share-cover\.jpg\?v=1234abcdef56"/);
  const page = await readFile(path.join(dist, 'index.html'), 'utf8');
  assert.match(page, /rel="preload" as="image" fetchpriority="high" href="\.\/assets\/share-cover\.jpg\?v=1234abcdef56" data-cover-id="1234abcd-ef56-7890"/);
  await prepare({ dist, config, fetcher: fetcher(null), log() {} });
  assert.doesNotMatch(await readFile(path.join(dist, 'index.html'), 'utf8'), /data-cover-id/);
});

test('link preview falls back to the default cover', async () => {
  const dist = await site();
  const tag = await prepare({ dist, config, fetcher: async () => { throw new Error('offline'); }, log() {} });
  assert.equal(tag, 'default');
  assert.equal(await readFile(path.join(dist, 'assets', 'share-cover.jpg'), 'utf8'), 'default-cover');
  assert.match(await readFile(path.join(dist, 'index.html'), 'utf8'), /share-cover\.jpg\?v=default"/);
});

test('scheduled check deploys only when the cover changed', async () => {
  assert.equal(await check({ config, html, fetcher: fetcher(null, 'default') }), false);
  assert.equal(await check({ config, html, fetcher: fetcher({ id: 'abc', object_path: 'x' }, 'default') }), true);
  assert.equal(await check({ config, html, fetcher: async () => { throw new Error('offline'); } }), false);
});

test('og:image rewrite keeps the site address', () => {
  assert.match(withShareImage(html, 'default'), /content="https:\/\/minsu-jiseong\.github\.io\/wedding_invitation\/assets\/share-cover\.jpg\?v=default"/);
});
