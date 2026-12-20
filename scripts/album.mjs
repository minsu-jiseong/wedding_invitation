// Only published gallery photos may have display copies in the Pages artifact.
// Originals, owner paths, tokens, guest uploads and captions stay out of it.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const VERSION = 'v1';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const limit = 200;

export async function publishedAlbum(config, fetcher = fetch) {
  if (!config?.url || !config?.publishableKey) return [];
  const query = new URLSearchParams({
    select: 'id,kind,is_cover,published,completed,deleted_at', kind: 'eq.gallery',
    is_cover: 'eq.false', published: 'eq.true', completed: 'eq.true', deleted_at: 'is.null',
    order: 'id.asc', limit: String(limit)
  });
  const response = await fetcher(`${config.url.replace(/\/$/, '')}/rest/v1/wedding_photos?${query}`, {
    headers: { apikey: config.publishableKey }, signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Gallery lookup failed');
  return (await response.json()).filter(row => row.kind === 'gallery' && row.is_cover === false &&
    row.published === true && row.completed === true && row.deleted_at === null && uuid.test(row.id))
    .map(row => row.id).sort();
}

function revision(ids) {
  return createHash('sha256').update([VERSION, ...ids].join(',')).digest('hex');
}

export async function albumChanged(config, site, fetcher = fetch) {
  const ids = await publishedAlbum(config, fetcher);
  const live = await fetcher(`${site}album.txt?t=${Date.now()}`, { signal: AbortSignal.timeout(15000) });
  return !live.ok || (await live.text()).trim() !== revision(ids);
}

// Each original is immutable. Reuse previously encoded files when deploying unrelated changes.
async function existingCopies(site, id, fetcher) {
  const read = async suffix => {
    const response = await fetcher(`${site}assets/album/${VERSION}/${id}${suffix}.webp`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Missing copy');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 1500000 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('Invalid copy');
    return bytes;
  };
  const full = await read('');
  return [full, await read('-sm')];
}

export async function encodeCopies(bytes) {
  // Scheduled checks run before npm ci and do not need the image encoder.
  const { default: sharp } = await import('sharp');
  const source = sharp(bytes, { limitInputPixels: 30000000 }).rotate();
  const encode = (edge, quality) => source.clone()
    .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality }).toBuffer();
  return [await encode(1920, 84), await encode(480, 78)];
}

export async function buildAlbum({ config, site, dist, download, fetcher = fetch }) {
  const ids = await publishedAlbum(config, fetcher);
  const folder = path.join(dist, 'assets', 'album', VERSION);
  await mkdir(folder, { recursive: true });
  const output = [];
  let downloaded = 0;
  let reused = 0;
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        let files;
        try {
          files = await existingCopies(site, id, fetcher);
          reused++;
        } catch {
          // Recheck publication immediately before requesting a short-lived download URL.
          const query = new URLSearchParams({
            select: 'object_path', id: 'eq.' + id, kind: 'eq.gallery', is_cover: 'eq.false',
            published: 'eq.true', completed: 'eq.true', deleted_at: 'is.null', limit: '1'
          });
          const response = await fetcher(`${config.url.replace(/\/$/, '')}/rest/v1/wedding_photos?${query}`, {
            headers: { apikey: config.publishableKey }, signal: AbortSignal.timeout(15000)
          });
          if (!response.ok) continue;
          const [row] = await response.json();
          const parts = row?.object_path?.split('/') || [];
          if (parts.length !== 3 || parts[0] !== 'gallery' || !uuid.test(parts[1]) || parts[2] !== id + '.jpg') continue;
          const source = await download(config, row, fetcher);
          downloaded += source.length;
          files = await encodeCopies(source);
        }
        await writeFile(path.join(folder, id + '.webp'), files[0]);
        await writeFile(path.join(folder, id + '-sm.webp'), files[1]);
        output.push(id);
      } catch { /* Missing copies use the live signed URL until the next scheduled build. */ }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  output.sort();
  const prefixes = output.map(id => id.slice(0, 13)).join(' ');
  for (const file of ['index.html', 'upload.html']) {
    const target = path.join(dist, file);
    const html = await readFile(target, 'utf8');
    await writeFile(target, html.replace('<!-- gallery-cache -->',
      `<meta name="gallery-cache" data-version="${VERSION}" content="${prefixes}">`));
  }
  await writeFile(path.join(dist, 'album.txt'), revision(output));
  console.log(`공개 갤러리 ${output.length}/${ids.length}장, 재사용 ${reused}장, 원본 전송 ${downloaded} bytes`);
  return output;
}
