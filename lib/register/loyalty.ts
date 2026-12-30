/* ---------------------------------------------------------
   Loyalty: points for regular customers.

   A customer joins with a phone number. What they buy earns points; a
   set number of points is one reward, worth a set amount off, and
   rewards are spent whole, as a payment at the register — the way a gift
   card pays.

   Pure, like the cart: the till and the server ask the same questions
   here and it reaches no database. Points are whole numbers and money is
   whole cents.

   Two things a points plan must never do. It must not give points away
   on what is not the store's to discount — tobacco, alcohol, lottery,
   money orders, fuel, deposits — and it must not let a customer spend
   more points than they hold, which is goods given away.
--------------------------------------------------------- */

export interface Plan {
  /** Off: nobody earns and nobody spends. */
  active: boolean;
  /** Points for every whole dollar of goods that earn. */
  pointsPerDollar: number;
  /** This many points is one reward… */
  rewardPoints: number;
  /** …worth this much off a sale. */
  rewardCents: number;
}

/** One point a dollar, a dollar back for a hundred: about 1% back. */
export const DEFAULT_PLAN: Plan = { active: false, pointsPerDollar: 1, rewardPoints: 100, rewardCents: 100 };

export const MAX_POINTS_PER_DOLLAR = 100;
export const MAX_REWARD_POINTS = 100_000;
export const MAX_REWARD_CENTS = 100_00;
/** The most an owner may add or take in one adjustment. A slipped digit is not a thank-you. */
export const MAX_ADJUST_POINTS = 100_000;
/**
 * The most a plan may give back, as a share of what is spent. Past this
 * the usual cause is two figures typed into each other's boxes — a
 * hundred points a dollar and a dollar a point is the whole shop for free.
 */
export const MAX_BACK_PERCENT = 25;

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const whole = (raw: unknown): number | null => {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim());
  return Number.isFinite(n) && Number.isInteger(n) ? n : null;
};

/** What a plan gives back for every $100 of goods that earn, in cents. */
export function backPer100(plan: Plan): number {
  return Math.round((100 * plan.pointsPerDollar * plan.rewardCents) / plan.rewardPoints);
}

/** A plan as it arrived from a form, or what is wrong with it. */
export function planOf(raw: unknown): Plan | string {
  const r = (raw ?? {}) as Record<string, unknown>;
  const pointsPerDollar = whole(r.pointsPerDollar);
  const rewardPoints = whole(r.rewardPoints);
  const rewardCents = whole(r.rewardCents);
  if (pointsPerDollar === null || pointsPerDollar < 1 || pointsPerDollar > MAX_POINTS_PER_DOLLAR) return `Points for each dollar is a whole number from 1 to ${MAX_POINTS_PER_DOLLAR}.`;
  if (rewardPoints === null || rewardPoints < 1 || rewardPoints > MAX_REWARD_POINTS) return "How many points make a reward?";
  if (rewardCents === null || rewardCents < 1 || rewardCents > MAX_REWARD_CENTS) return `A reward is worth between $0.01 and ${money(MAX_REWARD_CENTS)}.`;
  const plan: Plan = { active: r.active === true, pointsPerDollar, rewardPoints, rewardCents };
  if (backPer100(plan) > MAX_BACK_PERCENT * 100) {
    return `That gives back ${money(backPer100(plan))} for every $100 spent. The most a plan can give back is ${MAX_BACK_PERCENT}%: check the figures are in the right boxes.`;
  }
  return plan;
}

/** The plan in a sentence, for the owner and the customer. */
export function planWords(plan: Plan): string {
  const pts = (n: number) => `${n} point${n === 1 ? "" : "s"}`;
  return `${pts(plan.pointsPerDollar)} for every $1 spent. ${pts(plan.rewardPoints)} is ${money(plan.rewardCents)} off.`;
}

/**
 * A phone number as it is kept: ten digits. Typed with spaces, dashes,
 * brackets or a leading 1, it is the same customer. Anything else is not
 * a phone number, and "" is returned.
 */
export function phoneOf(raw: unknown): string {
  if (typeof raw !== "string" && typeof raw !== "number") return "";
  let d = String(raw).replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  // An area code never starts with 0 or 1: 0000000000 is a customer
  // saying no, and must not become everybody's shared account.
  return d.length === 10 && /^[2-9]/.test(d) ? d : "";
}

/** A number as people read it. */
export function phoneShown(phone: string): string {
  return phone.length === 10 ? `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}` : phone;
}

/** How a member is named on a receipt: the last four, never the number. */
export function phoneTail(phone: string): string {
  return `••${phone.slice(-4)}`;
}

/** A member's name as it is kept. May be empty: a number is enough to join. */
export function memberNameOf(raw: unknown): string {
  return String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
}

/** What these rules need to know about a department. */
export interface PointsDept {
  /** Tobacco, alcohol, lottery: an ID is checked. */
  restricted: boolean;
  /** A paidout department: money going out. */
  negative: boolean;
  /** Its group in the shared list of departments, if it is on it. */
  group: string | null;
}

