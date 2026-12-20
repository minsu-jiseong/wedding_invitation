// 고르는 사진(원본) 한도입니다. 큰 사진도 브라우저에서 긴 변 2400px JPEG로 줄인 뒤 올리므로, 실제로 올라가는 파일은 MAX_UPLOAD_BYTES 이하입니다.
export const MAX_PHOTO_BYTES = 100 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
export const MAX_BATCH = 10;
// 방문자 화면의 사진 주소는 7일짜리로 받아 기기에 기억해 두고, 하루 이상 남아 있으면 그대로 다시 씁니다.
// 주소가 같아야 브라우저가 이미 받은 사진을 다시 내려받지 않습니다.
export const PUBLIC_URL_SECONDS = 7 * 24 * 3600;
export const PUBLIC_URL_REFRESH_SECONDS = 24 * 3600;
// 사진 경로는 사진마다 하나뿐이고 덮어쓰지 않으므로 오래 보관해도 됩니다(1년).
export const PHOTO_CACHE_CONTROL = 'max-age=31536000';
export const PHOTO_CATEGORIES = ['웨딩 사진', '함께한 일상', '소중한 순간'];

// 갤러리 칸에 쓰는 작은 사진은 원본 옆에 같은 이름 + .thumb.jpg로 둡니다 (예: gallery/사용자/번호.thumb.jpg).
export function thumbnailPath(objectPath) {
  return String(objectPath || '').replace(/\.jpg$/, '.thumb.jpg');
}

