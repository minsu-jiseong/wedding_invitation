import { browserStorage, PhotoApi } from './photo-api.js';
import { PhotoPicker } from './photo-upload.js';

export function initGuestPhotos(config) {
  const api = new PhotoApi(config, { storage: browserStorage('guest') });
  const form = document.querySelector('#guest-photo-form');
  const submit = form.querySelector('button[type="submit"]');
  const notice = document.querySelector('#guest-photo-notice');
  const result = document.querySelector('#guest-photo-result');
  const progress = document.querySelector('#guest-photo-progress');
  const fields = form.querySelector('fieldset');
  const picker = new PhotoPicker({
    input: document.querySelector('#guest-photo-files'), camera: document.querySelector('#guest-photo-camera'),
    browse: document.querySelector('#guest-photo-browse'), list: document.querySelector('#guest-photo-selection'),
    status: document.querySelector('#guest-photo-errors'),
    onChange(current) {
      const pending = current.items.filter(item => item.state !== 'sent');
      submit.disabled = !api.configured || current.busy || !pending.length;
      submit.textContent = current.busy ? '사진을 전하고 있어요…' : pending.some(item => item.state === 'failed') ? '전송하지 못한 사진 다시 보내기' : pending.length ? `사진 ${pending.length}장 전하기` : '사진 전하기';
      form.setAttribute('aria-busy', String(current.busy));
      document.querySelector('#guest-photo-take').disabled = current.busy;
      if (!current.items.length) { result.hidden = true; progress.hidden = true; }
    }
  });
  if (!api.configured) notice.textContent = '사진 등록을 준비하고 있어요. 사진을 골라 미리 볼 수 있으며, 등록이 열리면 보내실 수 있어요.';
  document.querySelector('#guest-photo-take').addEventListener('click', () => document.querySelector('#guest-photo-camera').click());

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (picker.busy || !api.configured || !form.reportValidity() || !picker.items.some(item => item.state !== 'sent')) return;
    fields.disabled = true;
    result.hidden = true;
    progress.hidden = false;
    progress.max = picker.items.filter(item => item.state !== 'sent').length;
    progress.value = 0;
    try {
      const uploaded = await picker.upload(api, {
        kind: 'guest', name: form.elements.guestName.value.trim(), message: form.elements.guestMessage.value.trim()
      }, state => { progress.value = state.sent + state.failed; });
      result.hidden = false;
      result.classList.toggle('has-error', uploaded.failed > 0);
      result.textContent = uploaded.failed
        ? `${uploaded.sent}장 등록 완료 · ${uploaded.failed}장은 전송되지 않았어요. 사진 아래 안내를 확인하고 다시 보내 주세요.`
        : `사진 ${uploaded.sent}장을 소중히 받았습니다. 두 사람의 오늘을 담아주셔서 감사합니다.`;
      if (!uploaded.failed) {
        const again = document.createElement('button');
        again.type = 'button';
        again.className = 'text-button';
        again.textContent = '사진 더 전하기';
        again.addEventListener('click', () => { picker.clearSent(); form.elements.guestConsent.checked = false; });
        result.append(document.createElement('br'), again);
      }
    } finally { fields.disabled = false; }
  });
  // Selecting photos only creates local previews. Nothing is sent before form submission.
  window.addEventListener('beforeunload', event => { if (picker.busy) { event.preventDefault(); event.returnValue = ''; } });
  return api;
}
