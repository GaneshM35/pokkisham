# Architecture overview

Status: **Milestone 2: authentication and family workspaces.** Sign-in, workspaces,
invitations, roles and RLS are live. The dashboard still uses sample data until Milestone 3.
Access rules are described in [identity and access](identity-and-access.md).

## Shape of the system

```mermaid
flowchart LR
  subgraph Clients
    Web["apps/web<br/>Next.js 16 (App Router)"]
    Mobile["apps/mobile<br/>Expo SDK 58"]
  end
  subgraph Shared["packages/* (pure TypeScript)"]
    Types[shared-types]
    Logic[business-logic]
    Valid[validation]
    Api[api-client]
    Tokens[ui-tokens]
    Demo[demo-data]
  end
  subgraph Supabase["Supabase"]
    Auth[Auth]
    DB[(Postgres + RLS)]
    Storage[(Private Storage)]
  end
  Web --> Logic & Valid & Tokens & Demo
  Mobile --> Logic & Valid & Tokens & Demo
  Web -- "@supabase/ssr, cookies" --> Auth & DB
  Mobile -- "api-client, Keychain/Keystore session" --> Auth & DB
  DB --- Storage
```

There is no separate backend service. Next.js server code (Server Components, Server
Actions, Route Handlers) and Supabase together act as the backend. Authorization is
enforced **in Postgres via Row Level Security**, so the same rules protect the web app,
the mobile app and any future client.

## Repository layout

| Path                      | Responsibility                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `apps/web`                | Next.js web app. UI, server rendering, Supabase SSR client.                        |
| `apps/mobile`             | Expo app (iOS + Android). Sign-in/out and overview screen.                         |
| `packages/shared-types`   | Domain types and enumerations (asset classes, roles, privacy levels, modules).     |
| `packages/business-logic` | **All** financial maths and formatting: money, FX, net worth, allocation, returns. |
| `packages/validation`     | zod schemas for records and environment variables.                                 |
| `packages/api-client`     | Supabase client factory for non-Next runtimes.                                     |
| `packages/ui-tokens`      | Brand colours, type and spacing; generates the Tailwind theme CSS.                 |
| `packages/demo-data`      | Clearly labelled fictional dataset. Delete once real data flows.                   |
| `backend/supabase`        | Supabase CLI project: `config.jsonc` and SQL migrations.                           |
| `backend/database`        | Database conventions and RLS/authorization tests (PGlite).                         |
| `backend/…`               | Import processors and scheduled jobs (later milestones).                           |
| `docs/`                   | Architecture, schema and security documentation.                                   |

### Dependency rules

- Apps depend on packages; packages never depend on apps.
- `shared-types` depends on nothing. `business-logic` depends only on `shared-types` and
  `decimal.js`. `validation` may use `business-logic`.
- Packages contain no React, no Next.js and no React Native imports. This keeps them
  usable from both apps, from tests and from server jobs, and avoids duplicate-React
  problems in Metro.
- Packages ship TypeScript source (`"exports": "./src/index.ts"`) with no build step.
  Next.js compiles them via `transpilePackages`; Metro and Vitest compile them natively.

## Key decisions

