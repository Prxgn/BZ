"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { LotteryBook } from "@/lib/lottery/types";
import type { useLotteryStore } from "@/lib/lottery/store";
import { isDayStarted, todayStr } from "@/lib/lottery/logic";
import { useScannerCapture } from "./useScannerCapture";
import type { ScanResult } from "./CameraScanner";
import { clampToToday } from "@/lib/lottery/dates";
import { LotteryCtx, useLottery, type LotteryCtxValue } from "./context";
import { DailyTabs, DateStrip, DayLanding, Header, ModeSwitch, OfficeTabs } from "./Shell";
import { CounterPanel, ReceivePanel, ReportPanel } from "./DailyPanels";
import { ManageBooksPanel, ReportsPanel, SettlementPanel } from "./OfficePanels";
import { DisplayPanel } from "./DisplayPanel";
import { ActivateModal, AddSettlementModal, BookActionsSheet, ReceiveModal, ReturnModal, StoreSettingsModal } from "./Modals";
import { ConfirmModal, Overlay } from "./primitives";
import { booksMissingReading, bookLabel, counterBooks, freeBooks, instantSalesTodayTotal, onlineNetForDate, startFor, tierClass, vendingBooks } from "@/lib/lottery/logic";
import { closeDayCheck, dayHasWork, dayView, stepsFor, type StepId } from "@/lib/lottery/closeDay";
import { parseLayout, type PanelId } from "@/lib/modules/layout";
import { CloseStep, StepBar, StepRail } from "./CloseSteps";
import dynamic from "next/dynamic";
import { scanSupport } from "@/lib/lottery/scan/camera";
import { profileForDigits } from "@/lib/lottery/scan/profiles";

/* The camera screen, and the decoder behind it, are fetched when somebody
   opens them and not before. A dynamic import inside the component was not
   enough on its own: the bundler still grouped the decoder into a chunk the
   first page load pulls, so every clerk downloaded a third of a megabyte of
   barcode library to look at a lottery report. Loading the whole screen this
   way is what actually keeps it out. */
const CameraScanner = dynamic(() => import("./CameraScanner").then((m) => m.CameraScanner), {
  ssr: false,
});

