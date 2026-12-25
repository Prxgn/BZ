"use client";

import { useMemo, useState } from "react";
import { resolveTicketScan } from "@/lib/lottery/scan/parse";
import { bookLabel, fmtDate, lottoMoney, safeBooks, tierClass, wholeBookProblem } from "@/lib/lottery/logic";
import { useLottery } from "./context";
import { Overlay } from "./primitives";

/**
 * WB — selling a whole book.
 *
 * Opened from the Counter, because that is where a sale is recorded and
 * where the result has to show. It lists the safe, since a whole book is
 * always one nobody had opened yet: pick it, read back what is about to be
 * counted, press once.
 *
 * Two screens and not one tap on the list. The press adds the whole value
 * of a pack to the day's sales — $300, $600 — and the row under a thumb in
 * a long list is the wrong one often enough that the amount should be read
 * before it is counted.
 */
export function WholeBookModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, selectedDate, actions, showToast } = useLottery();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const books = useMemo(() => {
    const here = safeBooks(data).filter((b) => wholeBookProblem(b, selectedDate) === null);
    const term = search.trim().toLowerCase();
    if (!term) return here;
    /* A scanner pointed at the pack types the ticket's whole barcode into
       the box, which is neither the book number nor the game. Read it the
       way the counter does, so scanning the book finds the book. */
    const scanned = /^\d{8,}$/.test(term)
      ? resolveTicketScan(term, data.lotteryState, data.books, data.scanProfile, data.scanLayouts)
      : null;
    if (scanned?.bookNumber) {
      const hit = here.filter((b) => b.bookNumber === scanned.bookNumber);
      if (hit.length) return hit;
    }
    return here.filter(
      (b) =>
        bookLabel(b).toLowerCase().includes(term) ||
        b.bookNumber.toLowerCase().includes(term) ||
        (b.gameNumber || "").toLowerCase().includes(term) ||
        (b.gameName || "").toLowerCase().includes(term)
    );
  }, [data, search, selectedDate]);

  const book = chosen ? data.books.find((b) => b.bookNumber === chosen) ?? null : null;
  const close = () => {
    setChosen(null);
    setSearch("");
    onClose();
  };

  if (!open) return null;

  if (book) {
    const problem = wholeBookProblem(book, selectedDate);
    return (
      <Overlay open onClose={close} title="Sell the whole book">
        <div className="pin-what">
          <strong>{bookLabel(book)}</strong> — {book.gameName || "Untitled Game"}
          <span className="pin-what-sub">
            {book.ticketCount} tickets at ${book.price} — <b>{lottoMoney(book.totalValue)}</b> is added to instant sales
            for {fmtDate(selectedDate)}.
          </span>
        </div>
        <ul className="wb-steps">
          <li>It leaves the safe and is activated on this day.</li>
          <li>Every ticket in it is counted as sold.</li>
          <li>
            It shows on the Counter marked <span className="badge-wb">WB</span>, with no box number.
          </li>
        </ul>
        {problem && <p className="helper-inline warn">{problem}</p>}
        <button
          className="btn btn-gold btn-block"
          disabled={busy || !!problem}
          onClick={async () => {
            setBusy(true);
            try {
              const ok = await actions.sellWholeBook(book.bookNumber, selectedDate);
              if (!ok) return;
              showToast(`${bookLabel(book)} sold as a whole book — ${lottoMoney(book.totalValue)}`);
              close();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : `Sell whole book — ${lottoMoney(book.totalValue)}`}
        </button>
        <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => setChosen(null)}>
          Back to the list
        </button>
        <p className="footer-note">
          Picked the wrong one? Open the book from the Counter and choose Undo whole book. It goes back to the safe.
        </p>
      </Overlay>
    );
  }

  return (
    <Overlay open onClose={close} title="WB — sell a whole book">
      <p className="wb-lead">
        For a book sold all at once, straight from the safe. Pick the book and it is activated and counted as sold today.
      </p>
      <input
        className="search-input"
        placeholder="Search the safe, or scan the book"
        aria-label="Search the safe for the book that was sold"
        style={{ width: "100%", marginBottom: 10 }}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <ul className="row-list">
        {books.map((b) => (
          <li key={b.bookNumber} className="row-item" style={{ cursor: "pointer" }} onClick={() => setChosen(b.bookNumber)}>
            <div className="row-top">
              <span className="row-game">
                <span className={`flag ${tierClass(b.price)}`}>${b.price}</span>
                <span className="gname">{b.gameName || "Untitled Game"}</span>
              </span>
              <span className="row-value">{lottoMoney(b.totalValue)}</span>
            </div>
            <div className="row-sub">
              <span>{bookLabel(b)}</span>
              <span>Received {fmtDate(b.dateReceived)}</span>
            </div>
          </li>
        ))}
      </ul>
      {books.length === 0 && (
        <div className="empty-state">
          <span className="glyph">&#128274;</span>
          <p>No matching books in the Safe.</p>
        </div>
      )}
    </Overlay>
  );
}
