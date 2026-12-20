// 카카오톡 등 링크 미리보기 사진을 관리자 페이지에서 고른 표지 사진으로 맞춥니다.
// 미리보기 프로그램은 스크립트를 실행하지 않으므로, 배포할 때 표지 사진을 dist/assets/share-cover.jpg로 받아 두고
// dist/index.html의 og:image가 그 파일을 가리키게 합니다. 표지가 없거나 받지 못하면 assets/cover.jpg를 씁니다.
//   node scripts/share-image.mjs          dist/에 미리보기 사진을 준비합니다 (npm run build 다음에 실행).
//   node scripts/share-image.mjs --check  지금 배포된 미리보기와 표지가 다른지 확인해 GITHUB_OUTPUT에 changed=true/false를 씁니다.
import { appendFile, copyFile, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { albumChanged, buildAlbum } from './album.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const MAX_BYTES = 8 * 1024 * 1024;

export async function readPhotoConfig(file = path.join(root, 'photo.config.js')) {
  const context = { window: {} };
  vm.runInNewContext(await readFile(file, 'utf8'), context, { timeout: 1000 });
  return context.window.WEDDING_PHOTOS || {};
}

export function siteUrl(html) {
  const match = html.match(/<meta property="og:url" content="([^"]+)">/);
  if (!match) throw new Error('og:url not found in index.html');
  return match[1].endsWith('/') ? match[1] : `${match[1]}/`;
}

export function withShareImage(html, tag) {
  const pattern = /<meta property="og:image" content="[^"]*">/;
  if (!pattern.test(html)) throw new Error('og:image not found in index.html');
  return html.replace(pattern, `<meta property="og:image" content="${siteUrl(html)}assets/share-cover.jpg?v=${tag}">`);
}

// 공개된 표지 사진의 번호만 읽습니다. 없으면 null.
export async function currentCover(config, fetcher = fetch) {
  if (!config?.url || !config?.publishableKey) return null;
  const base = config.url.replace(/\/$/, '');
  const headers = { apikey: config.publishableKey };
  const query = new URLSearchParams({ select: 'id,object_path', kind: 'eq.gallery', is_cover: 'eq.true', published: 'eq.true', completed: 'eq.true', deleted_at: 'is.null', limit: '1' });
  const response = await fetcher(`${base}/rest/v1/wedding_photos?${query}`, { headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`cover lookup failed: ${response.status}`);
  const [row] = await response.json();
  return row?.id && row.object_path ? row : null;
}

export async function downloadCover(config, cover, fetcher = fetch) {
  const base = config.url.replace(/\/$/, '');
  const bucket = encodeURIComponent(config.bucket || 'wedding-photos');
  const signed = await fetcher(`${base}/storage/v1/object/sign/${bucket}`, {
    method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths: [cover.object_path], expiresIn: 120 }), signal: AbortSignal.timeout(20000)
  });
  if (!signed.ok) throw new Error(`cover signing failed: ${signed.status}`);
  const [result] = await signed.json();
  if (!result?.signedURL || result.error) throw new Error('cover signing returned no URL');
  const image = await fetcher(`${base}/storage/v1${result.signedURL}`, { signal: AbortSignal.timeout(30000) });
  if (!image.ok) throw new Error(`cover download failed: ${image.status}`);
  const bytes = Buffer.from(await image.arrayBuffer());
  // JPEG 파일인지 확인합니다 (FF D8 FF).
  if (bytes.length < 4 || bytes.length > MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error('cover is not a usable JPEG');
  return bytes;
}

export function tagFor(cover) { return cover ? cover.id.replace(/[^a-z0-9]/gi, '').slice(0, 12) : 'default'; }

export async function prepare({ dist = path.join(root, 'dist'), config, fetcher = fetch, log = console.log, webp = false } = {}) {
  config ||= await readPhotoConfig();
  let cover = null;
  let bytes = null;
  try {
    cover = await currentCover(config, fetcher);
    if (cover) bytes = await downloadCover(config, cover, fetcher);
  } catch (error) {
    log(`미리보기 사진: 표지 사진을 받지 못해 기본 사진을 씁니다 (${error.message})`);
    cover = null;
    bytes = null;
  }
  const target = path.join(dist, 'assets', 'share-cover.jpg');
  if (bytes) await writeFile(target, bytes);
  else await copyFile(path.join(dist, 'assets', 'cover.jpg'), target);
  const tag = tagFor(cover);
  await writeFile(path.join(dist, 'share-cover.txt'), `${tag}\n`);
  const indexFile = path.join(dist, 'index.html');
  // 표지를 먼저 내려받고, 방문 시 공개 목록의 사진 번호와 일치할 때만 표시합니다.
  let display = 'share-cover.jpg';
  if (bytes && webp) {
    const { default: sharp } = await import('sharp');
    const image = sharp(bytes).rotate();
    const full = await image.clone().webp({ quality: 90 }).toBuffer();
    if (full.length < bytes.length) {
      display = 'share-cover.webp';
      await writeFile(path.join(dist, 'assets', display), full);
    }
    await image.resize(600, 600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 })
      .toFile(path.join(dist, 'assets/cover-sm.webp'));
    const upload = path.join(dist, 'upload.html');
    if (/^[a-z0-9-]+$/i.test(cover.id)) await writeFile(upload, (await readFile(upload, 'utf8')).replace('<!-- cover-thumbnail -->',
      `<meta name="cover-thumbnail" content="${cover.id}">`));
  }
  const preload = cover && /^[a-z0-9-]+$/i.test(cover.id)
    ? `<link rel="preload" as="image" fetchpriority="high" href="./assets/${display}?v=${tag}" data-cover-id="${cover.id}">`
    : '';
  const html = withShareImage(await readFile(indexFile, 'utf8'), tag);
  await writeFile(indexFile, html.replace(/<!-- cover-preload -->|<link [^>]*data-cover-id="[^"]+"[^>]*>/, preload || '<!-- cover-preload -->'));
  log(`미리보기 사진: ${cover ? '관리자 페이지에서 고른 표지' : '기본 표지'} (${tag})`);
  return tag;
}

export async function check({ config, fetcher = fetch, html } = {}) {
  config ||= await readPhotoConfig();
  html ||= await readFile(path.join(root, 'index.html'), 'utf8');
  let wanted = 'default';
  try { wanted = tagFor(await currentCover(config, fetcher)); } catch { return false; }
  try {
    const live = await fetcher(`${siteUrl(html)}share-cover.txt?t=${Date.now()}`, { signal: AbortSignal.timeout(20000) });
    if (!live.ok) return true;
    return (await live.text()).trim() !== wanted;
  } catch { return false; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = await readPhotoConfig();
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  const site = siteUrl(html);
  if (process.argv.includes('--check')) {
    const changed = await check({ config, html }) || await albumChanged(config, site);
    console.log(`표지 또는 공개 갤러리 변경 감지: ${changed}`);
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
  } else {
    const dist = path.join(root, 'dist');
    await prepare({ config, dist, webp: true });
    await buildAlbum({ config, site, dist, download: downloadCover });
  }
}
