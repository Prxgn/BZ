"use client";

import { useEffect, useMemo, useState } from "react";
import { useLottery } from "./context";
import { Overlay } from "./primitives";
import { bookLabel, digitsOnly, fmtDate, lottoMoney, safeBooks, tierClass } from "@/lib/lottery/logic";
import { localToday } from "@/lib/lottery/dates";
import type { LotteryStateCode } from "@/lib/lottery/types";

const LOTTERY_STATE_LABELS: Record<LotteryStateCode, string> = {
  FL: "Florida",
  GA: "Georgia",
  IL: "Illinois",
  KY: "Kentucky",
  NJ: "New Jersey",
  PA: "Pennsylvania",
  OTHER: "Other / not listed",
};

export function ReceiveModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, selectedDate, actions, showToast } = useLottery();
  const [gameNumber, setGameNumber] = useState("");
  const [bookNumber, setBookNumber] = useState("");
  const [gameName, setGameName] = useState("");
  const [price, setPrice] = useState("");
  const [ticketCount, setTicketCount] = useState("");
  const [totalValue, setTotalValue] = useState("");
  const [touchedTotal, setTouchedTotal] = useState(false);

  const known = gameNumber ? data.games[gameNumber.trim()] : undefined;
  const autoTotal = (Number(price) || 0) * (Number(ticketCount) || 0);

  function reset() {
    setGameNumber("");
    setBookNumber("");
    setGameName("");
    setPrice("");
    setTicketCount("");
    setTotalValue("");
    setTouchedTotal(false);
  }

  function onGameNumberBlur() {
    if (known) {
      setGameName(known.gameName || "");
      setPrice(String(known.price ?? ""));
      setTicketCount(String(known.ticketCount ?? ""));
    }
  }

  async function submit() {
    if (!bookNumber.trim()) {
      showToast("Enter a book number");
      return;
    }
    const p = Number(price) || 0;
    const tc = Number(ticketCount) || 0;
    const tv = touchedTotal && totalValue !== "" ? Number(totalValue) : p * tc;
    const ok = await actions.receiveBook({
      bookNumber: bookNumber.trim(),
      gameNumber: gameNumber.trim(),
      gameName: gameName.trim(),
      price: p,
      ticketCount: tc,
      totalValue: tv,
      dateReceived: selectedDate,
    });
    if (!ok) return;
    showToast(`${bookNumber.trim()} added to Safe`);
    reset();
    onClose();
  }

  return (
    <Overlay open={open} onClose={onClose} title="Receive Books">
      <div className="form-grid">
        <div className="form-field">
          <label>Game Number</label>
          <input type="text" placeholder="e.g. 1640" value={gameNumber} onChange={(e) => setGameNumber(e.target.value)} onBlur={onGameNumberBlur} />
          {known && (
            <div className="game-badge show">
              ✓ {known.gameName || "Known game"} — ${known.price}/ticket, {known.ticketCount} tickets
            </div>
          )}
        </div>
        <div className="form-field">
          <label>Book Number</label>
          <input type="text" placeholder="e.g. 1640-0092869" value={bookNumber} onChange={(e) => setBookNumber(e.target.value)} />
        </div>
        <div className="form-field">
          <label>Game Name</label>
          <input type="text" placeholder="e.g. Bonus Blowout" value={gameName} onChange={(e) => setGameName(e.target.value)} />
        </div>
        <div className="form-row2">
          <div className="form-field">
            <label>Price / Ticket</label>
            {/* Digits only. min="0" governs the spinner and form validation,
                not the keyboard — "-1" can still be typed into a number box,
                and a book priced at -$1 makes its value, its sales and the
                store's inventory figure all negative. */}
            <input
              type="number"
              step="1"
              min="1"
              inputMode="numeric"
              className="no-spin"
              placeholder="20"
              value={price}
              onChange={(e) => setPrice(digitsOnly(e.target.value))}
            />
          </div>
          <div className="form-field">
            <label>Tickets / Book</label>
            <input
              type="number"
              step="1"
              min="1"
              inputMode="numeric"
              className="no-spin"
              placeholder="30"
              value={ticketCount}
              onChange={(e) => setTicketCount(digitsOnly(e.target.value))}
            />
          </div>
        </div>
        <div className="form-field">
          <label>
            Total Value <span style={{ textTransform: "none", fontWeight: 400, color: "var(--ink-soft)" }}>{autoTotal ? `= ${lottoMoney(autoTotal)}` : ""}</span>
          </label>
          <input
            type="number"
            step="1"
            min="0"
            inputMode="numeric"
            className="no-spin"
            placeholder="auto: price × tickets"
            value={touchedTotal ? totalValue : autoTotal || ""}
            onChange={(e) => {
              setTouchedTotal(true);
              // Digits only: a book's value is price x tickets, both whole.
              setTotalValue(digitsOnly(e.target.value));
            }}
          />
        </div>
      </div>
      <button className="btn btn-primary btn-block" onClick={submit}>
        Add to Safe
      </button>
    </Overlay>
  );
}

