"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

/* ---------------------------------------------------------
   Vendor invoice import
--------------------------------------------------------- */
export function InvoiceModule({ onToast }: { onToast: (m: string) => void }) {
  const { rows: vendors } = useCollection("/api/setup/vendors", onToast);
  const [rows, setRows] = useState<Row[]>([]);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [vendorId, setVendorId] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    invoice: { invoiceNo: string; invoiceDate: string; total: number };
    lines: { upc: string; description: string; quantity: number; unitCost: number; matched: boolean; costChanged: boolean; previousCost: number | null }[];
    summary: { lines: number; matched: number; unmatched: number; costChanges: number; verdict: string };
    findings: { severity: "critical" | "warning" | "info"; title: string; detail: string; action?: string }[];
    unreadable: string[];
    readBy: string | null;
  } | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await fetch("/api/invoices").then((r) => r.json());
      setRows(d.rows || []);
    } catch {
      onToast("Couldn't load invoices");
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  async function send(dryRun: boolean) {
    if (!text.trim() && !file) {
      onToast("Choose a file or paste an invoice first");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const q = new URLSearchParams();
      if (dryRun) q.set("dryRun", "1");
      if (vendorId) q.set("vendorId", vendorId);
      const res = file
        ? await fetch(`/api/invoices/ingest?${q}`, {
            method: "POST",
            headers: { "Content-Type": file.type || "application/octet-stream" },
            body: file,
          })
        : await fetch(`/api/invoices/ingest?${q}`, {
            method: "POST",
            headers: { "Content-Type": "text/plain" },
            body: text,
          });
      const data = await res.json();
      if (!res.ok) {
        setPreview(null);
        setError(data.error || "Could not read that invoice");
        return;
      }
      if (dryRun) {
        setPreview(data);
      } else {
        setPreview(null);
        setText("");
        setFile(null);
        onToast(
          data.summary.costChanges > 0
            ? `Imported — ${data.summary.costChanges} item costs updated`
            : "Invoice imported"
        );
        load();
      }
    } finally {
      setBusy(false);
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setPreview(null);
    setError("");

    const binary = f.type === "application/pdf" || f.type.startsWith("image/");
    if (binary) {
      // Sent as-is; the server hands it to the reader.
      setFile(f);
      setText(`${f.name} — ${(f.size / 1024).toFixed(0)} KB`);
      return;
    }
    setFile(null);
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result || ""));
    reader.readAsText(f);
  }

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>Import an invoice</h3>
        </div>
        <div className="card-body">
          <p className="helper-inline" style={{ marginTop: 0 }}>
            Drop in a CSV, JSON, PDF, or a photo of a paper invoice. Columns are matched by meaning, so no
            particular layout is needed. Lines match to the price book by UPC, and anything worth knowing —
            a cost that jumped, a margin that slipped, a duplicate invoice — is flagged before you import.
          </p>

          <div className="field-grid">
            <div className="form-field">
              <label>Vendor</label>
              <select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">—</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {String(v.name)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="action-bar" style={{ padding: "4px 0 10px" }}>
            <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
              Choose file
            </button>
            <input ref={fileRef} type="file" accept=".csv,.tsv,.json,.txt,.pdf,.png,.jpg,.jpeg,.webp" onChange={onFile} style={{ display: "none" }} />
            {text && <span className="status-tag">{(text.length / 1024).toFixed(1)} KB loaded</span>}
          </div>

          <textarea
            className="pos-textarea"
            rows={6}
            value={text}
            placeholder="…or paste the invoice contents here"
            onChange={(e) => {
              setText(e.target.value);
              setFile(null);
              setPreview(null);
              setError("");
            }}
          />

          <div className="action-bar" style={{ padding: "10px 0 0" }}>
            <button className="btn btn-ghost" disabled={busy} onClick={() => send(true)}>
              {busy ? "Reading…" : "Preview"}
            </button>
            <button className="btn btn-primary" disabled={busy || !preview} onClick={() => send(false)}>
              Import
            </button>
          </div>

          {error && (
            <div className="alert-banner" style={{ marginTop: 12 }}>
              <strong>{error}</strong>
            </div>
          )}

          {preview && preview.findings.length > 0 && (
            <div className="findings">
              <p className="findings-verdict">{preview.summary.verdict}</p>
              {preview.findings.map((f, i) => (
                <div key={i} className={`finding finding-${f.severity}`}>
                  <div className="finding-title">{f.title}</div>
                  <div className="finding-detail">{f.detail}</div>
                  {f.action && <div className="finding-action">{f.action}</div>}
                </div>
              ))}
            </div>
          )}

          {preview && preview.unreadable.length > 0 && (
            <div className="findings">
              <div className="finding finding-warning">
                <div className="finding-title">Couldn&apos;t read everything</div>
                <div className="finding-detail">{preview.unreadable.join(" · ")}</div>
                <div className="finding-action">Check those values against the paper before importing.</div>
              </div>
            </div>
          )}

          {preview && (
            <div className="preview-box">
              <div className="preview-head">
                <span>
                  Invoice <strong>{preview.invoice.invoiceNo || "(no number)"}</strong> ·{" "}
                  {preview.invoice.invoiceDate}
                </span>
                <span className="badge-settled">{money(preview.invoice.total)}</span>
              </div>
              <div className="field-row readonly">
                <label>Lines</label>
                <input readOnly value={String(preview.summary.lines)} />
              </div>
              <div className="field-row readonly">
                <label>Matched to price book</label>
                <input readOnly value={`${preview.summary.matched} of ${preview.summary.lines}`} />
              </div>
              <div className="field-row readonly">
                <label>Cost changes</label>
                <input readOnly value={String(preview.summary.costChanges)} />
              </div>

              {preview.summary.costChanges > 0 && (
                <div className="table-scroll" style={{ marginTop: 10 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>Was</th>
                        <th>Now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.lines
                        .filter((l) => l.costChanged)
                        .map((l, i) => (
                          <tr key={i}>
                            <td>{l.description || l.upc}</td>
                            <td>{l.previousCost === null ? "—" : money(l.previousCost)}</td>
                            <td>{money(l.unitCost)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="helper-inline">
                {preview.findings.length === 0 ? `${preview.summary.verdict} ` : ""}
                Nothing is saved until you press Import.
                {preview.readBy ? ` Read from the document by ${preview.readBy}.` : ""}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Imported invoices</h3>
          <span className="count-pill">{rows.length}</span>
        </div>
        <div className="card-body tight">
          {rows.length === 0 ? (
            <div className="empty-state">No invoices imported yet.</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Vendor</th>
                    <th>Invoice #</th>
                    <th>Lines</th>
                    <th>Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{String(r.invoiceDate).slice(5)}</td>
                      <td>{((r.vendor as Row | null)?.name as string) ?? "—"}</td>
                      <td>{String(r.invoiceNo || "—")}</td>
                      <td>{((r.lines as unknown[]) ?? []).length}</td>
                      <td>{money(Number(r.total))}</td>
                      <td>
                        <button
                          className="rowbtn"
                          title="Delete"
                          onClick={async () => {
                            const res = await fetch(`/api/invoices?id=${r.id}`, { method: "DELETE" });
                            if (res.ok) load();
                          }}
                        >
                          &times;
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
