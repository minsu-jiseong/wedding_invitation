begin;
create table if not exists wedding_private.guestbook_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  closes_at timestamptz not null default '2027-06-01T00:00:00+09:00'
);
insert into wedding_private.guestbook_settings(id) values(true) on conflict do nothing;
create table if not exists wedding_private.guestbook_limits (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  total integer not null default 0,
  last_posted_at timestamptz not null default '-infinity'
);
alter table wedding_private.guestbook_settings enable row level security;
alter table wedding_private.guestbook_limits enable row level security;
create table if not exists public.wedding_guestbook (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  guest_name text not null check (char_length(btrim(guest_name)) between 1 and 40),
  message text not null check (char_length(btrim(message)) between 1 and 500),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.wedding_guestbook enable row level security;
revoke all on public.wedding_guestbook from anon, authenticated;
grant select on public.wedding_guestbook to authenticated;
drop policy if exists wedding_guestbook_owner_admin on public.wedding_guestbook;
create policy wedding_guestbook_owner_admin on public.wedding_guestbook for select to authenticated
using (owner_id = auth.uid() or public.is_wedding_admin());

create or replace function public.list_wedding_messages(p_offset integer default 0)
returns jsonb language sql stable security definer set search_path = '' as $$
  with visible as (
    select id, guest_name, message, created_at, hidden, coalesce(owner_id = auth.uid(), false) as is_mine
    from public.wedding_guestbook where not hidden or owner_id = auth.uid()
  ), page as (
    select * from visible order by created_at desc,id limit 5 offset greatest(0,least(coalesce(p_offset,0),100000))
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id) from page),'[]'::jsonb),
    'total',(select count(*) from visible),
    'available',coalesce((select enabled and now() < closes_at from wedding_private.guestbook_settings where id=true),false));
$$;
revoke all on function public.list_wedding_messages(integer) from public;
grant execute on function public.list_wedding_messages(integer) to anon, authenticated;

create or replace function public.post_wedding_message(p_id uuid,p_name text,p_message text,p_consent boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); existing public.wedding_guestbook; limits wedding_private.guestbook_limits;
begin
  if actor is null then raise exception 'GUESTBOOK_LOGIN_REQUIRED' using errcode='42501'; end if;
  if not coalesce((select enabled and now() < closes_at from wedding_private.guestbook_settings where id=true),false) then
    raise exception 'GUESTBOOK_CLOSED' using errcode='42501';
  end if;
  if p_id is null or p_consent is distinct from true or p_name is null or p_message is null
    or char_length(btrim(p_name)) not between 1 and 40 or char_length(btrim(p_message)) not between 1 and 500 then
    raise exception 'INVALID_GUESTBOOK' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wedding-guestbook:'||actor::text,0));
  select * into existing from public.wedding_guestbook where id=p_id;
  if found then
    if existing.owner_id<>actor then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
    update public.wedding_guestbook set guest_name=btrim(p_name),message=btrim(p_message),updated_at=now() where id=p_id;
    return p_id;
  end if;
  insert into wedding_private.guestbook_limits(owner_id) values(actor) on conflict do nothing;
  select * into limits from wedding_private.guestbook_limits where owner_id=actor for update;
  if limits.total>=5 then raise exception 'GUESTBOOK_LIMIT' using errcode='42501'; end if;
  if limits.last_posted_at>now()-interval '30 seconds' then raise exception 'GUESTBOOK_COOLDOWN' using errcode='42501'; end if;
  insert into public.wedding_guestbook(id,owner_id,guest_name,message) values(p_id,actor,btrim(p_name),btrim(p_message));
  update wedding_private.guestbook_limits set total=total+1,last_posted_at=now() where owner_id=actor;
  return p_id;
end;
$$;
revoke all on function public.post_wedding_message(uuid,text,text,boolean) from public;
grant execute on function public.post_wedding_message(uuid,text,text,boolean) to authenticated;

create or replace function public.manage_wedding_message(p_id uuid,p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare entry public.wedding_guestbook;
begin
  select * into entry from public.wedding_guestbook where id=p_id for update;
  if not found then return; end if;
  if p_action='delete' and (entry.owner_id=auth.uid() or public.is_wedding_admin()) then
    delete from public.wedding_guestbook where id=p_id;
  elsif p_action in ('hide','show') and public.is_wedding_admin() then
    update public.wedding_guestbook set hidden=(p_action='hide') where id=p_id;
  else raise exception 'ADMIN_REQUIRED' using errcode='42501';
  end if;
end;
$$;
revoke all on function public.manage_wedding_message(uuid,text) from public;
grant execute on function public.manage_wedding_message(uuid,text) to authenticated;
commit;
