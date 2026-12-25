# Pokkisham development constitution

Read this file and [`docs/development-roadmap.md`](docs/development-roadmap.md) before starting new work.

Pokkisham is a private family wealth platform: investments, insurance, documents, liabilities, reminders and net worth, with per-member ownership and privacy.

## Architecture

- Web: Next.js and TypeScript in `apps/web`
- Mobile: Expo / React Native in `apps/mobile`
- Backend: Supabase Auth, PostgreSQL RLS, Edge Functions
- Shared packages: types, business logic, validation, API client, UI tokens
- Do not introduce another backend framework or a paid service without approval

## Security rules

- Family Admin has no automatic access to another member’s private records
- Legal ownership is distinct from login identity and record management
- RLS and server-side checks protect every family record
- Protected data requires verified TOTP and AAL2
- Clients have `SELECT` only; writes go through audited security-definer RPCs
- Document Storage stays private; downloads use short-lived authorized URLs
- Assignment never grants visibility
- Never expose service-role credentials to web or mobile clients
- Never weaken MFA, RLS or privacy to make a feature easier

## Environments

- Development project: `twtznzcaqaihjwlwyhqn` (Tokyo). Synthetic data only
- Production is off-limits unless the user explicitly approves a specific operation
- Use the deployment wrapper with its read-only backup preflight before preview and apply. Record both results. Always pass `--target development`. Never trust the CLI default or linked project
- The CLI may label the development project “production”; that is not our environment
- Never use real family financial data or documents

## Backup gate

Operational two-copy backup is not approved. Continue with synthetic data. Do not change backup encryption, retention or recovery infrastructure without approval.

## Approval gates

Stop and ask before production changes, paid services, destructive data changes, privacy or MFA weakening, real family data, backup changes, or exposing private data externally.

## Coding and testing

- Keep financial calculations in shared business logic and avoid floating-point money
- Prefer additive migrations
- Add positive and negative authorization tests
- Run `npm run check` for local work
- Run `npm run test:hosted` only against development
- Never mark a milestone complete without evidence

## Autonomous work

Inspect the repository, implement the next approved roadmap milestone, test it, document it, and continue unless an approval gate is involved. Do not restart completed work.

## Permanent investment import decision

File-based investment imports are mandatory. Zerodha Console is the first broker adapter. No broker credentials, Kite or direct broker API dependency. Keep the accounting engine broker-neutral. Follow [decision 21 and the import review brief](docs/phase-6b-i-zerodha-report-design.md). Never guess layouts or manufacture missing values. Preserve source evidence, charge scope and private account boundaries. Require explicit confirmation before atomic posting and separate approval for allocations or external processing.

Phase 6B was accepted with conditions. 6B-I.0 through .2 were accepted. The separate broker-independent [6B-I.R remediation](docs/phase-6b-i-readiness-remediation.md) is approved. 6B-I.R was accepted with conditions. [6B-I.S](docs/phase-6b-i-report-specification-verification.md) permits independent verification of sanitized layouts and fictional fixtures only. 6B-I.S was accepted for equity tradebook CSV structure. Phase 6B-I.P1 approves only the local EQ-CSV-01 structural parser and synthetic tests. Stop after P1. An observed layout does not certify identifier scope, product or costs. Original reports must stay outside the workspace. External AI and OCR remain disabled. No additional parser, uploads, persistence, reconciliation, posting, restoration or 6C without new approval. Phase 6B-I follows 6B before 6C and requires explicit scope and parser-contract approval before implementation. Phase 6G expands broker and investment coverage. Use verified synthetic fixtures only. Keep all existing security and backup gates. Test, document and commit each completed subphase locally. No GitHub push or history rewrite without approval.

## Permission lifecycle

Follow [6A.10](docs/phase-6a-10-authorization-concurrency-remediation.md) for every new shared record. Register the parent lock, revalidate current authority and membership under lock, close grants at privacy and terminal transitions, and test both transaction orders on isolated PostgreSQL. Preserve historical audit and execution claims.
