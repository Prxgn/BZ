import { prisma } from "@/lib/prisma";
import { fmtDate, lottoMoney, money } from "@/lib/lottery/logic";

// Attaching a record to a message.
//
// The point of this is that "the drawer is off" and "here is the shift that
// says the drawer is off by $42.15" are different messages. The first starts
// an argument; the second starts a fix.
//
// Two rules make it trustworthy:
//
//  1. Every lookup is scoped to the session's store. A record id is guessable,
//     and an employee must not be able to attach a row belonging to somewhere
//     else by pasting one in.
//  2. What gets stored is a SNAPSHOT, not just a pointer. Rows get edited and
//     deleted; a message that silently changed meaning afterwards — or went
//     blank — would be worse than no attachment at all. The pointer is kept
//     too, so the live row is still one click away when it exists.

export type RecordKind =
  | "LOTTERY_DAY"
  | "LOTTERY_BOOK"
  | "DAILY_SALE"
  | "SHIFT"
  | "POS_DAY"
  | "EXPENSE"
  | "BANK_TXN";

export const RECORD_KINDS: { kind: RecordKind; label: string; blurb: string }[] = [
  { kind: "LOTTERY_DAY", label: "Lottery day", blurb: "Gross, cancels, debits, pays and discounts for one day" },
  { kind: "LOTTERY_BOOK", label: "Ticket book", blurb: "One book: game, price, where it is, and its count" },
  { kind: "DAILY_SALE", label: "Day's sales", blurb: "Inside, fuel, tax, cash counted, card and payouts" },
  { kind: "SHIFT", label: "Shift / drawer", blurb: "Opening float, cash counted, payouts and over/short" },
  { kind: "POS_DAY", label: "Register close-out", blurb: "The imported till report for one business date" },
  { kind: "EXPENSE", label: "Cash payout", blurb: "Something paid out of the drawer" },
  { kind: "BANK_TXN", label: "Bank movement", blurb: "A deposit or withdrawal" },
];

export interface RecordSnapshot {
  kind: RecordKind;
  id: string;
  label: string;
  lines: [string, string][];
}

export function isRecordKind(v: unknown): v is RecordKind {
  return typeof v === "string" && RECORD_KINDS.some((r) => r.kind === v);
}

/** A short list of what an employee could attach, newest first. */
export async function attachables(
  storeId: string,
  kind: RecordKind,
  limit = 20
): Promise<{ id: string; label: string; sub: string }[]> {
  switch (kind) {
    case "LOTTERY_DAY": {
      const rows = await prisma.dailyReport.findMany({
        where: { storeId },
        orderBy: { date: "desc" },
        take: limit,
        select: { id: true, date: true, grossSales: true, debits: true },
      });
      return rows.map((r) => ({
        id: r.id,
        label: fmtDate(r.date),
        sub: `Gross ${lottoMoney(r.grossSales)}${r.debits ? ` · debits ${lottoMoney(r.debits)}` : ""}`,
      }));
    }
    case "LOTTERY_BOOK": {
      const rows = await prisma.book.findMany({
        where: { storeId },
        orderBy: [{ dateActivated: "desc" }, { bookNumber: "asc" }],
        take: limit,
        select: { id: true, bookNumber: true, gameNumber: true, gameName: true, price: true, status: true },
      });
      return rows.map((b) => ({
        id: b.id,
        label: b.gameNumber ? `${b.gameNumber}-${b.bookNumber}` : b.bookNumber,
        sub: `$${b.price} · ${b.gameName || "Untitled"} · ${b.status.toLowerCase()}`,
      }));
    }
    case "DAILY_SALE": {
      const rows = await prisma.dailySale.findMany({
        where: { storeId },
        orderBy: { date: "desc" },
        take: limit,
        select: { id: true, date: true, insideSales: true, fuelSales: true },
      });
      return rows.map((r) => ({
        id: r.id,
        label: fmtDate(r.date),
        sub: `Inside ${money(r.insideSales)} · fuel ${money(r.fuelSales)}`,
      }));
    }
    case "SHIFT": {
      const rows = await prisma.shift.findMany({
        where: { storeId },
        orderBy: [{ date: "desc" }, { shiftNumber: "desc" }],
        take: limit,
        select: { id: true, date: true, shiftNumber: true, overShort: true, cashier: { select: { name: true } } },
      });
      return rows.map((r) => ({
        id: r.id,
        label: `${fmtDate(r.date)} · shift ${r.shiftNumber}`,
        sub: `${r.cashier?.name ? r.cashier.name + " · " : ""}${r.overShort === 0 ? "balanced" : `${r.overShort > 0 ? "over" : "short"} ${money(Math.abs(r.overShort))}`}`,
      }));
    }
    case "POS_DAY": {
      const rows = await prisma.posDay.findMany({
        where: { storeId },
        orderBy: { businessDate: "desc" },
        take: limit,
        select: { id: true, businessDate: true, netSales: true, customerCount: true },
      });
      return rows.map((r) => ({
        id: r.id,
        label: fmtDate(r.businessDate),
        sub: `Net ${money(r.netSales)} · ${r.customerCount} customers`,
      }));
    }
    case "EXPENSE": {
      const rows = await prisma.expense.findMany({
        where: { storeId },
        orderBy: { date: "desc" },
        take: limit,
        select: { id: true, date: true, amount: true, payee: true },
      });
      return rows.map((r) => ({
        id: r.id,
        label: `${fmtDate(r.date)} · ${money(r.amount)}`,
        sub: r.payee || "No payee recorded",
      }));
    }
    case "BANK_TXN": {
      const rows = await prisma.bankTxn.findMany({
        where: { storeId },
        orderBy: { date: "desc" },
        take: limit,
        select: { id: true, date: true, amount: true, name: true, kind: true },
      });
      return rows.map((r) => ({
        id: r.id,
        label: `${fmtDate(r.date)} · ${money(r.amount)}`,
        sub: `${r.kind} · ${r.name || "No description"}`,
      }));
    }
  }
}

