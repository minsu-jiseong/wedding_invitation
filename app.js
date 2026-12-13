import { calendarDays, celebrationStatus, countdownTo, createCalendarEvent, formatWeddingDate, weddingParts } from './wedding-utils.js';
import { PhotoApi } from './photo-api.js';
import { initGuestPhotos } from './guest-photos.js';
import { initInvitationMotion } from './motion.js';
import { initRsvp } from './rsvp.js';
import { initGuestbook } from './guestbook.js';

const config = window.WEDDING;
const photoApi = new PhotoApi(window.WEDDING_PHOTOS);
let galleryPhotos = [...config.gallery];
let galleryFilter = '전체';
let motion;
const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);
const make = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

function fillDetails() {
  $$('[data-groom]').forEach(el => { el.textContent = config.groom.name; });
  $$('[data-bride]').forEach(el => { el.textContent = config.bride.name; });
  $$('[data-venue]').forEach(el => { el.textContent = config.venue.name; });
  $$('[data-date-full]').forEach(el => { el.textContent = formatWeddingDate(config.date); });
  $('#venue-address').textContent = config.venue.address;
  $('#venue-detail').textContent = config.venue.detail;
  $('#venue-phone').textContent = `TEL. ${config.venue.phone}`;
  $('#venue-phone').href = `tel:${config.venue.phone.replace(/[^+\d]/g, '')}`;
  $('#venue-map').src = config.venue.mapImage;
  $('#location-source').href = config.venue.officialUrl;
  $('#cover-image').src = config.cover.src;
  $('#cover-image').alt = config.cover.alt;
  $('#cover-image').style.objectPosition = config.cover.position;
  $('#naver-map').href = `https://map.naver.com/p/search/${encodeURIComponent(config.venue.name)}`;
  $('#kakao-map').href = config.venue.kakaoPlaceId ? `https://map.kakao.com/link/map/${config.venue.kakaoPlaceId}` : `https://map.kakao.com/link/search/${encodeURIComponent(config.venue.name)}`;
  $('#google-map').href = `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${config.venue.name} ${config.venue.address}` })}`;
  $('#tmap-map').href = `tmap://search?name=${encodeURIComponent(config.venue.name)}`;

  const { year, month, day } = weddingParts(config.date);
  $('.cover-top .eyebrow').textContent = `${year}. ${String(month).padStart(2, '0')}. ${String(day).padStart(2, '0')} ${new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', weekday: 'short' }).format(new Date(config.date)).toUpperCase()}`;
  $('.cover-year').textContent = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(config.date));
  const monthShort = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', month: 'short' }).format(new Date(config.date));
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', weekday: 'long' }).format(new Date(config.date));
  const coverDate = $('.cover-date');
  coverDate.replaceChildren(document.createTextNode(`${monthShort.toUpperCase()} `), make('span', '', String(day).padStart(2, '0')), document.createTextNode(` ${weekday.toUpperCase()}`));
  $('#calendar-year').textContent = year;
  $('#calendar-month').textContent = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', month: 'long' }).format(new Date(config.date));

  const copy = $('#invitation-copy');
  copy.replaceChildren();
  let paragraph = make('p');
  for (const line of config.invitation) {
    if (!line) { if (paragraph.childNodes.length) copy.append(paragraph); paragraph = make('p'); continue; }
    if (paragraph.childNodes.length) paragraph.append(document.createElement('br'));
    paragraph.append(document.createTextNode(line));
  }
  if (paragraph.childNodes.length) copy.append(paragraph);

  $('#family-list').replaceChildren(...[config.groom, config.bride].map(person => {
    const row = make('p');
    const parents = make('span');
    parents.append(document.createTextNode(`${person.father} `), make('b', '', '·'), document.createTextNode(` ${person.mother}`));
    row.append(parents, make('span', 'relation', `의 ${person.relation}`), make('strong', '', person.name));
    return row;
  }));
}

// 카카오맵 퍼가기 지도가 차단되거나 늦게 실패하면 공식 약도로 대신 보여 줍니다.
function watchKakaoMap() {
  const frame = $('#venue-live-map');
  const container = frame?.querySelector('.root_daum_roughmap');
  if (!frame || !container) return;
  const rendered = () => container.childElementCount > 0;
  if (rendered()) return frame.classList.add('is-ready');
  const observer = new MutationObserver(() => { if (rendered()) { frame.classList.add('is-ready'); observer.disconnect(); } });
  observer.observe(container, { childList: true });
  setTimeout(() => { if (!rendered()) { observer.disconnect(); frame.classList.add('is-fallback'); } }, 9000);
}

