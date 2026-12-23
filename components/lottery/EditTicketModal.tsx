"use client";

import { useState } from "react";
import { useLottery } from "./context";
import { Overlay } from "./primitives";
import { digitsOnly, bookLabel, lottoMoney } from "@/lib/lottery/logic";
import { planCorrection } from "@/lib/lottery/correctGame";

export type EditTarget = { bookNumber: string } | { gameNumber: string };

/** Mounted only while open, so it always starts from what is on file now. */
export function EditTicketModal({ target, onClose }: { target: EditTarget; onClose: () => void }) {
  const { data, actions, showToast } = useLottery();
  const book = "bookNumber" in target ? data.books.find((b) => b.bookNumber === target.bookNumber) : undefined;
  const gameNumber = "gameNumber" in target ? target.gameNumber : (book?.gameNumber ?? "");
  const was = book ?? data.games[gameNumber];

  const [gameName, setGameName] = useState(was?.gameName ?? "");
  const [price, setPrice] = useState(was ? String(was.price) : "");
  const [ticketCount, setTicketCount] = useState(was ? String(was.ticketCount) : "");
  const [busy, setBusy] = useState(false);

  if (!was) return null;

  const to = { gameName: gameName.trim(), price: Number(price) || 0, ticketCount: Number(ticketCount) || 0 };
  const plan = planCorrection(data.books, { gameNumber, bookNumber: book?.bookNumber }, was.ticketCount, to);
  const others = plan.ok ? plan.books.filter((b) => b.bookNumber !== book?.bookNumber).length : 0;

  async function save() {
    setBusy(true);
    const ok = await actions.correctTicket({ ...to, ...(book ? { bookNumber: book.bookNumber } : { gameNumber }) });
    setBusy(false);
    if (!ok) return;
    showToast(`${book ? bookLabel(book) : `Game ${gameNumber}`} is now $${to.price} a ticket, ${to.ticketCount} in a book`);
    onClose();
  }

  return (
    <Overlay open onClose={onClose} title={book ? `Edit ${bookLabel(book)}` : `Edit game ${gameNumber}`}>
      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="et-name">Game Name</label>
          <input id="et-name" type="text" value={gameName} onChange={(e) => setGameName(e.target.value)} />
        </div>
        <div className="form-row2">
          <div className="form-field">
            <label htmlFor="et-price">Price / Ticket</label>
            <input
              id="et-price"
              className="no-spin"
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(digitsOnly(e.target.value))}
            />
          </div>
          <div className="form-field">
            <label htmlFor="et-count">Tickets / Book</label>
            <input
              id="et-count"
              className="no-spin"
              inputMode="numeric"
              value={ticketCount}
              onChange={(e) => setTicketCount(digitsOnly(e.target.value))}
            />
          </div>
        </div>
      </div>
      <p className="helper-inline">
        A full book comes to <strong>{lottoMoney(to.price * to.ticketCount)}</strong>. Check the tickets in a book too:
        it usually changes with the price.
      </p>
      {/* Said before it is done: this moves days that are already finished. */}
      <p className="helper-inline">
        {gameNumber
          ? `This corrects game ${gameNumber}${others > 0 ? ` and ${others} ${book ? "other " : ""}book${others === 1 ? "" : "s"} of it still in the store` : ""}. `
          : ""}
        Tickets already counted as sold are re-figured at the new price, on past days too.
      </p>
      {!plan.ok && price !== "" && ticketCount !== "" && <p className="newstore-bad">{plan.error}</p>}
      <button className="btn btn-primary btn-block" disabled={busy || !plan.ok} onClick={() => void save()}>
        {busy ? "Saving…" : "Save changes"}
      </button>
    </Overlay>
  );
}
