-- Run once in the Supabase SQL Editor, using a dedicated project for this invitation.
-- No service-role key is needed in the website. Public access is restricted by RLS.
begin;

create schema if not exists wedding_private;
revoke all on schema wedding_private from public, anon, authenticated;

create table if not exists wedding_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists wedding_private.upload_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  opens_at timestamptz not null default '2026-12-13T00:00:00+09:00',
  closes_at timestamptz not null default '2027-06-01T00:00:00+09:00',
  per_guest_limit integer not null default 30 check (per_guest_limit between 1 and 100)
);
insert into wedding_private.upload_settings(id) values (true) on conflict do nothing;

create or replace function public.is_wedding_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
    and exists (select 1 from wedding_private.admins where user_id = auth.uid());
$$;
revoke all on function public.is_wedding_admin() from public;
grant execute on function public.is_wedding_admin() to anon, authenticated;

create table if not exists public.wedding_photos (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('gallery', 'guest')),
  object_path text not null unique,
  uploader_name text not null default '' check (char_length(uploader_name) <= 40),
  message text not null default '' check (char_length(message) <= 300),
  caption text not null default '' check (char_length(caption) <= 100),
  category text not null default '' check (char_length(category) <= 40),
  published boolean not null default false,
  is_cover boolean not null default false,
  completed boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint guest_photos_private check (kind = 'gallery' or (not published and not is_cover)),
  constraint photo_path_matches_identity check (object_path = kind || '/' || owner_id::text || '/' || id::text || '.jpg')
);
create index if not exists wedding_photos_gallery_order on public.wedding_photos (kind, sort_order, id);
create index if not exists wedding_photos_guest_owner on public.wedding_photos (owner_id, kind);
create unique index if not exists wedding_photos_single_cover on public.wedding_photos (is_cover) where is_cover and deleted_at is null;
alter table public.wedding_photos enable row level security;
revoke all on public.wedding_photos from anon, authenticated;
grant select on public.wedding_photos to anon, authenticated;

drop policy if exists wedding_photo_read on public.wedding_photos;
create policy wedding_photo_read on public.wedding_photos for select to anon, authenticated using (
  public.is_wedding_admin()
  or owner_id = auth.uid()
  or (kind = 'gallery' and published and completed and deleted_at is null)
);

