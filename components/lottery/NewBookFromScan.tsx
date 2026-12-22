"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Overlay } from "./primitives";
import { useLottery } from "./context";
import { bookNumberForScan } from "@/lib/lottery/scan/parse";
import { SCAN_PROFILES } from "@/lib/lottery/scan/profiles";
import { lookupPaGame } from "@/lib/lottery/scan/paGames";
import { bookLabel, digitsOnly, lottoMoney, nextFreeSlot } from "@/lib/lottery/logic";

// Scanning a ticket from a book the app has never seen used to be a dead end:
// a toast telling you to go find the Receive form. That's the opposite of the
// job — the person holding the scanner already has the book in their hand.
//
// So the scan opens this instead. One question that matters ("where is this
// going?"), everything else pre-filled from the barcode and the game catalog,
// and a single button. No typing at all for a game the store has sold before.

export interface PendingScan {
  gameNumber: string;
  packNumber: string;
  ticketNumber: number;
  digits: string;
  /** The barcode scanned fine but didn't fit the state's digit layout. */
  unparsed?: boolean;
}

type Destination = "counter" | "vending" | "free" | "safe";

const DESTINATIONS: { id: Destination; label: string; detail: string; icon: string }[] = [
  { id: "counter", label: "Counter", detail: "Selling now, at the register", icon: "\u{1F4B5}" },
  { id: "vending", label: "Vending", detail: "Selling now, in the machine", icon: "\u{1F3E7}" },
  { id: "free", label: "Free Book", detail: "Selling, but no cash settled", icon: "\u{1F381}" },
  { id: "safe", label: "Safe", detail: "Stored — not selling yet", icon: "\u{1F512}" },
];