/** Groups that are not goods on the shelf: money orders, fuel, lottery, paidouts. */
const NO_POINTS_GROUPS: readonly string[] = ["Services", "Counted elsewhere", "Paidouts"];

/**
 * Does what is rung under this department earn points, and may points
 * pay for it?
 *
 * Not what an ID is checked for — a discount on tobacco or alcohol is
 * against the law in several states and against the supplier's terms in
 * most — and not what is no sale of goods at all: a money order, fuel, a
 * lottery ticket, a paidout.
 */
export function deptEarns(d: PointsDept): boolean {
  return !d.restricted && !d.negative && !(d.group !== null && NO_POINTS_GROUPS.includes(d.group));
}

/** What these rules need to know about one line of a sale. */
export interface PointsLine {
  /** What the line came to, signed, net of deals and discounts. */
  cents: number;
  /** A charge riding on another line: a deposit the state is owed, a bag fee. */
  tag: boolean;
  /** Its department earns (deptEarns). A line with no department does. */
  dept: boolean;
}

/** What the goods that earn come to, signed: a return counts against. */
export function eligibleCents(lines: readonly PointsLine[]): number {
  return lines.reduce((t, l) => (l.dept && !l.tag ? t + Math.round(l.cents) : t), 0);
}

/** How many whole rewards these points are. */
export function rewardsIn(plan: Plan, points: number): number {
  return plan.rewardPoints > 0 ? Math.max(0, Math.floor(points / plan.rewardPoints)) : 0;
}

/** The points one amount of rewards costs. Only whole rewards have a price. */
export function pointsFor(plan: Plan, cents: number): number {
  return Math.round(cents / plan.rewardCents) * plan.rewardPoints;
}

/**
 * The most points can pay toward this sale, in cents: whole rewards,
 * as many as the member holds, as the goods that earn come to, and as
 * is still owed — whichever is least.
 */
export function usableCents(plan: Plan, points: number, eligible: number, due: number): number {
  if (!plan.active || plan.rewardCents <= 0) return 0;
  const room = Math.floor(Math.max(0, Math.min(eligible, due)) / plan.rewardCents);
  return Math.min(rewardsIn(plan, points), room) * plan.rewardCents;
}

/**
 * Why this much cannot be paid with points, or null if it can.
 *
 * Decided again on the server, inside the sale's own transaction, on the
 * points the member holds at that moment: two tills spending one
 * member's points at once would otherwise each be told they were there.
 */
export function spendProblem(plan: Plan | null, member: { active: boolean; points: number } | null, cents: number, eligible: number): string | null {
  if (!plan || !plan.active) return "This store's points are switched off.";
  if (!member) return "Look the customer up again: that number hasn't joined.";
  if (!member.active) return "That customer's points have been turned off.";
  if (!Number.isFinite(cents) || cents <= 0) return "Nothing to pay with points.";
  if (cents % plan.rewardCents !== 0) return `Points are spent a whole reward at a time: ${money(plan.rewardCents)} each.`;
  if (cents > eligible) return "Points can't pay for tobacco, alcohol, lottery, fuel or services. Take the rest another way.";
  const cost = pointsFor(plan, cents);
  if (cost > member.points) return `That takes ${cost} points and they have ${Math.max(0, member.points)}.`;
  return null;
}

/**
 * The points a sale earns.
 *
 * On the goods that earn, less what points themselves paid for — points
 * do not earn points. A whole dollar at a time, so a plan cannot be
 * farmed a few cents at once. A return takes back what it would have
 * earned, but never more than the member holds: a customer is not left
 * owing points for bringing something back.
 */
export function earnedPoints(plan: Plan, baseCents: number, held: number): number {
  if (!plan.active) return 0;
  const of = (cents: number) => Math.floor(cents / 100) * plan.pointsPerDollar;
  if (baseCents >= 0) return of(baseCents);
  return -Math.min(Math.max(0, held), of(-baseCents));
}

/** Why the owner cannot adjust by this many points, or null. */
export function adjustProblem(held: number, points: number): string | null {
  if (!Number.isInteger(points) || points === 0) return "How many points, added or taken off?";
  if (Math.abs(points) > MAX_ADJUST_POINTS) return `The most at once is ${MAX_ADJUST_POINTS.toLocaleString("en-US")} points.`;
  if (held + points < 0) return `They have ${Math.max(0, held)} points. That would take more than they have.`;
  return null;
}

export type PointsKind = "EARN" | "REDEEM" | "ADJUST";

export interface PointsEntry {
  kind: PointsKind;
  /** Signed: earned is positive, spent is negative. */
  points: number;
  /** Taken back with its sale. Kept on the history, counted in nothing. */
  voided: boolean;
}

/** What a member holds: every entry that still stands, added up. */
export function pointsBalance(entries: readonly PointsEntry[]): number {
  return entries.reduce((t, e) => (e.voided ? t : t + e.points), 0);
}

/** A member's history, oldest first, with what they held after each. */
export function pointsHistory<T extends PointsEntry & { at: string }>(entries: readonly T[]): { entry: T; balance: number }[] {
  let held = 0;
  return [...entries]
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((entry) => {
      if (!entry.voided) held += entry.points;
      return { entry, balance: held };
    });
}
