# backend/

See [the current roadmap](../docs/development-roadmap.md) for web and Android vault, MFA, Calendar and notification evidence. iOS and operational recovery remain pending. Use synthetic data only.

## Migrations

All schema changes are timestamped SQL files in `supabase/migrations/`, never made
through the dashboard.

| Migration                                      | Contents                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `…120000_identity_and_families`                | Profiles, families, people, permissions, roles, memberships, invitations, grants, audit log |
| `…120100_access_control`                       | Helper functions, table privileges, RLS policies                                            |
| `…120200_workspace_rpcs`                       | The audited RPCs that are the only write path                                               |
| `…19090000_owner_link_confirmation`            | Owner access for newly linked logins needs the record manager's confirmation                |
| `…20090000_document_storage`                   | Documents, owners, immutable versions, private bucket, document RPCs                        |
| `…20100000_document_upload_completion`         | Service-role pending-upload lookup; login deletion may clear creator and uploader           |
| `…20110000_login_deletion_memberships`         | Login deletion may clear who revoked a membership; the revocation stays                     |
| `…20120000_record_authorization`               | Audited grant/revoke, steward-only owners and manager, ended ownership history              |
| `20261221090000_mandatory_mfa`                 | mandatory mfa                                                                               |
| `20261221094500_upload_finish_preflight`       | upload finish preflight                                                                     |
| `20261222100000_document_metadata`             | document metadata                                                                           |
| `20261223100000_grant_active_membership`       | grant active membership                                                                     |
| `20261224100000_reminder_foundation`           | reminder foundation                                                                         |
| `20261224110000_reminder_login_deletion`       | reminder login deletion                                                                     |
| `20261224120000_document_reminder_integration` | document reminder integration                                                               |
| `20261224130000_in_app_notifications`          | in app notifications                                                                        |
| `20261224140000_investment_accounts`           | investment accounts                                                                         |
| `20261224150000_investment_ownership`          | investment ownership                                                                        |
| `20261224160000_investment_ledger`             | investment ledger                                                                           |
| `20261224170000_investment_transfers`          | investment transfers                                                                        |
| `20261224180000_investment_values`             | investment values                                                                           |

### Edge Functions

`supabase/functions/document-url` and `document-upload` handle every file download and
upload (see the [security model](../docs/security/security-model.md#documents-and-storage)).
Their logic is in `_shared/document-handlers.ts` and `_shared/document-rules.ts`, which
are unit-tested by `npm test`. Supabase supplies the server key to the functions at run
time; it is never stored here. Deploy with a target, like migrations:

```bash
npm run functions:deploy -- --target development
```

### Apply to a hosted project

Always go through the npm scripts, which take an explicit target and pass its project
ref to the CLI (`--remote=<ref>`). The project the CLI is _linked_ to is ignored, so a
stale `supabase link` can never redirect a push. Targets live in the gitignored
`supabase/targets.local.json` (copy `targets.example.json`). Details:
[docs/operations/environments.md](../docs/operations/environments.md).

```bash
npx supabase login                                   # opens the browser once
npm run db:status -- --target development            # applied vs pending migrations
npm run db:push -- --target development              # dry run, type "development", apply
npm run functions:deploy -- --target development     # Edge Functions, same confirmation
```

Both commands refuse `--target production`.

Do not run `npx supabase db push` directly. A migration that has been pushed to any
hosted project is never edited afterwards; fix forward with a new migration.

Local stack, optional (requires Docker): `npx supabase start --workdir backend`, then
`npx supabase db reset --workdir backend` to rebuild it from the migrations.

### Type updates

Review shared database types against the migrations in `supabase/migrations/`. Never rely on the CLI link.

## Rules

- No Next.js or React imports here. Shared logic comes from `packages/*`.
- Code that needs the Supabase **secret key** lives only here or in Next.js server code,
  never in a client bundle.
- Import processors treat every uploaded file as untrusted input.
