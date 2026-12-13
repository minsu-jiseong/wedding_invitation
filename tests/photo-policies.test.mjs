import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const admin = '00000000-0000-4000-8000-000000000001';
const guest = '00000000-0000-4000-8000-000000000002';
const other = '00000000-0000-4000-8000-000000000003';
const ids = Array.from({ length: 8 }, (_, i) => `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
let db;

async function asUser(role, user, query, params = []) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(user ? { sub: user, is_anonymous: user !== admin } : {})]);
  try { return await db.query(query, params); } finally { await db.exec('reset role'); }
}
const reserve = (user, id, kind = 'guest') => asUser('authenticated', user, 'select public.reserve_wedding_photo($1,$2,$3,$4,$5,$6) as photo', [id, kind, '보내는 사람', '축하합니다', '사진 설명', '웨딩 사진']);

before(async () => {
  db = new PGlite();
  // Minimal Supabase-owned auth/storage schemas. RLS and RPCs below are the real production SQL.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text, is_anonymous boolean default false);
    create function auth.uid() returns uuid language sql stable as $$select (current_setting('request.jwt.claims', true)::jsonb->>'sub')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims', true)::jsonb$$;
    grant usage on schema auth, storage to anon, authenticated;
    grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid() primary key, bucket_id text, name text unique);
    alter table storage.objects enable row level security;
    grant select on storage.objects to anon, authenticated;
    grant insert on storage.objects to authenticated;
    insert into auth.users(id, email, is_anonymous) values
      ('${admin}', 'admin@example.com', false), ('${guest}', null, true), ('${other}', null, true);
  `);
  await db.exec(await readFile(new URL('../supabase/setup.sql', import.meta.url), 'utf8'));
  await db.query('insert into wedding_private.admins(user_id) values($1)', [admin]);
  await db.exec("update wedding_private.upload_settings set opens_at = now() - interval '1 day', closes_at = now() + interval '1 day', per_guest_limit = 2");
});
after(async () => { await db?.close(); });

test('관리자 허용 목록은 익명 사용자에게 공개되지 않으며 관리자만 권한을 얻는다', async () => {
  await assert.rejects(asUser('authenticated', guest, 'select * from wedding_private.admins'), /permission denied/);
  assert.equal((await asUser('authenticated', guest, 'select public.is_wedding_admin() as allowed')).rows[0].allowed, false);
  assert.equal((await asUser('authenticated', admin, 'select public.is_wedding_admin() as allowed')).rows[0].allowed, true);
  await assert.rejects(asUser('anon', null, 'select public.reserve_wedding_photo($1,$2)', [ids[0], 'guest']), /permission denied/);
});

test('하객은 자기 경로에만 업로드하며 갤러리 생성과 직접 테이블 변경을 할 수 없다', async () => {
  const { rows: [result] } = await reserve(guest, ids[0]);
  assert.equal(result.photo.object_path, `guest/${guest}/${ids[0]}.jpg`);
  await assert.rejects(reserve(guest, ids[1], 'gallery'), /ADMIN_REQUIRED/);
  await assert.rejects(asUser('authenticated', guest, 'update public.wedding_photos set published = true'), /permission denied/);
  await assert.rejects(asUser('authenticated', guest, 'insert into storage.objects(bucket_id,name) values($1,$2)', ['wedding-photos', `guest/${other}/${ids[0]}.jpg`]), /row-level security/);
  await asUser('authenticated', guest, 'insert into storage.objects(bucket_id,name) values($1,$2)', ['wedding-photos', result.photo.object_path]);
});