function BookRow({ book, right, onClick }: { book: ReturnType<typeof safeBooks>[number]; right: React.ReactNode; onClick: () => void }) {
  return (
    <li className="row-item" style={{ cursor: "pointer" }} onClick={onClick}>
      <div className="row-top">
        <span className="row-game">
          {book.status === "returned" && <span className="rflag">R</span>}
          <span className={`flag ${tierClass(book.price)}`}>${book.price}</span>
          <span className="gname">{book.gameName || "Untitled Game"}</span>
        </span>
        <span className="row-value">{lottoMoney(book.totalValue)}</span>
      </div>
      <div className="row-sub">
        <span>{bookLabel(book)}</span>
        {right}
      </div>
    </li>
  );
}

export function ActivateModal({
  open,
  onClose,
  target = "counter",
  machine,
}: {
  open: boolean;
  onClose: () => void;
  target?: "counter" | "vending" | "free";
  machine?: number;
}) {
  const { data, selectedDate, actions, showToast } = useLottery();
  const [search, setSearch] = useState("");
  // Which book the activate form is open for. Picking a book doesn't activate
  // it any more — there are three places it could go and a box number to set,
  // and guessing any of that silently is how books end up in the wrong count.
  const [chosen, setChosen] = useState<string | null>(null);

  const books = useMemo(() => {
    const term = search.toLowerCase();
    let b = safeBooks(data);
    if (term)
      b = b.filter(
        (bk) =>
          bookLabel(bk).toLowerCase().includes(term) ||
          bk.bookNumber.toLowerCase().includes(term) ||
          (bk.gameNumber || "").toLowerCase().includes(term) ||
          (bk.gameName || "").toLowerCase().includes(term)
      );
    return b;
  }, [data, search]);

  const book = chosen ? data.books.find((b) => b.bookNumber === chosen) ?? null : null;

  return (
    <Overlay
      open={open}
      onClose={() => {
        setChosen(null);
        onClose();
      }}
      title={book ? `Activate ${bookLabel(book)}` : "Activate a book"}
    >
      {book ? (
        <ActivateForm
          book={book}
          defaultDate={selectedDate}
          defaultTarget={target}
          defaultMachine={machine}
          machineCount={Math.max(1, data.vendingMachines || 1)}
          onBack={() => setChosen(null)}
          onActivate={async (where, date, slot, m) => {
            const ok = await actions.activateBook(book.bookNumber, date, where, m);
            if (!ok) return;
            if (slot !== null) await actions.setBookSlot(book.bookNumber, slot);
            showToast(
              `${bookLabel(book)} activated to ${
                where === "free" ? "Free Book" : where === "vending" ? (m && m > 1 ? `Machine ${m}` : "Vending") : "Counter"
              }`
            );
            setChosen(null);
            onClose();
          }}
        />
      ) : (
        <>
          <input
            className="search-input"
            placeholder="Search safe inventory..."
            style={{ width: "100%", marginBottom: 10 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="row-list">
            {books.map((b) => (
              <BookRow key={b.bookNumber} book={b} right={<span>Received {fmtDate(b.dateReceived)}</span>} onClick={() => setChosen(b.bookNumber)} />
            ))}
          </ul>
          {books.length === 0 && (
            <div className="empty-state">
              <span className="glyph">&#128274;</span>
              <p>No matching books in the Safe.</p>
            </div>
          )}
        </>
      )}
    </Overlay>
  );
}

// The activate form itself: which book, when, which box, and where it's going.
//
// Counter is what you get by leaving both boxes alone, because that's where
// most books go — the two checkboxes are the exceptions, and naming them as
// exceptions is what stops someone tapping through and landing a book in the
// wrong place.
function ActivateForm({
  book,
  defaultDate,
  defaultTarget,
  defaultMachine,
  machineCount,
  onBack,
  onActivate,
}: {
  book: { bookNumber: string; gameNumber: string; gameName: string; price: number; ticketCount: number; totalValue: number; dateReceived: string; slot: number | null };
  defaultDate: string;
  defaultTarget: "counter" | "vending" | "free";
  defaultMachine?: number;
  machineCount: number;
  onBack: () => void;
  onActivate: (where: "counter" | "vending" | "free", date: string, slot: number | null, machine?: number) => void;
}) {
  const [date, setDate] = useState(defaultDate);
  const [slot, setSlot] = useState(book.slot === null ? "" : String(book.slot));
  const [vending, setVending] = useState(defaultTarget === "vending");
  const [free, setFree] = useState(defaultTarget === "free");
  const [machine, setMachine] = useState(defaultMachine ?? 1);
  const [busy, setBusy] = useState(false);

  // A book can't be both in a machine and given away, so the boxes exclude
  // each other rather than producing a state with no meaning.
  const where: "counter" | "vending" | "free" = free ? "free" : vending ? "vending" : "counter";
  const slotNum = slot.trim() === "" ? null : Number(slot);
  const slotValid = slotNum === null || (Number.isInteger(slotNum) && slotNum >= 1 && slotNum <= 999);
  const dateValid = date !== "" && date <= localToday();

  return (
    <div className="activate-form">
      <div className="activate-head">
        <span className={`flag ${tierClass(book.price)}`}>${book.price}</span>
        <strong>{bookLabel(book)}</strong>
        <span className="activate-game">{book.gameName || "Untitled Game"}</span>
      </div>
      <p className="activate-meta">
        Received {fmtDate(book.dateReceived)} &middot; {book.ticketCount} tickets &middot; {lottoMoney(book.totalValue)}
      </p>

      <div className="field-row">
        <label htmlFor="act-date">Date</label>
        <input id="act-date" type="date" value={date} max={localToday()} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="field-row">
        <label htmlFor="act-slot">
          Box#<span className="hint">Which bin on the rack</span>
        </label>
        <input
          id="act-slot"
          className="no-spin"
          inputMode="numeric"
          value={slot}
          placeholder={"\u2013"}
          onChange={(e) => setSlot(e.target.value.replace(/\D/g, ""))}
        />
      </div>

      <label className="check-row">
        <input
          type="checkbox"
          checked={vending}
          onChange={(e) => {
            setVending(e.target.checked);
            if (e.target.checked) setFree(false);
          }}
        />
        <span>Vending</span>
      </label>
      {vending && machineCount > 1 && (
        <div className="field-row">
          <label htmlFor="act-machine">Machine</label>
          <select id="act-machine" value={machine} onChange={(e) => setMachine(Number(e.target.value))}>
            {Array.from({ length: machineCount }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Machine {m}
              </option>
            ))}
          </select>
        </div>
      )}
      <label className="check-row">
        <input
          type="checkbox"
          checked={free}
          onChange={(e) => {
            setFree(e.target.checked);
            if (e.target.checked) setVending(false);
          }}
        />
        <span>
          Free Book
          <span className="hint">Sells tickets, but no cash is settled for it</span>
        </span>
      </label>

      {!slotValid && <p className="helper-inline warn">Box number has to be a whole number from 1 to 999.</p>}
      {!dateValid && <p className="helper-inline warn">Pick a date up to today.</p>}

      <div className="activate-actions">
        <button className="btn btn-ghost" onClick={onBack} disabled={busy}>
          Back
        </button>
        <button
          className="btn btn-primary btn-block"
          disabled={busy || !slotValid || !dateValid}
          onClick={() => {
            setBusy(true);
            onActivate(where, date, slotNum, where === "vending" ? machine : undefined);
          }}
        >
          {busy ? "Activating\u2026" : where === "free" ? "Activate as Free Book" : where === "vending" ? "Activate to Vending" : "Activate to Counter"}
        </button>
      </div>
    </div>
  );
}

export function ReturnModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, selectedDate, actions, showToast } = useLottery();
  const [search, setSearch] = useState("");
  const books = useMemo(() => {
    const term = search.toLowerCase();
    let b = data.books.filter((bk) => bk.status === "safe" || bk.status === "counter" || bk.status === "vending" || bk.status === "free");
    if (term) b = b.filter((bk) => bk.bookNumber.toLowerCase().includes(term) || (bk.gameNumber || "").toLowerCase().includes(term) || (bk.gameName || "").toLowerCase().includes(term));
    return b.slice().sort((a, b2) => a.bookNumber.localeCompare(b2.bookNumber));
  }, [data, search]);

  return (
    <Overlay open={open} onClose={onClose} title="Return a Book">
      <input className="search-input" placeholder="Search any book that is still out..." style={{ width: "100%", marginBottom: 10 }} value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="row-list">
        {books.map((b) => (
          <BookRow
            key={b.bookNumber}
            book={b}
            right={<span>Tap to return &#8594;</span>}
            onClick={async () => {
              onClose();
              const res = await actions.returnToLotto(b.bookNumber, selectedDate);
              if (res) showToast(`${b.bookNumber} returned to Lotto — credit ${lottoMoney(res.credit)}`);
            }}
          />
        ))}
      </ul>
      {books.length === 0 && (
        <div className="empty-state">
          <span className="glyph">&#128667;</span>
          <p>No matching books to return.</p>
        </div>
      )}
    </Overlay>
  );
}

