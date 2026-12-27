"use client";

import { useEffect, useRef } from "react";
import { addDays, todayStr } from "@/lib/lottery/logic";

/**
 * Picking a day in the back-office modules.
 *
 * The native date input is three gestures — open the picker, find the month,
 * click the number — to move back one day, which is the move somebody makes
 * forty times an afternoon while they catch up on paperwork. The Lottery side
 * solved this with a strip of days you tap; this is that idea for the
 * modules, shaped for a toolbar rather than a full-width header: a shorter
 * run, a step arrow at each end, and the calendar kept for the one time a
 * month somebody needs to jump to July.
 *
 * Nothing past today. A day that hasn't happened cannot have sales in it, and
 * offering it only invites a mis-tap that files a figure against the wrong
 * date.
 */
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function DayPicker({
  date,
  onChange,
  label = "Date",
  filled,
}: {
  date: string;
  onChange: (d: string) => void;
  label?: string;
  /** The days that already have something recorded: drawn a shade darker,
      so the day that was skipped is the one that stands out. */
  filled?: ReadonlySet<string>;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const today = todayStr();

  // Seven back and two forward, clipped at today — enough to cover "the last
  // week" without the strip becoming a scrollbar of its own.
  const days: string[] = [];
  for (let i = -7; i <= 2; i++) {
    const d = addDays(date, i);
    if (d <= today) days.push(d);
  }

  useEffect(() => {
    stripRef.current?.querySelector(".dp-chip.on")?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [date]);

  const step = (n: number) => {
    const next = addDays(date, n);
    if (next <= today) onChange(next);
  };

  return (
    <div className="dp">
      <span className="dp-label">{label}</span>
      <div className="dp-row">
        <button className="dp-step" onClick={() => step(-1)} aria-label="Previous day">
          ‹
        </button>
        <div className="dp-strip" ref={stripRef}>
          {days.map((d) => {
            const t = new Date(d + "T12:00:00");
            return (
              <button
                key={d}
                className={`dp-chip${d === date ? " on" : ""}${d === today ? " today" : ""}${filled?.has(d) ? " has" : ""}`}
                /* Said as well as shaded: a shade alone tells a screen
                   reader, and anybody who cannot tell the two greys apart,
                   nothing. */
                title={filled ? (filled.has(d) ? "Something is recorded on this day" : "Nothing recorded on this day yet") : undefined}
                onClick={() => onChange(d)}
              >
                <span className="dp-dow">{DOW[t.getDay()]}</span>
                <span className="dp-num">{t.getDate()}</span>
              </button>
            );
          })}
        </div>
        <button className="dp-step" onClick={() => step(1)} disabled={date >= today} aria-label="Next day">
          ›
        </button>
        {/* The jump-to-anywhere, kept but out of the way. The input carries
            the picker; the label over it is what you actually click. */}
        <label className="dp-cal" title="Pick any date">
          🗓
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && onChange(e.target.value)} />
        </label>
      </div>
    </div>
  );
}
