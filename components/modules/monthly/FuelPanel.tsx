"use client";

import { useEffect, useState } from "react";
import { money } from "../common";
import { DayBars, GraphPanel, TankGauge } from "../charts";
import { FuelBookPanel } from "./FuelBook";

interface GradeRow {
  grade: string;
  tanks: number[];
  capacity: number;
  opening: number;
  delivered: number;
  sold: number;
  actual: number | null;
  variance: number;
  boughtGallons: number;
  boughtCost: number;
  costPerGallon: number | null;
  soldAtCost: number | null;
  days: { date: string; opening: number; delivered: number; sold: number; actual: number; variance: number }[];
}

interface Tank {
  id: string;
  tankNumber: number;
  grade: string;
  capacity: number;
  gallons: number | null;
  date: string | null;
  variance: number;
  pct: number | null;
}

interface Payload {
  grades: GradeRow[];
  tanks: Tank[];
  purchases: { cost: number; gallons: number; costPerGallon: number | null; itemised: boolean; invoicedGallons: number };
}

const GRADE_NAMES: Record<string, string> = {
  REG: "Regular",
  MID: "Mid grade",
  PRE: "Premium",
  DSL: "Diesel",
};

const GRADE_COLOURS: Record<string, string> = {
  REG: "var(--chart-1)",
  MID: "var(--chart-2)",
  PRE: "var(--chart-3)",
  DSL: "var(--chart-4)",
};

const gal = (n: number) => Math.round(n).toLocaleString();

