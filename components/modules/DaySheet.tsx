"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { money } from "@/lib/lottery/logic";
import { createAutosaver } from "@/lib/autosave";
import { useFlushOnLeave } from "@/lib/useFlushOnLeave";
import {
  BILLS,
  COINS,
  billTotal,
  checkDrawerNow,
  isCheckDrawerField,
  coinTotal,
  daySheetTotals,
  expenseCashFor,
  expensePayoutLine,
  purchaseCashFor,
  purchasePayoutLine,
  ownTaxLine,
  taxSetupFor,
  fuelPricePerGallon,
  fuelSaleTotal,
  type DaySheetSection,
  classTax,
  type FuelSale,
  type SheetTax,
  lotteryCountedHere,
} from "@/lib/modules/daySheet";
import { FUEL_GRADES, gradeName } from "@/lib/modules/fuel";
import { type TaxClass } from "@/lib/tax/rates";

// Closing out a day.
//
// The shape follows the job rather than the database: what came in on the
// left, where it went on the right, and the difference between the two
// stated once, large, at the top. That difference is the only figure anyone
// argues about at close, so it is the first thing on screen rather than
// something to be worked out from a grid.
//
// Every line is a row, not markup. One store's close-out lists Fountain
// Coffee and Kratom; another lists Car Wash and Propane; the money lines are
// named after whichever loyalty scheme and card processor that shop happens
// to use. A sheet with those baked in fits exactly one store.

type Section = DaySheetSection;

interface Line {
  id: string;
  section: Section;
  name: string;
  taxable: boolean;
  taxClass: TaxClass;
  departmentId: string | null;
  /** The register's own number for this department, off the printout. */
  code: string;
  /** False where this app already counts the money somewhere else. */
  counts: boolean;
  negative: boolean;
  sortOrder: number;
  active: boolean;
}

interface Sheet {
  totalizerBegin: number;
  totalizerEnd: number;
  voids: number;
  customerCount: number;
  openingMoney: number;
  closingMoney: number;
  notes: string;
  checksIn: number;
  checksBanked: number;
  checkCommission: number;
  checkOpeningOverride: number | null;
  lotteryOverride: number | null;
  salesTaxOverride: number | null;
  /* The register's own audit counters, off the terminal report. In neither
     column: a void is a sale that did not happen and a no-sale is a drawer
     that opened, so counting either would put every day out by its own
     audit trail. */
  noSaleCount: number;
  errorCount: number;
  errorAmount: number;
  voidCount: number;
  safeDropCount: number;
  safeDropAmount: number;
  registerCash: number;
  reportNumber: string;
  [denomination: string]: number | string | null;
}

const BLANK: Sheet = {
  totalizerBegin: 0,
  totalizerEnd: 0,
  voids: 0,
  customerCount: 0,
  openingMoney: 0,
  closingMoney: 0,
  notes: "",
  checksIn: 0,
  checksBanked: 0,
  checkCommission: 0,
  checkOpeningOverride: null,
  lotteryOverride: null,
  salesTaxOverride: null,
  noSaleCount: 0,
  errorCount: 0,
  errorAmount: 0,
  voidCount: 0,
  safeDropCount: 0,
  safeDropAmount: 0,
  registerCash: 0,
  reportNumber: "",
  ...Object.fromEntries([...BILLS, ...COINS].map(([k]) => [k, 0])),
};

/** How this store's tax is worked out, which the server resolves. */
interface TaxRules {
  rates: { standard: number; food: number };
  inclusive: boolean;
  configured: boolean;
  /** The state the rate was taken from, where the store never picked one. */
  assumedState?: string | null;
}
const NO_TAX: TaxRules = { rates: { standard: 0, food: 0 }, inclusive: false, configured: false };

interface Checks {
  opening: number;
  checksIn: number;
  checksBanked: number;
  commission: number;
  remaining: number;
  carried: boolean;
  impossible: boolean;
}

interface Lottery {
  instant: number;
  online: number;
  total: number;
}

const CAME_IN: { id: Section; label: string; blurb: string }[] = [
  { id: "SALES", label: "Sales", blurb: "What the register rang up" },
  { id: "OTHER_INCOME", label: "Other income", blurb: "Anything that came in outside the till" },
];
const WENT_OUT: { id: Section; label: string; blurb: string }[] = [
  { id: "MONEY_IN", label: "Accounted for", blurb: "Where the takings ended up" },
  { id: "PAYOUT", label: "Paid out", blurb: "Cash that left the drawer" },
];

