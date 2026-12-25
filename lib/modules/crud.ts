import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { recordId } from "@/lib/recordId";
import { ownedElsewhere, refusal } from "./refusal";

// Most of the non-lottery modules are the same shape: a store-scoped list of
// rows you can create, edit, and delete. Rather than ten hand-written route
// files that each have to remember to scope by storeId (the exact thing that
// leaks one store's data into another's), they share this one factory.

type Delegate = {
  findMany: (args: unknown) => Promise<unknown[]>;
  create: (args: unknown) => Promise<unknown>;
  update: (args: unknown) => Promise<unknown>;
  delete: (args: unknown) => Promise<unknown>;
  findUnique: (args: unknown) => Promise<unknown>;
};

export interface CrudConfig {
  model: keyof typeof prisma;
  // Which fields a client is allowed to set. Anything else in the body is
  // dropped — so no request can reassign storeId and write into another store.
  fields: string[];
  numericFields?: string[];
  booleanFields?: string[];
  intFields?: string[];
  /* Fields naming a row in another table, and which table. Each is proved to
     be this store's before it is written, and an empty pick is no pick: ""
     is not the id of anything and the database refuses it. */
  refs?: Record<string, keyof typeof prisma>;
  nullableFields?: string[];
  /* A last pass over the fields a client sent, after they have been coerced
     and before anything is written. For the tidying that is particular to
     one table — a register department number with a stray space in it —
     rather than another flag on this config for every one of them. */
  clean?: (fields: Record<string, unknown>) => Record<string, unknown>;
  /* A rule the row has to satisfy that no single field can express: a
     check needs its number, an EFT needs its date. Returns the sentence
     to refuse with, or null. Runs after `clean`, on what will be written. */
  refuse?: (fields: Record<string, unknown>) => string | null;
  orderBy?: Record<string, "asc" | "desc">;
  include?: Record<string, unknown>;
  // Extra where-clause built from query params (e.g. ?date=2026-09-07).
  filter?: (params: URLSearchParams) => Record<string, unknown>;
}

// Anything filed against a day that hasn't happened skews every report that
// reads it. One day of slack past UTC so no timezone is refused its own
// current date; "next week" is the mistake actually worth catching.
function futureDateError(data: Record<string, unknown>): string | null {
  for (const key of ["date", "businessDate", "draftDate"]) {
    const v = data[key];
    if (typeof v === "string" && v && isTooFarAhead(v)) {
      return `${v} hasn't happened yet — pick a date up to today.`;
    }
  }
  return null;
}

function coerce(body: Record<string, unknown>, cfg: CrudConfig): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of cfg.fields) {
    if (!(f in body)) continue;
    const v = body[f];
    if (cfg.numericFields?.includes(f)) out[f] = Number(v) || 0;
    else if (cfg.intFields?.includes(f)) out[f] = Math.round(Number(v) || 0);
    else if (cfg.booleanFields?.includes(f)) out[f] = Boolean(v);
    else if (v === null || (v === "" && (cfg.nullableFields?.includes(f) || cfg.refs?.[f]))) out[f] = null;
    else out[f] = typeof v === "string" ? v.trim() : v;
  }
  return cfg.clean ? cfg.clean(out) : out;
}

export function crudHandlers(cfg: CrudConfig) {
  const delegate = () => prisma[cfg.model] as unknown as Delegate;

  async function refsAreOurs(fields: Record<string, unknown>, storeId: string): Promise<boolean> {
    for (const [field, model] of Object.entries(cfg.refs ?? {})) {
      const id = fields[field];
      if (id === undefined || id === null) continue;
      const row = (await (prisma[model] as unknown as Delegate).findUnique({ where: { id } })) as { storeId?: string } | null;
      if (row?.storeId !== storeId) return false;
    }
    return true;
  }

  /** Run a write; anything the database refuses comes back in words. */
  async function write(run: () => Promise<unknown>) {
    try {
      const row = await run();
      return NextResponse.json({ row });
    } catch (e) {
      const no = refusal(e);
      if (!no) throw e;
      return NextResponse.json({ error: no.error }, { status: no.status });
    }
  }

  return {
    async GET(request: Request) {
      const { session, response } = await requireSession(request);
      if (!session) return response;

      const params = new URL(request.url).searchParams;
      const rows = await delegate().findMany({
        where: { storeId: session.storeId, ...(cfg.filter ? cfg.filter(params) : {}) },
        ...(cfg.include ? { include: cfg.include } : {}),
        orderBy: cfg.orderBy ?? { createdAt: "desc" },
      });
      return NextResponse.json({ rows });
    },

    async POST(request: Request) {
      const { session, response } = await requireSession(request);
      if (!session) return response;

      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return NextResponse.json({ error: "Invalid body" }, { status: 400 });

      const fields = coerce(body, cfg);
      const dateErr = futureDateError(fields);
      if (dateErr) return NextResponse.json({ error: dateErr }, { status: 400 });
      const why = cfg.refuse?.(fields);
      if (why) return NextResponse.json({ error: why }, { status: 400 });

      if (!(await refsAreOurs(fields, session.storeId))) {
        return NextResponse.json({ error: ownedElsewhere.error }, { status: ownedElsewhere.status });
      }

      // The same record sent again, because the first answer never arrived.
      const id = recordId(body.id);
      const existing = id ? ((await delegate().findUnique({ where: { id } })) as { storeId?: string } | null) : null;
      if (existing && existing.storeId !== session.storeId) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      const include = cfg.include ? { include: cfg.include } : {};
      if (existing) return write(() => delegate().update({ where: { id }, data: fields, ...include }));

      return write(() =>
        delegate().create({
          data: { ...fields, ...(id ? { id } : {}), storeId: session.storeId },
          ...include,
        })
      );
    },

    async PATCH(request: Request) {
      const { session, response } = await requireSession(request);
      if (!session) return response;

      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return NextResponse.json({ error: "Invalid body" }, { status: 400 });
      const id = typeof body.id === "string" ? body.id : null;
      if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

      // Verify ownership before writing — without this, knowing a row id from
      // any store would be enough to edit it.
      const existing = (await delegate().findUnique({ where: { id } })) as { storeId?: string } | null;
      if (!existing || existing.storeId !== session.storeId) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }

      const fields = coerce(body, cfg);
      const dateErr = futureDateError(fields);
      if (dateErr) return NextResponse.json({ error: dateErr }, { status: 400 });
      /* On a PATCH the body may carry only what changed, so the rule is
         judged against the row as it will be, not against the fragment. */
      const why = cfg.refuse?.({ ...(existing as Record<string, unknown>), ...fields });
      if (why) return NextResponse.json({ error: why }, { status: 400 });

      if (!(await refsAreOurs(fields, session.storeId))) {
        return NextResponse.json({ error: ownedElsewhere.error }, { status: ownedElsewhere.status });
      }

      return write(() =>
        delegate().update({
          where: { id },
          data: fields,
          ...(cfg.include ? { include: cfg.include } : {}),
        })
      );
    },

    async DELETE(request: Request) {
      const { session, response } = await requireSession(request);
      if (!session) return response;

      const id = new URL(request.url).searchParams.get("id");
      if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

      const existing = (await delegate().findUnique({ where: { id } })) as { storeId?: string } | null;
      if (!existing || existing.storeId !== session.storeId) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }

      await delegate().delete({ where: { id } });
      return NextResponse.json({ ok: true });
    },
  };
}