export function BookActionsSheet({ bookNumber, onClose }: { bookNumber: string | null; onClose: () => void }) {
  const { data, selectedDate, actions, showToast, confirm } = useLottery();
  const book = bookNumber ? data.books.find((b) => b.bookNumber === bookNumber) : undefined;

  if (!bookNumber || !book) return null;

  const actionsList: { label: string; icon: string; danger?: boolean; run: () => void }[] = [];

  if (book.status === "safe") {
    actionsList.push({
      label: "Activate to Counter",
      icon: "&#9654;",
      run: async () => {
        const ok = await actions.activateBook(book.bookNumber, selectedDate, "counter");
        if (!ok) return;
        showToast(`${book.bookNumber} activated to Counter`);
        onClose();
      },
    });
    actionsList.push({
      label: "Activate to Vending",
      icon: "&#128666;",
      run: async () => {
        const ok = await actions.activateBook(book.bookNumber, selectedDate, "vending");
        if (!ok) return;
        showToast(`${book.bookNumber} activated to Vending`);
        onClose();
      },
    });
  }
  if (book.status === "safe" || book.status === "counter" || book.status === "vending" || book.status === "free") {
    actionsList.push({
      label: "Return to Lotto",
      icon: "&#128667;",
      run: () => {
        confirm(`Return ${book.bookNumber} to Lotto?`, "Credit is calculated from tickets still unsold.", async () => {
          const res = await actions.returnToLotto(book.bookNumber, selectedDate);
          if (!res) return;
          showToast(`${book.bookNumber} returned to Lotto — credit ${lottoMoney(res.credit)}`);
          onClose();
        });
      },
    });
  }
  if (book.status === "counter" || book.status === "vending" || book.status === "free" || book.status === "sold") {
    actionsList.push({
      label: "Move to Safe",
      icon: "&#128188;",
      run: async () => {
        const ok = await actions.moveToSafe(book.bookNumber);
        if (!ok) return;
        showToast(`${book.bookNumber} moved to Safe`);
        onClose();
      },
    });
  }
  if (book.status === "returned") {
    actionsList.push({
      label: "Move to Safe",
      icon: "&#128188;",
      run: async () => {
        const ok = await actions.moveToSafe(book.bookNumber);
        if (!ok) return;
        showToast(`${book.bookNumber} moved to Safe`);
        onClose();
      },
    });
  }
  if (book.status === "safe" || book.status === "counter" || book.status === "vending" || book.status === "free") {
    actionsList.push({
      label: "Soldout",
      icon: "&#128683;",
      run: () => {
        confirm(`Mark ${book.bookNumber} as sold out?`, "Every ticket still in the book will be counted as sold today.", async () => {
          const ok = await actions.markSoldOut(book.bookNumber, selectedDate);
          if (!ok) return;
          showToast(`${book.bookNumber} marked sold out`);
          onClose();
        });
      },
    });
  }
  // Deliberately not free books: settling means paying the lottery for the
  // tickets, and a free book is the one case where nothing is owed.
  if (book.status === "counter" || book.status === "vending" || book.status === "sold") {
    actionsList.push({
      label: book.settled ? "Unmark Settled" : "Mark Settled",
      icon: "&#9989;",
      run: async () => {
        const ok = await actions.toggleBookSettled(book.bookNumber, selectedDate);
        if (!ok) return;
        showToast(`${book.bookNumber} ${book.settled ? "unmarked settled" : "marked settled"}`);
        onClose();
      },
    });
  }
  if (book.status === "safe" || book.status === "sold" || book.status === "returned") {
    actionsList.push({
      label: "Remove",
      icon: "&#128465;",
      danger: true,
      run: () => {
        confirm(`Remove ${book.bookNumber}?`, "This can't be undone.", async () => {
          const ok = await actions.removeBook(book.bookNumber);
          if (!ok) return;
          showToast(`${book.bookNumber} removed`);
          onClose();
        });
      },
    });
  }

  return (
    <Overlay open={!!bookNumber} onClose={onClose} title="Book Details">
      <div className="ba-meta">
        <div className="ba-top">
          <span className="ba-name">
            <span className="flag">${book.price}</span>
            {book.gameName || "Untitled Game"}
          </span>
          <span className="ba-value">{lottoMoney(book.totalValue)}</span>
        </div>
        <div className="ba-book">
          {book.bookNumber}
          {book.gameNumber ? ` · Game ${book.gameNumber}` : ""}
        </div>
        {book.dateReceived && <div className="ba-date">received on {book.dateReceived}</div>}
        {book.dateActivated && <div className="ba-date">activated on {book.dateActivated}</div>}
        {book.dateSoldOut && <div className="ba-date">sold out on {book.dateSoldOut}</div>}
        {book.dateReturned && <div className="ba-date">returned on {book.dateReturned}</div>}
      </div>
      <div className="ba-actions">
        {actionsList.map((a) => (
          <button key={a.label} className={a.danger ? "danger" : ""} onClick={a.run}>
            <span className="icn" dangerouslySetInnerHTML={{ __html: a.icon }} />
            {a.label}
          </button>
        ))}
      </div>
    </Overlay>
  );
}

