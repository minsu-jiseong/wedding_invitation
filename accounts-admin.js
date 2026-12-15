// 관리자 페이지 '계좌' 탭: 마음 전하실 곳 여섯 줄(신랑·신부와 양가 부모님)의 은행, 계좌번호, 공개 여부를 저장합니다.
// 저장한 적이 없으면 wedding.config.js 값을 미리 채워 보여 줍니다(저장해야 Supabase에 들어갑니다).
const ROLES = ['신랑', '신랑 아버지', '신랑 어머니', '신부', '신부 아버지', '신부 어머니'];

// 숫자만 넣은 계좌번호에, 은행 이름과 자릿수가 아래 표와 딱 맞을 때만 은행별 표기대로 하이픈을 넣습니다.
// 표는 은행별 계좌번호 형식을 정리한 글 두 곳(ddable.com, nanumtip.com)이 같게 적은 것을 중심으로 골랐습니다.
// 상품마다 다를 수 있어, 표에 없는 은행·자릿수나 이미 하이픈이 있는 번호는 그대로 둡니다.
const ACCOUNT_FORMATS = [
  { match: name => /국민|kb/.test(name), formats: { 14: [6, 2, 6] } },
  { match: name => /기업|ibk/.test(name), formats: { 14: [3, 6, 2, 3] } },
  { match: name => /농협|nh/.test(name) && !/지역|축협|단위|농축/.test(name), formats: { 13: [3, 4, 4, 2] } },
  { match: name => /신한/.test(name), formats: { 11: [3, 2, 6], 12: [3, 3, 6] } },
  { match: name => /우리/.test(name), formats: { 13: [4, 3, 6] } },
  { match: name => /하나|keb/.test(name), formats: { 14: [3, 6, 5] } },
  { match: name => /씨티|citi/.test(name), formats: { 12: [3, 6, 3] } },
  { match: name => /대구|dgb/.test(name), formats: { 12: [3, 2, 6, 1] } },
  { match: name => /부산|bnk/.test(name), formats: { 13: [3, 4, 4, 2] } },
  { match: name => /sc|제일/.test(name), formats: { 11: [3, 2, 6] } },
  { match: name => /케이뱅크|k뱅크|kbank/.test(name), formats: { 12: [3, 3, 6] } },
  { match: name => /카카오|kakao/.test(name), formats: { 13: [4, 2, 7] } }
];

export function formatAccountNumber(bank, number) {
  const text = String(number || '').trim();
  if (!text || text.includes('-')) return text;
  const digits = text.replace(/\s+/g, '');
  if (!/^[0-9]+$/.test(digits)) return text;
  const name = String(bank || '').toLowerCase().replace(/\s+/g, '');
  const rules = ACCOUNT_FORMATS.filter(rule => rule.match(name));
  // 이름이 두 은행에 걸리면(예: 'sc국민') 어느 쪽인지 모르니 손대지 않습니다.
  if (rules.length !== 1) return text;
  const groups = rules[0].formats[digits.length];
  if (!groups) return text;
  let start = 0;
  return groups.map(size => digits.slice(start, start += size)).join('-');
}

