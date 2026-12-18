-- Security-relevant shape of the application schemas, as one JSON document.
-- Computed on the hosted project and on a fresh database built from the
-- repository migrations; the two must be identical.
with
ns as (select oid from pg_namespace where nspname in ('public', 'private')),
-- Created by Supabase itself (automatic RLS on new tables), not by our migrations.
platform_functions as (select unnest(array['rls_auto_enable']) as name)
select json_build_object(
  'migrations', (
    select json_agg(version order by version) from supabase_migrations.schema_migrations
  ),
  'relations', (
    select json_agg(s order by s) from (
      select format('%s kind=%s rls=%s force=%s opts=%s', c.relname, c.relkind,
                    c.relrowsecurity, c.relforcerowsecurity, c.reloptions) as s
      from pg_class c where c.relnamespace in (select oid from ns) and c.relkind in ('r', 'v', 'm')
    ) q
  ),
  'columns', (
    select json_agg(s order by s) from (
      select format('%s.%s %s notnull=%s default=%s', c.relname, a.attname,
                    format_type(a.atttypid, a.atttypmod), a.attnotnull,
                    pg_get_expr(d.adbin, d.adrelid)) as s
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where c.relnamespace in (select oid from ns) and c.relkind in ('r', 'v')
        and a.attnum > 0 and not a.attisdropped
    ) q
  ),
  'constraints', (
    select json_agg(s order by s) from (
      select format('%s %s %s', conrelid::regclass, conname, pg_get_constraintdef(oid)) as s
      -- NOT NULL is compared per column; Postgres 18+ also lists it here (contype 'n').
      from pg_constraint where connamespace in (select oid from ns) and contype <> 'n'
    ) q
  ),
  'indexes', (
    select json_agg(s order by s) from (
      select pg_get_indexdef(i.indexrelid) as s
      from pg_index i join pg_class c on c.oid = i.indrelid
      where c.relnamespace in (select oid from ns)
    ) q
  ),
  'triggers', (
    select json_agg(s order by s) from (
      select format('%s %s %s enabled=%s', t.tgrelid::regclass, t.tgname, t.tgfoid::regproc,
                    t.tgenabled) as s
      from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where not t.tgisinternal and p.pronamespace in (select oid from ns)
    ) q
  ),
  'functions', (
    select json_agg(s order by s) from (
      select format('%s.%s(%s) returns %s definer=%s volatility=%s config=%s body_md5=%s anon=%s authenticated=%s',
                    n.nspname, p.proname, pg_get_function_identity_arguments(p.oid),
                    pg_get_function_result(p.oid), p.prosecdef, p.provolatile, p.proconfig,
                    md5(p.prosrc), has_function_privilege('anon', p.oid, 'execute'),
                    has_function_privilege('authenticated', p.oid, 'execute')) as s
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where p.pronamespace in (select oid from ns)
        and p.proname not in (select name from platform_functions)
    ) q
  ),
  'policies', (
    select json_agg(s order by s) from (
      select format('%s %s cmd=%s roles=%s permissive=%s using=%s check=%s', tablename,
                    policyname, cmd, roles, permissive, qual, with_check) as s
      from pg_policies where schemaname in ('public', 'private')
    ) q
  ),
  'table_privileges', (
    select json_agg(s order by s) from (
      select format('%s %s %s', r.role, c.relname, p.priv) as s
      from pg_class c
      cross join (values ('anon'), ('authenticated')) r(role)
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'),
                         ('REFERENCES'), ('TRIGGER')) p(priv)
      where c.relnamespace in (select oid from ns) and c.relkind in ('r', 'v', 'm')
        and has_table_privilege(r.role, c.oid, p.priv)
    ) q
  ),
  'column_privileges', (
    select json_agg(s order by s) from (
      select format('%s %s.%s %s', r.role, c.relname, a.attname, p.priv) as s
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      cross join (values ('anon'), ('authenticated')) r(role)
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE')) p(priv)
      where c.relnamespace in (select oid from ns) and c.relkind in ('r', 'v')
        and a.attnum > 0 and not a.attisdropped
        and has_column_privilege(r.role, c.oid, a.attnum, p.priv)
        and not has_table_privilege(r.role, c.oid, p.priv)
    ) q
  ),
  'schema_usage', json_build_object(
    'anon_private', has_schema_privilege('anon', 'private', 'usage'),
    'authenticated_private', has_schema_privilege('authenticated', 'private', 'usage')
  ),
  'auth_users_triggers', (
    select json_agg(s order by s) from (
      select format('%s %s', t.tgname, t.tgfoid::regproc) as s
      from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = 'auth.users'::regclass and p.pronamespace in (select oid from ns)
    ) q
  ),
  'seed', json_build_object(
    'permissions', (select json_agg(format('%s %s', key, category) order by key) from public.permissions),
    'system_roles', (
      select json_agg(s order by s) from (
        select format('%s %s %s', r.kind, r.name,
                      (select array_agg(rp.permission_key order by rp.permission_key)
                       from public.role_permissions rp where rp.role_id = r.id)) as s
        from public.roles r where r.family_id is null
      ) q
    )
  )
)::text as fingerprint;
