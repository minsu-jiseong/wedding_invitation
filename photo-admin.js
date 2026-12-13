import { browserStorage, PHOTO_CATEGORIES, PhotoApi, validatePhoto } from './photo-api.js';
import { PhotoPicker, preparePhoto } from './photo-upload.js';
import { initRsvpAdmin } from './rsvp-admin.js';
import { initGuestbookAdmin } from './guestbook-admin.js';

const $ = selector => document.querySelector(selector);
const api = new PhotoApi(window.WEDDING_PHOTOS, { role: 'admin', storage: browserStorage('admin') });
const make = (tag, className = '', text = '') => { const element = document.createElement(tag); element.className = className; element.textContent = text; return element; };
let kind = 'gallery';
let rows = [];
let busy = false;
let listGeneration = 0;
const login = $('#admin-login-form');
const uploadForm = $('#admin-upload-form');
const uploadSubmit = $('#admin-upload-submit');
const rsvpAdmin = initRsvpAdmin(api, error => handleError(error));
const guestbookAdmin = initGuestbookAdmin(api, error => handleError(error));
const picker = new PhotoPicker({
  input: $('#admin-photo-files'), browse: $('#admin-photo-browse'), list: $('#admin-photo-selection'), status: $('#admin-photo-errors'),
  onChange(current) {
    const pending = current.items.filter(item => item.state !== 'sent');
    uploadSubmit.disabled = busy || current.busy || !pending.length;
    current.input.disabled = current.browse.disabled = busy || current.busy;
    uploadSubmit.textContent = current.busy ? '사진을 추가하고 있어요…' : pending.some(item => item.state === 'failed') ? '실패한 사진 다시 추가하기' : pending.length ? `사진 ${pending.length}장 추가하기` : '사진 추가하기';
    uploadForm.setAttribute('aria-busy', String(current.busy));
  }
});

function setBusy(value) {
  busy = value;
  $('#admin-dashboard').setAttribute('aria-busy', String(value));
  for (const control of $('#admin-dashboard').querySelectorAll('button, input, select, textarea')) control.disabled = value;
  picker.render();
}

async function showDashboard() {
  $('#admin-login').hidden = true;
  $('#admin-dashboard').hidden = false;
  $('#admin-user').textContent = api.session?.user?.email || '관리자';
  await Promise.all([loadCover(), loadPhotos()]);
}

// 표지 사진: 갤러리와 같은 사진 저장 공간에 올리고, 표지로 지정합니다.
let currentCover = null;
let coverAttempt = null;
async function loadCover() {
  $('#admin-cover-status').textContent = '';
  try {
    currentCover = await api.adminCover();
    $('#admin-cover-image').src = currentCover?.src || './assets/cover.jpg';
    $('#admin-cover-state').textContent = currentCover ? '올린 사진을 표지로 쓰고 있어요.' : '기본 표지 사진을 쓰고 있어요.';
    $('#admin-cover-reset').hidden = !currentCover;
  } catch (error) { handleError(error, '#admin-cover-status'); }
}

