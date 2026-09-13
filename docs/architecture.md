# Ingestion engine — directory structure

The blueprint asked for a Node.js/Python backend tree. This system is
Next.js App Router + Prisma on Vercel, so a separate backend service would
mean two deploy targets, two auth implementations, and a network hop for
every query. The structure below is the same separation of concerns mapped
onto the stack that is actually running.

Bold entries exist today. The rest is the buildout.

```
ticketledger/
├── app/api/                            # HTTP surface (thin — no business logic)
│   ├── **auth/**                       # login (rate-limited), logout, me
│   ├── pos/
│   │   ├── **ingest/**                 # POST raw payload, format auto-detected
│   │   ├── **days/**                   # normalized register days
│   │   ├── **connections/**            # per-register tokens for unattended push
│   │   └── oauth/
│   │       ├── [provider]/authorize/   # OAuth start (Clover, Toast, Square)
│   │       ├── [provider]/callback/    # token exchange → PosOauthGrant
│   │       └── [provider]/sync/        # scheduled pull
│   ├── **daily/** **bank/** **setup/** # ERP CRUD
│   ├── **reports/summary/**            # single aggregation endpoint
│   ├── shifts/                         # shift close + over/short
│   ├── fuel/                           # tank readings, BOL, variance
│   ├── pricebook/                      # items, price changes, vendor invoices
│   └── assistant/query/                # NL → whitelisted query (Phase 4)
│
├── lib/
│   ├── **pos/**                        # THE INGESTION ENGINE
│   │   ├── **types.ts**                # NormalizedDayReport — the one shape
│   │   ├── **detect.ts**               # confidence scoring across adapters
│   │   ├── **xml.ts**                  # dependency-free XML reader
│   │   ├── **persist.ts**              # normalized → Postgres
│   │   └── adapters/
│   │       ├── **naxml.ts**            # Conexxus/PCATS — Gilbarco, Verifone
│   │       ├── **generic.ts**          # CSV + JSON, matched by meaning
│   │       ├── clover.ts               # OAuth REST
│   │       ├── toast.ts                # OAuth REST
│   │       └── ftpWatcher.ts           # legacy scheduled drop
│   ├── **modules/crud.ts**             # store-scoped CRUD factory
│   ├── **auth/**                       # scrypt, signed cookies, rate limit
│   │   └── tenantContext.ts            # sets app.tenant_id for RLS
│   ├── **lottery/**                    # book lifecycle, scan parsing, settlement
│   │   └── variance.ts                 # expected vs POS, persisted
│   ├── fuel/reconcile.ts               # book vs actual gallons
│   └── assistant/
│       ├── catalog.ts                  # allowed queries, parameterized
│       └── guard.ts                    # tenant + row-cap enforcement
│
├── **scripts/check.ts**                # 65 checks; gates every build
├── prisma/
│   ├── **schema.prisma**               # 25 models live
│   ├── **migrations/**
│   └── sql/001_rls_and_erp.sql         # RLS + Phase 2/3 extension
└── workers/                            # out-of-request work
    ├── ftpPoll.ts
    └── oauthSync.ts
```

## Why ingestion is a library, not a service

`lib/pos/` has no HTTP, no database, and no framework imports in the
adapters — they take a string and return a `NormalizedDayReport`. That is
what makes them testable without a server, which is why `scripts/check.ts`
can run known-answer tests over real vendor payloads on every build. If
ingestion volume ever justifies its own deploy target, this directory moves
out unchanged; nothing above it knows the difference.

## The three ingestion paths

All three converge on the same parser, so a store that switches register
brands changes nothing downstream.

1. **Push** — register or middleware POSTs to `/api/pos/ingest` with a
   per-connection token. Live today. Zero per-brand configuration: the
   format is detected on arrival.
2. **Pull** — OAuth grant stored per store; a scheduled worker calls the
   vendor API. Needed for Clover/Toast, which do not push.
3. **Drop** — legacy systems write a file to a folder or FTP endpoint; a
   watcher forwards it. Needs a small on-site forwarder for systems that
   cannot reach the internet themselves.

## RLS and connection pooling — the real constraint

Row-Level Security depends on `app.tenant_id` being set on the *same*
connection that runs the query. With a pooler this is only safe inside an
explicit transaction:

```ts
await prisma.$transaction(async (tx) => {
  await tx.$executeRawUnsafe(`SET LOCAL app.tenant_id = $1`, storeId);
  return tx.dailySale.findMany();
});
```

`SET LOCAL` scopes to the transaction, so a pooled connection handed to
another request cannot inherit the previous tenant. Using `SET` instead of
`SET LOCAL` here would be a cross-tenant leak, not a style choice.

Two consequences worth accepting deliberately:

- Every read goes through a transaction wrapper. Slightly slower, and it
  is a real change to how the app talks to the database.
- The app's role must not own the tables, or `FORCE ROW LEVEL SECURITY`
  is required (it is set in the DDL) — an owner otherwise bypasses every
  policy silently, and the protection looks present while doing nothing.

RLS does not replace the existing app-level scoping. It is the second
layer, for the case where someone later writes a query that forgets the
filter.

## Phase 4 — why not text-to-SQL

The blueprint asks for an LLM that translates questions into "safe, heavily
scoped SQL." Generating SQL against a live financial database is the part I
would push back on, even scoped to a tenant. Prompt injection through
ingested data is a live risk here — vendor names, item descriptions, and
register payloads all arrive from outside and all end up as text a model
reads. A model that writes SQL can be talked into writing different SQL.

The safer shape with the same user-facing capability:

1. **A query catalog.** Roughly 30–50 named, parameterized queries
   (`shift_variance_by_cashier`, `reorder_candidates`, `fuel_variance_trend`).
   Handwritten, reviewed, tested.
2. **The model picks and fills, it does not author.** Its output is a
   catalog id plus typed parameters — never SQL text.
3. **Execution is fixed.** Parameters are bound, the tenant comes from the
   session and never from model output, a row cap and timeout apply, and
   the connection is read-only.
4. **The model narrates the result.** It sees rows, not the database.

This answers "why was Shift 2 short?" and "when do I reorder Marlboro
Lights?" identically well, because those map to specific queries. What it
gives up is genuinely open-ended questions nobody anticipated — and that
tradeoff is worth it when the blast radius of a bad generated query is a
store's books.

If free-form SQL is wanted later, the safe version needs a read-only
replica, a hard statement timeout, an allowlist parser rejecting anything
that is not a single `SELECT`, and RLS underneath — none of which is
unreasonable, all of which is more than it sounds.

## Forecasting

Predictive run-rates need history the system does not have yet — a few
months of daily data per store. The schema supports it now
(`v_daily_performance`, per-item sales once the price book is populated),
so this is a matter of accumulating data before modeling, not of further
schema work. Worth revisiting once a store has a season behind it.
