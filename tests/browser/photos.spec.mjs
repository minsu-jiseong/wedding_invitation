import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const photo = await readFile(new URL('../../assets/cover.jpg', import.meta.url));
const fixture = (name = 'spring.jpg') => ({ name, mimeType: 'image/jpeg', buffer: photo });
const origin = 'https://photos.example';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };

async function mockService(page, { failFirstUpload = false, deniedAdmin = false } = {}) {
  const state = { photos: [], reservations: [], uploads: 0, anonymousSignups: 0, failed: false, errors: [] };
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.route('**/photo.config.js', route => route.fulfill({ contentType: 'text/javascript', body: `window.WEDDING_PHOTOS = { url: '${origin}', publishableKey: 'sb_publishable_test_browser_public', bucket: 'wedding-photos' };` }));
  await page.route(`${origin}/**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const body = method === 'POST' && request.headers()['content-type']?.includes('application/json') ? request.postDataJSON() : {};
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(data) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === '/auth/v1/signup') {
      state.anonymousSignups++;
      return respond({ access_token: 'guest-access', refresh_token: 'guest-refresh', expires_in: 3600, user: { id: 'guest', is_anonymous: true } });
    }
    if (url.pathname === '/auth/v1/token') return respond({ access_token: 'admin-access', refresh_token: 'admin-refresh', expires_in: 3600, user: { id: 'admin', is_anonymous: false, email: 'admin@example.com' } });
    if (url.pathname === '/auth/v1/logout') return respond({});
    if (url.pathname.endsWith('/is_wedding_admin')) return respond(!deniedAdmin);
    if (url.pathname.endsWith('/reserve_wedding_photo')) {
      state.reservations.push(body.p_id);
      let row = state.photos.find(item => item.id === body.p_id);
      if (!row) {
        row = { id: body.p_id, kind: body.p_kind, object_path: `${body.p_kind}/user/${body.p_id}.jpg`, uploader_name: body.p_name, message: body.p_message, caption: body.p_caption, category: body.p_category, completed: false, published: false, is_cover: false, sort_order: state.photos.length, created_at: new Date().toISOString(), deleted_at: null };
        state.photos.push(row);
      }
      return respond(row);
    }
    if (url.pathname.startsWith('/storage/v1/object/wedding-photos/') && method === 'POST') {
      state.uploads++;
      if (failFirstUpload && !state.failed) { state.failed = true; return respond({ message: 'temporarily unavailable' }, 503); }
      const row = state.photos.find(item => url.pathname.endsWith(item.object_path));
      if (row) row.saved = true;
      return respond({ Key: row?.object_path });
    }
    if (url.pathname.endsWith('/complete_wedding_photo')) {
      const row = state.photos.find(item => item.id === body.p_id);
      if (!row?.saved) return respond({ message: 'PHOTO_NOT_READY' }, 400);
      row.completed = true;
      return respond({ id: row.id, completed: true });
    }
    if (url.pathname.endsWith('/manage_wedding_photo')) {
      const row = state.photos.find(item => item.id === body.p_id);
      if (body.p_action === 'publish') row.published = true;
      if (body.p_action === 'hide') { row.published = false; row.is_cover = false; }
      if (body.p_action === 'cover') { state.photos.forEach(item => { item.is_cover = false; }); row.is_cover = true; row.published = true; }
      if (body.p_action === 'archive') { row.deleted_at = new Date().toISOString(); row.published = false; row.is_cover = false; }
      if (body.p_action === 'restore') { row.deleted_at = null; row.published = false; }
      if (body.p_action === 'details') { row.caption = body.p_caption; row.category = body.p_category; }
      return respond(null);
    }
    if (url.pathname === '/rest/v1/wedding_photos') {
      const isAdmin = request.headers().authorization === 'Bearer admin-access';
      const requestedKind = url.searchParams.get('kind')?.replace('eq.', '');
      const archived = url.searchParams.get('deleted_at') === 'not.is.null';
      let rows = state.photos.filter(row => row.completed && row.kind === requestedKind && Boolean(row.deleted_at) === archived);
      if (!isAdmin) rows = rows.filter(row => row.kind === 'gallery' && row.published);
      const offset = Number(url.searchParams.get('offset') || 0);
      return respond(rows.slice(offset, offset + Number(url.searchParams.get('limit') || 100)));
    }
    if (url.pathname === '/storage/v1/object/sign/wedding-photos' && method === 'POST') return respond(body.paths.map(path => ({ path, signedURL: `/object/sign/wedding-photos/${path}?token=signed`, error: null })));
    if (url.pathname.startsWith('/storage/v1/object/sign/') && method === 'GET') return route.fulfill({ contentType: 'image/jpeg', headers: cors, body: photo });
    return respond({ message: `Unexpected endpoint: ${url.pathname}` }, 500);
  });
  return state;
}

async function login(page) {
  await page.goto('admin.html');
  await page.getByLabel('이메일', { exact: true }).fill('admin@example.com');
  await page.getByLabel('비밀번호', { exact: true }).fill('example-password');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
}

test('미연결 상태는 미리보기만 제공하고 실제 저장 성공을 표시하지 않는다', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('**/photo.config.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.WEDDING_PHOTOS = { url: "", publishableKey: "" };' }));
  await page.goto('./#guest-photos');
  await page.locator('#guest-photo-files').setInputFiles(fixture());
  await expect(page.locator('#guest-photo-selection li')).toHaveCount(1);
  await expect(page.locator('#guest-photo-notice')).toContainText('준비');
  await expect(page.locator('#guest-photo-form button[type="submit"]')).toBeDisabled();
  await expect(page.locator('#guest-photo-result')).toBeHidden();
  await page.locator('#guest-photos').screenshot({ path: '.preview/guest-photos-mobile.png' });
  await page.goto('admin.html');
  await expect(page.locator('#admin-setup')).toBeVisible();
  await expect(page.locator('#admin-dashboard')).toBeHidden();
  expect(errors).toEqual([]);
});

test('하객은 선택·동의 후 여러 장을 전송하며 서버 확인 후에만 등록 완료를 본다', async ({ page }) => {
  const state = await mockService(page);
  await page.goto('./#guest-photos');
  await expect(page.locator('#guest-photo-camera')).toHaveAttribute('capture', 'environment');
  await page.locator('#guest-photo-files').setInputFiles([fixture('one.jpg'), fixture('two.jpg')]);
  expect(state.anonymousSignups).toBe(0);
  expect(state.reservations).toHaveLength(0);
  await page.getByLabel('보내시는 분').fill('친구 은지');
  await page.getByLabel('함께 전할 한마디').fill('행복한 오늘을 축하해!');
  await page.locator('#guest-consent').check();
  await page.getByRole('button', { name: '사진 2장 전하기', exact: true }).click();
  await expect(page.locator('#guest-photo-result')).toContainText('사진 2장을 소중히 받았습니다');
  expect(state.photos).toHaveLength(2);
  expect(state.photos.every(row => row.completed && !row.published && row.uploader_name === '친구 은지')).toBe(true);
  expect(state.anonymousSignups).toBe(1);
  await expect(page.locator('#guest-photo-selection .is-sent')).toHaveCount(2);
  await expect(page.locator('#gallery-grid')).toBeEmpty();
  expect(state.errors).toEqual([]);
});

test('촬영 버튼은 키보드로 열 수 있으며 지원하지 않는 파일은 선택 목록에 넣지 않는다', async ({ page }) => {
  const state = await mockService(page);
  await page.goto('./#guest-photos');
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '사진 촬영하기', exact: true }).focus();
  await page.keyboard.press('Enter');
  const chooser = await chooserPromise;
  await chooser.setFiles(fixture('camera.jpg'));
  await expect(page.locator('#guest-photo-selection li')).toHaveCount(1);
  await page.locator('#guest-photo-files').setInputFiles({ name: 'not-a-photo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(page.locator('#guest-photo-errors')).toContainText('JPG');
  await expect(page.locator('#guest-photo-selection li')).toHaveCount(1);
  await page.getByRole('button', { name: 'camera.jpg 선택 해제' }).click();
  await expect(page.locator('#guest-photo-selection li')).toHaveCount(0);
  expect(state.anonymousSignups).toBe(0);
  expect(state.errors).toEqual([]);
});

test('일부 전송 실패 후에는 실패한 사진만 같은 번호로 다시 보낸다', async ({ page }) => {
  const state = await mockService(page, { failFirstUpload: true });
  await page.goto('./#guest-photos');
  await page.locator('#guest-photo-files').setInputFiles([fixture('one.jpg'), fixture('two.jpg')]);
  await page.locator('#guest-consent').check();
  await page.getByRole('button', { name: '사진 2장 전하기', exact: true }).click();
  await expect(page.locator('#guest-photo-result')).toContainText('1장 등록 완료 · 1장은 전송되지');
  await page.getByRole('button', { name: '전송하지 못한 사진 다시 보내기' }).click();
  await expect(page.locator('#guest-photo-selection .is-sent')).toHaveCount(2);
  expect(state.photos).toHaveLength(2);
  expect(state.reservations).toHaveLength(3);
  expect(state.reservations[0]).toBe(state.reservations[2]);
  expect(state.uploads).toBe(3);
  expect(state.errors).toEqual([]);
});

test('관리자는 사진을 추가·분류·공개하고 표지로 설정할 수 있다', async ({ page }) => {
  const state = await mockService(page);
  await login(page);
  await expect(page.locator('#admin-dashboard')).toBeVisible();
  await page.locator('#admin-photo-files').setInputFiles(fixture());
  await page.locator('#admin-category').selectOption('함께한 일상');
  await page.getByLabel('사진 설명', { exact: false }).first().fill('우리의 첫 번째 봄');
  await page.getByRole('button', { name: '사진 1장 추가하기', exact: true }).click();
  await expect(page.locator('#admin-upload-result')).toContainText('사진 1장을 추가했습니다');
  await expect(page.locator('#admin-photo-grid article')).toHaveCount(1);
  expect(state.photos[0].published).toBe(false);
  expect(state.photos[0].category).toBe('함께한 일상');
  await page.getByRole('button', { name: '청첩장에 공개', exact: true }).click();
  await expect(page.locator('#admin-photo-grid')).toContainText('청첩장 공개 중');
  await page.getByRole('button', { name: '표지로 사용' }).click();
  await expect(page.locator('#admin-photo-grid')).toContainText('표지 사진');
  await page.screenshot({ path: '.preview/photo-admin-mobile.png', fullPage: true });
  expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.endsWith(':admin')))).toBe(false);
  await page.goto('./#gallery');
  await expect(page.locator('#gallery-grid img')).toHaveCount(1);
  await expect(page.locator('#gallery-filters')).toContainText('함께한 일상');
  await expect(page.locator('#cover-image')).toHaveAttribute('src', /photos.example/);
  await page.locator('#gallery-grid button').click();
  await expect(page.locator('#image-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#image-dialog')).not.toBeVisible();
  expect(state.errors).toEqual([]);
});

test('관리자가 아닌 계정은 로그인해도 관리 화면에 접근할 수 없다', async ({ page }) => {
  const state = await mockService(page, { deniedAdmin: true });
  await login(page);
  await expect(page.locator('#login-error')).toContainText('권한이 없는');
  await expect(page.locator('#admin-dashboard')).toBeHidden();
  expect(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.endsWith(':admin')))).toBe(false);
  expect(state.errors).toEqual([]);
});

test('하객 사진은 관리자만 조회하며 보관과 복원 후에도 공개하지 않는다', async ({ page }) => {
  const state = await mockService(page);
  state.photos.push({ id: 'guest-photo', kind: 'guest', object_path: 'guest/user/a.jpg', uploader_name: '<b>친구</b>', message: '오래오래 행복해!', completed: true, published: false, is_cover: false, created_at: '2027-05-01T02:00:00Z', deleted_at: null });
  await login(page);
  await page.getByRole('button', { name: '하객이 전한 사진' }).click();
  await expect(page.locator('#admin-photo-grid')).toContainText('<b>친구</b>');
  await expect(page.locator('#admin-photo-grid b')).toHaveCount(0);
  await expect(page.locator('#admin-photo-grid')).toContainText('오래오래 행복해!');
  await expect(page.getByRole('button', { name: '청첩장에 공개', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '보관함으로', exact: true }).click();
  await expect(page.locator('#admin-photo-grid article')).toHaveCount(0);
  await page.locator('#show-archived').check();
  await expect(page.locator('#admin-photo-grid article')).toHaveCount(1);
  await page.getByRole('button', { name: '사진 복원' }).click();
  await expect(page.locator('#admin-photo-grid article')).toHaveCount(0);
  expect(state.photos[0].published).toBe(false);
  await page.getByRole('button', { name: '로그아웃', exact: true }).click();
  await expect(page.locator('#admin-dashboard')).toBeHidden();
  expect(state.errors).toEqual([]);
});

test('모바일과 데스크톱에서 가로 넘침 없이 읽을 수 있다', async ({ page }) => {
  await page.route('**/photo.config.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.WEDDING_PHOTOS = { url: "", publishableKey: "" };' }));
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./#guest-photos');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.goto('admin.html');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
