-- Add attendance responses to an existing wedding photo project.
-- Safe to run again; existing photos, administrators, and responses are preserved.
begin;

create table if not exists wedding_private.rsvp_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  opens_at timestamptz not null default '2026-12-13T00:00:00+09:00',
  closes_at timestamptz not null default '2027-05-01T11:00:00+09:00'
);
insert into wedding_private.rsvp_settings(id) values (true) on conflict do nothing;
alter table wedding_private.rsvp_settings enable row level security;

create table if not exists public.wedding_rsvps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  guest_name text not null check (char_length(btrim(guest_name)) between 1 and 40),
  attending boolean not null,
  side text not null check (side in ('groom', 'bride')),
  party_size integer not null,
  message text not null default '' check (char_length(message) <= 300),
  consented_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rsvp_party_matches_attendance check (
    (attending and party_size between 1 and 10) or (not attending and party_size = 0)
  )
);
create index if not exists wedding_rsvps_updated on public.wedding_rsvps(updated_at desc, id);
alter table public.wedding_rsvps enable row level security;
revoke all on public.wedding_rsvps from anon, authenticated;
grant select on public.wedding_rsvps to authenticated;
drop policy if exists wedding_rsvp_read on public.wedding_rsvps;
create policy wedding_rsvp_read on public.wedding_rsvps for select to authenticated using (
  owner_id = auth.uid() or public.is_wedding_admin()
);

create or replace function public.wedding_rsvp_available()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled and now() >= opens_at and now() < closes_at
    from wedding_private.rsvp_settings where id = true), false);
$$;
revoke all on function public.wedding_rsvp_available() from public;
grant execute on function public.wedding_rsvp_available() to anon, authenticated;

create or replace function public.submit_wedding_rsvp(
  p_name text, p_attending boolean, p_side text, p_party_size integer,
  p_message text default '', p_consent boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare response public.wedding_rsvps;
begin
  if auth.uid() is null then raise exception 'RSVP_LOGIN_REQUIRED' using errcode = '42501'; end if;
  if not public.wedding_rsvp_available() then raise exception 'RSVP_CLOSED' using errcode = '42501'; end if;
  if p_consent is distinct from true or p_attending is null or p_side is null
     or p_side not in ('groom', 'bride') or p_name is null
     or char_length(btrim(p_name)) not between 1 and 40
     or char_length(coalesce(p_message, '')) > 300 or p_party_size is null
     or (p_attending and p_party_size not between 1 and 10)
     or (not p_attending and p_party_size <> 0) then
    raise exception 'INVALID_RSVP' using errcode = '22023';
  end if;
  insert into public.wedding_rsvps(owner_id, guest_name, attending, side, party_size, message)
  values (auth.uid(), btrim(p_name), p_attending, p_side, p_party_size, coalesce(p_message, ''))
  on conflict (owner_id) do update set
    guest_name = excluded.guest_name, attending = excluded.attending, side = excluded.side,
    party_size = excluded.party_size, message = excluded.message,
    consented_at = now(), updated_at = now()
  returning * into response;
  return jsonb_build_object('id', response.id, 'updated_at', response.updated_at);
end;
$$;
revoke all on function public.submit_wedding_rsvp(text,boolean,text,integer,text,boolean) from public;
grant execute on function public.submit_wedding_rsvp(text,boolean,text,integer,text,boolean) to authenticated;

create or replace function public.my_wedding_rsvp()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('guest_name', guest_name, 'attending', attending, 'side', side,
    'party_size', party_size, 'message', message)
  from public.wedding_rsvps where owner_id = auth.uid();
$$;
revoke all on function public.my_wedding_rsvp() from public;
grant execute on function public.my_wedding_rsvp() to authenticated;

create or replace function public.list_wedding_rsvps(
  p_offset integer default 0, p_attending boolean default null,
  p_side text default null, p_query text default ''
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.is_wedding_admin() then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  if p_offset is null or p_offset not between 0 and 100000 or char_length(coalesce(p_query, '')) > 100 then
    raise exception 'INVALID_RSVP' using errcode = '22023';
  end if;
  with filtered as (
    select id, guest_name, attending, side, party_size, message, created_at, updated_at
    from public.wedding_rsvps
    where (p_attending is null or attending = p_attending)
      and (p_side is null or side = p_side)
      and (coalesce(p_query, '') = '' or strpos(lower(guest_name), lower(btrim(p_query))) > 0)
  ), paged as (
    select * from filtered order by updated_at desc, id limit 25 offset p_offset
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(paged) order by updated_at desc, id) from paged), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'summary', (select jsonb_build_object(
      'responses', count(*),
      'attending', count(*) filter (where attending),
      'declined', count(*) filter (where not attending),
      'guests', coalesce(sum(party_size), 0),
      'groom_guests', coalesce(sum(party_size) filter (where side = 'groom'), 0),
      'bride_guests', coalesce(sum(party_size) filter (where side = 'bride'), 0)
    ) from public.wedding_rsvps)
  ) into result;
  return result;
end;
$$;
revoke all on function public.list_wedding_rsvps(integer,boolean,text,text) from public;
grant execute on function public.list_wedding_rsvps(integer,boolean,text,text) to authenticated;

commit;
