-- 마음 전하실 곳(계좌)을 관리자 페이지에서 바꾸도록 하는 설정입니다. SQL Editor에서 한 번 실행하세요.
-- 사진·응답·방명록은 지우거나 바꾸지 않으며, 다시 실행해도 됩니다. 이미 저장한 계좌도 그대로 남습니다.
-- 이 파일에는 계좌번호를 넣지 않습니다. 은행과 계좌번호는 관리자 페이지의 '계좌' 탭에서 입력하세요.
-- 관리자가 한 번도 저장하지 않았으면 청첩장은 wedding.config.js의 계좌를 그대로 보여 줍니다.
begin;

create table if not exists public.wedding_accounts (
  role text primary key check (role in ('신랑', '신랑 아버지', '신랑 어머니', '신부', '신부 아버지', '신부 어머니')),
  side text not null check (side in ('신랑 측', '신부 측')),
  holder text not null check (char_length(btrim(holder)) between 1 and 40),
  bank text not null default '' check (char_length(bank) <= 30),
  number text not null default '' check (char_length(number) <= 40 and number ~ '^[0-9 -]*$'),
  visible boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.wedding_accounts enable row level security;
-- 표에는 아무도 직접 접근하지 않고, 아래 함수 두 개로만 읽고 씁니다.
revoke all on public.wedding_accounts from public, anon, authenticated;

-- 청첩장(로그인 없이)용: 공개로 둔 계좌 중 은행과 번호가 있는 줄만 돌려줍니다.
-- configured가 false면 관리자가 아직 저장한 적이 없다는 뜻이고, 청첩장은 wedding.config.js 값을 씁니다.
create or replace function public.wedding_gift_accounts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'configured', exists (select 1 from public.wedding_accounts),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('side', side, 'role', role, 'holder', holder, 'bank', bank, 'number', number) order by sort_order, role)
      from public.wedding_accounts
      where visible and btrim(bank) <> '' and btrim(number) <> ''
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.wedding_gift_accounts() from public, anon, authenticated;
grant execute on function public.wedding_gift_accounts() to anon, authenticated;

-- 관리자 페이지용: 여섯 줄 전체(숨긴 줄 포함)를 돌려줍니다.
create or replace function public.admin_wedding_accounts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_wedding_admin() then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('side', side, 'role', role, 'holder', holder, 'bank', bank, 'number', number,
      'visible', visible, 'updated_at', updated_at) order by sort_order, role)
    from public.wedding_accounts
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_wedding_accounts() from public, anon, authenticated;
grant execute on function public.admin_wedding_accounts() to authenticated;

-- 관리자 페이지의 '저장': 여섯 줄을 한꺼번에 저장합니다.
create or replace function public.save_wedding_accounts(p_accounts jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  entry jsonb;
  slot_index integer := 0;
  roles constant text[] := array['신랑', '신랑 아버지', '신랑 어머니', '신부', '신부 아버지', '신부 어머니'];
begin
  if not public.is_wedding_admin() then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  if p_accounts is null or jsonb_typeof(p_accounts) <> 'array' or jsonb_array_length(p_accounts) not between 1 and 6 then
    raise exception 'INVALID_ACCOUNT' using errcode = '22023';
  end if;
  for entry in select value from jsonb_array_elements(p_accounts) loop
    if jsonb_typeof(entry) <> 'object' or not (entry->>'role' = any(roles))
       or char_length(btrim(coalesce(entry->>'holder', ''))) not between 1 and 40
       or char_length(btrim(coalesce(entry->>'bank', ''))) > 30
       or char_length(btrim(coalesce(entry->>'number', ''))) > 40
       or btrim(coalesce(entry->>'number', '')) !~ '^[0-9 -]*$'
       or jsonb_typeof(entry->'visible') is distinct from 'boolean' then
      raise exception 'INVALID_ACCOUNT' using errcode = '22023';
    end if;
    slot_index := array_position(roles, entry->>'role');
    insert into public.wedding_accounts(role, side, holder, bank, number, visible, sort_order, updated_at)
    values (entry->>'role', case when slot_index <= 3 then '신랑 측' else '신부 측' end, btrim(entry->>'holder'),
      btrim(coalesce(entry->>'bank', '')), btrim(coalesce(entry->>'number', '')), (entry->>'visible')::boolean, slot_index, now())
    on conflict (role) do update set side = excluded.side, holder = excluded.holder, bank = excluded.bank,
      number = excluded.number, visible = excluded.visible, sort_order = excluded.sort_order, updated_at = now();
  end loop;
  return jsonb_array_length(p_accounts);
end;
$$;
revoke all on function public.save_wedding_accounts(jsonb) from public, anon, authenticated;
grant execute on function public.save_wedding_accounts(jsonb) to authenticated;

commit;
