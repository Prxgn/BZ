"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LotteryBook, LotteryData } from "@/lib/lottery/types";
import { useLotteryStore } from "@/lib/lottery/store";
import { isDayStarted, todayStr } from "@/lib/lottery/logic";
import { useScannerCapture } from "./useScannerCapture";
import { clampToToday } from "@/lib/lottery/dates";
import { LotteryCtx, useLottery, type LotteryCtxValue } from "./context";
import { DailyTabs, DateStrip, DayLanding, Header, ModeSwitch, OfficeTabs } from "./Shell";
import { CounterPanel, ReceivePanel, ReportPanel, ReturnPanel } from "./DailyPanels";
import { ManageBooksPanel, ReportsPanel, SettlementPanel } from "./OfficePanels";
import { DisplayPanel } from "./DisplayPanel";
import { ActivateModal, AddSettlementModal, BookActionsSheet, ReceiveModal, ReturnModal, StoreSettingsModal } from "./Modals";
import { ConfirmModal, Overlay, Toast } from "./primitives";
import { booksMissingReading, bookLabel, counterBooks, freeBooks, startFor, tierClass, vendingBooks } from "@/lib/lottery/logic";

export function LotteryApp({ initialData }: { initialData: LotteryData }) {
  const [selectedDate, setSelectedDateRaw] = useState(todayStr());
  const [appMode, setAppMode] = useState<"daily" | "office">("daily");
  const [activeTab, setActiveTab] = useState("report");
  const [officeTab, setOfficeTab] = useState("settlement");
  const [forceLanding, setForceLanding] = useState(false);
  // How the day's panels are arranged on a wide screen. "fit" reflows so
  // nothing is ever cropped; "wide" forces all five into one row for anyone
  // who'd rather scan across than down, and accepts a scrollbar to do it.
  const [spread, setSpread] = useState<SpreadMode>("fit");

  useEffect(() => {
    const saved = window.localStorage.getItem(SPREAD_KEY);
    if (saved === "fit" || saved === "wide") setSpread(saved);
  }, []);

  const changeSpread = useCallback((mode: SpreadMode) => {
    setSpread(mode);
    window.localStorage.setItem(SPREAD_KEY, mode);
  }, []);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const confirm = useCallback((title: string, message: string, onConfirm: () => void) => {
    setConfirmState({ title, message, onConfirm });
  }, []);

  const [bookActionsFor, setBookActionsFor] = useState<string | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [activateTarget, setActivateTarget] = useState<"counter" | "vending" | "free" | null>(null);
  const [activateMachine, setActivateMachine] = useState<number | undefined>(undefined);
  // A scan that lands before the daily panels are on screen. The scanner
  // listener lives inside CounterPanel, which only mounts once the day is
  // started — so scanning from the landing screen or the Office tab used to
  // do nothing at all, with no error, which reads exactly like broken
  // hardware. Now the scan opens the day and is handed on.
  const [queuedScan, setQueuedScan] = useState<string | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [addSettlementOpen, setAddSettlementOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Set when the day is opened without a scanner. Changes nothing about the
  // arithmetic — every total is computed from the same readings either way —
  // it just says so on screen, because the employee's first question when the
  // scanner is down is whether the app still works.
  const [manualMode, setManualMode] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);

  const { data, ...actions } = useLotteryStore(initialData, showToast);

  const setSelectedDate = useCallback(
    (d: string) => {
      // The strip and the picker both stop at today, but this is the one place
      // every path goes through — a typed date, a restored session, a deep
      // link. Clamping here means no caller has to remember.
      const capped = clampToToday(d);
      if (capped !== d) showToast("That day hasn't happened yet");
      setSelectedDateRaw(capped);
      setForceLanding(false);
    },
    [showToast]
  );

  const ctx: LotteryCtxValue = {
    data,
    actions,
    selectedDate,
    setSelectedDate,
    showToast,
    confirm,
    openBookActions: setBookActionsFor,
    openReceive: () => setReceiveOpen(true),
    openActivate: () => setActivateTarget("counter"),
    openReturn: () => setReturnOpen(true),
  };

  const started = isDayStarted(data, selectedDate) && !forceLanding;

  // A scan always belongs to the Selling rows, so bring them forward. On a
  // desktop every panel is visible at once and this changes nothing; on a
  // narrow screen it's the difference between seeing the result and not.
  const showSelling = useCallback(() => setActiveTab("counter"), []);

  function onExport() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ticketledger-${data.storeName || "store"}-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Active only while the daily panels are absent, so there is never a second
  // listener competing with the one inside CounterPanel.
  useScannerCapture(
    useCallback(
      (raw: string) => {
        setAppMode("daily");
        setForceLanding(false);
        setQueuedScan(raw);
        if (!started) actions.startDay(selectedDate);
      },
      [started, actions, selectedDate]
    ),
    appMode !== "daily" || !started
  );

  return (
    <LotteryCtx.Provider value={ctx}>
      <header className="app-head">
        <Header onExport={onExport} onOpenSettings={() => setSettingsOpen(true)} />
        <ModeSwitch appMode={appMode} onChange={setAppMode} />
        <DateStrip appMode={appMode} />
      </header>

      {appMode === "daily" && started && (
        <DailyTabs
          activeTab={activeTab}
          onChange={setActiveTab}
          counterCount={counterBooks(data, selectedDate).length}
          vendingCount={vendingBooks(data, undefined, selectedDate).length + freeBooks(data).length}
          onBack={() => setForceLanding(true)}
        />
      )}
      {appMode === "office" && <OfficeTabs activeTab={officeTab} onChange={setOfficeTab} />}

      {appMode === "daily" && !started && (
        <DayLanding
          started={isDayStarted(data, selectedDate)}
          onStart={() => {
            setManualMode(false);
            actions.startDay(selectedDate);
          }}
          onStartManual={() => {
            setManualMode(true);
            setActiveTab("counter");
            actions.startDay(selectedDate);
          }}
          onReceive={() => setReceiveOpen(true)}
          onReturn={() => setReturnOpen(true)}
        />
      )}

      {appMode === "daily" && started && (
        <DailySpreadToggle value={spread} onChange={changeSpread} onBack={() => setForceLanding(true)} />
      )}

      {appMode === "daily" && started && (
        // All four panels stay mounted (not just the active tab): the desktop
        // media query (>=1100px) shows every panel at once as grid columns,
        // same as ticketledger_1.html — only the mobile CSS actually hides
        // the inactive ones via .panel/.panel.active.
        <main id="dailyMain" className={spread === "wide" ? "spread-wide" : ""}>
          <ReportPanel active={activeTab === "report"} />
          <CounterPanel
            active={activeTab === "counter" || activeTab === "vending"}
            queuedScan={queuedScan}
            onQueuedScanHandled={() => setQueuedScan(null)}
            onScan={showSelling}
            onActivate={(target, machine) => {
              setActivateMachine(machine);
              setActivateTarget(target);
            }}
          />
          <ReceivePanel active={activeTab === "receive"} onReceive={() => setReceiveOpen(true)} onActivate={() => setActivateTarget("counter")} />
          <ReturnPanel active={activeTab === "return"} onReturn={() => setReturnOpen(true)} />
        </main>
      )}

      {appMode === "daily" && started && (
        <div className="finish-bar">
          {manualMode && (
            <span className="manual-chip" title="Every total still calculates the same way">
              &#9998; Manual entry &mdash; type each End number
            </span>
          )}
          <button className="btn btn-primary" onClick={() => setFinishOpen(true)}>
            Finish Day
          </button>
        </div>
      )}

      <FinishDayModal
        open={finishOpen}
        onClose={() => setFinishOpen(false)}
        missing={booksMissingReading(data, selectedDate)}
        onGoCount={() => {
          setFinishOpen(false);
          setActiveTab("counter");
        }}
        onFinish={() => {
          setFinishOpen(false);
          showToast("Day finished");
        }}
      />

      {appMode === "office" && (
        <main id="officeMain" className="show">
          {officeTab === "settlement" && <SettlementPanel onAddAdjustment={() => setAddSettlementOpen(true)} />}
          {officeTab === "manage" && <ManageBooksPanel />}
          {officeTab === "reports" && <ReportsPanel />}
          {officeTab === "display" && <DisplayPanel />}
        </main>
      )}

      <ReceiveModal open={receiveOpen} onClose={() => setReceiveOpen(false)} />
      <ActivateModal
        open={activateTarget !== null}
        target={activateTarget ?? "counter"}
        machine={activateMachine}
        onClose={() => setActivateTarget(null)}
      />
      <ReturnModal open={returnOpen} onClose={() => setReturnOpen(false)} />
      <AddSettlementModal open={addSettlementOpen} onClose={() => setAddSettlementOpen(false)} />
      <StoreSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <BookActionsSheet bookNumber={bookActionsFor} onClose={() => setBookActionsFor(null)} />
      <ConfirmModal
        open={!!confirmState}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          confirmState?.onConfirm();
          setConfirmState(null);
        }}
      />
      <Toast message={toast} />
    </LotteryCtx.Provider>
  );
}

