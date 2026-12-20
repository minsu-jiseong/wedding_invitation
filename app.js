import { calendarDays, celebrationStatus, countdownTo, formatWeddingDate, weddingParts } from './wedding-utils.js';
import { browserStorage, PhotoApi } from './photo-api.js';
import { initInvitationMotion } from './motion.js';
import { initRsvp } from './rsvp.js';

// 새로 열거나 새로고침하면 항상 표지 맨 위에서 시작합니다.
// 아이폰(사파리, 아이폰용 크롬)은 처음 한 번 맨 위로 올려도 사진이 늦게 들어오거나 이전 위치를
// 되살리면서 뒤늦게 아래로 내려가곤 합니다. 그래서 손님이 화면을 직접 만지기 전까지는
// 몇 초 동안 페이지가 움직이면 다시 맨 위로 돌려 둡니다. 손님이 만지면 그때부터는 손대지 않습니다.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
(function holdAtTop() {
  if (location.hash) return;
  const toTop = () => { if (window.scrollY !== 0) window.scrollTo({ top: 0, behavior: 'instant' }); };
  const events = ['touchstart', 'pointerdown', 'wheel', 'keydown'];
  const stop = () => {
    window.removeEventListener('scroll', toTop);
    events.forEach(type => window.removeEventListener(type, stop, true));
  };
  toTop();
  window.addEventListener('scroll', toTop, { passive: true });
  events.forEach(type => window.addEventListener(type, stop, { capture: true, passive: true }));
  window.addEventListener('load', () => { toTop(); setTimeout(stop, 2500); }, { once: true });
  window.addEventListener('pageshow', event => { if (!event.persisted) toTop(); });
})();
import { initGuestbook } from './guestbook.js';

const config = window.WEDDING;
const photoApi = new PhotoApi(window.WEDDING_PHOTOS, { urlCache: browserStorage('guest') });
let galleryPhotos = [...config.gallery];
// 갤러리는 처음에 9장만 보여 주고 '더 보기'로 나머지를 펼칩니다(사진을 덜 받아 빠릅니다).
const GALLERY_FIRST = 9;
let galleryExpanded = false;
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
  $('#cover-image').style.objectPosition = config.cover.position;
  $('#naver-map').href = `https://map.naver.com/p/search/${encodeURIComponent(config.venue.name)}`;
  $('#kakao-map').href = config.venue.kakaoPlaceId ? `https://map.kakao.com/link/map/${config.venue.kakaoPlaceId}` : `https://map.kakao.com/link/search/${encodeURIComponent(config.venue.name)}`;
  $('#google-map').href = `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${config.venue.name} ${config.venue.address}` })}`;
  $('#tmap-map').href = `tmap://search?name=${encodeURIComponent(config.venue.name)}`;

  const { year, month, day } = weddingParts(config.date);
  // 표지 아래쪽 날짜 줄: - Sat, May 1, 2027 -
  const englishDate = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(config.date));
  $('#cover-dateline').textContent = `- ${englishDate} -`;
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

function whenNear(element, margin) {
  if (!('IntersectionObserver' in window)) return Promise.resolve();
  return new Promise(resolve => {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      resolve();
    }, { rootMargin: margin + 'px 0px' });
    observer.observe(element);
  });
}

