"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { newRecordId } from "@/lib/recordId";
import { todayStr } from "@/lib/lottery/logic";
import { BILLS, COINS, countValue } from "@/lib/modules/daySheet";
import { applyDeals, type Deal } from "@/lib/register/deals";
import { Deals } from "./Deals";
import { SalesReports } from "./SalesReports";
import { TimeClock } from "./TimeClock";
import { AccountPick, Accounts } from "./Accounts";
import { GiftCards, GiftPick } from "./GiftCards";
import { Loyalty, MemberPick, PointsPick, type OnSale } from "./Loyalty";
import { eligibleCents, usableCents, type Plan } from "@/lib/register/loyalty";
import { TagAlongs } from "./TagAlongs";
import { PriceLevels } from "./PriceLevels";
import { Stock } from "./Stock";
import { ShelfLabels } from "./ShelfLabels";
import { BulkChanges } from "./BulkChanges";
import { WhoRings } from "./WhoRings";
import { withTagAlongs, type TagLinks } from "@/lib/register/tagalong";
import { atLevel, levelSavingCents, levelTakesManager, onLevel, type PriceLevel } from "@/lib/register/levels";
import {
  CLERK_DISCOUNT_PCT,
  afterDealCents,
  ageOn,
  bornOnOrBefore,
  cartTotals,
  discountable,
  dueCents,
  fmt,
  lineCents,
  lineDealCents,
  lineDiscountCents,
  needsManager,
  padCents,
  paidCents,
  parseBirthDate,
  percentOff,
  quickCash,
  spreadDiscount,
  taxWasWaived,
  toCents,
  waivesTax,
  type CartLine,
  type Rates,
  type TaxClass,
  type Tender,
  type TenderKind,
} from "@/lib/register/cart";

const CameraScanner = dynamic(() => import("../lottery/CameraScanner").then((m) => m.CameraScanner), { ssr: false });

// The register.
//
// One screen, used standing up with a customer waiting. What is being sold
// on the left, how to ring it on the right, the things a cashier does
// between sales in a bar underneath, and how it is paid along the bottom.
//
// A price is typed the way a till takes it — 1 2 5 is $1.25 — and then
// its department is tapped. Things that sell all day have a button of
// their own, under the tab their department belongs to. A scanner needs
// nothing: it types the barcode and presses Enter into a box that always
// has the focus.
//
// The total on screen is worked out here so it moves as lines are rung,
// with the same arithmetic the server uses (lib/register/cart). What is
// stored is the server's figure, never this one — and the two things a
// cashier may not do alone, a return and a deep discount, are locked
// there too; the PIN box on this screen is only how the answer is typed.

interface Dept {
  id: string;
  name: string;
  code: string;
  taxClass: TaxClass;
  negative: boolean;
  minAge: number;
  /** What is rung under it earns points and may be paid for with them. */
  points?: boolean;
}

interface Item {
  id: string;
  upc: string;
  description: string;
  unitCents: number;
  departmentId: string | null;
  taxClass: TaxClass;
  negative: boolean;
  minAge: number;
  quickKey: boolean;
  tab: string;
}

interface Boot {
  storeName: string;
  rates: Rates;
  inclusive: boolean;
  departments: Dept[];
  quick: Item[];
  shift: { id: string; openingCents: number; openedAt: string } | null;
  cashier: string;
  role: "OWNER" | "CLERK";
  /** The login's own name, and the employee signed in to ring on it. */
  login?: string;
  ringing?: { id: string; name: string; manager?: boolean } | null;
  /** Whether any employee has a PIN to sign in with. */
  staffPins?: boolean;
  /** The owner asks everybody to sign in, and nobody has on this till. */
  mustSignIn?: boolean;
  /** The deals switched on, for pricing the sale as it is rung. */
  deals: Deal[];
  /** How many customers have an open house account. None, and "On account" is not offered. */
  houseAccounts: number;
  /** How many gift cards the store has sold. None, and "Gift card" is not offered. */
  giftCards: number;
  /** Which items carry a charge of their own (a bottle deposit). */
  tagAlongs?: TagLinks;
  /** The store's other price lists, with what each item costs on them. None, and "Price level" is not offered. */
  levels?: PriceLevel[];
  /** The store's points plan, where it is switched on. None, and "Customer" is not offered. */
  loyalty?: Plan | null;
}

type Line = CartLine & { minAge: number };

interface Receipt {
  number: number;
  date: string;
  at: string;
  cashier: string;
  lines: { description: string; qty: number; cents: number; discountCents: number; dealCents: number; dealName: string; noTax?: boolean }[];
  subtotalCents: number;
  discountCents: number;
  /** What deals took off. Shown with discounts as "You saved". */
  dealCents: number;
  taxCents: number;
  totalCents: number;
  tenders: { kind: string; cents: number }[];
  changeCents: number;
  void?: boolean;
  /** Whose account part of it went on, and what they owe now. */
  account?: { name: string; chargedCents: number; owedCents: number };
  /** The gift card part of it was paid with, and what is left on it. */
  gift?: { tail: string; usedCents: number; leftCents: number };
  /** The price level it was rung on, if a level priced any of it. */
  level?: string;
  /** The loyalty customer on it: what the sale earned and spent, and what they hold now. */
  loyalty?: { tail: string; name: string; earned: number; spent: number; usedCents: number; points: number };
}

interface JournalRow {
  id: string;
  number: number;
  date: string;
  subtotal: number;
  tax: number;
  total: number;
  discount: number;
  dealDiscount: number;
  status: string;
  cashier: string;
  createdAt: string;
  /** The price level it was rung on. Blank on an ordinary sale. */
  priceLevel?: string;
  lines: { description: string; qty: number; unitPrice: number; amount: number; discount: number; dealDiscount: number; dealName: string; refund: boolean; departmentId: string | null; itemId: string | null; upc: string; taxClass: string; tagAlong?: boolean }[];
  tenders: { kind: string; amount: number; tendered: number }[];
}

interface ShiftReport {
  shift: { id: string; date: string; cashier: string; openingCents: number; openedAt: string };
  sales: number;
  voids: number;
  voidCents: number;
  noSales: number;
  refunds: number;
  refundCents: number;
  discountCents: number;
  dealCents: number;
  noTaxSales: number;
  noTaxCents: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  dropCents: number;
  payOutCents: number;
  payInCents: number;
  departments: { name: string; code: string; cents: number }[];
  tenders: Record<TenderKind, number>;
  /** Payments customers made on their accounts this shift. */
  onAccount?: { cash: number; card: number; check: number };
  /** Money put on gift cards this shift. */
  giftLoads?: { cash: number; card: number; check: number };
  moves: { kind: string; cents: number; note: string; at: string }[];
  expectedCents: number;
  countedCents?: number;
  overShortCents?: number;
}

type Dialog =
  | null
  | { kind: "who" }
  | { kind: "lookup" }
  | { kind: "discount" }
  | { kind: "drawer" }
  | { kind: "age"; forLine: Line | null; minAge: number }
  | { kind: "hold" }
  | { kind: "resume"; holds: { id: string; name: string; cashier: string; totalCents: number; count: number; createdAt: string }[] }
  | { kind: "return" }
  | { kind: "receipts" }
  | { kind: "notax" }
  | { kind: "level" }
  | { kind: "newitem"; code: string }
  | { kind: "till" }
  | { kind: "deals" }
  | { kind: "account" }
  | { kind: "gift" }
  | { kind: "member" }
  | { kind: "points" }
  | { kind: "pin"; why: "return" | "discount" | "notax" | "level" | "void"; tenders?: Tender[]; row?: JournalRow }
  | { kind: "shift"; report: ShiftReport | null; closed: boolean };

const TENDER_LABEL: Record<string, string> = { cash: "Cash", card: "Card", ebt: "EBT", check: "Check", account: "On account", gift: "Gift card", points: "Points" };
const MOVE_LABEL: Record<string, string> = { DROP: "Drop to safe", PAY_OUT: "Pay out", PAY_IN: "Pay in" };

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; body: T } | { ok: false; why: string; status: number; body: Record<string, unknown> | null }> {
  const res = await fetch(url, init).catch(() => null);
  if (!res) return { ok: false, why: "No connection.", status: 0, body: null };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work.", status: res.status, body: body as Record<string, unknown> | null };
  return { ok: true, body };
}
const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Which receipts the journal is showing. */
interface JournalQuery {
  /** A day, or "" for every day. */
  date: string;
  kind: "all" | "returns" | "discounts" | "voids";
  /** A receipt number, as typed. */
  number: string;
}

/**
 * How this one till is set up. Kept on the device, not on the store: the
 * till by the door has a receipt printer and a touch screen, the one in
 * the back office has a keyboard and prints nothing.
 */
interface TillSettings {
  /** Print a receipt after every sale without being asked. */
  autoPrint: boolean;
  /** Take the number pad off the screen: prices are typed on a keyboard. */
  hidePad: boolean;
}
const TILL_KEY = "tl-register-till";
const TILL_DEFAULT: TillSettings = { autoPrint: false, hidePad: false };

function readTill(): TillSettings {
  // On the server there is no device to ask; the first thing drawn is the
  // same "opening" line either way, so the two renders still agree.
  if (typeof window === "undefined") return TILL_DEFAULT;
  try {
    const raw = JSON.parse(window.localStorage.getItem(TILL_KEY) ?? "{}") as Partial<TillSettings>;
    return { autoPrint: raw.autoPrint === true, hidePad: raw.hidePad === true };
  } catch {
    return TILL_DEFAULT;
  }
}

function receiptOf(r: JournalRow, deptClass: Map<string, TaxClass>): Receipt {
  const total = toCents(r.total);
  const tendered = r.tenders.reduce((s, t) => s + toCents(t.tendered), 0);
  return {
    number: r.number,
    date: r.date,
    at: timeOf(r.createdAt),
    cashier: r.cashier,
    lines: r.lines.map((l) => ({
      description: l.description,
      qty: l.qty,
      cents: toCents(l.amount),
      discountCents: toCents(l.discount),
      dealCents: toCents(l.dealDiscount),
      dealName: l.dealName,
      noTax: taxWasWaived(l.taxClass, l.departmentId ? deptClass.get(l.departmentId) : null),
    })),
    level: r.priceLevel || undefined,
    subtotalCents: toCents(r.subtotal),
    discountCents: toCents(r.discount),
    dealCents: toCents(r.dealDiscount),
    taxCents: toCents(r.tax),
    totalCents: total,
    tenders: r.tenders.map((t) => ({ kind: t.kind, cents: toCents(t.tendered) })),
    changeCents: Math.max(0, tendered - total),
    void: r.status !== "DONE",
  };
}

