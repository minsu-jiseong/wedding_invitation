-- 1. Authentication → Users → Add user에서 관리자 이메일/비밀번호 계정을 만드세요.
-- 2. 아래 이메일을 그 계정의 이메일로 바꾼 뒤 SQL Editor에서 실행하세요.
--    비밀번호나 service_role 키를 소스 코드에 기록하지 마세요.
insert into wedding_private.admins(user_id)
select id from auth.users
where lower(email) = lower('YOUR_ADMIN_EMAIL@example.com') and not is_anonymous
on conflict do nothing;

-- 결과가 1행인지 확인하세요. 0행이면 이메일 또는 계정 생성 여부를 확인하세요.
select u.email from wedding_private.admins a join auth.users u on u.id = a.user_id;
