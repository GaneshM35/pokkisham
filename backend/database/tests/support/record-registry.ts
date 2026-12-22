import type { Session } from './harness';

/**
 * Record tables (those with `managed_by_member_id`) and legal-owner tables
 * (`*_owners` tables, or any table with `record_id`, `member_id` and
 * `share_percent`) that are not referenced by `private.record_manager_id` /
 * `private.record_owner_ids`. Unregistered tables would leave newly linked
 * owners unconfirmable.
 */
export async function unregisteredRecordTables(root: Session): Promise<string[]> {
  const rows = await root.query<{ missing: string }>(`
    with helpers as (
      select p.proname, p.prosrc from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and p.proname in ('record_manager_id', 'record_owner_ids')
    ),
    record_tables as (
      select c.table_name, 'record_manager_id' as helper
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
      where c.table_schema = 'public' and c.column_name = 'managed_by_member_id'
      union
      select c.table_name, 'record_owner_ids'
      from information_schema.columns c
      where c.table_schema = 'public' and c.column_name = 'share_percent'
        and exists (select 1 from information_schema.columns x
                    where x.table_schema = 'public' and x.table_name = c.table_name and x.column_name = 'record_id')
        and exists (select 1 from information_schema.columns x
                    where x.table_schema = 'public' and x.table_name = c.table_name and x.column_name = 'member_id')
      union
      select c.table_name, 'record_owner_ids'
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
      where c.table_schema = 'public' and c.table_name <> 'investment_holding_owners' -- economic shares must never grant access
        and c.column_name = 'member_id' and c.table_name like '%\\_owners'
    )
    select r.helper || ': ' || r.table_name as missing
    from record_tables r
    where not exists (
      select 1 from helpers h
      where h.proname = r.helper and h.prosrc ~ ('public\\.' || r.table_name || '\\M')
    )
    order by 1
  `);
  return rows.map((r) => r.missing);
}

/**
 * Structural gaps on every public table that has managed_by_member_id.
 * A later financial table must pass the same checks before it can ship.
 */
export async function incompleteRecordTables(root: Session): Promise<string[]> {
  const rows = await root.query<{ gap: string }>(`
    with records as (
      select c.relname as table_name, c.oid, c.relrowsecurity as rls
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and exists (
          select 1 from pg_attribute a
          where a.attrelid = c.oid and a.attname = 'managed_by_member_id' and not a.attisdropped
        )
    ),
    gaps as (
      select table_name || ': privacy' as gap from records r
      where not exists (
        select 1 from pg_attribute a
        where a.attrelid = r.oid and a.attname = 'privacy' and not a.attisdropped
      )
      union all
      select table_name || ': family_id' from records r
      where not exists (
        select 1 from pg_attribute a
        where a.attrelid = r.oid and a.attname = 'family_id' and not a.attisdropped
      )
      union all
      select table_name || ': rls' from records r where not r.rls
      union all
      select table_name || ': unique family key' from records r
      where not exists (
        select 1 from pg_constraint con
        where con.conrelid = r.oid and con.contype in ('p', 'u')
          and pg_get_constraintdef(con.oid) ~ '\\(id, family_id\\)'
      )
      union all
      select table_name || ': manager family key' from records r
      where not exists (
        select 1 from pg_constraint con
        where con.conrelid = r.oid and con.contype = 'f'
          and pg_get_constraintdef(con.oid) ~ 'managed_by_member_id, family_id'
      )
      union all
      select table_name || ': view policy' from records r
      where not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = r.table_name and p.cmd = 'SELECT'
          and (p.qual like '%can_view_record%' or p.qual like '%can_view_document%'
               or p.qual like '%can_view_reminder%' or p.qual like '%can_view_investment%')
      )
      union all
      select table_name || ': edit guard' from records r
      where not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = r.table_name
          and p.cmd in ('UPDATE', 'ALL')
          and (coalesce(p.qual, '') || coalesce(p.with_check, ''))
              ~ 'can_edit_record|can_edit_document|can_edit_reminder'
      )
      and not exists (
        -- RPC-only tables have no client UPDATE grant; edits still go through
        -- a function that calls the shared edit helper.
        select 1 from pg_proc proc
        join pg_namespace ns on ns.oid = proc.pronamespace
        where ns.nspname = 'public'
          and proc.prosrc ~ 'can_edit_document|can_edit_record|can_edit_reminder'
          and proc.prosrc ~ r.table_name
      )
      union all
      select table_name || ': access state' from records r
      where not exists (
        select 1 from pg_proc proc
        join pg_namespace ns on ns.oid = proc.pronamespace
        where ns.nspname = 'private' and proc.proname = 'record_access_state'
          and proc.prosrc ~ r.table_name
      )
    )
    select gap from gaps
    union all
    select 'record_access_grants: same-family trigger'
    where not exists (
      select 1 from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_proc p on p.oid = t.tgfoid
      where c.relname = 'record_access_grants' and not t.tgisinternal
        and p.proname = 'check_grant_record_family'
    )
    order by 1
  `);
  return rows.map((r) => r.gap);
}
