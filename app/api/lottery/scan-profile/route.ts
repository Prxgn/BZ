import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { deriveProfile, learnLayout, parseLayouts, serializeLayouts } from "@/lib/lottery/scan/profiles";

// The store teaches the app its own ticket layout. Derived from a real scan
// plus what's printed on that ticket, so nothing here is a guess about a
// state lottery's undocumented barcode format.
const SELECT = {
  scanTotalDigits: true,
  scanGameDigits: true,
  scanPackDigits: true,
  scanTicketDigits: true,
  scanLayouts: true,
} as const;

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const store = await prisma.store.findUniqueOrThrow({ where: { id: session.storeId }, select: SELECT });
  return NextResponse.json(store);
}

export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);

  // Clearing the calibration returns the store to its state's default.
  if (body?.clear === true) {
    const cleared = await prisma.store.update({
      where: { id: session.storeId },
      data: { scanTotalDigits: null, scanGameDigits: null, scanPackDigits: null, scanTicketDigits: null, scanLayouts: null },
      select: SELECT,
    });
    return NextResponse.json(cleared);
  }

  const digits = String(body?.digits ?? "").replace(/[^0-9]/g, "");
  const derived = deriveProfile(digits, String(body?.game ?? ""), String(body?.pack ?? ""), String(body?.ticket ?? ""));
  if (!derived) {
    return NextResponse.json(
      {
        error:
          "Those three numbers don't reconstruct the scanned barcode. Enter them exactly as printed, in order, with no spaces or dashes.",
      },
      { status: 400 }
    );
  }

  // Record it against its digit length as well, so a store carrying more than
  // one ticket format keeps a layout for each rather than overwriting.
  const current = await prisma.store.findUniqueOrThrow({
    where: { id: session.storeId },
    select: { scanLayouts: true },
  });
  const layouts = learnLayout(parseLayouts(current.scanLayouts), digits, String(body?.game ?? ""), String(body?.pack ?? ""), String(body?.ticket ?? ""));

  const store = await prisma.store.update({
    where: { id: session.storeId },
    data: { ...derived, ...(layouts ? { scanLayouts: serializeLayouts(layouts) } : {}) },
    select: SELECT,
  });
  return NextResponse.json(store);
}
