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
    grant insert, delete on storage.objects to authenticated;
    insert into auth.users(id, email, is_anonymous) values
      ('${admin}', 'admin@example.com', false), ('${guest}', null, true), ('${other}', null, true);
  `);
  await db.exec(await readFile(new URL('../supabase/setup.sql', import.meta.url), 'utf8'));
  await db.query('insert into wedding_private.admins(user_id) values($1)', [admin]);
  await db.exec("update wedding_private.upload_settings set opens_at = now() - interval '1 day', closes_at = now() + interval '1 day', per_guest_limit = 2");
  await db.exec(await readFile(new URL('../supabase/rsvp.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/guestbook.sql', import.meta.url), 'utf8'));
  await db.exec("update wedding_private.rsvp_settings set opens_at=now()-interval '1 day',closes_at=now()+interval '1 day'; update wedding_private.guestbook_settings set closes_at=now()+interval '1 day'");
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

test('참석 응답은 본인과 관리자만 조회하며 재제출은 같은 응답을 수정한다', async () => {
  assert.equal((await asUser('anon', null, 'select public.wedding_rsvp_available() as available')).rows[0].available, true);
  const query = 'select public.submit_wedding_rsvp($1,$2,$3,$4,$5,$6) as receipt';
  const first = (await asUser('authenticated', guest, query, ['친구 은지',true,'groom',3,'축하합니다',true])).rows[0].receipt;
  await asUser('authenticated', other, query, ['친구 지은',false,'bride',0,'마음으로 축하해요',true]);
  const second = (await asUser('authenticated', guest, query, ['친구 은지',true,'groom',2,'인원 수정합니다',true])).rows[0].receipt;
  assert.equal(first.id, second.id);
  assert.equal((await asUser('authenticated', guest, 'select * from public.wedding_rsvps')).rows.length,1);
  assert.equal((await asUser('authenticated', guest, 'select public.my_wedding_rsvp() as response')).rows[0].response.party_size,2);
  await assert.rejects(asUser('anon',null,'select * from public.wedding_rsvps'),/permission denied/);
  await assert.rejects(asUser('authenticated',guest,'select public.list_wedding_rsvps()'),/ADMIN_REQUIRED/);
  await assert.rejects(asUser('authenticated',guest,'update public.wedding_rsvps set party_size=10'),/permission denied/);
});

test('참석 응답의 동의·이름·인원·등록 기간을 서버에서 검사한다', async () => {
  const query='select public.submit_wedding_rsvp($1,$2,$3,$4,$5,$6)';
  for(const values of [[' ',true,'groom',1,'',true],['친구',true,'groom',11,'',true],['친구',false,'bride',1,'',true],['친구',true,'other',1,'',true],['친구',true,'groom',1,'',false]]) {
    await assert.rejects(asUser('authenticated',guest,query,values),/INVALID_RSVP/);
  }
  await db.exec('update wedding_private.rsvp_settings set enabled=false');
  assert.equal((await asUser('anon',null,'select public.wedding_rsvp_available() as available')).rows[0].available,false);
  await assert.rejects(asUser('authenticated',guest,query,['친구',true,'groom',1,'',true]),/RSVP_CLOSED/);
  await db.exec('update wedding_private.rsvp_settings set enabled=true');
});

test('관리자의 참석 통계는 동행 인원을 포함하고 필터와 이름 검색을 적용한다', async () => {
  const all=(await asUser('authenticated',admin,'select public.list_wedding_rsvps() as result')).rows[0].result;
  assert.deepEqual(all.summary,{responses:2,attending:1,declined:1,guests:2,groom_guests:2,bride_guests:0});
  const filtered=(await asUser('authenticated',admin,'select public.list_wedding_rsvps(0,false,null,$1) as result',['지은'])).rows[0].result;
  assert.equal(filtered.total,1);
  assert.equal(filtered.items[0].guest_name,'친구 지은');
  assert.equal((await asUser('authenticated',admin,'select public.list_wedding_rsvps(0,null,null,$1) as result',['%'])).rows[0].result.total,0);
});

test('방명록의 공개 조회에는 인증 사용자 번호가 포함되지 않는다', async () => {
  await asUser('authenticated',guest,'select public.post_wedding_message($1,$2,$3,true)',[ids[5],'친구','행복한 시작을 축하해요']);
  const result=(await asUser('anon',null,'select public.list_wedding_messages() as result')).rows[0].result;
  assert.equal(result.items[0].message,'행복한 시작을 축하해요');
  assert.equal(result.items[0].is_mine,false);
  assert.equal(Object.hasOwn(result.items[0],'owner_id'),false);
  await assert.rejects(asUser('anon',null,'select * from public.wedding_guestbook'),/permission denied/);
  await assert.rejects(asUser('authenticated',other,'select public.manage_wedding_message($1,$2)',[ids[5],'delete']),/ADMIN_REQUIRED/);
  await assert.rejects(asUser('authenticated',guest,'select public.post_wedding_message($1,$2,$3,true)',[ids[6],'친구','새로운 축하']),/GUESTBOOK_COOLDOWN/);
});

test('방명록은 본인 수정·삭제와 관리자 숨김·복원을 구분한다', async () => {
  await asUser('authenticated',admin,'select public.manage_wedding_message($1,$2)',[ids[5],'hide']);
  assert.equal((await asUser('anon',null,'select public.list_wedding_messages() as result')).rows[0].result.items.length,0);
  const mine=(await asUser('authenticated',guest,'select public.list_wedding_messages() as result')).rows[0].result.items[0];
  assert.equal(mine.is_mine,true);
  assert.equal(mine.hidden,true);
  await asUser('authenticated',guest,'select public.post_wedding_message($1,$2,$3,true)',[ids[5],'친구','수정한 축하']);
  assert.equal((await asUser('anon',null,'select public.list_wedding_messages() as result')).rows[0].result.items.length,0);
  await asUser('authenticated',admin,'select public.manage_wedding_message($1,$2)',[ids[5],'show']);
  assert.equal((await asUser('anon',null,'select public.list_wedding_messages() as result')).rows[0].result.items[0].message,'수정한 축하');
  await asUser('authenticated',guest,'select public.manage_wedding_message($1,$2)',[ids[5],'delete']);
  assert.equal((await db.query('select count(*)::int as count from public.wedding_guestbook')).rows[0].count,0);
  await db.exec('update wedding_private.guestbook_limits set total=5');
  await assert.rejects(asUser('authenticated',guest,'select public.post_wedding_message($1,$2,$3,true)',[ids[6],'친구','제한 이후 글']),/GUESTBOOK_LIMIT/);
});

test('작은 사진은 원본과 같은 사람만 올리고 같은 공개 조건으로만 읽힌다', async () => {
  // 기존 프로젝트용 SQL은 다시 실행해도 됩니다.
  await db.exec(await readFile(new URL('../supabase/thumbnails.sql', import.meta.url), 'utf8'));
  const put = (user, name) => asUser('authenticated', user, 'insert into storage.objects(bucket_id,name) values($1,$2)', ['wedding-photos', name]);
  const thumb = (kind, owner, id) => `${kind}/${owner}/${id}.thumb.jpg`;
  await put(guest, thumb('guest', guest, ids[0]));
  await put(guest, thumb('guest', guest, ids[1]));
  await assert.rejects(put(other, thumb('guest', guest, ids[0])), /row-level security/);
  await assert.rejects(put(guest, thumb('gallery', admin, ids[3])), /row-level security/);
  await assert.rejects(put(guest, `guest/${guest}/${ids[0]}.thumb.thumb.jpg`), /row-level security/);
  await assert.rejects(put(guest, `guest/${guest}/${ids[0]}.png`), /row-level security/);
  // 관리자는 예전 사진의 작은 사진을 언제든 만들 수 있습니다.
  await put(admin, thumb('gallery', admin, ids[3]));
  await put(admin, thumb('gallery', admin, ids[4]));
  assert.equal((await asUser('anon', null, 'select name from storage.objects')).rows.length, 0);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[3], 'publish']);
  const visible = (await asUser('anon', null, 'select name from storage.objects order by name')).rows.map(row => row.name);
  assert.deepEqual(visible, [`gallery/${admin}/${ids[3]}.jpg`, thumb('gallery', admin, ids[3])]);
  assert.equal((await asUser('authenticated', guest, 'select name from storage.objects')).rows.length, 2);
  assert.equal((await asUser('authenticated', admin, 'select name from storage.objects')).rows.length, 7);
});

test('완전 삭제는 관리자만, 보관한 사진과 하객 사진만, 파일을 지운 뒤에만 된다', async () => {
  await db.exec(await readFile(new URL('../supabase/photo-delete.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/photo-delete.sql', import.meta.url), 'utf8'));
  const files = path => [path, path.replace(/\.jpg$/, '.thumb.jpg')];
  const removeFiles = (user, path) => asUser('authenticated', user, 'delete from storage.objects where bucket_id = $1 and name = any($2) returning name', ['wedding-photos', files(path)]);
  const removeRows = (user, list) => asUser('authenticated', user, 'select public.delete_wedding_photos($1::uuid[]) as removed', [list]);
  const guestPath = `guest/${guest}/${ids[0]}.jpg`;
  const galleryPath = `gallery/${admin}/${ids[3]}.jpg`;
  // 하객과 익명 방문자는 파일도 목록도 지울 수 없습니다.
  assert.equal((await removeFiles(guest, guestPath)).rows.length, 0);
  await assert.rejects(removeRows(guest, [ids[0]]), /ADMIN_REQUIRED/);
  await assert.rejects(asUser('anon', null, 'select public.delete_wedding_photos($1::uuid[])', [[ids[0]]]), /permission denied/);
  // 청첩장에 나오는 갤러리 사진은 보관함으로 옮기기 전에는 지우지 않습니다.
  assert.equal((await removeFiles(admin, galleryPath)).rows.length, 0);
  await assert.rejects(removeRows(admin, [ids[3]]), /ARCHIVE_FIRST/);
  // 파일이 남아 있으면 목록만 지우지 않습니다.
  await assert.rejects(removeRows(admin, [ids[0]]), /PHOTO_FILES_REMAIN/);
  assert.equal((await removeFiles(admin, guestPath)).rows.length, 2);
  await asUser('authenticated', admin, 'select public.manage_wedding_photo($1,$2)', [ids[3], 'archive']);
  assert.equal((await removeFiles(admin, galleryPath)).rows.length, 2);
  assert.equal((await removeRows(admin, [ids[0], ids[3]])).rows[0].removed, 2);
  assert.equal((await db.query('select count(*)::int as count from public.wedding_photos where id = any($1::uuid[])', [[ids[0], ids[3]]])).rows[0].count, 0);
  assert.equal((await db.query('select count(*)::int as count from storage.objects where name = any($1)', [[...files(guestPath), ...files(galleryPath)]])).rows[0].count, 0);
  // 이미 지운 사진을 다시 지우면 조용히 0장입니다.
  assert.equal((await removeRows(admin, [ids[0]])).rows[0].removed, 0);
});

test('사진을 원하는 자리로 한 번에 옮기며 표지 사진은 제자리를 지킨다', async () => {
  await db.exec(await readFile(new URL('../supabase/photo-move.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/photo-move.sql', import.meta.url), 'utf8'));
  await db.exec("delete from public.wedding_photos where kind = 'gallery'");
  const moveIds = Array.from({ length: 6 }, (_, i) => `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  for (const [index, id] of moveIds.entries()) {
    await db.query("insert into public.wedding_photos(id, owner_id, kind, object_path, completed, published, is_cover, sort_order) values($1,$2,'gallery',$3,true,true,$4,$5)",
      [id, admin, `gallery/${admin}/${id}.jpg`, index === 2, index + 1]);
  }
  const [a, b, cover, c, d, e] = moveIds;
  const all = async () => (await db.query("select id from public.wedding_photos where kind = 'gallery' order by sort_order, id")).rows.map(photo => photo.id);
  const move = (id, position, user = admin) => asUser('authenticated', user, 'select public.move_wedding_photo($1,$2) as position', [id, position]);
  // 관리자 목록(표지 제외)은 a b c d e. e를 맨 앞으로.
  assert.equal((await move(e, 1)).rows[0].position, 1);
  assert.deepEqual(await all(), [e, a, b, cover, c, d]);
  // 맨 뒤로(목록보다 큰 자리).
  assert.equal((await move(e, 999)).rows[0].position, 5);
  assert.deepEqual(await all(), [a, b, cover, c, d, e]);
  // a를 세 번째(목록 기준)로: b c a d e, 표지는 b와 c 사이 그대로.
  assert.equal((await move(a, 3)).rows[0].position, 3);
  assert.deepEqual(await all(), [b, cover, c, a, d, e]);
  await assert.rejects(move(cover, 1), /INVALID_PHOTO/);
  await assert.rejects(move(a, 0), /INVALID_PHOTO/);
  await assert.rejects(move(a, 1, guest), /ADMIN_REQUIRED/);
});