function renderCalendar() {
  const { year, month, day } = weddingParts(config.date);
  $('.calendar').setAttribute('aria-label', `${year}년 ${month}월 달력`);
  const days = calendarDays(year, month);
  const rows = [];
  for (let i = 0; i < days.length; i += 7) {
    const row = make('tr');
    for (let j = 0; j < 7; j++) {
      const cell = make('td', j === 0 ? 'sunday' : '');
      const value = days[i + j];
      if (value === day) {
        const selected = make('span', 'wedding-day', value);
        selected.setAttribute('aria-label', `${value}일, 결혼식`);
        cell.append(selected);
      } else if (value) cell.textContent = value;
      row.append(cell);
    }
    rows.push(row);
  }
  $('#calendar-body').replaceChildren(...rows);
}

function updateCountdown() {
  const time = countdownTo(config.date);
  for (const key of ['days', 'hours', 'minutes', 'seconds']) {
    $(`#${key}`).textContent = String(time[key]).padStart(2, '0');
  }
  const status = celebrationStatus(config.date);
  const caption = $('#countdown-caption');
  if (status === 'today') caption.textContent = '오늘, 민수와 지성이 부부가 됩니다.';
  else if (status === 'past') caption.textContent = '함께해 주신 모든 분들께 진심으로 감사드립니다.';
  else {
    caption.replaceChildren(document.createTextNode('민수와 지성의 결혼식이 '), make('strong', '', `${time.days}일`), document.createTextNode(' 남았습니다.'));
  }
}

let toastTimer;
function notify(message) {
  const toast = $('#toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}

async function copyText(text, message) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(text);
    notify(message);
  } catch {
    $('#copy-value').value = text;
    openDialog($('#copy-dialog'));
    $('#copy-value').focus();
    $('#copy-value').select();
  }
}

function openDialog(dialog) {
  dialog.showModal();
  document.body.classList.add('modal-open');
}

const imageDialog = $('#image-dialog');
let activeGallery = null;
function showImage(src, alt, index = null) {
  activeGallery = index;
  $('#dialog-image').src = src;
  $('#dialog-image').alt = alt;
  $('#image-caption').textContent = index === null ? '예식장 공식 약도' : `${index + 1} / ${galleryPhotos.length}`;
  const canNavigate = index !== null && galleryPhotos.length > 1;
  $('#gallery-prev').hidden = !canNavigate;
  $('#gallery-next').hidden = !canNavigate;
  imageDialog.classList.toggle('is-map', index === null);
  imageDialog.lockZoom?.(true);
  if (!imageDialog.open) openDialog(imageDialog);
}

function navigateGallery(direction) {
  if (activeGallery === null || galleryPhotos.length < 2) return;
  const index = (activeGallery + direction + galleryPhotos.length) % galleryPhotos.length;
  const photo = galleryPhotos[index];
  showImage(photo.src, photo.alt || `두 사람의 사진 ${index + 1}`, index);
}

function renderGallery() {
  $('#gallery-grid').replaceChildren();
  $('#gallery-empty').hidden = galleryPhotos.length > 0;
  const categories = ['전체', ...new Set(galleryPhotos.map(photo => photo.category).filter(Boolean))];
  if (!categories.includes(galleryFilter)) galleryFilter = '전체';
  $('#gallery-filters').hidden = categories.length < 2;
  $('#gallery-filters').replaceChildren(...categories.map(category => {
    const button = make('button', '', category);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(galleryFilter === category));
    button.addEventListener('click', () => { galleryFilter = category; renderGallery(); });
    return button;
  }));
  galleryPhotos.forEach((photo, index) => {
    if (galleryFilter !== '전체' && photo.category !== galleryFilter) return;
    const button = make('button');
    button.type = 'button';
    button.setAttribute('aria-label', `${photo.alt || `두 사람의 사진 ${index + 1}`} 크게 보기`);
    const img = make('img');
    img.src = photo.src;
    img.alt = photo.alt || `두 사람의 사진 ${index + 1}`;
    img.loading = 'lazy';
    img.width = 360;
    img.height = 480;
    button.append(img);
    button.addEventListener('click', () => showImage(photo.src, img.alt, index));
    $('#gallery-grid').append(button);
  });
  motion?.refresh();
}

