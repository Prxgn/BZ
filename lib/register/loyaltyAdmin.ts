import { prisma } from "@/lib/prisma";
import { recordId } from "@/lib/recordId";
import { isTooFarAhead } from "@/lib/lottery/dates";
import { DEFAULT_PLAN, adjustProblem, memberNameOf, phoneOf, phoneTail, planOf, pointsHistory, rewardsIn, type Plan, type PointsKind } from "./loyalty";
import { planFor, pointsByMember, pointsOf } from "./loyaltyBooks";
import type { Who } from "./server";

/* ---------------------------------------------------------
   Loyalty: looking a customer up, signing one up, and the owner's side.

   Points are earned and spent in one place only, saveSale, inside the
   sale's own transaction — there is no way here to spend points. What
   this file writes is a customer joining (anybody at the till), and the
   owner's: the plan, a customer's name, turning one off, and adding or
   taking points by hand, which is kept with a note of why.

   A customer is only ever found by their whole phone number from the
   till: the list of everybody's numbers is the owner's.
--------------------------------------------------------- */

type Bad = { ok: false; status: number; error: string };
const bad = (error: string, status = 400): Bad => ({ ok: false, status, error });

const NOT_A_NUMBER = "That isn't a phone number. Ten digits, area code first.";
const OFF = "This store's points are switched off.";

export type Looked = { ok: true; found: boolean; phone: string; tail: string; name: string; points: number; active: boolean; plan: Plan } | Bad;

/**
 * What one customer holds, by their phone number. A number that has not
 * joined is not an error — the till offers to sign them up — so the
 * answer says `found: false`.
 */
export async function lookUpMember(storeId: string, raw: unknown): Promise<Looked> {
  const phone = phoneOf(raw);
  if (!phone) return bad(NOT_A_NUMBER);
  const plan = await planFor(storeId);
  if (!plan || !plan.active) return bad(OFF, 409);
  const member = await prisma.loyaltyMember.findUnique({ where: { storeId_phone: { storeId, phone } }, select: { id: true, name: true, active: true } });
  if (!member) return { ok: true, found: false, phone, tail: phoneTail(phone), name: "", points: 0, active: true, plan };
  return { ok: true, found: true, phone, tail: phoneTail(phone), name: member.name, points: await pointsOf(prisma, storeId, member.id), active: member.active, plan };
}

/**
 * A customer joins. Asked twice for the same number — two tills, or a
 * press sent twice — it is one customer: the second is answered with the
 * first, and a name already on file is not written over from the till.
 */
export async function join(storeId: string, who: Who, body: Record<string, unknown> | null): Promise<Looked> {
  const phone = phoneOf(body?.phone);
  if (!phone) return bad(NOT_A_NUMBER);
  const plan = await planFor(storeId);
  if (!plan || !plan.active) return bad(OFF, 409);
  const name = memberNameOf(body?.name);
  // The unique index decides a race; the loser reads the winner's row.
  await prisma.loyaltyMember.createMany({ data: [{ storeId, phone, name, createdBy: who.cashier.slice(0, 80) }], skipDuplicates: true });
  return lookUpMember(storeId, phone);
}

export interface MemberRow {
  id: string;
  phone: string;
  name: string;
  points: number;
  active: boolean;
  createdAt: string;
}

/** How many customers one page of the owner's list shows. */
export const MEMBER_ROWS = 200;

export interface Program {
  plan: Plan;
  /** Whether the owner has ever saved a plan. */
  saved: boolean;
  members: MemberRow[];
  /** How many have joined in all, and how many the search matched. */
  total: number;
  matched: number;
  /** Every point customers hold, and what it would cost if all of it were spent. */
  outstanding: number;
  outstandingCents: number;
}

/**
 * The owner's view: the plan, who has joined, and what the store owes
 * in points. `q` narrows the list by the digits of a number or by a name.
 */
export async function program(storeId: string, rawQ?: unknown): Promise<Program> {
  const q = String(rawQ ?? "").trim().slice(0, 40);
  const digits = q.replace(/\D/g, "");
  const where = {
    storeId,
    ...(q ? { OR: [...(digits.length >= 2 ? [{ phone: { contains: digits } }] : []), { name: { contains: q, mode: "insensitive" as const } }] } : {}),
  };
  const [saved, rows, total, matched, held] = await Promise.all([
    planFor(storeId),
    prisma.loyaltyMember.findMany({ where, orderBy: { createdAt: "desc" }, take: MEMBER_ROWS }),
    prisma.loyaltyMember.count({ where: { storeId } }),
    prisma.loyaltyMember.count({ where }),
    prisma.loyaltyEntry.aggregate({ where: { storeId, voidedAt: null }, _sum: { points: true } }),
  ]);
  const plan = saved ?? DEFAULT_PLAN;
  const points = await pointsByMember(storeId, rows.map((r) => r.id));
  const outstanding = held._sum.points ?? 0;
  return {
    plan,
    saved: saved !== null,
    members: rows.map((r) => ({ id: r.id, phone: r.phone, name: r.name, points: points.get(r.id) ?? 0, active: r.active, createdAt: r.createdAt.toISOString() })),
    total,
    matched,
    outstanding,
    outstandingCents: rewardsIn(plan, outstanding) * plan.rewardCents,
  };
}

/** The plan as the owner saved it. Turning it on is part of saving it. */
export async function savePlan(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true } | Bad> {
  const plan = planOf(body);
  if (typeof plan === "string") return bad(plan);
  const data = { active: plan.active, pointsPerDollar: plan.pointsPerDollar, rewardPoints: plan.rewardPoints, rewardCents: plan.rewardCents, updatedAt: new Date() };
  await prisma.loyaltyPlan.upsert({ where: { storeId }, create: { storeId, ...data }, update: data });
  return { ok: true };
}

