# Ticket Ledger

Back-office software for convenience stores and gas stations: lottery
reconciliation, register close-outs, fuel, invoices, sales tax, and an
employee task/messaging side.

Built with Next.js 16 (App Router), Prisma 7 against Neon Postgres, and
deployed on Vercel.

## Running it

```bash
npm install
cp .env.example .env     # then fill in the two values below
npx prisma migrate deploy
npm run dev
```

`.env` needs:

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | Neon **pooled** connection string — used by the app |
| `DIRECT_DATABASE_URL` | Neon **direct** connection string — used by migrations only |
| `AUTH_SECRET` | Any long random string; signs the session cookie |

No credentials live in this repository. The seed scripts read passwords from
the environment and refuse to run without them.

## Deploying

Pushing to `main` deploys to production. Any other branch gets its own preview
URL.

Commits must be authored by a GitHub account with access to the Vercel
project, or the deployment is blocked with `TEAM_ACCESS_REQUIRED` before it
builds. Vercel matches on the commit author's email, not on who pushed.

One caution: previews use the same environment variables as production, which
means the same database. A preview branch is not a sandbox — it writes to the
live store's data. Use a Neon database branch for anything that isn't a
read-only change.

## The build gate

`npm run build` runs `scripts/check.ts` before Next compiles anything, and
fails the build if any check fails. It is not a unit-test suite — it pins the
things that have actually broken in this codebase:

- the lottery money math (sold = end − start, cost-to-retail COGS, debits
  subtracted exactly once, free books excluded from cash but not inventory)
- barcode parsing per state, including learned layouts and validation suffixes
- role enforcement: every API route is scanned for a session guard that
  receives the request, and for scoping to `session.storeId`
- the invariants that keep a store reachable — a store can never be left
  without an enabled owner
- attachment handling: declared file types are checked against the file's own
  signature, and attachment bytes are authorised through their conversation

```bash
npm run check
```

## Layout

```
app/api/          route handlers, one directory per resource
lib/auth/         sessions, password hashing, the role policy, staff rules
lib/lottery/      derived lottery maths and barcode scanning
lib/inbox/        tasks, messages, attachments, record snapshots
lib/pos/          register-format adapters and detection
components/       UI, grouped by module
prisma/           schema and migrations
scripts/check.ts  the build gate
```

## Notes on a few decisions

**Money is `Float` today.** It should be `Decimal`; migrating means touching
74 columns with live data on them.

**Message attachments are stored in Postgres.** Deliberate and temporary — the
app stores no files elsewhere yet, and a photo of a till slip is worth more
than the tidiness of object storage. Size-capped, downscaled client-side, and
the `data` column is never selected outside the download route.

**Tenant isolation is enforced in application code**, verified by the build
gate rather than by database row-level security.
