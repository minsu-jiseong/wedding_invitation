-- 관리자 페이지의 '맨 앞으로 · 맨 뒤로 · 몇 번째로 옮기기'를 한 번에 처리하는 함수입니다.
-- 이미 사진 설정을 마친 프로젝트에서 SQL Editor로 한 번 실행하세요. 사진·응답·방명록은 지우지 않으며, 다시 실행해도 됩니다.
-- 실행하기 전에도 관리자 화면은 한 칸씩 여러 번 옮기는 방식으로 동작합니다(느릴 뿐입니다).
begin;

-- p_position: 관리자 화면의 사진 목록(표지 사진 제외, 보관함 제외)에서 1부터 센 자리입니다.
-- 목록 길이보다 크면 맨 뒤로 갑니다. 표지 사진은 갤러리 안에서 원래 자리를 그대로 지킵니다.
create or replace function public.move_wedding_photo(p_id uuid, p_position integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  photo public.wedding_photos;
  anchor integer;
  last_rank integer;
  total integer;
  target integer;
begin
  if not public.is_wedding_admin() then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  if p_position is null or p_position < 1 then raise exception 'INVALID_PHOTO' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('wedding-gallery', 0));
  select * into photo from public.wedding_photos where id = p_id for update;
  if not found or not photo.completed or photo.kind <> 'gallery' or photo.deleted_at is not null or photo.is_cover then
    raise exception 'INVALID_PHOTO' using errcode = '22023';
  end if;

  select count(*)::integer into total from public.wedding_photos p
    where p.kind = 'gallery' and p.completed and p.deleted_at is null and p.id <> p_id and not p.is_cover;
  target := least(p_position, total + 1);
  -- 다른 사진의 갤러리 전체 순번(rank)과 표지를 뺀 목록 순번(list_rank)을 구합니다.
  select o.rank, (select count(*)::integer from public.wedding_photos p
      where p.kind = 'gallery' and p.completed and p.deleted_at is null and p.id <> p_id)
    into anchor, last_rank
    from (
      select p.id, p.is_cover,
        row_number() over (order by p.sort_order, p.id)::integer as rank,
        row_number() over (partition by p.is_cover order by p.sort_order, p.id)::integer as list_rank
      from public.wedding_photos p
      where p.kind = 'gallery' and p.completed and p.deleted_at is null and p.id <> p_id
    ) o
    where not o.is_cover and o.list_rank = target;
  if last_rank is null then
    select count(*)::integer into last_rank from public.wedding_photos p
      where p.kind = 'gallery' and p.completed and p.deleted_at is null and p.id <> p_id;
  end if;

  -- 다른 사진은 2, 4, 6…으로 다시 매기고, 옮길 사진은 기준 사진 바로 앞(홀수) 또는 맨 끝에 둡니다.
  update public.wedding_photos p set sort_order = o.rank * 2
    from (
      select q.id, row_number() over (order by q.sort_order, q.id)::integer as rank
      from public.wedding_photos q
      where q.kind = 'gallery' and q.completed and q.deleted_at is null and q.id <> p_id
    ) o
    where p.id = o.id;
  update public.wedding_photos set sort_order = case when anchor is null then last_rank * 2 + 1 else anchor * 2 - 1 end where id = p_id;
  return target;
end;
$$;
revoke all on function public.move_wedding_photo(uuid, integer) from public;
grant execute on function public.move_wedding_photo(uuid, integer) to authenticated;

commit;
