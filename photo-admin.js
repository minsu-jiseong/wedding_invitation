import { browserStorage, PHOTO_CATEGORIES, PhotoApi, validatePhoto } from './photo-api.js';
import { PhotoPicker, preparePhotoSet, prepareThumbnail } from './photo-upload.js';
import { initRsvpAdmin } from './rsvp-admin.js';
import { initGuestbookAdmin } from './guestbook-admin.js';
import { initAccountsAdmin } from './accounts-admin.js';
import { seoulStamp, sortByUpload, zipPhotos } from './photo-zip.js';

const $ = selector => document.querySelector(selector);
// 관리자는 한 번에 많이 고를 수 있어요(손님 업로드는 10장 그대로).
const ADMIN_MAX_BATCH = 100;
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
const accountsAdmin = initAccountsAdmin(api, error => handleError(error), window.WEDDING?.accounts || []);
const picker = new PhotoPicker({
  input: $('#admin-photo-files'), browse: $('#admin-photo-browse'), list: $('#admin-photo-selection'), status: $('#admin-photo-errors'),
  maxBatch: ADMIN_MAX_BATCH, prepareAhead: 2,
  onChange(current) {
    const pending = current.items.filter(item => item.state !== 'sent');
    uploadSubmit.disabled = busy || current.busy || !pending.length;
    current.input.disabled = current.browse.disabled = busy || current.busy;
    uploadSubmit.textContent = current.busy ? `사진을 추가하고 있어요… (${current.progress?.done ?? 0}/${current.progress?.total ?? pending.length})` : pending.some(item => item.state === 'failed') ? '실패한 사진 다시 추가하기' : pending.length ? `사진 ${pending.length}장 추가하기` : '사진 추가하기';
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
    if (currentCover?.src) $('#admin-cover-image').src = currentCover.src; else $('#admin-cover-image').removeAttribute('src');
    $('#admin-cover-image').hidden = !currentCover?.src;
    $('#admin-cover-state').textContent = currentCover ? '올린 사진을 표지로 쓰고 있어요.' : '표지 사진이 없어요. 청첩장 표지는 아이보리 배경만 보여요.';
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
    if (coverAttempt?.key !== key) coverAttempt = { key, id: crypto.randomUUID(), blob: null, thumb: null };
    $('#admin-cover-status').textContent = '사진을 준비하고 있어요.';
    if (!coverAttempt.blob) ({ blob: coverAttempt.blob, thumb: coverAttempt.thumb } = await preparePhotoSet(file));
    await api.uploadPhoto(coverAttempt.blob, { id: coverAttempt.id, kind: 'gallery', caption: '', category: '' }, stage => { $('#admin-cover-status').textContent = `${stage}…`; }, coverAttempt.thumb);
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
    $('#admin-cover-status').textContent = '표지 사진을 뺐습니다. 이전 사진은 보관함에 있습니다.';
  } catch (error) { handleError(error, '#admin-cover-status'); }
  finally { setBusy(false); }
});
$('#admin-cover-refresh').addEventListener('click', () => { if (!busy) loadCover(); });