/**
 * Read one record and freeze what it says. Returns null when the id isn't in
 * this store — which is the same answer as "doesn't exist", deliberately.
 */
export async function snapshotRecord(
  storeId: string,
  kind: RecordKind,
  id: string
): Promise<RecordSnapshot | null> {
  const mk = (label: string, lines: [string, string][]): RecordSnapshot => ({ kind, id, label, lines });

  switch (kind) {
    case "LOTTERY_DAY": {
      const r = await prisma.dailyReport.findFirst({ where: { id, storeId } });
      if (!r) return null;
      return mk(`Lottery day · ${fmtDate(r.date)}`, [
        // Whole dollars: this is a lottery record, and it is read next to
        // the Lottery module that now shows every figure the same way.
        ["Gross sales", lottoMoney(r.grossSales)],
        ["Cancels", lottoMoney(r.cancels)],
        ["Debits", lottoMoney(r.debits)],
        ["Pays / cashes (online)", lottoMoney(r.paysOnline)],
        ["Pays / cashes (instant)", lottoMoney(r.paysInstant)],
        ["Coupon cash", lottoMoney(r.couponCash)],
        ["Discounts", lottoMoney(r.discounts)],
      ]);
    }
    case "LOTTERY_BOOK": {
      const b = await prisma.book.findFirst({
        where: { id, storeId },
        include: { readings: { orderBy: { date: "desc" }, take: 1 } },
      });
      if (!b) return null;
      const last = b.readings[0];
      return mk(`Book · ${b.gameNumber ? `${b.gameNumber}-${b.bookNumber}` : b.bookNumber}`, [
        ["Game", `${b.gameNumber || "—"} ${b.gameName || ""}`.trim()],
        ["Price a ticket", `$${b.price}`],
        ["Tickets in book", String(b.ticketCount)],
        ["Where", b.status.toLowerCase()],
        ["Box", b.slot === null ? "—" : String(b.slot)],
        ["Last reading", last ? `${last.endCount} on ${fmtDate(last.date)}` : "none yet"],
      ]);
    }
    case "DAILY_SALE": {
      const r = await prisma.dailySale.findFirst({ where: { id, storeId } });
      if (!r) return null;
      return mk(`Day's sales · ${fmtDate(r.date)}`, [
        ["Inside sales", money(r.insideSales)],
        ["Fuel sales", money(r.fuelSales)],
        ["Sales tax", money(r.salesTax)],
        ["Cash counted", money(r.cashCounted)],
        ["Card", money(r.creditCards)],
        ["Cash paid out", money(r.cashPaidOuts)],
        ["Bank deposit", money(r.bankDeposit)],
        ["Customers", String(r.customerCount)],
      ]);
    }
    case "SHIFT": {
      const r = await prisma.shift.findFirst({ where: { id, storeId }, include: { cashier: true } });
      if (!r) return null;
      return mk(`Shift ${r.shiftNumber} · ${fmtDate(r.date)}`, [
        ["Cashier", r.cashier?.name || "—"],
        ["Opening float", money(r.openingFloat)],
        ["Register cash sales", money(r.posCashSales)],
        ["Cash counted", money(r.cashCounted)],
        ["Safe drops", money(r.safeDrops)],
        ["Payouts", money(r.payouts)],
        ["Lottery paid", money(r.lotteryPaid)],
        ["Expected cash", money(r.expectedCash)],
        // The number the message is usually about.
        ["Over / short", r.overShort === 0 ? "balanced" : `${r.overShort > 0 ? "over" : "short"} ${money(Math.abs(r.overShort))}`],
      ]);
    }
    case "POS_DAY": {
      const r = await prisma.posDay.findFirst({
        where: { id, storeId },
        include: { tenders: true, departments: { orderBy: { amount: "desc" }, take: 5 } },
      });
      if (!r) return null;
      return mk(`Register close-out · ${fmtDate(r.businessDate)}`, [
        ["Net sales", money(r.netSales)],
        ["Tax", money(r.taxTotal)],
        ["Customers", String(r.customerCount)],
        ...r.tenders.map((t) => [`Tender · ${t.type}`, money(t.amount)] as [string, string]),
        ...r.departments.map((d) => [`Dept · ${d.name}`, money(d.amount)] as [string, string]),
      ]);
    }
    case "EXPENSE": {
      const r = await prisma.expense.findFirst({ where: { id, storeId }, include: { account: true } });
      if (!r) return null;
      return mk(`Cash payout · ${fmtDate(r.date)}`, [
        ["Amount", money(r.amount)],
        ["Paid to", r.payee || "—"],
        ["Account", r.account?.name || "Uncategorized"],
        ["Note", r.notes || "—"],
      ]);
    }
    case "BANK_TXN": {
      const r = await prisma.bankTxn.findFirst({ where: { id, storeId }, include: { bank: true } });
      if (!r) return null;
      return mk(`Bank movement · ${fmtDate(r.date)}`, [
        ["Amount", money(r.amount)],
        // The app's other sense of "debit": money out of the bank, as opposed
        // to the card-payment debits on a lottery day.
        ["Credit or debit", r.kind],
        ["Description", r.name || "—"],
        ["Reference", r.reference || "—"],
        ["Account", r.bank?.name || "—"],
      ]);
    }
  }
}
