"use client";

import { useEffect, useRef } from "react";
import { useLottery } from "./context";
import { addDays, fmtDate, isDayStarted, todayStr } from "@/lib/lottery/logic";

export function Header({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { data } = useLottery();

  return (
    <div className="brand-row">
      <div className="brand">
        <span className="mark">$</span>
        <div className="brand-names">
          <span className="store-name">{data.storeName || "Your Store"}</span>
          {data.legalEntity && <span className="legal-entity">{data.legalEntity}</span>}
        </div>
      </div>
      <div className="header-actions">
        <button className="icon-btn" aria-label="Store settings" onClick={onOpenSettings}>
          &#9881;
        </button>
      </div>
    </div>
  );
}

export function ModeSwitch({ appMode, onChange }: { appMode: "daily" | "office"; onChange: (m: "daily" | "office") => void }) {
  return (
    <div className="mode-switch">
      <button className={appMode === "daily" ? "active" : ""} onClick={() => onChange("daily")}>
        Daily Entry
      </button>
      <button className={appMode === "office" ? "active" : ""} onClick={() => onChange("office")}>
        Lottery Office
      </button>
    </div>
  );
}

export function DateStrip({ appMode }: { appMode: "daily" | "office" }) {
  const { data, selectedDate, setSelectedDate } = useLottery();
  const stripRef = useRef<HTMLDivElement>(null);
  const today = todayStr();

  // The strip used to run three days past today. A day that hasn't happened
  // can't have sales, so offering it only invites a mis-tap that files a
  // reading against the wrong day.
  const days: string[] = [];
  for (let i = -11; i <= 3; i++) {
    const d = addDays(selectedDate, i);
    if (d <= today) days.push(d);
  }
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  useEffect(() => {
    const el = stripRef.current?.querySelector(".date-chip.active");
    el?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [selectedDate]);

  // Click-and-drag horizontal scroll for mouse users (touch already scrolls
  // natively). A drag that moves more than a few px suppresses the
  // click that would otherwise fire on release, so dragging never
  // accidentally jumps to whatever date chip is under the cursor.
  const dragRef = useRef({ active: false, moved: false, startX: 0, startScroll: 0 });

  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType !== "mouse" || !stripRef.current) return;
    dragRef.current = { active: true, moved: false, startX: e.clientX, startScroll: stripRef.current.scrollLeft };
  }
  function onPointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag.active || !stripRef.current) return;
    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 4) drag.moved = true;
    stripRef.current.scrollLeft = drag.startScroll - dx;
  }
  function onPointerUp() {
    dragRef.current.active = false;
  }

  if (appMode !== "daily") return null;

  return (
    <div
      className="date-strip"
      ref={stripRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
    >
      {days.map((d) => {
        const dateObj = new Date(d + "T12:00:00");
        return (
          <div
            key={d}
            className={`date-chip${d === selectedDate ? " active" : ""}${d === today ? " today-marker" : ""}`}
            onClick={() => {
              if (dragRef.current.moved) return;
              setSelectedDate(d);
            }}
          >
            <span className="dow">{dow[dateObj.getDay()]}</span>
            {dateObj.getDate()}
          </div>
        );
      })}
      <div className="date-pick">
        {selectedDate < today && isDayStarted(data, selectedDate) && <span className="lock-badge">&#128274;</span>}
        &#128197;
        <input
          type="date"
          style={{ opacity: 0, position: "absolute", width: 34, height: 34, left: 0, top: 0 }}
          value={selectedDate}
          max={today}
          onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
        />
      </div>
    </div>
  );
}

const TAB_LABELS: Record<string, string> = {
  report: "Reports",
  receive: "Receive",
  counter: "Selling",
};

export function DailyTabs({
  activeTab,
  onChange,
  counterCount,
  vendingCount,
  onBack,
  order,
}: {
  activeTab: string;
  onChange: (t: string) => void;
  counterCount: number;
  vendingCount: number;
  onBack: () => void;
  /** The store's arrangement, if it has one. On a phone the order IS the
      tab order: a manager who put Receive first meant it on every screen,
      not only on the ones wide enough to show columns. */
  order?: string[];
}) {
  const tabs = order?.length ? order : ["report", "receive", "counter"];
  return (
    <nav className="tabs">
      <button className="tab-back-btn" aria-label="Back" onClick={onBack}>
        &#8592;
      </button>
      {tabs.map((key) =>
        // Counter and Vending are one panel now, with tabs inside it — a
        // second bar button would just land on the same place.
        key === "counter" ? (
          <button
            key={key}
            className={`tab-btn${activeTab === "counter" || activeTab === "vending" ? " active" : ""}`}
            onClick={() => onChange("counter")}
          >
            Selling <span className="count">{counterCount + vendingCount}</span>
          </button>
        ) : (
          <button key={key} className={`tab-btn${activeTab === key ? " active" : ""}`} onClick={() => onChange(key)}>
            {TAB_LABELS[key] ?? key}
          </button>
        )
      )}
    </nav>
  );
}

export function OfficeTabs({ activeTab, onChange }: { activeTab: string; onChange: (t: string) => void }) {
  return (
    <nav className="office-tabs show">
      {[
        ["settlement", "Settlement"],
        ["manage", "Manage Books"],
        ["reports", "Reports"],
        ["display", "Display"],
      ].map(([key, label]) => (
        <button key={key} className={activeTab === key ? "active" : ""} onClick={() => onChange(key)}>
          {label}
        </button>
      ))}
    </nav>
  );
}

export function DayLanding({
  started,
  closed = false,
  onStart,
  onStartManual,
  onReceive,
  onReturn,
  onCamera,
}: {
  /** Whether this day has already been opened. Reaching this screen used to
      mean it hadn't; now it is also where Back goes, so it has to tell the
      truth about which. */
  started: boolean;
  /** Somebody has been through this day and closed it. It is then a day to
      look at, not one to carry on with. */
  closed?: boolean;
  onStart: () => void;
  onStartManual: () => void;
  onReceive: () => void;
  onReturn: () => void;
  /** Absent where the browser cannot give a page the camera at all. */
  onCamera?: () => void;
}) {
  const { selectedDate } = useLottery();
  const d = new Date(selectedDate + "T12:00:00");
  const label = selectedDate === todayStr() ? "Today" : d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  return (
    <section className="day-landing show">
      <div className="day-landing-card">
        <span className="glyph">&#127915;</span>
        <h2>{label}</h2>
        <p>
          {closed
            ? "This day is closed. Open it to see everything on one page: anything on it can still be changed."
            : started
            ? "This day is already open. Pick up where you left off, or receive and return books without touching the count."
            : "This day hasn't been started yet. Choose how you'll enter today's sales — receive or return books any time either way."}
        </p>
        <div className="day-landing-actions">
          <button className="btn btn-primary btn-block" onClick={onStart}>
            {closed ? "See the day \u2192" : started ? "Carry on with the day \u2192" : "Start End of Day \u2192"}
          </button>
          {/* The app has always worked by typing — but when the scanner dies
              mid-shift nobody knows that, and a scanner that does nothing
              reads as an app that does nothing. This says it out loud. */}
          {!started && !closed && (
            <button className="btn btn-ghost btn-block" onClick={onStartManual}>
              &#9998; Enter by hand (no scanner)
            </button>
          )}
          {/* The phone IS the scanner, for anyone away from the counter. */}
          {onCamera && (
            <button className="btn btn-gold btn-block" onClick={onCamera}>
              &#128247; Scan with the camera
            </button>
          )}
          <button className="btn btn-ghost btn-block" onClick={onReceive}>
            + Receive Books
          </button>
          <button className="btn btn-ghost btn-block" onClick={onReturn}>
            &#8630; Return Books
          </button>
        </div>
      </div>
    </section>
  );
}

export { fmtDate };
