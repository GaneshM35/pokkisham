import type { Session } from './harness';

/**
 * Record tables (those with `managed_by_member_id`) and legal-owner tables
 * (those with `record_id`, `member_id` and `share_percent`) that are not
 * referenced by `private.record_manager_id` / `private.record_owner_ids`.
 * Unregistered tables would leave newly linked owners unconfirmable.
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
      union all
      select c.table_name, 'record_owner_ids'
      from information_schema.columns c
      where c.table_schema = 'public' and c.column_name = 'share_percent'
        and exists (select 1 from information_schema.columns x
                    where x.table_schema = 'public' and x.table_name = c.table_name and x.column_name = 'record_id')
        and exists (select 1 from information_schema.columns x
                    where x.table_schema = 'public' and x.table_name = c.table_name and x.column_name = 'member_id')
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
