import { MAX_BATCH, MAX_UPLOAD_BYTES, validatePhoto } from './photo-api.js';

export const FULL_EDGE = 2400;
export const THUMB_EDGE = 600;

const MAX_PIXELS = 80000000;
const isJpeg = file => file.type === 'image/jpeg' || (!file.type && /\.jpe?g$/i.test(file.name || ''));

// 사진의 가로·세로만 먼저 읽습니다. <img>는 그릴 때까지 실제 픽셀을 다 풀지 않아서 큰 사진도 가볍게 확인할 수 있어요.
async function readSize(source, message) {
  const url = URL.createObjectURL(source);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error(message));
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error(message);
    if (image.naturalWidth * image.naturalHeight > MAX_PIXELS) throw new Error('사진 크기가 너무 커요. 크기를 줄인 뒤 다시 골라 주세요.');
    return { image, url, width: image.naturalWidth, height: image.naturalHeight };
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}

// 사진을 maxEdge 크기로 연 상태로 use(source, width, height)를 실행하고, 끝나면 메모리를 정리합니다.
// PNG·WebP처럼 회전 정보가 없는 큰 사진은 처음부터 줄인 크기로 풀어서(createImageBitmap) 휴대폰 메모리를 아낍니다.
// JPEG는 사진 속 회전 정보를 지키려고 <img>로 그립니다(JPEG는 같은 화소라도 용량이 작아 대개 문제없어요).
async function withImage(source, message, maxEdge, use) {
  const { image, url, width, height } = await readSize(source, message);
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  try {
    if (!isJpeg(source) && typeof createImageBitmap === 'function') {
      let bitmap = null;
      try { bitmap = await createImageBitmap(source, { resizeWidth: targetWidth, resizeHeight: targetHeight, resizeQuality: 'high' }); } catch { bitmap = null; }
      if (bitmap) {
        try { return await use(bitmap, bitmap.width, bitmap.height); } finally { bitmap.close?.(); }
      }
    }
    return await use(image, width, height);
  } finally { URL.revokeObjectURL(url); image.src = ''; }
}

// 그림을 긴 변 maxEdge 이하로 줄여 JPEG로 다시 저장합니다. GPS 같은 사진 속 정보는 이 과정에서 지워집니다.
async function encodeJpeg(source, width, height, maxEdge, quality) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이 브라우저에서 사진을 준비하지 못했어요. 다른 브라우저로 열어 주세요.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  canvas.width = canvas.height = 1;
  return blob;
}

// 하객용 사진 2,000장과 썸네일에 최대 800MB를 사용합니다. 관리자 사진은 기존 품질을 유지합니다.
export const GUEST_BYTES = 370000;
export const GUEST_THUMB_BYTES = 30000;
async function fitJpeg(source, width, height, maxBytes, settings) {
  for (const [edge, quality] of settings) {
    const blob = await encodeJpeg(source, width, height, edge, quality);
    if (blob?.size && blob.size <= maxBytes) return blob;
  }
  return null;
}

export async function preparePhotoSet(file, guest = false) {
  const error = validatePhoto(file);
  if (error) throw new Error(error);
  const edge = guest ? 2048 : FULL_EDGE;
  return withImage(file, '사진을 열 수 없어요. JPG, PNG, WebP 사진을 다시 골라 주세요.', edge, async (source, width, height) => {
    const blob = await fitJpeg(source, width, height, guest ? GUEST_BYTES : MAX_UPLOAD_BYTES, guest
      ? [[2048, .85], [1800, .8], [1560, .76], [1280, .72], [1024, .68], [800, .6]]
      : [[FULL_EDGE, .88], [FULL_EDGE, .8], [FULL_EDGE, .7]]);
    if (!blob) throw new Error('사진 용량을 줄이지 못했어요. 조금 작은 사진을 골라 주세요.');
    let thumb = null;
    try {
      thumb = await fitJpeg(source, width, height, guest ? GUEST_THUMB_BYTES : MAX_UPLOAD_BYTES,
        guest ? [[440, .76], [340, .7], [240, .62], [160, .55]] : [[THUMB_EDGE, .8]]);
    } catch { /* 작은 사진을 만들 수 없으면 관리자 목록에서 큰 사진을 사용합니다. */ }
    return { blob, thumb };
  });
}

export async function preparePhoto(file) {
  return (await preparePhotoSet(file)).blob;
}

// 이미 올린 사진(JPEG)으로 작은 사진을 만듭니다.
export async function prepareThumbnail(blob) {
  const thumb = await withImage(blob, '사진을 열 수 없어요.', THUMB_EDGE, (source, width, height) => encodeJpeg(source, width, height, THUMB_EDGE, 0.8));
  if (!thumb?.size) throw new Error('작은 사진을 만들지 못했어요.');
  return thumb;
}

export class PhotoPicker {
  // maxBatch: 한 번에 고를 수 있는 장수. prepareAhead: 한 장을 보내는 동안 미리 줄여 둘 사진 수.
  // 고르는 순간에는 사진을 줄이지 않고 목록만 바로 보여 주고, 줄이기는 올리기를 누른 뒤에 합니다.
  constructor({ input, camera, browse, list, status, onChange = () => {}, maxBatch = MAX_BATCH, prepareAhead = 1 }) {
    Object.assign(this, { input, camera, browse, list, status, onChange, maxBatch, prepareAhead });
    this.items = [];
    this.rows = new Map();
    this.busy = false;
    this.progress = null;
    for (const picker of [input, camera].filter(Boolean)) picker.addEventListener('change', () => { this.add(picker.files); picker.value = ''; });
    browse.addEventListener('click', () => input.click());
    this.render();
  }

