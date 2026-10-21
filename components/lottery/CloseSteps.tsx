"use client";

import { lottoMoney } from "@/lib/lottery/logic";
import type { DayCheck, Step, StepId } from "@/lib/lottery/closeDay";

/* ---------------------------------------------------------
   Where you are, and what is next.

   One job per step, in order, with the instruction at the top and the way
   on at the bottom. The rail is not decoration: it is the answer to "am I
   done", which the day's panels could never give on their own.
--------------------------------------------------------- */
export function StepRail({
  steps,
  current,
  done,
  onPick,
  onBack,
}: {
  steps: Step[];
  current: StepId;
  /** Steps already walked past. Not "complete" — nothing here is required —
      just how far along the person has got. */
  done: Set<StepId>;
  onPick: (id: StepId) => void;
  onBack: () => void;
}) {
  const at = steps.findIndex((s) => s.id === current);
  return (
    <div className="steps">
      <button className="steps-back" onClick={onBack} title="Back to the day's starting screen">
        &#8592;
      </button>
      {steps.map((s, i) => (
        <button
          key={s.id}
          className={`step${s.id === current ? " on" : ""}${done.has(s.id) ? " done" : ""}`}
          onClick={() => onPick(s.id)}
          aria-current={s.id === current ? "step" : undefined}
        >
          <span className="step-n">{done.has(s.id) && s.id !== current ? "✓" : i + 1}</span>
          <span className="step-l">{s.label}</span>
        </button>
      ))}
      <span className="steps-of">
        Step {at + 1} of {steps.length}
      </span>
    </div>
  );
}

/** The instruction, and the way on. */
export function StepBar({
  step,
  isLast,
  onNext,
  onPrev,
  canPrev,
}: {
  step: Step;
  isLast: boolean;
  onNext: () => void;
  onPrev: () => void;
  canPrev: boolean;
}) {
  return (
    <div className="stepbar">
      <span className="stepbar-say">{step.instruction}</span>
      <span className="stepbar-go">
        {canPrev && (
          <button className="btn btn-ghost btn-sm" onClick={onPrev}>
            Back
          </button>
        )}
        {!isLast && (
          <button className="btn btn-gold btn-sm" onClick={onNext}>
            Next &#8594;
          </button>
        )}
      </span>
    </div>
  );
}

/* ---------------------------------------------------------
   The finish line.

   Nothing here refuses to let a day close — a manager has to be able to
   finish a day whatever the screen thinks. But the difference between
   finishing and giving up should be on the screen, so it says exactly what
   is outstanding and offers to go and fix it.
--------------------------------------------------------- */
export function CloseStep({
  check,
  cashBalance,
  onGoTo,
  onClose,
  closing,
}: {
  check: DayCheck;
  cashBalance: number;
  onGoTo: (id: StepId) => void;
  onClose: () => void;
  closing: boolean;
}) {
  const { missingReadings, mismatches, clean } = check;

  return (
    <section className="panel active close-step">
      <h2 className="col-title">Close the day</h2>

      <div className={`close-verdict${clean ? " clean" : ""}`}>
        <span className="k">{clean ? "Everything is counted" : "Worth a look first"}</span>
        <span className="v">{lottoMoney(cashBalance)}</span>
        <span className="s">Cash balance for the day — online and instant, net of pays</span>
      </div>

      {missingReadings.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h3>Not counted today</h3>
            <span className="row-value">{missingReadings.length}</span>
          </div>
          <div className="card-body">
            <p className="helper-inline">
              A book nobody counted looks exactly like a book that sold nothing, and the difference is real money. If
              one of these sold out or went back, say so on its row rather than leaving it blank.
            </p>
            <ul className="row-list">
              {missingReadings.slice(0, 12).map((b) => (
                <li key={b.bookNumber} className="row-item">
                  <div className="row-top">
                    <span className="row-game">
                      <span className="gname">{b.gameName || `Game ${b.gameNumber || "—"}`}</span>
                      <span className="hint">{b.bookNumber}</span>
                    </span>
                    <span className="row-value">${b.price}</span>
                  </div>
                </li>
              ))}
            </ul>
            {missingReadings.length > 12 && (
              <p className="footer-note">and {missingReadings.length - 12} more.</p>
            )}
            <button className="btn btn-gold btn-block" onClick={() => onGoTo("counter")}>
              Go and count them
            </button>
          </div>
        </div>
      )}

      {mismatches.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h3>The paper and the scan disagree</h3>
            <span className="row-value">{mismatches.length}</span>
          </div>
          <div className="card-body">
            {mismatches.map((m) => (
              <div className="field-row readonly" key={m.what}>
                <label>
                  {m.what}
                  <span className="hint">
                    report says {m.reported}, {m.counted} scanned
                  </span>
                </label>
                <span className="row-value warn">
                  {m.reported > m.counted ? `${m.reported - m.counted} short` : `${m.counted - m.reported} over`}
                </span>
              </div>
            ))}
            <button className="btn btn-ghost btn-block" onClick={() => onGoTo("report")}>
              Back to the report
            </button>
          </div>
        </div>
      )}

      {clean && (
        <div className="card">
          <div className="card-body">
            <p className="helper-inline">
              Every book that is out has a reading against it, and everything typed off the paper report matches what
              was scanned. Nothing is outstanding.
            </p>
          </div>
        </div>
      )}

      <div className="action-bar">
        <button className="btn btn-primary btn-block" onClick={onClose} disabled={closing}>
          {closing ? "Closing…" : clean ? "Close the day ✓" : "Close the day anyway"}
        </button>
      </div>
      <p className="footer-note">
        Closing does not lock anything — the day stays open to correct. It records that somebody went through it.
      </p>
    </section>
  );
}