export function NewBookFromScan({
  scan,
  date,
  onClose,
  onDone,
}: {
  scan: PendingScan | null;
  date: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { data, actions } = useLottery();
  const [dest, setDest] = useState<Destination | null>(null);
  /* The box on the rack this book goes into. Filled in with the first
     free one when a destination that has boxes is chosen. */
  const [slot, setSlot] = useState("");
  const [gameName, setGameName] = useState("");
  // Only asked for when the barcode didn't split itself.
  const [game, setGame] = useState("");
  const [pack, setPack] = useState("");
  const [price, setPrice] = useState("");
  const [ticketCount, setTicketCount] = useState("");
  const [busy, setBusy] = useState(false);

  // Anything the store has sold before fills itself in — the common case is a
  // reorder of a game already in the catalog, which needs no typing at all.
  const gameNo = (scan?.unparsed ? game : scan?.gameNumber) ?? "";
  const packNo = (scan?.unparsed ? pack : scan?.packNumber) ?? "";
  const known = gameNo ? data.games[gameNo] : undefined;
  // The store's own catalog always wins; the published list only fills gaps.
  //
  // Memoised because lookupPaGame builds a fresh object every call, and this
  // value feeds the prefill effect below. Without this it was a new reference
  // on every render, so the effect re-ran after every keystroke and put the
  // fields back — which meant a game in the published list could not be given
  // a book size at all, and the book could never be saved.
  const suggested = useMemo(
    () => (!known && gameNo ? lookupPaGame(data.lotteryState, gameNo) : null),
    [known, gameNo, data.lotteryState]
  );

  // Book size isn't printed on the ticket and no state publishes it, but a
  // store's own history knows it: $1 books are the same size every time they
  // arrive. Take the commonest count this store has recorded at this price.
  const usualCountForPrice = (p: number): number | null => {
    if (!p) return null;
    const counts = Object.values(data.games)
      .filter((g) => g.price === p && g.ticketCount > 0)
      .map((g) => g.ticketCount);
    if (counts.length === 0) return null;
    const tally = new Map<number, number>();
    for (const c of counts) tally.set(c, (tally.get(c) ?? 0) + 1);
    return [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
  };

  // Two effects, not one, and the split matters. The first resets the form for
  // a new scan. The second fills in what's known about the game — and has to
  // be able to re-run when the game number changes (the unparsed path lets a
  // person type it) without undoing what they've typed since.
  const filledFor = useRef<string | null>(null);

  useEffect(() => {
    if (!scan) return;
    filledFor.current = null;
    setDest(null);
    // Offer the state's own layout as a starting guess even when the length
    // didn't match — on a real PA ticket that fills both fields correctly and
    // the person just confirms, instead of working out the split themselves.
    const guess = scan.unparsed ? guessSplit(scan.digits, data.lotteryState) : null;
    setGame(scan.gameNumber || guess?.game || "");
    setPack(scan.packNumber || guess?.pack || "");
  }, [scan, data.lotteryState]);

  useEffect(() => {
    if (!scan) return;
    // Fill once per game number. Anything typed afterwards is the person's,
    // and re-running must not reach in and overwrite it.
    if (filledFor.current === gameNo) return;
    filledFor.current = gameNo;
    const fill = known ?? suggested;
    setGameName(fill?.gameName ?? "");
    setPrice(fill?.price ? String(fill.price) : "");
    setTicketCount(known?.ticketCount ? String(known.ticketCount) : "");
  }, [scan, gameNo, known, suggested]);

  // Filling the count from the store's own history the moment a price is
  // typed — one less field on the first book of a new game.
  useEffect(() => {
    if (ticketCount) return;
    const guess = usualCountForPrice(Number(price) || 0);
    if (guess) setTicketCount(String(guess));
    // usualCountForPrice reads data.games, which is stable between renders here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [price]);

  if (!scan) return null;

  const priceNum = Number(price) || 0;
  const countNum = Number(ticketCount) || 0;
  const identified = gameNo.length > 0 && packNo.length > 0;
  // Whatever the game and pack don't account for is the ticket-in-pack
  // number, which is also the third piece the layout needs.
  // Everything between the pack and the end is the ticket-in-pack number plus
  // any validation suffix. Ticket numbers are three digits on every layout
  // seen so far, so take three and let the rest be suffix.
  const remainder =
    scan?.unparsed && identified && scan.digits.startsWith(gameNo + packNo)
      ? scan.digits.slice(gameNo.length + packNo.length)
      : "";
  const ticketDigits = remainder.slice(0, 3);
  const suffix = remainder.slice(3);
  const reconstructs = !scan?.unparsed || (identified && ticketDigits.length === 3);
  // Everything except the one thing only a person can answer: where it goes.
  const detailsComplete = priceNum > 0 && countNum > 0 && identified && reconstructs;
  const ready = dest !== null && detailsComplete;

  // The book number is the pack number — it's what's on the barcode, so it's
  // what a person can look up later without a decoder ring. The game goes in
  // front only when another game's book already has that pack number.
  const bookNumber = packNo
    ? bookNumberForScan([...data.books, ...data.removedBooks], gameNo, packNo)
    : `${gameNo}-${scan.digits.slice(-6)}`;
  /* What is standing in the way, named — but only once somebody has
     said where the book is going, because before that nothing is wrong
     yet and marking fields red would be nagging. A destination tapped on
     a store with an empty game catalogue did nothing at all and said
     nothing, and this is the half of that fix the eye lands on. */
  const blockedBy: "price" | "count" | null =
    dest === null ? null : priceNum <= 0 ? "price" : countNum <= 0 ? "count" : null;
  const wantsBox = dest === "counter" || dest === "vending";
  const slotNum = Number(slot) || 0;
  /* Saying so beats refusing. A rack really does get two books in a box
     for an hour while one is being changed over, so this is a warning
     and not a block. */
  const takenBy =
    slotNum > 0
      ? data.books.find((b) => b.slot === slotNum && b.status === dest) ?? null
      : null;
  const already = data.books.find((b) => b.bookNumber === bookNumber);

  // Tapping a destination is the whole interaction when the game is already
  // known — the separate confirm button was a second tap that only ever
  // restated what had just been chosen. It's still shown when something is
  // genuinely missing.
  function chooseDestination(d: Destination) {
    setDest(d);
    /* Counter and vending have a box, and a box you cannot set before the
       book is saved is no use — so those two stop here and show the
       number, already filled in with the first free one. Safe and free
       have no box and keep the single tap they had. */
    if (d === "counter" || d === "vending") {
      if (slot === "") setSlot(String(nextFreeSlot(data.books, d, d === "vending" ? 1 : null)));
      return;
    }
    if (canSaveWith(d)) void save(d);
  }

  function canSaveWith(d: Destination | null): boolean {
    return d !== null && priceNum > 0 && countNum > 0 && identified && reconstructs;
  }

  async function save(chosen?: Destination) {
    const target = chosen ?? dest;
    if (!scan || !target || !canSaveWith(target)) return;
    setBusy(true);
    try {
      // One request, not two: the book arrives already where it's going.
      const ok = await actions.receiveBook({
        bookNumber,
        gameNumber: gameNo,
        gameName: gameName.trim() || `Game ${gameNo}`,
        price: priceNum,
        ticketCount: countNum,
        totalValue: priceNum * countNum,
        dateReceived: date,
        packNumber: packNo,
        activateTo: target === "safe" ? null : target,
      });
      if (!ok) return;

      /* The box, once the book exists to put in one. A separate call
         because receiving and placing are separate things everywhere
         else in this app, and a failure here must not lose the book that
         is already on the shelf. */
      if ((target === "counter" || target === "vending") && slotNum > 0) {
        await actions.setBookSlot(bookNumber, slotNum).catch(() => {});
      }

      // The numbers they just typed ARE the layout for this ticket length.
      // Teaching it here is what makes this the last time anyone is asked for
      // a barcode of this shape — the whole point of adapting rather than
      // shipping a fixed guess per state.
      if (scan.unparsed && ticketDigits) {
        // Never let a failed lesson block the book that's already in hand.
        await actions.learnScanLayout(scan.digits, gameNo, packNo, ticketDigits).catch(() => {});
      }

      onDone(
        target === "safe"
          ? `${bookNumber} stored in the safe`
          : target === "free"
            ? `${bookNumber} added as a free book`
            : `${bookNumber} added to ${target} and selling`
      );
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Overlay open onClose={onClose} title="New book scanned">
      {already ? (
        <div className="findings">
          <div className="finding finding-warning">
            <div className="finding-title">{bookNumber} is already on file</div>
            <div className="finding-detail">
              This pack was received before, so it isn&apos;t added twice. Close this and scan again to take a reading.
            </div>
          </div>
        </div>
      ) : (
        <>
          {scan.unparsed ? (
            <>
              <div className="scan-id">
                <span>
                  Scanned <strong>{scan.digits}</strong> ({scan.digits.length} digits)
                </span>
              </div>
              {identified && (
                <div className="scan-book">
                  <span className="scan-book-label">Book</span>
                  <strong>{bookLabel({ gameNumber: gameNo, bookNumber })}</strong>
                </div>
              )}
              <div className="findings">
                <div className="finding finding-warning">
                  <div className="finding-title">This ticket&apos;s barcode doesn&apos;t match the saved layout</div>
                  <div className="finding-detail">
                    The scan worked — the app just doesn&apos;t know yet how your state splits the number. Type the game
                    and pack exactly as printed on the ticket and the book still goes in.
                  </div>
                  <div className="finding-action">
                    A manager can teach it permanently under Setup &rsaquo; Scanner, and then this step disappears.
                  </div>
                </div>
              </div>
              {identified && !reconstructs && (
                <p className="helper-inline">
                  Those don&apos;t line up with the start of <strong>{scan.digits}</strong>. Enter the game and pack
                  exactly as printed — just those two, not the whole number, and keep any leading zeros.
                </p>
              )}
              {reconstructs && scan.unparsed && (
                <p className="helper-inline">
                  Matched: game <strong>{gameNo}</strong> · pack <strong>{packNo}</strong> · ticket{" "}
                  <strong>{Number(ticketDigits)}</strong>
                  {suffix ? ` (ignoring the ${suffix.length}-digit suffix ${suffix})` : ""}. This gets remembered for{" "}
                  {scan.digits.length}-digit barcodes.
                </p>
              )}
              <div className="field-grid">
                <div className="form-field">
                  <label>Game # (as printed)</label>
                  <input value={game} inputMode="numeric" onChange={(e) => setGame(e.target.value.replace(/\D/g, ""))} />
                </div>
                <div className="form-field">
                  <label>Pack # (as printed)</label>
                  <input value={pack} inputMode="numeric" onChange={(e) => setPack(e.target.value.replace(/\D/g, ""))} />
                </div>
              </div>
            </>
          ) : (
            <>
              {/* The book number, written the way it is on the ticket. The
                  three parts below say how it was read; this is the thing a
                  person actually checks against what's in their hand. */}
              <div className="scan-book">
                <span className="scan-book-label">Book</span>
                <strong>{bookLabel({ gameNumber: gameNo, bookNumber })}</strong>
              </div>
              <div className="scan-id">
                <span>
                  Game <strong>{scan.gameNumber}</strong>
                </span>
                <span>
                  Pack <strong>{scan.packNumber}</strong>
                </span>
                <span>
                  Ticket <strong>{scan.ticketNumber}</strong>
                </span>
              </div>
            </>
          )}

          <p className="dest-question">Where is this book going?</p>
          <div className="dest-grid">
            {DESTINATIONS.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`dest-btn${dest === d.id ? " selected" : ""}`}
                disabled={busy}
                onClick={() => chooseDestination(d.id)}
              >
                <span className="dest-icon">{d.icon}</span>
                <span className="dest-label">{d.label}</span>
                <span className="dest-detail">{d.detail}</span>
              </button>
            ))}
          </div>

          {wantsBox && (
            <div className="box-pick">
              <label htmlFor="scan-box">
                {dest === "vending" ? "Machine box" : "Counter box"}
                <span className="hint">Which numbered slot on the rack</span>
              </label>
              <input
                id="scan-box"
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                className="no-spin"
                value={slot}
                onChange={(e) => setSlot(digitsOnly(e.target.value))}
                placeholder="1"
              />
              <span className="box-note">
                {slotNum > 0 && takenBy
                  ? `Box ${slotNum} already holds ${takenBy.bookNumber}`
                  : slotNum > 0
                    ? `Box ${slotNum} is free`
                    : "Leave it blank if the rack isn't numbered"}
              </span>
            </div>
          )}

          {known ? (
            <p className="helper-inline">
              Recognised <strong>{known.gameName}</strong> — ${known.price} a ticket, {known.ticketCount} to a book.
              Nothing else to fill in.
            </p>
          ) : suggested ? (
            <div className="findings">
              <div className="finding finding-info">
                <div className="finding-title">
                  Game {gameNo} looks like {suggested.gameName} — ${suggested.price} a ticket
                </div>
                <div className="finding-detail">
                  Filled in from the published Pennsylvania game list. Book size isn&apos;t published anywhere, so that
                  one is still yours to enter — after this book, every future one of this game fills itself.
                </div>
                <div className="finding-action">Check the price against the ticket before tapping.</div>
              </div>
            </div>
          ) : (
            <p className="helper-inline">
              First time seeing game {gameNo || "this"}. Fill these in once and every future book of this game fills
              itself.
            </p>
          )}

          <div className="field-grid">
            <div className="form-field">
              <label>Game name</label>
              <input value={gameName} onChange={(e) => setGameName(e.target.value)} placeholder={`Game ${scan.gameNumber}`} />
            </div>
            <div className={`form-field${blockedBy === "price" ? " needs" : ""}`}>
              <label>
                Price a ticket
                {blockedBy === "price" && <span className="needs-note">Needed before this book can be added</span>}
              </label>
              {/* Whole dollars. Lottery tickets have never been priced in
                  cents, and the server refuses a fraction — so the field
                  shouldn't let one be typed in the first place. */}
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                className="no-spin"
                value={price}
                onChange={(e) => setPrice(digitsOnly(e.target.value))}
                placeholder="10"
              />
            </div>
            <div className={`form-field${blockedBy === "count" ? " needs" : ""}`}>
              <label>
                Tickets in book
                {blockedBy === "count" && <span className="needs-note">Needed before this book can be added</span>}
              </label>
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                className="no-spin"
                value={ticketCount}
                onChange={(e) => setTicketCount(digitsOnly(e.target.value))}
                /* Not "050". A placeholder shaped like a padded number
                   invites a padded number, and "00" is what came back —
                   which is zero, which blocks the book with nothing on
                   screen to say why. */
                placeholder="How many"
              />
            </div>
          </div>

          {priceNum > 0 && countNum > 0 && (
            <p className="helper-inline">
              Book value <strong>{lottoMoney(priceNum * countNum)}</strong>
            </p>
          )}

          {detailsComplete && !wantsBox ? (
            <p className="helper-inline one-tap-note">
              Tap where it&apos;s going — that&apos;s it, no second step.
            </p>
          ) : (
            <button className="btn btn-primary btn-block" disabled={!ready || busy} onClick={() => save()}>
            {/* A disabled button labelled "Add to counter" is a dead end:
                somebody taps the destination, nothing happens, and the
                screen never says why. On a store whose game catalogue is
                empty — a new one — the missing piece is almost always the
                book size, which Pennsylvania does not publish, so it is
                the one field nothing can fill in for you. */}
            {busy
              ? "Adding…"
              : !identified
                ? "Enter the game and pack numbers"
                : !reconstructs
                  ? "Those numbers don't match the barcode"
                  : priceNum <= 0
                    ? "Enter what a ticket costs"
                    : countNum <= 0
                      ? "Enter how many tickets are in the book"
                      : dest
                        ? `Add to ${dest}${wantsBox && slotNum > 0 ? `, box ${slotNum}` : ""}`
                        : "Pick a place first"}
            </button>
          )}
        </>
      )}
    </Overlay>
  );
}

// Best guess at how to split a barcode the saved layout didn't fit, using the
// state's own printed format. Returns null when even that doesn't fit.
/**
 * A starting guess at the split, but ONLY from a layout confirmed against a
 * real ticket.
 *
 * This screen appears when the app doesn't recognise the barcode's shape, and
 * whatever is in these two boxes when the person taps a destination is
 * learned permanently for every future barcode of that length. Pre-filling
 * them from a layout nobody has verified turns "we don't know this format"
 * into a confident-looking suggestion, and accepting it teaches the app a
 * wrong split for good.
 *
 * That is not hypothetical. New Jersey's unconfirmed default filled these
 * boxes with game 019, pack 900923 from a ticket that plainly reads
 * 01990-092344-001, under a line offering to remember it. Illinois and
 * Kentucky ship guesses today and would do exactly the same.
 *
 * So an unconfirmed state gets empty boxes and reads its own ticket. A
 * confirmed one still pre-fills, which is the case this was written for: on a
 * real Pennsylvania ticket both fields come out right and the person just
 * confirms.
 */
function guessSplit(digits: string, state: string): { game: string; pack: string } | null {
  const p = SCAN_PROFILES[state as keyof typeof SCAN_PROFILES];
  if (!p || !p.confirmed || digits.length < p.totalDigits) return null;
  return {
    game: digits.slice(0, p.gameDigits),
    pack: digits.slice(p.gameDigits, p.gameDigits + p.packDigits),
  };
}
