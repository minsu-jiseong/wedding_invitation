import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhotoServiceConfigured, MAX_PHOTO_BYTES, PhotoApi, thumbnailPath, validatePhoto } from '../photo-api.js';

const config = { url: 'https://example.supabase.co', publishableKey: 'sb_publishable_example_public_key', bucket: 'wedding-photos' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const session = { access_token: 'guest-access', refresh_token: 'guest-refresh', expires_at: Date.now() / 1000 + 3600, user: { id: 'guest', is_anonymous: true } };

test('공개용 키만 허용하며 비공개 키와 잘못된 URL은 사용하지 않는다', () => {
  assert.equal(isPhotoServiceConfigured(config), true);
  assert.equal(isPhotoServiceConfigured({ ...config, publishableKey: 'sb_secret_private_key' }), false);
  const token = role => `header.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`;
  assert.equal(isPhotoServiceConfigured({ ...config, publishableKey: token('anon') }), true);
  assert.equal(isPhotoServiceConfigured({ ...config, publishableKey: token('service_role') }), false);
  assert.equal(isPhotoServiceConfigured({ ...config, url: 'http://example.supabase.co' }), false);
  assert.equal(isPhotoServiceConfigured({ ...config, url: 'https://user:password@example.supabase.co' }), false);
  assert.equal(isPhotoServiceConfigured({}), false);
});

test('지원하지 않는 사진 형식과 큰 파일을 전송 전에 거른다', () => {
  assert.equal(validatePhoto({ name: 'photo.jpg', type: 'image/jpeg', size: 1000 }), '');
  assert.equal(validatePhoto({ name: 'photo.PNG', type: '', size: 1000 }), '');
  assert.ok(validatePhoto({ name: 'photo.heic', type: 'image/heic', size: 1000 }).includes('JPG'));
  assert.ok(validatePhoto({ name: 'photo.svg', type: 'image/svg+xml', size: 1000 }));
  assert.ok(validatePhoto({ name: 'photo.jpg', type: 'image/jpeg', size: MAX_PHOTO_BYTES + 1 }));
  assert.ok(validatePhoto({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }));
});

test('연결 전에는 외부 요청과 가짜 업로드 성공을 만들지 않는다', async () => {
  let called = false;
  const api = new PhotoApi({}, { fetcher: async () => { called = true; return json({}); } });
  assert.deepEqual(await api.publicPhotos(), []);
  await assert.rejects(api.uploadPhoto(new Blob(['photo'], { type: 'image/jpeg' }), { id: '1', kind: 'guest' }), /연결/);
  assert.equal(called, false);
});

test('업로드 응답이 끊겨도 서버 완료 확인이 되면 성공하고 사진을 다시 생성하지 않는다', async () => {
  const calls = [];
  const api = new PhotoApi(config, { fetcher: async (url, options) => {
    calls.push({ url, options });
    if (url.includes('reserve_wedding_photo')) return json({ object_path: 'guest/user/photo.jpg', completed: false });
    if (url.includes('/storage/')) throw new TypeError('Response lost');
    if (url.includes('complete_wedding_photo')) return json({ id: 'photo', completed: true });
    throw new Error(`Unexpected endpoint: ${url}`);
  } });
  api.saveSession(session);
  const result = await api.uploadPhoto(new Blob(['photo'], { type: 'image/jpeg' }), { id: 'photo', kind: 'guest', name: '하객' });
  assert.equal(result.completed, true);
  assert.equal(calls.filter(call => call.url.includes('reserve_wedding_photo')).length, 1);
  const upload = calls.find(call => call.url.includes('/storage/'));
  assert.equal(upload.options.headers['x-upsert'], 'false');
  assert.equal(upload.options.headers.Authorization, 'Bearer guest-access');
});

test('파일이 저장되지 않았다면 업로드 성공으로 표시하지 않는다', async () => {
  const api = new PhotoApi(config, { fetcher: async url => {
    if (url.includes('reserve_wedding_photo')) return json({ object_path: 'guest/user/photo.jpg', completed: false });
    if (url.includes('/storage/')) return json({ error: 'unavailable' }, 503);
    return json({ message: 'PHOTO_NOT_READY' }, 400);
  } });
  api.saveSession(session);
  await assert.rejects(api.uploadPhoto(new Blob(['photo'], { type: 'image/jpeg' }), { id: 'photo', kind: 'guest' }));
});

test('이미 등록된 사진 재시도 시 바이너리를 다시 올리지 않는다', async () => {
  let uploads = 0;
  const api = new PhotoApi(config, { fetcher: async url => {
    if (url.includes('reserve_wedding_photo')) return json({ object_path: 'guest/user/photo.jpg', completed: true });
    if (url.includes('/storage/')) uploads++;
    return json({ completed: true });
  } });
  api.saveSession(session);
  await api.uploadPhoto(new Blob(['photo'], { type: 'image/jpeg' }), { id: 'photo', kind: 'guest' });
  assert.equal(uploads, 0);
});

test('공개 갤러리는 익명 계정을 만들지 않으며 관리자 토큰도 전송하지 않는다', async () => {
  const calls = [];
  const api = new PhotoApi(config, { fetcher: async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/rest/')) return json([{ id: 'public', object_path: 'gallery/admin/a.jpg', caption: '봄날' }]);
    return json([{ path: 'gallery/admin/a.jpg', signedURL: '/object/sign/wedding-photos/gallery/admin/a.jpg?token=public' }]);
  } });
  api.saveSession(session);
  const result = await api.publicPhotos();
  assert.equal(result[0].src, `${config.url}/storage/v1/object/sign/wedding-photos/gallery/admin/a.jpg?token=public`);
  assert.equal(result[0].thumb, '');
  assert.ok(calls.every(call => !call.url.includes('/auth/')));
  assert.ok(calls.every(call => !call.options.headers.Authorization));
  assert.ok(calls[0].url.includes('published=eq.true'));
});

