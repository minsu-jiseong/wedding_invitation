import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
// Only the generated output folder inside this project may be cleared.
if (path.dirname(output) !== path.resolve(root) || path.basename(output) !== 'dist') throw new Error('Invalid output directory');
await mkdir(output, { recursive: true });
for (const entry of await readdir(output)) await rm(path.join(output, entry), { recursive: true, force: true });
const files = ['index.html', 'admin.html', 'upload.html', 'styles.css', 'photos.css', 'invitation.css', 'app.js', 'motion.js', 'rsvp.js', 'rsvp-admin.js', 'guestbook.js', 'guestbook-admin.js', 'accounts-admin.js', 'wedding-utils.js', 'wedding.config.js', 'photo.config.js', 'photo-api.js', 'photo-upload.js', 'photo-zip.js', 'guest-photos.js', 'upload.js', 'photo-admin.js', 'assets', '.nojekyll'];
for (const file of files) await cp(path.join(root, file), path.join(output, file), { recursive: true });

// 새로 배포하면 휴대폰 브라우저(카카오톡 포함)가 예전 스크립트를 쓰지 않도록, 파일 내용으로 만든 버전을 주소 뒤에 붙입니다.
const versioned = files.filter(file => /\.(js|css)$/.test(file));
const hash = createHash('sha256');
for (const file of [...versioned, 'assets/cover-lettering.svg', 'assets/music.mp3']) hash.update(await readFile(path.join(root, file)));
const version = hash.digest('hex').slice(0, 10);
const names = versioned.map(file => file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const reference = new RegExp(`(["'])\\./(${names})\\1`, 'g');
for (const file of ['index.html', 'admin.html', 'upload.html', ...versioned.filter(name => name.endsWith('.js'))]) {
  const target = path.join(output, file);
  const text = await readFile(target, 'utf8');
  await writeFile(target, text.replace(reference, (_, quote, name) => `${quote}./${name}?v=${version}${quote}`));
}
// 표지 글씨와 배경음악도 바뀌면 바로 새 파일을 받도록, 파일마다 내용으로 만든 버전을 붙입니다.
for (const asset of ['assets/cover-lettering.svg', 'assets/music.mp3']) {
  const assetVersion = createHash('sha256').update(await readFile(path.join(root, asset))).digest('hex').slice(0, 10);
  const assetReference = new RegExp(`(["'])\\./${asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`, 'g');
  for (const file of ['index.html', 'app.js', 'wedding.config.js']) {
    const target = path.join(output, file);
    const text = await readFile(target, 'utf8');
    await writeFile(target, text.replace(assetReference, (_, quote) => `${quote}./${asset}?v=${assetVersion}${quote}`));
  }
}
console.log(`청첩장 빌드 완료: dist/ (GitHub Pages 경로 지원, 버전 ${version})`);
