-- 관리자 페이지의 '완전 삭제'용 권한입니다. 이미 사진 설정을 마친 프로젝트에서 SQL Editor로 한 번 실행하세요.
-- 다른 사진·응답·방명록은 지우거나 바꾸지 않으며, 다시 실행해도 됩니다.
-- 순서: 관리자 화면이 먼저 저장 공간의 원본과 작은 사진을 지우고, 그다음 delete_wedding_photos로 목록에서 지웁니다.
begin;

drop policy if exists wedding_photo_admin_delete on storage.objects;
-- 저장 공간의 파일은 관리자만, 그리고 보관함에 있는 사진이나 하객이 전한 사진의 파일만 지울 수 있습니다.
-- 청첩장에 나오는 갤러리·표지 사진의 파일은 먼저 보관함으로 옮기기 전에는 지워지지 않습니다.
create policy wedding_photo_admin_delete on storage.objects for delete to authenticated using (
  bucket_id = 'wedding-photos' and public.is_wedding_admin() and exists (
    select 1 from public.wedding_photos p
    where p.object_path = regexp_replace(name, '\.thumb\.jpg$', '.jpg')
      and (p.kind = 'guest' or p.deleted_at is not null)
  )
);

create or replace function public.delete_wedding_photos(p_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare
  photo public.wedding_photos;
  removed integer := 0;
begin
  if not public.is_wedding_admin() then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) > 100 then raise exception 'INVALID_PHOTO' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('wedding-gallery', 0));
  for photo in select * from public.wedding_photos where id = any(p_ids) order by id for update loop
    if photo.kind <> 'guest' and photo.deleted_at is null then raise exception 'ARCHIVE_FIRST' using errcode = '22023'; end if;
    -- 파일이 남아 있으면 목록만 지우지 않습니다(남은 파일이 공간을 계속 차지하지 않도록).
    if exists (select 1 from storage.objects where bucket_id = 'wedding-photos'
      and name in (photo.object_path, regexp_replace(photo.object_path, '\.jpg$', '.thumb.jpg'))) then
      raise exception 'PHOTO_FILES_REMAIN' using errcode = '22023';
    end if;
    delete from public.wedding_photos where id = photo.id;
    removed := removed + 1;
  end loop;
  return removed;
end;
$$;
revoke all on function public.delete_wedding_photos(uuid[]) from public;
grant execute on function public.delete_wedding_photos(uuid[]) to authenticated;

commit;