  add(files) {
    if (this.busy) return;
    const errors = [];
    const seen = new Set(this.items.map(item => `${item.file.name}|${item.file.size}|${item.file.lastModified}`));
    for (const file of files) {
      const error = validatePhoto(file);
      if (error) { errors.push(`${file.name}: ${error}`); continue; }
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (seen.has(key)) continue;
      if (this.items.length >= this.maxBatch) { errors.push(`한 번에 ${this.maxBatch}장까지 고를 수 있어요.`); break; }
      seen.add(key);
      this.items.push({ id: crypto.randomUUID(), file, url: null, state: 'ready', label: '전송 대기', blob: null, thumb: null, metadata: null });
    }
    this.status.textContent = errors.join(' ');
    this.render();
  }

  // 줄마다 한 번만 만들고, 이후에는 글자와 상태만 바꿉니다. 미리보기 사진을 매번 다시 그리지 않아 많이 골라도 빠릅니다.
  row(item) {
    let row = this.rows.get(item.id);
    if (row) return row;
    row = document.createElement('li');
    const image = document.createElement('img');
    item.url ||= URL.createObjectURL(item.file);
    image.src = item.url;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const info = document.createElement('div');
    const name = document.createElement('span');
    name.textContent = item.file.name;
    const state = document.createElement('small');
    info.append(name, state);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `${item.file.name} 선택 해제`);
    remove.addEventListener('click', () => {
      if (this.busy) return;
      this.items = this.items.filter(candidate => candidate !== item);
      this.forget(item);
      this.render();
    });
    row.append(image, info, remove);
    row.parts = { state, remove };
    this.rows.set(item.id, row);
    return row;
  }

  render() {
    const live = new Set(this.items.map(item => item.id));
    for (const [id, row] of this.rows) {
      if (live.has(id)) continue;
      row.remove();
      this.rows.delete(id);
    }
    let previous = null;
    for (const item of this.items) {
      const row = this.row(item);
      row.className = `photo-selection-item is-${item.state}`;
      if (row.parts.state.textContent !== item.label) row.parts.state.textContent = item.label;
      row.parts.remove.disabled = this.busy;
      const expected = previous ? previous.nextSibling : this.list.firstChild;
      if (expected !== row) this.list.insertBefore(row, expected);
      previous = row;
    }
    this.input.disabled = this.browse.disabled = this.busy;
    if (this.camera) this.camera.disabled = this.busy;
    this.onChange(this);
  }

  forget(item) {
    if (item.url) URL.revokeObjectURL(item.url);
    this.rows.get(item.id)?.remove();
    this.rows.delete(item.id);
  }

  clearSent() {
    this.items = this.items.filter(item => { if (item.state !== 'sent') return true; this.forget(item); return false; });
    this.render();
  }

  clear() {
    this.items.forEach(item => this.forget(item));
    this.items = [];
    this.render();
  }

  async upload(api, metadata, onProgress = () => {}) {
    if (this.busy) return { sent: 0, failed: 0 };
    this.busy = true;
    this.status.textContent = '';
    const pending = this.items.filter(item => item.state !== 'sent');
    let sent = 0;
    let failed = 0;
    this.progress = { done: 0, total: pending.length };
    pending.forEach(item => { item.state = 'ready'; item.label = '순서를 기다리는 중'; });
    this.render();
    // 사진 줄이기는 몇 장씩 미리 해 두고, 서버에는 고른 순서대로 한 장씩 보냅니다(갤러리 순서가 그대로 유지돼요).
    const jobs = new Map();
    const prepare = item => {
      if (!jobs.has(item)) {
        const job = item.blob ? Promise.resolve() : (async () => {
          if (item.state === 'ready') { item.label = '사진 줄이는 중'; this.render(); }
          ({ blob: item.blob, thumb: item.thumb } = await preparePhotoSet(item.file, metadata.kind === 'guest'));
          if (item.state === 'ready') { item.label = '줄이기 완료 · 전송 대기'; this.render(); }
        })();
        job.catch(() => {});
        jobs.set(item, job);
      }
      return jobs.get(item);
    };
    try {
      for (let index = 0; index < pending.length; index++) {
        const item = pending[index];
        pending.slice(index, index + 1 + Math.max(0, this.prepareAhead)).forEach(prepare);
        item.state = 'uploading';
        if (!item.blob) item.label = '사진 줄이는 중';
        this.render();
        try {
          await prepare(item);
          // Keep the same ID and metadata on retry, so a lost response never duplicates a photo.
          item.metadata ||= { ...metadata, id: item.id };
          await api.uploadPhoto(item.blob, item.metadata, label => { item.label = label; this.render(); }, item.thumb);
          item.state = 'sent';
          item.label = '등록 완료';
          item.blob = item.thumb = null;
          sent++;
        } catch (error) {
          item.state = 'failed';
          item.label = error.message || '전송하지 못했어요. 다시 시도해 주세요.';
          failed++;
        }
        this.progress = { done: sent + failed, total: pending.length };
        this.render();
        onProgress({ sent, failed, total: pending.length });
      }
      return { sent, failed };
    } finally { this.busy = false; this.progress = null; this.render(); }
  }
}
