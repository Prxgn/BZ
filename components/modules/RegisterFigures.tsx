"use client";

import { useEffect, useState } from "react";

/**
 * "The register rang this today — use its figures."
 *
 * The reason the register and the back office are one app. A store used
 * to read its day off a terminal report and type it into the close-out,
 * one department at a time; when the sales were rung here, the figures
 * are already known and one press puts them on the sheet.
 *
 * Shown only on a day the register actually rang something, and only ever
 * done when asked: a store with a second register that is not this one
 * still types its day, and filling the sheet behind its back would
 * overwrite that.
 */
interface Day {
  sales: number;
  totalCents: number;
}

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function RegisterFigures({ date, onToast, onApplied }: { date: string; onToast: (m: string) => void; onApplied: () => void }) {
  const [day, setDay] = useState<Day | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/register/day?date=${encodeURIComponent(date)}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDay(d?.day ?? null))
      .catch(() => {
        /* aborted or offline: no strip, and the sheet works as it always did */
      });
    return () => ac.abort();
  }, [date]);

  if (!day || day.sales === 0) return null;

  async function apply() {
    setBusy(true);
    try {
      const res = await fetch("/api/register/day", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date }),
      });
      const d = (await res.json().catch(() => null)) as { written?: { name: string }[]; skipped?: string[]; error?: string } | null;
      if (!res.ok || !d) return onToast(d?.error ?? "Couldn't bring the register's figures over");
      const n = d.written?.length ?? 0;
      // Said plainly when a tender had nowhere to go, rather than dropped.
      onToast(
        `${n} figure${n === 1 ? "" : "s"} filled in from the register` +
          (d.skipped?.length ? `. No line on this sheet for ${d.skipped.join(", ")} — add one in Setup › Departments.` : ".")
      );
      onApplied();
    } catch {
      onToast("No connection, so nothing was filled in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="regfig">
      <span>
        The register rang <strong>{day.sales}</strong> sale{day.sales === 1 ? "" : "s"}, <strong>{money(day.totalCents)}</strong>, on this day.
      </span>
      <span className="regfig-s">Fills in the departments it rang, how it was paid, sales tax, voids and no-sales. Fuel and lottery are left as they are.</span>
      <button className="btn btn-gold btn-sm" disabled={busy} onClick={() => void apply()}>
        {busy ? "Filling in…" : "Use the register's figures"}
      </button>
    </div>
  );
}
