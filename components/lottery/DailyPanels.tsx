"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLottery } from "./context";
import { NewBookFromScan, type PendingScan } from "./NewBookFromScan";
import { ManagerPinPrompt } from "./Modals";
import { EndBox } from "./EndBox";
import { useScannerCapture } from "./useScannerCapture";
import type { ScanResult } from "./CameraScanner";
import { WholeBookModal } from "./WholeBook";
import { ImportListModal } from "./ImportList";
import { resolveTicketScan } from "@/lib/lottery/scan/parse";
import { looksLikeRetailBarcode, profileForDigits } from "@/lib/lottery/scan/profiles";
import {
  activatedTodayCount,
  beginForDate,
  bookLabel,
  bySlot,
  counterBooks,
  soldOutBy,
  fmtDate,
  freeBooks,
  freeSalesTodayTotal,
  readingHistory,
  vendingBooks,
  whereLabel,
  endForDate,
  fullReturnTodayCount,
  fullReturnTodayValue,
  getReport,
  goneMark,
  goneOnDate,
  instantSalesTodayTotal,
  totalDollarsForBooks,
  moneyFromInput,
  lottoMoney,
  isFullReturn,
  reportAmountProblem,
  partialReturnTodayCount,
  partialReturnTodayValue,
  receivedTodayCount,
  receivedTodayValue,
  openingStockTodayValue,
  receivedIntoStockTodayValue,
  safeBooks,
  dollarsFor,
  soldFor,
  startFor,
  isWholeBook,
  readingOn,
  startsPriceBand,
  tierClass,
} from "@/lib/lottery/logic";
import type { LotteryBook } from "@/lib/lottery/types";

function FieldRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="field-row">
      <label>
        {label}
        {hint && <span className="hint">{hint}</span>}
      </label>
      {/* no-spin: the up/down arrows sit inside the box, crowd the number and
          are useless for a figure you read off a paper report.

          Cents are allowed. These boxes used to be whole-dollar, on the
          reasoning that the paper report prints whole dollars — but what
          they actually did was strip the decimal point and close the digits
          up, so 171.50 was stored as 17150. Refusing cents and multiplying
          by a hundred are not the same refusal. */}
      <input
        type="number"
        step="0.01"
        min="0"
        inputMode="decimal"
        className="no-spin"
        value={value}
        onChange={(e) => onChange(moneyFromInput(e.target.value) ?? 0)}
      />
    </div>
  );
}

/* ---------------------------------------------------------
   THE TAPE

   The online report is six figures copied off a printed terminal slip, and
   the only thing that matters about them is what they add up to. Six
   identical boxes stacked in a card is a data-entry form: it shows the
   figures and hides the sum, which is the one thing the person is there for.

   So it is drawn as an adding-machine tape instead. An operator in the
   gutter, the figure on the right, a rule where a total falls out. The
   fields are ruled lines rather than boxes, because this is a pad being
   filled in, not a form being submitted — and because a column of grey
   rounded rectangles is what every other back office in this trade looks
   like.
--------------------------------------------------------- */

/** One line of the tape. `op` is the operator shown in the gutter. */
function TapeLine({
  op,
  label,
  hint,
  value,
  onChange,
  readOnly,
  display,
}: {
  op?: "+" | "\u2212" | "=";
  label: string;
  hint?: string;
  value?: number;
  onChange?: (v: number) => void;
  readOnly?: boolean;
  display?: string;
}) {
  return (
    <div className={`tape-line${readOnly ? " ro" : ""}`}>
      <span className="tape-op" aria-hidden="true">
        {op ?? ""}
      </span>
      <span className="tape-label">
        {label}
        {hint && <span className="hint">{hint}</span>}
      </span>
      {readOnly ? (
        <span className="tape-val">{display}</span>
      ) : (
        /* no-spin: the up/down arrows sit inside the box, crowd the number
           and are useless for a figure read off a paper report.

           step=1 and a rounded onChange because lottery is a whole-dollar
           business. The paper report prints whole dollars, so cents here
           could only ever be a typo — and a stray "171.5" would quietly put
           cents into figures the rest of the module shows rounded, making
           the screen disagree with itself. */
        <input
          type="number"
          step="0.01"
          min="0"
          inputMode="decimal"
          className="no-spin tape-input"
          value={value ?? 0}
          onChange={(e) => onChange?.(moneyFromInput(e.target.value) ?? 0)}
        />
      )}
    </div>
  );
}

/** Where the tape totals. `lead` draws the heavier double rule above it. */
function TapeTotal({ label, value, lead }: { label: string; value: string; lead?: boolean }) {
  return (
    <div className={`tape-total${lead ? " lead" : ""}`}>
      <span className="tape-op" aria-hidden="true">
        =
      </span>
      <span className="tape-label">{label}</span>
      <span className="tape-val">{value}</span>
    </div>
  );
}

function ReadonlyRow({ label, hint, value }: { label: string; hint?: string; value: string }) {
  return (
    <div className="field-row readonly">
      <label>
        {label}
        {hint && <span className="hint">{hint}</span>}
      </label>
      <input type="text" value={value} disabled />
    </div>
  );
}

function Mismatch({ reported, actual, verb }: { reported: number | null; actual: number; verb: string }) {
  const hasReport = reported !== null && reported !== undefined;
  if (!hasReport || Number(reported) === actual) return null;
  return (
    <div className="mismatch-note show">
      Report says {reported}, but {actual} book{actual === 1 ? "" : "s"} {actual === 1 ? "was" : "were"} actually {verb} today.
    </div>
  );
}

/* One line of the comparison: what the report says, what the app counted.

   The two figures sit in matching columns so the eye runs across rather than
   holding one in mind while finding the other — and the row says plainly
   whether they agree instead of leaving that to be worked out. */
function CheckRow({
  label,
  value,
  onChange,
  reported,
  actual,
  verb,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  reported: number | null;
  actual: number;
  verb: string;
}) {
  const hasReport = reported !== null && reported !== undefined;
  const agrees = hasReport && Number(reported) === actual;
  const off = hasReport && Number(reported) !== actual;

  return (
    <>
      <div className={`check-row${off ? " off" : agrees ? " ok" : ""}`}>
        <span className="check-label">{label}</span>
        {/* A COUNT of books, not money: half a book is not a thing that can
            be received, so this one stays whole. */}
        <input
          type="number"
          step="1"
          min="0"
          inputMode="numeric"
          className="no-spin tape-input"
          value={value}
          onChange={(e) => onChange(Math.round(moneyFromInput(e.target.value) ?? 0))}
        />
        <span className="check-actual">
          {actual}
          {agrees && <i className="check-tick" aria-hidden="true" />}
          {off && <i className="check-flag" aria-hidden="true" />}
        </span>
      </div>
      {off && (
        <div className="check-note">
          The report says {reported}, but {actual} book{actual === 1 ? "" : "s"} {actual === 1 ? "was" : "were"}{" "}
          {verb} today.
        </div>
      )}
    </>
  );
}


