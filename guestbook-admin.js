export function initGuestbookAdmin(api, onAuthError) {
  const $ = selector => document.querySelector(selector);
  let rows = [];
  let generation = 0;
  let busy = false;
  const make = (tag, cls, text) => { const el = document.createElement(tag); el.className = cls || ''; if (text !== undefined) el.textContent = text; return el; };
  function render(entry) {
    const card = make('article', 'rsvp-response');
    const header = make('div', 'rsvp-response-header');
    header.append(make('strong', '', entry.guest_name), make('span', '', entry.hidden ? '비공개' : '공개 중'));
    card.append(header, make('p', '', entry.message));
    const actions = make('div', 'admin-photo-actions');
    for (const [action, label] of [[entry.hidden ? 'show' : 'hide', entry.hidden ? '공개로 전환' : '비공개로 보관'], ['delete', '영구 삭제']]) {
      const button = make('button', 'admin-photo-action', label);
      button.type = 'button';
      button.addEventListener('click', async () => {
        if (busy || (action === 'delete' && !confirm('이 축하 글을 영구 삭제할까요?'))) return;
        busy = true;
        button.disabled = true;
        try { await api.rpc('manage_wedding_message', { p_id: entry.id, p_action: action }); await load(); }
        catch (error) { $('#guestbook-admin-status').textContent = error.message; }
        finally { busy = false; button.disabled = false; }
      });
      actions.append(button);
    }
    card.append(actions);
    return card;
  }
  async function load(append = false) {
    const ticket = ++generation;
    $('#guestbook-admin-status').textContent = '방명록을 불러오고 있습니다.';
    $('#guestbook-admin-more').hidden = true;
    try {
      const query = new URLSearchParams({ select: 'id,guest_name,message,hidden,created_at', order: 'created_at.desc,id.desc', limit: '25', offset: String(append ? rows.length : 0) });
      const page = await api.request(`/rest/v1/wedding_guestbook?${query}`, { token: await api.token() });
      if (ticket !== generation) return;
      rows = append ? [...rows, ...page] : page;
      $('#guestbook-admin-list').replaceChildren(...rows.map(render));
      $('#guestbook-admin-more').hidden = page.length < 25;
      $('#guestbook-admin-status').textContent = rows.length ? `${rows.length}개의 축하 글을 표시합니다.` : '아직 작성된 축하 글이 없습니다.';
    } catch (error) {
      if (ticket !== generation) return;
      if (error.status === 401) onAuthError(error);
      else $('#guestbook-admin-status').textContent = '방명록을 불러오지 못했습니다. supabase/guestbook.sql 연결 여부를 확인해 주세요.';
    }
  }
  $('#guestbook-admin-refresh').addEventListener('click', () => load());
  $('#guestbook-admin-more').addEventListener('click', () => load(true));
  return { open: () => load(), clear() { generation++; rows = []; $('#guestbook-admin-list').replaceChildren(); $('#guestbook-admin-status').textContent = ''; } };
}