function showLogin(error = '') {
  kind = 'gallery';
  for (const tab of ['gallery', 'guest', 'rsvp', 'guestbook', 'accounts']) $(`#tab-${tab}`).setAttribute('aria-pressed', String(tab === 'gallery'));
  $('#admin-upload').hidden = false;
  $('#admin-cover').hidden = false;
  $('#admin-photo-collection').hidden = false;
  $('#admin-rsvp').hidden = true;
  $('#admin-guestbook').hidden = true;
  $('#admin-accounts').hidden = true;
  rsvpAdmin.clear();
  guestbookAdmin.clear();
  accountsAdmin.clear();
  $('#admin-login').hidden = false;
  $('#admin-dashboard').hidden = true;
  $('#login-error').textContent = error;
  $('#admin-thumbnails-status').textContent = '';
  $('#admin-zip-tool').hidden = true;
  closeZipPanel();
  rows = [];
  selected.clear();
  $('#admin-photo-grid').replaceChildren();
  renderSelection();
  picker.clear();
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

// 사진 목록: 작은 사진 격자에서 눌러 고르고(여러 장 가능), 아래 선택 막대의 버튼으로 한꺼번에 처리합니다.
const selected = new Set();
const selectedPhotos = () => rows.filter(photo => selected.has(photo.id));
const dateFormat = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

function barButton(label, onClick, className = '') {
  const button = make('button', `admin-photo-action ${className}`.trim(), label);
  button.type = 'button';
  button.disabled = busy;
  button.addEventListener('click', () => { if (!busy) onClick(); });
  return button;
}

// 여러 장을 차례로 처리합니다. 도중에 실패하면 거기서 멈추고, 처리한 만큼은 목록에 반영합니다.
async function runOnSelection(list, work, done, { keepSelection = false } = {}) {
  if (busy || !list.length) return;
  setBusy(true);
  $('#admin-status').textContent = '처리하고 있습니다.';
  let count = 0;
  try {
    for (const photo of list) { await work(photo); count++; }
    if (!keepSelection) selected.clear();
    await loadPhotos();
    $('#admin-status').textContent = done(count);
  } catch (error) {
    if (count) await loadPhotos();
    handleError(error);
  } finally { setBusy(false); renderSelection(); }
}

async function openPhoto(photo) {
  try {
    const [fresh] = await api.signPhotos([photo], true);
    if (!fresh?.src) throw new Error('사진을 불러오지 못했습니다.');
    $('#admin-full-image').src = fresh.src;
    $('#admin-full-image').alt = photo.alt;
    $('#admin-image-caption').textContent = photo.kind === 'guest' ? photo.uploader_name || '이름 없이 전한 사진' : photo.caption;
    $('#admin-image-dialog').showModal();
    document.body.classList.add('modal-open');
  } catch (error) { handleError(error); }
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = make('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// 하객 사진 ZIP 받기: 사진을 하나씩 받아 브라우저에서 ZIP으로 묶습니다. 200MB가 넘으면 여러 ZIP으로 나누고,
// 다음 ZIP은 '다음 ZIP 받기'를 눌러야 이어서 받아요(휴대폰이 한꺼번에 여러 파일 저장을 막는 경우가 있어서요).
let zipping = null;
function panelButton(label, onClick, className = '') {
  const button = make('button', `admin-photo-action ${className}`.trim(), label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}
function zipPanel(text, buttons = []) {
  const panel = $('#admin-zip-progress');
  const actions = make('div', 'admin-photo-actions');
  actions.append(...buttons);
  panel.replaceChildren(make('p', 'admin-zip-text', text), ...(buttons.length ? [actions] : []));
  panel.hidden = false;
}
const zipText = text => { const line = $('#admin-zip-progress .admin-zip-text'); if (line) line.textContent = text; else zipPanel(text); };
const closeZipPanel = () => { $('#admin-zip-progress').hidden = true; $('#admin-zip-progress').replaceChildren(); };
const stopped = () => Object.assign(new Error('cancelled'), { stopAll: true, cancelled: true });

async function downloadZip(getList, label = '') {
  if (busy) return;
  const run = { cancelled: false };
  zipping = run;
  setBusy(true);
  renderSelection();
  const base = `하객사진${label ? `_${label}` : ''}_${seoulStamp(Date.now()).slice(0, 10)}`;
  let savedParts = 0;
  let last = null;
  const cancel = () => panelButton('그만 받기', () => { run.cancelled = true; zipText('멈추고 있어요…'); }, 'is-quiet');
  zipPanel('받을 사진을 확인하고 있어요.', [cancel()]);
  try {
    const ordered = sortByUpload(await getList());
    if (!ordered.length) { zipPanel('받을 하객 사진이 없어요.', [panelButton('닫기', closeZipPanel, 'is-quiet')]); return; }
    const position = new Map(ordered.map((photo, index) => [photo.id, index]));
    const urls = new Map();
    zipText(`ZIP을 만들고 있어요. 0/${ordered.length}장`);
    const result = await zipPhotos(ordered, {
      async fetchBlob(photo) {
        if (run.cancelled) throw stopped();
        try {
          // 주소는 20장씩 미리 받아 둡니다(한 시간이 지나면 만료되니 필요할 때마다 받아요).
          if (!urls.has(photo.object_path)) {
            const start = position.get(photo.id);
            for (const [path, url] of await api.signOriginals(ordered.slice(start, start + 20).filter(item => !urls.has(item.object_path)))) urls.set(path, url);
          }
          const url = urls.get(photo.object_path);
          if (!url) throw new Error('missing');
          return await api.fetchImage(url);
        } catch (error) {
          urls.delete(photo.object_path);
          if (error.status === 401) error.stopAll = true;
          throw error;
        }
      },
      onProgress(done, total) { if (!run.cancelled) zipText(`ZIP을 만들고 있어요. ${done}/${total}장`); },
      async onPart(blob, number, isLast) {
        const name = isLast && number === 1 ? `${base}.zip` : `${base}_${number}.zip`;
        saveBlob(blob, name);
        savedParts = number;
        last = { blob, name };
        if (isLast) return;
        await new Promise((resolve, reject) => zipPanel(`${number}번째 ZIP을 저장했어요. 남은 사진이 더 있어요.`, [
          panelButton('다음 ZIP 받기', () => { zipPanel('다음 ZIP을 만들고 있어요.', [cancel()]); resolve(); }, 'action-publish'),
          panelButton('다시 저장', () => saveBlob(blob, name), 'is-quiet'),
          panelButton('그만 받기', () => reject(stopped()), 'is-quiet')
        ]));
        last = null;
      }
    });
    if (!result.saved) { zipPanel('사진을 받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.', [panelButton('닫기', closeZipPanel, 'is-quiet')]); return; }
    const parts = result.parts > 1 ? `ZIP ${result.parts}개` : 'ZIP';
    const missed = result.failed.length ? ` ${result.failed.length}장은 받지 못해서 messages.csv에 ‘받지 못함’으로 적었어요. 잠시 뒤 다시 받아 주세요.` : '';
    const again = last;
    zipPanel(`${parts}에 사진 ${result.saved}장을 담아 저장했어요.${missed} 저장되지 않았으면 ‘다시 저장’을 눌러 주세요.`, [
      ...(again ? [panelButton('다시 저장', () => saveBlob(again.blob, again.name))] : []),
      panelButton('닫기', closeZipPanel, 'is-quiet')
    ]);
  } catch (error) {
    if (error.cancelled) zipPanel(`받기를 멈췄어요.${savedParts ? ` 이미 저장한 ZIP ${savedParts}개는 그대로 있어요.` : ''}`, [panelButton('닫기', closeZipPanel, 'is-quiet')]);
    else if (error.status === 401) { closeZipPanel(); handleError(error); }
    else zipPanel(error.message || 'ZIP을 만들지 못했어요. 다시 시도해 주세요.', [panelButton('닫기', closeZipPanel, 'is-quiet')]);
  } finally { zipping = null; setBusy(false); renderSelection(); }
}

async function savePhoto(photo) {
  if (busy) return;
  setBusy(true);
  try {
    saveBlob(await api.downloadPhoto(photo), `${photo.kind}-${photo.id}.jpg`);
  } catch (error) { handleError(error); }
  finally { setBusy(false); renderSelection(); }
}

async function deleteForever(list) {
  if (busy || !list.length) return;
  const ok = window.confirm(`선택한 사진 ${list.length}장을 완전히 삭제할까요?\n원본과 작은 사진이 저장 공간에서 모두 지워지며, 되돌릴 수 없어요.`);
  if (!ok) return;
  setBusy(true);
  $('#admin-status').textContent = '사진을 완전히 삭제하고 있습니다.';
  let removed = 0;
  try {
    for (let i = 0; i < list.length; i += 50) removed += Number(await api.deletePhotos(list.slice(i, i + 50))) || 0;
    selected.clear();
    await loadPhotos();
    $('#admin-status').textContent = `사진 ${removed}장을 완전히 삭제했습니다.`;
  } catch (error) {
    if (removed) await loadPhotos();
    handleError(error);
  } finally { setBusy(false); renderSelection(); }
}

function detailFor(photo) {
  const detail = make('div', 'admin-selection-detail');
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
    edit.addEventListener('submit', event => {
      event.preventDefault();
      runOnSelection([photo], item => api.managePhoto(item.id, 'details', { caption: caption.value.trim(), category: category.value }), () => '사진 설명을 저장했습니다.', { keepSelection: true });
    });
    detail.append(edit);
  } else if (photo.kind === 'guest') {
    detail.append(make('strong', 'guest-photo-author', photo.uploader_name || '이름 없이 전한 사진'));
    if (photo.message) detail.append(make('p', 'guest-photo-message', photo.message));
    detail.append(make('time', 'guest-photo-date', dateFormat.format(new Date(photo.created_at))));
  } else detail.append(make('p', 'admin-archived-caption', photo.caption || '설명 없는 사진'));
  return detail;
}

// 순서 바꾸기: 맨 앞 · 한 칸 앞 · 한 칸 뒤 · 맨 뒤 · 원하는 자리(번째). 옮긴 뒤에도 펼친 목록과 선택은 그대로입니다.
let moveFunctionReady = true;
const orderKey = photo => [Number(photo.sort_order) || 0, String(photo.id)];
const comesBefore = (a, b) => { const [x, y] = [orderKey(a), orderKey(b)]; return x[0] !== y[0] ? x[0] < y[0] : x[1] < y[1]; };

function orderControls(photo) {
  const at = rows.findIndex(row => row.id === photo.id) + 1;
  const more = !$('#admin-more').hidden;
  const box = make('div', 'admin-order');
  box.append(make('p', 'admin-order-label', `순서 바꾸기 · 지금 ${at}번째${more ? '' : ` (전체 ${rows.length}장)`}`));
  const buttons = make('div', 'admin-order-buttons');
  const first = barButton('맨 앞으로', () => moveTo(photo, 1));
  const up = barButton('앞으로 ↑', () => moveTo(photo, at - 1));
  const down = barButton('뒤로 ↓', () => moveTo(photo, at + 1));
  const last = barButton('맨 뒤로', () => moveTo(photo, Infinity));
  if (at <= 1) first.disabled = up.disabled = true;
  if (at >= rows.length && !more) down.disabled = last.disabled = true;
  buttons.append(first, up, down, last);
  const form = make('form', 'admin-order-form');
  const input = make('input');
  input.type = 'number';
  input.inputMode = 'numeric';
  input.min = '1';
  input.value = String(at);
  input.disabled = busy;
  input.setAttribute('aria-label', '옮길 자리(몇 번째)');
  const go = make('button', 'admin-photo-action', '번째로 옮기기');
  go.type = 'submit';
  go.disabled = busy;
  form.append(input, go);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const position = Math.floor(Number(input.value));
    if (position >= 1) moveTo(photo, position);
  });
  box.append(buttons, form);
  return box;
}

// 서버 함수(supabase/photo-move.sql)가 아직 없을 때: 한 칸씩 여러 번 옮깁니다. 느리지만 결과는 같습니다.
async function stepMove(photo, position) {
  if ((!Number.isFinite(position) || position > rows.length) && !$('#admin-more').hidden) await loadPhotos(false, 1000);
  const from = rows.findIndex(row => row.id === photo.id) + 1;
  const to = Math.min(Math.max(1, Number.isFinite(position) ? position : rows.length), rows.length);
  if (!from || from === to) return to;
  const target = rows[to - 1];
  let steps = Math.abs(to - from);
  // 표지 사진은 목록에 보이지 않지만 순서에는 끼어 있어서, 지나가야 하면 한 번 더 옮깁니다.
  const [low, high] = to < from ? [target, rows[from - 1]] : [rows[from - 1], target];
  if (currentCover && comesBefore(low, currentCover) && comesBefore(currentCover, high)) steps++;
  for (let step = 1; step <= steps; step++) {
    $('#admin-status').textContent = `순서를 옮기고 있습니다. (${step}/${steps})`;
    await api.managePhoto(photo.id, to < from ? 'up' : 'down');
  }
  return to;
}

function revealTile(id) {
  const tile = [...$('#admin-photo-grid').children].find(element => element.dataset.id === id);
  tile?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

async function moveTo(photo, position) {
  if (busy || !rows.some(row => row.id === photo.id)) return;
  setBusy(true);
  $('#admin-status').textContent = '순서를 옮기고 있습니다.';
  try {
    let target = position;
    if (moveFunctionReady) {
      try { target = Number(await api.movePhoto(photo.id, Number.isFinite(position) ? position : 100000)) || position; }
      catch (error) { if (error.code !== 'MOVE_UNAVAILABLE') throw error; moveFunctionReady = false; }
    }
    if (!moveFunctionReady) target = await stepMove(photo, position);
    await loadPhotos(false, Number.isFinite(target) ? target : 0);
    if (!moveFunctionReady) loadCover();
    selected.clear();
    selected.add(photo.id);
    const at = rows.findIndex(row => row.id === photo.id) + 1;
    $('#admin-status').textContent = at ? `${at}번째로 옮겼습니다.` : '순서를 옮겼습니다.';
    revealTile(photo.id);
  } catch (error) {
    await loadPhotos().catch(() => {});
    handleError(error);
  } finally { setBusy(false); renderSelection(); }
}

function renderSelection() {
  const list = selectedPhotos();
  const bar = $('#admin-selection-bar');
  for (const tile of $('#admin-photo-grid').children) {
    const on = selected.has(tile.dataset.id);
    tile.classList.toggle('is-selected', on);
    tile.setAttribute('aria-pressed', String(on));
  }
  $('#admin-select-all').textContent = rows.length && rows.every(photo => selected.has(photo.id)) ? '전체 해제' : '전체 선택';
  $('#admin-select-all').hidden = !rows.length;
  bar.hidden = !list.length || Boolean(zipping);
  if (!list.length || zipping) { bar.replaceChildren(); return; }
  const head = make('div', 'admin-selection-head');
  head.append(make('strong', '', `${list.length}장 선택`), barButton('선택 해제', () => { selected.clear(); renderSelection(); }, 'is-quiet'));
  const actions = make('div', 'admin-photo-actions');
  const [one] = list;
  const archived = $('#show-archived').checked;
  if (list.length === 1) actions.append(barButton('크게 보기', () => openPhoto(one)), barButton('원본 저장 ↓', () => savePhoto(one)));
  if (kind === 'guest') actions.append(barButton('선택한 사진 ZIP으로 받기', () => downloadZip(() => list, '선택'), 'action-publish'));
  if (archived) {
    actions.append(barButton('사진 복원', () => runOnSelection(list, photo => api.managePhoto(photo.id, 'restore'), count => `사진 ${count}장을 복원했습니다.${kind === 'gallery' ? ' 공개하려면 다시 ‘청첩장에 공개’를 눌러 주세요.' : ''}`)));
  } else if (kind === 'gallery') {
    const hidden = list.filter(photo => !photo.published);
    const shown = list.filter(photo => photo.published);
    if (hidden.length) actions.append(barButton('청첩장에 공개', () => runOnSelection(hidden, photo => api.managePhoto(photo.id, 'publish'), count => `사진 ${count}장을 청첩장에 공개했습니다.`, { keepSelection: true }), 'action-publish'));
    if (shown.length) actions.append(barButton('비공개로 전환', () => runOnSelection(shown, photo => api.managePhoto(photo.id, 'hide'), count => `사진 ${count}장을 비공개로 돌렸습니다.`, { keepSelection: true })));
    if (list.length === 1) {
      actions.append(
        barButton('표지로', () => runOnSelection([one], photo => api.managePhoto(photo.id, 'cover'), () => { loadCover(); return '청첩장 표지로 설정했습니다.'; }))
      );
    }
  }
  const order = !archived && kind === 'gallery' && list.length === 1 ? orderControls(one) : null;
  if (!archived) actions.append(barButton('보관함으로', () => runOnSelection(list, photo => api.managePhoto(photo.id, 'archive'), count => `사진 ${count}장을 보관함으로 옮겼습니다. 위의 ‘보관함’ 탭에서 보고 완전 삭제할 수 있어요.`)));
  // 완전 삭제는 보관함 사진과 하객 사진에만 있습니다. 청첩장 갤러리 사진은 보관함으로 옮긴 뒤 지울 수 있어요.
  if (archived || kind === 'guest') actions.append(barButton('완전 삭제', () => deleteForever(list), 'is-danger'));
  bar.replaceChildren(head, ...(list.length === 1 ? [detailFor(one)] : []), ...(order ? [order] : []), actions);
}

function renderPhoto(photo, index) {
  const tile = make('button', 'admin-photo-tile');
  tile.type = 'button';
  tile.dataset.id = photo.id;
  tile.setAttribute('aria-label', `${photo.kind === 'guest' ? photo.uploader_name || '이름 없이 전한 사진' : photo.alt} 선택`);
  const image = make('img');
  // 목록은 작은 사진(.thumb.jpg)으로 보여 주고, 아직 없으면 원본을 씁니다.
  image.src = photo.thumb || photo.src || './assets/favicon.svg';
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  tile.append(image, make('span', 'admin-tile-check'));
  // 갤러리 목록에는 청첩장에 나오는 순서(몇 번째인지)를 사진 위에 적어 둡니다.
  if (photo.kind === 'gallery' && !photo.deleted_at && Number.isInteger(index)) tile.append(make('span', 'admin-tile-order', String(index + 1)));
  const badge = photo.deleted_at ? '보관' : photo.kind === 'gallery' ? (photo.published ? '공개' : '비공개') : '';
  if (badge) tile.append(make('span', `admin-tile-badge${photo.published ? ' is-published' : ''}`, badge));
  tile.addEventListener('click', () => {
    if (busy) return;
    if (selected.has(photo.id)) selected.delete(photo.id); else selected.add(photo.id);
    renderSelection();
  });
  return tile;
}

function handleError(error, target = '#admin-status') {
  if (error.status === 401) { api.saveSession(null); showLogin(error.message); }
  else $(target).textContent = error.message || '처리하지 못했습니다. 다시 시도해 주세요.';
}

async function updateArchiveTabs(generation) {
  const archived = $('#show-archived').checked;
  $('#view-current').setAttribute('aria-pressed', String(!archived));
  $('#view-archived').setAttribute('aria-pressed', String(archived));
  $('#admin-empty p').textContent = archived ? '보관함이 비어 있습니다.' : '아직 담긴 사진이 없습니다.';
  try {
    const count = await api.archivedCount(kind);
    if (generation === listGeneration) $('#archived-count').textContent = count ? String(count) : '';
  } catch { /* 숫자는 없어도 됩니다. */ }
}

// 다시 불러올 때는 '더 보기'로 펼쳐 둔 장수만큼 그대로 받아 오고, 보던 자리(스크롤)도 지킵니다.
// atLeast: 적어도 이만큼은 받아 옵니다(맨 뒤로 옮긴 사진이 목록 밖으로 밀려나지 않도록).
const PAGE_SIZE = 24;
let listKey = '';
async function loadPhotos(append = false, atLeast = 0) {
  const generation = ++listGeneration;
  const archived = $('#show-archived').checked;
  const key = `${kind}:${archived}`;
  const sameList = key === listKey;
  const limit = append ? PAGE_SIZE : Math.max(PAGE_SIZE, sameList ? rows.length : 0, atLeast);
  $('#admin-zip-tool').hidden = kind !== 'guest' || archived;
  $('#admin-status').textContent = '사진을 불러오고 있습니다.';
  try {
    const data = await api.adminPhotos(kind, append ? rows.length : 0, archived, limit);
    if (generation !== listGeneration) return;
    const scrollY = window.scrollY;
    rows = append ? [...rows, ...data.photos] : data.photos;
    listKey = key;
    $('#admin-photo-grid').replaceChildren(...rows.map(renderPhoto));
    if (!append && sameList) window.scrollTo(0, scrollY);
    for (const id of [...selected]) if (!rows.some(photo => photo.id === id)) selected.delete(id);
    renderSelection();
    $('#admin-empty').hidden = rows.length > 0;
    $('#admin-more').hidden = !data.hasMore;
    $('#admin-status').textContent = rows.length ? `${rows.length}장의 사진을 불러왔습니다.` : '';
    updateArchiveTabs(generation);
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

for (const tabKind of ['gallery', 'guest', 'rsvp', 'guestbook', 'accounts']) $(`#tab-${tabKind}`).addEventListener('click', () => {
  if (busy) return;
  kind = tabKind;
  for (const candidate of ['gallery', 'guest', 'rsvp', 'guestbook', 'accounts']) $(`#tab-${candidate}`).setAttribute('aria-pressed', String(candidate === kind));
  $('#admin-upload').hidden = kind !== 'gallery';
  $('#admin-cover').hidden = kind !== 'gallery';
  $('#admin-photo-collection').hidden = !['gallery', 'guest'].includes(kind);
  $('#admin-rsvp').hidden = kind !== 'rsvp';
  $('#admin-guestbook').hidden = kind !== 'guestbook';
  $('#admin-accounts').hidden = kind !== 'accounts';
  if (kind === 'accounts') { listGeneration++; accountsAdmin.open(); return; }
  if (kind === 'rsvp') { listGeneration++; rsvpAdmin.open(); return; }
  if (kind === 'guestbook') { listGeneration++; guestbookAdmin.open(); return; }
  $('#collection-kicker').textContent = kind === 'gallery' ? 'OUR GALLERY' : 'THROUGH THEIR EYES';
  $('#admin-collection-title').textContent = kind === 'gallery' ? '청첩장에 담을 사진' : '하객이 전한 사진';
  $('#collection-description').textContent = kind === 'gallery' ? '공개한 사진은 청첩장 갤러리에 바로 반영됩니다.' : '이 사진과 메시지는 관리자만 확인할 수 있습니다. 사진을 눌러 크게 보거나 저장하세요.';
  loadPhotos();
});
// 예전에 올린 사진에는 갤러리 칸용 작은 사진이 없어서, 원본을 받아 브라우저에서 줄인 뒤 올립니다. 한 번만 누르면 됩니다.
$('#admin-thumbnails').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  const status = $('#admin-thumbnails-status');
  status.textContent = '작은 사진이 없는 사진을 찾고 있어요.';
  let made = 0;
  let failed = 0;
  try {
    const { missing } = await api.photosMissingThumbnail();
    if (!missing.length) { status.textContent = '모든 사진에 작은 사진이 있어요. 더 할 일이 없습니다.'; return; }
    for (const [index, photo] of missing.entries()) {
      status.textContent = `작은 사진을 만들고 있어요. ${missing.length}장 중 ${index + 1}번째…`;
      try {
        await api.uploadThumbnail(photo, await prepareThumbnail(await api.fetchImage(photo.src)));
        made++;
      } catch (error) {
        if (error.status === 401) throw error;
        failed++;
        // 처음부터 계속 실패하면 저장 공간 권한(SQL)이 아직 적용되지 않은 경우가 대부분입니다.
        if (!made && failed >= 3) break;
      }
    }
    status.textContent = !made && failed
      ? '작은 사진을 올리지 못했어요. Supabase SQL Editor에서 supabase/thumbnails.sql을 한 번 실행했는지 확인해 주세요.'
      : failed ? `작은 사진 ${made}장을 만들었어요. ${failed}장은 만들지 못했으니 잠시 뒤 다시 눌러 주세요.` : `작은 사진 ${made}장을 만들었어요. 이제 갤러리가 훨씬 가볍게 열려요.`;
    if (made && ['gallery', 'guest'].includes(kind)) await loadPhotos();
  } catch (error) { handleError(error, '#admin-thumbnails-status'); }
  finally { setBusy(false); }
});
$('#admin-select-all').addEventListener('click', () => {
  if (busy) return;
  const all = rows.length && rows.every(photo => selected.has(photo.id));
  for (const photo of rows) { if (all) selected.delete(photo.id); else selected.add(photo.id); }
  renderSelection();
});
$('#admin-zip-all').addEventListener('click', () => downloadZip(() => api.allAdminPhotos('guest', false)));
$('#admin-refresh').addEventListener('click', () => { if (!busy) loadPhotos(); });
$('#admin-more').addEventListener('click', () => { if (!busy) loadPhotos(true); });
$('#show-archived').addEventListener('change', () => { if (!busy) { selected.clear(); loadPhotos(); } });
// '사진 목록 / 보관함' 탭: 보관함을 누르면 보관한 사진이 썸네일로 나오고, 골라서 복원하거나 완전 삭제할 수 있습니다.
function showArchived(on) {
  if (busy || $('#show-archived').checked === on) return;
  $('#show-archived').checked = on;
  $('#show-archived').dispatchEvent(new Event('change'));
}
$('#view-current').addEventListener('click', () => showArchived(false));
$('#view-archived').addEventListener('click', () => showArchived(true));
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
