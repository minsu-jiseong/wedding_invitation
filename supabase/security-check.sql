-- 지금 데이터베이스의 권한 상태를 보기만 하는 조회입니다(아무것도 바꾸지 않습니다). SQL Editor에서 실행하세요.
-- 결과 표는 하나로 합쳐 나옵니다. 화면을 캡처하거나 CSV로 내려받아 전해 주시면 파일 내용과 맞는지 비교할 수 있습니다.
-- 계좌번호·이름 같은 내용은 조회하지 않습니다. 관리자는 수만 셉니다.
with
tables_rls as (
  select 'table' as kind, n.nspname || '.' || c.relname as name,
    'rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity as detail
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('public', 'wedding_private')
),
table_grants as (
  select 'grant' as kind, table_schema || '.' || table_name as name,
    grantee || ': ' || string_agg(privilege_type, ',' order by privilege_type) as detail
  from information_schema.role_table_grants
  where table_schema in ('public', 'wedding_private') and grantee in ('anon', 'authenticated', 'PUBLIC')
  group by table_schema, table_name, grantee
),
policies as (
  select 'policy' as kind, schemaname || '.' || tablename || ' / ' || policyname as name,
    cmd || ' to ' || array_to_string(roles, ',') || ' using ' || coalesce(qual, '-') || ' check ' || coalesce(with_check, '-') as detail
  from pg_policies
  where schemaname in ('public', 'wedding_private') or (schemaname = 'storage' and tablename = 'objects')
),
functions as (
  select 'function' as kind, p.oid::regprocedure::text as name,
    'definer=' || p.prosecdef
    || ' search_path=' || coalesce(array_to_string(p.proconfig, ','), '(none)')
    || ' anon=' || has_function_privilege('anon', p.oid, 'execute')
    || ' authenticated=' || has_function_privilege('authenticated', p.oid, 'execute') as detail
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'wedding_private')
),
buckets as (
  select 'bucket' as kind, id as name,
    'public=' || public || ' size_limit=' || coalesce(file_size_limit::text, '(none)') || ' types=' || coalesce(array_to_string(allowed_mime_types, ','), '(any)') as detail
  from storage.buckets
),
admins as (
  select 'admins' as kind, 'wedding_private.admins' as name,
    count(*) || ' admin(s), anonymous among them: ' || count(*) filter (where u.is_anonymous) as detail
  from wedding_private.admins a left join auth.users u on u.id = a.user_id
),
schema_usage as (
  select 'schema' as kind, 'wedding_private' as name,
    'anon usage=' || has_schema_privilege('anon', 'wedding_private', 'usage')
    || ' authenticated usage=' || has_schema_privilege('authenticated', 'wedding_private', 'usage') as detail
)
select * from tables_rls
union all select * from table_grants
union all select * from policies
union all select * from functions
union all select * from buckets
union all select * from admins
union all select * from schema_usage
order by kind, name;