export function AddSettlementModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { actions, showToast } = useLottery();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  async function submit() {
    if (!start || !end) {
      showToast("Pick a start and end date");
      return;
    }
    const ok = await actions.addSettlementAdjustment({ start, end, amount: Number(amount) || 0, note: note.trim() });
    if (!ok) return;
    showToast("Adjustment added");
    setStart("");
    setEnd("");
    setAmount("");
    setNote("");
    onClose();
  }

  return (
    <Overlay open={open} onClose={onClose} title="Add Settlement Adjustment">
      <div className="form-grid">
        <div className="form-row2">
          <div className="form-field">
            <label>Period Start</label>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div className="form-field">
            <label>Period End</label>
            <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
        </div>
        <div className="form-field">
          <label>Amount Owed (+) / Owed to Store (-)</label>
          {/* Whole dollars, and a leading minus kept, because this one can be
              owed to the store rather than by it. */}
          <input
            type="number"
            step="1"
            inputMode="numeric"
            className="no-spin"
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, "").replace(/(?!^)-/g, ""))}
          />
        </div>
        <div className="form-field">
          <label>Note</label>
          <input type="text" placeholder="e.g. state audit correction" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <button className="btn btn-primary btn-block" onClick={submit}>
        Add Period
      </button>
    </Overlay>
  );
}

