# backend/

Server-side concerns that are not part of a UI app.

| Folder               | Purpose                                                | Status         |
| -------------------- | ------------------------------------------------------ | -------------- |
| `supabase/`          | Supabase CLI project: `config.jsonc`, SQL migrations   | Milestone 2 ✅ |
| `database/`          | Schema conventions and RLS / authorization tests       | Milestone 2 ✅ |
| `import-processors/` | Statement parsers (e.g. Zerodha), run server-side only | Milestone 4, 8 |
| `scheduled-jobs/`    | Reminder generation and notifications                  | Milestone 7    |

## Migrations

All schema changes are timestamped SQL files in `supabase/migrations/`, never made
through the dashboard.

| Migration                       | Contents                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| `…120000_identity_and_families` | Profiles, families, people, permissions, roles, memberships, invitations, grants, audit log |
| `…120100_access_control`        | Helper functions, table privileges, RLS policies                                            |
| `…120200_workspace_rpcs`        | The audited RPCs that are the only write path                                               |

### Apply to your Supabase project

The CLI is a dev dependency (`npx supabase`). It needs your project ref and the database
password from Supabase → Project Settings → Database.

```bash
npx supabase login                                   # opens the browser once
npx supabase link --project-ref <ref> --workdir backend
npx supabase db push --workdir backend               # applies pending migrations
```

Local stack, optional (requires Docker): `npx supabase start --workdir backend`, then
`npx supabase db reset --workdir backend` to rebuild it from the migrations.

### Regenerate TypeScript types (after linking)

```bash
npx supabase gen types typescript --linked --schema public --workdir backend \
  > packages/shared-types/src/database.ts && npx prettier --write packages/shared-types/src/database.ts
```

## Rules

- No Next.js or React imports here. Shared logic comes from `packages/*`.
- Code that needs the Supabase **secret key** lives only here or in Next.js server code,
  never in a client bundle.
- Import processors treat every uploaded file as untrusted input.