/**
 * Where this panel sits, when the store has arranged them.
 *
 * `order` is a CSS order within the daily grid and `wide` asks for the roomy
 * column. Undefined means the store never arranged anything, and the grid's
 * own named areas decide — which is the layout this app shipped with and the
 * one every store that never opens Setup keeps.
 */
export interface Slot {
  order: number;
  wide: boolean;
}

export function slotProps(slot: Slot | undefined, active: boolean, id: string) {
  return {
    id,
    className: `panel${active ? " active" : ""}${slot?.wide ? " wide" : ""}`,
    style: slot ? { order: slot.order } : undefined,
  };
}

export function ReportPanel({ active, slot }: { active: boolean; slot?: Slot }) {
  const { data, selectedDate, actions, showToast } = useLottery();
  const rep = getReport(data, selectedDate);

  // Typed figures save themselves once the typing pauses; see editReport.
  // What is typed and not yet stored is shown over what is, and it is kept
  // per day, so changing the date mid-figure takes nothing with it.
  const { status, held, problem } = actions.reportState;
  const draft: Record<string, number | null | undefined> = Object.fromEntries(
    Object.entries(held)
      .filter(([k]) => k.startsWith(`${selectedDate}|`))
      .map(([k, v]) => [k.slice(selectedDate.length + 1), v])
  );

  const field = (key: keyof typeof rep): number =>
    draft[key] !== undefined ? Number(draft[key] ?? 0) : Number((rep[key] as number) ?? 0);
  // Every typed figure passes through here, so this is the one place a stray
  // barcode can be stopped. A scanner types into whatever field has focus:
  // scanning a ticket with the cursor in one of these boxes wrote a Begin of
  // 458,594,073,046,016 into a real store's report, and because Begin carries
  // forward it put that number on every following day until someone noticed.
  const set = (key: string, v: number | null) => {
    if (v !== null) {
      const bad = reportAmountProblem(v, "That figure");
      if (bad) {
        showToast(bad);
        return;
      }
    }
    actions.editReport(selectedDate, key, v);
  };
  const grossSales = field("grossSales");
  const cancels = field("cancels");
  const debits = field("debits");
  // Debits are card payments already inside Gross Sales, so they come out of
  // the online net once, here. Cash Balance reads this figure — it must never
  // subtract debits a second time.
  const onlineSales = grossSales - cancels - debits;
  const onlineNet = onlineSales - field("paysOnline") - field("couponCash") - field("discounts");
  const instantAuto = instantSalesTodayTotal(data, selectedDate);
  const freeAuto = freeSalesTodayTotal(data, selectedDate);
  const instantNet = instantAuto - field("paysInstant");
  const cashBalance = onlineNet + instantNet;

  // Shared cache: beginForDate's internal walk already computes every day up
  // to (selectedDate - 1), so handing endForDate the same cache lets it
  // reuse that work instead of re-walking the whole history a second time.
  const dateWalkCache = useMemo(() => new Map<string, number>(), [data]);
  const beginVal = beginForDate(data, selectedDate, dateWalkCache);
  const endVal = endForDate(data, selectedDate, dateWalkCache);
  const overrideRaw = draft.beginOverride !== undefined ? draft.beginOverride : rep.beginOverride;
  const overrideActive = overrideRaw !== null && overrideRaw !== undefined;

  const reported = (key: keyof typeof rep): number | null =>
    draft[key] !== undefined ? (draft[key] as number | null) : ((rep[key] as number | null) ?? null);

  return (
    <section {...slotProps(slot, active, "panel-report")} onBlur={() => void actions.flushReport()}>
      <h2 className="col-title">Report</h2>

      {/* The answer first, as the sum it actually is. A lone figure labelled
          "Cash Balance" is a number to be trusted; the same figure with its
          two halves beside it is a number that can be checked. */}
      <div className={`balance${cashBalance < 0 ? " negative" : ""}`}>
        <div className="balance-parts">
          <span className="part">
            <span className="k">Online</span>
            <span className="v">{lottoMoney(onlineNet)}</span>
          </span>
          <span className="sign" aria-hidden="true">+</span>
          <span className="part">
            <span className="k">Instant</span>
            <span className="v">{lottoMoney(instantNet)}</span>
          </span>
        </div>
        <div className="balance-sum">
          <span className="k">Cash balance</span>
          <span className="v">{lottoMoney(cashBalance)}</span>
        </div>
      </div>

      <div className="tape">
        <div className="tape-head">
          <h3>Online</h3>
          <span className="tape-from">off the terminal report</span>
        </div>
        <TapeLine label="Gross sales" value={grossSales} onChange={(v) => set("grossSales", v)} />
        <TapeLine op="−" label="Cancels" value={cancels} onChange={(v) => set("cancels", v)} />
        <TapeLine
          op="−"
          label="Debits"
          hint="Card payments already inside gross sales"
          value={debits}
          onChange={(v) => set("debits", v)}
        />
        <TapeTotal label="Sold over the counter" value={lottoMoney(onlineSales)} />
        <TapeLine op="−" label="Pays / cashes" value={field("paysOnline")} onChange={(v) => set("paysOnline", v)} />
        <TapeLine op="−" label="Coupon cash" value={field("couponCash")} onChange={(v) => set("couponCash", v)} />
        <TapeLine op="−" label="Discounts" value={field("discounts")} onChange={(v) => set("discounts", v)} />
        <TapeTotal label="Online, net" value={lottoMoney(onlineNet)} lead />
      </div>

      <div className="tape">
        <div className="tape-head">
          <h3>Instant</h3>
          <span className="tape-from">counted by the app</span>
        </div>
        <TapeLine
          readOnly
          label="Tickets sold today"
          hint="Summed from every counter and vending reading"
          display={lottoMoney(instantAuto)}
        />
        {freeAuto > 0 && (
          <TapeLine
            readOnly
            label="Free-book tickets"
            hint="Sold from free books — nothing settles for them, so they are not in the total"
            display={lottoMoney(freeAuto)}
          />
        )}
        <TapeLine op="−" label="Pays / cashes" value={field("paysInstant")} onChange={(v) => set("paysInstant", v)} />
        <TapeTotal label="Instant, net" value={lottoMoney(instantNet)} lead />
      </div>

      {/* Not a sum — a comparison. What the paper report says against what
          the app counted, side by side, so the two are read across rather
          than held in somebody's head one at a time. */}
      <div className="tape check">
        <div className="tape-head">
          <h3>Book counts</h3>
          <span className="tape-from">paper against counted</span>
        </div>
        <div className="check-head">
          <span />
          <span>On the report</span>
          <span>App counted</span>
        </div>
        <CheckRow
          label="Received"
          value={field("receivedReported")}
          onChange={(v) => set("receivedReported", v)}
          reported={reported("receivedReported")}
          actual={receivedTodayCount(data, selectedDate)}
          verb="received"
        />
        <CheckRow
          label="Activated"
          value={field("activatedReported")}
          onChange={(v) => set("activatedReported", v)}
          reported={reported("activatedReported")}
          actual={activatedTodayCount(data, selectedDate)}
          verb="activated"
        />
        <CheckRow
          label="Returned in part"
          value={field("partialReturnReported")}
          onChange={(v) => set("partialReturnReported", v)}
          reported={reported("partialReturnReported")}
          actual={partialReturnTodayCount(data, selectedDate)}
          verb="partially returned"
        />
        <CheckRow
          label="Returned in full"
          value={field("fullReturnReported")}
          onChange={(v) => set("fullReturnReported", v)}
          reported={reported("fullReturnReported")}
          actual={fullReturnTodayCount(data, selectedDate)}
          verb="returned"
        />
      </div>

      {/* The same tape, for stock rather than cash. Begin plus what came in,
          less what went back and what sold, is End — and End is tomorrow's
          Begin. Drawn as the walk it is, so the one editable figure on it is
          obviously the starting point and not one term among six. */}
      <div className="tape">
        <div className="tape-head">
          <h3>Scratch-off stock</h3>
          <span className="tape-from">value on the shelf</span>
        </div>
        <div className="tape-line">
          <span className="tape-op" aria-hidden="true" />
          <span className="tape-label">
            Begin
            <span className="hint">
              {overrideActive ? "counted today" : "carried from yesterday\u2019s end"}
            </span>
          </span>
          <input
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            className="no-spin tape-input"
            value={overrideActive ? (overrideRaw as number) : beginVal}
            placeholder={String(beginVal)}
            onChange={(e) => set("beginOverride", moneyFromInput(e.target.value))}
          />
        </div>
        <TapeLine op="+" readOnly label="Received" display={lottoMoney(receivedIntoStockTodayValue(data, selectedDate))} />
        {openingStockTodayValue(data, selectedDate) > 0 && (
          <TapeLine
            op="+"
            readOnly
            label="Already on the shelf"
            hint="Books that were in the store before the app knew about them"
            display={lottoMoney(openingStockTodayValue(data, selectedDate))}
          />
        )}
        <TapeLine op="−" readOnly label="Returned in part" display={lottoMoney(partialReturnTodayValue(data, selectedDate))} />
        <TapeLine op="−" readOnly label="Returned in full" display={lottoMoney(fullReturnTodayValue(data, selectedDate))} />
        <TapeLine op="−" readOnly label="Sold" display={lottoMoney(instantAuto + freeAuto)} />
        <TapeTotal label="End" value={lottoMoney(endVal)} lead />
      </div>

      <RemovedToday />

      {/* Nothing to press. It says where things stand, and only offers a
          button when the saving has run into something. */}
      <div className={`save-bar${status === "offline" || status === "refused" ? " dirty" : ""}`} role="status">
        <span className="save-note">
          {status === "saved"
            ? "Saves by itself \u2014 all changes saved"
            : status === "saving"
              ? "Saving\u2026"
              : status === "offline"
                ? "No connection. Your figures are kept here and will save when it comes back. Leave this page open."
                : `Not saved: ${problem}`}
        </span>
        {status === "offline" && (
          <button className="btn btn-ghost btn-sm" onClick={() => void actions.flushReport()}>
            Try now
          </button>
        )}
      </div>

      <p className="footer-note">All figures for the selected date. Switch dates above — Begin auto-fills from the prior day&apos;s End.</p>
    </section>
  );
}

