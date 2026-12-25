"use client";

import { useCallback, useEffect, useState } from "react";
import type { GameCatalogEntry, LotteryBook, LotteryData, RemovedBook } from "./types";
import { currentPosition, remainingValue, todayStr } from "./logic";
import * as api from "./client";
import { createAutosaver, createOutbox, type SaveState } from "@/lib/autosave";
import { useFlushOnLeave } from "@/lib/useFlushOnLeave";
import { parseLayouts } from "./scan/profiles";

// Central place for every Lottery mutation — the client-side counterpart to
// the action functions in ticketledger_1.html (activateBook, returnToLotto,
// moveToSafe, markSoldOut, toggleBookSettled, submitReceive, ...). Each
// function calls the API, then updates local state so the UI reflects the
// server's version of the truth (not instant-optimistic, but the dataset is
// small and round-trips are fast — correctness over snappiness for money
// data).
export function useLotteryStore(initial: LotteryData, onError: (msg: string) => void) {
  const [data, setData] = useState<LotteryData>(initial);

  const guarded = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await fn();
      } catch (e) {
        onError(e instanceof Error ? e.message : "Something went wrong");
        return undefined;
      }
    },
    [onError]
  );

  const updateBook = useCallback((bookNumber: string, patch: Partial<LotteryBook>) => {
    setData((d) => ({
      ...d,
      books: d.books.map((b) => (b.bookNumber === bookNumber ? { ...b, ...patch } : b)),
    }));
  }, []);

  const storeReading = useCallback((bookNumber: string, date: string, endCount: number | null) => {
    setData((d) => ({
      ...d,
      books: d.books.map((b) => {
        if (b.bookNumber !== bookNumber) return b;
        const readings = { ...b.readings };
        if (endCount === null) delete readings[date];
        else readings[date] = endCount;
        return { ...b, readings };
      }),
    }));
  }, []);

  /* The report saves itself. It had a Save button because saving on every
     keystroke stored a half-typed "17" as 1 — but the button was also the
     only thing that saved it, and changing the date threw the figures away
     without a word. Waiting for a pause gives the first without the second:
     a figure caught half-typed is stored again, whole, a moment later. */
  const [reportState, setReportState] = useState<SaveState<number | null>>({ status: "saved", held: {}, problem: null });
  const [reportOutbox] = useState(() =>
    createOutbox<number | null>(() => window.sessionStorage, `tl.unsent.report.${initial.storeId}`)
  );
  const [readingOutbox] = useState(() =>
    createOutbox<number | null>(() => window.sessionStorage, `tl.unsent.reading.${initial.storeId}`)
  );

  const [reportSaver] = useState(() =>
    createAutosaver<number | null>({
      groupOf: (key) => key.split("|")[0],
      onChange: (state) => {
        setReportState(state);
        reportOutbox.mirror(state.held);
      },
      send: async (entries) => {
        const date = entries[0][0].split("|")[0];
        const patch = Object.fromEntries(entries.map(([key, v]) => [key.split("|")[1], v]));
        try {
          await api.saveReport(date, patch);
        } catch (e) {
          return api.worthRetrying(e) ? "retry" : { refused: e instanceof Error ? e.message : "That figure didn't save" };
        }
        setData((d) => ({
          ...d,
          reportsByDate: {
            ...d.reportsByDate,
            [date]: { ...(d.reportsByDate[date] || emptyReportLocal(date)), date, ...patch } as never,
          },
        }));
        return "ok";
      },
    })
  );

  /* End numbers that could not reach the server. Sent directly first, since
     a scan needs its answer there and then; only one that found no
     connection waits here, and goes when there is one. */
  const [readingSaver] = useState(() =>
    createAutosaver<number | null>({
      delay: 5000,
      onChange: (state) => readingOutbox.mirror(state.held),
      send: async ([[key, endCount]]) => {
        const cut = key.indexOf("|");
        const date = key.slice(0, cut);
        const bookNumber = key.slice(cut + 1);
        try {
          await api.saveReading(bookNumber, date, endCount);
        } catch (e) {
          if (api.worthRetrying(e)) return "retry";
          const why = e instanceof Error ? e.message : "not accepted";
          onError(`${bookNumber} didn't save: ${why}`);
          return { refused: why };
        }
        storeReading(bookNumber, date, endCount);
        return "ok";
      },
    })
  );

  useFlushOnLeave([reportSaver, readingSaver]);

  // Whatever the page before this one sent that this one was read too early
  // to include.
  useEffect(() => {
    for (const [outbox, saver] of [[reportOutbox, reportSaver], [readingOutbox, readingSaver]] as const) {
      const left = outbox.take();
      for (const [key, value] of left) saver.set(key, value);
      if (left.length > 0) void saver.flush();
    }
  }, [reportOutbox, reportSaver, readingOutbox, readingSaver]);

  const editReport = useCallback(
    (date: string, key: string, value: number | null) => reportSaver.set(`${date}|${key}`, value),
    [reportSaver]
  );
  const flushReport = useCallback(() => reportSaver.flush(), [reportSaver]);

  const startDay = useCallback(
    (date: string) =>
      guarded(async () => {
        await api.saveReport(date, {}, true);
        setData((d) => ({
          ...d,
          reportsByDate: {
            ...d.reportsByDate,
            [date]: { ...(d.reportsByDate[date] || emptyReportLocal(date)), dayStarted: true },
          },
        }));
        return true;
      }),
    [guarded]
  );

  /**
   * Record that somebody went through this day.
   *
   * Nothing is locked by it — the day stays editable, and it can be
   * re-opened. It is the difference between a day you still have to do and
   * one you already did, which is a difference the screen could not make
   * before because only "started" was ever written down.
   */
  const closeDay = useCallback(
    (date: string, closed = true) =>
      guarded(async () => {
        await api.saveReport(date, {}, true, closed);
        setData((d) => ({
          ...d,
          reportsByDate: {
            ...d.reportsByDate,
            [date]: {
              ...(d.reportsByDate[date] || emptyReportLocal(date)),
              dayStarted: true,
              closedAt: closed ? new Date().toISOString() : null,
            },
          },
        }));
        return true;
      }),
    [guarded]
  );

  const setReading = useCallback(
    (bookNumber: string, date: string, endCount: number | null) =>
      guarded(async () => {
        const key = `${date}|${bookNumber}`;
        // Whatever was waiting for this book is older than this.
        readingSaver.drop(key);
        readingOutbox.hold(key, endCount);
        let stored = false;
        try {
          await api.saveReading(bookNumber, date, endCount);
          stored = true;
        } catch (e) {
          if (!api.worthRetrying(e)) throw e;
          readingSaver.set(key, endCount);
          onError(`No connection. ${bookNumber} is being kept and will save itself. Leave this page open.`);
          return undefined;
        } finally {
          readingOutbox.release(key, endCount, stored);
        }
        storeReading(bookNumber, date, endCount);
        return true;
      }),
    [guarded, onError, readingOutbox, readingSaver, storeReading]
  );

  const receiveBook = useCallback(
    (input: {
      bookNumber: string;
      gameNumber: string;
      gameName: string;
      price: number;
      ticketCount: number;
      totalValue: number;
      dateReceived: string;
      packNumber?: string;
      activateTo?: "counter" | "vending" | "free" | null;
      vendingMachine?: number | null;
    }) =>
      guarded(async () => {
        await api.receiveBook(input);
        const newBook: LotteryBook = {
          id: input.bookNumber,
          bookNumber: input.bookNumber,
          gameNumber: input.gameNumber,
          packNumber: input.packNumber || "",
          gameName: input.gameName,
          price: input.price,
          ticketCount: input.ticketCount,
          totalValue: input.totalValue,
          status: input.activateTo ?? "safe",
          vendingMachine: input.activateTo === "vending" ? (input.vendingMachine ?? 1) : null,
          slot: null,
          dateReceived: input.dateReceived,
          dateActivated: input.activateTo ? input.dateReceived : null,
          dateSoldOut: null,
          dateReturned: null,
          activationStart: 0,
          returnValue: null,
          returnType: null,
          settled: false,
          dateSettled: null,
          flagged: false,
          lastReconciledDate: null,
          readings: {},
        };
        setData((d) => ({
          ...d,
          books: [...d.books, newBook],
          games: input.gameNumber
            ? {
                ...d.games,
                [input.gameNumber]: {
                  gameNumber: input.gameNumber,
                  gameName: input.gameName,
                  price: input.price,
                  ticketCount: input.ticketCount,
                },
              }
            : d.games,
        }));
        return true;
      }),
    [guarded]
  );

  const correctTicket = useCallback(
    (input: api.TicketCorrection) =>
      guarded(async () => {
        const { books, game } = await api.correctTicket(input);
        const fixed = new Map(books.map((b) => [b.bookNumber, b]));
        setData((d) => ({
          ...d,
          books: d.books.map((b) => ({ ...b, ...fixed.get(b.bookNumber) })),
          games: game ? { ...d.games, [game.gameNumber]: game } : d.games,
        }));
        return true;
      }),
    [guarded]
  );

  // Lands in the shared data, not just the catalog's own list. It used to
  // stay in that list, so a price corrected there went on being the old one
  // for the next book scanned until somebody reloaded the page.
  const saveGames = useCallback(
    (rows: GameCatalogEntry[]) =>
      guarded(async () => {
        const res = await api.saveGames(rows);
        setData((d) => ({ ...d, games: Object.fromEntries(res.games.map((g) => [g.gameNumber, g])) }));
        return res;
      }),
    [guarded]
  );

  // Teach the app a barcode shape it hasn't seen. Updates local state as well
  // as the server so the very next scan of that length parses — waiting for a
  // reload would mean the second ticket asks the same question again.
  const learnScanLayout = useCallback(
    (digits: string, game: string, pack: string, ticket: string) =>
      guarded(async () => {
        const res = await fetch("/api/lottery/scan-profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ digits, game, pack, ticket }),
        });
        if (!res.ok) return false;
        const saved = (await res.json()) as { scanLayouts?: string | null };
        setData((d) => ({ ...d, scanLayouts: parseLayouts(saved.scanLayouts) }));
        return true;
      }),
    [guarded]
  );

  const setVendingMachines = useCallback(
    (count: number) =>
      guarded(async () => {
        const res = await fetch("/api/store", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ vendingMachines: count }),
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || "Couldn't change the machine count");
        }
        setData((d) => ({ ...d, vendingMachines: count }));
        return true;
      }),
    [guarded]
  );

  const activateBook = useCallback(
    (bookNumber: string, date: string, target: "counter" | "vending" | "free" = "counter", machine?: number) =>
      guarded(async () => {
        // Only vending books carry a machine; clearing it on the way to the
        // counter stops a returned book from claiming a machine it isn't in.
        const vendingMachine = target === "vending" ? (machine ?? 1) : null;
        const patch = { status: target, dateActivated: date, activationStart: 0, vendingMachine };
        await api.patchBook(bookNumber, patch);
        updateBook(bookNumber, patch);
        return true;
      }),
    [guarded, updateBook]
  );

  const returnToLotto = useCallback(
    (bookNumber: string, date: string) =>
      guarded(async () => {
        const book = data.books.find((b) => b.bookNumber === bookNumber);
        if (!book) return;
        const credit = remainingValue(book);
        const isPartial = currentPosition(book) > 0;
        const returnType = isPartial ? "partial" : "full";
        await api.patchBook(bookNumber, { status: "returned", dateReturned: date, returnValue: credit, returnType });
        updateBook(bookNumber, { status: "returned", dateReturned: date, returnValue: credit, returnType });
        return { credit, isPartial };
      }),
    [guarded, updateBook, data.books]
  );

  // Adopts a scanned game/pack number onto a book that doesn't have one yet
  // (first time it's ever scanned) — lets later scans of the same book
  // match against it. Never overwrites a pack number that's already set to
  // something different, so a bad read can't silently relabel a book.
  const setBookPack = useCallback(
    (bookNumber: string, gameNumber: string, packNumber: string) =>
      guarded(async () => {
        await api.patchBook(bookNumber, { gameNumber, packNumber });
        updateBook(bookNumber, { gameNumber, packNumber });
        return true;
      }),
    [guarded, updateBook]
  );

  // Which bin on the rack this book sits in. Written straight through rather
  // than debounced: it's one small number, typed once when a book goes out,
  // and losing it to a closed tab would send the counter back to hunting.
  const setBookSlot = useCallback(
    (bookNumber: string, slot: number | null) =>
      guarded(async () => {
        await api.patchBook(bookNumber, { slot });
        updateBook(bookNumber, { slot });
        return true;
      }),
    [guarded, updateBook]
  );

  const moveToSafe = useCallback(
    (bookNumber: string) =>
      guarded(async () => {
        await api.patchBook(bookNumber, { status: "safe" });
        updateBook(bookNumber, { status: "safe" });
        return true;
      }),
    [guarded, updateBook]
  );

  const markSoldOut = useCallback(
    (bookNumber: string, date: string) =>
      guarded(async () => {
        const book = data.books.find((b) => b.bookNumber === bookNumber);
        if (!book) return false;
        await api.saveReading(bookNumber, date, book.ticketCount || 0);
        await api.patchBook(bookNumber, { status: "sold", dateSoldOut: date });
        setData((d) => ({
          ...d,
          books: d.books.map((b) =>
            b.bookNumber === bookNumber
              ? { ...b, status: "sold", dateSoldOut: date, readings: { ...b.readings, [date]: book.ticketCount || 0 } }
              : b
          ),
        }));
        return true;
      }),
    [guarded, data.books]
  );

  const previewImport = useCallback(
    (text: string, date: string) => guarded(() => api.previewImport(text, date)),
    [guarded]
  );

  // The books come back as the server filed them, so the safe on screen is
  // the safe that was saved — names from the catalog and all.
  const importSafeList = useCallback(
    (text: string, date: string) =>
      guarded(async () => {
        const res = await api.importSafeList(text, date);
        const added = new Set(res.books.map((b) => b.bookNumber));
        setData((d) => ({
          ...d,
          books: [...d.books.filter((b) => !added.has(b.bookNumber)), ...res.books],
          games: Object.fromEntries(res.games.map((g) => [g.gameNumber, g])),
        }));
        return { count: res.books.length, total: res.total };
      }),
    [guarded]
  );

  // The server does the three writes together and answers with the book as
  // it now stands, so the screen shows what was saved and not a guess at it.
  const sellWholeBook = useCallback(
    (bookNumber: string, date: string) =>
      guarded(async () => {
        const saved = await api.sellWholeBook(bookNumber, date);
        updateBook(bookNumber, saved);
        return true;
      }),
    [guarded, updateBook]
  );

  const undoWholeBook = useCallback(
    (bookNumber: string) =>
      guarded(async () => {
        const saved = await api.undoWholeBook(bookNumber);
        updateBook(bookNumber, saved);
        return true;
      }),
    [guarded, updateBook]
  );

  const toggleBookSettled = useCallback(
    (bookNumber: string, date: string) =>
      guarded(async () => {
        const book = data.books.find((b) => b.bookNumber === bookNumber);
        if (!book) return false;
        const settled = !book.settled;
        const dateSettled = settled ? date : null;
        await api.patchBook(bookNumber, { settled, dateSettled });
        updateBook(bookNumber, { settled, dateSettled });
        return true;
      }),
    [guarded, updateBook, data.books]
  );

  const setBookFlag = useCallback(
    (bookNumber: string, date: string, flagged: boolean) =>
      guarded(async () => {
        await api.patchBook(bookNumber, { flagged, lastReconciledDate: date });
        updateBook(bookNumber, { flagged, lastReconciledDate: date });
        return true;
      }),
    [guarded, updateBook]
  );

  /**
   * Takes a book out of the system.
   *
   * The book moves from `books` to `removedBooks` rather than vanishing,
   * which is the whole point: nothing that counts stock can see it any
   * more, and the Recently Removed list can.
   */
  const removeBook = useCallback(
    (bookNumber: string, reason: string, date: string) =>
      guarded(async () => {
        // The server's own version of the row, so the list shows the
        // account that did it without waiting for a reload.
        const gone = (await api.deleteBook(bookNumber, reason, date)) as RemovedBook;
        setData((d) => ({
          ...d,
          books: d.books.filter((b) => b.bookNumber !== bookNumber),
          removedBooks: [gone, ...(d.removedBooks || [])],
        }));
        return true;
      }),
    [guarded]
  );

  /** Puts one back. */
  const restoreBook = useCallback(
    (bookNumber: string) =>
      guarded(async () => {
        const back = (await api.restoreBook(bookNumber)) as LotteryBook;
        setData((d) => ({
          ...d,
          removedBooks: (d.removedBooks || []).filter((b) => b.bookNumber !== bookNumber),
          books: [...d.books, back],
        }));
        return true;
      }),
    [guarded]
  );

  /** Deletes a removed book for good. The one step behind the manager PIN. */
  const purgeBook = useCallback(
    (bookNumber: string, pin: string) =>
      guarded(async () => {
        await api.purgeBook(bookNumber, pin);
        setData((d) => ({
          ...d,
          removedBooks: (d.removedBooks || []).filter((b) => b.bookNumber !== bookNumber),
        }));
        return true;
      }),
    [guarded]
  );

  const setManagerPin = useCallback(
    (pin: string, proof: { currentPin?: string; password?: string }) =>
      guarded(async () => {
        await api.setManagerPin(pin, proof);
        setData((d) => ({ ...d, hasManagerPin: true }));
        return true;
      }),
    [guarded]
  );

  const clearManagerPin = useCallback(
    (proof: { currentPin?: string; password?: string }) =>
      guarded(async () => {
        await api.clearManagerPin(proof);
        setData((d) => ({ ...d, hasManagerPin: false }));
        return true;
      }),
    [guarded]
  );

  const addSettlementAdjustment = useCallback(
    (input: { start: string; end: string; amount: number; note: string }) =>
      guarded(async () => {
        const created = await api.addSettlementAdjustment(input);
        setData((d) => ({ ...d, settlements: [...d.settlements, created as never] }));
        return true;
      }),
    [guarded]
  );
  const toggleSettlementAdjustment = useCallback(
    (id: string, settled: boolean) =>
      guarded(async () => {
        await api.toggleSettlementAdjustment(id, settled);
        setData((d) => ({ ...d, settlements: d.settlements.map((s) => (s.id === id ? { ...s, settled } : s)) }));
        return true;
      }),
    [guarded]
  );
  const removeSettlementAdjustment = useCallback(
    (id: string) =>
      guarded(async () => {
        await api.removeSettlementAdjustment(id);
        setData((d) => ({ ...d, settlements: d.settlements.filter((s) => s.id !== id) }));
        return true;
      }),
    [guarded]
  );
  const toggleSettlementWeek = useCallback(
    (weekStart: string, settled: boolean) =>
      guarded(async () => {
        const dateSettled = settled ? todayStr() : null;
        await api.toggleSettlementWeek(weekStart, settled, dateSettled);
        setData((d) => ({ ...d, settlementWeeks: { ...d.settlementWeeks, [weekStart]: { weekStart, settled, dateSettled } } }));
        return true;
      }),
    [guarded]
  );

  const updateStore = useCallback(
    (patch: Partial<{ name: string; legalEntity: string; lotteryState: LotteryData["lotteryState"]; commissionRate: number }>) =>
      guarded(async () => {
        const updated = (await api.updateStore(patch)) as {
          name: string;
          legalEntity: string;
          lotteryState: LotteryData["lotteryState"];
          commissionRate: number;
        };
        setData((d) => ({
          ...d,
          storeName: updated.name,
          legalEntity: updated.legalEntity,
          lotteryState: updated.lotteryState,
          commissionRate: updated.commissionRate,
        }));
        return true;
      }),
    [guarded]
  );

  return {
    data,
    reportState,
    editReport,
    flushReport,
    startDay,
    closeDay,
    setReading,
    receiveBook,
    correctTicket,
    saveGames,
    learnScanLayout,
    setVendingMachines,
    activateBook,
    returnToLotto,
    setBookPack,
    setBookSlot,
    moveToSafe,
    markSoldOut,
    previewImport,
    importSafeList,
    sellWholeBook,
    undoWholeBook,
    toggleBookSettled,
    setBookFlag,
    removeBook,
    restoreBook,
    purgeBook,
    setManagerPin,
    clearManagerPin,
    addSettlementAdjustment,
    toggleSettlementAdjustment,
    removeSettlementAdjustment,
    toggleSettlementWeek,
    updateStore,
  };
}

function emptyReportLocal(date: string) {
  return {
    date,
    grossSales: 0,
    cancels: 0,
    debits: 0,
    paysOnline: 0,
    couponCash: 0,
    discounts: 0,
    paysInstant: 0,
    beginOverride: null,
    receivedReported: null,
    activatedReported: null,
    fullReturnReported: null,
    partialReturnReported: null,
    dayStarted: false,
  };
}