create or replace function public.reserve_wedding_photo(
  p_id uuid, p_kind text, p_name text default '', p_message text default '',
  p_caption text default '', p_category text default ''
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  photo public.wedding_photos;
  settings wedding_private.upload_settings;
  next_order integer := 0;
begin
  if actor is null then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  if p_id is null or p_kind is null or p_kind not in ('guest', 'gallery')
     or char_length(coalesce(p_name, '')) > 40 or char_length(coalesce(p_message, '')) > 300
     or char_length(coalesce(p_caption, '')) > 100 or char_length(coalesce(p_category, '')) > 40 then
    raise exception 'INVALID_PHOTO' using errcode = '22023';
  end if;
  if p_kind = 'gallery' and not public.is_wedding_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wedding-photo:' || actor::text, 0));
  select * into photo from public.wedding_photos where id = p_id;
  if found then
    if photo.owner_id <> actor or photo.kind <> p_kind or photo.deleted_at is not null then
      raise exception 'PHOTO_UNAVAILABLE' using errcode = '42501';
    end if;
    return jsonb_build_object('id', photo.id, 'object_path', photo.object_path, 'completed', photo.completed);
  end if;
  if p_kind = 'guest' then
    select * into settings from wedding_private.upload_settings where id = true;
    if not found or not settings.enabled or now() < settings.opens_at or now() >= settings.closes_at then
      raise exception 'UPLOADS_CLOSED' using errcode = '42501';
    end if;
    -- Include incomplete and archived reservations in the limit to prevent bypasses.
    if (select count(*) from public.wedding_photos where owner_id = actor and kind = 'guest') >= settings.per_guest_limit then
      raise exception 'PHOTO_LIMIT' using errcode = '42501';
    end if;
  else
    perform pg_advisory_xact_lock(hashtextextended('wedding-gallery', 0));
    select coalesce(max(sort_order), 0) + 1 into next_order from public.wedding_photos where kind = 'gallery';
  end if;
  insert into public.wedding_photos(id, owner_id, kind, object_path, uploader_name, message, caption, category, sort_order)
  values (p_id, actor, p_kind, p_kind || '/' || actor::text || '/' || p_id::text || '.jpg',
    coalesce(p_name, ''), coalesce(p_message, ''), coalesce(p_caption, ''), coalesce(p_category, ''), next_order)
  returning * into photo;
  return jsonb_build_object('id', photo.id, 'object_path', photo.object_path, 'completed', photo.completed);
end;
$$;
revoke all on function public.reserve_wedding_photo(uuid,text,text,text,text,text) from public;
grant execute on function public.reserve_wedding_photo(uuid,text,text,text,text,text) to authenticated;

create or replace function public.complete_wedding_photo(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare photo public.wedding_photos;
begin
  select * into photo from public.wedding_photos where id = p_id for update;
  if not found or photo.deleted_at is not null then raise exception 'PHOTO_NOT_FOUND' using errcode = '42501'; end if;
  if auth.uid() is null or (photo.owner_id <> auth.uid() and not public.is_wedding_admin()) then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;
  if not exists(select 1 from storage.objects where bucket_id = 'wedding-photos' and name = photo.object_path) then
    raise exception 'PHOTO_NOT_READY' using errcode = '22023';
  end if;
  update public.wedding_photos set completed = true where id = p_id;
  return jsonb_build_object('id', p_id, 'completed', true);
end;
$$;
revoke all on function public.complete_wedding_photo(uuid) from public;
grant execute on function public.complete_wedding_photo(uuid) to authenticated;

create or replace function public.manage_wedding_photo(
  p_id uuid, p_action text, p_caption text default null, p_category text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  photo public.wedding_photos;
  neighbor public.wedding_photos;
begin
  if not public.is_wedding_admin() then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('wedding-gallery', 0));
  select * into photo from public.wedding_photos where id = p_id for update;
  if not found or not photo.completed then raise exception 'PHOTO_NOT_FOUND' using errcode = '22023'; end if;
  if p_action = 'archive' then
    update public.wedding_photos set deleted_at = now(), published = false, is_cover = false where id = p_id;
    return;
  elsif p_action = 'restore' then
    update public.wedding_photos set deleted_at = null, published = false, is_cover = false where id = p_id;
    return;
  end if;
  if photo.deleted_at is not null or photo.kind <> 'gallery' then raise exception 'INVALID_PHOTO' using errcode = '22023'; end if;
  if p_action = 'publish' then
    update public.wedding_photos set published = true where id = p_id;
  elsif p_action = 'hide' then
    update public.wedding_photos set published = false, is_cover = false where id = p_id;
  elsif p_action = 'cover' then
    update public.wedding_photos set is_cover = false where is_cover;
    update public.wedding_photos set is_cover = true, published = true where id = p_id;
  elsif p_action = 'details' then
    if p_caption is null or p_category is null or char_length(p_caption) > 100 or char_length(p_category) > 40 then
      raise exception 'INVALID_PHOTO' using errcode = '22023';
    end if;
    update public.wedding_photos set caption = p_caption, category = p_category where id = p_id;
  elsif p_action in ('up', 'down') then
    if p_action = 'up' then
      select * into neighbor from public.wedding_photos where kind = 'gallery' and completed and deleted_at is null
        and (sort_order, id) < (photo.sort_order, photo.id) order by sort_order desc, id desc limit 1;
    else
      select * into neighbor from public.wedding_photos where kind = 'gallery' and completed and deleted_at is null
        and (sort_order, id) > (photo.sort_order, photo.id) order by sort_order, id limit 1;
    end if;
    if neighbor.id is not null then
      update public.wedding_photos set sort_order = case when id = photo.id then neighbor.sort_order else photo.sort_order end
        where id in (photo.id, neighbor.id);
    end if;
  else
    raise exception 'INVALID_PHOTO' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.manage_wedding_photo(uuid,text,text,text) from public;
grant execute on function public.manage_wedding_photo(uuid,text,text,text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wedding-photos', 'wedding-photos', false, 6291456, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 6291456, allowed_mime_types = array['image/jpeg'];

drop policy if exists wedding_photo_upload on storage.objects;
-- 원본: 사진을 예약한 사람이 2시간 안에 한 번만 올립니다.
-- 작은 사진(…/번호.thumb.jpg): 예약한 사람이 2시간 안에, 또는 관리자가 언제든(예전 사진용) 올립니다.
create policy wedding_photo_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'wedding-photos' and (
    exists (
      select 1 from public.wedding_photos p where p.object_path = name and p.owner_id = auth.uid()
        and not p.completed and p.deleted_at is null and p.created_at > now() - interval '2 hours'
    )
    or (name like '%.thumb.jpg' and exists (
      select 1 from public.wedding_photos p where p.object_path = regexp_replace(name, '\.thumb\.jpg$', '.jpg')
        and (public.is_wedding_admin()
          or (p.owner_id = auth.uid() and p.deleted_at is null and p.created_at > now() - interval '2 hours'))
    ))
  )
);
drop policy if exists wedding_photo_download on storage.objects;
-- 원본과 작은 사진은 같은 공개 조건을 따릅니다.
create policy wedding_photo_download on storage.objects for select to anon, authenticated using (
  bucket_id = 'wedding-photos' and (
    public.is_wedding_admin() or exists (
      select 1 from public.wedding_photos p where p.object_path = regexp_replace(name, '\.thumb\.jpg$', '.jpg')
        and p.kind = 'gallery' and p.published and p.completed and p.deleted_at is null
    )
  )
);

commit;
