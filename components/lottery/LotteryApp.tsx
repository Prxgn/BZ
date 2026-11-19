"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
import { booksMissingReading, bookLabel, counterBooks, freeBooks, instantSalesTodayTotal, onlineNetForDate, startFor, tierClass, vendingBooks } from "@/lib/lottery/logic";
import { closeDayCheck, dayHasWork, stepsFor, type StepId } from "@/lib/lottery/closeDay";
import { parseLayout, type PanelId } from "@/lib/modules/layout";
import { CloseStep, StepBar, StepRail } from "./CloseSteps";
import dynamic from "next/dynamic";
import { scanSupport } from "@/lib/lottery/scan/camera";

/* The camera screen, and the decoder behind it, are fetched when somebody
   opens them and not before. A dynamic import inside the component was not
   enough on its own: the bundler still grouped the decoder into a chunk the
   first page load pulls, so every clerk downloaded a third of a megabyte of
   barcode library to look at a lottery report. Loading the whole screen this
   way is what actually keeps it out. */
const CameraScanner = dynamic(() => import("./CameraScanner").then((m) => m.CameraScanner), {
  ssr: false,
});

export function LotteryApp({ initialData }: { initialData: LotteryData }) {
  const [selectedDate, setSelectedDateRaw] = useState(todayStr());
  const [appMode, setAppMode] = useState<"daily" | "office">("daily");
  const [activeTab, setActiveTab] = useState("report");
  const [officeTab, setOfficeTab] = useState("settlement");
  const [forceLanding, setForceLanding] = useState(false);

  /* -------------------------------------------------------
     Closing the day as a sequence.

     The panels have always been here; what was missing was an order, a way
     to know what is next, and a finish line. "steps" walks them one at a
     time; "all" is the old everything-at-once view, kept because somebody
     who knows the job cold should not be made to click Next five times.
  ------------------------------------------------------- */
  /*
   * Review by default, NOT the sequence.
   *
   * This defaulted to "steps" and nothing reset it when the date changed,
   * so every started day opened as a close-out procedure — including one
   * from three weeks ago somebody only wanted to look at, parked on
   * whichever step they last touched. The sequence is the act of closing a
   * day. Looking at a day is not closing it.
   */
  const [dayMode, setDayMode] = useState<"steps" | "all">("all");
  const [stepId, setStepId] = useState<StepId>("report");
  const [visited, setVisited] = useState<Set<StepId>>(() => new Set<StepId>(["report"]));
  const [closing, setClosing] = useState(false);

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
  const [cameraOpen, setCameraOpen] = useState(false);
  /* Whether to offer the camera at all. The server cannot know, and a button
     that opens a panel saying "not supported" is worse than no button — so
     this is read from the browser, through the one hook that can do that
     without the server and the client disagreeing about what they rendered. */
  const canCamera = useSyncExternalStore(
    () => () => {},
    () => scanSupport(window as never) !== "none",
    () => false
  );

  const { data, ...actions } = useLotteryStore(initialData, showToast);

  // The steps this store actually has, and where in them we are.
  const steps = useMemo(() => stepsFor(data), [data]);
  const at = Math.max(0, steps.findIndex((x: { id: StepId }) => x.id === stepId));
  /** Enter the close-out sequence at a given step. Pressing Start End of
      Day is the only thing that does this — a scan or a date change leaves
      you reviewing, which is what you were doing. */
  const enterSequence = useCallback((id: StepId) => {
    // Leaving the landing is part of entering the sequence. Without this,
    // Back then "Carry on with the day" was a dead button: startDay is a
    // no-op on a day already started, so nothing moved.
    setForceLanding(false);
    setDayMode("steps");
    setStepId(id);
    setVisited(new Set<StepId>([id]));
  }, []);

  const goToStep = useCallback((id: StepId) => {
    setStepId(id);
    setVisited((v) => new Set(v).add(id));
  }, []);
  /** Which panel is on screen. The sequence decides when it is driving;
      otherwise the old tab state does, exactly as before. */
  const shows = useCallback(
    (id: StepId) => (dayMode === "steps" ? stepId === id : activeTab === id),
    [dayMode, stepId, activeTab]
  );

  const setSelectedDate = useCallback(
    (d: string) => {
      // The strip and the picker both stop at today, but this is the one place
      // every path goes through — a typed date, a restored session, a deep
      // link. Clamping here means no caller has to remember.
      const capped = clampToToday(d);
      if (capped !== d) showToast("That day hasn't happened yet");
      setSelectedDateRaw(capped);
      setForceLanding(false);
      // Moving to another day leaves the sequence. Carrying a half-walked
      // close-out across to a different date is how it ended up looking
      // like every day was mid-close forever.
      setDayMode("all");
      setStepId("report");
      setVisited(new Set<StepId>(["report"]));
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

  /*
   * A day only gets the "Start End of Day" screen when there is genuinely
   * nothing on it. The flag alone was never enough: a day can carry
   * readings, typed report figures or books received without anybody having
   * pressed the button, and offering to START a day with an afternoon's
   * work already in it reads as an app that has not been paying attention.
   */
  const started = (isDayStarted(data, selectedDate) || dayHasWork(data, selectedDate)) && !forceLanding;

  /* The store's own arrangement of the daily panels, set once in Setup.
     Null means nobody has arranged anything, and the grid keeps its named
     areas — the layout this app shipped with. Only a store that chose
     something else gets the flowing grid, so a default store cannot be
     broken by a feature it never touched. */
  const arranged = data.dailyLayout ?? null;
  const slots = useMemo(() => {
    if (!arranged) return null;
    const blocks = parseLayout(arranged);
    const out = {} as Record<PanelId, { order: number; wide: boolean }>;
    blocks.forEach((b, i) => { out[b.id] = { order: i, wide: b.wide }; });
    return out;
  }, [arranged]);

  // The same arrangement, as a list of ids — what the tab row follows on a
  // narrow screen, where the order is all the arrangement there is.
  const tabOrder = useMemo(
    () => (arranged ? parseLayout(arranged).map((b) => b.id) : undefined),
    [arranged]
  );

  // When somebody went through this day. The clock, not the date: the date is
  // already on the strip, and what you want to know is whether this was done
  // tonight or left to the morning.
  const closedAt = data.reportsByDate?.[selectedDate]?.closedAt ?? null;
  const closedTime = closedAt
    ? new Date(closedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : "";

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

      {/* Not while the sequence is running. The step rail below IS the
          navigation then — shows() ignores activeTab entirely in step mode,
          so the tab row steers nothing and only costs a bar. On a desktop it
          was hidden by the container query anyway; on a phone it meant two
          navigations for one job, stacked, each with its own back arrow. */}
      {appMode === "daily" && started && dayMode !== "steps" && (
        <DailyTabs
          activeTab={activeTab}
          onChange={setActiveTab}
          counterCount={counterBooks(data, selectedDate).length}
          vendingCount={vendingBooks(data, undefined, selectedDate).length + freeBooks(data).length}
          onBack={() => setForceLanding(true)}
          order={tabOrder}
        />
      )}
      {appMode === "office" && <OfficeTabs activeTab={officeTab} onChange={setOfficeTab} />}

      {appMode === "daily" && !started && (
        <DayLanding
          started={isDayStarted(data, selectedDate)}
          onStart={() => {
            setManualMode(false);
            enterSequence("report");
            actions.startDay(selectedDate);
          }}
          onStartManual={() => {
            setManualMode(true);
            setActiveTab("counter");
            // No scanner means the counting is the job, so it starts there.
            enterSequence("counter");
            actions.startDay(selectedDate);
          }}
          onReceive={() => setReceiveOpen(true)}
          onReturn={() => setReturnOpen(true)}
          onCamera={canCamera ? () => setCameraOpen(true) : undefined}
        />
      )}

      {appMode === "daily" && started && dayMode === "steps" && (
        <StepRail
          steps={steps}
          current={stepId}
          done={visited}
          onPick={goToStep}
          onBack={() => setForceLanding(true)}
        />
      )}

      {appMode === "daily" && started && (
        <DailySpreadToggle
          value={spread}
          onChange={changeSpread}
          onBack={() => setForceLanding(true)}
          dayMode={dayMode}
          onDayMode={setDayMode}
        />
      )}

      {appMode === "daily" && started && dayMode === "all" && closedAt && (
        <div className="day-closed">
          <span className="k">Closed {closedTime}</span>
          <span className="s">Nothing is locked — change anything on this page and it saves as normal.</span>
          <button className="btn btn-ghost btn-sm" onClick={() => actions.closeDay(selectedDate, false)}>
            Re-open
          </button>
        </div>
      )}

      {appMode === "daily" && started && dayMode === "steps" && stepId !== "close" && (
        <StepBar
          step={steps[at]}
          isLast={at === steps.length - 1}
          canPrev={at > 0}
          onNext={() => goToStep(steps[Math.min(at + 1, steps.length - 1)].id)}
          onPrev={() => goToStep(steps[Math.max(at - 1, 0)].id)}
        />
      )}

      {appMode === "daily" && started && (
        // All four panels stay mounted (not just the active tab): the desktop
        // media query (>=1100px) shows every panel at once as grid columns,
        // same as ticketledger_1.html — only the mobile CSS actually hides
        // the inactive ones via .panel/.panel.active.
        <main
          id="dailyMain"
          className={`${spread === "wide" ? "spread-wide" : ""}${dayMode === "steps" ? " guided" : ""}${slots ? " custom-order" : ""}`}
        >
          {dayMode === "steps" && stepId === "close" && (
            <CloseStep
              check={closeDayCheck(data, selectedDate)}
              cashBalance={onlineNetForDate(data, selectedDate) + instantSalesTodayTotal(data, selectedDate)}
              onGoTo={goToStep}
              closing={closing}
              onClose={async () => {
                setClosing(true);
                try {
                  // Missing readings are the one thing worth settling before
                  // the day is written down as done, so that question still
                  // gets asked — but the close itself is recorded either way.
                  if (closeDayCheck(data, selectedDate).missingReadings.length > 0) {
                    setFinishOpen(true);
                    return;
                  }
                  const ok = await actions.closeDay(selectedDate);
                  if (ok) {
                    setDayMode("all");
                    showToast("Day closed");
                  }
                } finally {
                  setClosing(false);
                }
              }}
            />
          )}
          <ReportPanel active={shows("report")} slot={slots?.report} />
          <CounterPanel
            slot={slots?.counter}
            forceView={dayMode === "steps" ? (stepId === "vending" ? "vending" : "counter") : undefined}
            active={shows("counter") || shows("vending")}
            queuedScan={queuedScan}
            onQueuedScanHandled={() => setQueuedScan(null)}
            onScan={showSelling}
            onActivate={(target, machine) => {
              setActivateMachine(machine);
              setActivateTarget(target);
            }}
          />
          <ReceivePanel active={shows("receive")} slot={slots?.receive} onReceive={() => setReceiveOpen(true)} onActivate={() => setActivateTarget("counter")} />
          <ReturnPanel active={shows("return")} slot={slots?.return} onReturn={() => setReturnOpen(true)} />
        </main>
      )}

      {appMode === "daily" && started && dayMode === "all" && (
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

      {/* The camera feeds the same queue the counter scanner does, so a book
          read off a phone and a book read off the trigger gun arrive at
          exactly the same place. */}
      <CameraScanner
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onScan={(raw) => {
          setCameraOpen(false);
          setAppMode("daily");
          setForceLanding(false);
          setQueuedScan(raw);
          if (!started) actions.startDay(selectedDate);
        }}
      />

      <FinishDayModal
        open={finishOpen}
        onClose={() => setFinishOpen(false)}
        missing={booksMissingReading(data, selectedDate)}
        onGoCount={() => {
          setFinishOpen(false);
          setActiveTab("counter");
        }}
        onFinish={async () => {
          setFinishOpen(false);
          const ok = await actions.closeDay(selectedDate);
          setDayMode("all");
          if (ok) showToast("Day closed");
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
  dayMode,
  onDayMode,
}: {
  value: SpreadMode;
  onChange: (m: SpreadMode) => void;
  onBack: () => void;
  dayMode: "steps" | "all";
  onDayMode: (m: "steps" | "all") => void;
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
      {/* The sequence, or everything at once. Somebody who knows the job
          cold should not be made to click Next five times. */}
      <button
        className={dayMode === "steps" ? "active" : ""}
        onClick={() => onDayMode("steps")}
        title="One step at a time, in order, ending on a check"
      >
        Step by step
      </button>
      <button
        className={dayMode === "all" ? "active" : ""}
        onClick={() => onDayMode("all")}
        title="Every panel on screen together"
      >
        All at once
      </button>
      {dayMode === "all" && (
        <>
          <button className={value === "fit" ? "active" : ""} onClick={() => onChange("fit")} title="Reflow panels so nothing is cropped">
            Fit to screen
          </button>
          <button className={value === "wide" ? "active" : ""} onClick={() => onChange("wide")} title="All five panels in one row, scrolling sideways if needed">
            Side by side
          </button>
        </>
      )}
    </div>
  );
}
