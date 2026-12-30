import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { approval } from "@/lib/register/approve";
import { whoIs } from "@/lib/register/who";

/**
 * Void a sale that has been rung.
 *
 * Kept, never deleted, and never by a clerk alone. A register that lets
 * whoever is on it un-ring a sale is a register that can be rung honestly
 * and emptied afterwards: ring it, take the cash, void it. So an owner's
 * login may void, and anybody else needs the manager PIN — the same PIN
 * that guards taking a lottery book out of the system, for the same reason.
 * The void is counted on the close-out, where the owner reads it.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const { id } = await ctx.params;

  // Scoped to this store: somebody else's sale id finds nothing.
  const sale = await prisma.registerSale.findFirst({ where: { id, storeId: session.storeId } });
  if (!sale) return NextResponse.json({ error: "No such sale" }, { status: 404 });
  if (sale.status !== "DONE") return NextResponse.json({ error: "That sale is already void." }, { status: 409 });

  // A void takes a manager: the owner's login, a manager signed in to
  // ring, or the store's manager PIN.
  const who = await whoIs(session);
  const body = (await request.json().catch(() => null)) as { pin?: unknown } | null;
  const ok = await approval(session.storeId, who, body?.pin);
  if (!ok.ok) return NextResponse.json({ error: ok.error, needsPin: true }, { status: ok.status });

  /* A sale that went on a customer's account stops being owed the moment
     it is void — together, or a customer is billed for goods that went
     back on the shelf. The charge is kept and stamped, like the sale. */
  const voidedAt = new Date();
  // By the name on the till: the employee signed in, or the login.
  const voidedBy = who.cashier;
  await prisma.$transaction([
    prisma.registerSale.update({ where: { id: sale.id }, data: { status: "VOID", voidedAt, voidedBy } }),
    prisma.accountEntry.updateMany({ where: { storeId: session.storeId, saleId: sale.id, voidedAt: null }, data: { voidedAt, voidedBy } }),
    // And what a gift card paid toward it goes back on the card, the same way.
    prisma.giftCardEntry.updateMany({ where: { storeId: session.storeId, saleId: sale.id, voidedAt: null }, data: { voidedAt, voidedBy } }),
    // And its points: what it earned is taken back and what it spent is given back.
    prisma.loyaltyEntry.updateMany({ where: { storeId: session.storeId, saleId: sale.id, voidedAt: null }, data: { voidedAt, voidedBy } }),
  ]);
  return NextResponse.json({ ok: true, number: sale.number });
}
