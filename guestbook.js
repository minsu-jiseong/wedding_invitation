export function initGuestbook(api, config) {
  const $ = selector => document.querySelector(selector);
  const section = $('#guestbook');
  const form = $('#guestbook-form');
  let rows = [];
  let total = 0;
  let available = false;
  let busy = false;
  let entryId = crypto.randomUUID();
  let generation = 0;
  const make = (tag, cls, text) => { const el = document.createElement(tag); el.className = cls || ''; if (text !== undefined) el.textContent = text; return el; };
  const status = text => { $('#guestbook-status').textContent = text; };
  // 2026.01.02 21:26 처럼 한국 시간으로 적습니다.
  const stamp = value => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
    return `${parts.year}.${parts.month}.${parts.day} ${parts.hour}:${parts.minute}`;
  };
  // 처음에는 최근 글 3개만 보여 주고, '전체 보기'를 누르면 나머지를 펼칩니다. 글쓰기 창은 '작성'을 눌러야 열립니다.
  const PREVIEW = 3;
  let expanded = false;
  function showRows() {
    const list = $('#guestbook-list');
    list.querySelectorAll('.guestbook-entry').forEach((card, index) => { card.hidden = !expanded && index >= PREVIEW; });
    $('#guestbook-all').hidden = expanded || total <= PREVIEW;
    // 서버에 글이 더 남아 있으면 펼친 뒤에 '축하 글 더 보기'로 이어서 받습니다.
    $('#guestbook-more').hidden = !expanded || rows.length >= total;
  }
  function openForm() {
    form.hidden = false;
    $('#guestbook-write').setAttribute('aria-expanded', 'true');
  }
  $('#guestbook-all').addEventListener('click', () => { expanded = true; showRows(); });
  $('#guestbook-write').addEventListener('click', () => {
    openForm();
    form.elements.guestName.focus({ preventScroll: true });
    form.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  });

  function render(entry) {
    const card = make('article', 'guestbook-entry');
    const header = make('div', 'guestbook-entry-header');
    const when = make('time', '', stamp(entry.created_at));
    when.dateTime = entry.created_at;
    header.append(make('strong', '', entry.guest_name), when);
    card.append(header, make('p', '', entry.message));
    if (entry.hidden) card.append(make('small', '', '현재 관리자에 의해 비공개로 보관된 글입니다.'));
    if (entry.is_mine) {
      const actions = make('div', 'guestbook-entry-actions');
      const edit = make('button', '', '수정');
      edit.type = 'button';
      edit.addEventListener('click', () => {
        if (busy) return;
        entryId = entry.id;
        form.elements.guestName.value = entry.guest_name;
        form.elements.message.value = entry.message;
        form.elements.consent.checked = false;
        $('#guestbook-submit').textContent = '축하 글 수정하기';
        openForm();
        form.elements.message.focus({ preventScroll: true });
        form.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      });
      const remove = make('button', 'guestbook-remove', '×');
      remove.type = 'button';
      remove.setAttribute('aria-label', '내 축하 글 삭제');
      remove.addEventListener('click', async () => {
        if (busy || !confirm('작성한 축하 글을 삭제할까요?')) return;
        busy = true;
        try { await api.rpc('manage_wedding_message', { p_id: entry.id, p_action: 'delete' }); await load(); status('축하 글을 삭제했습니다.'); }
        catch { status('글을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.'); }
        finally { busy = false; }
      });
      actions.append(edit);
      card.append(actions, remove);
    }
    return card;
  }

  async function load(append = false) {
    const ticket = ++generation;
    try {
      const data = await api.request('/rest/v1/rpc/list_wedding_messages', {
        method: 'POST', body: { p_offset: append ? rows.length : 0 }, token: api.session ? await api.token() : undefined
      });
      if (ticket !== generation) return;
      available = data.available === true;
      rows = append ? [...rows, ...data.items] : data.items;
      $('#guestbook-list').replaceChildren(...rows.map(render));
      $('#guestbook-empty').hidden = rows.length > 0;
      total = data.total;
      showRows();
      $('#guestbook-submit').disabled = !available || busy;
      if (!available) status('축하 글 접수가 마감되었습니다.');
    } catch { status('방명록을 준비하고 있어요. 잠시 후 다시 방문해 주세요.'); }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !available || !form.reportValidity()) return;
    const name = form.elements.guestName.value.trim();
    const message = form.elements.message.value.trim();
    if (!name || !message) { status('성함과 축하 글을 입력해 주세요.'); return; }
    busy = true;
    $('#guestbook-fields').disabled = true;
    $('#guestbook-submit').disabled = true;
    status('따뜻한 마음을 전하고 있어요…');
    try {
      await api.rpc('post_wedding_message', { p_id: entryId, p_name: name, p_message: message, p_consent: form.elements.consent.checked });
      entryId = crypto.randomUUID();
      form.reset();
      $('#guestbook-submit').textContent = '축하 글 남기기';
      await load();
      status('따뜻한 축하를 남겨 주셔서 감사합니다.');
    } catch (error) {
      status(error.code === 'GUESTBOOK_COOLDOWN' ? '조금만 기다려 주세요. 새 글은 30초 뒤에 남기실 수 있어요.' : error.code === 'GUESTBOOK_LIMIT' ? '이 기기에서 남길 수 있는 축하 글을 모두 작성하셨어요.' : error.code === 'GUESTBOOK_CLOSED' ? '축하 글 접수가 마감되었습니다.' : '축하 글이 전달되지 않았어요. 입력 내용을 확인하고 다시 시도해 주세요.');
    } finally { busy = false; $('#guestbook-fields').disabled = false; $('#guestbook-submit').disabled = !available; }
  });
  $('#guestbook-more').addEventListener('click', () => load(true));
  if (config.guestbook?.enabled === false) { section.hidden = true; return; }
  if (api.configured) load();
  else status('방명록을 준비하고 있습니다.');
}