| Decision                                     | Why                                                                                        | Revisit when                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------- |
| npm workspaces (no Turborepo/pnpm)           | Already installed; Expo supports it; nothing extra to learn or maintain.                   | Builds become slow enough to need caching.   |
| React 19.3.0 and TypeScript 6.0 pinned       | Expo SDK 58 requires React 19.3.0; `eslint-config-next` does not yet support TypeScript 7. | Expo/Next support newer versions.            |
| ESLint 9 (not 10)                            | Next's React, import and a11y plugins don't yet support ESLint 10.                         | `eslint-config-next` supports ESLint 10.     |
| Money as decimal strings + `decimal.js`      | Exact arithmetic; strings survive JSON and Postgres `numeric` without loss.                | —                                            |
| Shared `buildFamilyOverview()`               | Web and mobile dashboards show identical numbers from one implementation.                  | —                                            |
| Tailwind v4 theme generated from TS tokens   | One source of truth for web and mobile; a test fails if `theme.css` drifts.                | —                                            |
| No chart library                             | Allocation is a stacked bar + legend; avoids a heavy dependency for one visual.            | Historical charts (Milestone 3/8).           |
| Publishable key (not legacy anon key) naming | Matches Supabase's current API key model. A legacy anon key works in the same variable.    | —                                            |
| Overview renders per request                 | Sample dates are relative to "today" in Asia/Kolkata.                                      | Real data arrives (it is per-user anyway).   |
| Mobile: no router yet                        | Two states (signed out / signed in) don't need one. Expo Router arrives with real screens. | Milestone 3 data screens.                    |
| Authorization in Postgres RLS + RPCs         | One enforcement point for web, mobile, scripts and any future API.                         | —                                            |
| Clients read only; writes via RPCs           | Multi-row invariants (last admin, subset rule) and audit entries are atomic in SQL.        | —                                            |
| RLS tests on PGlite (embedded Postgres)      | Runs in `npm test` in ~1 s with no Docker; real Postgres RLS semantics.                    | Add a CI job against `supabase start`.       |
| Invitation links shared manually             | Free Supabase mail is rate-limited; no extra email provider or cost.                       | Custom SMTP provider is approved.            |
| Hand-written `Database` types                | Type generation needs a linked project or Docker; types are small and reviewed.            | Project is linked: run `supabase gen types`. |

## Request and data flow

1. **Sign-in.** The user signs in with Supabase Auth. The web app keeps the session in
   cookies via `@supabase/ssr` (to be made `httpOnly`, see the security model); the proxy refreshes it on each request. Mobile
   keeps it in the Keychain / Keystore.
2. **Session check.** Server Components and Server Actions call `getUser()`, which is
   verified by the Auth server, through `lib/workspace.ts`. The active family is a cookie
   preference; membership is re-read from the database on every request.
3. **Queries.** All queries run **as the user**, using the publishable key plus the user's
   JWT, so RLS returns only rows the user may see. Mutations call RPCs, which check
   permissions and write the audit log.
4. **Calculations (Milestone 3).** Record rows are shaped into a `FamilySnapshot` and
   passed to `buildFamilyOverview()`. The snapshot is already filtered by permissions, so
   calculations never see data the viewer isn't allowed to see.
5. **Secret key.** It is reserved for trusted server jobs (imports, scheduled reminders)
   and is never used to serve user requests.

### Auth routes (web)

| Route              | Purpose                                                             |
| ------------------ | ------------------------------------------------------------------- |
| `/signup`          | Create an account (sends a confirmation email)                      |
| `/login`           | Sign in; honours a safe `?next=` path                               |
| `/forgot-password` | Request a reset link                                                |
| `/auth/confirm`    | Landing route for email links (PKCE `code` or `token_hash`)         |
| `/reset-password`  | Choose a new password (requires the recovery session)               |
| `/onboarding`      | Create a family workspace (first or additional)                     |
| `/invite/[token]`  | Preview and accept an invitation                                    |
| `/family`          | People, roles, invitations, add person, remove access, leave        |
| `/settings`        | Profile, password link, workspace settings, roles matrix, audit log |

## Free-tier hosting and limits

Development targets free tiers only. Verify current terms before relying on them:

- **Supabase Free:** small database and storage quotas, projects **pause after a period of
  inactivity**, and **no automated backups** on the free plan. Before storing real
  documents we must have our own export/backup and tested restore (see security docs).
- **Vercel Hobby:** limited to personal, non-commercial use, with usage caps.
- **Expo:** local development with Expo Go is free; EAS cloud builds have a limited free
  quota. Local builds need Xcode / Android Studio.

Portability: the database is plain Postgres with SQL migrations in the repo, files are
in S3-compatible storage, and the web app is a standard Next.js app — each can move to
another host without rewriting application code.