// 관리자 페이지에서 고른 표지 사진을 보여 줍니다. 정해 둔 사진이 없으면 기본 표지를 씁니다.
let coverSettled = false;
function revealCover() {
  if (coverSettled) return;
  coverSettled = true;
  $('.cover').classList.remove('is-cover-pending');
}
function useCover(cover) {
  if (!cover?.src) return revealCover();
  const image = new Image();
  image.onload = () => {
    $('#cover-image').src = cover.src;
    $('#cover-image').alt = cover.alt;
    revealCover();
  };
  image.onerror = revealCover;
  image.src = cover.src;
}
setTimeout(revealCover, 3500);

async function loadCloudGallery() {
  if (!photoApi.configured) return revealCover();
  $('#gallery-retry').hidden = true;
  $('#gallery-status').hidden = false;
  $('#gallery-status').textContent = '사진을 불러오고 있어요.';
  try {
    const photos = await photoApi.publicPhotos();
    galleryPhotos = [...config.gallery, ...photos.filter(photo => !photo.is_cover)];
    renderGallery();
    useCover(photos.find(photo => photo.is_cover));
    $('#gallery-status').hidden = true;
  } catch {
    revealCover();
    $('#gallery-status').textContent = '사진을 불러오지 못했어요. 잠시 후 다시 확인해 주세요.';
    $('#gallery-retry').hidden = false;
  }
}

function renderContacts() {
  const contacts = config.contacts.filter(contact => contact.label && contact.phone);
  if (!contacts.length) return;
  $('#contact-button').hidden = false;
  contacts.forEach(contact => {
    const row = make('div', 'contact-row');
    const actions = make('div', 'contact-actions');
    for (const [scheme, label] of [['tel', '전화'], ['sms', '문자']]) {
      const link = make('a', '', label);
      link.href = `${scheme}:${contact.phone.replace(/[^+\d]/g, '')}`;
      link.setAttribute('aria-label', `${contact.label}에게 ${label}하기`);
      actions.append(link);
    }
    row.append(make('span', '', contact.label), actions);
    $('#contact-list').append(row);
  });
}

function renderAccounts() {
  const accounts = config.accounts.filter(account => account.side && account.holder && account.bank && account.number);
  if (!accounts.length) return;
  $('#accounts').hidden = false;
  for (const side of new Set(accounts.map(account => account.side))) {
    const details = make('details');
    const summary = make('summary', '', `${side} 계좌번호`);
    const plus = make('span', 'details-plus');
    plus.setAttribute('aria-hidden', 'true');
    summary.append(plus);
    details.append(summary);
    accounts.filter(account => account.side === side).forEach(account => {
      const row = make('div', 'account-row');
      const info = make('div', '', account.holder);
      info.append(make('small', '', `${account.bank} ${account.number}`));
      const button = make('button', '', '복사');
      button.type = 'button';
      button.setAttribute('aria-label', `${account.holder} 계좌번호 복사`);
      button.addEventListener('click', () => copyText(`${account.bank} ${account.number}`, '계좌번호를 복사했습니다.'));
      row.append(info, button);
      details.append(row);
    });
    $('#account-list').append(details);
  }
}

function setupExtras() {
  const notices = (config.notices || []).filter(notice => notice.title && notice.content);
  $('#notices').hidden = !notices.length;
  for (const notice of notices) {
    const details = make('details');
    const summary = make('summary', '', notice.title);
    const plus = make('span', 'details-plus');
    plus.setAttribute('aria-hidden', 'true');
    summary.append(plus);
    details.append(summary, make('p', '', notice.content));
    $('#notice-list').append(details);
  }
  if (!config.music?.src) return;
  const source = new URL(config.music.src, document.baseURI);
  if (!['http:', 'https:'].includes(source.protocol)) return;
  const audio = new Audio(source.href);
  audio.loop = true;
  audio.preload = 'none';
  const button = $('#music-toggle');
  button.hidden = false;
  function update() {
    button.setAttribute('aria-pressed', String(!audio.paused));
    button.setAttribute('aria-label', audio.paused ? '배경음악 재생' : '배경음악 일시정지');
  }
  button.addEventListener('click', async () => {
    if (audio.paused) {
      try { await audio.play(); } catch { notify('음악을 불러오지 못했어요. 잠시 후 다시 눌러 주세요.'); }
    } else audio.pause();
    update();
  });
  audio.addEventListener('play', update);
  audio.addEventListener('pause', update);
}