/**
 * What left the rack today, under the day's own stock balance.
 *
 * It sits here rather than only in the Office because this is the screen
 * somebody has open at the end of a shift, and a book leaving is the reason
 * the balance directly above it moved. A manager who sees the End figure
 * drop three hundred dollars and nothing explaining it has to go looking;
 * a manager who sees the book that left, with the reason typed next to it,
 * does not.
 *
 * It is also what makes removal safe to leave un-gated. Marking a book
 * removed costs nothing and asks nobody, because it cannot be done quietly
 * — it prints itself on the day. The manager PIN guards the step that would
 * erase this row.
 *
 * It stays on the report on a quiet day rather than vanishing. An empty
 * heading is a small cost on the days nothing went; a section that is only
 * there when it has something to say is one nobody knows exists, and the
 * first person to look for it concluded the app could not do it.
 */
function RemovedToday() {
  const { data, selectedDate, actions, showToast } = useLottery();
  const [purging, setPurging] = useState<string | null>(null);
  const rows = useMemo(() => goneOnDate(data, selectedDate), [data, selectedDate]);
  const target = purging ? data.removedBooks.find((b) => b.bookNumber === purging) : undefined;

  return (
    <div className="tape removed-today">
      <div className="tape-head">
        <h3>Recently removed</h3>
        <span className="tape-from">left the rack today</span>
      </div>
      {rows.length === 0 && (
        <p className="rt-empty">
          Nothing has left the rack today. A book returned to the lottery or taken out of the day lands here, from
          the &#8942; menu on any row.
        </p>
      )}
      {rows.map((g) => (
        <div className="rt-row" key={`${g.how}-${g.bookNumber}`}>
          <span
            className={`gone-mark gone-${g.how}`}
            title={g.how === "lotto" ? "Returned to the lottery" : "Removed from the day"}
          >
            {goneMark(g)}
          </span>
          <span className="rt-book">
            <span className="rt-no">{bookLabel({ gameNumber: g.gameNumber, bookNumber: g.bookNumber })}</span>
            <span className="rt-sub">
              {g.gameName}
              {g.how === "removed" && g.removedReason ? ` · ${g.removedReason}` : ""}
              {g.how === "removed" && g.removedBy ? ` · ${g.removedBy}` : ""}
              {g.how === "lotto" ? ` · back to the lottery` : ""}
            </span>
          </span>
          <span className="rt-val">{lottoMoney(g.how === "lotto" ? g.credit : g.totalValue - g.soldValue)}</span>
          {g.how === "removed" && (
            <span className="rt-acts">
              <button
                className="btn btn-ghost btn-sm"
                title="Put this book back on the books"
                onClick={async () => {
                  const ok = await actions.restoreBook(g.bookNumber);
                  if (ok) showToast(`${g.bookNumber} put back`);
                }}
              >
                Put back
              </button>
              {/* The one step that destroys the record, so the one behind
                  the manager PIN — and it is here, on the screen the book
                  was removed from, rather than only in the Office. */}
              <button
                className="btn btn-ghost btn-sm danger"
                title="Delete this book and its record for good — needs the manager PIN"
                onClick={() => setPurging(g.bookNumber)}
              >
                Delete
              </button>
            </span>
          )}
        </div>
      ))}
      {rows.length > 0 && (
        <p className="rt-note">
          <b>L</b> went back to the lottery, <b>R</b> was taken out here. Put back costs nothing; <b>Delete</b> wipes
          the book and its record for good, and needs the manager PIN.
        </p>
      )}

      <ManagerPinPrompt
        key={purging ?? "none"}
        open={Boolean(target)}
        title="Delete this book for good"
        confirmLabel="Delete it permanently"
        note="This cannot be undone. Putting the book back instead keeps both the book and the record of its removal."
        onClose={() => setPurging(null)}
        what={
          target ? (
            <>
              <strong>{bookLabel(target)}</strong> — {target.gameName || "Untitled Game"},{" "}
              {lottoMoney(target.totalValue)}.
              <span className="pin-what-sub">
                The book and everything recorded about it go — who removed it, when, why, and every reading ever
                taken on it. Nothing will be left to say it was here.
              </span>
            </>
          ) : null
        }
        onConfirm={async (pin) => {
          if (!target) return false;
          const ok = await actions.purgeBook(target.bookNumber, pin);
          if (!ok) return false;
          showToast(`${target.bookNumber} deleted for good`);
          return true;
        }}
      />
    </div>
  );
}