export function LotteryApp({
  store,
  showToast,
  role,
}: {
  /* Owned by the shell, not here. This component is unmounted by opening any
     other module, and holding the data here meant coming back to the lottery
     as it was when the page loaded, with everything saved since missing. */
  store: ReturnType<typeof useLotteryStore>;
  showToast: (msg: string) => void;
  role: "OWNER" | "CLERK";
}) {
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
  const [askedMode, setDayMode] = useState<"steps" | "all">("all");
  const [stepId, setStepId] = useState<StepId>("report");
  const [visited, setVisited] = useState<Set<StepId>>(() => new Set<StepId>(["report"]));
  const [closing, setClosing] = useState(false);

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
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [reviewingScan, setReviewingScan] = useState(false);
  const openCamera = () => {
    setScanResult(null);
    setCameraOpen(true);
  };
  /* Whether to offer the camera at all. The server cannot know, and a button
     that opens a panel saying "not supported" is worse than no button — so
     this is read from the browser, through the one hook that can do that
     without the server and the client disagreeing about what they rendered. */
  const canCamera = useSyncExternalStore(
    () => () => {},
    () => scanSupport(window as never) !== "none",
    () => false
  );

  const { data, ...actions } = store;

  // When somebody went through this day. The clock, not the date: the date is
  // already on the strip, and what you want to know is whether this was done
  // tonight or left to the morning.
  const closedAt = data.reportsByDate?.[selectedDate]?.closedAt ?? null;
  const closedTime = closedAt
    ? new Date(closedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : "";
  /* A closed day is read on one page, whatever was asked for last: the
     steps are how a day gets closed, not how a closed one is looked at. */
  const dayMode = dayView(askedMode, closedAt);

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
    role,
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

  const leftToCount = booksMissingReading(data, selectedDate).length;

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

  // A scan always belongs to the Selling rows, so bring them forward. On a
  // desktop every panel is visible at once and this changes nothing; on a
  // narrow screen it's the difference between seeing the result and not.
  const showSelling = useCallback(() => setActiveTab("counter"), []);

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
        <Header onOpenSettings={() => setSettingsOpen(true)} />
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
          closed={Boolean(closedAt)}
          onStart={() => {
            /* A closed day opens on the whole page. It used to go back
               into the steps, as if it were still to be closed. */
            if (closedAt) {
              setForceLanding(false);
              setDayMode("all");
              return;
            }
            setManualMode(false);
            enterSequence("report");
            actions.startDay(selectedDate);
          }}
          /* Manual is a mode, not a shortcut into the sequence.
             It used to drop you at the Counter step of the same guided walk,
             which is the wrong shape for it: the sequence exists to order a
             scan, and somebody typing End numbers off a rack wants the whole
             day in front of them — the report they are keying, the books
             they are counting and the safe, all at once. */
          onStartManual={() => {
            setManualMode(true);
            setActiveTab("counter");
            setForceLanding(false);
            setDayMode("all");
            actions.startDay(selectedDate);
          }}
          onReceive={() => setReceiveOpen(true)}
          onReturn={() => setReturnOpen(true)}
          onCamera={canCamera ? openCamera : undefined}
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

      {/* Only once the sequence is done. While it runs, the step rail above
          carries its own way out, and two back arrows stacked is the thing
          this bar was supposed to fix. */}
      {appMode === "daily" && started && dayMode === "all" && (
        <DayBackBar
          onBack={() => setForceLanding(true)}
          /* Not on a closed day: the steps close a day, and this one is
             closed. Re-open, on the bar below, brings the button back. */
          onScanMode={
            closedAt
              ? undefined
              : () => {
                  setManualMode(false);
                  enterSequence("report");
                }
          }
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
          className={`${dayMode === "steps" ? "guided" : ""}${slots ? " custom-order" : ""}`}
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
            onCamera={canCamera ? openCamera : undefined}
            onResult={setScanResult}
            onReviewing={setReviewingScan}
            onActivate={(target, machine) => {
              setActivateMachine(machine);
              setActivateTarget(target);
            }}
          />
          <ReceivePanel active={shows("receive")} slot={slots?.receive} onReceive={() => setReceiveOpen(true)} onActivate={() => setActivateTarget("counter")} />
        </main>
      )}

      {/* Not once it is closed: "Finish Day" on a finished day only opened the
          list of uncounted books again. Re-open brings it back. */}
      {appMode === "daily" && started && dayMode === "all" && !closedAt && (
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
        /* The same question the rest of the app asks of a scan: is this a
           length this store's tickets come in? A camera, unlike a trigger
           gun, can hand back a truncated read of a tilted ticket that is
           a valid barcode of the wrong length — so the answer decides
           whether a read is believed at all. */
        accepts={(digits) =>
          profileForDigits(data.lotteryState, digits.length, data.scanLayouts, data.scanProfile) !== null
        }
        /* It stays open. Counting a rack is forty tickets, and a camera that
           shuts after each one is forty trips back to the button. Closing it
           is how somebody says they are done. */
        title="Scan tickets"
        result={scanResult}
        progress={!started ? undefined : leftToCount === 0 ? "Every book counted" : `${leftToCount} left to count`}
        paused={reviewingScan}
        hidden={reviewingScan}
        onScan={(raw) => {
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

/**
 * The way out of a started day.
 *
 * It used to be a row of four choices — the sequence or everything at once,
 * then fit or side by side — and offering them is what made the screen hard
 * to read. Walking the day and reviewing it are not two ways of looking at
 * the same thing a person picks between; one is the job and the other is
 * what you get when the job is done. Putting them side by side as settings
 * asked everybody to decide something that the state of the day already
 * answers, and it put the answer somewhere they then had to go and change.
 *
 * So the sequence runs when you start the day and ends when you close it,
 * and this bar is only a way back. Fit-to-screen is not a preference any
 * more either: a layout that crops a panel behind a scrollbar is not a
 * legitimate alternative to one that does not, whatever the screen.
 *
 * It lives here rather than in the tab row because that row is display:none
 * above 1100px, which is every desktop — which is how starting a day became
 * a one-way door on the screen everybody actually uses.
 */
function DayBackBar({ onBack, onScanMode }: { onBack: () => void; onScanMode?: () => void }) {
  return (
    <div className="daybar">
      <button className="daybar-back" onClick={onBack} title="Back to the day's starting screen">
        &#8592; Back
      </button>
      {/* Not a view toggle: it starts the guided scan, the same thing Start
          End of Day does. It is here because the way into the sequence from
          a day already open was otherwise Back, then start it again. */}
      {onScanMode && (
        <button className="daybar-scan" onClick={onScanMode} title="Walk the day one step at a time, scanning">
          &#9638; Scan mode
        </button>
      )}
    </div>
  );
}
