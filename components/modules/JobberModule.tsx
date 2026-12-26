"use client";

import { useMemo, useState } from "react";
import { CrudPanel, RowActs, Tiles, money, todayStr, useCollection, type Row } from "./common";
import { RecordBar, useRecordForm } from "../useRecordForm";

interface EftForm {
  draftDate: string;
  jobberId: string;
  refNumber: string;
  amount: string;
  creditsApplied: string;
  lines: { description: string; amount: string }[];
}

/* ---------------------------------------------------------
   Jobber EFT — proving the draft equals the loads it covers.
--------------------------------------------------------- */
export function JobberModule({ onToast }: { onToast: (m: string) => void }) {
  const [tab, setTab] = useState<"efts" | "jobbers">("efts");
  const { rows: jobbers } = useCollection("/api/setup/jobbers", onToast);
  const { rows, loading, update, remove, reload } = useCollection("/api/jobber/efts", onToast);

  /* It files itself once there is an amount: that is the one figure the bank
     statement will have, and the loads under it can follow. */
  const rec = useRecordForm<EftForm>({
    form: "eft",
    endpoint: "/api/jobber/efts",
    empty: () => ({ draftDate: todayStr(), jobberId: "", refNumber: "", amount: "", creditsApplied: "", lines: [{ description: "", amount: "" }] }),
    isBlank: (v) =>
      !v.jobberId && !v.refNumber && !v.amount && !v.creditsApplied && v.lines.every((l) => !l.description && !l.amount),
    missing: (v) => (!Number(v.amount) ? "the amount drafted" : !v.draftDate ? "the draft date" : null),
    toBody: (v) => ({ ...v }),
    onFiled: () => void reload(),
    onToast,
  });
  const { draftDate, jobberId, refNumber, amount, creditsApplied: credits, lines } = rec.value;
  const set = (patch: Partial<EftForm>) => rec.setValue((v) => ({ ...v, ...patch }));
  const setLines = (next: EftForm["lines"]) => set({ lines: next });

  const linesTotal = useMemo(() => lines.reduce((s, l) => s + (Number(l.amount) || 0), 0), [lines]);
  // The whole point of the screen: what the jobber drafted against what the
  // loads add up to, net of credits. A gap is a billing error worth catching
  // before the money is gone.
  const expected = linesTotal - (Number(credits) || 0);
  const difference = (Number(amount) || 0) - expected;

  const unreconciled = rows.filter((r) => !r.reconciled);
  const outstanding = unreconciled.reduce((s, r) => s + Number(r.amount), 0);

  if (tab === "jobbers") {
    return (
      <>
        <Toolbar tab={tab} setTab={setTab} />
        <CrudPanel
          title="Jobbers"
          endpoint="/api/setup/jobbers"
          onToast={onToast}
          emptyText="No jobbers yet. Add the fuel supplier that drafts your account."
          defaults={{ active: true }}
          fields={[
            { key: "name", label: "Name" },
            { key: "accountNo", label: "Account #" },
          ]}
          columns={[
            { key: "name", label: "Name" },
            { key: "accountNo", label: "Account #" },
          ]}
        />
      </>
    );
  }

  return (
    <>
      <Toolbar tab={tab} setTab={setTab} />
      <Tiles
        items={[
          { label: "Unreconciled", value: money(outstanding), hero: true, sub: `${unreconciled.length} drafts` },
          { label: "Drafts recorded", value: String(rows.length) },
        ]}
      />

      <div className="card">
        <div className="card-head">
          <h3>EFT drafts</h3>
          <span className="count-pill">{rows.length}</span>
        </div>
        <div className="card-body tight">
          {loading ? (
            <div className="empty-state">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="empty-state">No drafts recorded yet.</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Jobber</th>
                    <th>Ref</th>
                    <th>Drafted</th>
                    <th>Loads</th>
                    <th>Diff</th>
                    <th>Done</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const rl = (r.lines as { description: string; amount: number }[]) ?? [];
                    const loadTotal = rl.reduce((a, l) => a + l.amount, 0);
                    const diff = Number(r.amount) - (loadTotal - Number(r.creditsApplied));
                    return (
                      <tr key={r.id} className={r.id === rec.id ? "editing" : undefined}>
                        <td>{String(r.draftDate).slice(5)}</td>
                        <td>{((r.jobber as Row | null)?.name as string) ?? "—"}</td>
                        <td>{String(r.refNumber || "—")}</td>
                        <td>{money(Number(r.amount))}</td>
                        <td>{money(loadTotal)}</td>
                        <td>
                          {money(diff)}
                          {Math.abs(diff) >= 1 && <span className="badge-80">check</span>}
                        </td>
                        <td>
                          <input type="checkbox" checked={Boolean(r.reconciled)} onChange={() => void update({ id: r.id, reconciled: !r.reconciled })} />
                        </td>
                        <RowActs
                          onEdit={() =>
                            rec.open(r.id, {
                              draftDate: String(r.draftDate),
                              jobberId: String(r.jobberId ?? ""),
                              refNumber: String(r.refNumber ?? ""),
                              amount: String(r.amount ?? ""),
                              creditsApplied: Number(r.creditsApplied) ? String(r.creditsApplied) : "",
                              lines: rl.length
                                ? rl.map((l) => ({ description: l.description, amount: String(l.amount) }))
                                : [{ description: "", amount: "" }],
                            })
                          }
                          onDelete={() => void remove(r.id).then((ok) => ok && rec.removed(r.id))}
                        />
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card-body" style={{ borderTop: "1px solid var(--line)" }}>
          <div className="field-grid">
            <div className="form-field">
              <label>Draft date</label>
              <input type="date" value={draftDate} onChange={(e) => set({ draftDate: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Jobber</label>
              <select value={jobberId} onChange={(e) => set({ jobberId: e.target.value })}>
                <option value="">—</option>
                {jobbers.map((j) => (
                  <option key={j.id} value={j.id}>
                    {String(j.name)}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Reference #</label>
              <input value={refNumber} onChange={(e) => set({ refNumber: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Amount drafted</label>
              <input type="number" step="0.01" value={amount} onChange={(e) => set({ amount: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Credits applied</label>
              <input type="number" step="0.01" value={credits} onChange={(e) => set({ creditsApplied: e.target.value })} />
            </div>
          </div>

          <div className="line-head" style={{ gridTemplateColumns: "1fr 130px 32px" }}>
            <span>Load / charge</span>
            <span>Amount</span>
            <span />
          </div>
          {lines.map((l, i) => (
            <div className="line-row" key={i} style={{ gridTemplateColumns: "1fr 130px 32px" }}>
              <input
                value={l.description}
                placeholder="Fuel load, freight, fee…"
                style={{ textAlign: "left", fontFamily: "var(--sans)" }}
                onChange={(e) => {
                  const n = [...lines];
                  n[i] = { ...l, description: e.target.value };
                  setLines(n);
                }}
              />
              <input
                type="number"
                step="0.01"
                value={l.amount}
                onChange={(e) => {
                  const n = [...lines];
                  n[i] = { ...l, amount: e.target.value };
                  setLines(n);
                }}
              />
              <button
                className="rowbtn"
                onClick={() => setLines(lines.length === 1 ? [{ description: "", amount: "" }] : lines.filter((_, j) => j !== i))}
              >
                &times;
              </button>
            </div>
          ))}

          <div className="subtotal-row">
            <span>Loads less credits</span>
            <span className="val">{money(expected)}</span>
          </div>
          <div className="subtotal-row">
            <span>{difference === 0 ? "Matches draft" : difference > 0 ? "Drafted over" : "Drafted under"}</span>
            <span className="val">{money(Math.abs(difference))}</span>
          </div>

          <div className="action-bar" style={{ padding: "10px 0 0" }}>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setLines([...lines, { description: "", amount: "" }])}
            >
              Add load
            </button>
          </div>
          <RecordBar rec={rec} what="EFT" />
        </div>
      </div>
    </>
  );
}

function Toolbar({ tab, setTab }: { tab: string; setTab: (t: "efts" | "jobbers") => void }) {
  return (
    <div className="pill-tabs">
      <button className={tab === "efts" ? "active" : ""} onClick={() => setTab("efts")}>
        EFT drafts
      </button>
      <button className={tab === "jobbers" ? "active" : ""} onClick={() => setTab("jobbers")}>
        Jobbers
      </button>
    </div>
  );
}