$('#admin-cover-browse').addEventListener('click', () => { if (!busy) $('#admin-cover-file').click(); });
$('#admin-cover-file').addEventListener('change', async () => {
  const [file] = $('#admin-cover-file').files;
  $('#admin-cover-file').value = '';
  if (!file || busy) return;
  const invalid = validatePhoto(file);
  if (invalid) { $('#admin-cover-status').textContent = invalid; return; }
  setBusy(true);
  try {
    // 같은 사진으로 다시 시도하면 같은 번호를 써서 사진이 두 번 저장되지 않게 합니다.
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (coverAttempt?.key !== key) coverAttempt = { key, id: crypto.randomUUID(), blob: null };
    $('#admin-cover-status').textContent = '사진을 준비하고 있어요.';
    coverAttempt.blob ||= await preparePhoto(file);
    await api.uploadPhoto(coverAttempt.blob, { id: coverAttempt.id, kind: 'gallery', caption: '', category: '' }, stage => { $('#admin-cover-status').textContent = `${stage}…`; });
    await api.managePhoto(coverAttempt.id, 'cover');
    coverAttempt = null;
    await loadCover();
    $('#admin-cover-status').textContent = '새 표지 사진으로 바꿨습니다. 청첩장에 바로 반영됩니다.';
  } catch (error) { handleError(error, '#admin-cover-status'); }
  finally { setBusy(false); }
});
$('#admin-cover-reset').addEventListener('click', async () => {
  if (busy || !currentCover) return;
  setBusy(true);
  try {
    // 지금 표지는 보관함으로 옮겨 두므로, 필요하면 '보관한 사진 보기'에서 다시 찾을 수 있습니다.
    await api.managePhoto(currentCover.id, 'archive');
    await loadCover();
    $('#admin-cover-status').textContent = '기본 표지 사진으로 되돌렸습니다. 이전 사진은 보관함에 있습니다.';
  } catch (error) { handleError(error, '#admin-cover-status'); }
  finally { setBusy(false); }
});
$('#admin-cover-refresh').addEventListener('click', () => { if (!busy) loadCover(); });

function showLogin(error = '') {
  kind = 'gallery';
  for (const tab of ['gallery', 'guest', 'rsvp', 'guestbook']) $(`#tab-${tab}`).setAttribute('aria-pressed', String(tab === 'gallery'));
  $('#admin-upload').hidden = false;
  $('#admin-cover').hidden = false;
  $('#admin-photo-collection').hidden = false;
  $('#admin-rsvp').hidden = true;
  $('#admin-guestbook').hidden = true;
  rsvpAdmin.clear();
  guestbookAdmin.clear();
  $('#admin-login').hidden = false;
  $('#admin-dashboard').hidden = true;
  $('#login-error').textContent = error;
  rows = [];
  $('#admin-photo-grid').replaceChildren();
  picker.items.forEach(item => URL.revokeObjectURL(item.url));
  picker.items = [];
  picker.render();
  uploadForm.reset();
  $('#admin-upload-result').hidden = true;
}

function categorySelect(value) {
  const select = make('select');
  for (const category of new Set([...PHOTO_CATEGORIES, value].filter(Boolean))) {
    const option = make('option', '', category);
    option.value = category;
    option.selected = category === value;
    select.append(option);
  }
  return select;
}

function actionButton(label, photo, action, className = '') {
  const button = make('button', `admin-photo-action ${className}`, label);
  button.type = 'button';
  button.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    $('#admin-status').textContent = '';
    try {
      await api.managePhoto(photo.id, action);
      await loadPhotos();
      $('#admin-status').textContent = action === 'archive' ? '보관함으로 옮겼습니다. 청첩장에는 표시되지 않습니다.' : action === 'cover' ? '청첩장 표지로 설정했습니다.' : '사진 설정을 저장했습니다.';
    } catch (error) { handleError(error); }
    finally { setBusy(false); }
  });
  return button;
}