export function StoreSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, actions } = useLottery();
  const [name, setName] = useState(data.storeName);
  const [legalEntity, setLegalEntity] = useState(data.legalEntity);
  const [lotteryState, setLotteryState] = useState<LotteryStateCode>(data.lotteryState);

  // Re-sync from the current store record every time the sheet opens, so a
  // previously abandoned (unsaved) edit never lingers into the next open.
  useEffect(() => {
    if (!open) return;
    setName(data.storeName);
    setLegalEntity(data.legalEntity);
    setLotteryState(data.lotteryState);
  }, [open, data.storeName, data.legalEntity, data.lotteryState]);

  async function save() {
    const ok = await actions.updateStore({ name: name.trim(), legalEntity: legalEntity.trim(), lotteryState });
    if (!ok) return;
    onClose();
  }

  return (
    <Overlay open={open} onClose={onClose} title="Store Settings">
      <div className="form-grid">
        <div className="form-field">
          <label>Store Name</label>
          <input type="text" placeholder="Your Store" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="form-field">
          <label>Legal Entity / DBA</label>
          <input type="text" placeholder="Legal entity / DBA" maxLength={30} value={legalEntity} onChange={(e) => setLegalEntity(e.target.value)} />
        </div>
        <div className="form-field">
          <label>Lottery State</label>
          <select value={lotteryState} onChange={(e) => setLotteryState(e.target.value as LotteryStateCode)}>
            {(Object.keys(LOTTERY_STATE_LABELS) as LotteryStateCode[]).map((code) => (
              <option key={code} value={code}>
                {LOTTERY_STATE_LABELS[code]}
              </option>
            ))}
          </select>
          <div className="game-badge show">Used to read scanned ticket barcodes correctly.</div>
        </div>
      </div>
      <button className="btn btn-primary btn-block" onClick={save}>
        Save
      </button>
    </Overlay>
  );
}
