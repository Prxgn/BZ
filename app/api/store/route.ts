import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { isDefaultLayout, parseLayout, serializeLayout } from "@/lib/modules/layout";

// Store identity, reachable from anywhere. This used to live only in a modal
// inside the Lottery module, which meant a store that doesn't sell lottery had
// no way to set its own name.
const LOTTERY_STATES = ["FL", "GA", "NJ", "PA", "OTHER"] as const;

const SELECT = {
  name: true, legalEntity: true, lotteryState: true, commissionRate: true,
  vendingMachines: true, dailyLayout: true, midPremiumShare: true, sheetExtras: true,
} as const;

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const store = await prisma.store.findUniqueOrThrow({ where: { id: session.storeId }, select: SELECT });
  return NextResponse.json(store);
}

export async function PATCH(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const data: Record<string, string | number | null> = {};

  if (typeof body?.name === "string") data.name = body.name.trim().slice(0, 60);
  if (typeof body?.legalEntity === "string") data.legalEntity = body.legalEntity.trim().slice(0, 80);
  if (typeof body?.lotteryState === "string") {
    if (!(LOTTERY_STATES as readonly string[]).includes(body.lotteryState)) {
      return NextResponse.json({ error: "Unknown lottery state" }, { status: 400 });
    }
    data.lotteryState = body.lotteryState;
  }
  if (typeof body?.commissionRate === "number") {
    // Stored as a fraction (0.05 = 5%). A value above 1 is someone typing a
    // percent into a fraction field, which would 100x every commission figure.
    if (body.commissionRate < 0 || body.commissionRate > 1) {
      return NextResponse.json({ error: "Commission must be between 0 and 1 (0.05 = 5%)" }, { status: 400 });
    }
    data.commissionRate = body.commissionRate;
  }

  if (typeof body?.vendingMachines === "number") {
    const n = Math.round(body.vendingMachines);
    if (n < 1 || n > 20) {
      return NextResponse.json({ error: "Vending machines must be between 1 and 20" }, { status: 400 });
    }
    data.vendingMachines = n;
  }

  /* The mid-grade recipe. Stored as a fraction, refused at 0 and 1 because
     neither is a blend: a mid tank drawing nothing from premium would cost
     the store the whole difference between the two on every gallon sold,
     silently, for as long as nobody noticed. */
  if (typeof body?.midPremiumShare === "number") {
    if (!(body.midPremiumShare > 0) || !(body.midPremiumShare < 1)) {
      return NextResponse.json(
        { error: "The premium share of mid grade has to be between 0 and 100% — neither end is a blend." },
        { status: 400 }
      );
    }
    if (session.role === "CLERK") {
      return NextResponse.json({ error: "Only a manager can change the fuel blend" }, { status: 403 });
    }
    data.midPremiumShare = body.midPremiumShare;
  }

  /* Which optional counting cards the close-out carries. Stored as the
     list this app can read back rather than as whatever arrived: an
     unknown id would be a card that can never be turned off again,
     because nothing would draw the button for it. */
  if (body?.sheetExtras !== undefined) {
    const KNOWN = ["safe", "change"];
    const asked = Array.isArray(body.sheetExtras) ? body.sheetExtras : [];
    const clean = [...new Set(asked.filter((x: unknown): x is string => typeof x === "string" && KNOWN.includes(x)))];
    data.sheetExtras = clean.length ? JSON.stringify(clean) : null;
  }

  // Arranging the panels is a manager's job, done once when the store is set
  // up. A clerk who could reorder the day for everybody else is a support
  // call waiting to happen.
  if (body?.dailyLayout !== undefined) {
    if (session.role === "CLERK") {
      return NextResponse.json({ error: "Only a manager can change the layout" }, { status: 403 });
    }
    if (body.dailyLayout === null) {
      data.dailyLayout = null as unknown as string;
    } else {
      // Round-tripped through the parser rather than stored as sent: what
      // goes in the column is a layout this app can read back, with every
      // panel accounted for, whatever arrived in the request.
      const blocks = parseLayout(
        typeof body.dailyLayout === "string" ? body.dailyLayout : JSON.stringify(body.dailyLayout)
      );
      // The stock order is stored as nothing at all, so a store that never
      // arranged anything keeps following the default as it changes.
      data.dailyLayout = (isDefaultLayout(blocks) ? null : serializeLayout(blocks)) as unknown as string;
    }
  }

  const store = await prisma.store.update({ where: { id: session.storeId }, data, select: SELECT });
  return NextResponse.json(store);
}
