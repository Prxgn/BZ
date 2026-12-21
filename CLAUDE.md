@AGENTS.md

# Working on Ticket Ledger

Back-office app for convenience stores and gas stations: lottery, fuel,
daily close-out, purchases, tax. Ten real stores use the live deployment,
one of them daily with real money in it. Read that sentence again before
doing anything irreversible.

## Where you are pointed

`.env` points local development at **ticketledger_dev**, a separate database
on the same Neon project with the same schema and none of the data. That is
deliberate. Until 21 Dec 2026 it pointed at the live database, so anything
run locally reached a real store's books.

- Rebuild the sandbox from nothing: `npx tsx scripts/dev-db.ts`
  (creates the database, runs every migration, makes a Sandbox store —
  sign in as `dev` / `devdevdev`, manager PIN `1111`).
- Reach production on purpose: `npx tsx scripts/with-prod.ts <script>`.
  Anything that writes also needs `I_MEAN_PROD=yes`.
- **Never** point `DATABASE_URL` at the live database to make something
  work. If a script needs production, it needs `with-prod.ts`.

## Starting from nothing

A fresh clone needs no credentials to be useful:

```bash
git clone https://github.com/Prxgn/BZ.git && cd BZ/ticketledger && npm install
npm run check          # the whole suite; needs no database
```

`npm install` works with no environment at all — `prisma generate` reads the
schema and never connects, and prisma.config.ts supplies a dead placeholder
so the strict resolve cannot fail an install. **Do not** reinstate
`env("DIRECT_DATABASE_URL")` there; it broke every fresh clone, every agent
and CI, which had invented a placeholder of its own to get around it.

To actually run the app you need the sandbox credentials, which are in
Vercel rather than in the repo:

```bash
npx vercel login && npx vercel link   # pick the bizzee team, ticketledger
npx vercel env pull .env              # writes the sandbox connection
npm run dev
```

That pulls the Development scope, which points at ticketledger_dev. It does
not include the PROD_* entries, so production is simply unreachable from a
machine set up this way — which is the right default.

**Working without a database at all.** An agent that cannot run `env pull`
can still do most of the work: `npm run check` and `npx tsc --noEmit` need
nothing, and pushing to `dev` redeploys
<https://ticketledger-git-dev-bizzee.vercel.app>, which runs on the sandbox.
Edit, check, push, look at the preview.

## The suite

`npx tsx scripts/check.ts` — around 1,970 plain-TypeScript checks, no test
framework. `npm run build` runs it before `next build`, so a failing check
fails the deploy.

**The house rule: every fix gets a check, and the check must be proven to
fail when the fix is reverted.** Not "a check that passes" — a check that
would have caught it. Revert the fix, watch it fail, put it back. Several
checks in here were written without doing that and cemented the bug they
were supposed to prevent: one pinned a CSS width that was itself the cause
of the layout being broken, so tightening it broke the checks.

Assert the property, not the mechanism. `width <= 112` survives a redesign;
`width:104px` does not, and a check that breaks on every edit gets edited
to pass.

## Lint

`npx eslint .` is **exactly 22 errors, 7 warnings**. That is the baseline,
not a target — it must not grow. If your change adds one, fix it.

## Migrations

`prisma migrate deploy` does not work here: it needs advisory locks over the
non-pooled endpoint, which is unreachable from this machine. Deploys do not
run migrations either — the build is `check.ts && next build`.

So: write `prisma/migrations/<timestamp>_<name>/migration.sql`, then
`npx tsx scripts/apply-migration.ts` for the sandbox, and the `with-prod.ts`
form for production. Write every migration so it can be applied twice
(`IF NOT EXISTS`) — they get applied by hand, to two databases, by people.

**Restart the dev server after `prisma generate`.** A new column otherwise
errors at runtime with a message that does not mention the client being
stale, and it will cost you twenty minutes.

## Tenancy

Ten stores share one database and must never see each other. Postgres will
not help: every reference between rows is a plain foreign key, so it is
perfectly happy for one store's purchase to be billed to another's vendor.

- Every query scopes to `session.storeId`.
- Every mutation that takes an id **from the request** proves the row
  belongs to the signed-in store before touching it — a scoped lookup, a
  `storeId` comparison, or a compound key that leads with the store.
- Every per-store unique leads with `storeId`.
- `npx tsx scripts/with-prod.ts scripts/tenant-audit.ts` asks the live data
  whether any of that has slipped.

check.ts enforces the first three. They are not style rules: the damage
from breaking one is a figure that is quietly wrong in two stores at once.

## Roles

`lib/auth/policy.ts` is the single place that decides access. A CLERK gets
Inbox, Lottery and Account; everything else is owner-only. `platformAdmin`
is a separate flag, not a third role — it crosses the tenancy boundary and
is read from the live row on every request, never from the session cookie.

Routes under `/api/lottery/` are reachable by clerks by design, so anything
owner-only in there calls `requireOwner` itself.

## This is not the Next.js you know

Version 16 with Turbopack. Read `node_modules/next/dist/docs/` before
touching routing, middleware or data fetching. `middleware.ts` is
`proxy.ts`; `headers()` is async; typed routes only regenerate once the dev
server has run.

A client component must not import, even indirectly, a module that reaches
Prisma or a `node:` builtin. That is not a warning or a bigger bundle —
Turbopack panics and the page 500s, naming the builtin and nothing about
the import chain. check.ts catches it.

## Style

Comments say *why*, especially why an obvious alternative is wrong. Most of
the comments in this codebase are a bug's post-mortem, and they are the
reason the bug has not come back. Keep writing them that way.