// One row per book, whatever the location filters do. A duplicate row would
// also double that book in the footer total, which is the part that matters.
function dedupe(books: LotteryBook[]): LotteryBook[] {
  const seen = new Set<string>();
  return books.filter((b) => (seen.has(b.bookNumber) ? false : (seen.add(b.bookNumber), true)));
}

// The hover card behind the Start number.
//
// A counter row can't explain its own Start: that number came from a day
// that isn't on screen, so "26" next to "27" looks arbitrary and a clerk
// checking their own work has nowhere to look. This is that history — every
// reading the book has ever had, and what each one sold.
//
// Positioned fixed from the cell's own rect rather than absolutely inside
// the row, because the table sits in a scroll container on narrow screens
// and an absolutely-positioned card would be clipped by it.
const HISTORY_ROWS = 16;

function BookHistoryCard({
  book,
  anchor,
  onEnter,
  onClose,
}: {
  book: LotteryBook;
  anchor: DOMRect;
  onEnter: () => void;
  onClose: () => void;
}) {
  const all = readingHistory(book);
  // Long books scroll otherwise, and scrolling inside a hover card is worse
  // than not showing the oldest rows — the recent ones are what's being
  // checked. The count says plainly that there are more.
  const rows = all.slice(-HISTORY_ROWS);
  const hidden = all.length - rows.length;

  const width = 300;
  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  const centerX = anchor.left + anchor.width / 2;
  const left = Math.min(Math.max(centerX - width / 2, 8), Math.max(8, vw - width - 8));
  const below = anchor.bottom + 260 < vh || anchor.top < 300;
  const style: React.CSSProperties = below
    ? { left, top: anchor.bottom + 8, width }
    : { left, bottom: vh - anchor.top + 8, width };

  return (
    <div
      className={`hist-card${below ? " below" : " above"}`}
      style={style}
      onMouseEnter={onEnter}
      onMouseLeave={onClose}
      role="tooltip"
    >
      <div className="hist-arrow" style={{ left: Math.min(Math.max(centerX - left, 16), width - 16) }} />
      <div className="hist-head">{bookLabel(book)}</div>
      <div className="hist-game">
        <span className={`flag ${tierClass(book.price)}`}>${book.price}</span>
        <em>{book.gameName || `Game ${book.gameNumber || "—"}`}</em>
      </div>
      {rows.length === 0 ? (
        <p className="hist-empty">No readings yet. Today&apos;s End reading will be the first.</p>
      ) : (
        <table className="hist-table">
          <thead>
            <tr>
              <th className="left">Date</th>
              <th>Tickets</th>
              <th>Sold</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date}>
                <td className="left">{fmtDate(r.date)}</td>
                <td>
                  {r.start} - {r.end}
                </td>
                <td>{r.sold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {hidden > 0 && <p className="hist-more">{hidden} earlier reading{hidden === 1 ? "" : "s"} not shown</p>}
    </div>
  );
}

// Shared Book#/Start/End/Sold/$ table body used by both Counter and
// Vending — they're the same ledger shape, just filtered to a different
// book status, so the actual math (soldFor/dollarsFor) stays identical
// between the two and nothing has to be duplicated or kept in sync by hand.
function TicketTableRows({
  books,
  showLocation,
  selectedDate,
  onReading,
  onOpenActions,
  onSlot,
  inputRefs,
  onFocusRow,
  onBlurRow,
  onInvalidReading,
}: {
  books: LotteryBook[];
  /** Label each row with where the book lives — used when a search spans locations. */
  showLocation?: boolean;
  selectedDate: string;
  onReading: (bookNumber: string, value: number | null) => void;
  onOpenActions: (bookNumber: string) => void;
  onSlot?: (bookNumber: string, slot: number | null) => void;
  inputRefs?: React.MutableRefObject<Record<string, HTMLInputElement | null>>;
  onFocusRow?: (bookNumber: string) => void;
  onBlurRow?: (bookNumber: string) => void;
  onInvalidReading?: (message: string) => void;
}) {
  // Which row's history is open, and where to hang it. Hover opens it, tap
  // pins it — a phone has no hover, and this is the one place in the module
  // where the explanation matters more than the tap target.
  const [hist, setHist] = useState<{ bookNumber: string; anchor: DOMRect; pinned: boolean } | null>(null);
  // Leaving the number and entering the card passes over dead space between
  // the two, so a straight mouseleave would snatch the card away mid-reach.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const openHist = (bookNumber: string, el: HTMLElement, pinned = false) => {
    cancelClose();
    setHist({ bookNumber, anchor: el.getBoundingClientRect(), pinned });
  };
  const closeHist = (force = false) => {
    cancelClose();
    closeTimer.current = setTimeout(() => setHist((h) => (h && h.pinned && !force ? h : null)), 180);
  };
  useEffect(() => cancelClose, []);
  const histBook = hist ? books.find((b) => b.bookNumber === hist.bookNumber) : null;

  return (
    <>
      {books.map((b, i) => {
        /* The rack runs in price order, so the chip marks where a band
           starts rather than repeating on every row. One $50 chip over a
           run of $50 books is the thing a clerk is actually looking for;
           fifty chips is that same fact, fifty times, in the width of a
           column. */
        const bandStart = startsPriceBand(books, i);
        const start = startFor(b, selectedDate);
        const endVal = readingOn(b, selectedDate);
        const sold = soldFor(b, selectedDate);
        // By this day, not by now: a book that ran out later was still
        // selling on the day on screen, and shows the number it ended on.
        const out = soldOutBy(b, selectedDate);
        return (
          <tr key={b.bookNumber} className={out ? "row-soldout" : ""}>
            <td className="left slot-cell">
              {isWholeBook(b) ? (
                // No box to type: it never sat in one. The mark stands where
                // the box number would, so a whole book cannot be read as a
                // book somebody forgot to place.
                <span className="badge-wb" title="Whole book — sold in one go, never in a box">
                  WB
                </span>
              ) : onSlot ? (
                <input
                  className="slot-input"
                  data-autosave=""
                  inputMode="numeric"
                  aria-label={`Box number for ${b.bookNumber}`}
                  defaultValue={b.slot ?? ""}
                  placeholder="–"
                  key={`${b.bookNumber}-slot-${b.slot ?? ""}`}
                  onBlur={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === "") {
                      if (b.slot !== null) onSlot(b.bookNumber, null);
                      return;
                    }
                    const n = Number(raw);
                    if (!Number.isInteger(n) || n < 1 || n > 999) {
                      onInvalidReading?.(`Box number has to be a whole number from 1 to 999 — "${raw}" wasn't saved.`);
                      e.target.value = b.slot === null ? "" : String(b.slot);
                      return;
                    }
                    if (n !== b.slot) onSlot(b.bookNumber, n);
                  }}
                />
              ) : (
                i + 1
              )}
            </td>
            <td className="left book-cell">
              {/* One flex row inside the cell rather than two loose spans.
                  The cell itself has to stay a table cell for the column to
                  size at all, so the row that shares out its width lives a
                  level in. */}
              <span className="book-wrap">
              <span className="book-line">
                {bandStart ? (
                  <span className={`flag ${tierClass(b.price)}`}>${b.price}</span>
                ) : (
                  <span className={`flag-tick ${tierClass(b.price)}`} title={`$${b.price}`} aria-hidden />
                )}
                <span className="book-no">{bookLabel(b)}</span>
                {b.settled && <span className="badge-settled">SET</span>}
                {/* Spelled out, not a letter. "R" already meant "received
                    today" two lines down, so a returned book was wearing the
                    badge for the opposite thing happening to it. */}
                {b.status === "returned" && (
                  <span
                    className="badge-returned"
                    title={
                      b.dateReturned === selectedDate
                        ? `Went back to the lottery today${b.returnValue ? ` — ${lottoMoney(b.returnValue)} returned` : ""}`
                        : `Went back to the lottery on ${b.dateReturned ?? "an unrecorded date"}`
                    }
                  >
                    {isFullReturn(b) ? "RETURNED" : "PART RTN"}
                  </span>
                )}
                {b.status === "free" && <span className="badge-free" title="Free book — no cash settled">FREE</span>}
                {/* Marks for what happened to this book on the day you're
                    looking at, so a glance answers "is this new today?" */}
                {b.dateActivated === selectedDate && <span className="badge-day badge-act" title="Activated today">A</span>}
                {b.dateReceived === selectedDate && <span className="badge-day badge-rcv" title="Received today">R</span>}
              </span>
              {/* The name, not just the number — without it the only way to
                  tell which game a row is was to open the row's menu. Beside
                  the number rather than under it: a second line doubles the
                  height of a list that runs to fifty books. */}
              <span className="book-game">
                {b.gameName || `Game ${b.gameNumber || "\u2014"}`}
                {showLocation && <span className={`loc-chip loc-${b.status}`}>{whereLabel(b)}</span>}
              </span>
              </span>
            </td>
            <td className="start-cell">
              <button
                type="button"
                className={`start-btn${hist?.bookNumber === b.bookNumber ? " open" : ""}`}
                onMouseEnter={(e) => openHist(b.bookNumber, e.currentTarget)}
                onMouseLeave={() => closeHist()}
                onFocus={(e) => openHist(b.bookNumber, e.currentTarget)}
                onBlur={() => closeHist(true)}
                onClick={(e) =>
                  hist?.bookNumber === b.bookNumber && hist.pinned
                    ? setHist(null)
                    : openHist(b.bookNumber, e.currentTarget, true)
                }
                title="See this book's reading history"
              >
                {start}
              </button>
            </td>
            <td>
              {out ? (
                // Sold out: the count and the money still show, but there is
                // nothing left to read, so the field would only invite a
                // number that can't be true.
                // "TO" is what the store calls it — ticket out. Kept in the
                // tooltip alongside "sold out" so the paper report's wording
                // and the screen's agree for anyone reading both.
                <span className="badge-soldout" title="Ticket Out — this book is sold out">
                  TO
                </span>
              ) : (
              <EndBox
                type="number"
                min="0"
                step="1"
                className="end-input no-spin"
                data-autosave=""
                saved={endVal}
                placeholder={String(start)}
                key={`${b.bookNumber}-${selectedDate}`}
                boxRef={inputRefs ? (el) => { inputRefs.current[b.bookNumber] = el; } : undefined}
                onFocus={onFocusRow ? () => onFocusRow(b.bookNumber) : undefined}
                onBlur={(e) => {
                  onBlurRow?.(b.bookNumber);
                  const v = e.target.value;
                  if (v === "") {
                    onReading(b.bookNumber, null);
                    return;
                  }
                  const num = Number(v);
                  if (!Number.isInteger(num) || num < 0) {
                    onInvalidReading?.(`${bookLabel(b)}: a ticket reading has to be a whole number.`);
                    e.target.value = endVal === null ? "" : String(endVal);
                    return;
                  }
                  // A book physically can't have sold more tickets than it
                  // contains — reject rather than silently inflating that
                  // day's sales (e.g. a clerk fat-fingering an extra digit).
                  if (b.ticketCount && num > b.ticketCount) {
                    onInvalidReading?.(`${bookLabel(b)}: ${num} is more than this book's ${b.ticketCount} tickets — not saved.`);
                    e.target.value = endVal === null ? "" : String(endVal);
                    return;
                  }
                  // Tickets don't un-sell. The server refuses this too, but
                  // catching it here puts the number back in front of the
                  // person while they're still looking at the row, instead of
                  // leaving a wrong value sitting in a field behind a toast.
                  if (num < start) {
                    onInvalidReading?.(`${bookLabel(b)} starts today at ${start} — ${num} would go backwards. Not saved.`);
                    e.target.value = endVal === null ? "" : String(endVal);
                    return;
                  }
                  onReading(b.bookNumber, num);
                }}
              />
              )}
            </td>
            {/* Blank, not 0. Fifty rows of "0  $0" is fifty rows the eye
                has to step over to find the three books that sold. */}
            <td className={sold ? "" : "quiet"}>{sold || ""}</td>
            {/* Today's takings for this book, not the book's face value. Sitting
                next to "Sold" it reads as sold dollars, and the totals row
                underneath already sums exactly this — so a face-value figure
                here made the column disagree with its own total. */}
            <td className={sold ? "" : "quiet"}>
              {sold ? lottoMoney(dollarsFor(b, selectedDate)) : ""}
            </td>
            <td>
              <button className="chevron" onClick={() => onOpenActions(b.bookNumber)} title={`${b.gameName || "Untitled Game"} · Game ${b.gameNumber || "—"}`}>
                &#8942;
              </button>
            </td>
          </tr>
        );
      })}
      {/* Through a portal because a <div> is not legal inside <tbody>, and
          because fixed positioning has to escape the table's own scroller. */}
      {histBook &&
        hist &&
        typeof document !== "undefined" &&
        createPortal(
          <BookHistoryCard
            book={histBook}
            anchor={hist.anchor}
            onEnter={cancelClose}
            onClose={() => closeHist(true)}
          />,
          document.body
        )}
    </>
  );
}

