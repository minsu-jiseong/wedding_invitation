export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
export const MAX_BATCH = 10;
export const PHOTO_CATEGORIES = ['웨딩 사진', '함께한 일상', '소중한 순간'];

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
  if (file.size > MAX_PHOTO_BYTES) return '사진 한 장은 20MB 이하로 골라 주세요.';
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
    ADMIN_REQUIRED: '사진을 관리할 권한이 없는 계정입니다.',
    PHOTO_NOT_READY: '사진 전송이 완료되지 않았어요. 다시 시도해 주세요.',
    PHOTO_NOT_FOUND: '사진을 찾을 수 없어요. 목록을 새로고침해 주세요.',
    PHOTO_UNAVAILABLE: '이미 사용 중인 사진 번호입니다. 사진을 다시 선택해 주세요.',
    INVALID_PHOTO: '사진 정보가 올바르지 않아요. 사진을 다시 선택해 주세요.'
  };
  for (const [code, message] of Object.entries(messages)) if (detail.includes(code)) return new PhotoApiError(message, status, code);
  if (status === 429) return new PhotoApiError('잠시 요청이 많아요. 조금 뒤에 다시 시도해 주세요.', status);
  if (status === 401) return new PhotoApiError('로그인 정보가 만료되었거나 올바르지 않습니다. 다시 로그인해 주세요.', status);
  if (status === 403) return new PhotoApiError('사진에 접근할 수 없어요. 관리자에게 문의해 주세요.', status);
  if (status === 413) return new PhotoApiError('사진 용량이 커서 전송하지 못했어요. 다른 사진을 골라 주세요.', status);
  if (/invalid_credentials/i.test(data?.error_code || data?.code || '') || /invalid login/i.test(detail)) return new PhotoApiError('이메일과 비밀번호를 확인해 주세요.', status);
  return new PhotoApiError('사진을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.', status, data?.code || data?.error_code || '');
}

export class PhotoApi {
  constructor(config, { role = 'guest', fetcher = globalThis.fetch.bind(globalThis), storage } = {}) {
    this.config = config || {};
    this.role = role;
    this.fetcher = fetcher;
    this.base = (config?.url || '').replace(/\/$/, '');
    this.bucket = config?.bucket || 'wedding-photos';
    this.storage = storage;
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

  async rpc(name, body) {
    return this.request(`/rest/v1/rpc/${name}`, { method: 'POST', body, token: await this.token() });
  }

  async uploadPhoto(blob, metadata, onStage = () => {}) {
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
      try {
        const path = record.object_path.split('/').map(encodeURIComponent).join('/');
        await this.request(`/storage/v1/object/${encodeURIComponent(this.bucket)}/${path}`, {
          method: 'POST', token, raw: true, body: blob,
          headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false', 'cache-control': 'max-age=3600' }
        });
      } catch (error) {
        // A lost response or a retry can mean the object already exists. Verify it on the server.
        try { return await this.rpc('complete_wedding_photo', { p_id: metadata.id }); } catch { throw error; }
      }
    }
    onStage('등록 확인 중');
    return this.rpc('complete_wedding_photo', { p_id: metadata.id });
  }

  async signPhotos(rows, authenticated = false) {
    if (!rows.length) return [];
    const results = await this.request(`/storage/v1/object/sign/${encodeURIComponent(this.bucket)}`, {
      method: 'POST', body: { paths: rows.map(row => row.object_path), expiresIn: 3600 },
      token: authenticated ? await this.token() : undefined
    });
    const urls = new Map((results || []).filter(result => result.signedURL && !result.error).map(result => [result.path, `${this.base}/storage/v1${result.signedURL}`]));
    return rows.map(row => ({ ...row, src: urls.get(row.object_path) || '', alt: row.caption || (row.kind === 'guest' ? '하객이 전해 준 사진' : '민수와 지성의 사진') }));
  }

  async publicPhotos() {
    if (!this.configured) return [];
    const rows = [];
    for (let offset = 0; ; offset += 100) {
      const query = new URLSearchParams({ select: 'id,kind,object_path,caption,category,is_cover,sort_order', kind: 'eq.gallery', published: 'eq.true', completed: 'eq.true', deleted_at: 'is.null', order: 'sort_order.asc,id.asc', limit: '100', offset: String(offset) });
      const page = await this.request(`/rest/v1/wedding_photos?${query}`);
      rows.push(...page);
      if (page.length < 100) break;
    }
    const signed = [];
    for (let i = 0; i < rows.length; i += 100) signed.push(...await this.signPhotos(rows.slice(i, i + 100)));
    return signed.filter(row => row.src);
  }

  async adminPhotos(kind, offset = 0, archived = false) {
    const query = new URLSearchParams({ select: '*', kind: `eq.${kind}`, completed: 'eq.true', deleted_at: archived ? 'not.is.null' : 'is.null', order: kind === 'gallery' ? 'sort_order.asc,id.asc' : 'created_at.desc,id.desc', limit: '24', offset: String(offset) });
    // 표지 사진은 갤러리와 따로 관리합니다.
    if (kind === 'gallery') query.set('is_cover', 'eq.false');
    const rows = await this.request(`/rest/v1/wedding_photos?${query}`, { token: await this.token() });
    return { photos: await this.signPhotos(rows, true), hasMore: rows.length === 24 };
  }

  async adminCover() {
    const query = new URLSearchParams({ select: '*', kind: 'eq.gallery', is_cover: 'eq.true', completed: 'eq.true', deleted_at: 'is.null', limit: '1' });
    const rows = await this.request(`/rest/v1/wedding_photos?${query}`, { token: await this.token() });
    const [cover] = await this.signPhotos(rows, true);
    return cover || null;
  }

  async managePhoto(id, action, fields = {}) {
    return this.rpc('manage_wedding_photo', { p_id: id, p_action: action, p_caption: fields.caption ?? null, p_category: fields.category ?? null });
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
