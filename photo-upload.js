import { MAX_BATCH, MAX_UPLOAD_BYTES, validatePhoto } from './photo-api.js';

export async function preparePhoto(file) {
  const error = validatePhoto(file);
  if (error) throw new Error(error);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('사진을 열 수 없어요. JPG, PNG, WebP 사진을 다시 골라 주세요.'));
    });
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 80000000) throw new Error('사진 크기가 너무 커요. 크기를 줄인 뒤 다시 골라 주세요.');
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('이 브라우저에서 사진을 준비하지 못했어요. 다른 브라우저로 열어 주세요.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Canvas export removes embedded GPS/EXIF metadata and produces a consistent JPEG.
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    canvas.width = canvas.height = 1;
    if (!blob || blob.size > MAX_UPLOAD_BYTES) throw new Error('사진 용량을 줄이지 못했어요. 조금 작은 사진을 골라 주세요.');
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

export class PhotoPicker {
  constructor({ input, camera, browse, list, status, onChange = () => {} }) {
    Object.assign(this, { input, camera, browse, list, status, onChange });
    this.items = [];
    this.busy = false;
    for (const picker of [input, camera].filter(Boolean)) picker.addEventListener('change', () => { this.add(picker.files); picker.value = ''; });
    browse.addEventListener('click', () => input.click());
    this.render();
  }

  add(files) {
    if (this.busy) return;
    const errors = [];
    for (const file of files) {
      const error = validatePhoto(file);
      if (error) { errors.push(`${file.name}: ${error}`); continue; }
      if (this.items.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)) continue;
      if (this.items.length >= MAX_BATCH) { errors.push(`한 번에 ${MAX_BATCH}장까지 고를 수 있어요.`); break; }
      this.items.push({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), state: 'ready', label: '전송 대기', blob: null, metadata: null });
    }
    this.status.textContent = errors.join(' ');
    this.render();
  }

  render() {
    this.list.replaceChildren(...this.items.map(item => {
      const row = document.createElement('li');
      row.className = `photo-selection-item is-${item.state}`;
      const image = document.createElement('img');
      image.src = item.url;
      image.alt = '';
      const info = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = item.file.name;
      const state = document.createElement('small');
      state.textContent = item.label;
      info.append(name, state);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${item.file.name} 선택 해제`);
      remove.disabled = this.busy;
      remove.addEventListener('click', () => {
        URL.revokeObjectURL(item.url);
        this.items = this.items.filter(candidate => candidate !== item);
        this.render();
      });
      row.append(image, info, remove);
      return row;
    }));
    this.input.disabled = this.browse.disabled = this.busy;
    if (this.camera) this.camera.disabled = this.busy;
    this.onChange(this);
  }

  clearSent() {
    this.items = this.items.filter(item => { if (item.state !== 'sent') return true; URL.revokeObjectURL(item.url); return false; });
    this.render();
  }

  async upload(api, metadata, onProgress = () => {}) {
    if (this.busy) return { sent: 0, failed: 0 };
    this.busy = true;
    this.status.textContent = '';
    this.render();
    const pending = this.items.filter(item => item.state !== 'sent');
    let sent = 0;
    let failed = 0;
    try {
      for (const item of pending) {
        item.state = 'uploading';
        item.label = '사진 준비 중';
        this.render();
        try {
          item.blob ||= await preparePhoto(item.file);
          // Keep the same ID and metadata on retry, so a lost response never duplicates a photo.
          item.metadata ||= { ...metadata, id: item.id };
          await api.uploadPhoto(item.blob, item.metadata, label => { item.label = label; this.render(); });
          item.state = 'sent';
          item.label = '등록 완료';
          sent++;
        } catch (error) {
          item.state = 'failed';
          item.label = error.message || '전송하지 못했어요. 다시 시도해 주세요.';
          failed++;
        }
        this.render();
        onProgress({ sent, failed, total: pending.length });
      }
      return { sent, failed };
    } finally { this.busy = false; this.render(); }
  }
}