test('하객 사진은 완료 후에도 다른 하객과 방문객에게 보이지 않으며 관리자만 읽는다', async () => {
  await asUser('authenticated', guest, 'select public.complete_wedding_photo($1)', [ids[0]]);
  for (const [role, user] of [['anon', null], ['authenticated', other]]) {
    assert.equal((await asUser(role, user, 'select * from public.wedding_photos')).rows.length, 0);
    assert.equal((await asUser(role, user, 'select * from storage.objects')).rows.length, 0);
  }
  assert.equal((await asUser('authenticated', admin, 'select * from storage.objects')).rows.length, 1);
  // The sender can see their receipt, but not generate image download URLs.
  assert.equal((await asUser('authenticated', guest, 'select * from public.wedding_photos')).rows.length, 1);
  assert.equal((await asUser('authenticated', guest, 'select * from storage.objects')).rows.length, 0);
  await assert.rejects(asUser('authenticated', other, 'select public.complete_wedding_photo($1)', [ids[0]]), /ADMIN_REQUIRED/);
});

test('예약 ID는 재시도에 재사용하며 다른 사용자와 충돌하면 거절한다', async () => {
  await reserve(guest, ids[0]);
  assert.equal((await db.query('select count(*)::int as count from public.wedding_photos')).rows[0].count, 1);
  await assert.rejects(reserve(other, ids[0]), /PHOTO_UNAVAILABLE/);
  await reserve(guest, ids[1]);
  await assert.rejects(reserve(guest, ids[2]), /PHOTO_LIMIT/);
  await assert.rejects(asUser('authenticated', guest, 'select public.complete_wedding_photo($1)', [ids[1]]), /PHOTO_NOT_READY/);
});

test('등록 기간이 닫히면 하객의 새 사진을 받지 않는다', async () => {
  await db.exec('update wedding_private.upload_settings set enabled = false');
  await assert.rejects(reserve(other, ids[2]), /UPLOADS_CLOSED/);
  await db.exec('update wedding_private.upload_settings set enabled = true');
});

test('관리자가 완료 후 공개한 갤러리만 방문객이 조회·다운로드할 수 있다', async () => {
  for (const id of ids.slice(3, 5)) {
    const { rows: [record] } = await reserve(admin, id, 'gallery');
    await db.query('insert into storage.objects(bucket_id,name) values($1,$2)', ['wedding-photos', record.photo.object_path]);
    await asUser('authenticated', admin, 'select public.complete_wedding_photo($1)', [id]);
  }
  assert.equal((await asUser('anon', null, 'select * from public.wedding_photos')).rows.length, 0);
  await assert.rejects(asUser('authenticated', guest, 'select public.manage_wedding_photo($1,$2)', [ids[3], 'publish']), /ADMIN_REQUIRED/);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[3], 'publish']);
  const visible = (await asUser('anon', null, 'select * from public.wedding_photos')).rows;
  assert.deepEqual(visible.map(photo => photo.id), [ids[3]]);
  assert.equal((await asUser('anon', null, 'select * from storage.objects')).rows.length, 1);
});

test('표지는 하나만 유지하며 비공개와 보관·복원은 공개 상태를 되돌리지 않는다', async () => {
  for (const id of ids.slice(3, 5)) await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [id, 'cover']);
  assert.deepEqual((await db.query('select id from public.wedding_photos where is_cover')).rows.map(photo => photo.id), [ids[4]]);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[4], 'hide']);
  assert.equal((await db.query('select id from public.wedding_photos where is_cover')).rows.length, 0);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[3], 'archive']);
  assert.equal((await asUser('anon', null, 'select * from public.wedding_photos')).rows.length, 0);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[3], 'restore']);
  assert.equal((await asUser('anon', null, 'select * from public.wedding_photos')).rows.length, 0);
  await assert.rejects(asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[0], 'publish']), /INVALID_PHOTO/);
});

test('사진 순서를 앞뒤로 옮기면 정렬 순서가 실제로 바뀐다', async () => {
  const order = async () => (await db.query("select id from public.wedding_photos where kind = 'gallery' order by sort_order, id")).rows.map(photo => photo.id);
  assert.deepEqual(await order(), [ids[3], ids[4]]);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[4], 'up']);
  assert.deepEqual(await order(), [ids[4], ids[3]]);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[4], 'down']);
  assert.deepEqual(await order(), [ids[3], ids[4]]);
});
