"use client";

import { useEffect, useState } from "react";
import { money, todayStr } from "../common";
import { downloadCsv, reportFilename } from "@/lib/modules/export";
import { bookDays, bookRows, gradeNow, type FuelBook } from "@/lib/modules/fuelBook";

const gal = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
const per = (n: number | null) => (n === null ? "—" : `$${n.toFixed(3)}`);
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayLabel = (date: string) => `${DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/**
 * The fuel book on screen.
 *
 * A card a grade says where it stands: what it sells for, what it costs,
 * what a gallon makes and what is in the ground. Under them is one narrow
 * table, a day a row — every grade together, or the one grade whose card
 * was picked. A delivery is said on the day it came rather than given three
 * columns that are empty twenty-eight days of the month: the wide grid this
 * replaces had ten columns a grade and had to be scrolled sideways to read
 * a single day.
 */
export function FuelBookPanel({ start, end, onToast }: { start: string; end: string; onToast: (m: string) => void }) {
  const [got, setGot] = useState<{ range: string; book: FuelBook } | null>(null);
  const [only, setOnly] = useState<string | null>(null);
  const range = `${start}:${end}`;

  // Applied when the server answers, and dropped if the window has moved on:
  // clicking along the months must not let a slow answer overwrite a fast one.
  useEffect(() => {
    const ac = new AbortController();
    fetch(`/api/reports/fuel-book?start=${start}&end=${end}`, { signal: ac.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { book?: FuelBook } | null) => {
        if (!body?.book) return onToast("Couldn't build the fuel book");
        setGot({ range: `${start}:${end}`, book: body.book });
      })
      .catch(() => {
        /* aborted, or offline — the page keeps what it had */
      });
    return () => ac.abort();
  }, [start, end, onToast]);

  if (!got || got.range !== range) return <div className="empty-state">Building the fuel book…</div>;
  const book = got.book;

  if (book.grades.length === 0) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700, marginBottom: 6 }}>No fuel on file for these days</p>
        <p>
          Fuel sales come from the close-out under Daily, deliveries from Daily › Fuel deliveries, and what is in the
          ground from the tank readings under Fuel.
        </p>
      </div>
    );
  }

  // Days that have not happened are not rows: a month half gone would
  // otherwise end in two weeks of dashes.
  const today = todayStr();
  const upTo = end < today ? end : today;
  const shown = book.days.map((date, i) => ({ date, i })).filter((d) => d.date <= today);
  const all = bookDays(book);
  const grade = book.grades.find((g) => g.grade === only) ?? null;
  const t = grade ? grade.total : book.total;

  return (
    <div className="fuel-book">
      <div className="fuel-grades">
        <button type="button" className={`fuel-grade${grade ? "" : " on"}`} onClick={() => setOnly(null)}>
          <span className="lbl">All fuel</span>
          <span className="val">{book.total.margin === null ? "—" : money(book.total.profit)}</span>
          <span className="sub">{book.total.margin === null ? "No cost on file yet" : `made · ${per(book.total.margin)} a gallon`}</span>
          <span className="row">
            <span>Sold</span>
            <b>{gal(book.total.sold.gallons)} gal</b>
          </span>
          <span className="row">
            <span>Sales</span>
            <b>{money(book.total.sold.amount)}</b>
          </span>
          <span className="row">
            <span>Bought</span>
            <b>{book.total.bought.gallons ? `${gal(book.total.bought.gallons)} gal` : "—"}</b>
          </span>
        </button>
        {book.grades.map((g) => {
          const now = gradeNow(book, g, upTo);
          return (
            <button key={g.grade} type="button" className={`fuel-grade${only === g.grade ? " on" : ""}`} onClick={() => setOnly(g.grade)}>
              <span className="lbl">{g.label}</span>
              <span className={`val${g.total.margin !== null && g.total.margin < 0 ? " neg" : ""}`}>{per(g.total.margin)}</span>
              {/* Said on the card, not only under the table: a margin worked
                  out on a fraction of the gallons is not the grade's margin. */}
              <span className="sub">
                {g.total.margin === null
                  ? "No cost on file yet"
                  : g.total.uncosted > 0.5
                    ? `made a gallon, on the ${gal(g.total.sold.gallons - g.total.uncosted)} of ${gal(g.total.sold.gallons)} gal with a cost`
                    : `made a gallon · ${money(g.total.profit)}`}
              </span>
              <span className="row">
                <span>Sells at</span>
                <b>{per(g.total.sold.price)}</b>
              </span>
              <span className="row">
                <span>Costs</span>
                <b>{per(now.cost)}</b>
              </span>
              <span className="row">
                <span>{g.inGround ? "In ground" : "Sold"}</span>
                <b>{g.inGround ? (now.end === null ? "Not read yet" : `${gal(now.end)} gal`) : `${gal(g.total.sold.gallons)} gal`}</b>
              </span>
            </button>
          );
        })}
      </div>

      <div className="card">
        <div className="card-head">
          <h3>{grade ? `${grade.label}, day by day` : "Day by day"}</h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              const { columns, rows } = bookRows(book);
              downloadCsv(reportFilename("fuel-book", start, end), columns, rows.filter((r) => String(r.date) <= today));
            }}
          >
            Excel
          </button>
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table grid-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Gallons sold</th>
                  {grade ? <th>Price</th> : <th>Sales</th>}
                  {grade && <th>Cost</th>}
                  {grade && <th>Margin</th>}
                  <th>Made</th>
                  {grade?.inGround && <th>In ground</th>}
                  {(!grade || grade.inGround) && <th className="left">Delivery</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map(({ date, i }) => {
                  if (!grade) {
                    const d = all[i];
                    return (
                      <tr key={date} className={d.bought ? "fb-drop" : ""}>
                        <td>{dayLabel(date)}</td>
                        <td>{d.sold.gallons ? gal(d.sold.gallons) : "—"}</td>
                        <td>{d.sold.amount ? money(d.sold.amount) : "—"}</td>
                        <td className={d.profit !== null && d.profit < 0 ? "warn" : "lead"}>{d.profit === null ? "—" : money(d.profit)}</td>
                        <td className="left fb-note">{d.bought ? `${gal(d.bought.gallons)} gal${d.bought.amount ? ` · ${money(d.bought.amount)}` : ", no cost keyed"}` : ""}</td>
                      </tr>
                    );
                  }
                  const c = grade.cells[i];
                  return (
                    <tr key={date} className={c.bought ? "fb-drop" : ""}>
                      <td>{dayLabel(date)}</td>
                      <td>{c.sold ? gal(c.sold.gallons) : "—"}</td>
                      <td>{c.sold ? per(c.sold.price) : "—"}</td>
                      <td className="fb-book">{c.sold || c.bought ? per(c.cost) : "—"}</td>
                      <td className={c.margin !== null && c.margin < 0 ? "warn" : ""}>{c.sold ? per(c.margin) : "—"}</td>
                      <td className={c.profit !== null && c.profit < 0 ? "warn" : "lead"}>{c.profit === null ? "—" : money(c.profit)}</td>
                      {grade.inGround && (
                        <td className={c.end === null ? "" : c.end < 0 ? "warn" : c.endMeasured ? "lead" : "fb-book"} title={c.end === null ? "No reading yet" : c.endMeasured ? "Stick reading" : "Worked out from the day before"}>
                          {c.end === null ? "—" : gal(c.end)}
                        </td>
                      )}
                      {grade.inGround && <td className="left fb-note">{c.bought ? `${gal(c.bought.gallons)} gal${c.bought.price !== null ? ` at ${per(c.bought.price)} · ${money(c.bought.amount)}` : ", no cost keyed"}` : ""}</td>}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{t.sold.gallons ? gal(t.sold.gallons) : "—"}</td>
                  <td>{grade ? per(t.sold.price) : t.sold.amount ? money(t.sold.amount) : "—"}</td>
                  {grade && <td />}
                  {grade && <td>{per(t.margin)}</td>}
                  <td className={t.margin !== null && t.profit < 0 ? "warn" : ""}>{t.margin === null ? "—" : money(t.profit)}</td>
                  {grade?.inGround && <td />}
                  {(!grade || grade.inGround) && <td className="left fb-note">{t.bought.gallons ? `${gal(t.bought.gallons)} gal${t.bought.amount ? ` · ${money(t.bought.amount)}` : ""}` : ""}</td>}
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="helper-inline">
            Made is the price a gallon sold at, less what the last delivery of that grade cost a gallon with its taxes
            and freight.
            {grade && !grade.inGround ? " Mid grade is blended at the pump, so it is costed from the regular and premium it is made of." : ""}
            {grade?.inGround ? " In ground is the stick on a day the tank was read (bold), and worked out from the day before on a day it was not." : ""}
            {t.uncosted > 0.5 ? ` ${gal(t.uncosted)} gallons sold have no price or no cost against them, and are left out of Made.` : ""}
          </p>
        </div>
      </div>
    </div>
  );
}
