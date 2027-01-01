"use client";

import { useRef, useState } from "react";
import {
  asReceived, blankLine, blocker, casesOf, doubts, goods, keptOut, keptOutCount, lockedOnSale, moveOn, needUnits, ownUseCount, proof, setDepartment, setNotForSale, toCheck, totalOf,
  type Draft, type DraftLine,
} from "@/lib/invoices/draft";
import { costEach, departmentCosts, lineCost, suggestedPrice, unitsIn, type CostMove, type KnownItem } from "@/lib/invoices/receiving";
import { marginFromRetail } from "@/lib/modules/purchase";
import { money } from "../common";

export interface InvoiceDepartment {
  id: string;
  name: string;
  code: string;
  sortOrder: number;
  margin: number;
}

/** A box that is read when it is left, so a half-typed figure is never taken
    for a finished one. */
function Box({ value, onValue, label, number, needs, list, type, digits }: {
  value: string | number | null;
  onValue: (v: string) => void;
  label: string;
  number?: boolean;
  needs?: boolean;
  list?: string;
  type?: string;
  digits?: number;
}) {
  const shown = value === null ? "" : typeof value === "number" && digits !== undefined ? value.toFixed(digits) : String(value);
  return (
    <input
      key={shown}
      aria-label={label}
      className={`${number ? "inv-num no-spin" : ""}${needs ? " inv-needs" : ""}`}
      type={type ?? "text"}
      inputMode={number ? "decimal" : undefined}
      list={list}
      defaultValue={shown}
      onBlur={(e) => e.target.value.trim() !== shown && onValue(e.target.value.trim())}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

const asNumber = (v: string): number | null => {
  const n = Number(v.replace(/[$,\s]/g, ""));
  return v.trim() && Number.isFinite(n) ? n : null;
};

export function DraftInvoice({ draft: d, known, departments, busy, onChange, onNumbered, onBarcode, onDrop, onRecord }: {
  draft: Draft;
  known: Record<string, KnownItem>;
  departments: InvoiceDepartment[];
  busy: boolean;
  onChange: (to: (d: Draft) => Draft) => void;
  onNumbered: () => void;
  onBarcode: (lineKey: string, upc: string) => void;
  onDrop: () => void;
  onRecord: () => Promise<void>;
}) {
  const [byPaper, setByPaper] = useState(false);
  const [sure, setSure] = useState(false);
  const [saving, setSaving] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const total = totalOf(d);
  const worries = doubts(d);
  const proven = proof(d);
  const stop = blocker(d);
  const flagged = toCheck(d).length;
  const units = needUnits(d);
  const nameOf = (id: string | null) => departments.find((x) => x.id === id)?.name ?? "No department yet";
  const costs = departmentCosts(d.lines.map(asReceived), (id) => departments.find((x) => x.id === id)?.margin ?? 0);
  const priced = costs.filter((c) => c.retail > 0);
  const retail = priced.reduce((t, c) => t + c.retail, 0);
  const margin = marginFromRetail(priced.reduce((t, c) => t + c.cost, 0), retail);
  const moves = d.lines.flatMap((l) => {
    const move = moveOn(l, known, d.received);
    return move ? [{ l, move }] : [];
  });

  const setLine = (key: string, patch: Partial<DraftLine>) =>
    onChange((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const setAll = (which: (l: DraftLine) => boolean, patch: Partial<DraftLine>) =>
    onChange((x) => ({ ...x, lines: x.lines.map((l) => (which(l) ? { ...l, ...patch } : l)) }));

  const field = (k: "vendor" | "number" | "date" | "due" | "received", label: string, over: { type?: string; list?: string } = {}) => (
    <div className={`form-field${d[k] || k === "due" ? "" : " needs"}`}>
      <label>{label}</label>
      <Box
        label={label}
        value={d[k]}
        {...over}
        onValue={(v) => {
          onChange((x) => ({ ...x, [k]: v }));
          // Two halves of one invoice, once the second is given its number.
          if (k === "number") onNumbered();
        }}
      />
    </div>
  );

  const groups: [string, DraftLine[]][] = byPaper
    ? [["", d.lines]]
    : [...departments.map((x) => x.id), null].flatMap((id) => {
        const mine = d.lines.filter((l) => (departments.some((x) => x.id === l.departmentId) ? l.departmentId : null) === id);
        return mine.length ? [[nameOf(id), mine] as [string, DraftLine[]]] : [];
      });

  return (
    <div className="card inv-draft" ref={top}>
      <div className="card-head">
        <h3>
          {d.vendor || "New invoice"} {d.number && `#${d.number}`}
          {d.pageCount > 1 ? ` (${d.pageCount} pages)` : ""}
        </h3>
        <span className="head-total">{money(total)}</span>
      </div>
      <div className="card-body">
        <div className="field-grid">
          {field("vendor", "Vendor", { list: "inv-vendors" })}
          {field("number", "Invoice #")}
          {field("date", "Invoice date", { type: "date" })}
          {field("due", "Due date", { type: "date" })}
          {field("received", "Received on", { type: "date" })}
        </div>

        <div className="findings" style={{ marginTop: 0 }}>
          {worries.length > 0 && (
            <div className="finding finding-warning">
              {worries.map((w) => (
                <div className="finding-detail" key={w}>
                  {w}
                </div>
              ))}
              <label className="inv-agree">
                <input
                  type="checkbox"
                  checked={d.accepted === worries.join()}
                  onChange={(e) => onChange((x) => ({ ...x, accepted: e.target.checked ? doubts(x).join() : "" }))}
                />
                <span>I compared this with the paper and the lines below are right</span>
              </label>
            </div>
          )}
          {d.repeats.map((r, i) => (
            <div className="finding finding-warning" key={i}>
              <div className="finding-detail">
                {r.file} looks like a page that is already here, so its {r.lines.length} lines were left out.
              </div>
              <div className="action-bar" style={{ padding: "6px 0 0" }}>
                <button className="btn btn-ghost btn-sm" onClick={() => onChange((x) => ({ ...x, repeats: x.repeats.filter((_, j) => j !== i) }))}>
                  Leave them out
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    onChange((x) => ({ ...x, lines: [...x.lines, ...r.lines], pageCount: x.pageCount + 1, repeats: x.repeats.filter((_, j) => j !== i) }))
                  }
                >
                  Add them
                </button>
              </div>
            </div>
          ))}
          {proven && (
            <div className="finding inv-good">
              <div className="finding-detail">{proven}</div>
            </div>
          )}
          {!proven && d.scanned && d.totals.length === 0 && d.caseCounts.length === 0 && (
            <div className="finding finding-info">
              <div className="finding-detail">
                No printed total was found, so a skipped line cannot be ruled out. Compare {money(total)} with the paper, or scan the last page again with its bottom edge showing.
              </div>
            </div>
          )}
          {moves.length > 0 && <Moves moves={moves} known={known} departments={departments} />}
        </div>

        <div className="inv-cols">
          <table className="data-table inv-depts">
            <thead>
              <tr>
                <th>Department</th>
                <th>Cost</th>
                <th>Retail</th>
              </tr>
            </thead>
            <tbody>
              {costs.map((c) => (
                <tr key={c.departmentId ?? ""}>
                  <td>{nameOf(c.departmentId)}</td>
                  <td>{money(c.cost)}</td>
                  <td>{c.retail ? money(c.retail) : "—"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>
                  {goods(d).length} items, {casesOf(d)} cases{units.length ? "" : `, ${goods(d).reduce((n, l) => n + unitsIn(asReceived(l)), 0)} units`}
                </td>
                <td>{money(total)}</td>
                <td>
                  {retail ? money(retail) : "—"}
                  {margin !== null && <span className="hint">{(margin * 100).toFixed(1)}% margin</span>}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="inv-lines-head">
          <h4>Lines</h4>
          <button className="btn btn-ghost btn-sm" onClick={() => setByPaper(!byPaper)}>
            {byPaper ? "Group by department" : "Show in invoice order"}
          </button>
        </div>
        <p className="helper-inline" style={{ margin: "0 0 6px" }}>
          A unit is the smallest thing you sell: one can, one bottle, one pack of cigarettes.
        </p>
        {groups.map(([title, lines]) => (
          <section key={title} aria-label={title || "Lines"}>
            {title && (
              <div className="inv-group">
                {title} <span>{money(lines.reduce((t, l) => t + lineCost(asReceived(l)), 0))}</span>
              </div>
            )}
            {lines.map((l) => (
              <Line
                key={l.key}
                l={l}
                move={moves.find((m) => m.l === l)?.move ?? null}
                departments={departments}
                onSet={(patch) => setLine(l.key, patch)}
                onDepartment={(id) => onChange((x) => setDepartment(x, l.key, id))}
                locked={lockedOnSale(l, known)}
                out={keptOut(l, known)}
                onOwnUse={(on) => onChange((x) => setNotForSale(x, l.key, on, known))}
                onBarcode={(upc) => {
                  setLine(l.key, { upc });
                  onBarcode(l.key, upc);
                }}
                onRemove={() => onChange((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}
              />
            ))}
          </section>
        ))}

        <p className="helper-inline inv-ownnote">
          Tick <b>Not for sale</b> on anything the store uses itself. Everything else that is new goes to Price book, to be priced and put on sale.
          {ownUseCount(d, known) > 0 && ` ${ownUseCount(d, known)} marked not for sale.`}
          {/* Said again beside the button: on a long invoice the line that
              is staying out may be a screen away from where it is recorded. */}
          {keptOutCount(d, known) > 0 && (
            <b className="inv-outnote">
              {" "}
              {keptOutCount(d, known) === 1 ? "1 line has" : `${keptOutCount(d, known)} lines have`} no barcode that checks out and will not go into Price book.
            </b>
          )}
        </p>
        <div className="action-bar" style={{ padding: "10px 0", flexWrap: "wrap", alignItems: "center" }}>
          <button className="btn btn-ghost btn-sm" onClick={() => onChange((x) => ({ ...x, lines: [...x.lines, blankLine()] }))}>
            Add an item
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => onChange((x) => ({ ...x, lines: [...x.lines, blankLine({ charge: true, name: "Tax or fee" })] }))}>
            Add tax or a fee
          </button>
          {units.some((l) => /\bCTN\b|carton/i.test(l.pack)) && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setAll((l) => !l.charge && !l.unitsPerCase && /\bCTN\b|carton/i.test(l.pack), { unitsPerCase: 10 })}
            >
              Cartons are 10 packs
            </button>
          )}
          {units.length > 1 && (
            <label className="inv-fill">
              Units per case on the {units.length} empty lines
              <Box label="Units per case for every empty line" number value={null} onValue={(v) => {
                const n = asNumber(v);
                if (n && n > 0) setAll((l) => !l.charge && !l.unitsPerCase, { unitsPerCase: n });
              }} />
            </label>
          )}
        </div>
        {d.notDelivered.length > 0 && <p className="helper-inline">Billed at zero, so not counted as received: {d.notDelivered.join(", ")}.</p>}
        {d.photos.length > 0 && (
          <details className="inv-photos">
            <summary>Show the scanned {d.photos.length === 1 ? "page" : "pages"}</summary>
            {d.photos.map((p, i) => (
              // A picture made on this device a moment ago; there is nothing to optimise.
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={p} alt={`Scanned page ${i + 1}`} />
            ))}
          </details>
        )}

        <div className="inv-foot">
          <span className="helper-inline" style={{ margin: 0 }}>
            {busy ? "Still reading other pages." : stop}
            {flagged > 0 && (
              <button
                className="btn btn-ghost btn-sm"
                style={{ marginLeft: 8 }}
                onClick={() => {
                  const next = top.current?.querySelector(".inv-line.check");
                  next?.scrollIntoView({ block: "center" });
                  next?.querySelector("input")?.focus({ preventScroll: true });
                }}
              >
                Go to it
              </button>
            )}
          </span>
          <button className={`btn btn-sm ${sure ? "btn-danger" : "btn-ghost"}`} onClick={() => (sure ? onDrop() : setSure(true))}>
            {sure ? "Throw it away?" : "Remove"}
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || saving || stop !== null}
            onClick={() => {
              setSaving(true);
              void onRecord().finally(() => setSaving(false));
            }}
          >
            {saving ? "Recording…" : "Record purchase"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Moves({ moves, known, departments }: { moves: { l: DraftLine; move: CostMove }[]; known: Record<string, KnownItem>; departments: InvoiceDepartment[] }) {
  return (
    <div className="finding finding-warning" role="status">
      <div className="finding-title">
        {moves.length === 1 ? "1 cost has changed" : `${moves.length} costs have changed`} since you last bought {moves.length === 1 ? "it" : "them"}
      </div>
      {moves.map(({ l, move: m }) => {
        const price = known[l.upc]?.retailPrice ?? 0;
        const next = suggestedPrice(m.oldEach, m.newEach, price, departments.find((d) => d.id === l.departmentId)?.margin ?? 0);
        return (
          <div className="finding-detail" key={l.key}>
            <b>{l.name || l.upc}</b>: {money(m.oldCase)} to {money(m.newCase)} {l.unitsPerCase === 1 ? "each" : "a case"},{" "}
            <span className={m.percent > 0 ? "inv-up" : "inv-down"}>
              {m.percent > 0 ? "up" : "down"} {Math.abs(m.percent)}%
            </span>
            {price > 0 && `. You sell it at ${money(price)}`}
            {next !== null && `; ${money(next)} each would keep your margin`}.
          </div>
        );
      })}
    </div>
  );
}

function Line({ l, move, departments, locked, out, onSet, onDepartment, onOwnUse, onBarcode, onRemove }: {
  l: DraftLine;
  move: CostMove | null;
  departments: InvoiceDepartment[];
  /** Why this line cannot be marked as the store's own, when it cannot. */
  locked: string | null;
  /** Why this line is staying out of the price book, when it is. */
  out: string | null;
  onSet: (patch: Partial<DraftLine>) => void;
  onDepartment: (id: string | null) => void;
  onOwnUse: (on: boolean) => void;
  onBarcode: (upc: string) => void;
  onRemove: () => void;
}) {
  const check = l.status !== "ok";
  const r = asReceived(l);
  const ready = l.cases !== null && l.caseCost !== null;
  return (
    <div className={`inv-line${check ? " check" : ""}`}>
      <div className="inv-name">
        <Box label="Item name" value={l.name} onValue={(name) => onSet({ name })} />
        {!l.charge && <Box label="UPC" value={l.upc} onValue={(v) => onBarcode(v.replace(/\s/g, ""))} />}
      </div>
      <div className="inv-dept">
        <label>
          <span>Department</span>
          <select value={l.departmentId ?? ""} onChange={(e) => onDepartment(e.target.value || null)}>
            <option value="">None</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        {/* Cups, bags, cleaning: bought and used, never sold. Ticked, it is
            kept out of the price book's list of things to price. */}
        {!l.charge && (
          <label
            className={`inv-own${l.notForSale && !out ? " on" : ""}`}
            title={out ? "This line is not going into Price book, so there is nothing to keep off sale." : locked ?? "Something the store uses itself. It is received and costed, and never sold at the register."}
          >
            {/* Greyed out on a line that stays out of the book. It used to
                take the tick and then drop it when the invoice was recorded. */}
            <input type="checkbox" checked={Boolean(l.notForSale) && !out} disabled={locked !== null || out !== null} onChange={(e) => onOwnUse(e.target.checked)} />
            Not for sale
          </label>
        )}
      </div>
      {!l.charge && (
        <>
          <label>
            <span>Cases</span>
            <Box label="Cases" number needs={l.cases === null} value={l.cases} onValue={(v) => onSet({ cases: asNumber(v) })} />
          </label>
          <label>
            <span>Units a case</span>
            <Box
              label="Units per case"
              number
              needs={!l.unitsPerCase}
              value={l.unitsPerCase}
              onValue={(v) => {
                const n = asNumber(v);
                onSet({ unitsPerCase: n && n > 0 ? n : null });
              }}
            />
          </label>
        </>
      )}
      <label>
        <span>{l.charge ? "Amount" : "Case cost"}</span>
        <Box label={l.charge ? "Amount" : "Case cost"} number needs={l.caseCost === null} value={l.caseCost} digits={2} onValue={(v) => onSet({ caseCost: asNumber(v) })} />
        {move && <em className={move.percent > 0 ? "inv-up" : "inv-down"}>was {money(move.oldCase)}</em>}
      </label>
      <div className="inv-sum">
        <b>{money(lineCost(r))}</b>
        {!l.charge && l.unitsPerCase ? (
          <span>
            {unitsIn(r)} units, {money(costEach(r))} each
          </span>
        ) : null}
      </div>
      <button className="rowbtn" aria-label={`Remove ${l.name || "line"}`} onClick={onRemove}>
        &times;
      </button>
      {out && <div className="inv-nobook">{out}</div>}
      {check && (
        <div className="inv-why">
          {l.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={l.image} alt="This line on the invoice" />
          )}
          <span>{l.issues.join(". ")}.</span>
          <button className="btn btn-ghost btn-sm" disabled={!ready} title={ready ? undefined : "Fill in the cases and the cost first"} onClick={() => onSet({ status: "ok", issues: [], image: undefined })}>
            It&apos;s right now
          </button>
        </div>
      )}
    </div>
  );
}
