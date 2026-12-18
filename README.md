# POKKISHAM · பொக்கிஷம்

_Your family’s wealth. Your family’s future._

Pokkisham (“treasure”) is a private family wealth platform: investments, insurance,
documents, reminders and net worth for a whole family, with per-member ownership and
privacy.

> **Status: Milestone 1 — foundation.** The web and mobile apps run on clearly labelled
> **fictional sample data**. There is no sign-in, database or storage yet. Do not enter
> real financial or personal information. See
> [`docs/security/security-model.md`](docs/security/security-model.md).

## Repository

```
apps/
  web/              Next.js 16 web app (App Router, Tailwind CSS v4)
  mobile/           Expo SDK 58 app (iOS + Android) — skeleton
packages/
  shared-types/     Domain types and enumerations
  business-logic/   Decimal-safe money, FX, net worth, allocation, returns, formatting
  validation/       zod schemas (records, environment variables)
  api-client/       Supabase client factory for non-Next runtimes
  ui-tokens/        Brand colours, type, spacing → generated Tailwind theme
  demo-data/        Fictional sample family (remove once real data exists)
backend/            Supabase migrations, import processors, jobs (later milestones)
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

### Environment variables (optional in Milestone 1)

Both apps run without configuration. To prepare for Milestone 2, create a free Supabase
project and copy the examples:

```bash
cp apps/web/.env.example    apps/web/.env.local
cp apps/mobile/.env.example apps/mobile/.env
```

Fill in the project URL and **publishable** key (Supabase → Project Settings → API Keys).
The web Settings page shows whether configuration was detected — it never displays the
values. Never put the secret key in any `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*` variable.
All variables are catalogued in [`.env.example`](.env.example).

## Quality checks

```bash
npm run check            # format check + lint + typecheck (all workspaces) + tests
npm run test             # Vitest unit tests for shared packages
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
- [Conceptual database schema](docs/database-schema/conceptual-schema.md) — entities, privacy model
- [Security model](docs/security/security-model.md) — current status, threat model, plan

## Roadmap

| Milestone | Scope                                                                | Status  |
| --------- | -------------------------------------------------------------------- | ------- |
| 1         | Monorepo, web + mobile shells, shared packages, design system, docs  | ✅ Done |
| 2         | Auth, family workspace, invitations, roles, RLS, authorization tests | Next    |
| 3         | Dashboard on real data, manual assets, valuations, net worth         |         |
| 4         | Investments: stocks, funds, PPF/NPS, gold, FDs, bonds, transactions  |         |
| 5         | Insurance: policies, premiums, renewals, claims                      |         |
| 6         | Secure document vault                                                |         |
| 7         | Calendar, reminders, notifications                                   |         |
| 8         | Statement imports, XIRR, reports, OCR, AI assistant                  |         |
