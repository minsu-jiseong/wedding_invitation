import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { buildAlbum, albumChanged, publishedAlbum } from '../scripts/album.mjs';
import { PhotoApi } from '../photo-api.js';

const config = { url: 'https://example.invalid', publishableKey: 'sb_publishable_SYNTHETIC_KEY_ONLY' };
const site = 'https://pages.invalid/';
const id = '12345678-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const owner = '12345678-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const row = { id, kind: 'gallery', is_cover: false, published: true, completed: true, deleted_at: null };

test('only explicitly published and complete gallery rows qualify for caching', async () => {
  const rejected = [{ kind: 'guest' }, { published: false }, { published: undefined }, { completed: false },
    { deleted_at: 'today' }, { is_cover: true }, { id: '../test' }];
  const ids = await publishedAlbum(config, async url => {
    const query = new URL(url).searchParams;
    for (const [key, value] of Object.entries({ kind: 'eq.gallery', published: 'eq.true', completed: 'eq.true',
      is_cover: 'eq.false', deleted_at: 'is.null' })) assert.equal(query.get(key), value);
    return Response.json([row, ...rejected.map(x => ({ ...row, ...x }))]);
  });
  assert.deepEqual(ids, [id]);
});

test('build publishes only resized WebPs, reuses them, and notices removal', async () => {
  const dist = await mkdtemp(path.join(tmpdir(), 'album-test-'));
  for (const file of ['index.html', 'upload.html']) await writeFile(path.join(dist, file), '<!-- gallery-cache -->');
  const image = await sharp({ create: { width: 1500, height: 2500, channels: 3, background: '#cba789' } }).jpeg().withMetadata().toBuffer();
  let rows = [row];
  let downloads = 0;
  const fetcher = async url => {
    if (url.startsWith(site)) {
      try { return new Response(await readFile(path.join(dist, new URL(url).pathname))); }
      catch { return new Response('', { status: 404 }); }
    }
    if (new URL(url).searchParams.has('id')) return Response.json([{ object_path: `gallery/${owner}/${id}.jpg` }]);
    return Response.json(rows);
  };
  const download = async () => { downloads++; return image; };
  const build = () => buildAlbum({ config, site, dist, fetcher, download });
  assert.deepEqual(await build(), [id]);
  const folder = path.join(dist, 'assets/album/v1');
  assert.equal((await readdir(folder)).length, 2);
  for (const [suffix, height] of [['', 1920], ['-sm', 480]]) {
    const info = await sharp(path.join(folder, id + suffix + '.webp')).metadata();
    assert.equal(info.format, 'webp');
    assert.equal(info.height, height);
    assert.equal(info.exif, undefined);
  }
  const html = await readFile(path.join(dist, 'index.html'), 'utf8');
  assert.ok(!html.includes(owner) && !html.includes(id));
  assert.equal(await albumChanged(config, site, fetcher), false);
  await build();
  assert.equal(downloads, 1);
  rows = [];
  assert.equal(await albumChanged(config, site, fetcher), true);
});

test('gallery keeps the live order and signs only new photos', async () => {
  const api = new PhotoApi(config);
  const cache = { content: id.slice(0, 13), dataset: { version: 'v1' } };
  const signed = [];
  api.signPublicPhotos = async rows => rows.map(r => { signed.push(r.id); return { ...r, src: 'signed' }; });
  const fresh = { ...row, id: owner };
  const result = await api.displayPhotos([fresh, row], cache);
  assert.deepEqual(signed, [owner]);
  assert.equal(result[0].src, 'signed');
  assert.equal(result[1].thumb, `./assets/album/v1/${id}-sm.webp`);
  assert.deepEqual(await api.displayPhotos([], cache), []);
});
