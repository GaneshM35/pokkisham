# Database conventions

Applies from the first migration (Milestone 2). See
[`docs/database-schema/conceptual-schema.md`](../../docs/database-schema/conceptual-schema.md)
for the entity model.

- **Keys:** `uuid` primary keys (`gen_random_uuid()`), foreign keys with explicit
  `on delete` behaviour. Financial records use `on delete restrict` — history is never
  cascaded away.
- **Money:** `numeric(20, 4)` amount + `char(3)` currency column. Never `float`/`real`/`money`.
- **Quantities:** `numeric(24, 8)` (mutual fund units, fractional shares, grams of gold).
- **Dates:** `date` for calendar facts (trade date, maturity), `timestamptz` for events.
- **Timestamps:** every table has `created_at`, `updated_at` (trigger-maintained).
- **Tenancy:** every family-owned table has `family_id uuid not null`, indexed.
- **Ownership:** legal owners live in a join table pointing at `family_members`, never at
  `auth.users`. `managed_by_member_id` records who maintains the row.
- **Soft delete:** financial records use `archived_at` instead of `DELETE`.
- **RLS:** enabled on every table in `public` with no exceptions. Policies call
  `security definer` helper functions (e.g. `is_family_member(family_id)`,
  `can_view_record(...)`) kept in a private schema.
- **Tests:** each policy gets pgTAP or SQL-level tests covering own-family access,
  cross-family denial and privacy-level rules.
