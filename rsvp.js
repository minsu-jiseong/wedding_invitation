export function validateRsvp(values) {
  if (!values.name?.trim() || values.name.trim().length > 40) return '성함을 40자 이내로 입력해 주세요.';
  if (typeof values.attending !== 'boolean' || !['groom', 'bride'].includes(values.side)) return '참석 여부와 신랑 측·신부 측을 선택해 주세요.';
  if (!Number.isInteger(values.partySize) || (values.attending ? values.partySize < 1 || values.partySize > 10 : values.partySize !== 0)) return '참석 인원은 본인을 포함해 1~10명으로 선택해 주세요.';
  if ((values.message || '').length > 300) return '메시지는 300자 이내로 입력해 주세요.';
  if (values.consent !== true) return '응답 전달 동의 항목을 확인해 주세요.';
  return '';
}

export async function submitRsvp(api, values) {
  const error = validateRsvp(values);
  if (error) throw new Error(error);
  return api.rpc('submit_wedding_rsvp', {
    p_name: values.name.trim(), p_attending: values.attending, p_side: values.side,
    p_party_size: values.partySize, p_message: (values.message || '').trim(), p_consent: values.consent
  });
}

export function initRsvp(api, config) {
  const $ = selector => document.querySelector(selector);
  const dialog = $('#rsvp-dialog');
  const form = $('#rsvp-form');
  const trigger = $('#rsvp-open');
  // 자동 팝업을 닫았거나 이미 답했어도 언제든 참석 의사를 전할 수 있게, 화면 아래에 떠 있는 버튼을 둡니다.
  // 표지와 참석 의사 칸·맨 아래 공유 버튼이 보일 때는 겹치지 않게 숨깁니다.
  const floating = $('#rsvp-floating');
  const covered = new Set();
  function syncFloating() {
    if (!floating) return;
    floating.querySelector('span').textContent = trigger.textContent;
    floating.hidden = !available || covered.size > 0;
  }
  if (floating && 'IntersectionObserver' in window) {
    const watcher = new IntersectionObserver(entries => {
      for (const entry of entries) { if (entry.isIntersecting) covered.add(entry.target); else covered.delete(entry.target); }
      syncFloating();
    });
    for (const target of [$('.cover'), $('#rsvp'), $('.footer')].filter(Boolean)) watcher.observe(target);
  }
  const receiptKey = `wedding:rsvp:${api.base}:sent`;
  const dismissKey = `wedding:rsvp:${api.base}:dismissed`;
  let available = false;
  let busy = false;
  let autoTimer;
  let generation = 0;

  function stored(kind, key, value) {
    try {
      const storage = kind === 'session' ? sessionStorage : localStorage;
      if (value !== undefined) storage.setItem(key, value);
      return storage.getItem(key);
    } catch { return null; }
  }
  function setView(view) {
    $('#rsvp-intro').hidden = view !== 'intro';
    form.hidden = view !== 'form';
    $('#rsvp-success').hidden = view !== 'success';
    $('#rsvp-dialog-title').textContent = view === 'form' ? '참석 의사 전하기' : view === 'success' ? '답변을 소중히 받았습니다' : '참석 의사 체크';
    $('#rsvp-dialog-description').hidden = view === 'success';
    $('#rsvp-error').textContent = '';
    dialog.scrollTop = 0;
  }
  function updateParty() {
    const declined = form.elements.attending.value === 'no';
    $('#rsvp-party-group').hidden = declined;
    form.elements.partySize.disabled = declined;
  }
  async function showForm() {
    setView('form');
    if (!api.session) return;
    const ticket = ++generation;
    try {
      const previous = await api.rpc('my_wedding_rsvp', {});
      if (!previous || !dialog.open || ticket !== generation || busy) return;
      form.elements.guestName.value = previous.guest_name;
      form.elements.attending.value = previous.attending ? 'yes' : 'no';
      form.elements.side.value = previous.side;
      form.elements.partySize.value = String(previous.party_size || 1);
      form.elements.message.value = previous.message || '';
      updateParty();
    } catch { /* A saved receipt is optional; the same account can still submit an update. */ }
  }
  function open(intro = false) {
    if (!available || dialog.open) return;
    setView(intro ? 'intro' : 'form');
    dialog.showModal();
    document.body.classList.add('modal-open');
    if (!intro) showForm();
  }
  function close() { if (dialog.open) dialog.close(); }
  for (const id of ['rsvp-close', 'rsvp-later', 'rsvp-done']) $(`#${id}`).addEventListener('click', close);
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  dialog.addEventListener('close', () => {
    generation++;
    stored('session', dismissKey, '1');
    if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
  });
  $('#rsvp-start').addEventListener('click', showForm);
  $('#rsvp-edit').addEventListener('click', showForm);
  trigger.addEventListener('click', () => open());
  floating?.addEventListener('click', () => open());
  form.elements.attending.forEach(radio => radio.addEventListener('change', updateParty));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !available || !form.reportValidity()) return;
    const values = {
      name: form.elements.guestName.value.trim(), attending: form.elements.attending.value === 'yes',
      side: form.elements.side.value, partySize: form.elements.attending.value === 'yes' ? Number(form.elements.partySize.value) : 0,
      message: form.elements.message.value.trim(), consent: form.elements.consent.checked
    };
    const invalid = validateRsvp(values);
    if (invalid) { $('#rsvp-error').textContent = invalid; return; }
    busy = true;
    generation++;
    $('#rsvp-fields').disabled = true;
    $('#rsvp-submit').disabled = true;
    $('#rsvp-submit').textContent = '답변을 전하고 있어요…';
    form.setAttribute('aria-busy', 'true');
    $('#rsvp-error').textContent = '';
    try {
      const receipt = await submitRsvp(api, values);
      if (!receipt?.id) throw new Error('응답을 확인하지 못했어요. 다시 시도해 주세요.');
      stored('local', receiptKey, '1');
      trigger.textContent = '참석 응답 수정하기';
      syncFloating();
      setView('success');
      $('#rsvp-success-detail').textContent = `${values.name} 님 · ${values.side === 'groom' ? '신랑 측' : '신부 측'} · ${values.attending ? `참석 ${values.partySize}명` : '마음으로 전하는 축하'}`;
    } catch (error) {
      $('#rsvp-error').textContent = error.code === 'RSVP_CLOSED' ? '참석 응답 기간이 마감되었습니다. 신랑·신부에게 직접 알려 주세요.' : error.code === 'INVALID_RSVP' ? '입력한 내용을 다시 확인해 주세요.' : '답변이 전달되지 않았어요. 입력 내용은 유지됩니다. 인터넷 연결을 확인하고 다시 전해 주세요.';
    } finally {
      busy = false;
      $('#rsvp-fields').disabled = false;
      $('#rsvp-submit').disabled = false;
      $('#rsvp-submit').textContent = '참석 의사 전달하기';
      form.setAttribute('aria-busy', 'false');
      updateParty();
    }
  });
  window.addEventListener('beforeunload', event => { if (busy) { event.preventDefault(); event.returnValue = ''; } });

  if (config.rsvp?.enabled === false) { $('#rsvp').hidden = true; return; }
  if (!api.configured) { $('#rsvp-availability').textContent = '참석 의사 접수를 준비하고 있습니다.'; return; }
  api.request('/rest/v1/rpc/wedding_rsvp_available', { method: 'POST', body: {} }).then(enabled => {
    available = enabled === true;
    trigger.disabled = !available;
    $('#rsvp-availability').textContent = available ? '응답은 신랑·신부만 확인할 수 있습니다.' : '참석 응답 기간이 마감되었거나 접수 준비 중입니다.';
    if (stored('local', receiptKey)) trigger.textContent = '참석 응답 수정하기';
    syncFloating();
    if (!available || config.rsvp?.autoOpen === false || stored('session', dismissKey) || stored('local', receiptKey)) return;
    // 청첩장이 열리자마자 참석 의사 팝업을 띄웁니다. 한 번 닫으면 같은 창에서는 다시 띄우지 않고, 이미 답한 기기에서도 띄우지 않습니다.
    const show = () => {
      if (document.hidden) { document.addEventListener('visibilitychange', show, { once: true }); return; }
      if (document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
      if (stored('session', dismissKey) || stored('local', receiptKey)) return;
      open(true);
    };
    // 표지 글씨가 다 쓰이고 사라진 뒤에 띄웁니다(app.js의 'lettering-gone' 신호, 늦어도 9초).
    const schedule = () => { autoTimer = setTimeout(show, config.rsvp?.delay ?? 0); };
    const state = document.documentElement.dataset.lettering;
    if (state === 'pending' || state === 'written') window.addEventListener('lettering-gone', schedule, { once: true });
    else schedule();
  }).catch(() => { $('#rsvp-availability').textContent = '참석 의사 접수를 준비하고 있습니다.'; });
  window.addEventListener('pagehide', () => clearTimeout(autoTimer), { once: true });
}