test('계좌는 관리자만 저장하고, 방문자는 공개한 계좌만 로그인 없이 읽는다', async () => {
  await db.exec(await readFile(new URL('../supabase/accounts.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/accounts.sql', import.meta.url), 'utf8'));
  const publicList = async () => (await asUser('anon', null, 'select public.wedding_gift_accounts() as result')).rows[0].result;
  // 저장 전에는 configured=false여서 청첩장이 기본 계좌(wedding.config.js)를 씁니다.
  assert.deepEqual(await publicList(), { configured: false, items: [] });
  // 시험용 가짜 번호입니다.
  const accounts = [
    { role: '신랑', holder: '신랑 이름', bank: '시험은행', number: '000-0000-0001', visible: true },
    { role: '신랑 아버지', holder: '아버지 이름', bank: '시험은행', number: '000-0000-0002', visible: false },
    { role: '신부 어머니', holder: '어머니 이름', bank: '', number: '', visible: true }
  ];
  const save = (user, list) => asUser('authenticated', user, 'select public.save_wedding_accounts($1::jsonb) as saved', [JSON.stringify(list)]);
  await assert.rejects(save(guest, accounts), /ADMIN_REQUIRED/);
  await assert.rejects(asUser('anon', null, 'select public.save_wedding_accounts($1::jsonb)', [JSON.stringify(accounts)]), /permission denied/);
  await assert.rejects(asUser('authenticated', guest, 'select public.admin_wedding_accounts()'), /ADMIN_REQUIRED/);
  for (const [role, user] of [['anon', null], ['authenticated', guest]]) {
    await assert.rejects(asUser(role, user, 'select * from public.wedding_accounts'), /permission denied/);
    await assert.rejects(asUser(role, user, "insert into public.wedding_accounts(role, side, holder) values ('신랑', '신랑 측', 'x')"), /permission denied/);
  }
  await assert.rejects(save(admin, [{ ...accounts[0], number: '000<script>' }]), /INVALID_ACCOUNT/);
  await assert.rejects(save(admin, [{ ...accounts[0], role: '친구' }]), /INVALID_ACCOUNT/);
  assert.equal((await save(admin, accounts)).rows[0].saved, 3);
  const shown = await publicList();
  assert.equal(shown.configured, true);
  assert.deepEqual(shown.items, [{ side: '신랑 측', role: '신랑', holder: '신랑 이름', bank: '시험은행', number: '000-0000-0001' }]);
  assert.equal((await asUser('authenticated', admin, 'select public.admin_wedding_accounts() as result')).rows[0].result.length, 3);
  // 모두 숨기면 청첩장에는 아무 계좌도 나오지 않습니다(기본 계좌로 되돌아가지 않음).
  await save(admin, accounts.map(account => ({ ...account, visible: false })));
  assert.deepEqual(await publicList(), { configured: true, items: [] });
});

