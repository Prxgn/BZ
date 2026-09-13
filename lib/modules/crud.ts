import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isTooFarAhead } from "@/lib/lottery/dates";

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
    else if (v === null) out[f] = null;
    else out[f] = typeof v === "string" ? v.trim() : v;
  }
  return out;
}

export function crudHandlers(cfg: CrudConfig) {
  const delegate = () => prisma[cfg.model] as unknown as Delegate;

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

      const row = await delegate().create({
        data: { ...fields, storeId: session.storeId },
        ...(cfg.include ? { include: cfg.include } : {}),
      });
      return NextResponse.json({ row });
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

      const row = await delegate().update({
        where: { id },
        data: fields,
        ...(cfg.include ? { include: cfg.include } : {}),
      });
      return NextResponse.json({ row });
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
