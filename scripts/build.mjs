import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
// Only the generated output folder inside this project may be cleared.
if (path.dirname(output) !== path.resolve(root) || path.basename(output) !== 'dist') throw new Error('Invalid output directory');
await mkdir(output, { recursive: true });
for (const entry of await readdir(output)) await rm(path.join(output, entry), { recursive: true, force: true });
const files = ['index.html', 'admin.html', 'styles.css', 'photos.css', 'invitation.css', 'app.js', 'motion.js', 'rsvp.js', 'rsvp-admin.js', 'guestbook.js', 'guestbook-admin.js', 'wedding-utils.js', 'wedding.config.js', 'photo.config.js', 'photo-api.js', 'photo-upload.js', 'guest-photos.js', 'photo-admin.js', 'assets', '.nojekyll'];
for (const file of files) await cp(path.join(root, file), path.join(output, file), { recursive: true });
console.log('청첩장 빌드 완료: dist/ (GitHub Pages 경로 지원)');