// The close-of-day check.
//
// A book nobody counted and a book that sold nothing look identical in the
// data — both have no reading — and the difference is real money. Closing the
// day is the last moment anyone is standing at the rack, so it's the only
// useful place to ask.
//
// Telling someone that six books weren't counted is only half of it. The
// question they are actually holding is "what happened to this one?", and
// there are only ever a few answers: the pack finished, or it sat there and
// nothing moved, or nobody has looked yet. Answering it here writes the
// reading, so the difference between "counted, sold nothing" and "never
// counted" survives into tomorrow's figures instead of being lost the moment
// the day closes.
function FinishDayModal({
  open,
  onClose,
  missing,
  onGoCount,
  onFinish,
}: {
  open: boolean;
  onClose: () => void;
  missing: LotteryBook[];
  onGoCount: () => void;
  onFinish: () => void;
}) {
  const { actions, selectedDate, showToast } = useLottery();
  const [busy, setBusy] = useState<string | null>(null);

  if (!open) return null;
  const n = missing.length;

  // The pack finished. markSoldOut writes the reading as the book's full
  // ticket count, so its remaining value leaves inventory on this date —
  // which is the whole point of saying so before the day closes.
  async function soldOut(b: LotteryBook) {
    setBusy(b.bookNumber);
    try {
      const ok = await actions.markSoldOut(b.bookNumber, selectedDate);
      if (ok) showToast(`${bookLabel(b)} closed as sold out`);
    } finally {
      setBusy(null);
    }
  }

  // It sat there and nothing moved. Recording today's reading as the number
  // it already stood on is what makes that a counted zero rather than a gap.
  async function soldNone(b: LotteryBook) {
    setBusy(b.bookNumber);
    try {
      const ok = await actions.setReading(b.bookNumber, selectedDate, startFor(b, selectedDate));
      if (ok) showToast(`${bookLabel(b)} counted — nothing sold today`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Overlay open onClose={onClose} title={n === 0 ? "Finish the day" : "Some books weren't counted"}>
      {n === 0 ? (
        <>
          <p className="helper-inline">Every book out on the floor has a reading for today. Nothing is missing.</p>
          <button className="btn btn-primary btn-block" onClick={onFinish}>
            Finish day
          </button>
        </>
      ) : (
        <>
          <div className="findings">
            <div className="finding finding-warning">
              <div className="finding-title">
                {n} book{n === 1 ? "" : "s"} {n === 1 ? "has" : "have"} no reading today
              </div>
              <div className="finding-detail">
                A book nobody counted looks exactly like a book that sold nothing. Say what happened to each one and
                the reading gets written; a book you answer for drops off this list.
              </div>
            </div>
          </div>
          <ul className="row-list">
            {missing.map((b) => {
              const start = startFor(b, selectedDate);
              const left = Math.max(0, (b.ticketCount || 0) - start);
              const working = busy === b.bookNumber;
              return (
                <li key={b.bookNumber} className="row-item">
                  <div className="row-top">
                    <span className="row-game">
                      <span className={`flag ${tierClass(b.price)}`}>${b.price}</span>
                      <span className="gname">{b.gameName || "Untitled Game"}</span>
                    </span>
                  </div>
                  <div className="row-sub">
                    <span>{bookLabel(b)}</span>
                    <span>
                      at #{start} &middot; {left} left
                    </span>
                  </div>
                  <div className="whathappened">
                    <button className="btn btn-sm btn-gold" disabled={working} onClick={() => soldOut(b)}>
                      {working ? "\u2026" : "Sold out"}
                    </button>
                    <button className="btn btn-sm btn-ghost" disabled={working} onClick={() => soldNone(b)}>
                      Sold none
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="finish-actions">
            <button className="btn btn-primary btn-block" onClick={onGoCount}>
              Go count them
            </button>
            <button className="btn btn-ghost btn-block" onClick={onFinish}>
              Finish anyway
            </button>
          </div>
          <p className="footer-note">
            Going back to the lottery instead? Close this and use Return, so the credit is recorded.
          </p>
        </>
      )}
    </Overlay>
  );
}

type SpreadMode = "fit" | "wide";
const SPREAD_KEY = "tl.daily.spread";

// Desktop-only. Fit is the default because a cropped panel behind a scrollbar
// is worse than a shorter row — but forcing everything side by side is a
// legitimate preference when you want the whole day in one glance, so it's
// offered rather than decided.
function DailySpreadToggle({
  value,
  onChange,
  onBack,
}: {
  value: SpreadMode;
  onChange: (m: SpreadMode) => void;
  onBack: () => void;
}) {
  return (
    <div className="spread-toggle">
      {/* The way out.

          There has always been one, in the tab row — and the tab row is
          display:none above 1100px, which is every desktop. So on the screen
          everybody actually uses, starting a day was a one-way door. */}
      <button className="spread-back" onClick={onBack} title="Back to the day's starting screen">
        &#8592; Back
      </button>
      <span className="spread-label">View</span>
      <button className={value === "fit" ? "active" : ""} onClick={() => onChange("fit")} title="Reflow panels so nothing is cropped">
        Fit to screen
      </button>
      <button className={value === "wide" ? "active" : ""} onClick={() => onChange("wide")} title="All five panels in one row, scrolling sideways if needed">
        Side by side
      </button>
    </div>
  );
}
