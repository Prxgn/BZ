import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { STATE_TAX, resolveRates } from "@/lib/tax/rates";

const SELECT = {
  taxState: true,
  stateRateOverride: true,
  localRate: true,
  localFoodRate: true,
  taxIncludedInSales: true,
} as const;

function shape(store: {
  taxState: string;
  stateRateOverride: number | null;
  localRate: number;
  localFoodRate: number | null;
  taxIncludedInSales: boolean;
}) {
  const rates = resolveRates(store);
  return {
    settings: {
      taxState: store.taxState,
      stateRateOverride: store.stateRateOverride,
      localRate: store.localRate,
      localFoodRate: store.localFoodRate,
      taxIncludedInSales: store.taxIncludedInSales,
    },
    rates: {
      stateName: rates.state?.name ?? null,
      stateRate: rates.state?.stateRate ?? 0,
      groceryStateRate: rates.state?.groceryRate ?? 0,
      standard: rates.standard,
      food: rates.food,
      note: rates.note,
      usingDefaults: rates.usingDefaults,
    },
  };
}

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const store = await prisma.store.findUniqueOrThrow({
    where: { id: session.storeId },
    select: SELECT,
  });
  return NextResponse.json(shape(store));
}

export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const body = await request.json().catch(() => null);
  const data: Record<string, string | number | boolean | null> = {};

  if (typeof body?.taxState === "string") {
    const code = body.taxState.toUpperCase();
    // An unknown code would silently resolve to a 0% rate, which reads as
    // "no tax owed" rather than "you picked a state that doesn't exist".
    if (code !== "" && !STATE_TAX[code]) {
      return NextResponse.json({ error: `Unknown state code "${body.taxState}"` }, { status: 400 });
    }
    data.taxState = code;
  }
  // A rate is a percent, not a fraction. 8.25 is valid; 0.0825 would quietly
  // under-collect by two orders of magnitude, and 100+ is never real.
  for (const key of ["stateRateOverride", "localFoodRate"] as const) {
    if (key in (body ?? {})) {
      const v = body[key];
      if (v === null || v === "") data[key] = null;
      else if (typeof v === "number" && v >= 0 && v <= 25) data[key] = v;
      else return NextResponse.json({ error: `${key} must be a percent between 0 and 25` }, { status: 400 });
    }
  }
  if (typeof body?.localRate === "number") {
    if (body.localRate < 0 || body.localRate > 25) {
      return NextResponse.json({ error: "localRate must be a percent between 0 and 25" }, { status: 400 });
    }
    data.localRate = body.localRate;
  }
  if (typeof body?.taxIncludedInSales === "boolean") data.taxIncludedInSales = body.taxIncludedInSales;

  const store = await prisma.store.update({
    where: { id: session.storeId },
    data,
    select: SELECT,
  });
  return NextResponse.json(shape(store));
}