function renderPhoto(photo) {
  const card = make('article', 'admin-photo-card');
  const thumbnail = make('button', 'admin-photo-thumbnail');
  thumbnail.type = 'button';
  thumbnail.setAttribute('aria-label', `${photo.alt} 크게 보기`);
  const image = make('img');
  image.src = photo.src || './assets/favicon.svg';
  image.alt = photo.alt;
  image.loading = 'lazy';
  thumbnail.append(image);
  thumbnail.addEventListener('click', async () => {
    try {
      const [fresh] = await api.signPhotos([photo], true);
      if (!fresh?.src) throw new Error('사진을 불러오지 못했습니다.');
      $('#admin-full-image').src = fresh.src;
      $('#admin-full-image').alt = photo.alt;
      $('#admin-image-caption').textContent = photo.kind === 'guest' ? photo.uploader_name || '이름 없이 전한 사진' : photo.caption;
      $('#admin-image-dialog').showModal();
      document.body.classList.add('modal-open');
    } catch (error) { handleError(error); }
  });
  const body = make('div', 'admin-photo-body');
  const badges = make('div', 'admin-photo-badges');
  badges.append(make('span', photo.published ? 'is-published' : '', photo.kind === 'guest' ? '두 분만 보기' : photo.deleted_at ? '보관 중' : photo.published ? '청첩장 공개 중' : '비공개'));
  if (photo.is_cover) badges.append(make('span', 'is-cover', '표지 사진'));
  body.append(badges);

  if (photo.kind === 'gallery' && !photo.deleted_at) {
    const edit = make('form', 'admin-photo-edit');
    const captionLabel = make('label', '', '사진 설명');
    const caption = make('input');
    caption.type = 'text';
    caption.maxLength = 100;
    caption.value = photo.caption;
    captionLabel.append(caption);
    const categoryLabel = make('label', '', '분류');
    const category = categorySelect(photo.category || PHOTO_CATEGORIES[0]);
    categoryLabel.append(category);
    const save = make('button', 'admin-photo-action', '설명 저장');
    save.type = 'submit';
    edit.append(captionLabel, categoryLabel, save);
    edit.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      try {
        await api.managePhoto(photo.id, 'details', { caption: caption.value.trim(), category: category.value });
        await loadPhotos();
        $('#admin-status').textContent = '사진 설명을 저장했습니다.';
      } catch (error) { handleError(error); }
      finally { setBusy(false); }
    });
    body.append(edit);
  } else if (photo.kind === 'guest') {
    body.append(make('strong', 'guest-photo-author', photo.uploader_name || '이름 없이 전한 사진'));
    if (photo.message) body.append(make('p', 'guest-photo-message', photo.message));
    body.append(make('time', 'guest-photo-date', new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(photo.created_at))));
  } else body.append(make('p', 'admin-archived-caption', photo.caption || '설명 없는 사진'));

  const actions = make('div', 'admin-photo-actions');
  if (photo.deleted_at) actions.append(actionButton('사진 복원', photo, 'restore'));
  else {
    if (photo.kind === 'gallery') {
      actions.append(actionButton(photo.published ? '비공개로 전환' : '청첩장에 공개', photo, photo.published ? 'hide' : 'publish', 'action-publish'));
      actions.append(actionButton('앞으로 ↑', photo, 'up'), actionButton('뒤로 ↓', photo, 'down'));
    }
    actions.append(actionButton('보관함으로', photo, 'archive'));
  }
  const download = make('button', 'admin-photo-action', '사진 저장 ↓');
  download.type = 'button';
  download.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await api.downloadPhoto(photo);
      const url = URL.createObjectURL(blob);
      const link = make('a');
      link.href = url;
      link.download = `${photo.kind}-${photo.id}.jpg`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) { handleError(error); }
    finally { setBusy(false); }
  });
  actions.append(download);
  body.append(actions);
  card.append(thumbnail, body);
  return card;
}

function handleError(error, target = '#admin-status') {
  if (error.status === 401) { api.saveSession(null); showLogin(error.message); }
  else $(target).textContent = error.message || '처리하지 못했습니다. 다시 시도해 주세요.';
}

async function loadPhotos(append = false) {
  const generation = ++listGeneration;
  $('#admin-status').textContent = '사진을 불러오고 있습니다.';
  $('#admin-more').hidden = true;
  try {
    const data = await api.adminPhotos(kind, append ? rows.length : 0, $('#show-archived').checked);
    if (generation !== listGeneration) return;
    rows = append ? [...rows, ...data.photos] : data.photos;
    $('#admin-photo-grid').replaceChildren(...rows.map(renderPhoto));
    $('#admin-empty').hidden = rows.length > 0;
    $('#admin-more').hidden = !data.hasMore;
    $('#admin-status').textContent = rows.length ? `${rows.length}장의 사진을 불러왔습니다.` : '';
  } catch (error) { if (generation === listGeneration) handleError(error); }
}