// Fuel by grade, and what is actually in the ground.
//
// The gallons come from the tank readings rather than the register: a store
// with no POS feed still sticks its tanks every morning, and that reading is
// a figure somebody already writes down.
export function MonthlyFuelPanel({
  start,
  end,
  onToast,
}: {
  start: string;
  end: string;
  onToast: (m: string) => void;
}) {
  const [d, setD] = useState<Payload | null>(null);
  // Which window the figures on screen belong to. Loading is derived from it
  // rather than held separately, so there is no state to set while the effect
  // below is still running.
  const [loadedRange, setLoadedRange] = useState<string | null>(null);
  const range = `${start}:${end}`;

  // Applied in the promise's callback rather than in the effect body — the
  // state lands when the server answers, not while React is still rendering.
  // Aborted on a month change, so clicking along the strip cannot let a slow
  // answer overwrite a fast one.
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/reports/fuel-month?start=${start}&end=${end}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!body) return onToast("Couldn't build the fuel month");
        setD(body);
        setLoadedRange(`${start}:${end}`);
      })
      .catch(() => {
        /* aborted, or offline — the panel keeps what it had */
      });
    return () => ac.abort();
  }, [start, end, onToast]);

  if (!d || loadedRange !== range) return <div className="empty-state">Building the month…</div>;

  /* A store with no tanks on file still buys and sells fuel, and the book
     is built from the deliveries and the close-out: it is shown either way. */
  if (d.tanks.length === 0) {
    return (
      <>
        <FuelBookPanel start={start} end={end} onToast={onToast} />
        <div className="empty-state">
          <p style={{ fontWeight: 700, marginBottom: 6 }}>No tanks set up</p>
          <p>Add each underground tank under Fuel → Tanks, and what is in the ground fills in from the readings taken against them.</p>
        </div>
      </>
    );
  }

  const withDays = d.grades.filter((g) => g.days.length > 0);
  // Every date any grade was read on, so the chart's bars line up across
  // grades rather than each series counting its own days.
  const dates = [...new Set(withDays.flatMap((g) => g.days.map((x) => x.date)))].sort();
  const soldFor = (g: GradeRow, date: string) => g.days.find((x) => x.date === date)?.sold ?? 0;

  const totalSold = d.grades.reduce((t, g) => t + g.sold, 0);
  const totalDelivered = d.grades.reduce((t, g) => t + g.delivered, 0);
  const totalVariance = d.grades.reduce((t, g) => t + g.variance, 0);

  return (
    <>
      {/* The book first: what fuel made is what the month is opened for.
          The gauges and the reading figures under it are the tanks' side. */}
      <FuelBookPanel start={start} end={end} onToast={onToast} />

      <div className="tanks">
        {d.tanks.map((t) => (
          <TankGauge
            key={t.id}
            label={`${GRADE_NAMES[t.grade] ?? t.grade} · #${t.tankNumber}`}
            sub={t.date ? `stuck ${t.date.slice(5)}` : undefined}
            gallons={t.gallons}
            capacity={t.capacity}
            pct={t.pct}
          />
        ))}
      </div>

      <div className="tiles">
        <Tile label="Sold" value={`${gal(totalSold)} gal`} hero />
        <Tile label="Delivered" value={`${gal(totalDelivered)} gal`} />
        <Tile label="Delivery cost" value={money(d.purchases.cost)} sub={d.purchases.costPerGallon !== null ? `$${d.purchases.costPerGallon.toFixed(3)}/gal` : "no invoices in range"} />
        <Tile
          label="Variance"
          value={`${totalVariance >= 0 ? "" : "-"}${gal(Math.abs(totalVariance))} gal`}
          sub="actual against book"
        />
      </div>

      {dates.length > 1 && (
        <GraphPanel title="Gallons sold by day" storageKey="monthly-fuel" summary={`${gal(totalSold)} gallons over ${dates.length} days`}>
          <DayBars
            labels={dates.map((x) => x.slice(8))}
            series={withDays.map((g) => ({
              label: GRADE_NAMES[g.grade] ?? g.grade,
              values: dates.map((date) => soldFor(g, date)),
              colour: GRADE_COLOURS[g.grade] ?? "var(--ink-soft)",
            }))}
            format={(n) => `${gal(n)} gal`}
          />
        </GraphPanel>
      )}

      <div className="card">
        <div className="card-head">
          <h3>By grade</h3>
          <span className="row-value">{gal(totalSold)} gal sold</span>
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Grade</th>
                  <th>Tanks</th>
                  <th>Capacity</th>
                  <th>Opening</th>
                  <th>Delivered</th>
                  <th>Sold</th>
                  <th>In ground</th>
                  <th>Cost / gal</th>
                  <th>Sold at cost</th>
                  <th>Variance</th>
                </tr>
              </thead>
              <tbody>
                {d.grades.map((g) => (
                  <tr key={g.grade}>
                    <td>{GRADE_NAMES[g.grade] ?? g.grade}</td>
                    <td>{g.tanks.map((n) => `#${n}`).join(" ") || "—"}</td>
                    <td>{g.capacity ? gal(g.capacity) : "—"}</td>
                    <td>{g.days.length ? gal(g.opening) : "—"}</td>
                    <td>{g.delivered ? gal(g.delivered) : "—"}</td>
                    <td>{g.sold ? gal(g.sold) : "—"}</td>
                    <td>{g.actual !== null ? gal(g.actual) : "—"}</td>
                    <td>{g.costPerGallon !== null ? `$${g.costPerGallon.toFixed(4)}` : "—"}</td>
                    <td>{g.soldAtCost !== null ? money(g.soldAtCost) : "—"}</td>
                    <td className={Math.abs(g.variance) > 0.5 ? "warn" : ""}>
                      {g.days.length ? gal(g.variance) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td />
                  <td>{gal(d.grades.reduce((t, g) => t + g.capacity, 0))}</td>
                  <td />
                  <td>{gal(totalDelivered)}</td>
                  <td>{gal(totalSold)}</td>
                  <td />
                  <td />
                  <td>{money(d.grades.reduce((t, g) => t + (g.soldAtCost ?? 0), 0))}</td>
                  <td>{gal(totalVariance)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="helper-inline">
            Gallons are the tank readings, not the register. Variance is what the tank actually held against opening
            plus delivered less sold — the figure that finds a leak, a miscalibrated pump or a reading entered wrong.
            {d.purchases.gallons > 0 && !d.purchases.itemised
              ? " Cost per grade is missing for part of this window: some deliveries were recorded without being broken out by grade, so those gallons have no price against them. Record a drop under Daily \u2192 Fuel and each grade gets its own."
              : ""}
          </p>
        </div>
      </div>
    </>
  );
}

function Tile({ label, value, sub, hero }: { label: string; value: string; sub?: string; hero?: boolean }) {
  return (
    <div className={`tile${hero ? " hero" : ""}`}>
      <span className="lbl">{label}</span>
      <span className="val">{value}</span>
      {sub && <span className="sub">{sub}</span>}
    </div>
  );
}
