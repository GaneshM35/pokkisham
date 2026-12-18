# backend/

Server-side concerns that are not part of a UI app. Nothing here runs yet — Milestone 1
only reserves the structure.

| Folder               | Purpose                                                    | Arrives in     |
| -------------------- | ---------------------------------------------------------- | -------------- |
| `supabase/`          | Supabase CLI project: `config.toml`, SQL migrations, seeds | Milestone 2    |
| `database/`          | Schema conventions, RLS helper functions, policy tests     | Milestone 2    |
| `import-processors/` | Statement parsers (e.g. Zerodha), run server-side only     | Milestone 4, 8 |
| `scheduled-jobs/`    | Reminder generation and notifications                      | Milestone 7    |

## Migrations location

The Supabase CLI expects `<workdir>/supabase/migrations`. Rather than a separate
`backend/migrations/` folder, Milestone 2 will run:

```bash
npx supabase init --workdir backend
```

which creates `backend/supabase/config.toml` and `backend/supabase/migrations/`. All schema
changes go through timestamped SQL migrations there — never through the dashboard.

## Rules

- No Next.js or React imports here. Shared logic comes from `packages/*`.
- Code that needs the Supabase **secret key** lives only here or in Next.js server code,
  never in a client bundle.
- Import processors treat every uploaded file as untrusted input.
