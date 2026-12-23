"use client";

import { useMemo, useState } from "react";
import { useLottery } from "./context";
import {
  bookLabel,
  goneBooks,
  goneMark,
  returnedBooks,
  computeWeekTotals,
  counterBooks,
  freeBooks,
  vendingBooks,
  whereLabel,
  currentPosition,
  fmtDate,
  gameSummaries,
  getSettlementWeek,
  isReportsStale,
  pctLabel,
  lotteryMonths,
  lotteryMonthReport,
  lottoMoney,
  settlementWeeksList,
  soldPctOf,
  tierClass,
  todayStr,
  topSellingGames30,
  totalLiability,
} from "@/lib/lottery/logic";
import type { LotteryData } from "@/lib/lottery/types";
import { ManagerPinPrompt } from "./Modals";
import { EditTicketModal, type EditTarget } from "./EditTicketModal";

// Books actively out selling — used everywhere the Office reports need
// "everything currently in the field", as opposed to the Daily tabs which
// keep each channel's own totals separate. Free books belong here: they are
// out and selling. What they are NOT is settleable, which is a separate
// question the settlement flag below asks on its own.
function activeBooks(data: LotteryData) {
  return [...counterBooks(data), ...vendingBooks(data), ...freeBooks(data)];
}

export function SettlementPanel({ onAddAdjustment }: { onAddAdjustment: () => void }) {
  const { data, actions } = useLottery();
  const weeks = useMemo(() => settlementWeeksList(data).slice().reverse(), [data]);
  const commissionPct = Math.round((Number(data.commissionRate) || 0) * 100);

  const pending = useMemo(() => {
    const weekPending = weeks.filter((ws) => !getSettlementWeek(data, ws).settled).length;
    const adjPending = data.settlements.filter((s) => !s.settled).length;
    return weekPending + adjPending;
  }, [data, weeks]);

  // A free book is never settled, so it can't be "not yet settled" — leaving
  // it in made the review list permanently nag about books nothing is owed on.
  const flagged = activeBooks(data).filter((b) => soldPctOf(b) >= 80 && !b.settled && b.status !== "free");

  return (
    <section className="office-panel active" id="office-settlement">
      <div className="helper-banner">
        <span>&#9432;</span>
        <span>
          Weekly settlement periods (Sun–Sat), computed from your online + instant lottery activity, net of a <span>{commissionPct}%</span>{" "}
          commission. Mark a period Settled once you&apos;ve paid or been paid by the state.
        </span>
      </div>
      {flagged.length > 0 && (
        <div className="alert-banner">
          <span>&#9888;</span>
          <span>
            {flagged.length} book{flagged.length === 1 ? " is" : "s are"} 80%+ sold and not yet settled — review in Manage Books.
          </span>
        </div>
      )}
      <div className="card">
        <div className="card-head">
          <h3>Settlement Periods</h3>
          <span className="row-value">{pending} pending</span>
        </div>
        <div className="card-body tight">
          {weeks.map((ws) => {
            const t = computeWeekTotals(data, ws);
            const status = getSettlementWeek(data, ws);
            return (
              <div className="settlement-row" key={ws}>
                <div className="sr-top">
                  <span className="sr-period">
                    {fmtDate(t.start)} – {fmtDate(t.end)}
                  </span>
                  <span className="sr-amt">{lottoMoney(t.amountOwed)}</span>
                </div>
                <div className="sr-sub">
                  <span>
                    Online {lottoMoney(t.online)} + Instant {lottoMoney(t.instant)} − Comm. {lottoMoney(t.commission)}
                  </span>
                  <span className={`sr-status ${status.settled ? "settled" : "pending"}`}>{status.settled ? "Settled" : "Pending"}</span>
                </div>
                <div style={{ marginTop: 8 }}>
                  <button
                    className={`btn btn-sm ${status.settled ? "btn-ghost" : "btn-gold"}`}
                    onClick={() => actions.toggleSettlementWeek(ws, !status.settled)}
                  >
                    {status.settled ? "Reopen" : "Mark Settled"}
                  </button>
                </div>
              </div>
            );
          })}
          {data.settlements
            .slice()
            .sort((a, b) => String(b.start || "").localeCompare(String(a.start || "")))
            .map((s) => {
              return (
                <div className="settlement-row" key={s.id}>
                  <div className="sr-top">
                    <span className="sr-period">
                      {fmtDate(s.start)} – {fmtDate(s.end)} <em style={{ fontStyle: "normal", color: "var(--ink-soft)", fontSize: 11 }}>(adj.)</em>
                    </span>
                    <span className="sr-amt">{lottoMoney(s.amount)}</span>
                  </div>
                  <div className="sr-sub">
                    <span>{s.note || "Manual adjustment"}</span>
                    <span className={`sr-status ${s.settled ? "settled" : "pending"}`}>{s.settled ? "Settled" : "Pending"}</span>
                  </div>
                  <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                    <button
                      className={`btn btn-sm ${s.settled ? "btn-ghost" : "btn-gold"}`}
                      onClick={() => actions.toggleSettlementAdjustment(s.id, !s.settled)}
                    >
                      {s.settled ? "Reopen" : "Mark Settled"}
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => actions.removeSettlementAdjustment(s.id)}>
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          {weeks.length === 0 && data.settlements.length === 0 && (
            <div className="empty-state">
              <span className="glyph">&#128179;</span>
              <p>No settlement periods yet — they appear automatically once you have daily activity.</p>
            </div>
          )}
        </div>
        <div className="action-bar">
          <button className="btn btn-gold btn-block" onClick={onAddAdjustment}>
            + Add Adjustment
          </button>
        </div>
      </div>
    </section>
  );
}

export function ManageBooksPanel() {
  const { data, role, openBookActions } = useLottery();
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [search, setSearch] = useState("");
  const [gameFilter, setGameFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [showAll, setShowAll] = useState(false);

  const games = useMemo(() => Array.from(new Set(data.books.map((b) => b.gameNumber).filter(Boolean))).sort(), [data.books]);

  const books = useMemo(() => {
    let list = data.books;
    // Free and vending books are in the field too — hiding them behind "Show
    // All" alongside sold/returned implied they were finished with.
    if (!showAll) list = list.filter((b) => b.status === "safe" || b.status === "counter" || b.status === "vending" || b.status === "free");
    const term = search.toLowerCase();
    if (term) list = list.filter((b) => b.bookNumber.toLowerCase().includes(term) || (b.gameNumber || "").toLowerCase().includes(term) || (b.gameName || "").toLowerCase().includes(term));
    if (gameFilter) list = list.filter((b) => b.gameNumber === gameFilter);
    if (dateFilter) list = list.filter((b) => b.dateReceived === dateFilter);
    return list.map((b) => ({ ...b, soldPct: soldPctOf(b) })).sort((a, b) => a.bookNumber.localeCompare(b.bookNumber));
  }, [data.books, search, gameFilter, dateFilter, showAll]);

  return (
    <section className="office-panel active" id="office-manage">
      <GameCatalogPanel onEdit={(gameNumber) => setEditing({ gameNumber })} />
      <VendingMachineSetting />
      <div className="helper-banner">
        <span>&#9432;</span>
        <span>Search every book ever received, filter by date or game.</span>
      </div>
      <div className="card">
        <div className="list-toolbar">
          <input className="search-input" placeholder="Search book # or game" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="filter-bar">
          <select value={gameFilter} onChange={(e) => setGameFilter(e.target.value)}>
            <option value="">All games</option>
            {games.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
          <label className="chk">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show All (incl. sold/returned)
          </label>
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table" id="mgTable">
              <thead>
                <tr>
                  <th>Book #</th>
                  <th>Game #</th>
                  <th>Name</th>
                  <th>Price</th>
                  <th>Status</th>
                  <th>Received</th>
                  <th>Sold %</th>
                  {role === "OWNER" && <th aria-label="Edit" />}
                </tr>
              </thead>
              <tbody>
                {books.map((b) => {
                  // Vending books were excluded here, so a machine book at
                  // 90% never got flagged. Free books stay out on purpose:
                  // there is nothing to settle on one.
                  const badge80 = b.soldPct >= 80 && !b.settled && (b.status === "counter" || b.status === "vending");
                  return (
                    <tr key={b.bookNumber} className="clickable" onClick={() => openBookActions(b.bookNumber)}>
                      <td>{b.bookNumber}</td>
                      <td>{b.gameNumber || "—"}</td>
                      <td>{b.gameName || "Untitled Game"}</td>
                      <td>${b.price}</td>
                      <td>
                        {b.status}
                        {badge80 && <span className="badge-80">80%+</span>}
                        {b.settled && <span className="badge-settled">SET</span>}
                      </td>
                      <td>{b.dateReceived ? fmtDate(b.dateReceived) : "—"}</td>
                      <td>{b.soldPct}%</td>
                      {role === "OWNER" && (
                        <td>
                          <button
                            className="btn btn-ghost btn-sm"
                            aria-label={`Edit ${bookLabel(b)}`}
                            onClick={(e) => {
                              // The row behind it opens the book's own sheet.
                              e.stopPropagation();
                              setEditing({ bookNumber: b.bookNumber });
                            }}
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {books.length === 0 && (
            <div className="empty-state">
              <span className="glyph">&#128269;</span>
              <p>No books match.</p>
            </div>
          )}
        </div>
      </div>
      {editing && <EditTicketModal target={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

const REPORT_TABS = [
  ["monthly", "Monthly"],
  ["summary", "Summary"],
  ["received", "Received"],
  ["active", "Active"],
  ["top", "Top Selling — 30 Days"],
  ["settled", "Settled (On Counter)"],
  ["returned", "Returned"],
  ["gone", "Recently Removed"],
] as const;

export function ReportsPanel() {
  const { data } = useLottery();
  const [tab, setTab] = useState<(typeof REPORT_TABS)[number][0]>("summary");

  let head: React.ReactNode = null;
  let rows: React.ReactNode[] = [];

  if (tab === "summary") {
    head = (
      <tr>
        <th>Game #</th>
        <th>Name</th>
        <th>Price</th>
        <th>Received</th>
        <th>Activated</th>
        <th>Settled</th>
      </tr>
    );
    rows = gameSummaries(data).map((g) => (
      <tr key={g.gameNumber + g.gameName}>
        <td>{g.gameNumber}</td>
        <td>{g.gameName}</td>
        <td>${g.price}</td>
        <td>{g.received}</td>
        <td>{g.activated}</td>
        <td>{g.settled}</td>
      </tr>
    ));
  } else if (tab === "received") {
    head = (
      <tr>
        <th>Book #</th>
        <th>Game #</th>
        <th>Name</th>
        <th>Received</th>
        <th>Value</th>
      </tr>
    );
    rows = data.books
      .filter((b) => b.dateReceived)
      .sort((a, b) => String(b.dateReceived).localeCompare(String(a.dateReceived)))
      .map((b) => (
        <tr key={b.bookNumber}>
          <td>{b.bookNumber}</td>
          <td>{b.gameNumber || "—"}</td>
          <td>{b.gameName || "Untitled Game"}</td>
          <td>{fmtDate(b.dateReceived)}</td>
          <td>{lottoMoney(b.totalValue)}</td>
        </tr>
      ));
  } else if (tab === "active") {
    head = (
      <tr>
        <th>Book #</th>
        <th>Where</th>
        <th>Game #</th>
        <th>Name</th>
        <th>Activated</th>
        <th>Sold</th>
        <th>Left</th>
      </tr>
    );
    rows = activeBooks(data).map((b) => {
      const sold = currentPosition(b);
      const left = Math.max(0, (b.ticketCount || 0) - sold);
      return (
        <tr key={b.bookNumber}>
          <td>{b.bookNumber}</td>
          <td>{whereLabel(b)}</td>
          <td>{b.gameNumber || "—"}</td>
          <td>{b.gameName || "Untitled Game"}</td>
          <td>{b.dateActivated ? fmtDate(b.dateActivated) : "—"}</td>
          <td>{sold}</td>
          <td>{left}</td>
        </tr>
      );
    });
  } else if (tab === "top") {
    head = (
      <tr>
        <th>Rank</th>
        <th>Game #</th>
        <th>Name</th>
        <th>Price</th>
        <th>Total Sold</th>
      </tr>
    );
    rows = topSellingGames30(data).map((g, i) => (
      <tr key={g.gameNumber + g.gameName}>
        <td className="rank">#{i + 1}</td>
        <td>{g.gameNumber}</td>
        <td>{g.gameName}</td>
        <td>${g.price}</td>
        <td>{lottoMoney(g.total)}</td>
      </tr>
    ));
  } else if (tab === "settled") {
    head = (
      <tr>
        <th>Book #</th>
        <th>Where</th>
        <th>Activated</th>
        <th>Sold</th>
        <th>Left</th>
        <th>Sold %</th>
      </tr>
    );
    rows = activeBooks(data).map((b) => {
      const sold = currentPosition(b);
      const total = b.ticketCount || 0;
      const left = Math.max(0, total - sold);
      const pct = soldPctOf(b);
      return (
        <tr key={b.bookNumber}>
          <td>
            {b.bookNumber}
            {pct >= 80 && !b.settled && <span className="badge-80">80%+</span>}
            {b.settled && <span className="badge-settled">SETTLED</span>}
          </td>
          <td>{whereLabel(b)}</td>
          <td>{b.dateActivated ? fmtDate(b.dateActivated) : "—"}</td>
          <td>{sold}</td>
          <td>{left}</td>
          <td>
            <span className="progress-track">
              <span className={`progress-fill${pct >= 80 ? " high" : ""}`} style={{ width: `${pct}%` }} />
            </span>{" "}
            {pct}%
          </td>
        </tr>
      );
    });
  }

  return (
    <section className="office-panel active" id="office-reports">
      {isReportsStale(data) && (
        <div className="alert-banner">
          <span>&#9888;</span>
          <span>Today&apos;s scratch-off readings haven&apos;t been entered yet — Summary and Settled figures may be out of date.</span>
        </div>
      )}
      <div className="liability-strip">
        <div className="lbl">Total Lottery Liability / Exposure</div>
        <div className="amt">{lottoMoney(totalLiability(data))}</div>
        <div className="sub">Unsold ticket value across every active &amp; safe book</div>
      </div>
      <div className="pill-tabs">
        {REPORT_TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "monthly" ? (
        <MonthlyLottery />
      ) : tab === "returned" ? (
        <ReturnedBooks />
      ) : tab === "gone" ? (
        <RecentlyRemoved />
      ) : (
      <div className="card">
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table">
              <thead>{head}</thead>
              <tbody>{rows}</tbody>
            </table>
          </div>
          {rows.length === 0 && (
            <div className="empty-state">
              <span className="glyph">&#128202;</span>
              <p>Nothing to show yet.</p>
            </div>
          )}
        </div>
      </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------
   What left the rack, and by which door
--------------------------------------------------------- */

/**
 * Recently Removed.
 *
 * Two kinds of leaving in one list, because a manager scanning it is asking
 * one question — what has gone out of this store lately — and the useful
 * answer is the one that shows both and says which was which.
 *
 *   L  went back to the lottery. The store is credited for what was unsold.
 *   R  was removed here, by a person, and nothing came back for it.
 *
 * An R row is the one worth a second look, so it carries who did it, when,
 * and whatever reason they typed. Taking a book out no longer deletes it,
 * which is what makes that possible at all: before, a removed book left no
 * trace to put in this list.
 */
function RecentlyRemoved() {
  const { data, actions, showToast } = useLottery();
  const [only, setOnly] = useState<"all" | "lotto" | "removed">("all");
  const [purging, setPurging] = useState<string | null>(null);

  const all = useMemo(() => goneBooks(data), [data]);
  const rows = useMemo(() => (only === "all" ? all : all.filter((g) => g.how === only)), [all, only]);

  const removedCount = all.filter((g) => g.how === "removed").length;
  const removedValue = all.filter((g) => g.how === "removed").reduce((t, g) => t + g.totalValue - g.soldValue, 0);
  const creditValue = all.filter((g) => g.how === "lotto").reduce((t, g) => t + g.credit, 0);
  const target = purging ? data.removedBooks.find((b) => b.bookNumber === purging) : undefined;

  if (all.length === 0) {
    return (
      <div className="empty-state">
        <span className="glyph">&#8617;</span>
        <p>Nothing has left the rack yet.</p>
        <p className="footer-note">
          Books that go back to the lottery and books taken out of the system both land here, marked L and R.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="lm-figs">
        <Fig k="Left the rack" v={String(all.length)} hero />
        <Fig k="Back to lottery (L)" v={String(all.length - removedCount)} />
        <Fig k="Removed here (R)" v={String(removedCount)} />
        <Fig k="Credited by the lottery" v={lottoMoney(creditValue)} />
        <Fig k="Written off by removal" v={lottoMoney(removedValue)} hero />
      </div>

      <div className="pill-tabs sub">
        {([["all", "Both"], ["lotto", "L — back to lottery"], ["removed", "R — removed here"]] as const).map(
          ([key, label]) => (
            <button key={key} className={only === key ? "active" : ""} onClick={() => setOnly(key)}>
              {label}
            </button>
          )
        )}
      </div>

      <div className="card">
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                {/* Seven columns, not nine. The game name sits under the
                    book number and the sold count under the value left in
                    it, because a table that needs a sideways scroll to show
                    who removed a book is a table nobody reads that column
                    of. */}
                <tr>
                  <th className="left">Went</th>
                  <th className="left gone-book">Book</th>
                  <th>Price</th>
                  <th>Still in it</th>
                  <th>Back $</th>
                  <th className="left">Who / why</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((g) => {
                  const mark = goneMark(g);
                  return (
                    <tr key={`${g.how}-${g.bookNumber}`}>
                      <td className="left">
                        <span className={`gone-mark gone-${g.how}`} title={g.how === "lotto" ? "Returned to the lottery" : "Removed from the system"}>
                          {mark}
                        </span>
                        {g.on ? fmtDate(g.on) : <span className="rflag">no date</span>}
                      </td>
                      <td className="left gone-book">
                        <span className="gone-no">{bookLabel({ gameNumber: g.gameNumber, bookNumber: g.bookNumber })}</span>
                        <span className="gone-game">{g.gameName}</span>
                      </td>
                      <td>
                        <span className={`flag ${tierClass(g.price)}`}>${g.price}</span>
                      </td>
                      <td>
                        {lottoMoney(g.totalValue - g.soldValue)}
                        <span className="hint">
                          {g.sold}/{g.ticketCount} sold
                        </span>
                      </td>
                      <td>{g.how === "lotto" ? lottoMoney(g.credit) : <span className="quiet-dash">—</span>}</td>
                      <td className="left gone-why">
                        {g.how === "removed" ? (
                          <>
                            <span className="gone-who">{g.removedBy || "unknown account"}</span>
                            {g.removedReason ? <span className="gone-reason">{g.removedReason}</span> : null}
                          </>
                        ) : (
                          <span className="quiet-dash">—</span>
                        )}
                      </td>
                      <td className="gone-acts">
                        {g.how === "removed" && (
                          <>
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
                            {/* The only step that destroys the record, and
                                so the only one behind the manager PIN. */}
                            <button
                              className="btn btn-ghost btn-sm danger"
                              title="Delete this book and its record for good — needs the manager PIN"
                              onClick={() => setPurging(g.bookNumber)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="helper-inline">
            An <b>L</b> book went back to the lottery and the store was credited for the tickets still in it. An{" "}
            <b>R</b> book was taken out here — it comes off the shelf value and nothing comes back for it, which is
            why the account that did it is kept on the row. Putting one back costs nothing;{" "}
            <b>Delete</b> wipes the book and its record for good, and that is the step the manager PIN guards.
          </p>
        </div>
      </div>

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
    </>
  );
}

/* ---------------------------------------------------------
   What went back
--------------------------------------------------------- */

// A returned book leaves the inventory walk and used to leave the screen
// with it — findable only behind a "show all" checkbox on another panel. A
// book that went back to the lottery is not a book that stopped existing.
function ReturnedBooks() {
  const { data } = useLottery();
  const rows = useMemo(() => returnedBooks(data), [data]);

  if (rows.length === 0) {
    return (
      <div className="empty-state">
        <span className="glyph">&#8617;</span>
        <p>Nothing has gone back to the lottery yet.</p>
        <p className="footer-note">Returned books stay here once they do, with what was still in them.</p>
      </div>
    );
  }

  const credit = rows.reduce((t, r) => t + r.credit, 0);
  const soldValue = rows.reduce((t, r) => t + r.soldValue, 0);
  const full = rows.filter((r) => r.full).length;

  return (
    <>
      <div className="lm-figs">
        <Fig k="Books returned" v={String(rows.length)} hero />
        <Fig k="In full" v={String(full)} />
        <Fig k="In part" v={String(rows.length - full)} />
        <Fig k="Sold before going back" v={lottoMoney(soldValue)} />
        <Fig k="Value returned" v={lottoMoney(credit)} hero />
      </div>

      <div className="card">
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Returned</th>
                  <th>Book #</th>
                  <th>Game</th>
                  <th>Price</th>
                  <th>Type</th>
                  <th>Sold</th>
                  <th>Sold $</th>
                  <th>Back $</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.bookNumber}>
                    <td>
                      {r.dateReturned ? (
                        fmtDate(r.dateReturned)
                      ) : (
                        /* Marked returned with no date. Shown rather than
                           hidden: a row somebody can fix beats a row that
                           silently is not there. */
                        <span className="rflag">no date</span>
                      )}
                    </td>
                    <td>{r.bookNumber}</td>
                    <td title={r.gameNumber ? `Game #${r.gameNumber}` : undefined}>{r.gameName}</td>
                    <td>
                      <span className={`flag ${tierClass(r.price)}`}>${r.price}</span>
                    </td>
                    <td>{r.full ? "Whole" : "Part"}</td>
                    <td>
                      {r.sold}/{r.ticketCount}
                    </td>
                    <td>{lottoMoney(r.soldValue)}</td>
                    <td>{lottoMoney(r.credit)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td colSpan={4}>
                    {rows.length} book{rows.length === 1 ? "" : "s"}
                  </td>
                  <td />
                  <td>{lottoMoney(soldValue)}</td>
                  <td>{lottoMoney(credit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="helper-inline">
            A returned book comes off the shelf value on the day it goes back, which is why the inventory drops. It is
            not money owed either way — this store settles on what it sold, and tickets that went back were never sold.
          </p>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   A month of lottery
--------------------------------------------------------- */

// What a month looks like once the days are added up.
//
// Built from the same helpers the daily screens use rather than its own
// arithmetic — a monthly total that disagreed with the days it summed would
// be worse than no monthly total at all.
function MonthlyLottery() {
  const { data } = useLottery();
  const months = useMemo(() => lotteryMonths(data), [data]);
  const [month, setMonth] = useState(() => lotteryMonths(data)[0] ?? todayStr().slice(0, 7));
  const r = useMemo(() => lotteryMonthReport(data, month), [data, month]);

  // A month with three days accounted for is not a month anyone should settle
  // on, and saying so is cheaper than letting somebody work it out.
  const thin = r.daysWithActivity > 0 && r.daysWithActivity < r.days.length / 2;

  // A month where more went out in online prizes than came in on online sales
  // is almost never real. It is what a month looks like when somebody has
  // been entering the pays off the terminal report and not the gross beside
  // them — and a report that quietly totals a negative month is no use to
  // anyone. Naming the likely cause is the whole point of noticing.
  const onlineUpsideDown = r.onlineNet < 0;

  return (
    <div className="lm">
      <div className="lm-bar">
        <label className="lm-pick">
          <span>Month</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            {(months.length ? months : [month]).map((m) => (
              <option key={m} value={m}>
                {lotteryMonthReport(data, m).label}
              </option>
            ))}
          </select>
        </label>
        <span className="lm-days">
          {r.daysWithActivity} of {r.days.length} days have activity
        </span>
        <button className="btn btn-sm btn-ghost no-print" onClick={() => window.print()}>
          Print / PDF
        </button>
      </div>

      {thin && (
        <div className="alert-banner">
          <span>&#9888;</span>
          <span>
            Only {r.daysWithActivity} of {r.days.length} days in {r.label} have any figures against them. Anything below
            is a total of what was entered, not of the month.
          </span>
        </div>
      )}

      {onlineUpsideDown && (
        <div className="alert-banner">
          <span>&#9888;</span>
          <span>
            Online comes out at {lottoMoney(r.onlineNet)} for {r.label} — more was paid out than was sold. That usually
            means the online <strong>gross sales</strong> figure is not being entered on the daily report, only the
            pays. Until it is, the total and the commission below are understated.
          </span>
        </div>
      )}

      <div className="lm-figs">
        <Fig k="Online, net" v={lottoMoney(r.onlineNet)} />
        <Fig k="Instant sold" v={lottoMoney(r.instantSales)} />
        <Fig k="Prizes paid" v={lottoMoney(-r.paysInstant)} />
        <Fig k="Total, net" v={lottoMoney(r.total)} hero />
        <Fig k={`Commission ${pctLabel(data.commissionRate)}`} v={lottoMoney(r.commission)} />
        <Fig k="Owed to lottery" v={lottoMoney(r.owed)} hero />
      </div>

      <div className="lm-cols">
        <div className="card">
          <div className="card-head">
            <h3>Books</h3>
            <span className="row-value">{r.received.count} in</span>
          </div>
          <div className="card-body">
            <Row k="Received" v={`${r.received.count} · ${lottoMoney(r.received.value)}`} />
            <Row k="Activated" v={String(r.activated)} />
            <Row k="Sold out" v={String(r.soldOut)} />
            <Row k="Returned in full" v={`${r.returnedFull.count} · ${lottoMoney(r.returnedFull.value)}`} />
            <Row k="Returned in part" v={`${r.returnedPartial.count} · ${lottoMoney(r.returnedPartial.value)}`} />
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Inventory</h3>
            <span className="row-value">{lottoMoney(r.endInventory - r.beginInventory)}</span>
          </div>
          <div className="card-body">
            <Row k={`Start of ${r.label}`} v={lottoMoney(r.beginInventory)} />
            <Row k="End" v={lottoMoney(r.endInventory)} />
            <Row k="Movement" v={lottoMoney(r.endInventory - r.beginInventory)} />
            {r.free > 0 && <Row k="Free-book tickets" v={`${lottoMoney(r.free)} — not settled`} />}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>What sold</h3>
          <span className="row-value">{r.games.length} games</span>
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Game</th>
                  <th>Name</th>
                  <th>Price</th>
                  <th>Tickets</th>
                  <th>Sold</th>
                </tr>
              </thead>
              <tbody>
                {r.games.map((g) => (
                  <tr key={`${g.gameNumber}-${g.gameName}-${g.price}`}>
                    <td>{g.gameNumber}</td>
                    <td>{g.gameName}</td>
                    <td>
                      <span className={`flag ${tierClass(g.price)}`}>${g.price}</span>
                    </td>
                    <td>{g.tickets}</td>
                    <td>{lottoMoney(g.dollars)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.games.length === 0 && <div className="empty-state"><p>No tickets sold in {r.label}.</p></div>}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Day by day</h3>
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Online</th>
                  <th>Instant sold</th>
                  <th>Prizes</th>
                  <th>Total</th>
                  <th>Received</th>
                </tr>
              </thead>
              <tbody>
                {r.days
                  .filter(
                    (d) =>
                      d.total !== 0 ||
                      d.instantSales !== 0 ||
                      d.paysInstant !== 0 ||
                      d.receivedValue !== 0 ||
                      d.activated !== 0
                  )
                  .map((d) => (
                    <tr key={d.date}>
                      <td>{fmtDate(d.date)}</td>
                      <td>{lottoMoney(d.onlineNet)}</td>
                      <td>{lottoMoney(d.instantSales)}</td>
                      <td>{d.paysInstant ? lottoMoney(-d.paysInstant) : "—"}</td>
                      <td>{lottoMoney(d.total)}</td>
                      <td>{d.receivedValue ? lottoMoney(d.receivedValue) : "—"}</td>
                    </tr>
                  ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>{r.label}</td>
                  <td>{lottoMoney(r.onlineNet)}</td>
                  <td>{lottoMoney(r.instantSales)}</td>
                  <td>{lottoMoney(-r.paysInstant)}</td>
                  <td>{lottoMoney(r.total)}</td>
                  <td>{lottoMoney(r.received.value)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function Fig({ k, v, hero }: { k: string; v: string; hero?: boolean }) {
  return (
    <div className={`lm-fig${hero ? " hero" : ""}`}>
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="field-row readonly">
      <label>{k}</label>
      <span className="row-value">{v}</span>
    </div>
  );
}

/* ---------------------------------------------------------
   How many vending machines this store runs.
--------------------------------------------------------- */
// Lives in the Office rather than the daily screen: it's a property of the
// store, set once, not something a clerk changes mid-count.
function VendingMachineSetting() {
  const { data, actions, showToast } = useLottery();
  const count = Math.max(1, data.vendingMachines || 1);
  const [busy, setBusy] = useState(false);

  async function setCount(next: number) {
    if (next < 1 || next > 20 || next === count) return;
    // Removing a machine would strand any books sitting in it — they'd stay
    // "in vending" with no tab to reach them.
    if (next < count) {
      const stranded = data.books.filter((b) => b.status === "vending" && (b.vendingMachine ?? 1) > next);
      if (stranded.length > 0) {
        showToast(
          `Machine ${count} still has ${stranded.length} book${stranded.length === 1 ? "" : "s"} in it. Move or sell them out first.`
        );
        return;
      }
    }
    setBusy(true);
    const ok = await actions.setVendingMachines(next);
    setBusy(false);
    if (ok) showToast(next === 1 ? "Back to one vending machine" : `${next} vending machines`);
  }

  return (
    <div className="card">
      <div className="card-head">
        <h3>Vending machines</h3>
        <span className="row-value">{count}</span>
      </div>
      <div className="card-body">
        <div className="stepper-row">
          <button className="stepper-btn" disabled={busy || count <= 1} onClick={() => setCount(count - 1)} aria-label="One fewer machine">
            &minus;
          </button>
          <span className="stepper-value">{count}</span>
          <button className="stepper-btn" disabled={busy || count >= 20} onClick={() => setCount(count + 1)} aria-label="One more machine">
            +
          </button>
        </div>
        <p className="helper-inline">
          {count === 1
            ? "One machine, so Vending is a single list. Add another and each gets its own tab with its own count."
            : `Vending shows ${count} tabs, one per machine. Books are counted per machine so two machines never pool into one number.`}
        </p>
        {count > 1 && (
          <ul className="row-list">
            {Array.from({ length: count }, (_, i) => i + 1).map((m) => {
              const n = data.books.filter((b) => b.status === "vending" && (b.vendingMachine ?? 1) === m).length;
              return (
                <li key={m} className="row-item">
                  <div className="row-top">
                    <span className="row-game">
                      <span className="gname">Machine {m}</span>
                    </span>
                    <span className="row-value">
                      {n} book{n === 1 ? "" : "s"}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   The store's scratch-off catalog.
--------------------------------------------------------- */
// Filling this in once is what makes scanning a two-second job: with the game
// on file, a scan knows the name, the price and the book size, so the clerk
// only says where it's going. Without it they type three fields on the first
// book of every game.
//
// It's typed rather than looked up because no state lottery publishes a
// machine-readable game list — Pennsylvania's site refuses automated requests
// outright — so the store's own order paperwork is the authoritative source.
function GameCatalogPanel({ onEdit }: { onEdit: (gameNumber: string) => void }) {
  const { data, role, actions, showToast } = useLottery();
  const [open, setOpen] = useState(false);
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const games = Object.values(data.games);

  const parsed = useMemo(() => parseGameRows(paste), [paste]);

  async function save() {
    if (parsed.rows.length === 0) return;
    setBusy(true);
    const d = await actions.saveGames(parsed.rows);
    setBusy(false);
    if (!d) return;
    setPaste("");
    showToast(`${d.saved} game${d.saved === 1 ? "" : "s"} saved${d.rejected ? `, ${d.rejected} skipped` : ""}`);
  }

  return (
    <div className="card">
      <div className="card-head">
        <h3>Game catalog</h3>
        <span className="row-value">{games.length}</span>
      </div>
      <div className="card-body">
        <p className="helper-inline">
          Games on file fill themselves in when a ticket is scanned — name, price and book size — so the person at the
          counter only taps where the book is going. Games also get added automatically the first time one is entered by
          hand.
        </p>

        {!open ? (
          <button className="btn btn-gold btn-block" onClick={() => setOpen(true)}>
            Add games in bulk
          </button>
        ) : (
          <>
            <div className="form-field">
              <label>Paste from your order sheet</label>
              <textarea
                rows={7}
                value={paste}
                disabled={busy}
                placeholder={"1801, The Wizard of Oz, 1, 300\n1747, Jurassic Park, 10, 50"}
                onChange={(e) => setPaste(e.target.value)}
              />
              <p className="helper-inline">
                One game a line: <strong>game number, name, price, tickets in book</strong>. Commas or tabs both work,
                so a spreadsheet column pastes straight in.
              </p>
            </div>

            {paste.trim() !== "" && (
              <div className="findings">
                <div className={`finding finding-${parsed.bad.length > 0 ? "warning" : "info"}`}>
                  <div className="finding-title">
                    {parsed.rows.length} game{parsed.rows.length === 1 ? "" : "s"} ready
                    {parsed.bad.length > 0 ? `, ${parsed.bad.length} line${parsed.bad.length === 1 ? "" : "s"} unreadable` : ""}
                  </div>
                  {parsed.rows.length > 0 && (
                    <div className="finding-detail">
                      {parsed.rows.slice(0, 3).map((r) => `${r.gameNumber} ${r.gameName} $${r.price} x${r.ticketCount}`).join(" · ")}
                      {parsed.rows.length > 3 ? ` · +${parsed.rows.length - 3} more` : ""}
                    </div>
                  )}
                  {parsed.bad.length > 0 && (
                    <div className="finding-action">Skipping: {parsed.bad.slice(0, 3).join(" · ")}</div>
                  )}
                </div>
              </div>
            )}

            <div className="toolbar-actions" style={{ marginTop: 10 }}>
              <button className="btn btn-primary btn-sm" disabled={busy || parsed.rows.length === 0} onClick={save}>
                {busy ? "Saving…" : `Save ${parsed.rows.length || ""} game${parsed.rows.length === 1 ? "" : "s"}`}
              </button>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setOpen(false); setPaste(""); }}>
                Cancel
              </button>
            </div>
          </>
        )}

        {games.length > 0 && (
          <div className="table-scroll" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th className="left">Game</th>
                  <th className="left">Name</th>
                  <th>Price</th>
                  <th>Tickets</th>
                  {role === "OWNER" && <th aria-label="Edit" />}
                </tr>
              </thead>
              <tbody>
                {games
                  .slice()
                  .sort((a, b) => a.gameNumber.localeCompare(b.gameNumber))
                  .map((g) => (
                    <tr key={g.gameNumber}>
                      <td className="left">{g.gameNumber}</td>
                      <td className="left">{g.gameName || "—"}</td>
                      <td>${g.price}</td>
                      <td>{g.ticketCount}</td>
                      {role === "OWNER" && (
                        <td>
                          <button
                            className="btn btn-ghost btn-sm"
                            aria-label={`Edit game ${g.gameNumber}`}
                            onClick={() => onEdit(g.gameNumber)}
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

interface GameRow {
  gameNumber: string;
  gameName: string;
  price: number;
  ticketCount: number;
}

// Tolerant on purpose: this gets pasted from a spreadsheet, an email, or typed
// by hand, and rejecting the whole block over one bad line would be useless.
// Each line stands or falls on its own and the caller is told which failed.
export function parseGameRows(text: string): { rows: GameRow[]; bad: string[] } {
  const rows: GameRow[] = [];
  const bad: string[] = [];
  const seen = new Set<string>();

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/\t|,/).map((p) => p.trim());
    if (parts.length < 4) {
      bad.push(line.slice(0, 30));
      continue;
    }
    const gameNumber = parts[0].replace(/\D/g, "");
    const gameName = parts.slice(1, parts.length - 2).join(", ").trim();
    const price = Number(parts[parts.length - 2].replace(/[^0-9.]/g, ""));
    const ticketCount = Math.round(Number(parts[parts.length - 1].replace(/[^0-9]/g, "")));

    if (!gameNumber || !Number.isFinite(price) || price <= 0 || !Number.isFinite(ticketCount) || ticketCount <= 0) {
      bad.push(line.slice(0, 30));
      continue;
    }
    // A repeated game number in one paste would save twice; keep the last.
    if (seen.has(gameNumber)) {
      const i = rows.findIndex((r) => r.gameNumber === gameNumber);
      if (i >= 0) rows.splice(i, 1);
    }
    seen.add(gameNumber);
    rows.push({ gameNumber, gameName, price, ticketCount });
  }
  return { rows, bad };
}
