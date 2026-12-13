import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const photo = await readFile(new URL('../../assets/cover.jpg', import.meta.url));
const fixture = (name = 'spring.jpg') => ({ name, mimeType: 'image/jpeg', buffer: photo });
const origin = 'https://photos.example';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };

async function mockService(page, { failFirstUpload = false, deniedAdmin = false, rsvpAvailable = false, guestbookAvailable = false, failFirstRsvp = false } = {}) {
  const state = { photos: [], reservations: [], uploads: 0, anonymousSignups: 0, failed: false, errors: [], rsvps: [], messages: [], rsvpAttempts: 0 };
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.route('https://t1.kakaocdn.net/**', route => route.fulfill({ contentType: 'text/javascript', body: 'window.daum={roughmap:{Lander:function(o){this.render=function(){var c=document.getElementById("daumRoughmapContainer"+o.timestamp);c.textContent="노블발렌티 대치 위치 지도";};}}};' }));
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
    if (url.pathname.endsWith('/wedding_rsvp_available')) return respond(rsvpAvailable);
    if (url.pathname.endsWith('/my_wedding_rsvp')) return respond(state.rsvps[0] || null);
    if (url.pathname.endsWith('/submit_wedding_rsvp')) {
      state.rsvpAttempts++;
      if (failFirstRsvp && state.rsvpAttempts === 1) return respond({ message: 'temporarily unavailable' }, 503);
      const row = { id: 'rsvp-receipt', guest_name: body.p_name, attending: body.p_attending, side: body.p_side, party_size: body.p_party_size, message: body.p_message, updated_at: new Date().toISOString() };
      state.rsvps[0] = row;
      return respond({ id: row.id, updated_at: row.updated_at });
    }
    if (url.pathname.endsWith('/list_wedding_rsvps')) {
      if (request.headers().authorization !== 'Bearer admin-access') return respond({ message: 'ADMIN_REQUIRED' }, 403);
      const rows = state.rsvps.filter(row => (body.p_attending === null || row.attending === body.p_attending) && (!body.p_side || row.side === body.p_side) && (!body.p_query || row.guest_name.includes(body.p_query)));
      return respond({ items: rows.slice(body.p_offset, body.p_offset + 25), total: rows.length, summary: { responses: state.rsvps.length, attending: state.rsvps.filter(row => row.attending).length, declined: state.rsvps.filter(row => !row.attending).length, guests: state.rsvps.reduce((total,row) => total + row.party_size, 0), groom_guests: state.rsvps.filter(row => row.side === 'groom').reduce((total,row) => total + row.party_size, 0), bride_guests: state.rsvps.filter(row => row.side === 'bride').reduce((total,row) => total + row.party_size, 0) } });
    }
    if (url.pathname.endsWith('/list_wedding_messages')) {
      const mine = request.headers().authorization === 'Bearer guest-access';
      const messages = state.messages.filter(row => !row.hidden || mine).map(row => ({ ...row, is_mine: mine }));
      return respond({ items: messages.slice(body.p_offset, body.p_offset + 5), total: messages.length, available: guestbookAvailable });
    }
    if (url.pathname.endsWith('/post_wedding_message')) {
      const existing = state.messages.find(row => row.id === body.p_id);
      if (existing) Object.assign(existing, { guest_name: body.p_name, message: body.p_message });
      else state.messages.unshift({ id: body.p_id, guest_name: body.p_name, message: body.p_message, hidden: false, created_at: new Date().toISOString() });
      return respond(body.p_id);
    }
    if (url.pathname.endsWith('/manage_wedding_message')) {
      const row = state.messages.find(row => row.id === body.p_id);
      if (body.p_action === 'delete') state.messages = state.messages.filter(entry => entry.id !== body.p_id);
      else row.hidden = body.p_action === 'hide';
      return respond(null);
    }
    if (url.pathname === '/rest/v1/wedding_guestbook') return respond(state.messages);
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
      const coverFilter = url.searchParams.get('is_cover');
      if (coverFilter) rows = rows.filter(row => row.is_cover === (coverFilter === 'eq.true'));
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

test('관리자는 사진을 추가·분류·공개하고 표지 사진을 따로 정할 수 있다', async ({ page }) => {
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
  await expect(page.locator('#admin-cover-state')).toContainText('기본 표지');
  await page.locator('#admin-cover-file').setInputFiles(fixture('cover.jpg'));
  await expect(page.locator('#admin-cover-status')).toContainText('새 표지 사진으로 바꿨습니다');
  await expect(page.locator('#admin-cover-state')).toContainText('올린 사진');
  await expect(page.locator('#admin-cover-image')).toHaveAttribute('src', /photos.example/);
  await expect(page.locator('#admin-photo-grid article')).toHaveCount(1);
  expect(state.photos.filter(photo => photo.is_cover)).toHaveLength(1);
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

test('가족 소개는 성을 포함한 이름이며 약도와 네 가지 지도 연결을 제공한다', async ({ page }) => {
  const state = await mockService(page);
  await page.goto('./#invitation');
  await expect(page.locator('#family-list strong')).toHaveText(['손민수','전지성']);
  await expect(page.locator('#family-list .relation')).toHaveText(['의 장남','의 장녀']);
  await expect(page.locator('#venue-live-map')).toHaveAttribute('aria-label','노블발렌티 대치 위치 카카오맵');
  await expect(page.locator('#venue-live-map .root_daum_roughmap')).toContainText('노블발렌티 대치 위치 지도');
  await expect(page.locator('#kakao-map')).toHaveAttribute('href','https://map.kakao.com/link/map/863978973');
  await expect(page.locator('#tmap-map')).toHaveAttribute('href',/^tmap:\/\/search/);
  await page.locator('#map-button').click();
  await expect(page.locator('#image-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(state.errors).toEqual([]);
});

test('참석 팝업은 첫 방문에 안내하며 닫은 세션에서는 다시 자동으로 열지 않는다', async ({ page }) => {
  const state = await mockService(page,{rsvpAvailable:true});
  await page.goto('./');
  await expect(page.locator('#rsvp-dialog')).toBeVisible({timeout:6000});
  await expect(page.locator('#rsvp-intro')).toBeVisible();
  await page.locator('#rsvp-dialog').screenshot({path:'.preview/rsvp-intro.png'});
  await page.getByRole('button',{name:'다음에 전할게요'}).click();
  await expect(page.locator('#rsvp-dialog')).toBeHidden();
  await page.reload();
  await expect(page.locator('#rsvp-open')).toBeEnabled();
  await page.waitForTimeout(2000);
  await expect(page.locator('#rsvp-dialog')).toBeHidden();
  expect(state.anonymousSignups).toBe(0);
  expect(state.errors).toEqual([]);
});

async function fillRsvp(page,{attending='yes',name='친구 은지',side='groom',party='3'}={}) {
  await page.locator(`#rsvp-form input[name=attending][value=${attending}]`).check();
  await page.locator(`#rsvp-form input[name=side][value=${side}]`).check();
  await page.locator('#rsvp-name').fill(name);
  if(attending==='yes') await page.locator('#rsvp-party').selectOption(party);
  await page.locator('#rsvp-message').fill('행복한 시작을 축하해요');
  await page.locator('#rsvp-form input[name=consent]').check();
}

test('참석 응답은 등록하고 같은 기기에서 수정할 수 있다', async ({ page }) => {
  const state = await mockService(page,{rsvpAvailable:true});
  await page.goto('./#rsvp');
  await page.locator('#rsvp-open').click();
  await fillRsvp(page);
  await page.locator('#rsvp-submit').click();
  await expect(page.locator('#rsvp-success')).toBeVisible();
  await expect(page.locator('#rsvp-success-detail')).toContainText('참석 3명');
  expect(state.rsvps).toHaveLength(1);
  expect(state.rsvps[0].party_size).toBe(3);
  await page.locator('#rsvp-edit').click();
  await expect(page.locator('#rsvp-name')).toHaveValue('친구 은지');
  await fillRsvp(page,{party:'2'});
  await page.locator('#rsvp-submit').click();
  await expect(page.locator('#rsvp-success-detail')).toContainText('참석 2명');
  expect(state.rsvps).toHaveLength(1);
  expect(state.anonymousSignups).toBe(1);
  expect(state.errors).toEqual([]);
});

test('참석 응답 전송 실패 시 입력을 유지하며 불참 응답의 인원은 0명이다', async ({ page }) => {
  const state = await mockService(page,{rsvpAvailable:true,failFirstRsvp:true});
  await page.goto('./#rsvp');
  await page.locator('#rsvp-open').click();
  await fillRsvp(page,{attending:'no'});
  await expect(page.locator('#rsvp-party-group')).toBeHidden();
  await page.locator('#rsvp-submit').click();
  await expect(page.locator('#rsvp-error')).toContainText('전달되지 않았어요');
  await expect(page.locator('#rsvp-name')).toHaveValue('친구 은지');
  expect(state.rsvps).toHaveLength(0);
  await page.locator('#rsvp-submit').click();
  await expect(page.locator('#rsvp-success')).toBeVisible();
  expect(state.rsvps[0].party_size).toBe(0);
  expect(state.errors).toEqual([]);
});

test('관리자는 참석 통계와 동행 인원을 확인하고 응답을 검색할 수 있다', async ({ page }) => {
  const state = await mockService(page);
  state.rsvps.push({id:'one',guest_name:'참석 손님',attending:true,side:'groom',party_size:3,message:'곧 만나요',updated_at:new Date().toISOString()},{id:'two',guest_name:'불참 손님',attending:false,side:'bride',party_size:0,message:'축하합니다',updated_at:new Date().toISOString()});
  await login(page);
  await page.getByRole('button',{name:'참석 응답',exact:true}).click();
  await expect(page.locator('#rsvp-stat-responses')).toHaveText('2');
  await expect(page.locator('#rsvp-stat-guests')).toHaveText('3');
  await expect(page.locator('#rsvp-admin-list article')).toHaveCount(2);
  await page.locator('#rsvp-filter-attendance').selectOption('no');
  await expect(page.locator('#rsvp-admin-list article')).toHaveCount(1);
  await expect(page.locator('#rsvp-admin-list')).toContainText('불참 손님');
  await page.locator('#rsvp-filter-name').fill('없는 손님');
  await expect(page.locator('#rsvp-admin-list article')).toHaveCount(0);
  await page.locator('#admin-rsvp').screenshot({path:'.preview/rsvp-admin.png'});
  expect(state.errors).toEqual([]);
});

test('공개 방명록은 글을 남기고 수정하며 관리자에서 비공개로 보관한다', async ({ page }) => {
  const state = await mockService(page,{guestbookAvailable:true});
  await page.goto('./#guestbook');
  await expect(page.locator('#guestbook-submit')).toBeEnabled();
  await page.locator('#guestbook-name').fill('축하하는 친구');
  await page.locator('#guestbook-message').fill('<b>행복한 결혼을 축하해!</b>');
  await page.locator('#guestbook-form input[name=consent]').check();
  await page.locator('#guestbook-submit').click();
  await expect(page.locator('#guestbook-list')).toContainText('<b>행복한 결혼을 축하해!</b>');
  await expect(page.locator('#guestbook-list b')).toHaveCount(0);
  await page.locator('#guestbook-list').getByRole('button',{name:'수정',exact:true}).click();
  await page.locator('#guestbook-message').fill('수정한 축하 글');
  await page.locator('#guestbook-form input[name=consent]').check();
  await page.locator('#guestbook-submit').click();
  await expect(page.locator('#guestbook-list')).toContainText('수정한 축하 글');
  expect(state.messages).toHaveLength(1);
  await login(page);
  await page.getByRole('button',{name:'방명록',exact:true}).click();
  await expect(page.locator('#guestbook-admin-list')).toContainText('수정한 축하 글');
  await page.getByRole('button',{name:'비공개로 보관',exact:true}).click();
  await expect(page.locator('#guestbook-admin-list')).toContainText('비공개');
  expect(state.messages[0].hidden).toBe(true);
  expect(state.errors).toEqual([]);
});

test('스크롤하면 문단이 드러나고 동작 줄이기를 켜면 숨겨진 내용을 즉시 표시한다', async ({ page }) => {
  const state = await mockService(page);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('./');
  await expect(page.locator('#invitation-copy p.motion-pending')).toHaveCount(3);
  await page.mouse.wheel(0,300);
  await expect.poll(async()=>page.locator('.cover').evaluate(el=>parseFloat(el.style.getPropertyValue('--cover-shift')))).toBeGreaterThan(0);
  await page.locator('#invitation-copy p').first().scrollIntoViewIfNeeded();
  await expect(page.locator('#invitation-copy p').first()).not.toHaveClass(/motion-pending/);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('.motion-pending')).toHaveCount(0);
  await expect(page.locator('.cover-image')).toHaveCSS('transform','none');
  expect(state.errors).toEqual([]);
});