test('보안 강화 SQL은 방문자 실행 권한을 빼고, 익명 계정을 새로 만들어도 넘을 수 없는 전체 한도를 둔다', async () => {
  // Supabase는 public 함수에 anon 실행 권한을 기본으로 줍니다. 그 상태를 흉내 낸 뒤 강화 SQL을 실행합니다.
  await db.exec('grant execute on function public.submit_wedding_rsvp(text,boolean,text,integer,text,boolean), public.list_wedding_rsvps(integer,boolean,text,text), public.save_wedding_accounts(jsonb) to anon');
  await db.exec(await readFile(new URL('../supabase/security-hardening.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/security-hardening.sql', import.meta.url), 'utf8'));
  const canRun = async (role, fn) => (await db.query('select has_function_privilege($1, $2, $3) as ok', [role, fn, 'execute'])).rows[0].ok;
  for (const fn of ['public.submit_wedding_rsvp(text,boolean,text,integer,text,boolean)', 'public.list_wedding_rsvps(integer,boolean,text,text)', 'public.save_wedding_accounts(jsonb)', 'public.reserve_wedding_photo(uuid,text,text,text,text,text)']) {
    assert.equal(await canRun('anon', fn), false, fn);
    assert.equal(await canRun('authenticated', fn), true, fn);
  }
  for (const fn of ['public.is_wedding_admin()', 'public.list_wedding_messages(integer)', 'public.wedding_gift_accounts()', 'public.wedding_rsvp_available()']) assert.equal(await canRun('anon', fn), true, fn);
  assert.equal((await db.query("select relrowsecurity from pg_class where oid = 'wedding_private.admins'::regclass")).rows[0].relrowsecurity, true);
  // 방명록 전체 한도: 지금 개수만큼으로 줄이면 새 글은 받지 않습니다(다른 익명 계정이어도).
  await db.exec('delete from wedding_private.guestbook_limits');
  const used = (await db.query('select count(*)::int as count from public.wedding_guestbook')).rows[0].count;
  await db.query('update wedding_private.capacity set guestbook = $1', [used + 1]);
  await asUser('authenticated', other, 'select public.post_wedding_message($1,$2,$3,true)', [ids[7], '하객', '첫 글']);
  await assert.rejects(asUser('authenticated', guest, 'select public.post_wedding_message($1,$2,$3,true)', ['30000000-0000-4000-8000-000000000001', '하객', '둘째 글']), /WEDDING_FULL/);
  // 참석 응답: 한도가 찼어도 이미 응답한 사람은 고칠 수 있고, 새 사람은 받지 않습니다.
  const responses = (await db.query('select count(*)::int as count from public.wedding_rsvps')).rows[0].count;
  await db.query('update wedding_private.capacity set rsvps = $1', [Math.max(responses, 1)]);
  const responder = (await db.query('select owner_id from public.wedding_rsvps limit 1')).rows[0]?.owner_id;
  if (responder) await asUser('authenticated', responder, "select public.submit_wedding_rsvp('고친 이름', true, 'groom', 2, '', true)");
  const fresh = '00000000-0000-4000-8000-000000000009';
  await db.query('insert into auth.users(id, is_anonymous) values($1, true)', [fresh]);
  await db.query('update wedding_private.capacity set rsvps = (select count(*) from public.wedding_rsvps)');
  await assert.rejects(asUser('authenticated', fresh, "select public.submit_wedding_rsvp('새 하객', true, 'bride', 1, '', true)"), /WEDDING_FULL/);
  // 하객 사진 전체 한도.
  await db.exec("update wedding_private.upload_settings set per_guest_limit = 100; update wedding_private.capacity set guest_photos = (select count(*) from public.wedding_photos where kind = 'guest')");
  await assert.rejects(reserve(fresh, '30000000-0000-4000-8000-000000000002'), /WEDDING_FULL/);
  await db.exec('update wedding_private.capacity set guest_photos = 2000, rsvps = 1000, guestbook = 1000');
  await reserve(fresh, '30000000-0000-4000-8000-000000000002');
});