// 약도를 먼저 보여 주고, 카카오맵이 준비된 후에만 지도로 바꿉니다.
async function watchKakaoMap() {
  const frame = $('#venue-live-map');
  const iframe = frame.querySelector('iframe');
  await whenNear(frame, 1200);
  iframe.addEventListener('load', () => {
    const container = iframe.contentDocument?.querySelector('.root_daum_roughmap');
    if (!container) return;
    const ready = () => {
      if (!container.querySelector('.wrap_map')) return;
      observer.disconnect();
      const resize = () => { iframe.style.height = container.offsetHeight + 'px'; };
      resize();
      if ('ResizeObserver' in window) new ResizeObserver(resize).observe(container);
      frame.classList.add('is-ready');
    };
    const observer = new MutationObserver(ready);
    observer.observe(container, { childList: true, subtree: true });
    ready();
    setTimeout(() => observer.disconnect(), 9000);
  }, { once: true });
  iframe.src = iframe.dataset.src;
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
  // 남은 날짜 문장은 두지 않고, 결혼식 당일과 그 뒤에만 한 줄을 보여 줍니다.
  if (status === 'today') caption.textContent = '오늘, 민수와 지성이 부부가 됩니다.';
  else if (status === 'past') caption.textContent = '함께해 주신 모든 분들께 진심으로 감사드립니다.';
  caption.hidden = status !== 'today' && status !== 'past';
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
// 배포 중 캐시 파일이 누락되거나 WebP를 표시할 수 없는 브라우저에서는 서명 주소로 한 번만 재시도합니다.
function setPhoto(image, photo, small = false) {
  image.onerror = null;
  const src = small && photo.thumb ? photo.thumb : photo.src;
  if (photo.cached) {
    image.onerror = async () => {
      image.onerror = null;
      try {
        photo.fallback ??= photoApi.signPublicPhotos([photo]);
        const [replacement] = await photo.fallback;
        if (!replacement?.src) throw new Error();
        Object.assign(photo, { src: replacement.src, thumb: replacement.thumb, cached: false });
        if (image.getAttribute('src') === src) setPhoto(image, photo, small);
      } catch {
        delete photo.fallback;
        $('#gallery-status').hidden = false;
        $('#gallery-status').textContent = '일부 사진을 불러오지 못했어요.';
        $('#gallery-retry').hidden = false;
      }
    };
  }
  image.src = src;
}

function showImage(src, alt, index = null) {
  activeGallery = index;
  setPhoto($('#dialog-image'), index === null ? { src } : galleryPhotos[index]);
  $('#dialog-image').alt = alt;
  $('#image-caption').textContent = index === null ? '예식장 공식 약도' : `${index + 1} / ${galleryPhotos.length}`;
  const canNavigate = index !== null && galleryPhotos.length > 1;
  $('#gallery-prev').hidden = !canNavigate;
  $('#gallery-next').hidden = !canNavigate;
  imageDialog.classList.toggle('is-map', index === null);
  $('#dialog-image').draggable = index === null;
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
  // 분류 버튼 없이 모든 사진을 한 번에 보여 줍니다.
  const shown = galleryPhotos.map((photo, index) => ({ photo, index }));
  $('#gallery-more').hidden = galleryExpanded || shown.length <= GALLERY_FIRST;
  shown.slice(0, galleryExpanded ? shown.length : GALLERY_FIRST).forEach(({ photo, index }) => {
    const button = make('button');
    button.type = 'button';
    button.setAttribute('aria-label', `${photo.alt || `두 사람의 사진 ${index + 1}`} 크게 보기`);
    const img = make('img');
    // 목록에는 작은 사진을 쓰고 눌렀을 때만 확대용 사진을 받습니다.
    img.draggable = false;
    img.loading = 'lazy';
    img.decoding = 'async';
    setPhoto(img, photo, true);
    img.alt = photo.alt || `두 사람의 사진 ${index + 1}`;
    img.width = 360;
    img.height = 480;
    button.append(img);
    button.addEventListener('click', () => showImage(photo.src, img.alt, index));
    $('#gallery-grid').append(button);
  });
  motion?.refresh();
}

// 공개 목록에서 확인한 현재 표지만 보여 주고, 표지가 없으면 기본 배경을 유지합니다.
let coverSettled = false;
let finishCoverReady;
const coverReady = new Promise(resolve => { finishCoverReady = resolve; });
const coverLoader = $('.cover-loader');

async function revealCover() {
  if (coverSettled) return;
  coverSettled = true;
  clearTimeout(coverTimeout);
  if (!coverLoader.hidden) {
    if (matchMedia('(prefers-reduced-motion: no-preference)').matches && coverLoader.animate) {
      await coverLoader.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease-out' }).finished.catch(() => {});
    }
    coverLoader.hidden = true;
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
  $('.cover').classList.remove('is-cover-pending');
  finishCoverReady();
}
async function useCover(cover, retry, preview = false) {
  // A timed-out opening keeps its plain fallback instead of changing photographs
  // underneath handwriting that has already started.
  if (coverSettled && !retry) return;
  if (!cover?.src) return revealCover();
  const image = $('#cover-image');
  image.fetchPriority = 'high';
  image.loading = 'eager';
  image.decoding = 'async';
  image.src = cover.src;
  image.alt = cover.alt || '';
  try {
    if (image.decode) await image.decode();
    else await new Promise((resolve, reject) => {
      if (image.complete) return image.naturalWidth ? resolve() : reject(new Error('Cover unavailable'));
      image.onload = resolve;
      image.onerror = reject;
    });
    if (coverSettled && !retry) return;
    image.hidden = false;
    $('.cover').classList.add('has-cover-photo');
    // Let the decoded photograph paint before inserting the animated SVG.
    requestAnimationFrame(() => requestAnimationFrame(revealCover));
    return true;
  } catch {
    if (coverSettled && !retry) return;
    image.hidden = true;
    image.removeAttribute('src');
    if (preview) return false;
    revealCover();
  }
}
// 느린 연결에서도 사진을 기다리되, 응답이 멈추면 기존 기본 표지로 진행합니다.
const coverTimeout = setTimeout(revealCover, 10000);

async function loadCloudGallery(retry = false) {
  if (!photoApi.configured) return revealCover();
  $('#gallery-retry').hidden = true;
  $('#gallery-status').hidden = false;
  $('#gallery-status').textContent = '사진을 불러오고 있어요.';
  try {
    const rows = await photoApi.publicPhotoRows();
    const cover = rows.find(photo => photo.is_cover);
    const preview = $('link[data-cover-id]');
    // 배포 직후 표지가 바뀌거나 미리보기가 깨진 경우에만 저장소의 원본을 요청합니다.
    let usedPreview = false;
    if (cover && preview?.dataset.coverId === cover.id && (!coverSettled || retry)) {
      usedPreview = await useCover({ src: preview.href, alt: cover.caption || '민수와 지성의 사진' }, retry, true);
    }
    if (cover && !usedPreview && (!coverSettled || retry)) {
      const [original] = await photoApi.signPublicPhotos([cover]);
      await useCover(original, retry);
    } else if (!cover) {
      revealCover();
    }

    // 표지와 경쟁하지 않도록 갤러리 근처에서만 나머지 사진 주소를 발급받습니다.
    const gallery = rows.filter(photo => !photo.is_cover);
    if (gallery.length && !galleryPhotos.length) {
      // 사진을 받기 전에 자리를 잡아 두어 아래쪽 내용이 밀리지 않게 합니다.
      $('#gallery-empty').hidden = true;
      const slots = gallery.slice(0, GALLERY_FIRST).map(() => make('span', 'gallery-placeholder'));
      $('#gallery-grid').replaceChildren(...slots);
    }
    await whenNear($('#gallery'), 1000);
    galleryPhotos = [...config.gallery, ...await photoApi.displayPhotos(gallery)];
    renderGallery();
    $('#gallery-status').hidden = true;
  } catch {
    revealCover();
    renderGallery();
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

// 마음 전하실 곳: 신랑 측·신부 측을 접어 두고, 누르면 펼쳐집니다. 계좌번호가 비어 있는 줄은 보이지 않습니다.
// 복사할 때는 은행 이름과 숫자만 담습니다(하이픈 없이). 은행 앱 대부분이 붙여 넣은 글에서 은행과 계좌를 바로 알아봅니다.
// 계좌는 관리자 페이지에서 저장한 값(Supabase)을 먼저 쓰고, 아직 저장한 적이 없거나 연결이 안 되면 wedding.config.js 값을 씁니다.
// 관리자가 숨긴 계좌가 잠깐이라도 보이지 않도록, 받아 온 뒤에 한 번만 그립니다(아래쪽 섹션이라 기다림이 보이지 않습니다).
async function loadAccounts() {
  let list = config.accounts;
  try {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000));
    const data = await Promise.race([guestApi.giftAccounts(), timeout]);
    if (data?.configured && Array.isArray(data.items)) list = data.items;
  } catch { /* 계좌 설정 전이거나 연결이 불안정하면 기본 계좌를 보여 줍니다. */ }
  renderAccounts(list);
}

function renderAccounts(list) {
  const accounts = list.filter(account => account.side && account.holder && account.bank && String(account.number || '').trim());
  $('#account-list').replaceChildren();
  $('#accounts').hidden = !accounts.length;
  if (!accounts.length) return;
  const copyIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
  for (const side of new Set(accounts.map(account => account.side))) {
    const details = make('details', 'account-group');
    const summary = make('summary', '', `${side}에게`);
    const chevron = make('span', 'account-chevron');
    chevron.setAttribute('aria-hidden', 'true');
    summary.append(chevron);
    details.append(summary);
    const body = make('div', 'account-body');
    accounts.filter(account => account.side === side).forEach(account => {
      const card = make('div', 'account-card');
      const line = make('p', 'account-line');
      const who = make('span', 'account-holder', account.holder);
      if (account.role) who.prepend(make('small', 'account-role', account.role));
      line.append(who, make('span', 'account-number', `${account.bank} ${account.number}`));
      const button = make('button', 'account-copy');
      button.type = 'button';
      button.innerHTML = `<span>계좌번호 복사하기</span>${copyIcon}`;
      button.setAttribute('aria-label', `${account.holder} ${account.bank} 계좌번호 복사하기`);
      button.addEventListener('click', () => copyText(`${account.bank} ${String(account.number).replace(/[^0-9]/g, '')}`, '계좌번호를 복사했습니다.'));
      card.append(line, button);
      body.append(card);
    });
    details.append(body);
    $('#account-list').append(details);
  }
}

// 글씨를 다 쓸 때까지는 페이지를 움직일 수 없습니다(다 쓰면 풀림). 글씨가 사라지면 'lettering-gone' 신호를 보내
// 그 뒤에 참석 의사 팝업이 뜹니다(rsvp.js, wedding.config.js의 rsvp.delay).
const scrollKeys = new Set([' ', 'Spacebar', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End']);
const blockScroll = event => { if (event.type !== 'keydown' || scrollKeys.has(event.key)) event.preventDefault(); };
const lockTypes = ['touchmove', 'wheel', 'keydown'];
function finishLettering() {
  const root = document.documentElement;
  if (root.classList.contains('lettering-lock')) {
    root.classList.remove('lettering-lock');
    lockTypes.forEach(type => window.removeEventListener(type, blockScroll, { capture: true }));
  }
  if (root.dataset.lettering === 'pending') root.dataset.lettering = 'written';
}
function letteringGone() {
  finishLettering();
  const root = document.documentElement;
  if (root.dataset.lettering === 'gone') return;
  // 모션 감소나 애니메이션 중단 시에도 글씨와 배경을 실제로 숨긴 후에만 팝업 대기를 시작합니다.
  for (const layer of $$('.cover-lettering, .cover-dim')) layer.hidden = true;
  root.dataset.lettering = 'gone';
  window.dispatchEvent(new Event('lettering-gone'));
}

function waitForAnimation(element, name) {
  return new Promise(resolve => {
    const onEnd = event => {
      if (event.target !== element || event.animationName !== name) return;
      element.removeEventListener('animationend', onEnd);
      resolve();
    };
    element.addEventListener('animationend', onEnd);
  });
}

function lockUntilWritten() {
  const root = document.documentElement;
  root.classList.add('lettering-lock');
  lockTypes.forEach(type => window.addEventListener(type, blockScroll, { capture: true, passive: false }));
}

// 붓의 경로를 글자 윤곽 안에서만 보여 주어 가는 획과 붓결을 살립니다.
async function startLettering() {
  const box = $('#cover-lettering');
  if (!box || location.hash) return letteringGone();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 참석 가능 여부가 사진보다 먼저 도착해도 팝업은 표지 연출이 끝날 때까지 기다립니다.
  document.documentElement.dataset.lettering = 'pending';
  const lettering = fetch('./assets/cover-lettering.svg')
    .then(response => response.ok ? response.text() : null)
    .catch(() => null);
  await coverReady;

  // 사진이 표시되기 전에 SVG를 준비하되, 화면에 넣는 순간부터 필기가 시작됩니다.
  const timeout = setTimeout(() => {
    box.replaceChildren();
    letteringGone();
  }, 10000);
  try {
    const source = await lettering;
    if (!source || document.documentElement.dataset.lettering !== 'pending') return;
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
    const pen = svg.querySelector('path[clip-path]');
    if (!pen) return;
    if (!still) lockUntilWritten();
    box.replaceChildren(svg);
    if (still) {
      // 쓰기 2.8초와 사라지는 구간 1.4초 동안 움직임 없이 글씨를 보여 줍니다.
      await new Promise(resolve => setTimeout(resolve, 4200));
      return;
    }

    await waitForAnimation(pen, 'lettering-write');
    finishLettering();
    $('.cover').classList.add('lettering-done');
    await waitForAnimation(box, 'lettering-out');
  } catch {
    box.replaceChildren();
  } finally {
    clearTimeout(timeout);
    letteringGone();
  }
}

function setupExtras() {
  $('#gallery-more').addEventListener('click', () => { galleryExpanded = true; renderGallery(); });
  // 안내사항: 위쪽 탭을 누르거나 옆으로 밀어서 한 장씩 봅니다.
  const notices = (config.notices || []).filter(notice => notice.title && notice.content);
  $('#notices').hidden = !notices.length;
  const track = $('#notice-list');
  const tabs = notices.map((notice, index) => {
    const card = make('article', 'notice-card');
    card.id = `notice-${index}`;
    card.setAttribute('role', 'tabpanel');
    card.setAttribute('aria-label', notice.title);
    card.append(make('h3', '', notice.title), make('p', '', notice.content));
    track.append(card);
    const tab = make('button', 'notice-tab', notice.title);
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', card.id);
    tab.addEventListener('click', () => track.scrollTo({ left: index * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    return tab;
  });
  $('#notice-tabs').replaceChildren(...tabs);
  $('#notice-tabs').hidden = notices.length < 2;
  const current = () => Math.min(Math.max(Math.round(track.scrollLeft / Math.max(track.clientWidth, 1)), 0), notices.length - 1);
  const showCurrent = () => tabs.forEach((tab, index) => tab.setAttribute('aria-selected', String(index === current())));
  track.addEventListener('scroll', () => requestAnimationFrame(showCurrent), { passive: true });
  track.addEventListener('keydown', event => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (step) tabs[Math.min(Math.max(current() + step, 0), tabs.length - 1)]?.click();
  });
  if (notices.length) showCurrent();
  // 오른쪽 아래 '맨 위로' 버튼: 표지를 지나면 보입니다.
  const top = $('#top-floating');
  if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => { top.hidden = entry.isIntersecting; }).observe($('.cover'));
  top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  if (!config.music?.src) return;
  const source = new URL(config.music.src, document.baseURI);
  if (!['http:', 'https:'].includes(source.protocol)) return;
  const audio = new Audio();
  audio.preload = 'none';
  audio.loop = true;
  audio.src = source.href;
  const button = $('#music-toggle');
  button.hidden = false;
  // 자동재생은 표지 표시 후 시도하고 첫 터치·클릭·키 입력에는 즉시 반응합니다.
  // 손님이 직접 끈 뒤에는 다시 켜지 않고, 화면이 가려지면 멈췄다가 돌아오면 이어서 재생합니다.
  let userPaused = false;
  let wantPlay = true;
  const unlockEvents = ['pointerdown', 'touchend', 'click', 'keydown'];
  function update() {
    button.setAttribute('aria-pressed', String(!audio.paused));
    button.setAttribute('aria-label', audio.paused ? '배경음악 재생' : '배경음악 일시정지');
  }
  function stopListening() { unlockEvents.forEach(type => window.removeEventListener(type, onGesture, true)); }
  async function tryPlay() {
    if (!wantPlay || userPaused || document.hidden || !audio.paused) return;
    try { await audio.play(); stopListening(); } catch { /* 브라우저가 막음: 첫 터치를 기다립니다. */ }
  }
  function onGesture(event) {
    if (event.target instanceof Element && event.target.closest('#music-toggle')) return;
    tryPlay();
  }
  unlockEvents.forEach(type => window.addEventListener(type, onGesture, { capture: true, passive: true }));
  coverReady.then(tryPlay);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (!audio.paused) { audio.pause(); wantPlay = true; } }
    else tryPlay();
  });
  button.addEventListener('click', async () => {
    if (audio.paused) {
      userPaused = false;
      wantPlay = true;
      try { await audio.play(); stopListening(); } catch { notify('음악을 불러오지 못했어요. 잠시 후 다시 눌러 주세요.'); }
    } else {
      userPaused = true;
      wantPlay = false;
      stopListening();
      audio.pause();
    }
    update();
  });
  audio.addEventListener('play', update);
  audio.addEventListener('pause', update);
  update();
}

function setupActions() {
  // 표지, 갤러리, 확대 사진에만 적용해 약도와 일반 링크의 기본 동작을 유지합니다.
  for (const type of ['contextmenu', 'dragstart']) {
    document.addEventListener(type, event => {
      if (event.target.closest?.('.cover, #gallery-grid button, #image-dialog:not(.is-map) figure')) {
        event.preventDefault();
      }
    });
  }

  const shareUrl = () => { const url = new URL(window.location.href); url.hash = ''; url.search = ''; return url.href; };
  $('#copy-address').addEventListener('click', () => copyText(`${config.venue.address} ${config.venue.detail}`, '예식장 주소를 복사했습니다.'));
  $('#copy-link').addEventListener('click', () => copyText(shareUrl(), '청첩장 링크를 복사했습니다.'));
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

startLettering();
fillDetails();
renderCalendar();
renderGallery();
loadCloudGallery();
$('#gallery-retry').addEventListener('click', () => loadCloudGallery(true));
// 참석 응답과 방명록은 하객 사진과 같은 익명 연결을 씁니다. 사진 올리기는 upload.html에서 합니다.
const guestApi = new PhotoApi(window.WEDDING_PHOTOS, { storage: browserStorage('guest') });
initRsvp(guestApi, config);
// 계좌와 방명록은 하단에 가까워진 방문자만 조회합니다.
whenNear($('#guestbook'), 1500).then(() => {
  initGuestbook(guestApi, config);
  loadAccounts();
});
renderContacts();
setupExtras();
setupActions();
updateCountdown();
setInterval(updateCountdown, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) updateCountdown(); });
motion = initInvitationMotion();
