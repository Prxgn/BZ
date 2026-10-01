"use client";

import { useEffect, useState } from "react";
import { lottoMoney } from "@/lib/lottery/logic";
import type { LotteryMonth } from "@/lib/lottery/logic";
import { DayBars, GraphPanel } from "../charts";

interface Payload {
  month: string;
  months: string[];
  label: string;
  commissionRate: number;
  report: LotteryMonth;
  commission: { lotto: number; scratchoff: number; total: number };
}

// A month of lottery as a ledger: what sold, what was paid out, and the
// scratch-off inventory walking from Begin to End one row at a time.
//
// Whole dollars throughout. Lottery does not deal in change, and a column of
// figures ending in .00 thirty times over is thirty pieces of noise between
// the reader and the number they came for.
export function MonthlyLotteryPanel({ month, onToast }: { month: string; onToast: (m: string) => void }) {
  const [d, setD] = useState<Payload | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);

  // Aborted on a month change, and the answer only applied if it is still
  // the month being asked about. Without this, two requests in flight could
  // finish out of order and leave the screen marked as holding a month it
  // was no longer showing — which renders as "building" and never stops.
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/reports/lottery-month?month=${encodeURIComponent(month)}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!body) return onToast("Couldn't build that month");
        setD(body);
        setLoaded(month);
      })
      .catch(() => {
        /* aborted, or offline — the panel keeps what it had */
      });
    return () => ac.abort();
  }, [month, onToast]);

  if (!d || loaded !== month) return <div className="empty-state">Building the month…</div>;

  const r = d.report;
  // Days with nothing against them are dropped. A thirty-one row grid where
  // eleven rows are blank is eleven rows of hunting.
  const rows = r.days.filter(
    (x) => x.onlineSale || x.onlinePays || x.instantSales || x.paysInstant || x.received || x.wholeReturn || x.partReturn
  );

  if (rows.length === 0) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700, marginBottom: 6 }}>Nothing recorded for {r.label}</p>
        <p>Start a day under Lottery and the month fills in from it.</p>
      </div>
    );
  }

  const dayLabel = (iso: string) => iso.slice(8);

  return (
    <>
      <GraphPanel
        title="The shape of the month"
        storageKey="monthly-lottery"
        summary={`${lottoMoney(r.total)} net over ${rows.length} days`}
      >
        <DayBars
          labels={rows.map((x) => dayLabel(x.date))}
          series={[
            { label: "Instant", values: rows.map((x) => x.instantSales), colour: "var(--chart-1)" },
            { label: "Online", values: rows.map((x) => x.onlineSale), colour: "var(--chart-2)" },
          ]}
          format={lottoMoney}
        />
      </GraphPanel>

      <div className="card">
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table grid-table">
              <thead>
                <tr className="group-row">
                  <th />
                  <th colSpan={3}>Sale</th>
                  <th colSpan={3}>Paid out</th>
                  <th colSpan={6}>Scratch-off inventory</th>
                  <th colSpan={2}>Commission</th>
                </tr>
                <tr>
                  <th>Date</th>
                  <th>Online</th>
                  <th>Instant</th>
                  <th>Total</th>
                  <th>Online</th>
                  <th>Instant</th>
                  <th>Total</th>
                  <th>Begin</th>
                  <th>Received</th>
                  <th>Whole rtn</th>
                  <th>Part rtn</th>
                  <th>Sold</th>
                  <th>End</th>
                  <th>Lotto</th>
                  <th>Scratch</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => {
                  const lotto = Math.round((x.onlineNet || 0) * d.commissionRate);
                  const scratch = Math.round((x.instant || 0) * d.commissionRate);
                  return (
                    <tr key={x.date}>
                      <td>{dayLabel(x.date)}</td>
                      <td>{cell(x.onlineSale)}</td>
                      <td>{cell(x.instantSales)}</td>
                      <td className="lead">{cell(x.onlineSale + x.instantSales)}</td>
                      <td>{cell(x.onlinePays)}</td>
                      <td>{cell(x.paysInstant)}</td>
                      <td className="lead">{cell(x.onlinePays + x.paysInstant)}</td>
                      <td>{cell(x.begin)}</td>
                      <td>{cell(x.received)}</td>
                      <td>{cell(x.wholeReturn)}</td>
                      <td>{cell(x.partReturn)}</td>
                      <td>{cell(x.sold)}</td>
                      <td className="lead">{cell(x.end)}</td>
                      <td>{cell(lotto)}</td>
                      <td>{cell(scratch)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{lottoMoney(sum(rows, (x) => x.onlineSale))}</td>
                  <td>{lottoMoney(r.instantSales)}</td>
                  <td className="lead">{lottoMoney(sum(rows, (x) => x.onlineSale) + r.instantSales)}</td>
                  <td>{lottoMoney(sum(rows, (x) => x.onlinePays))}</td>
                  <td>{lottoMoney(r.paysInstant)}</td>
                  <td className="lead">{lottoMoney(sum(rows, (x) => x.onlinePays) + r.paysInstant)}</td>
                  <td>{lottoMoney(r.beginInventory)}</td>
                  <td>{lottoMoney(sum(rows, (x) => x.received))}</td>
                  <td>{lottoMoney(sum(rows, (x) => x.wholeReturn))}</td>
                  <td>{lottoMoney(sum(rows, (x) => x.partReturn))}</td>
                  <td>{lottoMoney(sum(rows, (x) => x.sold))}</td>
                  <td className="lead">{lottoMoney(r.endInventory)}</td>
                  <td>{lottoMoney(d.commission.lotto)}</td>
                  <td>{lottoMoney(d.commission.scratchoff)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="helper-inline">
            Begin plus received, less returns and what sold, is End — and End is the next day&apos;s Begin. Sale and
            Paid out are the figures off the terminal report; what settles is the one net of the other, which is the
            Total below and the figure the weekly settlement uses.
          </p>
        </div>
      </div>

      <div className="tiles">
        <Tile label="Sold, net" value={lottoMoney(r.total)} hero sub={`${r.daysWithActivity} of ${r.days.length} days`} />
        <Tile label="Commission" value={lottoMoney(r.commission)} sub={`lotto ${lottoMoney(d.commission.lotto)} · scratch ${lottoMoney(d.commission.scratchoff)}`} />
        <Tile label="Owed to lottery" value={lottoMoney(r.owed)} />
        <Tile label="Inventory movement" value={lottoMoney(r.endInventory - r.beginInventory)} sub={`${lottoMoney(r.beginInventory)} → ${lottoMoney(r.endInventory)}`} />
      </div>
    </>
  );
}

function sum(rows: LotteryMonth["days"], pick: (d: LotteryMonth["days"][number]) => number): number {
  return rows.reduce((t, d) => t + pick(d), 0);
}

// A zero in a ledger column is noise. A dash says "nothing happened here"
// in a way a reader's eye skips over, which is the point.
function cell(n: number): string {
  return n ? lottoMoney(n) : "—";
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
