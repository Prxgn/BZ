"use client";

import { useEffect, useMemo, useState } from "react";
import { fmt } from "@/lib/register/cart";
import { LABEL_SIZES, MAX_COPIES, MAX_LABELS, addLabels, barRuns, barcodeBits, labelCount, labelProblem, priceParts, printed, setCopies, type LabelItem, type LabelLine, type LabelSize } from "@/lib/register/labels";

// Shelf labels: a sheet of price labels to cut up and put on the shelf.
//
// Opened from the register by an owner. Items are put on a list — by
// scanning them, by name, or all at once for every price that changed
// lately — and the list prints as a sheet: the name, the price, and the
// barcode where the code on file is one a scanner reads.
//
// Nothing is saved: the list lives on this screen until it is printed.
// The one thing asked of the server beyond the item lookup the till
// already uses is which prices changed, and that asks for the owner.

const API = "/api/register/labels";

async function call<T>(url: string): Promise<{ ok: true; body: T } | { ok: false; why: string }> {
  const res = await fetch(url).catch(() => null);
  if (!res) return { ok: false, why: "No connection." };
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) return { ok: false, why: body?.error ?? "That didn't work." };
  return { ok: true, body };
}
const labels = (n: number) => `${n} label${n === 1 ? "" : "s"}`;

/** A barcode drawn as bars, with the digits under it; digits alone where the code is not one a scanner reads. */
function Barcode({ code }: { code: string }) {
  const bits = barcodeBits(code);
  if (!bits) return <span className="reg-labelcode">{code}</span>;
  return (
    <span className="reg-labelbars">
      {/* Nine clear modules each side: a scanner needs the quiet. */}
      <svg viewBox={`-9 0 ${bits.length + 18} 30`} preserveAspectRatio="none" role="img" aria-label={`Barcode ${code}`}>
        {barRuns(bits).map((r) => (
          <rect key={r.x} x={r.x} y={0} width={r.w} height={30} />
        ))}
      </svg>
      <span className="reg-labelcode">{code}</span>
    </span>
  );
}

