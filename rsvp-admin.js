export function initRsvpAdmin(api, onAuthError) {
  const $ = selector => document.querySelector(selector);
  let rows = [];
  let generation = 0;
  let debounce;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };

  function render(row) {
    const card = make('article', 'rsvp-response');
    const header = make('div', 'rsvp-response-header');
    header.append(make('strong', '', row.guest_name), make('span', '', row.attending ? `참석 ${row.party_size}명` : '불참'));
    card.append(header, make('p', '', `${row.side === 'groom' ? '신랑 측' : '신부 측'}${row.attending ? ' · 본인 포함' : ''}`));
    if (row.message) card.append(make('p', '', row.message));
    card.append(make('time', '', new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.updated_at))));
    return card;
  }

  async function load(append = false) {
    const ticket = ++generation;
    $('#rsvp-admin-status').textContent = '참석 응답을 불러오고 있습니다.';
    $('#rsvp-admin-more').hidden = true;
    try {
      const attendance = $('#rsvp-filter-attendance').value;
      const data = await api.rpc('list_wedding_rsvps', {
        p_offset: append ? rows.length : 0,
        p_attending: attendance === 'all' ? null : attendance === 'yes',
        p_side: $('#rsvp-filter-side').value || null,
        p_query: $('#rsvp-filter-name').value.trim()
      });
      if (ticket !== generation) return;
      rows = append ? [...rows, ...data.items] : data.items;
      for (const key of ['responses', 'attending', 'guests', 'declined']) $(`#rsvp-stat-${key}`).textContent = data.summary[key] || 0;
      $('#rsvp-side-counts').textContent = `참석 인원 · 신랑 측 ${data.summary.groom_guests || 0}명 · 신부 측 ${data.summary.bride_guests || 0}명`;
      $('#rsvp-admin-list').replaceChildren(...rows.map(render));
      $('#rsvp-admin-empty').hidden = rows.length > 0;
      $('#rsvp-admin-more').hidden = rows.length >= data.total;
      $('#rsvp-admin-status').textContent = data.total ? `${data.total}건 중 ${rows.length}건을 표시합니다.` : '';
    } catch (error) {
      if (ticket !== generation) return;
      if (error.status === 401) onAuthError(error);
      else $('#rsvp-admin-status').textContent = error.code === 'ADMIN_REQUIRED' ? '참석 응답을 볼 권한이 없습니다.' : '참석 응답을 불러오지 못했습니다. 새로 추가한 경우 supabase/rsvp.sql 연결 여부를 확인해 주세요.';
    }
  }
  $('#rsvp-admin-refresh').addEventListener('click', () => load());
  $('#rsvp-admin-more').addEventListener('click', () => load(true));
  for (const id of ['rsvp-filter-attendance', 'rsvp-filter-side']) $(`#${id}`).addEventListener('change', () => load());
  $('#rsvp-filter-name').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => load(), 250); });
  return {
    open: () => load(),
    clear() {
      generation++;
      clearTimeout(debounce);
      rows = [];
      $('#rsvp-admin-list').replaceChildren();
      $('#rsvp-admin-status').textContent = '';
      for (const key of ['responses', 'attending', 'guests', 'declined']) $(`#rsvp-stat-${key}`).textContent = '0';
    }
  };
}
