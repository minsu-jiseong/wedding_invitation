-- 보안 점검 후 권한을 한 번 더 조이는 설정입니다. SQL Editor에서 한 번 실행하세요.
-- 사진·응답·방명록·계좌는 지우거나 바꾸지 않으며, 다시 실행해도 됩니다. 아직 실행하지 않은 기능(예: 계좌)은 건너뜁니다.
-- 하는 일
--   1. 로그인한 사람만 쓰는 함수에서 '로그인하지 않은 방문자(anon)' 실행 권한을 뺍니다.
--      (Supabase는 public 함수에 anon 실행 권한을 기본으로 줍니다. 함수 안에서 이미 막고 있지만 한 겹 더 막습니다.)
--   2. 하객 표(사진·참석 응답·방명록·계좌)에 직접 쓰기 권한이 남아 있지 않게 다시 확인합니다.
--   3. 내부 표(wedding_private)에도 RLS를 켭니다.
--   4. 익명 계정을 계속 새로 만들어 기기당 한도를 피해 가는 경우를 막기 위해 전체 한도를 둡니다.
--      하객 사진 2000장, 참석 응답 1000건, 방명록 1000개. 바꾸려면 맨 아래 update 문의 숫자를 고쳐 실행하세요.
begin;

-- 1. 함수 실행 권한
do $$
declare fn text;
begin
  foreach fn in array array[
    'public.reserve_wedding_photo(uuid,text,text,text,text,text)',
    'public.complete_wedding_photo(uuid)',
    'public.manage_wedding_photo(uuid,text,text,text)',
    'public.delete_wedding_photos(uuid[])',
    'public.move_wedding_photo(uuid,integer)',
    'public.submit_wedding_rsvp(text,boolean,text,integer,text,boolean)',
    'public.my_wedding_rsvp()',
    'public.list_wedding_rsvps(integer,boolean,text,text)',
    'public.post_wedding_message(uuid,text,text,boolean)',
    'public.manage_wedding_message(uuid,text)',
    'public.admin_wedding_accounts()',
    'public.save_wedding_accounts(jsonb)'
  ] loop
    if to_regprocedure(fn) is not null then
      execute format('revoke all on function %s from public, anon', fn);
      execute format('grant execute on function %s to authenticated', fn);
    end if;
  end loop;
  -- 로그인 없이 쓰는 함수(관리자 여부 확인, 응답 기간, 방명록 목록, 공개 계좌)는 그대로 둡니다.
  foreach fn in array array['public.is_wedding_admin()', 'public.wedding_rsvp_available()',
    'public.list_wedding_messages(integer)', 'public.wedding_gift_accounts()'] loop
    if to_regprocedure(fn) is not null then
      execute format('revoke all on function %s from public', fn);
      execute format('grant execute on function %s to anon, authenticated', fn);
    end if;
  end loop;
end $$;

-- 2. 표 권한: 방문자와 하객은 정해진 함수로만 쓰고, 직접 쓰기·지우기는 못 합니다.
do $$
declare tbl text;
begin
  foreach tbl in array array['public.wedding_photos', 'public.wedding_rsvps', 'public.wedding_guestbook', 'public.wedding_accounts'] loop
    if to_regclass(tbl) is not null then
      execute format('alter table %s enable row level security', tbl);
      execute format('revoke insert, update, delete, truncate, references, trigger on %s from public, anon, authenticated', tbl);
    end if;
  end loop;
  if to_regclass('public.wedding_rsvps') is not null then execute 'revoke all on public.wedding_rsvps from anon'; end if;
  if to_regclass('public.wedding_guestbook') is not null then execute 'revoke all on public.wedding_guestbook from anon'; end if;
  if to_regclass('public.wedding_accounts') is not null then execute 'revoke all on public.wedding_accounts from public, anon, authenticated'; end if;
end $$;

-- 사진 저장 공간은 비공개로 유지합니다(주소는 공개 조건을 통과한 사진만 서명해서 냅니다).
update storage.buckets set public = false where id = 'wedding-photos' and public;

-- 3. 내부 표
revoke all on schema wedding_private from public, anon, authenticated;
do $$
declare tbl text;
begin
  foreach tbl in array array['wedding_private.admins', 'wedding_private.upload_settings', 'wedding_private.rsvp_settings',
    'wedding_private.guestbook_settings', 'wedding_private.guestbook_limits'] loop
    if to_regclass(tbl) is not null then
      execute format('alter table %s enable row level security', tbl);
      execute format('revoke all on %s from public, anon, authenticated', tbl);
    end if;
  end loop;
end $$;

-- 4. 전체 한도
create table if not exists wedding_private.capacity (
  id boolean primary key default true check (id),
  guest_photos integer not null default 2000 check (guest_photos > 0),
  rsvps integer not null default 1000 check (rsvps > 0),
  guestbook integer not null default 1000 check (guestbook > 0)
);
insert into wedding_private.capacity(id) values (true) on conflict do nothing;
alter table wedding_private.capacity enable row level security;
revoke all on wedding_private.capacity from public, anon, authenticated;

create or replace function wedding_private.enforce_wedding_capacity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  cap wedding_private.capacity;
  used integer;
begin
  select * into cap from wedding_private.capacity where id = true;
  if not found then return new; end if;
  if tg_table_name = 'wedding_photos' then
    if new.kind <> 'guest' then return new; end if;
    perform pg_advisory_xact_lock(hashtextextended('wedding-capacity:photos', 0));
    select count(*) into used from public.wedding_photos where kind = 'guest';
    if used >= cap.guest_photos then raise exception 'WEDDING_FULL' using errcode = '42501'; end if;
  elsif tg_table_name = 'wedding_rsvps' then
    -- 이미 응답한 사람이 고치는 경우(같은 계정)는 새 응답이 아니므로 막지 않습니다.
    if exists (select 1 from public.wedding_rsvps where owner_id = new.owner_id) then return new; end if;
    perform pg_advisory_xact_lock(hashtextextended('wedding-capacity:rsvps', 0));
    select count(*) into used from public.wedding_rsvps;
    if used >= cap.rsvps then raise exception 'WEDDING_FULL' using errcode = '42501'; end if;
  elsif tg_table_name = 'wedding_guestbook' then
    perform pg_advisory_xact_lock(hashtextextended('wedding-capacity:guestbook', 0));
    select count(*) into used from public.wedding_guestbook;
    if used >= cap.guestbook then raise exception 'WEDDING_FULL' using errcode = '42501'; end if;
  end if;
  return new;
end;
$$;
revoke all on function wedding_private.enforce_wedding_capacity() from public, anon, authenticated;

do $$
declare tbl text;
begin
  foreach tbl in array array['wedding_photos', 'wedding_rsvps', 'wedding_guestbook'] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('drop trigger if exists wedding_capacity on public.%I', tbl);
      execute format('create trigger wedding_capacity before insert on public.%I for each row execute function wedding_private.enforce_wedding_capacity()', tbl);
    end if;
  end loop;
end $$;

-- 한도를 바꾸려면 숫자를 고쳐 이 줄만 실행해도 됩니다.
-- update wedding_private.capacity set guest_photos = 2000, rsvps = 1000, guestbook = 1000 where id = true;

commit;