test('세션 갱신 실패가 일시적 연결 문제이면 새 익명 계정을 만들지 않는다', async () => {
  const calls = [];
  const api = new PhotoApi(config, { fetcher: async url => { calls.push(url); throw new TypeError('Network error'); } });
  api.saveSession({ ...session, expires_at: 1 });
  await assert.rejects(api.token());
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('refresh_token'));
  assert.equal(api.session.refresh_token, 'guest-refresh');
});

test('관리자 권한이 없는 계정은 세션을 지우고 관리 화면 접근을 거절한다', async () => {
  const api = new PhotoApi(config, { role: 'admin', fetcher: async url => {
    if (url.includes('grant_type=password')) return json({ ...session, user: { id: 'other', is_anonymous: false } });
    if (url.includes('is_wedding_admin')) return json(false);
    return json({});
  } });
  await assert.rejects(api.signIn('other@example.com', 'password'), /권한/);
  assert.equal(api.session, null);
});

test('작은 사진은 원본 옆 경로에 두고, 있으면 주소를 함께 받으며 없으면 빈 값으로 둔다', async () => {
  assert.equal(thumbnailPath('gallery/admin/a.jpg'), 'gallery/admin/a.thumb.jpg');
  let signedPaths = [];
  const api = new PhotoApi(config, { fetcher: async (url, options) => {
    if (url.includes('/rest/')) return json([{ id: 'a', object_path: 'gallery/admin/a.jpg' }, { id: 'b', object_path: 'gallery/admin/b.jpg' }]);
    signedPaths = JSON.parse(options.body).paths;
    return json(signedPaths.map(path => path === 'gallery/admin/b.thumb.jpg'
      ? { path, signedURL: null, error: 'Either the object does not exist or you do not have access to it' }
      : { path, signedURL: `/object/sign/wedding-photos/${path}?token=t`, error: null }));
  } });
  const [a, b] = await api.publicPhotos();
  assert.deepEqual(signedPaths, ['gallery/admin/a.jpg', 'gallery/admin/a.thumb.jpg', 'gallery/admin/b.jpg', 'gallery/admin/b.thumb.jpg']);
  assert.ok(a.thumb.endsWith('a.thumb.jpg?token=t'));
  assert.ok(a.src.endsWith('a.jpg?token=t'));
  assert.equal(b.thumb, '');
  assert.ok(b.src);
});

test('작은 사진은 원본 다음에 올리고, 실패해도 사진 등록은 마친다', async () => {
  const calls = [];
  const api = new PhotoApi(config, { fetcher: async url => {
    calls.push(url);
    if (url.includes('reserve_wedding_photo')) return json({ object_path: 'guest/user/photo.jpg', completed: false });
    if (url.endsWith('photo.thumb.jpg')) return json({ message: 'new row violates row-level security policy' }, 400);
    if (url.includes('/storage/')) return json({ Key: 'ok' });
    if (url.includes('complete_wedding_photo')) return json({ id: 'photo', completed: true });
    throw new Error(`Unexpected endpoint: ${url}`);
  } });
  api.saveSession(session);
  const result = await api.uploadPhoto(new Blob(['photo'], { type: 'image/jpeg' }), { id: 'photo', kind: 'guest' }, () => {}, new Blob(['thumb'], { type: 'image/jpeg' }));
  assert.equal(result.completed, true);
  const storage = calls.filter(url => url.includes('/storage/'));
  assert.deepEqual(storage.map(url => url.split('/').pop()), ['photo.jpg', 'photo.thumb.jpg']);
  assert.ok(calls.at(-1).includes('complete_wedding_photo'));
});