/** A customer's name, or turning their points off or back on. What they hold stays either way. */
export async function saveMember(storeId: string, body: Record<string, unknown> | null): Promise<{ ok: true; id: string } | Bad> {
  const id = typeof body?.id === "string" ? body.id : "";
  const data: { name?: string; active?: boolean } = {};
  if (typeof body?.name === "string") data.name = memberNameOf(body.name);
  if (typeof body?.active === "boolean") data.active = body.active;
  if (Object.keys(data).length === 0) return bad("Nothing to change.");
  // Scoped to the store: somebody else's customer is not found.
  const done = await prisma.loyaltyMember.updateMany({ where: { id, storeId }, data });
  if (done.count === 0) return bad("That customer isn't this store's.", 404);
  return { ok: true, id };
}

class Refused extends Error {}

/**
 * Points added or taken by hand: a thank-you, or putting right a sale
 * rung without the customer's number. The owner's, and kept with a note.
 *
 * It carries an id chosen by the screen, like a sale, so a press sent
 * twice is one adjustment. What the customer holds is read behind the
 * store's lock: they could be at a till spending it this second.
 */
export async function adjust(storeId: string, who: Who, body: Record<string, unknown> | null): Promise<{ ok: true; repeat: boolean; memberId: string } | Bad> {
  const id = recordId(body?.id);
  if (!id) return bad("That adjustment has no id.");
  const date = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date || isTooFarAhead(date)) return bad("That isn't a day.");
  const memberId = typeof body?.memberId === "string" ? body.memberId : "";
  const member = await prisma.loyaltyMember.findFirst({ where: { id: memberId, storeId }, select: { id: true } });
  if (!member) return bad("That customer isn't this store's.", 404);
  const points = Math.round(Number(body?.points));
  const note = String(body?.note ?? "").trim().slice(0, 120);

  const same = async (): Promise<{ ok: true; repeat: boolean; memberId: string } | Bad | null> => {
    const existing = await prisma.loyaltyEntry.findUnique({ where: { id } });
    if (!existing) return null;
    // Somebody else's id, or this id against another customer, is not found, not "already done".
    if (existing.storeId !== storeId || existing.memberId !== member.id || existing.kind !== "ADJUST") return bad("Not found", 404);
    return { ok: true, repeat: true, memberId: member.id };
  };
  const before = await same();
  if (before) return before;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      const why = adjustProblem(await pointsOf(tx, storeId, member.id), points);
      if (why) throw new Refused(why);
      await tx.loyaltyEntry.create({ data: { id, storeId, memberId: member.id, date, kind: "ADJUST", points, note, userId: who.userId, cashier: who.cashier.slice(0, 80) } });
    });
  } catch (e) {
    if (e instanceof Refused) return bad(e.message, 409);
    // The same id arriving twice at the same instant: it is the same adjustment.
    const again = await same();
    if (again) return again;
    throw e;
  }
  return { ok: true, repeat: false, memberId: member.id };
}

export interface PointsLineRow {
  id: string;
  kind: PointsKind;
  points: number;
  voided: boolean;
  at: string;
  date: string;
  note: string;
  cashier: string;
  /** The receipt the points were earned or spent on. */
  receipt: number | null;
  balance: number;
}

/** How far back a customer's history shows. What they hold still counts everything. */
export const HISTORY_ROWS = 300;

/** One customer's history, newest first, each line with what they held after it. */
export async function memberHistory(storeId: string, memberId: string): Promise<{ ok: true; member: MemberRow; lines: PointsLineRow[]; more: boolean } | Bad> {
  const member = await prisma.loyaltyMember.findFirst({ where: { id: memberId, storeId } });
  if (!member) return bad("That customer isn't this store's.", 404);
  const [rows, held] = await Promise.all([
    prisma.loyaltyEntry.findMany({ where: { storeId, memberId: member.id }, orderBy: { createdAt: "desc" }, take: HISTORY_ROWS + 1 }),
    pointsOf(prisma, storeId, member.id),
  ]);
  const more = rows.length > HISTORY_ROWS;
  const shown = rows.slice(0, HISTORY_ROWS);
  const saleIds = [...new Set(shown.flatMap((r) => (r.saleId ? [r.saleId] : [])))];
  const sales = saleIds.length ? await prisma.registerSale.findMany({ where: { storeId, id: { in: saleIds } }, select: { id: true, number: true } }) : [];
  const numberOf = new Map(sales.map((s) => [s.id, s.number]));
  const entries = shown.map((r) => ({
    id: r.id,
    kind: (r.kind === "EARN" || r.kind === "REDEEM" ? r.kind : "ADJUST") as PointsKind,
    points: r.points,
    voided: r.voidedAt !== null,
    at: r.createdAt.toISOString(),
    date: r.date,
    note: r.note,
    cashier: r.cashier,
    receipt: r.saleId ? (numberOf.get(r.saleId) ?? null) : null,
  }));
  /* The running figure is counted forward from the oldest line shown, so
     it starts from what they held before that line — which is what they
     hold now, less everything shown. */
  const ran = pointsHistory(entries);
  const shift = held - (ran.length ? ran[ran.length - 1].balance : 0);
  return {
    ok: true,
    member: { id: member.id, phone: member.phone, name: member.name, points: held, active: member.active, createdAt: member.createdAt.toISOString() },
    lines: ran.map((r) => ({ ...r.entry, balance: r.balance + shift })).reverse(),
    more,
  };
}
