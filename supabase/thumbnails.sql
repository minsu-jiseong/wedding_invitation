-- 갤러리 작은 사진(썸네일)용 저장 공간 권한입니다. 이미 사진 설정을 마친 프로젝트에서 SQL Editor로 한 번 실행하세요.
-- 사진·응답·방명록은 지우거나 바꾸지 않으며, 다시 실행해도 됩니다.
begin;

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