export function DaySheet({
  date,
  onToast,
  onSetup,
}: {
  date: string;
  onToast: (msg: string) => void;
  /** Opens Setup › Departments, the one place the sheet itself is changed. */
  onSetup?: () => void;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [sheet, setSheet] = useState<Sheet>(BLANK);
  const [loadedChecks, setChecks] = useState<Checks>({ opening: 0, checksIn: 0, checksBanked: 0, commission: 0, remaining: 0, carried: false, impossible: false });
  // The check drawer as last read on its own, and the day it was read for.
  const [reread, setReread] = useState<{ date: string; checks: Checks } | null>(null);
  const checksAsked = useRef(0);
  const checks = checkDrawerNow(date, loadedChecks, reread);
  const [lottery, setLottery] = useState<Lottery>({ instant: 0, online: 0, total: 0 });
  /** What Purchases says went to vendors in cash on this day. */
  const [cashBought, setCashBought] = useState(0);
  const [cashSpent, setCashSpent] = useState(0);
  // Which date the figures on screen belong to. Loading is derived from it
  // rather than held separately, so there is no state to set while the
  // effect below is still running.
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  /* Why a day would not open, and which day. This used to be dropped, which
     left "Loading…" on the screen for ever: a store could not tell a slow
     connection from a fault, and nor could whoever they rang. */
  const [failed, setFailed] = useState<{ date: string; why: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  /* Which optional parts of the sheet this store wants. Read from the store
     rather than held per person: whether a shop counts its safe every
     night is how that shop works, not a preference of whoever is on. */
  const [extras, setExtras] = useState<string[]>([]);
  const [taxRules, setTaxRules] = useState<TaxRules>(NO_TAX);

  const loading = loadedDate !== date;

  /* -------------------------------------------------------
     What the boxes currently say, as typed.

     `amounts` is what the server has; this is what is in front of the
     person right now. The page totals off this, so the figures move while
     they type rather than when they leave the box — which is the whole
     feel of a sheet that calculates.

     Held as strings on purpose: turning every keystroke into a number
     means "17." becomes 17 and the decimal point can never be typed.
  ------------------------------------------------------- */
  const [typed, setTyped] = useState<Record<string, string>>({});

  // What the pumps took, by grade. Same typed-then-saved split as the lines.
  const [fuel, setFuel] = useState<Record<string, FuelSale>>({});
  const [fuelTyped, setFuelTyped] = useState<Record<string, string>>({});

  // Used to put the screen back in step after a save is refused. The effect
  // below owns the normal path.
  const load = useCallback(
    async (d: string) => {
      try {
        const res = await fetch(`/api/daysheet?date=${encodeURIComponent(d)}`);
        if (!res.ok) throw new Error();
        const body = await res.json();
        setLines(body.lines ?? []);
        setExtras(body.extras ?? []);
        setTaxRules(body.tax ?? NO_TAX);
        setAmounts(body.amounts ?? {});
        setTyped({});
        setFuelTyped({});
        setFuel(
          Object.fromEntries(
            (body.fuel ?? []).map((f: FuelSale) => [f.grade, { grade: f.grade, gallons: f.gallons, amount: f.amount }])
          )
        );
        setSheet({ ...BLANK, ...(body.sheet ?? {}) });
        setChecks(body.checks ?? { opening: 0, checksIn: 0, checksBanked: 0, commission: 0, remaining: 0, carried: false, impossible: false });
        setReread(null);
        setLottery(body.lottery ?? { instant: 0, online: 0, total: 0 });
        setCashBought(Number(body.purchaseCash) || 0);
        setCashSpent(Number(body.expenseCash) || 0);
        setLoadedDate(d);
      } catch {
        onToast("Couldn't load that day");
      }
    },
    [onToast]
  );

  /* After a check-drawer box changes, only the check drawer is read again:
     what it opens on and what is left in it are worked out by the server.
     This used to re-read the whole day, which threw away whatever was
     half-typed in another box at that moment. Somebody who left a check box
     and went straight on to Cash had the figure they were typing put back
     to the stored one under their fingers, and the rest of their keystrokes
     landed on the end of it: 183.64 went in and 183.6464 was saved. */
  const rereadChecks = useCallback(async (d: string) => {
    const mine = ++checksAsked.current;
    const res = await fetch(`/api/daysheet?date=${encodeURIComponent(d)}`).catch(() => null);
    const body = res?.ok ? await res.json().catch(() => null) : null;
    // A slow answer must not land on top of a later one, or on another day.
    if (body?.checks && mine === checksAsked.current) setReread({ date: d, checks: body.checks });
  }, []);

  // Fetched in the effect and applied in the promise's callback rather than
  // in the effect body — the state lands when the server answers, not while
  // React is still rendering. Aborted on a date change, so flicking through
  // days can't let a slow answer overwrite a fast one.
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/daysheet?date=${encodeURIComponent(date)}`, { signal: ac.signal })
      .then(async (res) => {
        if (res.ok) return res.json();
        const said = (await res.json().catch(() => null))?.error;
        if (!ac.signal.aborted) setFailed({ date, why: said ?? "Something went wrong opening this day." });
        return null;
      })
      .then((body) => {
        if (!body || ac.signal.aborted) return;
        setFailed(null);
        setLines(body.lines ?? []);
        setExtras(body.extras ?? []);
        setTaxRules(body.tax ?? NO_TAX);
        setAmounts(body.amounts ?? {});
        setTyped({});
        setFuelTyped({});
        setFuel(
          Object.fromEntries(
            (body.fuel ?? []).map((f: FuelSale) => [f.grade, { grade: f.grade, gallons: f.gallons, amount: f.amount }])
          )
        );
        setSheet({ ...BLANK, ...(body.sheet ?? {}) });
        setChecks(body.checks ?? { opening: 0, checksIn: 0, checksBanked: 0, commission: 0, remaining: 0, carried: false, impossible: false });
        checksAsked.current++;
        setReread(null);
        setLottery(body.lottery ?? { instant: 0, online: 0, total: 0 });
        setCashBought(Number(body.purchaseCash) || 0);
        setCashSpent(Number(body.expenseCash) || 0);
        setLoadedDate(date);
        // First time this store has opened a close-out. Asking for the
        // starting set is a write, so it is a POST — the GET that just
        // answered deliberately creates nothing.
        if (body.needsSetup) {
          fetch("/api/daysheet", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ date, initialise: true }),
            signal: ac.signal,
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((made) => made && setLines(made.lines ?? []))
            .catch(() => {
              /* aborted, or offline */
            });
        }
      })
      .catch(() => {
        // Aborted means another day was picked, and that one will answer.
        if (!ac.signal.aborted) setFailed({ date, why: "No connection, so this day can't be opened yet." });
      });
    return () => ac.abort();
  }, [date, attempt]);

  /* A figure that finds no connection is held and sent again, rather than
     sitting on the screen looking saved. One that is refused says why and
     the sheet goes back to what is really stored. */
  const [saver] = useState(() => {
    // Said once, not every few seconds for as long as the line is down.
    let told = false;
    return createAutosaver<Record<string, unknown>>({
      send: async ([[, body]]) => {
        const res = await fetch("/api/daysheet", {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }).catch(() => null);
        if (!res || res.status >= 500) {
          if (!told) onToast("No connection. Your figures are kept and will save when it comes back. Leave this page open.");
          told = true;
          return "retry";
        }
        told = false;
        if (res.ok) return "ok";
        const why = (await res.json().catch(() => ({})))?.error ?? "That figure didn't save";
        onToast(why);
        void load(String(body.date));
        return { refused: why };
      },
    });
  });
  useFlushOnLeave([saver]);

  /** True once the server has it. */
  async function store(what: string, body: Record<string, unknown>): Promise<boolean> {
    const key = `${date}|${what}`;
    saver.set(key, { date, ...body });
    await saver.flush();
    return !(key in saver.state().held);
  }

  // Saved on blur rather than on every keystroke: these are figures read off
  // a printed report a digit at a time, and saving mid-number would store a
  // half-typed "17" as 1.
  async function saveAmount(lineId: string, raw: string) {
    const amount = Number(raw) || 0;
    // The typed layer has done its job once the figure is settled.
    setTyped((t) => {
      const next = { ...t };
      delete next[lineId];
      return next;
    });
    if (amounts[lineId] === amount) return;
    setAmounts((a) => ({ ...a, [lineId]: amount }));
    await store(`line:${lineId}`, { lineId, amount });
  }

  async function saveFuel(grade: string) {
    const g = Number(fuelTyped[`${grade}-g`] ?? fuel[grade]?.gallons ?? 0) || 0;
    const a = Number(fuelTyped[`${grade}-a`] ?? fuel[grade]?.amount ?? 0) || 0;
    setFuel((f) => ({ ...f, [grade]: { grade, gallons: g, amount: a } }));
    setFuelTyped((x) => {
      const next = { ...x };
      delete next[`${grade}-g`];
      delete next[`${grade}-a`];
      return next;
    });
    await store(`fuel:${grade}`, { fuelGrade: grade, gallons: g, amount: a });
  }

  async function saveField(field: keyof Sheet, value: number | string | null) {
    setSheet((s) => ({ ...s, [field]: value }));
    if (!(await store(String(field), { [field]: value }))) return;
    // The check drawer's remaining is what tomorrow opens on, so a change to
    // today has to be re-read rather than guessed at on screen.
    if (isCheckDrawerField(String(field))) void rereadChecks(date);
  }

  const shown = useMemo(() => lines.filter((l) => l.active), [lines]);
  const elsewhere = useMemo(() => shown.filter((l) => l.section === "SALES" && !l.counts), [shown]);

  // Saved figures, overlaid with whatever is being typed right now.
  // Gallons and price as they stand in the boxes right now.
  const liveFuel = useMemo(() => {
    const out: FuelSale[] = [];
    for (const [grade] of FUEL_GRADES) {
      const saved = fuel[grade];
      const g = fuelTyped[`${grade}-g`] ?? (saved?.gallons ? String(saved.gallons) : "");
      const a = fuelTyped[`${grade}-a`] ?? (saved?.amount ? String(saved.amount) : "");
      if (!g && !a) continue;
      out.push({ grade, gallons: Number(g) || 0, amount: Number(a) || 0 });
    }
    return out;
  }, [fuel, fuelTyped]);

  const live = useMemo(() => {
    const out: Record<string, number> = { ...amounts };
    for (const [id, raw] of Object.entries(typed)) out[id] = Number(raw) || 0;
    return out;
  }, [amounts, typed]);
  // Summed by the same helper Monthly, Report and Tax read, so what the
  // closing manager sees and what the month reports cannot drift apart.
  // Typed wins. The Lottery screen is the right answer when it has been
  // done and the data is to hand; it is not the right answer at a counter
  // with no wifi, and a close-out that cannot be finished because one
  // figure will not load gets done on paper instead.
  const lotteryTyped = sheet.lotteryOverride !== null && sheet.lotteryOverride !== undefined;
  const lotteryUsed = lotteryTyped ? Number(sheet.lotteryOverride) : lottery.total;
  // False at a store that keeps its lottery money in a drawer of its own.
  const lotteryHere = lotteryCountedHere(extras);

  // A sheet that types its tax on a line of its own is not taxed a second
  // time unless the store asks for it.
  const ownLine = useMemo(() => ownTaxLine(shown), [shown]);
  const typedTax = sheet.salesTaxOverride;
  // The sheet's own line for cash paid to vendors, where it has one: the
  // purchases stand in it, and a figure typed there is the one that counts.
  const payoutLine = useMemo(() => purchasePayoutLine(shown)?.id, [shown]);
  const expenseLine = useMemo(() => expensePayoutLine(shown)?.id, [shown]);
  const t = useMemo(
    () =>
      daySheetTotals(shown, live, {
        lottery: lotteryUsed,
        lotteryElsewhere: !lotteryHere,
        fuel: fuelSaleTotal(liveFuel),
        salesTax: taxSetupFor(extras, date, taxRules.rates, taxRules.inclusive, typedTax, Boolean(ownLine)),
        purchaseCash: purchaseCashFor(extras, date, cashBought, payoutLine),
        expenseCash: expenseCashFor(extras, date, cashSpent, expenseLine),
      }),
    [shown, live, lotteryUsed, lotteryHere, liveFuel, extras, date, taxRules, typedTax, ownLine, cashBought, payoutLine, cashSpent, expenseLine]
  );
  const sumOf = useCallback((section: Section) => t.bySection[section], [t]);

  const totalIn = t.cameIn;
  const totalOut = t.wentOut;
  const diff = t.gap;
  const balanced = t.balanced;
  const state = balanced ? "balanced" : diff > 0 ? "over" : "short";

  const filled = t.filled;
  const ringUp = sheet.totalizerEnd - sheet.totalizerBegin;

  /* What the register says it holds, against what this sheet says came in
     as cash. Only where both are there to compare: a store that has not
     typed one of them is not out by the other, and a row reading "$500
     short" because nobody keyed the register figure would be read as a
     real discrepancy. The cash line is found by name because it is the
     store's own line and every store calls it cash. */
  const cashLine = shown.find((l) => l.section === "MONEY_IN" && /\bcash\b/i.test(l.name));
  const countedCash = cashLine ? live[cashLine.id] || 0 : 0;
  const cashGap =
    sheet.registerCash > 0 && cashLine && countedCash > 0
      ? Math.round((countedCash - sheet.registerCash) * 100) / 100
      : null;

  /* The audit strip only draws itself once there is something on it. A
     store that never keys its register counters should not have five empty
     boxes across the top of its close-out; the complaint about this screen
     has always been that it is crowded. */
  const audit: { k: string; n?: number; v?: number }[] = [
    { k: "No sale", n: sheet.noSaleCount },
    { k: "Errors", n: sheet.errorCount, v: sheet.errorAmount },
    { k: "Voids", n: sheet.voidCount, v: sheet.voids },
    { k: "Safe drops", n: sheet.safeDropCount, v: sheet.safeDropAmount },
    { k: "Register cash", v: sheet.registerCash },
  ].filter((x) => (x.n ?? 0) !== 0 || (x.v ?? 0) !== 0);
  const bills = billTotal(sheet as Record<string, number>);
  const coins = coinTotal(sheet as Record<string, number>);

  if (loading && failed?.date === date) {
    return (
      <div className="empty-state load-failed" role="alert">
        <p>{failed.why}</p>
        <button
          className="btn btn-sm btn-gold"
          style={{ marginTop: 10 }}
          onClick={() => {
            setFailed(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  if (loading) return <div className="empty-state">Loading…</div>;

  return (
    <div className="cs" data-autosave="">
      {/* The answer, before anything that produces it. */}
      <div className={`cs-verdict ${state}`}>
        <div className="cs-gap">
          <span className="k">{balanced ? "Balanced" : state === "over" ? "Over" : "Short"}</span>
          <span className="v">{money(balanced ? 0 : Math.abs(diff))}</span>
          <span className="s">
            {balanced
              ? "Everything that came in is accounted for."
              : state === "over"
                ? "More is accounted for than the day took."
                : "The day took more than has been accounted for."}
          </span>
        </div>
        {/* The two totals used to be repeated here. Each half of the
            sheet now carries its own name and its own figure across the
            top of it, so saying them again three inches above was the
            same number printed twice — and the strip's version put the
            value between the two labels, where which one it belonged to
            was a guess. */}
        {/* The progress and the way into editing live on the same strip as
            the verdict rather than on a second one under it. Two full-width
            bars above the figures cost a third of the screen between them
            and neither was worth that much of it. */}
        <div className="cs-bar">
          <span className="cs-progress">
            {filled} of {shown.length} entered
          </span>
          {/* The way out to where the sheet is changed. There is no editing
              on this screen: it is where a day is keyed, and a rename and a
              remove one tap from the figures was a day keyed into the wrong
              box waiting to happen. */}
          {onSetup && (
            <button className="btn btn-sm btn-ghost" title="Departments, lines and how the day is worked out" onClick={onSetup}>
              Set up departments
            </button>
          )}
        </div>
      </div>

      {/* The register's audit counters, read off the terminal report.

          Above the two columns because they belong to neither: a void is a
          sale that did not happen and a no-sale is a drawer that opened.
          They are up here because an owner reads them first — thirty-three
          errors worth $663 in one day is the figure that says somebody is
          ringing sales and voiding them. Typed in the Register card below,
          and this is quiet until one of them has a figure on it. */}
      {audit.length > 0 && (
        <div className="cs-audit" title="Off the register's report. Recorded, not part of the day's balance.">
          {audit.map((a) => (
            <span className="cs-auditcell" key={a.k}>
              <em>{a.k}</em>
              {a.n !== undefined && a.n !== 0 && <b>{a.n}</b>}
              {a.v !== undefined && a.v !== 0 && <i>{money(a.v)}</i>}
            </span>
          ))}
          {sheet.reportNumber && (
            <span className="cs-auditcell cs-auditno">
              <em>Report</em>
              <b>{sheet.reportNumber}</b>
            </span>
          )}
        </div>
      )}

      {/* Left is what the day produced, right is what can be shown for it.
          Reading across the two is the reconciliation. */}
      <div className="cs-flow">
        <section className="cs-col cs-in">
          <h2 className="cs-colhead">
            Total in <span>{money(totalIn)}</span>
          </h2>
          {CAME_IN.map((sec) => (
            <Group
              key={sec.id}
              sec={sec}
              lines={shown.filter((l) => l.section === sec.id && l.counts)}
              total={sumOf(sec.id)}
              amounts={amounts}
              typed={typed}
              onType={(id, v) => setTyped((x) => ({ ...x, [id]: v }))}
              onSave={saveAmount}
            />
          ))}

          {/* The departments the register prints that this app counts from
              somewhere else: fuel off the pump report, lottery off the
              Lottery screen. A store keying its terminal report down the
              page types them here too, and they are shown and reported —
              they are simply not added to Total in a second time, which is
              what Elistars means by a department that does not balance the
              day. */}
          {elsewhere.length > 0 && (
            <div
              className="cs-group cs-elsewhere"
              title="Typed off the register, counted on their own screens — not added to Total in"
            >
              <div className="cs-grouphead">
                <span className="t">Counted elsewhere</span>
                <span className="cs-flagword">not added</span>
                <span className="a">{money(t.notCounted)}</span>
              </div>
              {elsewhere.map((l) => (
                <div className="field-row" key={l.id}>
                  <label>
                    <LineName line={l} />
                    {l.negative && <span className="hint">subtracts</span>}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    className="no-spin"
                    value={typed[l.id] ?? (amounts[l.id] ? String(amounts[l.id]) : "")}
                    placeholder="0.00"
                    onChange={(e) => setTyped((x) => ({ ...x, [l.id]: e.target.value }))}
                    onBlur={(e) => saveAmount(l.id, e.target.value)}
                  />
                </div>
              ))}
              <p className="footer-note">
                Kept for the record and the reports. The money is counted under Lottery and Fuel below.
              </p>
            </div>
          )}

          {t.tax && (
            <SalesTax
              key={`${date}-salesTax`}
              tax={t.tax}
              salesByClass={t.salesByClass}
              rules={taxRules}
              typed={typedTax}
              onSave={(v) => saveField("salesTaxOverride", v)}
              onLive={(v) => setSheet((x) => ({ ...x, salesTaxOverride: v }))}
            />
          )}

          {/* Not typed. The store counted these tickets on the Lottery screen
              already, and asking for the same figure twice is asking for the
              two to disagree. It sits on this side because the cash is in
              this drawer — left out, every day with lottery on it read over
              by exactly the lottery total.

              Unless it is not in this drawer. A store with a lottery drawer
              of its own counts that money apart, and the tenders typed here
              never held it: there the figures stay on the sheet, dashed and
              marked, and Total in goes without them. Which kind of store
              this is gets said once, in Setup. */}
          <div
            className={`cs-group${lotteryHere ? "" : " cs-elsewhere"}`}
            title={
              !lotteryHere
                ? "Kept in its own drawer — shown here, not added to Total in"
                : lotteryTyped ? "Typed in — the Lottery screen is being ignored" : "Taken from the Lottery screen"
            }
          >
            <div className="cs-grouphead">
              <span className="t">Lottery</span>
              {/* The one blurb worth a line of its own: it says the figure
                  below is NOT the one the Lottery screen holds, which is
                  the difference between a reconciled day and a typed one. */}
              {lotteryTyped && <span className="cs-flagword">typed in</span>}
              {!lotteryHere && <span className="cs-flagword">not added</span>}
              <span className="a">{money(lotteryUsed)}</span>
            </div>
            <div className="field-row readonly">
              <label>Instant<span className="hint">net of prizes paid</span></label>
              <span className="row-value">{money(lottery.instant)}</span>
            </div>
            <div className="field-row readonly">
              <label>Online<span className="hint">net of prizes paid</span></label>
              <span className="row-value">{money(lottery.online)}</span>
            </div>
            {/* A box you can always type into, so the day totals whether or
                not the Lottery screen has been done or can be reached. */}
            <NumRow
              key={`${date}-lotteryOverride`}
              label="Or type the figure"
              value={lotteryTyped ? Number(sheet.lotteryOverride) : 0}
              onSave={(v) => saveField("lotteryOverride", v || null)}
              onLive={(v) => setSheet((x) => ({ ...x, lotteryOverride: v || null }))}
            />
            {lotteryTyped ? (
              <button
                className="btn btn-sm btn-ghost btn-block"
                onClick={() => saveField("lotteryOverride", null)}
              >
                Go back to the Lottery screen&apos;s figure
              </button>
            ) : (
              lottery.total === 0 && lotteryHere && (
                <p className="footer-note">Nothing from the Lottery screen yet — a typed figure still totals.</p>
              )
            )}
            {!lotteryHere && (
              <p className="footer-note">Kept in its own drawer. Shown for the record, not added to Total in.</p>
            )}
          </div>

          {/* Gallons and price off the pump report. The amount is arithmetic
              — gallons and price already determine it, and a third box is a
              third thing that can be keyed wrong on a sheet whose whole job
              is to reconcile. */}
          <div className="cs-group">
            <div className="cs-grouphead">
              <span className="t">Fuel</span>
              <span className="a">{money(fuelSaleTotal(liveFuel))}</span>
            </div>

            <div className="cs-fuelhead">
              <span />
              <span>Gallons</span>
              <span>Amount</span>
              <span>/gal</span>
            </div>
            {FUEL_GRADES.map(([grade]) => {
              const f = liveFuel.find((x) => x.grade === grade);
              return (
                <div className="field-row cs-fuel" key={grade}>
                  <label title={gradeName(grade)}>{grade}</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    inputMode="decimal"
                    className="no-spin"
                    value={fuelTyped[`${grade}-g`] ?? (fuel[grade]?.gallons ? String(fuel[grade].gallons) : "")}
                    placeholder="0"
                    onChange={(e) => setFuelTyped((x) => ({ ...x, [`${grade}-g`]: e.target.value }))}
                    onBlur={() => saveFuel(grade)}
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    className="no-spin"
                    value={fuelTyped[`${grade}-a`] ?? (fuel[grade]?.amount ? String(fuel[grade].amount) : "")}
                    placeholder="0.00"
                    onChange={(e) => setFuelTyped((x) => ({ ...x, [`${grade}-a`]: e.target.value }))}
                    onBlur={() => saveFuel(grade)}
                  />
                  {/* Derived. The printed per-gallon price is gallons and
                      dollars divided and rounded; keying it back the other
                      way loses cents. */}
                  <span className="cs-fuelamt">
                    {f && fuelPricePerGallon(f) !== null ? `$${fuelPricePerGallon(f)!.toFixed(3)}` : "\u2014"}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="cs-col cs-out">
          <h2 className="cs-colhead">
            Total out <span>{money(totalOut)}</span>
          </h2>
          {WENT_OUT.map((sec) => (
            <Group
              key={sec.id}
              sec={sec}
              lines={shown.filter((l) => l.section === sec.id)}
              total={sumOf(sec.id)}
              amounts={amounts}
              typed={typed}
              onType={(id, v) => setTyped((x) => ({ ...x, [id]: v }))}
              onSave={saveAmount}
              sourced={
                sec.id === "PAYOUT"
                  ? [
                      ...(t.purchaseCash ? [{ ...t.purchaseCash, from: "Purchases", lineId: payoutLine }] : []),
                      ...(t.expenseCash ? [{ ...t.expenseCash, from: "Expenses", lineId: expenseLine }] : []),
                    ]
                  : undefined
              }
            />
          ))}
        </section>
      </div>

      {/* What the store is holding, as opposed to what the day did. None of
          it touches the reconciliation above: a float is a level, not a
          flow, and adding a $2,000 safe to either column would put every
          single day out by $2,000. */}
      <div className="cs-extras">
        {/* Counting the safe and the coin tray denomination by denomination
            is something some stores do every night and most never do at
            all. For the ones that never do, these were twenty-two empty
            boxes sitting under the day's figures making the sheet look
            like far more work than it is. Off unless asked for, in Edit
            departments. */}
        {extras.includes("safe") && (
        <div className="card">
          <div className="card-head">
            <h3>Safe</h3>
            <span className="row-value">{money(bills)}</span>
          </div>
          <div className="card-body">

            {BILLS.map(([key, value]) => (
              <CountRow
                key={key}
                label={`$${value}`}
                count={Number(sheet[key]) || 0}
                value={value}
                onSave={(v: number) => saveField(key, v)}
              />
            ))}
          </div>
        </div>
        )}

        {extras.includes("change") && (
        <div className="card">
          <div className="card-head">
            <h3>Change</h3>
            <span className="row-value">{money(coins)}</span>
          </div>
          <div className="card-body">

            {COINS.map(([key, value]) => (
              <CountRow
                key={key}
                label={value >= 1 ? `$${value}` : `${Math.round(value * 100)}\u00A2`}
                count={Number(sheet[key]) || 0}
                value={value}
                onSave={(v: number) => saveField(key, v)}
              />
            ))}
            {extras.includes("safe") && (
              <div className="field-row readonly">
                <label>Safe and change together</label>
                <span className="row-value">{money(bills + coins)}</span>
              </div>
            )}
          </div>
        </div>
        )}

        <div className="card">
          <div className="card-head">
            <h3>Check drawer</h3>
            <span className="row-value">{money(checks.remaining)}</span>
          </div>
          <div className="card-body">
            <div className="field-row readonly">
              <label>
                Opening balance
                <span className="hint">{checks.carried ? "carried from yesterday" : "counted today"}</span>
              </label>
              <span className="row-value">{money(checks.opening)}</span>
            </div>
            {/* Two directions, because both happen. Cashing a check for a
                customer puts paper in the drawer; taking them to the bank
                takes paper out. With only one of them the balance could
                only ever fall, and on a real store it reached minus six
                thousand dollars. */}
            {/* The date in the key remounts every field when the day
                changes, which is what clears a half-typed figure from
                yesterday. The field name is in it because these are
                SIBLINGS: React matches children by key, and two siblings
                sharing one key let it reuse the wrong instance — on a row
                of money inputs, that is a figure landing in the wrong
                box. */}
            <NumRow
              key={`${date}-checksIn`}
              label="Cashed in today"
              value={sheet.checksIn}
              onSave={(v) => saveField("checksIn", v)} onLive={(v) => setSheet((x) => ({ ...x, checksIn: v }))}
            />
            <NumRow
              key={`${date}-checksBanked`}
              label="Taken to the bank"
              value={sheet.checksBanked}
              onSave={(v) => saveField("checksBanked", v)} onLive={(v) => setSheet((x) => ({ ...x, checksBanked: v }))}
            />
            <div className="field-row readonly">
              <label>
                In the drawer
                <span className="hint">tomorrow&apos;s opening</span>
              </label>
              <span className={`row-value${checks.impossible ? " negative" : ""}`}>{money(checks.remaining)}</span>
            </div>
            {checks.impossible && (
              <p className="footer-note cs-warn">
                A drawer can&apos;t hold less than no checks. More has been banked than was ever cashed in — check
                which box the figures went into.
              </p>
            )}
            <NumRow key={`${date}-checkCommission`} label="Fee earned" value={sheet.checkCommission} onSave={(v) => saveField("checkCommission", v)} onLive={(v) => setSheet((x) => ({ ...x, checkCommission: v }))} />
            <p className="footer-note">
              The fee is yours; the drawer holds the checks at face value.
            </p>
            <RecountRow
              carried={checks.carried}
              opening={checks.opening}
              onSet={(v) => saveField("checkOpeningOverride", v)}
            />
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Register</h3>
            <span className="row-value">{money(ringUp)}</span>
          </div>
          <div className="card-body">
            <NumRow key={`${date}-totalizerBegin`} label="Totalizer begin" value={sheet.totalizerBegin} onSave={(v) => saveField("totalizerBegin", v)} onLive={(v) => setSheet((x) => ({ ...x, totalizerBegin: v }))} />
            <NumRow key={`${date}-totalizerEnd`} label="Totalizer end" value={sheet.totalizerEnd} onSave={(v) => saveField("totalizerEnd", v)} onLive={(v) => setSheet((x) => ({ ...x, totalizerEnd: v }))} />
            <div className="field-row readonly">
              <label>
                Rang up<span className="hint">End less begin</span>
              </label>
              <input type="text" value={money(ringUp)} disabled />
            </div>
            <NumRow key={`${date}-customerCount`} label="Customers" value={sheet.customerCount} onSave={(v) => saveField("customerCount", v)} onLive={(v) => setSheet((x) => ({ ...x, customerCount: v }))} whole />

            {/* The register's audit counters, off the same printout the
                departments are keyed from.

                How many and how much, because one without the other says
                nothing: eleven voids is a busy night and eleven voids worth
                $113 is a busy night, while thirty-three errors worth $663 in
                a day is somebody ringing sales and voiding them. There was
                nowhere on the close-out to write that down.

                Recorded, never reconciled. A void is a sale that did not
                happen; adding it to either column would put every day out by
                its own audit trail. */}
            <PairRow
              key={`${date}-Voids`}
              label="Voids"
              count={sheet.voidCount}
              amount={sheet.voids}
              onCount={(v) => saveField("voidCount", v)}
              onAmount={(v) => saveField("voids", v)}
              onLive={(c, a) => setSheet((x) => ({ ...x, voidCount: c, voids: a }))}
            />
            <PairRow
              key={`${date}-Errors`}
              label="Errors"
              count={sheet.errorCount}
              amount={sheet.errorAmount}
              onCount={(v) => saveField("errorCount", v)}
              onAmount={(v) => saveField("errorAmount", v)}
              onLive={(c, a) => setSheet((x) => ({ ...x, errorCount: c, errorAmount: a }))}
            />
            <PairRow
              key={`${date}-Safe drops`}
              label="Safe drops"
              count={sheet.safeDropCount}
              amount={sheet.safeDropAmount}
              onCount={(v) => saveField("safeDropCount", v)}
              onAmount={(v) => saveField("safeDropAmount", v)}
              onLive={(c, a) => setSheet((x) => ({ ...x, safeDropCount: c, safeDropAmount: a }))}
            />
            <NumRow
              key={`${date}-noSaleCount`}
              label="No sales"
              value={sheet.noSaleCount}
              onSave={(v) => saveField("noSaleCount", v)}
              onLive={(v) => setSheet((x) => ({ ...x, noSaleCount: v }))}
              whole
            />
            {/* The register's declared cash, to read against what was
                counted. Shown beside the difference rather than wired into
                the balance: the drawer is counted on this sheet already, and
                a second cash figure in either column would double it. */}
            <NumRow
              key={`${date}-registerCash`}
              label="Register cash"
              value={sheet.registerCash}
              onSave={(v) => saveField("registerCash", v)}
              onLive={(v) => setSheet((x) => ({ ...x, registerCash: v }))}
            />
            {cashGap !== null && (
              <div className="field-row readonly">
                <label>
                  Against the drawer
                  <span className="hint">{cashGap === 0 ? "the counted cash agrees" : cashGap > 0 ? "more counted than the register says" : "less counted than the register says"}</span>
                </label>
                <span className={`row-value${cashGap === 0 ? "" : " negative"}`}>{money(Math.abs(cashGap))}</span>
              </div>
            )}
            <div className="field-row">
              <label>
                Report no.<span className="hint">off the printout</span>
              </label>
              <input
                type="text"
                maxLength={24}
                key={`${date}-reportNumber`}
                defaultValue={sheet.reportNumber}
                placeholder="54"
                onBlur={(e) => saveField("reportNumber", e.target.value.trim())}
              />
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Drawer</h3>
            <span className="row-value">{money(sheet.closingMoney - sheet.openingMoney)}</span>
          </div>
          <div className="card-body">
            <NumRow key={`${date}-openingMoney`} label="Opening money" value={sheet.openingMoney} onSave={(v) => saveField("openingMoney", v)} onLive={(v) => setSheet((x) => ({ ...x, openingMoney: v }))} />
            <NumRow key={`${date}-closingMoney`} label="Closing money" value={sheet.closingMoney} onSave={(v) => saveField("closingMoney", v)} onLive={(v) => setSheet((x) => ({ ...x, closingMoney: v }))} />
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Notes</h3>
          </div>
          <div className="card-body">
            <textarea
              className="cs-notes"
              defaultValue={sheet.notes}
              placeholder="Anything about today worth remembering"
              key={`notes-${date}`}
              onBlur={(e) => saveField("notes", e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Three sentences became one. The rest was true and nobody needed
          telling twice — saving in particular, which people stop wondering
          about the first time they leave a box and the figure stays. */}
      <p className="footer-note">
        Nothing needs saving. Departments, their tax classes and the other lines are changed in <strong>Setup › Departments</strong>.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------
   The tax on the day's sales.
--------------------------------------------------------- */
// The cash and cards on the other side include the sales tax, and department
// sales do not. This is what goes between them. Worked out rather than asked
// for, with a box for the register's own figure because a register rounds on
// every sale and this rounds once.
function SalesTax({
  tax,
  salesByClass,
  rules,
  typed,
  onSave,
  onLive,
}: {
  tax: SheetTax;
  salesByClass: Record<TaxClass, number>;
  rules: TaxRules;
  typed: number | null;
  onSave: (v: number | null) => void;
  onLive: (v: number | null) => void;
}) {
  // Going back to the worked-out figure has to empty the box as well.
  const [cleared, setCleared] = useState(0);
  return (
    <div className="cs-group cs-salestax" title="What the register charged on top of the sales above">
      <div className="cs-grouphead">
        <span className="t">Sales tax</span>
        {tax?.typed && <span className="cs-flagword">typed in</span>}
        <span className="a">{tax ? money(tax.used) : "Not counted"}</span>
      </div>

      {tax && (
        <>
          {(["STANDARD", "FOOD"] as const)
            .filter((c) => c === "STANDARD" || salesByClass[c] !== 0)
            .map((c) => {
              const rate = c === "STANDARD" ? rules.rates.standard : rules.rates.food;
              return (
                <div className="field-row readonly" key={c}>
                  <label>
                    {c === "STANDARD" ? "Taxed sales" : "Groceries"}
                    <span className="hint">{`${rate}% ${rules.inclusive ? "inside" : "on"} ${money(salesByClass[c])}`}</span>
                  </label>
                  <span className="row-value">{money(classTax(salesByClass[c], c, rules.rates, rules.inclusive).tax)}</span>
                </div>
              );
            })}
          <NumRow
            key={`typed-${cleared}`}
            label="Or type the register's figure"
            value={typed ?? 0}
            onSave={(v) => onSave(v || null)}
            onLive={(v) => onLive(v || null)}
          />
          {tax.typed && (
            <button
              className="btn btn-sm btn-ghost btn-block"
              onClick={() => {
                setCleared((n) => n + 1);
                onSave(null);
              }}
            >
              Go back to the worked-out figure
            </button>
          )}
          {!rules.configured && (
            <p className="footer-note cs-warn">
              No tax rate set for this store. Pick its state under Tax › Rates &amp; setup.
            </p>
          )}
          {rules.assumedState && (
            <p className="footer-note">
              Worked out at {rules.assumedState}&apos;s rate, because no tax state has been picked for this store. Check it,
              and add any county rate, under Tax › Rates &amp; setup.
            </p>
          )}
          {rules.inclusive && (
            <p className="footer-note">Already inside the sales above, so it isn&apos;t added to Total in again.</p>
          )}
        </>
      )}
    </div>
  );
}

function Group({
  sec,
  lines,
  total,
  amounts,
  typed,
  onType,
  onSave,
  sourced,
}: {
  sec: { id: Section; label: string; blurb: string };
  lines: Line[];
  total: number;
  amounts: Record<string, number>;
  typed: Record<string, string>;
  onType: (lineId: string, raw: string) => void;
  onSave: (lineId: string, raw: string) => void;
  /** Purchases and expenses paid in cash today, and the line each stands in. */
  sourced?: { from: string; amount: number; added: number; typed: boolean; lineId?: string }[];
}) {
  // Usually one to a line; both, where a store keeps one line for the two.
  const standingIn = (l: Line) => (sourced ?? []).filter((x) => x.lineId === l.id && x.amount > 0);
  const said = (x: { from: string; amount: number; typed: boolean }) =>
    x.typed ? `Typed in. ${x.from} has ${money(x.amount)} paid in cash` : `From ${x.from}, paid in cash`;
  return (
    <div className="cs-group" title={sec.blurb}>
      <div className="cs-grouphead">
        <span className="t">{sec.label}</span>
        <span className="a">{money(total)}</span>
      </div>

      {lines.length === 0 && <p className="footer-note">Nothing here yet.</p>}
      {lines.map((l) => (
        <div className="field-row" key={l.id}>
          <label>
            <LineName line={l} />
            {/* Only the exception is said. Most departments are taxed,
                and a hint on every row is a hint nobody reads. */}
            {sec.id === "SALES" && !l.taxable && <span className="hint">Not taxed</span>}
            {/* Said on the line, because the box beside it is empty and the
                group total is not: without it the total reads as a mistake. */}
            {standingIn(l).map((x) => (
              <span className="hint cs-bought" key={x.from}>
                {said(x)}
              </span>
            ))}
          </label>
          <input
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            className="no-spin"
            /* Controlled off the typed layer, so the totals above move
               with the keystroke. Saving still waits for blur — writing
               every keystroke would store a half-typed "17" as 1. */
            value={typed[l.id] ?? (amounts[l.id] ? String(amounts[l.id]) : "")}
            placeholder={standingIn(l).some((x) => !x.typed) ? standingIn(l).reduce((a, x) => a + x.added, 0).toFixed(2) : "0.00"}
            onChange={(e) => onType(l.id, e.target.value)}
            onBlur={(e) => onSave(l.id, e.target.value)}
          />
        </div>
      ))}
      {/* A sheet with no line of its own for it still paid the money out. */}
      {(sourced ?? [])
        .filter((x) => !x.lineId && x.amount > 0)
        .map((x) => (
          <div className="field-row readonly" key={x.from}>
            <label>
              {x.from} paid in cash<span className="hint cs-bought">From {x.from}</span>
            </label>
            <span className="row-value">{money(x.amount)}</span>
          </div>
        ))}
    </div>
  );
}

/**
 * A line's name with the register's number in front of it.
 *
 * The number is what the printout is sorted by and what somebody's finger
 * is on while they type, so it goes first and is set in figures rather than
 * being folded into the name — a name that reads "104 Tobacco" cannot be
 * renamed without retyping the number, and sorts as text.
 */
function LineName({ line }: { line: { name: string; code: string } }) {
  return (
    <>
      {line.code && <em className="cs-deptno">{line.code}</em>}
      {line.name}
    </>
  );
}

/**
 * A count and an amount on one row.
 *
 * The register reports both and neither means much alone: eleven voids is a
 * busy night, and eleven voids worth $113 is a busy night. Two rows would
 * have put the pair a line apart and invited one of them to be left out.
 */
function PairRow({
  label,
  count,
  amount,
  onCount,
  onAmount,
  onLive,
}: {
  label: string;
  count: number;
  amount: number;
  onCount: (v: number) => void;
  onAmount: (v: number) => void;
  onLive: (count: number, amount: number) => void;
}) {
  // The boxes own what is in them while they are typed into; the call site
  // re-mounts the row when the day changes, which is the only time either
  // should be reset from outside.
  const [c, setC] = useState(count ? String(count) : "");
  const [a, setA] = useState(amount ? String(amount) : "");

  return (
    <div className="field-row cs-pair">
      <label>{label}</label>
      <input
        type="number"
        step="1"
        min="0"
        inputMode="numeric"
        className="no-spin"
        value={c}
        placeholder="0"
        aria-label={`How many ${label.toLowerCase()}`}
        onChange={(e) => {
          setC(e.target.value);
          onLive(Math.round(Number(e.target.value) || 0), Number(a) || 0);
        }}
        onBlur={(e) => onCount(Math.round(Number(e.target.value) || 0))}
      />
      <input
        type="number"
        step="0.01"
        min="0"
        inputMode="decimal"
        className="no-spin"
        value={a}
        placeholder="0.00"
        aria-label={`${label} in money`}
        onChange={(e) => {
          setA(e.target.value);
          onLive(Math.round(Number(c) || 0), Number(e.target.value) || 0);
        }}
        onBlur={(e) => onAmount(Number(e.target.value) || 0)}
      />
    </div>
  );
}

function NumRow({
  label,
  value,
  onSave,
  onLive,
  whole,
}: {
  label: string;
  value: number;
  onSave: (v: number) => void;
  /** Fired on every keystroke, so readouts built on this figure — Rang up,
      the drawer movement — move with it instead of waiting for blur. */
  onLive?: (v: number) => void;
  whole?: boolean;
}) {
  // The box owns what is in it while it is being typed into. Re-seeding it
  // from the prop on every change would fight the person mid-number; the
  // call site re-mounts it when the day changes, which is the only time it
  // should be reset from outside.
  const [raw, setRaw] = useState(value ? String(value) : "");

  return (
    <div className="field-row">
      <label>{label}</label>
      <input
        type="number"
        step={whole ? "1" : "0.01"}
        min="0"
        inputMode={whole ? "numeric" : "decimal"}
        className="no-spin"
        value={raw}
        placeholder={whole ? "0" : "0.00"}
        onChange={(e) => {
          setRaw(e.target.value);
          onLive?.(whole ? Math.round(Number(e.target.value) || 0) : Number(e.target.value) || 0);
        }}
        onBlur={(e) => onSave(whole ? Math.round(Number(e.target.value) || 0) : Number(e.target.value) || 0)}
      />
    </div>
  );
}
/* ---------------------------------------------------------
   One denomination, counted.
--------------------------------------------------------- */
// The count is what gets typed and the value is arithmetic, shown beside it.
// A store that types a total has not counted, and a safe that is out by a
// twenty is exactly the thing this is meant to catch.
function CountRow({
  label,
  count,
  value,
  onSave,
}: {
  label: string;
  count: number;
  value: number;
  onSave: (v: number) => void;
}) {
  return (
    <div className="field-row cs-denom">
      <label>{label}</label>
      <input
        type="number"
        step="1"
        min="0"
        inputMode="numeric"
        className="no-spin"
        defaultValue={count || ""}
        placeholder="0"
        key={`${label}-${count}`}
        onBlur={(e) => onSave(Math.max(0, Math.round(Number(e.target.value) || 0)))}
      />
      <span className="cs-denomval">{count ? money(count * value) : ""}</span>
    </div>
  );
}

/* ---------------------------------------------------------
   Saying what is really in the check drawer.
--------------------------------------------------------- */
// The balance carries itself day to day, so this is only for the first day a
// store uses it, or the day somebody counts the drawer and finds it is not
// what the running total says. Clearing the figure puts the day back on the
// carried balance rather than pinning it to a number forever.
function RecountRow({
  carried,
  opening,
  onSet,
}: {
  carried: boolean;
  opening: number;
  onSet: (v: number | null) => void;
}) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="btn btn-sm btn-ghost btn-block" onClick={() => setOpen(true)} style={{ marginTop: 8 }}>
        {carried ? "Count the drawer" : "Change the counted balance"}
      </button>
    );
  }

  return (
    <>
      <div className="field-row">
        <label>
          Counted balance
          <span className="hint">what is actually in the drawer this morning</span>
        </label>
        <input
          type="number"
          step="0.01"
          min="0"
          inputMode="decimal"
          className="no-spin"
          defaultValue={carried ? "" : opening || ""}
          placeholder="0.00"
          autoFocus
          onBlur={(e) => {
            const raw = e.target.value.trim();
            onSet(raw === "" ? null : Number(raw) || 0);
            setOpen(false);
          }}
        />
      </div>
      {!carried && (
        <button className="btn btn-sm btn-ghost btn-block" onClick={() => { onSet(null); setOpen(false); }}>
          Go back to the carried balance
        </button>
      )}
    </>
  );
}