export function ShelfLabels({ storeName, onClose }: { storeName: string; onClose: () => void }) {
  const [lines, setLines] = useState<LabelLine[]>([]);
  const [size, setSize] = useState<LabelSize>("small");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<LabelItem[] | null>(null);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const on = useMemo(() => new Set(lines.map((l) => l.id)), [lines]);
  const total = labelCount(lines);
  const sheet = useMemo(() => printed(lines), [lines]);
  const across = LABEL_SIZES.find((s) => s.id === size)?.across ?? 3;

  /* Search as it is typed, by name; a scanner types a whole barcode and
     presses Enter, which is looked up exactly instead. An answer to a
     question that has since changed is dropped. */
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let stale = false;
    const t = setTimeout(async () => {
      const r = await call<{ items: LabelItem[] }>(`/api/register/lookup?q=${encodeURIComponent(term)}`);
      if (!stale && r.ok) setFound(r.body.items);
    }, 200);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);
  const shown = q.trim().length < 2 ? null : found;

  /* Put items on the list and say what happened, including to the ones
     that did not go on. */
  function add(items: LabelItem[]): { added: number; skipped: number } {
    const r = addLabels(lines, items);
    setLines(r.lines);
    return r;
  }
  const full = `the sheet is full at ${MAX_LABELS} labels`;

  function choose(item: LabelItem) {
    setQ("");
    setFound(null);
    const r = add([item]);
    if (r.added > 0) setSaid({ text: `Added ${item.description}.`, bad: false });
    else if (r.skipped > 0) setSaid({ text: labelProblem(item) ?? `Not added: ${full}.`, bad: true });
    else setSaid({ text: `${item.description} is already on the sheet.`, bad: false });
  }

  async function enter() {
    const code = q.trim();
    if (!/^\d{6,14}$/.test(code)) return;
    const r = await call<{ item: LabelItem | null }>(`/api/register/lookup?code=${encodeURIComponent(code)}`);
    if (r.ok && r.body.item) choose(r.body.item);
    else setSaid({ text: "That barcode isn't in the price book.", bad: true });
  }

  async function changed(days: number) {
    setBusy(true);
    const r = await call<{ days: number; items: LabelItem[] }>(`${API}?days=${days}`);
    setBusy(false);
    if (!r.ok) return setSaid({ text: r.why, bad: true });
    if (r.body.items.length === 0) return setSaid({ text: `No shelf price changed in the last ${r.body.days} days.`, bad: false });
    const got = add(r.body.items);
    const when = `in the last ${r.body.days} days`;
    setSaid({
      text: [got.added > 0 ? `Added ${got.added} whose price changed ${when}.` : `Every item whose price changed ${when} is already on the sheet.`, got.skipped > 0 ? `${got.skipped} left off: ${full}.` : ""].filter(Boolean).join(" "),
      bad: got.added === 0 && got.skipped > 0,
    });
  }

  return (
    <div className="reg reg-rep reg-accts reg-tags reg-labels" onClick={(e) => e.stopPropagation()}>
      <header className="reg-top">
        <span className="reg-store">{storeName} · Shelf labels</span>
        <button className="reg-link" disabled={total === 0} onClick={() => window.print()}>
          {total === 0 ? "Print" : `Print ${labels(total)}`}
        </button>
        <button className="reg-link" onClick={onClose}>
          Back to the till
        </button>
      </header>
      <div className="reg-repbody">
        <section className="reg-repcard reg-labeladd">
          <h3>Put items on the sheet</h3>
          <input
            className="reg-text"
            aria-label="Find an item"
            placeholder="Scan, or type a name"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void enter();
            }}
          />
          {shown && (
            <ul className="reg-receipts reg-dealfind">
              {shown.length === 0 ? (
                <li className="reg-empty">Nothing in the price book by that name.</li>
              ) : (
                shown.map((i) => (
                  <li key={i.id}>
                    <span className="reg-rwhat">
                      {i.description}
                      <em>{on.has(i.id) ? "On the sheet" : i.unitCents > 0 ? fmt(i.unitCents) : "No price yet"}</em>
                    </span>
                    <button className="reg-key" disabled={on.has(i.id) || i.unitCents <= 0} onClick={() => choose(i)}>
                      Add
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
          <p className="reg-fine">Or every item whose shelf price changed, so the labels that are now wrong are all on one sheet:</p>
          <div className="reg-cardacts reg-labelrecent">
            <button className="reg-key" disabled={busy} onClick={() => void changed(7)}>
              Changed in the last 7 days
            </button>
            <button className="reg-key" disabled={busy} onClick={() => void changed(31)}>
              In the last month
            </button>
          </div>
          {said && said.text && <p className={said.bad ? "reg-bad" : "reg-clocksaid"}>{said.text}</p>}
        </section>

        <section className="reg-repcard reg-labellist">
          <h3>On the sheet</h3>
          {lines.length === 0 ? (
            <p className="reg-empty">Nothing yet. Add items above, then print.</p>
          ) : (
            <>
              <div className="reg-repranges reg-labelsize">
                {LABEL_SIZES.map((s) => (
                  <button key={s.id} className={`reg-tab${size === s.id ? " on" : ""}`} onClick={() => setSize(s.id)}>
                    {s.name} · {s.hint}
                  </button>
                ))}
              </div>
              <ul className="reg-receipts reg-dealfind reg-tagon reg-labelon">
                {lines.map((l) => (
                  <li key={l.id}>
                    <span className="reg-rwhat">
                      {l.description}
                      <em>
                        {fmt(l.unitCents)}
                        {barcodeBits(l.upc) ? "" : " · no barcode: the code on file is not a whole UPC"}
                      </em>
                    </span>
                    <label className="reg-labelcopies">
                      Copies
                      <input className="reg-text" aria-label={`Copies of ${l.description}`} inputMode="numeric" value={l.copies} maxLength={2} onChange={(e) => setLines(setCopies(lines, l.id, e.target.value.replace(/\D/g, "") || 1))} />
                    </label>
                    <button className="reg-key" onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>
                      Take off
                    </button>
                  </li>
                ))}
              </ul>
              <div className="reg-cardacts">
                <button className="reg-key reg-go" onClick={() => window.print()}>
                  Print {labels(total)}
                </button>
                <button
                  className="reg-key"
                  onClick={() => {
                    setLines([]);
                    setSaid(null);
                  }}
                >
                  Clear the sheet
                </button>
              </div>
              <p className="reg-fine">
                Up to {MAX_COPIES} of one label and {MAX_LABELS} on a sheet. In the print window, turn off headers and footers and print at 100%.
              </p>
            </>
          )}
        </section>

        {sheet.length > 0 && (
          <section className={`reg-labelsheet ${size}`} style={{ gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }} aria-label="The sheet as it prints">
            {sheet.map((l, i) => {
              const p = priceParts(l.unitCents);
              return (
                <div className="reg-label" key={`${l.id}-${i}`}>
                  <span className="reg-labelname">{l.description}</span>
                  <span className="reg-labelprice">
                    <i>$</i>
                    {p.dollars}
                    <sup>{p.cents}</sup>
                  </span>
                  <Barcode code={l.upc} />
                </div>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}