export function CounterPanel({
  active,
  onActivate,
  queuedScan,
  onQueuedScanHandled,
  onScan,
  onCamera,
  onResult,
  onReviewing,
  forceView,
  slot,
}: {
  active: boolean;
  slot?: Slot;
  /** When the close-out sequence is driving, counter and vending are two
      separate steps — so which one shows is the sequence's call, not this
      panel's. Left out, the panel keeps its own tabs as before. */
  forceView?: "counter" | "vending";
  onActivate: (target: "counter" | "vending" | "free", machine?: number) => void;
  queuedScan?: string | null;
  onQueuedScanHandled?: () => void;
  /** Fired the moment a scan arrives, so the tab holding these rows can be
      brought forward — otherwise the row it fills is on a hidden tab. */
  onScan?: () => void;
  /** Opens the camera. Absent where the browser cannot give a page one. */
  onCamera?: () => void;
  /** What became of a scan, for a camera that is covering the toasts. */
  onResult?: (r: ScanResult) => void;
  /** A book the app has not seen is being added, so the camera must wait. */
  onReviewing?: (reviewing: boolean) => void;
}) {
  const { data, selectedDate, actions, showToast, openBookActions } = useLottery();
  const [search, setSearch] = useState("");
  const [wholeBook, setWholeBook] = useState(false);
  // Vending used to be a separate column. It's the same job on the same books
  // — count what's left — so it's a tab here instead, which also gives the
  // ticket table the width it was being cropped out of.
  const [ownView, setView] = useState<"counter" | "vending" | "free">("counter");
  const view = forceView ?? ownView;
  const [machine, setMachine] = useState(1);
  const [pendingScan, setPendingScan] = useState<PendingScan | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const focusedBookRef = useRef<string | null>(null);

  const machineCount = Math.max(1, data.vendingMachines || 1);
  const activeMachine = Math.min(machine, machineCount);

  const term = search.trim().toLowerCase();
  const searching = term.length > 0;

  const books = useMemo(() => {
    // Searching looks everywhere. Asking "where is this book?" and being told
    // "not on this tab" is the least useful possible answer — the whole reason
    // you're searching is that you don't know which location it's in. Each row
    // says where it lives, so the answer arrives with the match.
    // Searching looks at EVERY book, whatever happened to it — including
    // the ones that sold out or went back to the lottery. Being told "not
    // found" about a book that is sitting in the database is the worst
    // possible answer, and it is the one somebody gets precisely when they
    // are trying to work out where a book went. Each row says where it
    // lives, so the answer arrives with the match.
    let b = searching
      ? dedupe([...data.books].sort((x, y) => x.bookNumber.localeCompare(y.bookNumber)))
      : view === "counter"
        ? counterBooks(data, selectedDate)
        : view === "free"
          ? freeBooks(data)
          : vendingBooks(data, activeMachine, selectedDate);
    if (term) {
      b = b.filter(
        (bk) =>
          bookLabel(bk).toLowerCase().includes(term) ||
          bk.bookNumber.toLowerCase().includes(term) ||
          (bk.gameNumber || "").toLowerCase().includes(term) ||
          (bk.gameName || "").toLowerCase().includes(term)
      );
    }
    // Box number first, so the on-screen list runs in the same order as the
    // rack the person is walking. Anything not placed yet falls to the bottom
    // in the old order (dearest first) rather than scattering through it.
    return b
      .slice()
      .sort(bySlot((a, b2) => (Number(b2.price) || 0) - (Number(a.price) || 0) || a.bookNumber.localeCompare(b2.bookNumber)));
  }, [data, term, searching, view, activeMachine, selectedDate]);

  // Scanning fills a row's End reading. Which row is decided by, in order:
  // the field you're focused in, or — once a scan can identify its own book
  // from the pack number — the book the ticket actually belongs to. That
  // second path is what makes a counter walk practical: scan every book in
  // turn without clicking into a row between each one.
  //
  // Focus still wins when set, because deliberately targeting a row is a
  // stronger statement of intent than an inferred match.
  const handleScan = useCallback(
    async (raw: string) => {
      // Before anything else: show the person the rows they're scanning into.
      // Every outcome below — a filled row, a rejection toast, the new-book
      // sheet — is meaningless if it lands on a tab they aren't looking at.
      onScan?.();
      const say = (ok: boolean, text: string) => {
        showToast(text);
        onResult?.({ ok, text });
      };
      const parsed = resolveTicketScan(raw, data.lotteryState, data.books, data.scanProfile, data.scanLayouts);
      if (!parsed) {
        const digits = raw.replace(/[^0-9]/g, "");
        // A state layout that's still a guess makes every scan land here, and
        // a toast is a dead end — it reads as "the scanner doesn't work".
        // Anything long enough to be a ticket opens the add form instead,
        // where typing the printed numbers gets the book in regardless.
        // Only call it a UPC when this store has no 12-digit ticket format,
        // or a Florida ticket would be refused one time in ten.
        const twelveIsATicketLength = profileForDigits(data.lotteryState, 12, data.scanLayouts, data.scanProfile) !== null;
        if (looksLikeRetailBarcode(digits, twelveIsATicketLength)) {
          say(false, "That's the store barcode. Scan the one at the top with the numbers printed above it.");
          return;
        }
        if (digits.length >= 8) {
          setPendingScan({ gameNumber: "", packNumber: "", ticketNumber: 0, digits, unparsed: true });
          return;
        }
        say(false, `Read only ${digits.length} digits (${digits}) — that's too short to be a ticket`);
        return;
      }

      const targetBookNumber = focusedBookRef.current ?? parsed.bookNumber;
      if (!targetBookNumber) {
        // Not a dead end: the person is holding a book the app hasn't seen, so
        // offer to add it right here rather than sending them to a form.
        setPendingScan({
          gameNumber: parsed.gameNumber,
          packNumber: parsed.packNumber,
          ticketNumber: parsed.ticketNumber,
          digits: parsed.digits,
        });
        return;
      }

      const book = data.books.find((b) => b.bookNumber === targetBookNumber);
      if (!book) return;

      if (book.packNumber && book.packNumber !== parsed.packNumber) {
        say(false, `That scan is pack ${parsed.packNumber} — this row is ${book.bookNumber} (pack ${book.packNumber}). Not filled.`);
        return;
      }
      if (!book.packNumber) {
        const packOk = await actions.setBookPack(book.bookNumber, parsed.gameNumber, parsed.packNumber);
        if (!packOk) {
          onResult?.({ ok: false, text: "That didn't save. Scan it again." });
          return;
        }
      }

      if (book.ticketCount && parsed.ticketNumber > book.ticketCount) {
        say(false, `Scanned ticket ${parsed.ticketNumber} is more than ${book.bookNumber}'s ${book.ticketCount} tickets — not filled.`);
        return;
      }

      // A reading below where the book already stands means tickets
      // un-sold themselves. Almost always a mis-scan or the wrong book.
      const priorEnd = book.readings?.[selectedDate];
      if (typeof priorEnd === "number" && parsed.ticketNumber < priorEnd) {
        say(false, `${book.bookNumber} already reads ${priorEnd} today — scan of ${parsed.ticketNumber} would go backwards. Not filled.`);
        return;
      }

      const readingOk = await actions.setReading(book.bookNumber, selectedDate, parsed.ticketNumber);
      if (!readingOk) {
        onResult?.({ ok: false, text: "That didn't save. Scan it again." });
        return;
      }
      const aimed = focusedBookRef.current !== null;
      const input = inputRefs.current[book.bookNumber];
      if (input) {
        input.value = String(parsed.ticketNumber);
        // Out of the box, so the next scan finds its own row. Left in it,
        // every book after this one would be refused for not being this one.
        input.blur();
      }
      say(
        true,
        aimed
          ? `${book.bookNumber}: End set to ${parsed.ticketNumber} from scan`
          : `${book.bookNumber} (${book.gameName || "book"}): End set to ${parsed.ticketNumber}`
      );
    },
    [data.lotteryState, data.books, data.scanProfile, data.scanLayouts, actions, selectedDate, showToast, onScan, onResult]
  );

  // Enabled whenever this panel is mounted, not only when its tab is
  // selected. CounterPanel mounts only in daily mode once the day is started,
  // so that is already the right scope — while gating on `active` meant the
  // scanner was dead on desktop, where every panel is visible at once, unless
  // the Counter tab happened to be the chosen one. The handler resolves the
  // scan to its own book, so it serves Vending rows just as well.
  useScannerCapture(handleScan, true);

  const reviewing = pendingScan !== null;
  useEffect(() => {
    onReviewing?.(reviewing);
  }, [reviewing, onReviewing]);

  // A scan captured before this panel existed (from the landing screen or the
  // Office tab) is replayed here, once, now that there's something to fill.
  useEffect(() => {
    if (!queuedScan) return;
    handleScan(queuedScan);
    onQueuedScanHandled?.();
  }, [queuedScan, handleScan, onQueuedScanHandled]);

  return (
    <section {...slotProps(slot, active, "panel-counter")}>
      <NewBookFromScan
        scan={pendingScan}
        date={selectedDate}
        onClose={() => setPendingScan(null)}
        onDone={showToast}
      />
      <WholeBookModal open={wholeBook} onClose={() => setWholeBook(false)} />
      <h2 className="col-title">Selling</h2>

      {/* Here, where the counting is done. The only camera button used to be
          on the screen before this one, which is gone once the day is open. */}
      {onCamera && (
        <button className="btn btn-gold btn-block count-camera" onClick={onCamera}>
          &#128247; Scan tickets with the camera
        </button>
      )}

      <div className="pill-tabs">
        <button className={view === "counter" ? "active" : ""} onClick={() => setView("counter")}>
          Counter <span className="count">{counterBooks(data, selectedDate).length}</span>
        </button>
        <button className={view === "vending" ? "active" : ""} onClick={() => setView("vending")}>
          Vending <span className="count">{vendingBooks(data, undefined, selectedDate).length}</span>
        </button>
        {/* Free books only earn a tab once there is one, so the common store
            never sees a location it doesn't use. */}
        {freeBooks(data).length > 0 && (
          <button className={view === "free" ? "active" : ""} onClick={() => setView("free")}>
            Free <span className="count">{freeBooks(data).length}</span>
          </button>
        )}
      </div>

      {view === "vending" && machineCount > 1 && (
        <div className="machine-tabs">
          {Array.from({ length: machineCount }, (_, i) => i + 1).map((m) => (
            <button key={m} className={activeMachine === m ? "active" : ""} onClick={() => setMachine(m)}>
              Machine {m}
              <span className="count">{vendingBooks(data, m, selectedDate).length}</span>
            </button>
          ))}
        </div>
      )}

      <details className="helper-note">
        <summary title="What this panel is for">&#9432;</summary>
        <span>
          {view === "counter"
            ? "Books being sold at the register today. Scan a ticket and the matching row fills itself, or type the reading in. Put the rack's box number in the first column and the list sorts itself to match the rack — hover a Start number to see that book's history."
            : `Books loaded into ${machineCount > 1 ? `machine ${activeMachine}` : "the vending machine"}. Counted separately from the Counter so the two never mix together. The Box column is the slot in the machine.`}
        </span>
      </details>
      <div className="card">
        <div className="card-head">
          <h3>
            {searching
              ? "Found in every location"
              : view === "counter"
                ? "Counter"
                : view === "free"
                  ? "Free books"
                  : machineCount > 1
                    ? `Vending \u00b7 Machine ${activeMachine}`
                    : "Vending"}
          </h3>
          <span className="row-value">{books.length}</span>
        </div>
        <div className="list-toolbar">
          <input
            className="search-input"
            placeholder="Search any book"
            aria-label="Search every book — returned and sold out included"
            title="Searches every book in the store, wherever it is — counter, vending, safe, returned and sold out alike."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {searching && (
            <button className="btn btn-ghost btn-sm" onClick={() => setSearch("")}>
              Clear
            </button>
          )}
          {/* On the Counter and nowhere else. A whole book is a sale, and
              this is the list a sale has to end up in. */}
          {view === "counter" && !searching && (
            <button
              className="btn btn-sm wb-btn"
              title="Whole book — a full book sold in one go, straight from the safe"
              onClick={() => setWholeBook(true)}
            >
              WB <span>Whole book</span>
            </button>
          )}
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            {/* Searching shows a handful of rows, not fifty, so the book
                cell can have as many lines as the name needs. Cropping a
                game name to "Ultimate Millio…" is tolerable in a rack you
                are counting down; it is useless when the name is the thing
                you typed to find it by. */}
            <table className={`data-table${searching ? " searching" : ""}`} id="counterTable">
              <thead>
                <tr>
                  <th className="left">Box</th>
                  <th className="left book-col">Book #</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Sold</th>
                  <th>$</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                <TicketTableRows
                  books={books}
                  showLocation={searching}
                  selectedDate={selectedDate}
                  onReading={(bookNumber, v) => actions.setReading(bookNumber, selectedDate, v)}
                  onOpenActions={openBookActions}
                  onSlot={(bookNumber, slot) => actions.setBookSlot(bookNumber, slot)}
                  onInvalidReading={showToast}
                  inputRefs={inputRefs}
                  onFocusRow={(bookNumber) => {
                    focusedBookRef.current = bookNumber;
                  }}
                  onBlurRow={() => {
                    focusedBookRef.current = null;
                  }}
                />
              </tbody>
            </table>
          </div>
          {books.length === 0 && (
            <div className="empty-state">
              <span className="glyph">&#127915;</span>
              <p>
                No books on the counter yet.
                <br />
                Activate one from the Safe to start selling.
              </p>
            </div>
          )}
        </div>
        <div className="totals-row">
          <span>{searching ? "Sold today, matches shown" : "Total Sold Today"}</span>
          <span className="val">
            {lottoMoney(
              searching
                ? totalDollarsForBooks(books, selectedDate)
                : totalDollarsForBooks(
                    view === "counter" ? counterBooks(data, selectedDate) : view === "free" ? freeBooks(data) : vendingBooks(data, activeMachine, selectedDate),
                    selectedDate
                  )
            )}
          </span>
        </div>
      </div>
      <div className="action-bar">
        <button
          className="btn btn-gold btn-block"
          onClick={() => onActivate(view, view === "vending" ? activeMachine : undefined)}
        >
          + Activate to {view === "counter" ? "Counter" : view === "free" ? "Free Book" : machineCount > 1 ? `Machine ${activeMachine}` : "Vending"}
        </button>
      </div>
    </section>
  );
}

