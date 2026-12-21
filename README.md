# Ticket Ledger

Back-office software for convenience stores and gas stations: lottery
reconciliation, register close-outs, fuel, invoices, sales tax, and an
employee task/messaging side.

Built with Next.js 16 (App Router), Prisma 7 against Neon Postgres, and
deployed on Vercel.

## Running it

```bash
npm install
cp .env.example .env      # then fill in the values below
npx tsx scripts/dev-db.ts # builds the sandbox database
npm run dev               # http://localhost:3000
```

Sign in as `dev` / `devdevdev`, manager PIN `1111`. That is the **Sandbox**
store, in the sandbox database: empty, and nothing in it touches a real shop.

`prisma migrate deploy` is not used here — it needs advisory locks over the
non-pooled endpoint, which is unreachable from a laptop. `dev-db.ts` and
`apply-migration.ts` run the same migration files by hand instead.

`.env` needs:

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | Neon **pooled** string, naming `ticketledger_dev` — the app |
| `DIRECT_DATABASE_URL` | Neon **direct** string, same database — migrations |
| `AUTH_SECRET` | Any long random string; signs the session cookie |
| `PROD_*` | The live database. Optional, and used only by `with-prod.ts` |

Local development points at **ticketledger_dev**, a separate database with
the same schema and none of the data. Reaching the live one is deliberate:

```bash
npx tsx scripts/with-prod.ts scripts/tenant-audit.ts            # read
I_MEAN_PROD=yes npx tsx scripts/with-prod.ts scripts/set-role.ts # write
```

Outside a production deployment, opening the live database throws before the
first query (`lib/db/guard.ts`). Pointing `DATABASE_URL` at it to make
something work does not work, on purpose.

## Working on it

```bash
npm run dev     # the app, on the sandbox
npm run check   # ~1,990 checks; the build runs these first
npx eslint .    # must stay at 22 errors, 7 warnings
```

Work on `dev`, not `main`. Pushing `dev` redeploys
<https://ticketledger-git-dev-bizzee.vercel.app>, which runs against the
sandbox database. `main` is the live app that ten stores use, so it gets
merges, not direct pushes.

```bash
git switch dev
# ...edit, then:
npm run check && git commit -am "what changed and why" && git push
```

**On another computer.** The credentials are in Vercel, not in the repo, so
nothing needs copying by hand:

```bash
git clone https://github.com/Prxgn/BZ.git && cd BZ/ticketledger && npm install
npx vercel login && npx vercel link   # pick the bizzee team, ticketledger
npx vercel env pull .env
npm run dev
```

`npm install` works before any of the Vercel steps, and so does
`npm run check` — neither needs a database.

**Getting an agent on it.** `CLAUDE.md` is the briefing — the sandbox, the
rule that every fix needs a check proven to fail when reverted, the lint
baseline, the migration process, the tenancy invariants, the Turbopack
client-bundle trap. Claude Code reads it automatically; point any other
agent at it. Give an agent the repository and the `dev` branch and it has
everything it needs, including a database it cannot do damage with.

No credentials live in this repository. The seed scripts read passwords from
the environment and refuse to run without them.

## Deploying

Pushing to `main` deploys to production. Any other branch gets its own preview
URL.

Commits must be authored by a GitHub account with access to the Vercel
project, or the deployment is blocked with `TEAM_ACCESS_REQUIRED` before it
builds. Vercel matches on the commit author's email, not on who pushed.

Previews have their own environment variables, pointing at
`ticketledger_dev`. This was not always true: until 21 Dec 2026 they shared
production's, so a preview branch wrote to a real store's books. If those
variables are ever changed back, the preview refuses to serve rather than
opening the live database — see `lib/db/guard.ts`.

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