test('관리자 도구는 작은 사진이 없는 사진만 고른다', async () => {
  const admin = new PhotoApi(config, { role: 'admin', fetcher: async (url, options) => {
    if (url.includes('/rest/')) return json([{ id: 'a', kind: 'gallery', object_path: 'gallery/admin/a.jpg' }, { id: 'b', kind: 'guest', object_path: 'guest/g/b.jpg' }]);
    return json(JSON.parse(options.body).paths.map(path => path === 'gallery/admin/a.thumb.jpg'
      ? { path, signedURL: `/object/sign/wedding-photos/${path}?token=t`, error: null }
      : path.endsWith('.thumb.jpg') ? { path, signedURL: null, error: 'not found' } : { path, signedURL: `/object/sign/wedding-photos/${path}?token=t`, error: null }));
  } });
  admin.saveSession({ ...session, access_token: 'admin-access' });
  const { total, missing } = await admin.photosMissingThumbnail();
  assert.equal(total, 2);
  assert.deepEqual(missing.map(photo => photo.id), ['b']);
});

test('방문자 사진 주소는 7일짜리로 기억해 다시 쓰고, 비공개된 사진과 만료가 가까운 주소는 다시 받지 않는다', async () => {
  const memory = new Map();
  const urlCache = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
  let rows = [{ id: 'a', object_path: 'gallery/admin/a.jpg' }, { id: 'b', object_path: 'gallery/admin/b.jpg' }];
  let clock = Date.UTC(2026, 11, 13);
  const signRequests = [];
  let token = 1;
  const api = new PhotoApi(config, { urlCache, now: () => clock, fetcher: async (url, options) => {
    if (url.includes('/rest/')) return json(rows);
    const body = JSON.parse(options.body);
    signRequests.push(body);
    return json(body.paths.map(path => path.endsWith('.thumb.jpg') && path.includes('/b.')
      ? { path, signedURL: null, error: 'not found' }
      : { path, signedURL: `/object/sign/wedding-photos/${path}?token=${token}`, error: null }));
  } });
  const first = await api.publicPhotos();
  assert.equal(signRequests[0].expiresIn, 7 * 24 * 3600);
  assert.equal(first[1].thumb, '');
  token = 2;
  clock += 3 * 24 * 3600 * 1000;
  const second = await api.publicPhotos();
  // 같은 주소를 그대로 쓰고, 아직 없는 작은 사진만 다시 확인합니다.
  assert.equal(second[0].src, first[0].src);
  assert.equal(second[0].thumb, first[0].thumb);
  assert.deepEqual(signRequests[1].paths, ['gallery/admin/b.thumb.jpg']);
  rows = [rows[0]];
  const third = await api.publicPhotos();
  assert.deepEqual(third.map(photo => photo.id), ['a']);
  assert.ok(!memory.get(api.urlCacheKey).includes('/b.jpg'));
  clock += 3.5 * 24 * 3600 * 1000;
  const fourth = await api.publicPhotos();
  assert.ok(fourth[0].src.endsWith('token=2'));
  assert.notEqual(fourth[0].src, first[0].src);
});

test('사진은 1년 동안 브라우저에 보관하도록 올린다', async () => {
  const headers = [];
  const api = new PhotoApi(config, { fetcher: async (url, options) => {
    if (url.includes('reserve_wedding_photo')) return json({ object_path: 'guest/user/photo.jpg', completed: false });
    if (url.includes('/storage/')) { headers.push(options.headers['cache-control']); return json({ Key: 'ok' }); }
    return json({ id: 'photo', completed: true });
  } });
  api.saveSession(session);
  await api.uploadPhoto(new Blob(['photo'], { type: 'image/jpeg' }), { id: 'photo', kind: 'guest' }, () => {}, new Blob(['thumb'], { type: 'image/jpeg' }));
  assert.deepEqual(headers, ['max-age=31536000', 'max-age=31536000']);
});
