# Environments

Pokkisham runs in two fully separate environments. Nothing is shared between them:
not the database, the users, the storage, or the keys.

| Environment     | Supabase project                                | Data                       | Who uses it                       |
| --------------- | ----------------------------------------------- | -------------------------- | --------------------------------- |
| **development** | The existing project ("Pokkisham", Milestone 2) | Synthetic only, disposable | Local dev, previews, hosted tests |
| **production**  | Not created yet — needs approval (see below)    | Real family data           | The family                        |

Until a production project exists, **the existing project is development**. Do not enter
real names, documents or amounts into it. Every non-production build shows a banner
saying so.

The Supabase dashboard and CLI call the existing project's main branch "production".
That is Supabase's name for a project's default branch, not our environment.

## What goes where

| Setting                                        | Development                                                                 | Production                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------- |
| Supabase URL + publishable key                 | `apps/web/.env.local`, `apps/mobile/.env`, Vercel _Development_ + _Preview_ | Vercel _Production_, mobile release build profile         |
| `NEXT_PUBLIC_APP_ENV` / `EXPO_PUBLIC_APP_ENV`  | `development` (or unset) / `preview`                                        | `production` — the only place it is set                   |
| `SITE_URL` / `EXPO_PUBLIC_SITE_URL`            | `http://localhost:3000` or the preview URL                                  | The production web address                                |
| Server secrets (future: `SUPABASE_SECRET_KEY`) | Dev project's key, server-only                                              | Prod project's key, server-only, Vercel _Production_ only |
| Migration target                               | `--target development`                                                      | `--target production`                                     |
| Storage buckets + policies                     | Created by migrations                                                       | Created by the same migrations                            |
| Auth settings (dashboard)                      | Checklist below                                                             | Same checklist, production URLs                           |

Rules that hold everywhere:

- Only the URL and **publishable** key are ever given a `NEXT_PUBLIC_` or `EXPO_PUBLIC_`
  prefix. Those values are compiled into bundles anyone can read; RLS protects the data.
- A secret key never goes into a client bundle, an `.env.example`, Git, or a log. The apps
  don't use one today. Tests fail if app or package source mentions it, or if a public
  variable name looks like a secret.
- Each environment's keys are created in, and belong to, that project. Never copy a key
  from one project into the other environment's settings.

## Database targets

Project refs are kept in `backend/supabase/targets.local.json`, which is gitignored:

```json
{
  "development": { "projectRef": "<dev ref>" },
  "production": { "projectRef": "" }
}
```

Copy `backend/supabase/targets.example.json` to create it. Every hosted command names its
target, and the script passes that ref to the CLI as `--remote=<ref>`:

```bash
npm run db:status -- --target development   # applied vs pending migrations
npm run db:push   -- --target development   # dry run → type "development" → apply
npm run functions:deploy -- --target development   # Edge Functions, same confirmation
npm run test:hosted                         # development only
```

`db push` and `functions deploy` refuse any target other than `development`. Production
deploys stay blocked until a production project exists and you approve that separately.

The guards (`scripts/supabase-targets.mjs`, tested in `scripts/supabase-targets.test.ts`):

- **No implicit target.** Without `--target`, with an unknown name, or with no ref
  configured for that name, the command stops.
- **The CLI link is ignored.** The command prints the target it will use. If the CLI is
  linked somewhere else, it says so and still uses the named target. A forgotten
  `supabase link` can't redirect a push.
- **Separate projects only.** If development and production have the same ref, every
  command refuses to run.
- **Confirmation.** Deploys need typed confirmation of `development`. Without an
  interactive terminal, nothing is applied.
- **Hosted tests stay on development.** `test:hosted` creates and deletes users. It runs
  only if `apps/web/.env.local` points at the development project. A production URL,
  another project, or a missing target stops it before any test starts. The document
  storage suite checks the same project ref again before it creates anything.
- **Deploys stay on development.** `db:push` and `functions:deploy` refuse
  `--target production`.

Don't run `npx supabase db push`, `db query --remote` or `db reset --remote` by hand.

### Order of operations for a schema change

1. Write a new timestamped migration. Never edit one that has been pushed anywhere.
2. `npm run check` (includes the local PGlite RLS tests).
3. `npm run db:push -- --target development`. For document storage, also
   `npm run functions:deploy -- --target development`, then `npm run test:hosted`.
4. Production deploys are blocked. They need a separate approval after a production
   project exists.

## Auth settings checklist (per project, in the dashboard)

These settings are not in migrations, and `backend/supabase/config.jsonc` only configures
a local stack. Apply them by hand to each project and re-check after changes.

- Email provider: **Confirm email** on.
- Password policy: minimum 10 characters, letters and digits. Turn on leaked-password
  protection if the plan offers it.
- URL configuration: the Site URL, plus `<site>/auth/confirm` as a redirect URL. Production
  allows only production URLs; development may allow `localhost` and preview URLs.
- MFA: TOTP enrollment and verification on. Phone MFA off. See
  [lost-authenticator recovery](mfa-recovery.md).
- Custom SMTP: needed before real use, because the built-in mailer is rate-limited. Use a
  free tier where possible; no purchase without approval.

## Vercel (when connected)

Vercel has three environment scopes. Map them like this:

- **Production:** the production project's URL and publishable key,
  `NEXT_PUBLIC_APP_ENV=production`, and the production `SITE_URL`.
- **Preview** and **Development:** the development project's URL and publishable key,
  `NEXT_PUBLIC_APP_ENV=preview` or `development`, and `SITE_URL` for that deployment.
- **Server secrets**, when one is first needed: mark it _Sensitive_, scope it to the one
  environment it belongs to, and never give it a `NEXT_PUBLIC_` prefix.

`NEXT_PUBLIC_*` values are baked in at build time, so redeploy after changing them.

## Mobile builds

`EXPO_PUBLIC_*` values are embedded when the bundle is built.

- **Local / Expo Go:** `apps/mobile/.env` points at development.
- **Release builds** (EAS, later): each build profile (`development`, `preview`,
  `production`) sets its own `EXPO_PUBLIC_*` values through EAS environment variables.
  Only the `production` profile points at the production project and sets
  `EXPO_PUBLIC_APP_ENV=production`. EAS isn't set up yet.

## Local files

| File                                    | Read by                   | Committed                   |
| --------------------------------------- | ------------------------- | --------------------------- |
| `apps/web/.env.local`                   | Next.js, hosted tests     | No                          |
| `apps/mobile/.env`                      | Expo                      | No                          |
| `backend/supabase/targets.local.json`   | db scripts, hosted tests  | No                          |
| `backend/supabase/.temp/*`              | Supabase CLI (link state) | No                          |
| `*.env.example`, `targets.example.json` | Documentation only        | Yes — names only, no values |

No app reads a root `.env` file. If one exists, delete it so live keys don't sit in an
extra place.

## Creating the production project (requires approval)

1. Create a second project in the same Supabase organisation. Pick the region closest to
   the family, and give it a strong database password stored in a password manager.
   Check the plan first: free projects pause after inactivity, and backup options depend
   on the plan (Milestone 3, Phase 5).
2. Add its ref as `production` in `targets.local.json`.
3. Production deployment remains blocked by the wrapper. Any future production procedure requires separate explicit approval.
4. Apply the auth checklist above using production URLs.
5. Set the Vercel _Production_ variables and the mobile production profile.
6. Before any real document is uploaded, backups and a tested restore must be in place
   (Phase 5).