login.addEventListener('submit', async event => {
  event.preventDefault();
  if (!api.configured || busy || !login.reportValidity()) return;
  busy = true;
  login.querySelector('button').disabled = true;
  $('#login-error').textContent = '';
  try {
    await api.signIn(login.elements.email.value.trim(), login.elements.password.value);
    login.elements.password.value = '';
    await showDashboard();
  } catch (error) { $('#login-error').textContent = error.message; }
  finally { busy = false; login.querySelector('button').disabled = false; }
});

uploadForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || picker.busy || !picker.items.some(item => item.state !== 'sent')) return;
  // Capture values before disabling form controls.
  const metadata = { kind: 'gallery', category: $('#admin-category').value, caption: $('#admin-caption').value.trim() };
  setBusy(true);
  $('#admin-upload-result').hidden = true;
  try {
    const result = await picker.upload(api, metadata);
    $('#admin-upload-result').hidden = false;
    $('#admin-upload-result').textContent = result.failed ? `${result.sent}장 추가 완료 · ${result.failed}장은 추가되지 않았습니다. 실패한 사진을 다시 시도해 주세요.` : `사진 ${result.sent}장을 추가했습니다. 아래 목록에서 ‘청첩장에 공개’를 눌러 주세요.`;
    await loadPhotos();
    picker.clearSent();
  } finally { setBusy(false); }
});

for (const tabKind of ['gallery', 'guest', 'rsvp', 'guestbook']) $(`#tab-${tabKind}`).addEventListener('click', () => {
  if (busy) return;
  kind = tabKind;
  for (const candidate of ['gallery', 'guest', 'rsvp', 'guestbook']) $(`#tab-${candidate}`).setAttribute('aria-pressed', String(candidate === kind));
  $('#admin-upload').hidden = kind !== 'gallery';
  $('#admin-cover').hidden = kind !== 'gallery';
  $('#admin-photo-collection').hidden = !['gallery', 'guest'].includes(kind);
  $('#admin-rsvp').hidden = kind !== 'rsvp';
  $('#admin-guestbook').hidden = kind !== 'guestbook';
  if (kind === 'rsvp') { listGeneration++; rsvpAdmin.open(); return; }
  if (kind === 'guestbook') { listGeneration++; guestbookAdmin.open(); return; }
  $('#collection-kicker').textContent = kind === 'gallery' ? 'OUR GALLERY' : 'THROUGH THEIR EYES';
  $('#admin-collection-title').textContent = kind === 'gallery' ? '청첩장에 담을 사진' : '하객이 전한 사진';
  $('#collection-description').textContent = kind === 'gallery' ? '공개한 사진은 청첩장 갤러리에 바로 반영됩니다.' : '이 사진과 메시지는 관리자만 확인할 수 있습니다. 사진을 눌러 크게 보거나 저장하세요.';
  loadPhotos();
});
$('#admin-refresh').addEventListener('click', () => { if (!busy) loadPhotos(); });
$('#admin-more').addEventListener('click', () => { if (!busy) loadPhotos(true); });
$('#show-archived').addEventListener('change', () => { if (!busy) loadPhotos(); });
$('#admin-logout').addEventListener('click', async () => { if (busy) return; listGeneration++; await api.signOut(); showLogin(); });
$('#setup-reload').addEventListener('click', () => location.reload());
$('#admin-image-close').addEventListener('click', () => $('#admin-image-dialog').close());
$('#admin-image-dialog').addEventListener('click', event => { if (event.target === $('#admin-image-dialog')) $('#admin-image-dialog').close(); });
$('#admin-image-dialog').addEventListener('close', () => document.body.classList.remove('modal-open'));
window.addEventListener('beforeunload', event => { if (busy || picker.busy) { event.preventDefault(); event.returnValue = ''; } });

if (!api.configured) {
  $('#admin-setup').hidden = false;
  $('#admin-login').hidden = true;
} else if (api.session) {
  $('#login-error').textContent = '로그인 정보를 확인하고 있습니다.';
  api.assertAdmin().then(showDashboard).catch(error => { api.saveSession(null); showLogin(error.message); });
}
