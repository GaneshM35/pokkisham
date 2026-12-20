# POKKISHAM · பொக்கிஷம்

_Your family’s wealth. Your family’s future._

Pokkisham (“treasure”) is a private family wealth platform: investments, insurance,
documents, reminders and net worth for a whole family, with per-member ownership and
privacy.

> **Status: Milestone 3 — family workspaces, documents and mandatory TOTP locally.**
> Sign-up, sign-in, password reset, family workspaces, invitations, roles, documents and
> Postgres RLS are implemented. MFA is enforced in the local database and apps. The
> dashboard still shows clearly labelled **fictional sample data**. Do not enter real
> financial or personal information yet — see
> [_Required before real data_](docs/security/security-model.md#required-before-real-data).

## Repository

```
apps/
  web/              Next.js 16 web app (App Router, Tailwind CSS v4)
  mobile/           Expo SDK 58 app (iOS + Android) — sign-in, tabs for Overview, Family,
                    More (upcoming modules) and Settings, matching the web pages
packages/
  shared-types/     Domain types and enumerations
  business-logic/   Decimal-safe money, FX, net worth, allocation, returns, formatting
  validation/       zod schemas (auth, workspace, records, environment variables)
  api-client/       Supabase client factory for non-Next runtimes
  ui-tokens/        Brand colours, type, spacing → generated Tailwind theme
  demo-data/        Fictional sample family (remove once real data exists)
backend/
  supabase/         Supabase CLI project: config + SQL migrations
  database/         Schema conventions + RLS/authorization tests (embedded Postgres)
docs/               Architecture, database schema, security
```

## Prerequisites

- Node.js **22.12+** (24 recommended — see `.nvmrc`) and npm 10+
- For mobile: the **Expo Go** app on a phone, or Xcode (iOS Simulator) / Android Studio
  (Android Emulator)

## Getting started

```bash
npm install
```

### Web

```bash
npm run dev:web          # http://localhost:3000
```

Production build:

```bash
npm run build:web
npm run start -w @pokkisham/web
```

### Mobile

```bash
npm run dev:mobile       # starts Expo; scan the QR code with Expo Go
# or, with a simulator/emulator installed:
npm run ios -w @pokkisham/mobile
npm run android -w @pokkisham/mobile
```

### Supabase setup (required for sign-in)

Everything below uses free-tier Supabase. Nothing is purchased.

1. **Create a project** at [supabase.com](https://supabase.com) (free plan).
2. **Apply the database migrations.** Record the project ref as the `development` target, then
   push with the target named explicitly (see [environments](docs/operations/environments.md)):

   ```bash
   npx supabase login
   cp backend/supabase/targets.example.json backend/supabase/targets.local.json  # add the ref
   npm run db:push -- --target development
   ```

3. **Configure Auth** (Supabase → Authentication):
   - _Sign In / Providers → Email:_ turn on **Confirm email**.
   - _Policies / Passwords:_ minimum length **10**, require **letters and digits**.
   - _URL Configuration:_ Site URL `http://localhost:3000`. Add the redirect URL
     `http://localhost:3000/auth/confirm`, and later your production URL.
   - Optionally enable **leaked password protection**, if your plan offers it.
4. **Environment variables.** Each app reads its own file:

   ```bash
   cp apps/web/.env.example    apps/web/.env.local
   cp apps/mobile/.env.example apps/mobile/.env
   ```

   Fill in the project URL and the **publishable** key (Project Settings → API Keys). Set
   `SITE_URL` if the web app is not on `http://localhost:3000`. In `apps/mobile/.env`, set
   `EXPO_PUBLIC_SITE_URL` to the same web address, because invitation links and password
   reset emails created on the phone open the web app. Never put the secret key in
   any `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*` variable. All variables are catalogued in
   [`.env.example`](.env.example). A root `.env` file is **not** read by either app.

5. **Try it.** Run `npm run dev:web`, sign up, confirm your email, create a family and
   invite a second account from **Family**. The invitation link is shown to you to share,
   because email delivery of invitations isn't automated yet.

Free-tier notes: Supabase's built-in mailer sends only a few auth emails per hour, which
is enough for development. Projects pause after inactivity.

## Quality checks

```bash
npm run check            # format check + lint + typecheck (all workspaces) + tests
npm run test             # Vitest: packages, web helpers and database RLS tests
npm run test:db          # just the RLS / authorization tests (embedded Postgres, no Docker)
npm run test:hosted      # opt-in: end-to-end checks; development target only, refuses anything else
npm run db:status -- --target development   # which migrations a hosted target has applied
npm run db:push -- --target development     # dry run, typed confirmation, then apply
npm run typecheck        # every workspace, including web and mobile
npm run lint             # packages + mobile, then web (eslint-config-next)
npm run format           # Prettier
npm run bundle:check -w @pokkisham/mobile   # compile iOS + Android bundles with Metro
```

After editing `packages/ui-tokens/src/tokens.ts`, regenerate the web theme with
`npm run tokens:css` (a test fails if it is out of date).

## Documentation

- [Architecture overview](docs/architecture/overview.md) — structure, decisions, free-tier limits
- [Financial data principles](docs/architecture/financial-data.md) — money, definitions, ownership
- [Identity and access](docs/architecture/identity-and-access.md) — logins, people, roles, privacy, invitations, audit
- [Database schema](docs/database-schema/conceptual-schema.md) — implemented tables, decisions, planned entities
- [Backend](backend/README.md) and [database conventions & tests](backend/database/README.md)
- [Security model](docs/security/security-model.md) — current status, threat model, plan
- [Environments](docs/operations/environments.md) — development vs production, targets, Vercel, mobile
- [Backup architecture](docs/backup-architecture.md), [disaster-recovery runbook](docs/disaster-recovery-runbook.md), and [local disaster-recovery rehearsal](docs/local-disaster-recovery-rehearsal.md)

## Roadmap

| Milestone | Scope                                                                | Status  |
| --------- | -------------------------------------------------------------------- | ------- |
| 1         | Monorepo, web + mobile shells, shared packages, design system, docs  | ✅ Done |
| 2         | Auth, family workspace, invitations, roles, RLS, authorization tests | ✅ Done |
| 3         | Security, privacy, data protection and production readiness          | Active  |
| 4         | Dashboard on real data, manual assets, valuations, net worth         |         |
| 5         | Investments: stocks, funds, PPF/NPS, gold, FDs, bonds, transactions  |         |
| 6         | Insurance: policies, premiums, renewals, claims                      |         |
| 7         | Secure document vault                                                |         |
| 8         | Calendar, reminders, notifications                                   |         |
| 9         | Statement imports, XIRR, reports, OCR, AI assistant                  |         |