function setupActions() {
  $('#calendar-button').addEventListener('click', () => {
    const blob = new Blob([createCalendarEvent(config)], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = make('a');
    link.href = url;
    link.download = '민수와-지성-결혼식.ics';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    notify('다운로드한 일정 파일을 열어 캘린더에 저장해 주세요.');
  });
  const shareUrl = () => { const url = new URL(window.location.href); url.hash = ''; url.search = ''; return url.href; };
  $('#copy-address').addEventListener('click', () => copyText(`${config.venue.address} ${config.venue.detail}`, '예식장 주소를 복사했습니다.'));
  $('#copy-link').addEventListener('click', () => copyText(shareUrl(), '청첩장 링크를 복사했습니다.'));
  $('#share-button').addEventListener('click', async () => {
    const data = { title: '민수와 지성의 결혼식에 초대합니다', text: `${formatWeddingDate(config.date)} · ${config.venue.name}`, url: shareUrl() };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      try { await navigator.share(data); } catch (error) {
        if (error.name !== 'AbortError') await copyText(data.url, '청첩장 링크를 복사했습니다.');
      }
    } else await copyText(data.url, '청첩장 링크를 복사했습니다.');
  });
  $('#map-button').addEventListener('click', () => showImage(config.venue.mapImage, $('#venue-map').alt));
  $$('[data-open-venue-map]').forEach(button => button.addEventListener('click', () => showImage(config.venue.mapImage, $('#venue-map').alt)));
  watchKakaoMap();
  // 크게 보기 창에서는 확대를 막습니다: 두 손가락 확대, 두 번 탭 확대 모두.
  const viewport = document.querySelector('meta[name="viewport"]');
  const baseViewport = viewport?.content;
  const lockZoom = locked => { if (viewport) viewport.content = locked ? `${baseViewport}, maximum-scale=1, user-scalable=no` : baseViewport; };
  const blockPinch = event => { if (imageDialog.open && (event.touches?.length > 1 || event.scale !== undefined && event.scale !== 1)) event.preventDefault(); };
  imageDialog.addEventListener('touchmove', blockPinch, { passive: false });
  for (const type of ['gesturestart', 'gesturechange']) imageDialog.addEventListener(type, event => event.preventDefault());
  let lastTap = 0;
  imageDialog.addEventListener('touchend', event => {
    const now = event.timeStamp;
    if (now - lastTap < 320 && !event.target.closest('button')) event.preventDefault();
    lastTap = now;
  }, { passive: false });
  imageDialog.addEventListener('close', () => lockZoom(false));
  imageDialog.lockZoom = lockZoom;
  $('#gallery-prev').addEventListener('click', () => navigateGallery(-1));
  $('#gallery-next').addEventListener('click', () => navigateGallery(1));
  imageDialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); navigateGallery(-1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); navigateGallery(1); }
  });
  let swipeStart;
  imageDialog.addEventListener('touchstart', event => { const touch = event.changedTouches[0]; swipeStart = { x: touch.clientX, y: touch.clientY }; }, { passive: true });
  imageDialog.addEventListener('touchend', event => {
    if (!swipeStart || activeGallery === null) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipeStart.x;
    const dy = touch.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) navigateGallery(dx < 0 ? 1 : -1);
  }, { passive: true });
  for (const [dialogId, closeId] of [['image-dialog', 'image-close'], ['contact-dialog', 'contact-close'], ['copy-dialog', 'copy-close']]) {
    const dialog = $(`#${dialogId}`);
    $(`#${closeId}`).addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { if (!$('dialog[open]')) document.body.classList.remove('modal-open'); });
  }
  $('#contact-button').addEventListener('click', () => openDialog($('#contact-dialog')));
}

fillDetails();
renderCalendar();
renderGallery();
loadCloudGallery();
$('#gallery-retry').addEventListener('click', loadCloudGallery);
const guestApi = initGuestPhotos(window.WEDDING_PHOTOS);
initRsvp(guestApi, config);
initGuestbook(guestApi, config);
renderContacts();
renderAccounts();
setupExtras();
setupActions();
updateCountdown();
setInterval(updateCountdown, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) updateCountdown(); });
motion = initInvitationMotion();
