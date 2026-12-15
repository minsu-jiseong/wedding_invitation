import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT || 4173);
const prefix = '/wedding_invitation';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ics': 'text/calendar; charset=utf-8' };
const publicFiles = new Set(['index.html', 'admin.html', 'upload.html', 'styles.css', 'photos.css', 'invitation.css', 'app.js', 'motion.js', 'rsvp.js', 'rsvp-admin.js', 'guestbook.js', 'guestbook-admin.js', 'wedding-utils.js', 'wedding.config.js', 'photo.config.js', 'photo-api.js', 'photo-upload.js', 'guest-photos.js', 'upload.js', 'photo-admin.js']);

http.createServer(async (request, response) => {
  try {
    if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return; }
    let urlPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (urlPath === prefix) { response.writeHead(302, { Location: `${prefix}/` }); response.end(); return; }
    if (urlPath.startsWith(`${prefix}/`)) urlPath = urlPath.slice(prefix.length);
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const relative = urlPath.replace(/^\/+/, '');
    const file = path.resolve(root, relative);
    const insideRoot = !path.relative(root, file).startsWith('..') && !path.isAbsolute(path.relative(root, file));
    const resolvedRelative = path.relative(root, file).split(path.sep).join('/');
    const allowed = publicFiles.has(resolvedRelative) || (resolvedRelative.startsWith('assets/') && !resolvedRelative.split('/').some(part => part.startsWith('.')));
    if (!insideRoot || !allowed || !(await stat(file)).isFile()) { response.writeHead(404); response.end('Not found'); return; }
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch { response.writeHead(404); response.end('Not found'); }
}).listen(port, '127.0.0.1', () => {
  console.log(`청첩장 미리보기: http://localhost:${port}`);
  console.log(`GitHub Pages 경로 확인: http://localhost:${port}${prefix}/`);
});