export function isPhotoServiceConfigured(config) {
  if (!config?.url || !config?.publishableKey) return false;
  try {
    const url = new URL(config.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) return false;
    if (config.publishableKey.startsWith('sb_publishable_')) return config.publishableKey.length > 20;
    const payload = JSON.parse(atob(config.publishableKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.role === 'anon';
  } catch { return false; }
}

export function validatePhoto(file) {
  if (!file || file.size <= 0) return '내용이 없는 파일은 등록할 수 없어요.';
  if (file.size > MAX_PHOTO_BYTES) return '사진 한 장은 100MB 이하로 골라 주세요.';
  const supported = ['image/jpeg', 'image/png', 'image/webp'];
  if (!supported.includes(file.type) && !(file.type === '' && /\.(jpe?g|png|webp)$/i.test(file.name))) {
    return 'JPG, PNG, WebP 사진을 골라 주세요. HEIC 사진은 JPG로 변환해 주세요.';
  }
  return '';
}

export class PhotoApiError extends Error {
  constructor(message, status = 0, code = '') { super(message); this.name = 'PhotoApiError'; this.status = status; this.code = code; }
}

function friendlyError(data, status) {
  const detail = `${data?.message || ''} ${data?.msg || ''} ${data?.error_description || ''} ${data?.error || ''}`;
  const messages = {
    GUESTBOOK_COOLDOWN: '새 글은 30초 뒤에 작성해 주세요.',
    GUESTBOOK_LIMIT: '작성 가능한 축하 글 수를 모두 사용했습니다.',
    GUESTBOOK_CLOSED: '축하 글 접수가 마감되었습니다.',
    INVALID_GUESTBOOK: '성함과 축하 글을 확인해 주세요.',
    GUESTBOOK_LOGIN_REQUIRED: '축하 글 전송 연결을 확인해 주세요.',
    RSVP_CLOSED: '참석 응답 기간이 마감되었습니다.',
    INVALID_RSVP: '참석 응답 내용을 확인해 주세요.',
    RSVP_LOGIN_REQUIRED: '참석 응답 연결을 다시 확인해 주세요.',
    UPLOADS_CLOSED: '현재 사진을 받는 기간이 아니에요.',
    PHOTO_LIMIT: '이 기기에서 등록할 수 있는 사진 수를 모두 사용했어요.',
    WEDDING_FULL: '지금은 더 받을 수 없어요. 신랑·신부에게 알려 주세요.',
    INVALID_ACCOUNT: '은행 이름과 계좌번호를 확인해 주세요. 계좌번호에는 숫자와 하이픈만 쓸 수 있어요.',
    admin_wedding_accounts: '계좌 설정이 아직 연결되지 않았어요. Supabase SQL Editor에서 supabase/accounts.sql을 한 번 실행해 주세요.',
    save_wedding_accounts: '계좌 설정이 아직 연결되지 않았어요. Supabase SQL Editor에서 supabase/accounts.sql을 한 번 실행해 주세요.',
    ADMIN_REQUIRED: '사진을 관리할 권한이 없는 계정입니다.',
    PHOTO_NOT_READY: '사진 전송이 완료되지 않았어요. 다시 시도해 주세요.',
    PHOTO_NOT_FOUND: '사진을 찾을 수 없어요. 목록을 새로고침해 주세요.',
    PHOTO_UNAVAILABLE: '이미 사용 중인 사진 번호입니다. 사진을 다시 선택해 주세요.',
    INVALID_PHOTO: '사진 정보가 올바르지 않아요. 사진을 다시 선택해 주세요.',
    ARCHIVE_FIRST: '청첩장에 쓰는 사진은 먼저 보관함으로 옮긴 뒤 완전 삭제할 수 있어요.',
    PHOTO_FILES_REMAIN: '사진 파일을 지우지 못했어요. Supabase SQL Editor에서 supabase/photo-delete.sql을 한 번 실행했는지 확인해 주세요.',
    delete_wedding_photos: '완전 삭제 준비가 아직 안 됐어요. Supabase SQL Editor에서 supabase/photo-delete.sql을 한 번 실행해 주세요.'
  };
  for (const [code, message] of Object.entries(messages)) if (detail.includes(code)) return new PhotoApiError(message, status, code);
  if (status === 429 && data?.error_code === 'over_request_rate_limit') return new PhotoApiError('같은 네트워크에서 요청이 많아요. 잠시 후 다시 시도해 주세요.', status);
  if (status === 429) return new PhotoApiError('잠시 요청이 많아요. 조금 뒤에 다시 시도해 주세요.', status);
  if (status === 401) return new PhotoApiError('로그인 정보가 만료되었거나 올바르지 않습니다. 다시 로그인해 주세요.', status);
  if (status === 403) return new PhotoApiError('사진에 접근할 수 없어요. 관리자에게 문의해 주세요.', status);
  if (status === 413) return new PhotoApiError('사진 용량이 커서 전송하지 못했어요. 다른 사진을 골라 주세요.', status);
  if (/invalid_credentials/i.test(data?.error_code || data?.code || '') || /invalid login/i.test(detail)) return new PhotoApiError('이메일과 비밀번호를 확인해 주세요.', status);
  return new PhotoApiError('사진을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.', status, data?.code || data?.error_code || '');
}

export class PhotoApi {
  constructor(config, { role = 'guest', fetcher = globalThis.fetch.bind(globalThis), storage, urlCache, now = () => Date.now() } = {}) {
    this.config = config || {};
    this.role = role;
    this.fetcher = fetcher;
    this.base = (config?.url || '').replace(/\/$/, '');
    this.bucket = config?.bucket || 'wedding-photos';
    this.storage = storage;
    this.urlCache = urlCache;
    this.now = now;
    this.urlCacheKey = `wedding-photos:${this.base}:public-urls`;
    this.sessionKey = `wedding-photos:${this.base}:${role}`;
    this.session = null;
    this.refreshing = null;
    try { this.session = JSON.parse(this.storage?.getItem(this.sessionKey) || 'null'); } catch { /* Storage may be disabled. */ }
  }

  get configured() { return isPhotoServiceConfigured(this.config); }

  saveSession(session) {
    this.session = session ? { ...session, expires_at: session.expires_at || Math.floor(Date.now() / 1000) + (session.expires_in || 3600) } : null;
    try {
      if (session) this.storage?.setItem(this.sessionKey, JSON.stringify(this.session));
      else this.storage?.removeItem(this.sessionKey);
    } catch { /* Continue with an in-memory session. */ }
    return this.session;
  }

  async request(endpoint, { method = 'GET', body, token, headers = {}, raw = false } = {}) {
    if (!this.configured) throw new PhotoApiError('사진 저장 공간이 아직 연결되지 않았습니다.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const requestHeaders = { apikey: this.config.publishableKey, ...headers };
      if (token) requestHeaders.Authorization = `Bearer ${token}`;
      if (body !== undefined && !raw) requestHeaders['Content-Type'] = 'application/json';
      const response = await this.fetcher(`${this.base}${endpoint}`, {
        method, headers: requestHeaders, body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
        signal: controller.signal, credentials: 'omit', cache: 'no-store'
      });
      const text = await response.text();
      let data;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      if (!response.ok) throw friendlyError(data, response.status);
      return data;
    } catch (error) {
      if (error instanceof PhotoApiError) throw error;
      throw new PhotoApiError('연결이 원활하지 않아요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
    } finally { clearTimeout(timer); }
  }

  async token() {
    if (this.session?.access_token && this.session.expires_at > Date.now() / 1000 + 60) return this.session.access_token;
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      if (this.session?.refresh_token) {
        try {
          const refreshed = await this.request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: this.session.refresh_token } });
          return this.saveSession(refreshed).access_token;
        } catch (error) {
          // A temporary network failure must not create another anonymous account.
          if (![400, 401, 403].includes(error.status)) throw error;
          this.saveSession(null);
        }
      }
      if (this.role === 'admin') throw new PhotoApiError('관리자 계정으로 로그인해 주세요.', 401);
      const session = await this.request('/auth/v1/signup', { method: 'POST', body: { data: {} } });
      if (!session?.access_token || !session.user?.is_anonymous) throw new PhotoApiError('사진 등록을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
      return this.saveSession(session).access_token;
    })();
    try { return await this.refreshing; } finally { this.refreshing = null; }
  }

  async signIn(email, password) {
    const session = await this.request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    this.saveSession(session);
    try { await this.assertAdmin(); } catch (error) { await this.signOut(); throw error; }
  }

  async assertAdmin() {
    const allowed = await this.request('/rest/v1/rpc/is_wedding_admin', { method: 'POST', body: {}, token: await this.token() });
    if (allowed !== true) throw new PhotoApiError('사진을 관리할 권한이 없는 계정입니다.', 403, 'ADMIN_REQUIRED');
    return true;
  }

  async signOut() {
    const token = this.session?.access_token;
    this.saveSession(null);
    if (token) { try { await this.request('/auth/v1/logout?scope=local', { method: 'POST', token }); } catch { /* Local session is already cleared. */ } }
  }

  // 마음 전하실 곳: 로그인 없이(익명 계정도 만들지 않고) 관리자가 공개한 계좌만 받습니다.
  async giftAccounts() {
    return this.request('/rest/v1/rpc/wedding_gift_accounts', { method: 'POST', body: {} });
  }

  async rpc(name, body) {
    return this.request(`/rest/v1/rpc/${name}`, { method: 'POST', body, token: await this.token() });
  }

  async uploadPhoto(blob, metadata, onStage = () => {}, thumb = null) {
    if (blob.type !== 'image/jpeg' || blob.size > MAX_UPLOAD_BYTES || !blob.size) throw new PhotoApiError('전송할 사진을 준비하지 못했어요. 사진을 다시 골라 주세요.');
    const token = await this.token();
    onStage('등록 준비 중');
    const record = await this.rpc('reserve_wedding_photo', {
      p_id: metadata.id, p_kind: metadata.kind, p_name: metadata.name || '', p_message: metadata.message || '',
      p_caption: metadata.caption || '', p_category: metadata.category || ''
    });
    if (!record?.object_path) throw new PhotoApiError('사진 정보를 준비하지 못했어요. 다시 시도해 주세요.');
    if (!record.completed) {
      onStage('사진 전송 중');
      let uploadError = null;
      try {
        await this.uploadObject(record.object_path, blob, token);
      } catch (error) { uploadError = error; }
      // 작은 사진은 있으면 좋은 것이라, 못 올려도 등록은 계속합니다(화면에서는 원본을 대신 씁니다).
      if (thumb) { try { await this.uploadObject(thumbnailPath(record.object_path), thumb, token); } catch { /* Fall back to the full image. */ } }
      if (uploadError) {
        // A lost response or a retry can mean the object already exists. Verify it on the server.
        try { return await this.rpc('complete_wedding_photo', { p_id: metadata.id }); } catch { throw uploadError; }
      }
    }
    onStage('등록 확인 중');
    return this.rpc('complete_wedding_photo', { p_id: metadata.id });
  }

  async uploadObject(objectPath, blob, token) {
    if (blob?.type !== 'image/jpeg' || !blob.size || blob.size > MAX_UPLOAD_BYTES) throw new PhotoApiError('전송할 사진을 준비하지 못했어요. 사진을 다시 골라 주세요.');
    const path = objectPath.split('/').map(encodeURIComponent).join('/');
    return this.request(`/storage/v1/object/${encodeURIComponent(this.bucket)}/${path}`, {
      method: 'POST', token: token || await this.token(), raw: true, body: blob,
      headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false', 'cache-control': PHOTO_CACHE_CONTROL }
    });
  }

  async uploadThumbnail(photo, thumb) {
    return this.uploadObject(thumbnailPath(photo.object_path), thumb);
  }

  // 원본과 작은 사진의 주소를 한 번에 받습니다. 작은 사진이 아직 없으면 thumb는 빈 값이고, 화면은 원본을 씁니다.
  async signPhotos(rows, authenticated = false) {
    if (!rows.length) return [];
    const results = await this.request(`/storage/v1/object/sign/${encodeURIComponent(this.bucket)}`, {
      method: 'POST', body: { paths: rows.flatMap(row => [row.object_path, thumbnailPath(row.object_path)]), expiresIn: 3600 },
      token: authenticated ? await this.token() : undefined
    });
    const urls = new Map((results || []).filter(result => result.signedURL && !result.error).map(result => [result.path, `${this.base}/storage/v1${result.signedURL}`]));
    return rows.map(row => ({ ...row, src: urls.get(row.object_path) || '', thumb: urls.get(thumbnailPath(row.object_path)) || '', alt: row.caption || (row.kind === 'guest' ? '하객이 전해 준 사진' : '민수와 지성의 사진') }));
  }

  async publicPhotoRows() {
    if (!this.configured) return [];
    const rows = [];
    for (let offset = 0; ; offset += 100) {
      const query = new URLSearchParams({ select: 'id,object_path,caption,is_cover', kind: 'eq.gallery', published: 'eq.true', completed: 'eq.true', deleted_at: 'is.null', order: 'sort_order.asc,id.asc', limit: '100', offset: String(offset) });
      const page = await this.request(`/rest/v1/wedding_photos?${query}`);
      rows.push(...page);
      if (page.length < 100) break;
    }
    return rows;
  }

  // 현재 공개 목록에서 확인한 사진만 사용합니다. 배포 이후 추가된 사진은 기존 저장소에서 받습니다.
  async displayPhotos(rows, cache = document.querySelector('meta[name="gallery-cache"]')) {
    const prefixes = new Set(cache?.content.split(' ') || []);
    const local = new Map();
    for (const row of rows) {
      if (cache?.dataset.version !== 'v1' || row.is_cover || !/^[a-f0-9-]{36}$/i.test(row.id) || !prefixes.has(row.id.slice(0, 13))) continue;
      const path = `./assets/album/v1/${row.id}`;
      local.set(row.id, { ...row, src: path + '.webp', thumb: path + '-sm.webp', alt: row.caption || '민수와 지성의 사진', cached: true });
    }
    const missing = rows.filter(row => !local.has(row.id));
    if (missing.length) {
      const signed = await this.signPublicPhotos(missing);
      for (const photo of signed) if (photo.src) local.set(photo.id, photo);
    }
    return rows.map(row => local.get(row.id)).filter(Boolean);
  }

  async publicPhotos() {
    const rows = await this.publicPhotoRows();
    return (await this.signPublicPhotos(rows)).filter(row => row.src);
  }

  readUrlCache() {
    try { const data = JSON.parse(this.urlCache?.getItem(this.urlCacheKey) || '{}'); return data && typeof data === 'object' ? data : {}; } catch { return {}; }
  }

  // 공개 목록은 매번 새로 받으므로, 비공개로 돌린 사진은 기억해 둔 주소가 있어도 화면에서 바로 빠집니다.
  async signPublicPhotos(rows) {
    const nowSeconds = Math.floor(this.now() / 1000);
    const cached = this.readUrlCache();
    const paths = rows.flatMap(row => [row.object_path, thumbnailPath(row.object_path)]);
    const fresh = {};
    for (const path of paths) {
      const entry = cached[path];
      if (entry?.url && entry.exp - nowSeconds > PUBLIC_URL_REFRESH_SECONDS) fresh[path] = entry;
    }
    const needed = paths.filter(path => !fresh[path]);
    for (let i = 0; i < needed.length; i += 100) {
      const chunk = needed.slice(i, i + 100);
      const results = await this.request(`/storage/v1/object/sign/${encodeURIComponent(this.bucket)}`, {
        method: 'POST', body: { paths: chunk, expiresIn: PUBLIC_URL_SECONDS }
      });
      for (const result of results || []) {
        if (result.signedURL && !result.error && chunk.includes(result.path)) fresh[result.path] = { url: `${this.base}/storage/v1${result.signedURL}`, exp: nowSeconds + PUBLIC_URL_SECONDS };
      }
    }
    // 지금 공개된 사진의 주소만 남기고 나머지는 지웁니다. 없는 작은 사진은 기억하지 않아, 나중에 생기면 바로 씁니다.
    try { if (needed.length || Object.keys(cached).length !== Object.keys(fresh).length) this.urlCache?.setItem(this.urlCacheKey, JSON.stringify(fresh)); } catch { /* Storage may be full or disabled. */ }
    return rows.map(row => ({ ...row, src: fresh[row.object_path]?.url || '', thumb: fresh[thumbnailPath(row.object_path)]?.url || '', alt: row.caption || '민수와 지성의 사진' }));
  }

  // limit을 지금 보고 있는 장수로 주면, 다시 불러와도 '더 보기'로 펼친 사진까지 그대로 받아 옵니다.
  async adminPhotos(kind, offset = 0, archived = false, limit = 24) {
    const size = Math.max(1, Math.min(1000, Math.floor(limit) || 24));
    const query = new URLSearchParams({ select: '*', kind: `eq.${kind}`, completed: 'eq.true', deleted_at: archived ? 'not.is.null' : 'is.null', order: kind === 'gallery' ? 'sort_order.asc,id.asc' : 'created_at.desc,id.desc', limit: String(size + 1), offset: String(offset) });
    // 표지 사진은 갤러리와 따로 관리합니다.
    if (kind === 'gallery') query.set('is_cover', 'eq.false');
    const rows = await this.request(`/rest/v1/wedding_photos?${query}`, { token: await this.token() });
    // 한 장 더 물어봐서 정말 남은 사진이 있을 때만 '더 보기'를 보여 줍니다.
    return { photos: await this.signPhotos(rows.slice(0, size), true), hasMore: rows.length > size };
  }

  // 한 종류의 사진을 전부 받아 옵니다(주소 없이 목록만). ZIP으로 한꺼번에 받을 때 씁니다.
  async allAdminPhotos(kind, archived = false) {
    const token = await this.token();
    const rows = [];
    for (let offset = 0; ; offset += 100) {
      const query = new URLSearchParams({ select: '*', kind: `eq.${kind}`, completed: 'eq.true', deleted_at: archived ? 'not.is.null' : 'is.null', order: 'created_at.asc,id.asc', limit: '100', offset: String(offset) });
      if (kind === 'gallery') query.set('is_cover', 'eq.false');
      const page = await this.request(`/rest/v1/wedding_photos?${query}`, { token });
      rows.push(...page);
      if (page.length < 100) break;
    }
    return rows;
  }

  // 원본 사진 주소만 받습니다(작은 사진 주소는 받지 않습니다). 돌려주는 값: object_path → 주소.
  async signOriginals(rows) {
    if (!rows.length) return new Map();
    const results = await this.request(`/storage/v1/object/sign/${encodeURIComponent(this.bucket)}`, {
      method: 'POST', body: { paths: rows.map(row => row.object_path), expiresIn: 3600 }, token: await this.token()
    });
    return new Map((results || []).filter(result => result.signedURL && !result.error).map(result => [result.path, `${this.base}/storage/v1${result.signedURL}`]));
  }

  // 보관함에 든 사진 수(탭에 숫자로 보여 줍니다). 사진 주소는 받지 않습니다.
  async archivedCount(kind) {
    const query = new URLSearchParams({ select: 'id', kind: `eq.${kind}`, completed: 'eq.true', deleted_at: 'not.is.null', limit: '1000' });
    const rows = await this.request(`/rest/v1/wedding_photos?${query}`, { token: await this.token() });
    return rows.length;
  }

  async adminCover() {
    const query = new URLSearchParams({ select: '*', kind: 'eq.gallery', is_cover: 'eq.true', completed: 'eq.true', deleted_at: 'is.null', limit: '1' });
    const rows = await this.request(`/rest/v1/wedding_photos?${query}`, { token: await this.token() });
    const [cover] = await this.signPhotos(rows, true);
    return cover || null;
  }

  // 작은 사진이 없는 사진(갤러리·하객·보관함 모두)을 찾습니다. 사진 내용은 받지 않고 주소만 확인합니다.
  async photosMissingThumbnail() {
    const token = await this.token();
    const rows = [];
    for (let offset = 0; ; offset += 100) {
      const query = new URLSearchParams({ select: 'id,kind,object_path,caption', completed: 'eq.true', order: 'id.asc', limit: '100', offset: String(offset) });
      const page = await this.request(`/rest/v1/wedding_photos?${query}`, { token });
      rows.push(...page);
      if (page.length < 100) break;
    }
    const missing = [];
    for (let i = 0; i < rows.length; i += 50) missing.push(...(await this.signPhotos(rows.slice(i, i + 50), true)).filter(row => row.src && !row.thumb));
    return { total: rows.length, missing };
  }

  async fetchImage(src) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await this.fetcher(src, { credentials: 'omit', signal: controller.signal });
      if (!response.ok) throw new Error('download failed');
      return await response.blob();
    } catch { throw new PhotoApiError('사진을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'); }
    finally { clearTimeout(timer); }
  }

  // 갤러리 사진을 관리자 목록의 position번째(1부터, 표지 제외)로 한 번에 옮깁니다. supabase/photo-move.sql이 필요합니다.
  // 함수가 아직 없으면 code가 'MOVE_UNAVAILABLE'인 오류를 던집니다(그때는 한 칸씩 옮기면 됩니다).
  async movePhoto(id, position) {
    try { return await this.rpc('move_wedding_photo', { p_id: id, p_position: position }); }
    catch (error) {
      if (error.status === 404 || error.code === 'PGRST202') throw new PhotoApiError('한 번에 옮기는 기능이 아직 켜지지 않았어요.', error.status, 'MOVE_UNAVAILABLE');
      throw error;
    }
  }

  async managePhoto(id, action, fields = {}) {
    return this.rpc('manage_wedding_photo', { p_id: id, p_action: action, p_caption: fields.caption ?? null, p_category: fields.category ?? null });
  }

  // 완전 삭제: 저장 공간의 원본과 작은 사진을 먼저 지우고, 그다음 목록에서 지웁니다. 되돌릴 수 없습니다.
  // 서버가 관리자인지, 보관함 사진이나 하객 사진인지 다시 확인합니다.
  async deletePhotos(photos) {
    if (!photos.length) return 0;
    const token = await this.token();
    await this.request(`/storage/v1/object/${encodeURIComponent(this.bucket)}`, {
      method: 'DELETE', token, body: { prefixes: photos.flatMap(photo => [photo.object_path, thumbnailPath(photo.object_path)]) }
    });
    return this.request('/rest/v1/rpc/delete_wedding_photos', { method: 'POST', token, body: { p_ids: photos.map(photo => photo.id) } });
  }

  async downloadPhoto(photo) {
    const [signed] = await this.signPhotos([photo], true);
    if (!signed?.src) throw new PhotoApiError('사진을 불러오지 못했어요. 다시 시도해 주세요.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await this.fetcher(signed.src, { credentials: 'omit', signal: controller.signal });
      if (!response.ok) throw new PhotoApiError('사진을 저장하지 못했어요. 다시 시도해 주세요.');
      return await response.blob();
    } catch { throw new PhotoApiError('사진을 저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'); }
    finally { clearTimeout(timer); }
  }
}

export function browserStorage(kind) {
  try { return kind === 'admin' ? window.sessionStorage : window.localStorage; } catch { return undefined; }
}