export function initAccountsAdmin(api, onAuthError, defaults = []) {
  const $ = selector => document.querySelector(selector);
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
  let generation = 0;
  let saving = false;

  function rowFor(role, saved) {
    const base = defaults.find(account => account.role === role) || {};
    const entry = saved.find(account => account.role === role);
    const value = entry || { role, holder: base.holder || '', bank: base.bank || '', number: base.number || '', visible: true };
    const card = make('div', 'admin-account-row');
    card.dataset.role = role;
    const title = make('p', 'admin-account-title', role);
    const field = (label, name, text, attrs = {}) => {
      const wrap = make('label', 'admin-account-field');
      const input = make('input');
      input.name = name;
      input.value = text || '';
      Object.assign(input, attrs);
      wrap.append(make('span', '', label), input);
      return wrap;
    };
    const holder = field('예금주', 'holder', value.holder, { maxLength: 40, autocomplete: 'off' });
    const bank = field('은행', 'bank', value.bank, { maxLength: 30, autocomplete: 'off', placeholder: '예) 하나은행' });
    // 숫자 패드에는 하이픈이 없어서 일반 키보드를 씁니다. 숫자만 넣으면 칸을 벗어날 때 은행별 표기로 하이픈을 넣어 줍니다.
    const number = field('계좌번호', 'number', value.number, { maxLength: 40, autocomplete: 'off', inputMode: 'text', placeholder: '숫자만 넣어도 돼요' });
    const numberInput = number.querySelector('input');
    const bankInput = bank.querySelector('input');
    const tidy = () => { numberInput.value = formatAccountNumber(bankInput.value, numberInput.value); };
    numberInput.addEventListener('blur', tidy);
    bankInput.addEventListener('blur', tidy);
    const toggle = make('label', 'admin-account-visible');
    const checkbox = make('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'visible';
    checkbox.checked = value.visible !== false;
    toggle.append(checkbox, make('span', '', '청첩장에 보이기'));
    card.append(title, holder, bank, number, toggle);
    return card;
  }

  async function load() {
    const ticket = ++generation;
    const status = $('#accounts-admin-status');
    status.textContent = '계좌를 불러오고 있습니다.';
    try {
      const saved = await api.rpc('admin_wedding_accounts', {});
      if (ticket !== generation) return;
      $('#accounts-admin-list').replaceChildren(...ROLES.map(role => rowFor(role, saved || [])));
      status.textContent = saved?.length ? '저장된 계좌를 불러왔습니다.' : '아직 저장한 적이 없어 기본 계좌를 채워 두었습니다. 저장을 누르면 청첩장에 반영됩니다.';
    } catch (error) {
      if (ticket !== generation) return;
      if (error.status === 401) onAuthError(error);
      else status.textContent = error.message;
    }
  }

  async function save() {
    if (saving) return;
    const rows = [...document.querySelectorAll('#accounts-admin-list .admin-account-row')];
    if (!rows.length) return;
    // 저장 직전에도 숫자만 넣은 번호를 은행별 표기로 맞춥니다(화면에도 그대로 보이게).
    for (const row of rows) {
      const input = row.querySelector('[name="number"]');
      input.value = formatAccountNumber(row.querySelector('[name="bank"]').value, input.value);
    }
    const accounts = rows.map(row => ({
      role: row.dataset.role,
      holder: row.querySelector('[name="holder"]').value.trim(),
      bank: row.querySelector('[name="bank"]').value.trim(),
      number: row.querySelector('[name="number"]').value.trim(),
      visible: row.querySelector('[name="visible"]').checked
    }));
    const status = $('#accounts-admin-status');
    if (accounts.some(account => !account.holder)) { status.textContent = '예금주 이름을 비워 둘 수 없어요.'; return; }
    if (accounts.some(account => !/^[0-9 -]*$/.test(account.number))) { status.textContent = '계좌번호에는 숫자와 하이픈만 쓸 수 있어요.'; return; }
    saving = true;
    $('#accounts-admin-save').disabled = true;
    status.textContent = '저장하고 있습니다.';
    try {
      await api.rpc('save_wedding_accounts', { p_accounts: accounts });
      const shown = accounts.filter(account => account.visible && account.bank && account.number).length;
      status.textContent = `저장했습니다. 청첩장에는 ${shown}개의 계좌가 보입니다.`;
    } catch (error) {
      if (error.status === 401) onAuthError(error);
      else status.textContent = error.message;
    } finally {
      saving = false;
      $('#accounts-admin-save').disabled = false;
    }
  }

  $('#accounts-admin-save').addEventListener('click', save);
  $('#accounts-admin-refresh').addEventListener('click', () => load());
  return {
    open: () => load(),
    clear() {
      generation++;
      $('#accounts-admin-list').replaceChildren();
      $('#accounts-admin-status').textContent = '';
    }
  };
}