export function ReceivePanel({ active, onReceive, onActivate, slot }: { active: boolean; onReceive: () => void; onActivate: () => void; slot?: Slot }) {
  const { data, selectedDate, openBookActions, role } = useLottery();
  const [pasting, setPasting] = useState(false);
  const safe = safeBooks(data, selectedDate);

  return (
    <section {...slotProps(slot, active, "panel-receive")}>
      <ImportListModal open={pasting} onClose={() => setPasting(false)} />
      <h2 className="col-title">Safe &amp; Receive</h2>
      <details className="helper-note">
        <summary title="What this panel is for">&#9432;</summary>
        <span>Add each book you received today. It goes straight into the Safe, ready to Activate whenever you put it on the counter.</span>
      </details>
      <div className="card">
        <div className="stat-big">
          <span className="label">Books Received Today</span>
          <span className="value">{receivedTodayCount(data, selectedDate)}</span>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <ReadonlyRow label="Value received today" value={lottoMoney(receivedTodayValue(data, selectedDate))} />
        </div>
        <div className="action-bar">
          <button className="btn btn-gold btn-block" onClick={onReceive}>
            + Add a Book
          </button>
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <h3>Safe</h3>
          <span className="row-value">{safe.length} books</span>
        </div>
        <div className="list-toolbar">
          <button className="btn btn-gold btn-sm" onClick={onActivate}>
            + Activate
          </button>
          {/* The owner's, like the route behind it: one press here sets a
              whole safe's worth of stock. */}
          {role === "OWNER" && (
            <button
              className="btn btn-ghost btn-sm"
              title="Bring a safe over from another app by pasting its list"
              onClick={() => setPasting(true)}
            >
              Paste a list
            </button>
          )}
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table" id="safeTable">
              <thead>
                <tr>
                  <th className="left">Book #</th>
                  <th>Rcvd</th>
                  <th>$$</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {safe.map((b) => (
                  <tr key={b.bookNumber}>
                    <td className="left">
                      {/* The safe is in book order, not price order, so there
                          are no bands to mark here — every row carries its
                          own price. */}
                      <span className={`flag ${tierClass(b.price)}`}>${b.price}</span>
                      {bookLabel(b)}
                      {b.dateReceived === selectedDate && <span className="badge-day badge-rcv" title="Received today">R</span>}
                    </td>
                    <td>{fmtDate(b.dateReceived)}</td>
                    <td>{lottoMoney(b.totalValue)}</td>
                    <td>
                      <button className="chevron" onClick={() => openBookActions(b.bookNumber)}>
                        &#8942;
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {safe.length === 0 && (
            <div className="empty-state">
              <span className="glyph">&#128274;</span>
              <p>Safe is empty — received books land here.</p>
            </div>
          )}
        </div>
        {/* What the safe is worth. Without it the only way to know was to add
            up the column by eye, and it's the number the weekly count is
            checked against. */}
        <div className="totals-row">
          <span>Total in Safe</span>
          <span className="val">{lottoMoney(safe.reduce((t, b) => t + Number(b.totalValue || 0), 0))}</span>
        </div>
      </div>
    </section>
  );
}