export function RegisterApp({ visitingFrom }: { visitingFrom: string | null }) {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [bootWhy, setBootWhy] = useState<string | null>(null);

  /** What has been rung, as rung. `lines`, below, is this priced against
      the store's deals — and is what everything else reads. */
  const [rung, setLines] = useState<Line[]>([]);
  const [tenders, setTenders] = useState<Tender[]>([]);
  /** Digits on the pad, as typed: "125" is $1.25. */
  const [entry, setEntry] = useState("");
  const [qty, setQty] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  /** The id this sale will be saved under. Chosen before it is sent, so a
      retry after a dropped connection is the same sale, not a second one. */
  const [saleId, setSaleId] = useState(() => newRecordId());
  const [tab, setTab] = useState("Departments");

  const [ageOk, setAgeOk] = useState(false);
  /** Ring the next thing, or everything, as a return. */
  const [returning, setReturning] = useState<"off" | "next" | "all">("off");
  /** Everything rung on this sale goes on without tax: an exempt customer. */
  const [noTaxAll, setNoTaxAll] = useState(false);
  /* The price level this sale is on, by id. For one sale: it goes back to
     regular prices when the sale is finished or cleared, like No tax. */
  const [levelId, setLevelId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** `addCode` is a barcode the price book did not know, offered for adding. */
  const [say, setSay] = useState<{ text: string; bad: boolean; addCode?: string } | null>(null);
  const [done, setDone] = useState<Receipt | null>(null);
  const [unsaved, setUnsaved] = useState<Tender[] | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [camera, setCamera] = useState(false);
  const [code, setCode] = useState("");
  const [found, setFound] = useState<Item[] | null>(null);
  /** What is on the printer: a receipt, or the end-of-shift report. */
  const [printing, setPrinting] = useState<{ receipt?: Receipt; shift?: ShiftReport } | null>(null);
  const [till, setTill] = useState<TillSettings>(readTill);
  /** What the journal is showing. Kept here so it survives the PIN box
      that a void puts in front of it. */
  const [journalQ, setJournalQ] = useState<JournalQuery>(() => ({ date: todayStr(), kind: "all", number: "" }));
  /** Bumped when a receipt changes, so the journal reads again. */
  const [journalStamp, setJournalStamp] = useState(0);
  /** The owner's two back-office screens that live on the register. Held
      apart from `dialog` because both have to open before a shift has
      been started, when there is no till on screen to hang a dialog on. */
  const [office, setOffice] = useState<null | "reports" | "deals" | "clock" | "accounts" | "gift" | "tags" | "levels" | "stock" | "labels" | "bulk" | "loyalty">(null);
  /** Whose account this sale is going on, once the cashier has picked. One per sale. */
  const [chargeTo, setChargeTo] = useState<{ id: string; name: string } | null>(null);
  /** The gift card this sale is being paid with, once it has been scanned. One per sale. */
  const [giftCard, setGiftCard] = useState<{ code: string; tail: string } | null>(null);
  /** The loyalty customer on this sale, once their number has been looked up. */
  const [member, setMember] = useState<OnSale | null>(null);

  const date = todayStr();
  const today = useMemo(() => new Date(), []);

  /* The sale, with the store's deals worked in. Derived on every change
     rather than stored, so a deal cannot be left on a line whose quantity
     has since dropped below what earns it. The server does the same sum
     with its own copy of the deals and stores that. */
  const deals = boot?.deals;
  /* And its tag-alongs — a bottle deposit under each bottle — built the
     same way and for the same reason: `rung` holds only what was rung, so
     a deposit can never be left behind by a line that was removed, nor
     kept at a quantity its item no longer has. */
  const tagLinks = boot?.tagAlongs;
  /* And the price level, first of the three. Looked up in the store's
     list every time, so a level the owner switched off while a sale was
     on the screen is simply not found and the sale is at shelf prices
     again. `rung` keeps the shelf price; the level's is worked out here. */
  const level = useMemo(() => boot?.levels?.find((l) => l.id === levelId) ?? null, [boot?.levels, levelId]);
  const lines = useMemo(() => applyDeals(withTagAlongs(atLevel(rung, level), tagLinks), deals ?? [], date), [rung, level, tagLinks, deals, date]);

  /* The scan box keeps the focus, so a scanner — a keyboard that types a
     barcode and presses Enter — always lands in it. Found by id rather
     than held in a ref: this is called from every key on the till. */
  const refocus = useCallback(() => {
    requestAnimationFrame(() => {
      if (document.querySelector(".reg-modal")) return; // a dialog has the floor
      document.getElementById("reg-scan")?.focus({ preventScroll: true });
    });
  }, []);

  const loadBoot = useCallback(async () => {
    const r = await api<Boot>("/api/register/boot");
    if (!r.ok) return setBootWhy(r.why);
    setBoot(r.body);
    // Asked before a customer is waiting, and never over another dialog.
    if (r.body.mustSignIn) setDialog((d) => d ?? { kind: "who" });
  }, []);

  useEffect(() => {
    void (async () => {
      await loadBoot();
      refocus();
    })();
  }, [loadBoot, refocus]);

  const note = useCallback((text: string, bad = false, addCode?: string) => setSay({ text, bad, addCode }), []);
  const changeTill = useCallback((next: TillSettings) => {
    setTill(next);
    try {
      window.localStorage.setItem(TILL_KEY, JSON.stringify(next));
    } catch {
      // A browser that will not keep it still works for this sitting.
    }
  }, []);
  const close = useCallback(() => {
    setDialog(null);
    refocus();
  }, [refocus]);

  const totals = useMemo(
    () => cartTotals(lines, boot?.rates ?? { standard: 0, food: 0 }, boot?.inclusive ?? false),
    [lines, boot]
  );
  const due = dueCents(totals.totalCents, tenders);
  /* What points could pay toward this sale: whole rewards, no more than
     the goods that earn come to and no more than is still owed. The
     till's guess, to decide whether the button is worth showing — the
     server works it out again from its own departments. */
  const pointsEligible = eligibleCents(
    lines.map((l) => ({
      cents: lineCents(l),
      tag: Boolean(l.tagOf),
      dept: !l.restricted && !l.negative && (l.departmentId ? boot?.departments.find((d) => d.id === l.departmentId)?.points !== false : true),
    }))
  );
  const pointsUsable = boot?.loyalty && member?.active ? usableCents(boot.loyalty, member.points, pointsEligible, due) : 0;
  const entryCents = padCents(entry);
  // A deposit is not an item: six bottles are six items, not twelve.
  const itemCount = lines.reduce((n, l) => (l.tagOf ? n : n + l.qty), 0);

  /* ---------------- ringing ---------------- */

  const push = useCallback(
    (l: Line) => {
      const taxed = noTaxAll ? { ...l, noTax: true } : l;
      const line = returning === "off" ? taxed : { ...taxed, refund: true };
      setDone(null);
      setLines((ls) => {
        // The same thing scanned again is one more of it, not a second line.
        const same = ls.find((x) => x.itemId && x.itemId === line.itemId && x.unitCents === line.unitCents && Boolean(x.refund) === Boolean(line.refund) && Boolean(x.noTax) === Boolean(line.noTax) && !x.discountCents);
        if (same) return ls.map((x) => (x === same ? { ...x, qty: x.qty + line.qty } : x));
        return [...ls, line];
      });
      setEntry("");
      setQty(1);
      setSay(null);
      if (returning === "next") setReturning("off");
    },
    [returning, noTaxAll]
  );

  const add = useCallback(
    (l: Line) => {
      // Tobacco, alcohol, lottery: asked once per sale, before the first
      // such line goes on. Taking it BACK needs no ID.
      if (l.minAge > 0 && !ageOk && returning === "off") return setDialog({ kind: "age", forLine: l, minAge: l.minAge });
      push(l);
    },
    [ageOk, push, returning]
  );

  const lineOf = (item: Item, unitCents = item.unitCents): Line => ({
    key: newRecordId(),
    description: item.description || item.upc,
    departmentId: item.departmentId,
    itemId: item.id,
    upc: item.upc,
    qty,
    unitCents,
    taxClass: item.taxClass,
    negative: item.negative,
    restricted: item.minAge > 0,
    minAge: item.minAge,
  });

  function ringItem(item: Item) {
    // No price on file: a typed one stands in, rather than ringing $0.00.
    const unitCents = item.unitCents > 0 ? item.unitCents : entryCents;
    if (unitCents <= 0) return note(`${item.description || item.upc} has no price on file. Type one, then ring it again.`, true);
    add(lineOf(item, unitCents));
    setFound(null);
    setCode("");
    refocus();
  }

  function ringDepartment(d: Dept) {
    if (entryCents <= 0) return note(`Type the price, then tap ${d.name}.`, true);
    add({
      key: newRecordId(),
      description: d.name,
      departmentId: d.id,
      itemId: null,
      upc: "",
      qty,
      unitCents: entryCents,
      taxClass: d.taxClass,
      negative: d.negative,
      restricted: d.minAge > 0,
      minAge: d.minAge,
    });
    refocus();
  }

  /** The box takes a barcode or part of a name. Digits are a barcode. */
  async function find(raw: string) {
    const c = raw.trim();
    if (!c) return;
    if (/^\d{6,}$/.test(c)) {
      setCode("");
      const r = await api<{ item: Item | null }>(`/api/register/lookup?code=${encodeURIComponent(c)}`);
      refocus();
      if (!r.ok) return note(r.why, true);
      // Not on file. It can still be sold — price, then department — and
      // the offer to add it sits beside the message rather than in the way.
      if (!r.body.item) return note(`${c} isn't in the price book. Type the price and tap its department.`, true, c);
      return ringItem(r.body.item);
    }
    /* With the pad off the screen, a price comes from the keyboard through
       this same box: a few digits and Enter is $1.25, not a search for
       something called "125". Six or more are still a barcode. */
    if (till.hidePad && /^\d{1,5}$/.test(c)) {
      setCode("");
      setEntry(c.replace(/^0+/, ""));
      setSay(null);
      return refocus();
    }
    const r = await api<{ items: Item[] }>(`/api/register/lookup?q=${encodeURIComponent(c)}`);
    if (!r.ok) return note(r.why, true);
    if (r.body.items.length === 0) note(`Nothing in the price book called "${c}".`, true);
    setFound(r.body.items);
  }

  const bump = (key: string, by: number) =>
    setLines((ls) => ls.flatMap((l) => (l.key !== key ? [l] : l.qty + by <= 0 ? [] : [{ ...l, qty: l.qty + by, discountCents: undefined }])));

  function clearSale() {
    setLines([]);
    setTenders([]);
    setChargeTo(null);
    setGiftCard(null);
    setMember(null);
    setEntry("");
    setQty(1);
    setSelected(null);
    setAgeOk(false);
    setReturning("off");
    setNoTaxAll(false);
    setLevelId(null);
    setUnsaved(null);
    setSay(null);
    setFound(null);
    refocus();
  }

  /* ---------------- paying ---------------- */

  async function complete(paid: Tender[], pin?: string, acct?: { id: string; name: string }, gift?: { code: string; tail: string }) {
    // Just picked, and so not in state yet — or picked earlier in this sale.
    const to = acct ?? chargeTo;
    const card = gift ?? giftCard;
    setBusy(true);
    const r = await api<{ sale: { number: number; subtotalCents: number; taxCents: number; totalCents: number; discountCents: number; dealCents: number; changeCents: number; account?: { name: string; chargedCents: number; owedCents: number }; gift?: { tail: string; usedCents: number; leftCents: number }; loyalty?: { tail: string; name: string; earned: number; spent: number; usedCents: number; points: number } } }>(
      "/api/register/sales",
      send("POST", {
        id: saleId,
        date,
        ageChecked: ageOk,
        pin,
        // Tag lines are not sent: the server puts them on from its own
        // links, and one sent as well would be charged twice.
        lines: lines.filter((l) => !l.tagOf).map((l) => ({
          description: l.description,
          departmentId: l.departmentId,
          itemId: l.itemId,
          qty: l.qty,
          // What was rung, which is the shelf price. A line on a price
          // level is priced by the server from the store's own list.
          unitCents: l.shelfCents ?? l.unitCents,
          discountCents: lineDiscountCents(l),
          refund: Boolean(l.refund),
          noTax: Boolean(l.noTax),
        })),
        tenders: paid,
        // Which level, never what it costs. Only when it priced something.
        priceLevelId: level && onLevel(lines) ? level.id : undefined,
        accountId: paid.some((t) => t.kind === "account") ? to?.id : undefined,
        giftCode: paid.some((t) => t.kind === "gift") ? card?.code : undefined,
        // Whose points: the number, and nothing about what they hold or earn.
        memberPhone: member?.phone,
        // What this till believes the sale comes to, so a deal that
        // changed under it is caught before the money is in the drawer.
        expectCents: totals.totalCents,
      })
    );
    setBusy(false);
    if (!r.ok) {
      /* The store's deals (or its tax) are not what this till was
         pricing with. Fetch them again — the total on screen corrects
         itself — and take nothing: what was tendered was for the old
         total. Same sale id, so nothing is rung twice. */
      if (r.body?.repriced) {
        await loadBoot();
        setTenders([]);
        setGiftCard(null);
        setUnsaved(null);
        setDialog(null);
        return note(r.why, true);
      }
      /* The account would not take it: at its limit, closed, or somebody
         else charged it in the meantime. What went on the account comes
         off; anything else already taken stays, and the rest is paid
         another way. Same sale id, so nothing is rung twice. */
      if (r.body?.accountRefused) {
        setTenders(paid.filter((t) => t.kind !== "account"));
        setChargeTo(null);
        setUnsaved(null);
        setDialog(null);
        return note(r.why, true);
      }
      /* The gift card would not cover it: spent at another till a moment
         ago, turned off, or not this store's. What was taken from the card
         comes off; anything else already taken stays, and the rest is paid
         another way. Same sale id, so nothing is rung twice. */
      if (r.body?.giftRefused) {
        setTenders(paid.filter((t) => t.kind !== "gift"));
        setGiftCard(null);
        setUnsaved(null);
        setDialog(null);
        return note(r.why, true);
      }
      /* Points would not pay for it: spent at another till a moment ago,
         the plan switched off, or the customer's points turned off. What
         points paid comes off; anything else already taken stays, and
         what the customer holds is asked for again. Same sale id. */
      if (r.body?.loyaltyRefused) {
        setTenders(paid.filter((t) => t.kind !== "points"));
        setUnsaved(null);
        setDialog(null);
        if (member) {
          const again = await api<OnSale & { found: boolean }>(`/api/register/loyalty?phone=${member.phone}`);
          setMember(again.ok && again.body.found ? { phone: again.body.phone, tail: again.body.tail, name: again.body.name, points: again.body.points, active: again.body.active } : null);
          if (!again.ok) await loadBoot();
        }
        return note(r.why, true);
      }
      /* The owner asks everybody to sign in, and nobody has. The sale
         stays on the screen; sign in, then press Try again. Same sale id,
         so nothing is rung twice. */
      if (r.body?.needsSignIn) {
        setUnsaved(paid);
        setDialog({ kind: "who" });
        return note(r.why, true);
      }
      // A return or a deep discount: the server wants a manager.
      const gate = r.body?.needsPin as "return" | "discount" | "notax" | "level" | null | undefined;
      // 403 is "that PIN is not right" (or none was given yet): ask for it.
      // Anything else — the store has no manager PIN at all — is said
      // plainly; a PIN box cannot fix it.
      if (gate && r.status === 403) {
        if (pin !== undefined) note(r.why, true);
        return setDialog({ kind: "pin", why: gate, tenders: paid });
      }
      if (gate) {
        setDialog(null);
        return note(r.why, true);
      }
      /* Not saved. The sale stays on the screen exactly as it was, and the
         same id goes again on retry — so a dropped connection can neither
         lose the sale nor ring it twice. No change is shown: money must not
         leave the drawer for a sale the books do not have. */
      setUnsaved(paid);
      return note(r.status === 0 ? "No connection — the sale is NOT saved yet. Press Try again." : r.why, true);
    }
    const s = r.body.sale;
    const receipt: Receipt = {
      number: s.number,
      date,
      at: new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
      cashier: boot?.cashier ?? "",
      lines: lines.map((l) => ({ description: l.description, qty: l.qty, cents: lineCents(l), discountCents: lineDiscountCents(l), dealCents: lineDealCents(l), dealName: l.dealName ?? "", noTax: waivesTax(l, boot?.rates) })),
      subtotalCents: s.subtotalCents,
      discountCents: s.discountCents,
      dealCents: s.dealCents ?? 0,
      taxCents: s.taxCents,
      totalCents: s.totalCents,
      tenders: paid.map((t) => ({ kind: t.kind, cents: t.cents })),
      changeCents: s.changeCents,
      account: s.account,
      gift: s.gift,
      level: level && onLevel(lines) ? level.name : undefined,
      loyalty: s.loyalty,
    };
    setChargeTo(null);
    setGiftCard(null);
    setMember(null);
    setDone(receipt);
    setPrinting({ receipt });
    // A till set to print every receipt does, once React has drawn it.
    if (till.autoPrint) setTimeout(() => window.print(), 80);
    setDialog(null);
    setLines([]);
    setTenders([]);
    setEntry("");
    setQty(1);
    setSelected(null);
    setAgeOk(false);
    setReturning("off");
    setNoTaxAll(false);
    setLevelId(null);
    setUnsaved(null);
    setSay(null);
    setSaleId(newRecordId());
    refocus();
  }

  function tender(kind: TenderKind, cents?: number, acct?: { id: string; name: string }, gift?: { code: string; tail: string }) {
    if (lines.length === 0) return note("Nothing has been rung.", true);
    if (busy) return;
    // What was typed, or else what is owed. A card can never be for more
    // than is left: only cash makes change.
    let amount = cents ?? (entryCents > 0 ? entryCents : due);
    if (kind !== "cash") amount = Math.min(amount, due);
    if (amount <= 0) return;
    const next = [...tenders, { kind, cents: amount }];
    setEntry("");
    if (paidCents(next) >= totals.totalCents) return void complete(next, undefined, acct, gift);
    setTenders(next);
    note(`${fmt(amount)} ${TENDER_LABEL[kind].toLowerCase()} taken. ${fmt(totals.totalCents - paidCents(next))} still due.`);
    refocus();
  }

  const print = (what: { receipt?: Receipt; shift?: ShiftReport }) => {
    setPrinting(what);
    // After React has drawn it, or the printer gets the previous one.
    setTimeout(() => window.print(), 80);
  };

  /* ---------------- the function bar ---------------- */

  async function hold(name: string) {
    const r = await api("/api/register/holds", send("POST", { id: newRecordId(), name, totalCents: totals.totalCents, lines: lines.filter((l) => !l.tagOf) }));
    if (!r.ok) return note(r.why, true);
    clearSale();
    setDialog(null);
    note(`Held${name ? ` for ${name}` : ""}. Resume brings it back.`);
  }

  async function openResume() {
    const r = await api<{ holds: { id: string; name: string; cashier: string; totalCents: number; count: number; createdAt: string }[] }>("/api/register/holds");
    if (!r.ok) return note(r.why, true);
    if (r.body.holds.length === 0) return note("Nothing is on hold.");
    setDialog({ kind: "resume", holds: r.body.holds });
  }

  async function resume(id: string) {
    const r = await api<{ name: string; lines: Line[] }>(`/api/register/holds?id=${encodeURIComponent(id)}`, send("DELETE"));
    if (!r.ok) {
      note(r.why, true);
      return close();
    }
    // Fresh keys: these lines are joining whatever is already on the sale.
    setLines((ls) => [...ls, ...r.body.lines.map((l) => ({ ...l, key: newRecordId() }))]);
    /* A sale held on a price level comes back on it, if the store still
       has a level by that name. The lines carry the shelf price beside
       the level's, so nothing is taken from what was held but the name. */
    const heldOn = r.body.lines.find((l) => l.levelName)?.levelName;
    const back = heldOn ? boot?.levels?.find((l) => l.name === heldOn) : undefined;
    if (back) setLevelId(back.id);
    if (r.body.lines.some((l) => l.minAge > 0 && !l.refund)) setAgeOk(false);
    setDone(null);
    close();
    note(`Resumed${r.body.name ? ` ${r.body.name}'s sale` : ""}.`);
  }

  const openReceipts = () => setDialog({ kind: "receipts" });

  async function voidSale(row: JournalRow, pin?: string) {
    const r = await api<{ number: number }>(`/api/register/sales/${row.id}/void`, send("POST", { pin }));
    if (!r.ok) {
      // A clerk needs the manager PIN; an owner's login does not.
      if (r.status === 403) {
        if (pin !== undefined) note(r.why, true);
        return setDialog({ kind: "pin", why: "void", row });
      }
      note(r.why, true);
      return close();
    }
    note(`Receipt ${row.number} voided.`);
    setJournalStamp((n) => n + 1);
    openReceipts();
  }

  /** What each department is taxed as, for telling a line that had its tax
      taken off from one that never had any. */
  const deptClass = useMemo(() => new Map((boot?.departments ?? []).map((d) => [d.id, d.taxClass])), [boot]);

  /** Bring a past receipt back as a return: its lines, going the other way. */
  function returnReceipt(row: JournalRow) {
    const back: Line[] = row.lines
      // A deposit that rode along comes back with its item, built from
      // the item like any other tag line — brought back here as well it
      // would be handed back twice.
      .filter((l) => !l.refund && l.amount > 0 && !l.tagAlong)
      .map((l) => ({
        key: newRecordId(),
        description: l.description,
        departmentId: l.departmentId,
        itemId: l.itemId,
        upc: l.upc,
        qty: l.qty,
        unitCents: toCents(l.unitPrice),
        // As its department taxes it, with the tax off if it was sold
        // that way — so what goes back is what was paid, tax and all, and
        // no tax is handed back that was never taken.
        taxClass: (l.departmentId ? deptClass.get(l.departmentId) : null) ?? (l.taxClass as TaxClass) ?? "STANDARD",
        noTax: taxWasWaived(l.taxClass, l.departmentId ? deptClass.get(l.departmentId) : null),
        negative: false,
        restricted: false,
        minAge: 0,
        // What was paid for it, not its shelf price: a discounted item is
        // refunded at what the customer actually handed over. What a deal
        // took off counts the same — half of a "2 for $5" comes back at
        // what it cost in the deal, not at the shelf price.
        discountCents: toCents(l.discount) + toCents(l.dealDiscount),
        refund: true,
      }));
    if (back.length === 0) return note("Nothing on that receipt can be returned.", true);
    setLines((ls) => [...ls, ...back]);
    setDone(null);
    close();
    note(`Receipt ${row.number}${row.date !== date ? ` of ${row.date}` : ""} is on the sale as a return. Remove anything that isn't coming back.`);
  }

  async function drawer(kind: "NO_SALE" | "DROP" | "PAY_OUT" | "PAY_IN", amountCents = 0, why = "") {
    const r = await api<{ count: number; needsSignIn?: boolean }>("/api/register/events", send("POST", { date, kind, amountCents, note: why }));
    if (!r.ok) {
      // Nobody is signed in and the owner asks for it: offer the sign-in.
      if (r.body?.needsSignIn) setDialog({ kind: "who" });
      return note(r.why, true);
    }
    setDialog(null);
    note(kind === "NO_SALE" ? `No sale logged (${r.body.count} today).` : `${MOVE_LABEL[kind]} of ${fmt(amountCents)} logged.`);
    refocus();
  }

  async function openShift() {
    const r = await api<{ report: ShiftReport | null; blind: boolean }>("/api/register/shift");
    if (!r.ok) return note(r.why, true);
    if (!r.body.report && !r.body.blind) return note("There is no shift open.", true);
    // A clerk counts blind: no report until the count is in.
    setDialog({ kind: "shift", report: r.body.report, closed: false });
  }

  /* ---------------- render ---------------- */

  if (bootWhy) {
    return (
      <div className="reg reg-wait">
        <p>{bootWhy}</p>
        <button className="reg-key reg-go" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    );
  }
  if (!boot) return <div className="reg reg-wait">Opening the register…</div>;

  /* An owner reading the sales. In front of everything, shift or no
     shift: reading last week's figures takes no drawer. */
  if (office === "reports" && boot.role === "OWNER") {
    return (
      <SalesReports
        storeName={boot.storeName}
        onClose={() => {
          setOffice(null);
          refocus();
        }}
      />
    );
  }

  /* The time clock is everybody's, and comes before the drawer: somebody
     clocks in when they walk in, not when they first ring a sale. Whose
     punch it is, is the employee's PIN — not who is signed in here. */
  if (office === "gift") {
    return (
      <GiftCards
        storeName={boot.storeName}
        owner={boot.role === "OWNER"}
        date={date}
        onClose={() => {
          setOffice(null);
          // The first card sold is what puts "Gift card" on the pay row.
          void loadBoot();
          refocus();
        }}
      />
    );
  }
  if (office === "loyalty" && boot.role === "OWNER") {
    return (
      <Loyalty
        storeName={boot.storeName}
        onClose={() => {
          setOffice(null);
          // Turning the plan on is what puts "Customer" on the pay row.
          void loadBoot();
          refocus();
        }}
      />
    );
  }
  if (office === "tags" && boot.role === "OWNER") {
    return (
      <TagAlongs
        storeName={boot.storeName}
        departments={boot.departments}
        onClose={() => {
          setOffice(null);
          refocus();
        }}
        // The till rings with the links it was given at the start; after
        // the owner has changed them, fetch them again.
        onChanged={() => void loadBoot()}
      />
    );
  }
  if (office === "bulk" && boot.role === "OWNER") {
    return (
      <BulkChanges
        storeName={boot.storeName}
        onClose={() => {
          setOffice(null);
          refocus();
        }}
        // The till prices with the items it was given at the start;
        // after the owner has changed them, fetch them again.
        onChanged={() => void loadBoot()}
      />
    );
  }
  if (office === "labels" && boot.role === "OWNER") {
    return (
      <ShelfLabels
        storeName={boot.storeName}
        onClose={() => {
          setOffice(null);
          refocus();
        }}
      />
    );
  }
  if (office === "stock" && boot.role === "OWNER") {
    return (
      <Stock
        storeName={boot.storeName}
        onClose={() => {
          setOffice(null);
          refocus();
        }}
      />
    );
  }
  if (office === "levels" && boot.role === "OWNER") {
    return (
      <PriceLevels
        storeName={boot.storeName}
        onClose={() => {
          setOffice(null);
          refocus();
        }}
        // The till prices with the levels it was given at the start;
        // after the owner has changed them, fetch them again.
        onChanged={() => void loadBoot()}
      />
    );
  }
  if (office === "accounts") {
    return (
      <Accounts
        storeName={boot.storeName}
        owner={boot.role === "OWNER"}
        date={date}
        onClose={() => {
          setOffice(null);
          // The first account opened is what puts "On account" on the pay row.
          void loadBoot();
          refocus();
        }}
      />
    );
  }
  if (office === "clock") {
    return (
      <TimeClock
        storeName={boot.storeName}
        owner={boot.role === "OWNER"}
        date={date}
        onClose={() => {
          setOffice(null);
          refocus();
        }}
      />
    );
  }

  /* A shift starts with what is in the drawer. Nothing can be rung until
     it has, because a drawer nobody counted in cannot be counted out. */
  if (!boot.shift) {
    return (
      <StartShift
        storeName={boot.storeName}
        cashier={boot.cashier}
        // Sales reports and deals are the owner's, and neither needs a
        // counted drawer — so they are offered here too, not only on the
        // till behind this screen.
        office={boot.role === "OWNER" ? setOffice : null}
        onClock={() => setOffice("clock")}
        deals={
          office === "deals" && boot.role === "OWNER" ? (
            <Deals
              onClose={() => {
                setOffice(null);
                void loadBoot();
              }}
            />
          ) : null
        }
        onStart={async (openingCents) => {
          const r = await api("/api/register/shift", send("POST", { date, openingCents }));
          if (!r.ok) return r.why;
          await loadBoot();
          refocus();
          return null;
        }}
      />
    );
  }

  const paid = paidCents(tenders);
  const payout = totals.totalCents < 0;
  const tabs = ["Departments", ...[...new Set(boot.quick.map((q) => q.tab))]];
  const gate = needsManager(lines, boot.rates) ?? (levelTakesManager(level, lines) ? "level" : null);
  const isOwner = boot.role === "OWNER";
  /* Whose word is enough for a return or a deep discount without the
     manager PIN. Only what the screen says: the server decides. */
  const canApprove = isOwner || boot.ringing?.manager === true;
  const levelSaving = levelSavingCents(lines);
  /* What was taken off in tax: the sale priced with the tax left on, less
     the sale as it stands. */
  const waivedTax = lines.some((l) => l.noTax)
    ? cartTotals(lines.map((l) => ({ ...l, noTax: false })), boot.rates, boot.inclusive).taxCents - totals.taxCents
    : 0;

  return (
    <div className="reg" onClick={refocus}>
      <header className="reg-top">
        <span className="reg-store">
          {boot.storeName}
          {visitingFrom && <em className="reg-visiting">not {visitingFrom} — you are ringing sales in this store</em>}
        </span>
        {/* Always on screen, the way a till keeps it: the date to look for
            on an ID, without doing the sum with a customer waiting. */}
        <span className="reg-ta" title="Tobacco and alcohol: the customer must be born on or before this date">
          21+ <strong>{bornOnOrBefore(today, 21)}</strong>
        </span>
        {/* With PINs on file the name is a button: one login is often the
            whole shift's, and this is how a sale gets a person's name. */}
        {boot.staffPins || boot.ringing ? (
          <button className={`reg-link reg-whobtn${boot.ringing ? "" : " ask"}`} title="Who is ringing" onClick={() => setDialog({ kind: "who" })}>
            {boot.ringing ? boot.ringing.name : "Who's ringing?"}
          </button>
        ) : (
          <span className="reg-who">{boot.cashier}</span>
        )}
        <button className="reg-link" onClick={openReceipts}>
          Receipts
        </button>
        {/* The owner's alone, and locked again at the route: a deal is a price. */}
        <button className="reg-link" onClick={() => setOffice("clock")}>
          Time clock
        </button>
        <button className="reg-link" onClick={() => setOffice("accounts")}>
          Accounts
        </button>
        <button className="reg-link" onClick={() => setOffice("gift")}>
          Gift cards
        </button>
        {/* The owner's alone, and locked again at the route: the plan is
            what the store gives away, and the list is customers' numbers. */}
        {isOwner && (
          <button className="reg-link" onClick={() => setOffice("loyalty")}>
            Loyalty
          </button>
        )}
        {isOwner && (
          <button className="reg-link" onClick={() => setOffice("reports")}>
            Reports
          </button>
        )}
        {/* The owner's alone, and locked again at the route: a count is
            what a shortage is measured against. */}
        {isOwner && (
          <button className="reg-link" onClick={() => setOffice("stock")}>
            Stock
          </button>
        )}
        {/* The owner's: it reads the price book's history. */}
        {isOwner && (
          <button className="reg-link" onClick={() => setOffice("labels")}>
            Labels
          </button>
        )}
        {isOwner && (
          <button className="reg-link" onClick={() => setDialog({ kind: "deals" })}>
            Deals
          </button>
        )}

        <button className="reg-link" onClick={() => setDialog({ kind: "till" })}>
          This till
        </button>
        <button className="reg-link" onClick={() => void openShift()}>
          End shift
        </button>
        <Link className="reg-link" href="/">
          Back office
        </Link>
      </header>

      <main className="reg-main">
        {/* What is being sold. */}
        <section className="reg-sale" aria-label="This sale">
          <form
            className="reg-scan"
            onSubmit={(e) => {
              e.preventDefault();
              void find(code);
            }}
          >
            <input
              id="reg-scan"
              value={code}
              inputMode="none"
              autoComplete="off"
              aria-label="Barcode or item name"
              placeholder={till.hidePad ? "Scan, type a name, or type a price" : "Scan, or type a name"}
              onChange={(e) => {
                setCode(e.target.value);
                if (!e.target.value) setFound(null);
              }}
            />
            <button type="button" className="reg-key" onClick={() => setCamera(true)} aria-label="Scan with the camera">
              Camera
            </button>
          </form>

          {found && found.length > 0 ? (
            <ul className="reg-found">
              {found.map((i) => (
                <li key={i.id}>
                  <button className="reg-foundrow" onClick={() => ringItem(i)}>
                    <span>{i.description || i.upc}</span>
                    <strong>{i.unitCents > 0 ? fmt(i.unitCents) : "no price"}</strong>
                  </button>
                </li>
              ))}
            </ul>
          ) : done && lines.length === 0 ? (
            <div className="reg-done">
              <span className="reg-done-k">{done.changeCents > 0 ? "Change due" : done.totalCents < 0 ? "Paid out" : "Paid"}</span>
              <span className="reg-done-v">{fmt(done.changeCents > 0 ? done.changeCents : Math.abs(done.totalCents))}</span>
              <span className="reg-done-s">
                Receipt {done.number} · {fmt(done.totalCents)} · {done.at}
              </span>
              <button className="reg-key" onClick={() => print({ receipt: done })}>
                Print receipt
              </button>
            </div>
          ) : lines.length === 0 ? (
            <p className="reg-empty">Scan something, tap a shortcut, or type a price and tap its department.</p>
          ) : (
            <ul className="reg-lines">
              {lines.map((l) => (
                // A tag line is not tapped: its quantity is its item's, and
                // the only way to take it off is to take the item off.
                <li key={l.key} className={`reg-line${l.tagOf ? " reg-tagline" : selected === l.key ? " on" : ""}`} onClick={l.tagOf ? undefined : () => setSelected(selected === l.key ? null : l.key)}>
                  <span className="reg-qty">{l.tagOf ? "+" : l.qty}</span>
                  <span className="reg-what">
                    {l.refund && <b className="reg-tag">Return</b>}
                    {waivesTax(l, boot.rates) && <b className="reg-tag reg-notax">No tax</b>}
                    {l.levelName && <b className="reg-tag reg-level">{l.levelName}</b>}
                    {l.description}
                    {(l.qty !== 1 || lineDiscountCents(l) > 0 || l.levelName) && (
                      <em>
                        {l.qty !== 1 || l.levelName ? `${fmt(l.unitCents)} each` : ""}
                        {/* What it would have been, so the cashier can see the level did something. */}
                        {l.levelName && typeof l.shelfCents === "number" && l.shelfCents !== l.unitCents ? `, not ${fmt(l.shelfCents)}` : ""}
                        {lineDiscountCents(l) > 0 ? `${l.qty !== 1 || l.levelName ? " · " : ""}${fmt(lineDiscountCents(l))} off` : ""}
                      </em>
                    )}
                    {lineDealCents(l) > 0 && (
                      <em className="reg-deal">
                        {l.dealName} · −{fmt(lineDealCents(l))}
                      </em>
                    )}
                  </span>
                  <span className={`reg-amt${lineCents(l) < 0 ? " neg" : ""}`}>{fmt(lineCents(l))}</span>
                  {selected === l.key && (
                    <span className="reg-lineacts" onClick={(e) => e.stopPropagation()}>
                      <button className="reg-key" onClick={() => bump(l.key, -1)} aria-label={`One fewer ${l.description}`}>
                        −
                      </button>
                      <button className="reg-key" onClick={() => bump(l.key, 1)} aria-label={`One more ${l.description}`}>
                        +
                      </button>
                      <button className="reg-key reg-warn" onClick={() => bump(l.key, -l.qty)}>
                        Remove
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="reg-totals">
            <div>
              <span>
                {itemCount} item{itemCount === 1 ? "" : "s"} · Subtotal
              </span>
              <span>{fmt(totals.subtotalCents + totals.discountCents + totals.dealCents)}</span>
            </div>
            {totals.dealCents > 0 && (
              <div className="reg-off">
                <span>Deals</span>
                <span>−{fmt(totals.dealCents)}</span>
              </div>
            )}
            {totals.discountCents > 0 && (
              <div className="reg-off">
                <span>Discount</span>
                <span>−{fmt(totals.discountCents)}</span>
              </div>
            )}
            {/* Said, not subtracted: the lines above are already at the
                level's prices. */}
            {level && onLevel(lines) && (
              <div className="reg-off reg-onlevel">
                <span>{level.name} prices</span>
                <span>{levelSaving > 0 ? `${fmt(levelSaving)} under shelf` : ""}</span>
              </div>
            )}
            <div>
              <span>{boot.inclusive ? "Tax (in the prices)" : "Tax"}</span>
              <span>{fmt(totals.taxCents)}</span>
            </div>
            {/* Only on a sale. On a return of something sold without tax
                there was none to give back, and nothing to say. */}
            {waivedTax > 0 && (
              <div className="reg-off">
                <span>Tax taken off — exempt</span>
                <span>−{fmt(waivedTax)}</span>
              </div>
            )}
            {paid > 0 && (
              <div>
                <span>Paid</span>
                <span>{fmt(paid)}</span>
              </div>
            )}
            <div className="reg-total">
              <span>{paid > 0 ? "Still due" : payout ? "Give back" : "Total"}</span>
              <span>{fmt(paid > 0 ? due : Math.abs(totals.totalCents))}</span>
            </div>
          </div>
        </section>

        {/* How to ring it. */}
        <section className="reg-ring" aria-label="Ring up">
          {tabs.length > 1 && (
            <div className="reg-tabs" role="tablist">
              {tabs.map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} className={`reg-tab${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>
                  {t}
                </button>
              ))}
            </div>
          )}

          <div className={`reg-entry${say?.bad ? " bad" : ""}`} aria-live="polite">
            <span className="reg-entry-v">
              {returning !== "off" && <b className="reg-tag">Return</b>}
              {qty !== 1 && <em>{qty} ×</em>} {fmt(entryCents)}
            </span>
            <span className="reg-entry-s">
              {say?.text ?? (tab === "Departments" ? "Price, then department" : "Tap what was sold")}
              {say?.addCode && (
                <button className="reg-link reg-addit" onClick={() => setDialog({ kind: "newitem", code: say.addCode ?? "" })}>
                  Add it to the price book
                </button>
              )}
            </span>
          </div>

          <div className="reg-depts">
            {tab === "Departments"
              ? boot.departments.map((d) => (
                  <button key={d.id} className={`reg-key reg-dept${d.negative ? " neg" : ""}`} onClick={() => ringDepartment(d)}>
                    {d.code && <em>{d.code}</em>}
                    {d.name}
                  </button>
                ))
              : boot.quick
                  .filter((q) => q.tab === tab)
                  .map((q) => (
                    <button key={q.id} className="reg-key reg-dept reg-item" onClick={() => ringItem(q)}>
                      {q.description || q.upc}
                      <em>{q.unitCents > 0 ? fmt(q.unitCents) : "no price"}</em>
                    </button>
                  ))}
            {boot.departments.length === 0 && <p className="reg-empty">No departments yet. Tick them in Setup › Departments.</p>}
          </div>

          <div className={`reg-pad${till.hidePad ? " reg-pad-slim" : ""}`}>
            {/* A till with a keyboard takes its prices there, and the room
                goes to the buttons above. The three keys that are not
                digits stay: they have no key on a keyboard. */}
            {!till.hidePad &&
              ["7", "8", "9", "4", "5", "6", "1", "2", "3", "00", "0"].map((k) => (
                <button key={k} className="reg-key" onClick={() => setEntry((e) => (e + k).replace(/^0+/, "").slice(0, 7))}>
                  {k}
                </button>
              ))}
            {!till.hidePad && (
              <button className="reg-key" onClick={() => setEntry((e) => e.slice(0, -1))} aria-label="Delete the last digit">
                ⌫
              </button>
            )}
            {/* Quantity the way a till takes it: 3, then ×, then the item. */}
            <button
              className="reg-key reg-soft"
              onClick={() => {
                const n = parseInt(entry || "0", 10);
                if (n > 0 && n <= 999) {
                  setQty(n);
                  setEntry("");
                } else note("Type how many, then ×.", true);
              }}
            >
              × Qty
            </button>
            <button
              className="reg-key reg-soft"
              onClick={() => {
                setEntry("");
                setQty(1);
                setSay(null);
              }}
            >
              Clear
            </button>
            <button className="reg-key reg-warn" disabled={lines.length === 0 || busy} onClick={clearSale}>
              Void sale
            </button>
          </div>
        </section>
      </main>

      {/* What a cashier does between sales. */}
      <nav className="reg-bar" aria-label="Register functions">
        <button className="reg-fn" onClick={() => setDialog({ kind: "lookup" })}>
          Price check
        </button>
        <button className="reg-fn" disabled={!lines.some(discountable)} onClick={() => setDialog({ kind: "discount" })}>
          Discount
        </button>
        <button className="reg-fn" onClick={() => setDialog({ kind: "drawer" })}>
          Drawer
        </button>
        <button className={`reg-fn${ageOk ? " on" : ""}`} onClick={() => setDialog({ kind: "age", forLine: null, minAge: 21 })}>
          {ageOk ? "ID checked ✓" : "Age check"}
        </button>
        <button className="reg-fn" disabled={lines.length === 0} onClick={() => setDialog({ kind: "hold" })}>
          Hold
        </button>
        <button className="reg-fn" onClick={() => void openResume()}>
          Resume
        </button>
        <button className={`reg-fn${returning !== "off" ? " on warn" : ""}`} onClick={() => setDialog({ kind: "return" })}>
          {returning === "off" ? "Return" : returning === "next" ? "Returning next" : "Returning all"}
        </button>
        {/* Not where the shelf price already has the tax in it: there is
            no tax line to take off, and the server refuses it. */}
        {!boot.inclusive && (
          <button className={`reg-fn${noTaxAll || lines.some((l) => l.noTax) ? " on" : ""}`} onClick={() => setDialog({ kind: "notax" })}>
            {noTaxAll ? "No tax ✓" : "No tax"}
          </button>
        )}
        {/* Only in a store that has made a price level. */}
        {(boot.levels?.length ?? 0) > 0 && (
          <button className={`reg-fn${level ? " on" : ""}`} onClick={() => setDialog({ kind: "level" })}>
            {level ? `${level.name} ✓` : "Price level"}
          </button>
        )}
        <button className="reg-fn" onClick={() => void drawer("NO_SALE")}>
          No sale
        </button>
        <button className="reg-fn" disabled={!done} onClick={() => done && print({ receipt: done })}>
          Last print
        </button>
      </nav>

      {/* How it is paid. */}
      <footer className="reg-pay">
        {unsaved ? (
          <button className="reg-key reg-go reg-wide" disabled={busy} onClick={() => void complete(unsaved)}>
            {busy ? "Saving…" : "Try again — the sale is not saved"}
          </button>
        ) : payout ? (
          <button className="reg-key reg-go reg-wide" disabled={busy} onClick={() => void complete([])}>
            Give back {fmt(Math.abs(totals.totalCents))} cash{gate && !canApprove ? " — needs a manager" : ""}
          </button>
        ) : lines.length > 0 && totals.totalCents === 0 ? (
          <button className="reg-key reg-go reg-wide" disabled={busy} onClick={() => void complete([])}>
            Finish — nothing to pay
          </button>
        ) : (
          <>
            {entryCents > 0 && lines.length > 0 ? (
              <button className="reg-key reg-go" disabled={busy} onClick={() => tender("cash")}>
                Cash {fmt(entryCents)}
              </button>
            ) : (
              quickCash(due).map((c, i) => (
                <button key={c} className={`reg-key ${i === 0 ? "reg-go" : "reg-cash"}`} disabled={busy || lines.length === 0} onClick={() => tender("cash", c)}>
                  {i === 0 ? `Cash ${fmt(c)}` : fmt(c)}
                </button>
              ))
            )}
            {lines.length === 0 && <span className="reg-pay-hint">Cash, card, EBT and check appear here once something is rung.</span>}
            {lines.length > 0 &&
              (["card", "ebt", "check"] as const).map((k) => (
                <button key={k} className="reg-key reg-tender" disabled={busy} onClick={() => tender(k)}>
                  {TENDER_LABEL[k]}
                </button>
              ))}
            {/* Only where the store runs accounts at all. Whose it is, is
                asked once per sale; the server decides whether it fits. */}
            {lines.length > 0 && boot.houseAccounts > 0 && (
              <button className="reg-key reg-tender" disabled={busy} onClick={() => (chargeTo ? tender("account") : setDialog({ kind: "account" }))}>
                On account{chargeTo ? ` — ${chargeTo.name}` : ""}
              </button>
            )}
            {/* Only where the store has sold a gift card at all. One card
                a sale: the server takes the whole gift part from one card. */}
            {lines.length > 0 && boot.giftCards > 0 && (
              <button className="reg-key reg-tender" disabled={busy || tenders.some((t) => t.kind === "gift")} onClick={() => setDialog({ kind: "gift" })}>
                Gift card{giftCard && tenders.some((t) => t.kind === "gift") ? ` ${giftCard.tail}` : ""}
              </button>
            )}
            {/* Only where the store runs a points plan. The customer is
                found by their number once a sale; paying with their
                rewards is offered only when they have one to use here. */}
            {lines.length > 0 && boot.loyalty && (
              <button className={`reg-key reg-tender${member ? " reg-loymember" : ""}`} disabled={busy} onClick={() => setDialog({ kind: "member" })}>
                {member ? `${member.name || member.tail} · ${member.points.toLocaleString("en-US")} pts` : "Customer"}
              </button>
            )}
            {lines.length > 0 && boot.loyalty && member && pointsUsable > 0 && !tenders.some((t) => t.kind === "points") && (
              <button className="reg-key reg-tender" disabled={busy} onClick={() => setDialog({ kind: "points" })}>
                Points −{fmt(pointsUsable)}
              </button>
            )}
          </>
        )}
      </footer>

      {/* ---------------- dialogs ---------------- */}

      {dialog?.kind === "account" && (
        <Modal title="Whose account?" onClose={close}>
          <AccountPick
            chargeCents={Math.min(entryCents > 0 ? entryCents : due, due)}
            onPick={(a) => {
              const to = { id: a.id, name: a.name };
              setChargeTo(to);
              setDialog(null);
              tender("account", undefined, to);
            }}
          />
        </Modal>
      )}

      {dialog?.kind === "gift" && (
        <Modal title="Pay with a gift card" onClose={close}>
          <GiftPick
            dueCents={Math.min(entryCents > 0 ? entryCents : due, due)}
            onPick={(card, cents) => {
              setGiftCard(card);
              setDialog(null);
              tender("gift", cents, undefined, card);
            }}
          />
        </Modal>
      )}

      {dialog?.kind === "member" && (
        <Modal title="Loyalty customer" onClose={close}>
          <MemberPick
            current={member}
            onPick={(m) => {
              setMember({ phone: m.phone, tail: m.tail, name: m.name, points: m.points, active: m.active });
              setDialog(null);
              refocus();
            }}
            onRemove={() => {
              // Their points go with them: a reward taken from somebody not on the sale is refused anyway.
              setMember(null);
              setTenders((ts) => ts.filter((t) => t.kind !== "points"));
              setDialog(null);
              refocus();
            }}
          />
        </Modal>
      )}

      {dialog?.kind === "points" && member && boot.loyalty && (
        <Modal title="Pay with points" onClose={close}>
          <PointsPick
            member={member}
            plan={boot.loyalty}
            eligibleCents={pointsEligible}
            dueCents={due}
            onPick={(cents) => {
              setDialog(null);
              tender("points", cents);
            }}
          />
        </Modal>
      )}

      {dialog?.kind === "lookup" && (
        <Lookup
          rates={boot.rates}
          inclusive={boot.inclusive}
          isOwner={isOwner}
          onClose={close}
          onAdd={(i) => {
            ringItem(i);
            close();
          }}
          onChanged={() => void loadBoot()}
        />
      )}

      {dialog?.kind === "discount" && (
        <Discount
          // Money off is off the goods: a deposit is never discounted, and
          // is not part of what a percentage is taken from.
          lines={lines.filter((l) => !l.tagOf)}
          selected={selected}
          isOwner={canApprove}
          onClose={close}
          onApply={(next) => {
            setLines(next);
            close();
          }}
        />
      )}

      {dialog?.kind === "drawer" && <Drawer onClose={close} onMove={(kind, cents, why) => void drawer(kind, cents, why)} />}

      {dialog?.kind === "age" && (
        <AgeCheck
          minAge={dialog.minAge}
          what={dialog.forLine?.description ?? null}
          today={today}
          onClose={() => {
            if (dialog.forLine) note(`${dialog.forLine.description} not sold.`, true);
            close();
          }}
          onVerified={() => {
            setAgeOk(true);
            if (dialog.forLine) push(dialog.forLine);
            close();
          }}
        />
      )}

      {dialog?.kind === "hold" && <Hold onClose={close} onHold={(name) => void hold(name)} />}

      {dialog?.kind === "resume" && (
        <Modal title="On hold" onClose={close}>
          <ul className="reg-receipts">
            {dialog.holds.map((h) => (
              <li key={h.id}>
                <span className="reg-rno">{h.count}</span>
                <span className="reg-rwhat">
                  {h.name || "No name"}
                  <em>
                    {timeOf(h.createdAt)} · {h.cashier}
                  </em>
                </span>
                <span className="reg-ramt">{fmt(h.totalCents)}</span>
                <button className="reg-key reg-go" onClick={() => void resume(h.id)}>
                  Resume
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {dialog?.kind === "return" && (
        <Modal title="Return" onClose={close}>
          <p>What is coming back? It goes on the sale as money to give the customer.</p>
          <div className="reg-choices">
            <button
              className="reg-key"
              onClick={() => {
                setReturning("next");
                close();
                note("Scan or ring the item coming back.");
              }}
            >
              The next item
            </button>
            <button
              className="reg-key"
              onClick={() => {
                setReturning("all");
                close();
                note("Everything rung now is a return, until you turn it off.");
              }}
            >
              Everything I ring
            </button>
            <button
              className="reg-key"
              onClick={openReceipts}
            >
              From a receipt
            </button>
            {returning !== "off" && (
              <button
                className="reg-key reg-warn"
                onClick={() => {
                  setReturning("off");
                  close();
                }}
              >
                Stop returning
              </button>
            )}
          </div>
          {!canApprove && <p className="reg-fine">A return takes the manager PIN when the sale is finished.</p>}
        </Modal>
      )}

      {dialog?.kind === "receipts" && (
        <Receipts
          today={date}
          query={journalQ}
          stamp={journalStamp}
          onQuery={setJournalQ}
          onClose={close}
          onPrint={(r) => print({ receipt: receiptOf(r, deptClass) })}
          onReturn={returnReceipt}
          onVoid={(r) => void voidSale(r)}
        />
      )}

      {dialog?.kind === "level" && (
        <Modal title="Price level" onClose={close}>
          <p>For a customer who buys at another price. Only the items the level prices change; everything else rings as usual. It goes back to regular prices for the next sale.</p>
          <div className="reg-choices">
            <button
              className={`reg-key${level ? "" : " reg-go"}`}
              onClick={() => {
                setLevelId(null);
                close();
                if (level) note("Back to regular prices.");
              }}
            >
              Regular prices{level ? "" : " ✓"}
            </button>
            {(boot.levels ?? []).map((l) => (
              <button
                key={l.id}
                className={`reg-key${level?.id === l.id ? " reg-go" : ""}`}
                onClick={() => {
                  setLevelId(l.id);
                  close();
                  note(`${l.name} prices on this sale.`);
                }}
              >
                {l.name}
                {level?.id === l.id ? " ✓" : ""}
                {!canApprove && !l.clerkOk ? " — manager" : ""}
              </button>
            ))}
          </div>
          {!canApprove && (boot.levels ?? []).some((l) => !l.clerkOk) && <p className="reg-fine">A level marked manager takes the manager PIN when the sale is finished.</p>}
        </Modal>
      )}

      {dialog?.kind === "notax" && (
        <Modal title="No tax" onClose={close}>
          <p>For a customer who does not pay sales tax — a church, a school, a reseller with a certificate. Keep a copy of the certificate with the day&apos;s paperwork.</p>
          <div className="reg-choices">
            <button
              className="reg-key"
              onClick={() => {
                setNoTaxAll(true);
                setLines((ls) => ls.map((l) => ({ ...l, noTax: true })));
                close();
                note("No tax on this sale. It goes back on for the next one.");
              }}
            >
              This whole sale
            </button>
            {lines.some((l) => l.key === selected) && (
              <button
                className="reg-key"
                onClick={() => {
                  setLines((ls) => ls.map((l) => (l.key === selected ? { ...l, noTax: !l.noTax } : l)));
                  close();
                }}
              >
                {lines.find((l) => l.key === selected)?.noTax ? "Tax back on" : "No tax on"} {lines.find((l) => l.key === selected)?.description}
              </button>
            )}
            {(noTaxAll || lines.some((l) => l.noTax)) && (
              <button
                className="reg-key reg-warn"
                onClick={() => {
                  setNoTaxAll(false);
                  setLines((ls) => ls.map((l) => ({ ...l, noTax: false })));
                  close();
                  note("Tax is back on this sale.");
                }}
              >
                Charge tax again
              </button>
            )}
          </div>
          {!lines.some((l) => l.key === selected) && lines.length > 0 && <p className="reg-fine">For one item only, tap its line first.</p>}
          {!canApprove && <p className="reg-fine">Taking the tax off takes the manager PIN when the sale is finished.</p>}
        </Modal>
      )}

      {dialog?.kind === "newitem" && (
        <NewItem
          code={dialog.code}
          departments={boot.departments}
          isOwner={canApprove}
          startCents={entryCents}
          onClose={close}
          onAdded={(i) => {
            close();
            ringItem(i);
            note(`${i.description} is in the price book now, and on the sale.`);
          }}
        />
      )}

      {dialog?.kind === "who" && (
        <WhoRings
          login={boot.login ?? ""}
          ringing={boot.ringing ?? null}
          asked={boot.mustSignIn === true}
          onClose={close}
          onChanged={(said) => {
            close();
            note(said);
            // The name on the next receipt is the server's; fetch it again.
            void loadBoot();
          }}
        />
      )}

      {dialog?.kind === "deals" && (
        <Deals
          onTags={() => {
            close();
            setOffice("tags");
          }}
          onLevels={() => {
            close();
            setOffice("levels");
          }}
          onBulk={() => {
            close();
            setOffice("bulk");
          }}
          onClose={() => {
            // The till prices with the deals it was given at the start;
            // after the owner has changed them, fetch them again.
            close();
            void loadBoot();
          }}
        />
      )}
      {dialog?.kind === "till" && <Till till={till} onChange={changeTill} rates={boot.rates} inclusive={boot.inclusive} isOwner={isOwner} onClose={close} />}

      {dialog?.kind === "pin" && (
        <Pin
          title={
            dialog.why === "void"
              ? `Void receipt ${dialog.row?.number}`
              : dialog.why === "return"
                ? "A return takes a manager"
                : dialog.why === "notax"
                  ? "Taking the tax off takes a manager"
                  : dialog.why === "level"
                    ? "That price level takes a manager"
                  : `More than ${CLERK_DISCOUNT_PCT}% off takes a manager`
          }
          onClose={close}
          onPin={(pin) => {
            if (dialog.why === "void" && dialog.row) return void voidSale(dialog.row, pin);
            return void complete(dialog.tenders ?? [], pin);
          }}
        />
      )}

      {dialog?.kind === "shift" && (
        <EndShift
          report={dialog.report}
          closed={dialog.closed}
          onClose={() => {
            if (dialog.closed) window.location.reload();
            else close();
          }}
          onPrint={(r) => print({ shift: r })}
          onEnd={async (counts) => {
            const r = await api<{ closed: ShiftReport }>("/api/register/shift", send("POST", { action: "close", counts }));
            if (!r.ok) return r.why;
            setDialog({ kind: "shift", report: r.body.closed, closed: true });
            return null;
          }}
        />
      )}

      <CameraScanner
        open={camera}
        onClose={() => setCamera(false)}
        kind="product"
        accepts={(digits) => digits.length === 8 || (digits.length >= 11 && digits.length <= 14)}
        onScan={(raw) => {
          setCamera(false);
          void find(raw);
        }}
      />

      {/* Printed, never shown: at the width of a till roll. */}
      {printing?.receipt && <PrintedReceipt store={boot.storeName} r={printing.receipt} />}
      {printing?.shift && <PrintedShift store={boot.storeName} r={printing.shift} />}
    </div>
  );
}

/* =========================================================
   Pieces
========================================================= */

function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="reg-modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
      <div className={`reg-card${wide ? " reg-journal" : ""}`}>
        <h2>
          {title}
          <button className="reg-link" onClick={onClose}>
            Close
          </button>
        </h2>
        {children}
      </div>
    </div>
  );
}

/** An amount, typed the way the till takes it: digits from the right. */
function MoneyPad({ digits, onDigits }: { digits: string; onDigits: (d: string) => void }) {
  return (
    <div className="reg-moneypad">
      <div className="reg-moneypad-v">{fmt(padCents(digits))}</div>
      <div className="reg-pad">
        {["7", "8", "9", "4", "5", "6", "1", "2", "3", "00", "0"].map((k) => (
          <button key={k} type="button" className="reg-key" onClick={() => onDigits((digits + k).replace(/^0+/, "").slice(0, 7))}>
            {k}
          </button>
        ))}
        <button type="button" className="reg-key" onClick={() => onDigits(digits.slice(0, -1))} aria-label="Delete the last digit">
          ⌫
        </button>
      </div>
    </div>
  );
}

function StartShift({
  storeName,
  cashier,
  onStart,
  office,
  onClock,
  deals,
}: {
  storeName: string;
  cashier: string;
  onStart: (openingCents: number) => Promise<string | null>;
  /** For an owner: open the reports or the deals. Null for a clerk. */
  office: ((which: "reports" | "deals") => void) | null;
  /** Open the time clock. For everybody. */
  onClock: () => void;
  /** The deals editor, when it is open. */
  deals: React.ReactNode;
}) {
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  return (
    <div className="reg reg-start">
      <div className="reg-card">
        <h2>Start your shift</h2>
        <p>
          {storeName} · {cashier}
        </p>
        <p>Count the cash in the drawer and type it in. It is what the drawer is counted against at the end of the shift.</p>
        <MoneyPad digits={digits} onDigits={setDigits} />
        {why && <p className="reg-bad">{why}</p>}
        <button
          className="reg-key reg-go"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setWhy(await onStart(padCents(digits)));
            setBusy(false);
          }}
        >
          {busy ? "Starting…" : `Start with ${fmt(padCents(digits))} in the drawer`}
        </button>
        <div className="reg-startlinks">
          <button className="reg-link" onClick={onClock}>
            Time clock
          </button>
          {office && (
            <>
              <button className="reg-link" onClick={() => office("reports")}>
                Sales reports
              </button>
              <button className="reg-link" onClick={() => office("deals")}>
                Deals
              </button>
            </>
          )}
          <Link className="reg-link" href="/">
            Back office
          </Link>
        </div>
      </div>
      {deals}
    </div>
  );
}

/**
 * Price check, and — for an owner — the two things that follow from one:
 * the price is wrong, or this should have a button of its own.
 */
function Lookup({
  rates,
  inclusive,
  isOwner,
  onClose,
  onAdd,
  onChanged,
}: {
  rates: Rates;
  inclusive: boolean;
  isOwner: boolean;
  onClose: () => void;
  onAdd: (i: Item) => void;
  onChanged: () => void;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [item, setItem] = useState<Item | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [digits, setDigits] = useState("");
  const [pricing, setPricing] = useState(false);

  async function go() {
    const c = q.trim();
    if (!c) return;
    setWhy(null);
    if (/^\d{6,}$/.test(c)) {
      const r = await api<{ item: Item | null }>(`/api/register/lookup?code=${encodeURIComponent(c)}`);
      if (!r.ok) return setWhy(r.why);
      if (!r.body.item) return setWhy(`${c} isn't in the price book.`);
      setItems([]);
      return setItem(r.body.item);
    }
    const r = await api<{ items: Item[] }>(`/api/register/lookup?q=${encodeURIComponent(c)}`);
    if (!r.ok) return setWhy(r.why);
    setItem(null);
    setItems(r.body.items);
    if (r.body.items.length === 0) setWhy(`Nothing called "${c}".`);
  }

  async function change(body: Record<string, unknown>) {
    if (!item) return;
    const r = await api<{ item: Item }>("/api/register/items", send("POST", { itemId: item.id, ...body }));
    if (!r.ok) return setWhy(r.why);
    setItem(r.body.item);
    setPricing(false);
    setDigits("");
    onChanged();
  }

  const one: CartLine | null = item
    ? { key: "x", description: "", departmentId: null, itemId: item.id, upc: "", qty: 1, unitCents: item.unitCents, taxClass: item.taxClass, negative: false, restricted: false }
    : null;
  const t = one ? cartTotals([one], rates, inclusive) : null;

  return (
    <Modal title="Price check" onClose={onClose}>
      <form
        className="reg-scan"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Scan it, or type its name" aria-label="Barcode or name to check" />
        <button className="reg-key" type="submit">
          Check
        </button>
      </form>
      {why && <p className="reg-bad">{why}</p>}

      {items.length > 0 && (
        <ul className="reg-found">
          {items.map((i) => (
            <li key={i.id}>
              <button className="reg-foundrow" onClick={() => setItem(i)}>
                <span>{i.description || i.upc}</span>
                <strong>{i.unitCents > 0 ? fmt(i.unitCents) : "no price"}</strong>
              </button>
            </li>
          ))}
        </ul>
      )}

      {item && t && (
        <div className="reg-check">
          <span className="reg-check-name">{item.description || item.upc}</span>
          <span className="reg-check-price">{fmt(t.totalCents)}</span>
          <span className="reg-check-sub">
            {inclusive ? "tax included" : t.taxCents > 0 ? `${fmt(item.unitCents)} + ${fmt(t.taxCents)} tax` : "no tax"} · {item.upc}
          </span>
          {pricing ? (
            <>
              <MoneyPad digits={digits} onDigits={setDigits} />
              <div className="reg-cardacts">
                <button className="reg-key reg-go" disabled={padCents(digits) <= 0} onClick={() => void change({ priceCents: padCents(digits) })}>
                  Set to {fmt(padCents(digits))}
                </button>
                <button className="reg-key" onClick={() => setPricing(false)}>
                  Cancel
                </button>
              </div>
              <p className="reg-fine">This changes the shelf price for good, and leaves a dated row in the price history.</p>
            </>
          ) : (
            <div className="reg-cardacts">
              <button className="reg-key reg-go" onClick={() => onAdd(item)}>
                Add to sale
              </button>
              {isOwner && (
                <>
                  <button className="reg-key" onClick={() => setPricing(true)}>
                    Change price
                  </button>
                  <button className="reg-key" onClick={() => void change({ quickKey: !item.quickKey })}>
                    {item.quickKey ? "Remove its button" : "Give it a button"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Discount({
  lines,
  selected,
  isOwner,
  onClose,
  onApply,
}: {
  lines: Line[];
  selected: string | null;
  isOwner: boolean;
  onClose: () => void;
  onApply: (next: Line[]) => void;
}) {
  const one = lines.find((l) => l.key === selected && discountable(l)) ?? null;
  const [scope, setScope] = useState<"sale" | "line">(one ? "line" : "sale");
  const [digits, setDigits] = useState("");
  const base = lines.filter(discountable).reduce((s, l) => s + afterDealCents(l), 0);

  const pct = (p: number) => {
    if (scope === "line" && one) {
      const off = Math.round((afterDealCents(one) * p) / 100);
      return onApply(lines.map((l) => (l.key === one.key ? { ...l, discountCents: off } : l)));
    }
    onApply(percentOff(lines, p));
  };
  const amount = (cents: number) => {
    if (scope === "line" && one) return onApply(lines.map((l) => (l.key === one.key ? { ...l, discountCents: Math.min(cents, afterDealCents(one)) } : l)));
    onApply(spreadDiscount(lines, cents));
  };
  const clear = () => onApply(lines.map((l) => (scope === "line" && one ? (l.key === one.key ? { ...l, discountCents: undefined } : l) : { ...l, discountCents: undefined })));

  return (
    <Modal title="Discount" onClose={onClose}>
      <div className="reg-tabs">
        <button className={`reg-tab${scope === "sale" ? " on" : ""}`} onClick={() => setScope("sale")}>
          Whole sale · {fmt(base)}
        </button>
        <button className={`reg-tab${scope === "line" ? " on" : ""}`} disabled={!one} onClick={() => setScope("line")}>
          {one ? `${one.description} · ${fmt(afterDealCents(one))}` : "Tap a line first for one item"}
        </button>
      </div>
      {/* The ones given every day, one tap each. */}
      <div className="reg-choices">
        {[5, 10, 15, 20, 25, 50].map((p) => (
          <button key={p} className="reg-key" onClick={() => pct(p)}>
            {p}% off
          </button>
        ))}
      </div>
      <p className="reg-fine">Or an amount:</p>
      <MoneyPad digits={digits} onDigits={setDigits} />
      <div className="reg-cardacts">
        <button className="reg-key reg-go" disabled={padCents(digits) <= 0} onClick={() => amount(padCents(digits))}>
          Take {fmt(padCents(digits))} off
        </button>
        <button className="reg-key reg-warn" onClick={clear}>
          Remove discount
        </button>
      </div>
      {!isOwner && <p className="reg-fine">Up to {CLERK_DISCOUNT_PCT}% off a sale is yours to give. More than that takes the manager PIN when the sale is finished.</p>}
    </Modal>
  );
}

function Drawer({ onClose, onMove }: { onClose: () => void; onMove: (kind: "DROP" | "PAY_OUT" | "PAY_IN", cents: number, why: string) => void }) {
  const [kind, setKind] = useState<"DROP" | "PAY_OUT" | "PAY_IN">("DROP");
  const [digits, setDigits] = useState("");
  const [why, setWhy] = useState("");
  const cents = padCents(digits);
  const blurb = { DROP: "Cash moved out of the drawer to the safe.", PAY_OUT: "Cash paid to a vendor or an employee out of the drawer.", PAY_IN: "Cash added to the drawer." }[kind];
  return (
    <Modal title="Drawer" onClose={onClose}>
      <div className="reg-tabs">
        {(["DROP", "PAY_OUT", "PAY_IN"] as const).map((k) => (
          <button key={k} className={`reg-tab${kind === k ? " on" : ""}`} onClick={() => setKind(k)}>
            {MOVE_LABEL[k]}
          </button>
        ))}
      </div>
      <p>{blurb}</p>
      <MoneyPad digits={digits} onDigits={setDigits} />
      <input
        className="reg-text"
        value={why}
        maxLength={120}
        onChange={(e) => setWhy(e.target.value)}
        placeholder={kind === "PAY_OUT" ? "Who was it paid to? (needed)" : "A note, if it helps"}
        aria-label="Note"
      />
      <button className="reg-key reg-go" disabled={cents <= 0 || (kind === "PAY_OUT" && !why.trim())} onClick={() => onMove(kind, cents, why.trim())}>
        {MOVE_LABEL[kind]} {fmt(cents)}
      </button>
    </Modal>
  );
}

/**
 * Check an ID. Type the birth date off it, or scan the barcode on the back
 * with a 2D scanner, which types the whole licence and the date is read
 * out of it. The till does the sum; the cashier looks at the photo.
 */
function AgeCheck({ minAge, what, today, onClose, onVerified }: { minAge: number; what: string | null; today: Date; onClose: () => void; onVerified: () => void }) {
  const [raw, setRaw] = useState("");
  const born = parseBirthDate(raw);
  const age = born ? ageOn(born, today) : null;
  const ok = age !== null && age >= minAge;
  return (
    <Modal title={`Check ID — ${minAge} or over`} onClose={onClose}>
      <p>
        {what ? `${what} needs it. ` : ""}Born <strong>on or before {bornOnOrBefore(today, minAge)}</strong>.
      </p>
      <input
        className="reg-text"
        autoFocus
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        placeholder="Scan the licence, or type the birth date: MMDDYYYY"
        aria-label="Licence scan or birth date"
      />
      {raw.trim() !== "" && (
        <div className={`reg-age${ok ? " ok" : " no"}`}>
          {age === null ? (
            <span>That isn&apos;t a date. Type it as MMDDYYYY.</span>
          ) : (
            <>
              <strong>{age}</strong>
              <span>{ok ? "Old enough" : `Not ${minAge} yet — do not sell`}</span>
            </>
          )}
        </div>
      )}
      <div className="reg-cardacts">
        <button className="reg-key reg-go" disabled={!ok} onClick={onVerified}>
          Continue
        </button>
        {/* Somebody plainly sixty does not need their birthday typed in. */}
        <button className="reg-key" onClick={onVerified}>
          Looked at ID — old enough
        </button>
        <button className="reg-key reg-warn" onClick={onClose}>
          Don&apos;t sell it
        </button>
      </div>
    </Modal>
  );
}

function Hold({ onClose, onHold }: { onClose: () => void; onHold: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <Modal title="Hold this sale" onClose={onClose}>
      <p>It is put aside and the till is clear for the next customer. Resume brings it back, on this till or another.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onHold(name.trim());
        }}
      >
        <input className="reg-text" autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Who is it for?" aria-label="Customer name" />
        <div className="reg-cardacts">
          <button type="submit" className="reg-key reg-go">
            Hold it
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Pin({ title, onClose, onPin }: { title: string; onClose: () => void; onPin: (pin: string) => void }) {
  const [pin, setPin] = useState("");
  return (
    <Modal title={title} onClose={onClose}>
      <p>Type the manager PIN.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pin) onPin(pin);
        }}
      >
        <input className="reg-pin" type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} aria-label="Manager PIN" />
        <div className="reg-cardacts">
          <button type="submit" className="reg-key reg-go" disabled={!pin}>
            Go ahead
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * End of shift: what was rung, and the drawer counted against what it
 * should hold. Counted by denomination — a cashier who types a total has
 * not counted — and the difference is shown only once the count is in.
 */
function EndShift({
  report,
  closed,
  onClose,
  onPrint,
  onEnd,
}: {
  report: ShiftReport | null;
  closed: boolean;
  onClose: () => void;
  onPrint: (r: ShiftReport) => void;
  onEnd: (counts: Record<string, number>) => Promise<string | null>;
}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const counted = toCents(countValue(BILLS, counts) + countValue(COINS, counts));
  const diff = (report ? (closed ? report.overShortCents ?? 0 : counted - report.expectedCents) : 0) || 0;

  return (
    <Modal title={closed ? "Shift ended" : "End shift"} onClose={onClose} wide>
      {!report && <p>Count everything in the drawer, note by note and coin by coin. The shift report shows once the count is in.</p>}
      {report && <div className="reg-daybar">
        {(
          [
            ["Sales", String(report.sales)],
            ["Rang", fmt(report.totalCents)],
            ["Tax", fmt(report.taxCents)],
            ["Cash", fmt(report.tenders.cash)],
            ["Card", fmt(report.tenders.card)],
            ["EBT", fmt(report.tenders.ebt)],
            ["Discounts", fmt(report.discountCents)],
            ["Deals", fmt(report.dealCents)],
            ["Returns", `${report.refunds} · ${fmt(report.refundCents)}`],
            ["No tax", `${report.noTaxSales} · ${fmt(report.noTaxCents)}`],
            ["Voids", `${report.voids} · ${fmt(report.voidCents)}`],
            ["No sales", String(report.noSales)],
          ] as const
        ).map(([k, v]) => (
          <span key={k}>
            <em>{k}</em>
            {v}
          </span>
        ))}
      </div>}

      <div className="reg-shiftgrid">
        {report && <div>
          <h3>By department</h3>
          <table className="reg-table">
            <tbody>
              {report.departments.length === 0 && (
                <tr>
                  <td>Nothing rung</td>
                  <td />
                </tr>
              )}
              {report.departments.map((d) => (
                <tr key={d.name}>
                  <td>
                    {d.code && <em>{d.code}</em>} {d.name}
                  </td>
                  <td>{fmt(d.cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>The drawer</h3>
          <table className="reg-table">
            <tbody>
              <tr>
                <td>Opening cash</td>
                <td>{fmt(report.shift.openingCents)}</td>
              </tr>
              <tr>
                <td>Cash from sales</td>
                <td>{fmt(report.tenders.cash)}</td>
              </tr>
              {(report.onAccount?.cash ?? 0) > 0 && (
                <tr>
                  <td>Cash paid on accounts</td>
                  <td>{fmt(report.onAccount?.cash ?? 0)}</td>
                </tr>
              )}
              {(report.giftLoads?.cash ?? 0) > 0 && (
                <tr>
                  <td>Cash for gift cards</td>
                  <td>{fmt(report.giftLoads?.cash ?? 0)}</td>
                </tr>
              )}
              <tr>
                <td>Paid in</td>
                <td>{fmt(report.payInCents)}</td>
              </tr>
              <tr>
                <td>Paid out</td>
                <td>−{fmt(report.payOutCents)}</td>
              </tr>
              <tr>
                <td>Dropped to the safe</td>
                <td>−{fmt(report.dropCents)}</td>
              </tr>
              <tr className="sum">
                <td>Should be in the drawer</td>
                <td>{fmt(report.expectedCents)}</td>
              </tr>
              {(closed || counted > 0) && (
                <>
                  <tr>
                    <td>Counted</td>
                    <td>{fmt(closed ? report.countedCents ?? 0 : counted)}</td>
                  </tr>
                  <tr className={`sum ${diff === 0 ? "even" : diff > 0 ? "over" : "short"}`}>
                    <td>{diff === 0 ? "Balanced" : diff > 0 ? "Over" : "Short"}</td>
                    <td>{fmt(Math.abs(diff))}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>}

        {!closed && (
          <div>
            <h3>Count the drawer</h3>
            <div className="reg-count">
              {[...BILLS, ...COINS].map(([key, value]) => (
                <label key={key}>
                  <span>{key === "coin100" ? "$1 coin" : value >= 1 ? `$${value}` : `${Math.round(value * 100)}¢`}</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={counts[key] ? String(counts[key]) : ""}
                    placeholder="0"
                    aria-label={`How many ${value >= 1 ? `$${value}` : `${Math.round(value * 100)} cent`}`}
                    onChange={(e) => setCounts((c) => ({ ...c, [key]: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                  />
                  <em>{counts[key] ? fmt(Math.round(counts[key] * value * 100)) : ""}</em>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      {why && <p className="reg-bad">{why}</p>}
      <div className="reg-cardacts">
        {!closed && (
          <button
            className="reg-key reg-go"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setWhy(await onEnd(counts));
              setBusy(false);
            }}
          >
            {busy ? "Ending…" : `End shift — ${fmt(counted)} counted`}
          </button>
        )}
        {report && (
          <button className="reg-key" onClick={() => onPrint(report)}>
            Print report
          </button>
        )}
        {closed && (
          <button className="reg-key reg-go" onClick={onClose}>
            Done
          </button>
        )}
      </div>
    </Modal>
  );
}

const JOURNAL_KINDS: [JournalQuery["kind"], string][] = [
  ["all", "All"],
  ["returns", "Returns"],
  ["discounts", "Discounted"],
  ["voids", "Voids"],
];

/**
 * The journal: receipts for a day, or one found by its number.
 *
 * Any day, because that is how a return arrives — "I bought it Tuesday" —
 * and because the three things an owner goes looking for afterwards are
 * here as one tap each: what was returned, what was discounted, what was
 * voided.
 */
function Receipts({
  today,
  query,
  stamp,
  onQuery,
  onClose,
  onPrint,
  onReturn,
  onVoid,
}: {
  today: string;
  query: JournalQuery;
  stamp: number;
  onQuery: (q: JournalQuery) => void;
  onClose: () => void;
  onPrint: (r: JournalRow) => void;
  onReturn: (r: JournalRow) => void;
  onVoid: (r: JournalRow) => void;
}) {
  const [rows, setRows] = useState<JournalRow[] | null>(null);
  const [why, setWhy] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const params = new URLSearchParams({ date: query.date, kind: query.kind, number: query.number });
      const r = await api<{ rows: JournalRow[] }>(`/api/register/sales?${params.toString()}`);
      // An answer to a question that has since changed is not shown.
      if (stale) return;
      if (r.ok) {
        setRows(r.body.rows);
        setWhy(null);
      } else setWhy(r.why);
    })();
    return () => {
      stale = true;
    };
  }, [query.date, query.kind, query.number, stamp]);

  const title = query.date === today ? "Today's receipts" : query.date ? `Receipts for ${query.date}` : "Receipts, every day";
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="reg-jfind">
        <label>
          <span>Day</span>
          <input type="date" className="reg-text" value={query.date} max={today} onChange={(e) => onQuery({ ...query, date: e.target.value })} aria-label="Which day" />
        </label>
        <label>
          <span>Receipt no.</span>
          <input
            className="reg-text"
            inputMode="numeric"
            value={query.number}
            placeholder="any"
            onChange={(e) => onQuery({ ...query, number: e.target.value.replace(/\D/g, "").slice(0, 6) })}
            aria-label="Receipt number"
          />
        </label>
        {query.date !== today && (
          <button className="reg-key" onClick={() => onQuery({ ...query, date: today })}>
            Today
          </button>
        )}
        {query.date !== "" && (
          <button className="reg-key" onClick={() => onQuery({ ...query, date: "" })}>
            Every day
          </button>
        )}
      </div>
      <div className="reg-tabs" role="tablist">
        {JOURNAL_KINDS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={query.kind === k} className={`reg-tab${query.kind === k ? " on" : ""}`} onClick={() => onQuery({ ...query, kind: k })}>
            {label}
          </button>
        ))}
      </div>
      {why && <p className="reg-bad">{why}</p>}
      <ul className="reg-receipts">
        {rows === null && !why && <li className="reg-empty">Looking…</li>}
        {rows?.length === 0 && <li className="reg-empty">{query.kind === "all" && !query.number ? "Nothing was rung." : "No receipt like that."}</li>}
        {rows?.map((r) => (
          <li key={r.id} className={r.status !== "DONE" ? "void" : ""}>
            <span className="reg-rno">#{r.number}</span>
            <span className="reg-rwhat">
              {r.lines.map((l) => `${l.refund ? "↩ " : ""}${l.qty !== 1 ? `${l.qty} × ` : ""}${l.description}`).join(", ")}
              <em>
                {query.date ? "" : `${r.date} · `}
                {timeOf(r.createdAt)} · {r.cashier} · {r.tenders.map((t) => t.kind).join(" + ") || "no tender"}
                {r.priceLevel ? ` · ${r.priceLevel} prices` : ""}
                {r.discount > 0 ? ` · ${fmt(toCents(r.discount))} off` : ""}
              </em>
            </span>
            <span className="reg-ramt">{fmt(toCents(r.total))}</span>
            <span className="reg-racts">
              <button className="reg-key" onClick={() => onPrint(r)}>
                Reprint
              </button>
              {r.status === "DONE" ? (
                <>
                  <button className="reg-key" onClick={() => onReturn(r)}>
                    Return
                  </button>
                  <button className="reg-key reg-warn" onClick={() => onVoid(r)}>
                    Void
                  </button>
                </>
              ) : (
                <span className="reg-voided">void</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {rows !== null && rows.length >= 200 && <p className="reg-fine">Showing the newest 200. Pick a day or a receipt number to narrow it.</p>}
    </Modal>
  );
}

/**
 * Something the scanner did not know: give it a name, a price and a
 * department, and it scans from now on. An owner's login or the manager
 * PIN — checked on the server; the box here is only where it is typed.
 */
function NewItem({
  code,
  departments,
  isOwner,
  startCents,
  onClose,
  onAdded,
}: {
  code: string;
  departments: Dept[];
  isOwner: boolean;
  startCents: number;
  onClose: () => void;
  onAdded: (i: Item) => void;
}) {
  const [name, setName] = useState("");
  // A price already typed on the till is very likely this item's.
  const [digits, setDigits] = useState(startCents > 0 ? String(startCents) : "");
  const [departmentId, setDepartmentId] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const cents = padCents(digits);
  // A paidout is not something a product is filed under.
  const sellable = departments.filter((d) => !d.negative);
  const ready = name.trim() !== "" && cents > 0 && departmentId !== "" && (isOwner || pin !== "");

  async function add() {
    setBusy(true);
    setWhy(null);
    const r = await api<{ item: Item }>("/api/register/items/new", send("POST", { code, description: name.trim(), priceCents: cents, departmentId, ...(isOwner ? {} : { pin }) }));
    setBusy(false);
    if (!r.ok) return setWhy(r.why);
    onAdded(r.body.item);
  }

  return (
    <Modal title="Add to the price book" onClose={onClose}>
      <p>
        Barcode <strong>{code}</strong>. Once it is added it scans at this price on every till.
      </p>
      <input className="reg-text" autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="What is it? As it should print on a receipt" aria-label="Item name" />
      <select className="reg-text" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Department">
        <option value="">Which department?</option>
        {sellable.map((d) => (
          <option key={d.id} value={d.id}>
            {d.code ? `${d.code} · ` : ""}
            {d.name}
          </option>
        ))}
      </select>
      <MoneyPad digits={digits} onDigits={setDigits} />
      {!isOwner && (
        <input className="reg-pin" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="Manager PIN" aria-label="Manager PIN" />
      )}
      {why && <p className="reg-bad">{why}</p>}
      <div className="reg-cardacts">
        <button className="reg-key reg-go" disabled={!ready || busy} onClick={() => void add()}>
          {busy ? "Adding…" : `Add at ${fmt(cents)} and ring it`}
        </button>
        <button className="reg-key" onClick={onClose}>
          Not now
        </button>
      </div>
      {!isOwner && <p className="reg-fine">Adding to the price book takes the manager PIN. Without it, close this and ring the item under its department.</p>}
    </Modal>
  );
}

/**
 * How this till is set up, and the tax it charges.
 *
 * The two switches are this device's own. The tax is the store's, shown
 * because "what tax is this thing charging" gets asked at the counter —
 * and changed in the back office, not here.
 */
function Till({
  till,
  onChange,
  rates,
  inclusive,
  isOwner,
  onClose,
}: {
  till: TillSettings;
  onChange: (t: TillSettings) => void;
  rates: Rates;
  inclusive: boolean;
  isOwner: boolean;
  onClose: () => void;
}) {
  const pct = (n: number) => `${Number(n.toFixed(3))}%`;
  return (
    <Modal title="This till" onClose={onClose}>
      <div className="reg-switches">
        <button className={`reg-key reg-switch${till.autoPrint ? " on" : ""}`} role="switch" aria-checked={till.autoPrint} onClick={() => onChange({ ...till, autoPrint: !till.autoPrint })}>
          <span>
            Print every receipt
            <em>{till.autoPrint ? "A receipt prints after each sale." : "A receipt prints only when Print receipt is pressed."}</em>
          </span>
          <b>{till.autoPrint ? "On" : "Off"}</b>
        </button>
        <button className={`reg-key reg-switch${!till.hidePad ? " on" : ""}`} role="switch" aria-checked={!till.hidePad} onClick={() => onChange({ ...till, hidePad: !till.hidePad })}>
          <span>
            Number pad on the screen
            <em>{till.hidePad ? "Off: type a price on the keyboard and press Enter, then tap its department." : "Prices are tapped on the screen."}</em>
          </span>
          <b>{till.hidePad ? "Off" : "On"}</b>
        </button>
      </div>
      <p className="reg-fine">These two are kept on this device only. Another till keeps its own.</p>

      <h3>Sales tax</h3>
      <table className="reg-table">
        <tbody>
          <tr>
            <td>Standard — most things</td>
            <td>{pct(rates.standard)}</td>
          </tr>
          <tr>
            <td>Grocery food</td>
            <td>{pct(rates.food)}</td>
          </tr>
          <tr>
            <td>Fuel, lottery and exempt departments</td>
            <td>none</td>
          </tr>
        </tbody>
      </table>
      <p className="reg-fine">
        {inclusive ? "Shelf prices here already include the tax; it is reported, not added." : "Tax is added at the till, worked out once per sale."}{" "}
        {isOwner ? "The rates, and what each department is taxed as, are set in the back office under Setup." : "The owner sets these in the back office."}
      </p>
    </Modal>
  );
}

function PrintedReceipt({ store, r }: { store: string; r: Receipt }) {
  return (
    <div className="reg-receipt" aria-hidden="true">
      <h3>{store}</h3>
      <p>
        Receipt {r.number} · {r.date} {r.at}
        <br />
        {r.cashier}
        {r.level && (
          <>
            <br />
            {r.level} prices
          </>
        )}
        {r.void && (
          <>
            <br />
            *** VOID ***
          </>
        )}
      </p>
      <table>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={i}>
              <td>
                {l.qty !== 1 ? `${l.qty} × ` : ""}
                {l.description}
                {l.dealCents > 0 ? ` (${l.dealName || "deal"} −${fmt(l.dealCents)})` : ""}
                {l.discountCents > 0 ? ` (${fmt(l.discountCents)} off)` : ""}
                {l.noTax ? " (no tax)" : ""}
              </td>
              <td>{fmt(l.cents)}</td>
            </tr>
          ))}
          <tr className="sum">
            <td>Subtotal</td>
            <td>{fmt(r.subtotalCents)}</td>
          </tr>
          {r.discountCents + r.dealCents > 0 && (
            <tr>
              <td>You saved</td>
              <td>{fmt(r.discountCents + r.dealCents)}</td>
            </tr>
          )}
          <tr>
            <td>Tax</td>
            <td>{fmt(r.taxCents)}</td>
          </tr>
          {r.lines.some((l) => l.noTax) && (
            <tr>
              <td>Tax exempt sale</td>
              <td />
            </tr>
          )}
          <tr className="sum">
            <td>Total</td>
            <td>{fmt(r.totalCents)}</td>
          </tr>
          {r.tenders.map((t, i) => (
            <tr key={i}>
              <td>{TENDER_LABEL[t.kind] ?? t.kind}</td>
              <td>{fmt(t.cents)}</td>
            </tr>
          ))}
          {r.changeCents > 0 && (
            <tr>
              <td>Change</td>
              <td>{fmt(r.changeCents)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {/* A charge is a promise to pay: the slip says whose, what they owe
          now, and has somewhere to sign for it. */}
      {r.account && (
        <div className="reg-slipacct">
          <p>
            {fmt(r.account.chargedCents)} on {r.account.name}&apos;s account
          </p>
          <p>Now owes {fmt(r.account.owedCents)}</p>
          <p className="reg-slipsign">Signed</p>
        </div>
      )}
      {/* The customer keeps the card, so the slip says what is left on it. */}
      {r.gift && (
        <div className="reg-slipacct">
          <p>
            {fmt(r.gift.usedCents)} from gift card {r.gift.tail}
          </p>
          <p>{r.gift.leftCents > 0 ? `${fmt(r.gift.leftCents)} left on the card` : "Nothing left on the card"}</p>
        </div>
      )}
      {/* What the customer came away with: points earned, spent, and held. */}
      {r.loyalty && (
        <div className="reg-slipacct">
          <p>Loyalty {r.loyalty.tail}</p>
          {r.loyalty.spent > 0 && (
            <p>
              {fmt(r.loyalty.usedCents)} off for {r.loyalty.spent.toLocaleString("en-US")} points
            </p>
          )}
          {r.loyalty.earned > 0 && <p>Earned {r.loyalty.earned.toLocaleString("en-US")} points</p>}
          {r.loyalty.earned < 0 && <p>{(-r.loyalty.earned).toLocaleString("en-US")} points taken back</p>}
          <p>You have {r.loyalty.points.toLocaleString("en-US")} points</p>
        </div>
      )}
      <p>Thank you</p>
    </div>
  );
}

function PrintedShift({ store, r }: { store: string; r: ShiftReport }) {
  const row = (k: string, v: string, sum = false) => (
    <tr className={sum ? "sum" : undefined} key={k}>
      <td>{k}</td>
      <td>{v}</td>
    </tr>
  );
  return (
    <div className="reg-receipt" aria-hidden="true">
      <h3>{store}</h3>
      <p>
        Shift report · {r.shift.date}
        <br />
        {r.shift.cashier} · opened {timeOf(r.shift.openedAt)}
      </p>
      <table>
        <tbody>
          {row("Sales", String(r.sales))}
          {row("Rang", fmt(r.totalCents), true)}
          {row("Tax", fmt(r.taxCents))}
          {row("Discounts", fmt(r.discountCents))}
          {row("Deals", fmt(r.dealCents))}
          {row("Returns", `${r.refunds} · ${fmt(r.refundCents)}`)}
          {row("No tax", `${r.noTaxSales} · ${fmt(r.noTaxCents)}`)}
          {row("Voids", `${r.voids} · ${fmt(r.voidCents)}`)}
          {row("No sales", String(r.noSales))}
          {r.departments.map((d) => row(`${d.code ? d.code + " " : ""}${d.name}`, fmt(d.cents)))}
          {row("Cash", fmt(r.tenders.cash), true)}
          {row("Card", fmt(r.tenders.card))}
          {row("EBT", fmt(r.tenders.ebt))}
          {row("Check", fmt(r.tenders.check))}
          {(r.tenders.account ?? 0) !== 0 && row("On account", fmt(r.tenders.account))}
          {(r.onAccount?.cash ?? 0) > 0 && row("Paid on accounts, cash", fmt(r.onAccount?.cash ?? 0))}
          {(r.onAccount?.card ?? 0) > 0 && row("Paid on accounts, card", fmt(r.onAccount?.card ?? 0))}
          {(r.onAccount?.check ?? 0) > 0 && row("Paid on accounts, check", fmt(r.onAccount?.check ?? 0))}
          {(r.tenders.gift ?? 0) !== 0 && row("Gift cards spent", fmt(r.tenders.gift))}
          {(r.tenders.points ?? 0) !== 0 && row("Paid with points", fmt(r.tenders.points ?? 0))}
          {(r.giftLoads?.cash ?? 0) > 0 && row("Gift cards sold, cash", fmt(r.giftLoads?.cash ?? 0))}
          {(r.giftLoads?.card ?? 0) > 0 && row("Gift cards sold, card", fmt(r.giftLoads?.card ?? 0))}
          {(r.giftLoads?.check ?? 0) > 0 && row("Gift cards sold, check", fmt(r.giftLoads?.check ?? 0))}
          {row("Opening cash", fmt(r.shift.openingCents), true)}
          {row("Paid in", fmt(r.payInCents))}
          {row("Paid out", `-${fmt(r.payOutCents)}`)}
          {row("Dropped", `-${fmt(r.dropCents)}`)}
          {row("Should be in drawer", fmt(r.expectedCents), true)}
          {r.countedCents !== undefined && row("Counted", fmt(r.countedCents))}
          {r.overShortCents !== undefined && row(r.overShortCents === 0 ? "Balanced" : r.overShortCents > 0 ? "Over" : "Short", fmt(Math.abs(r.overShortCents)), true)}
        </tbody>
      </table>
    </div>
  );
}
