"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { money } from "@/lib/lottery/logic";
import { DaySheet } from "./DaySheet";

interface PosDay {
  id: string;
  businessDate: string;
  grossSales: number;
  netSales: number;
  taxTotal: number;
  customerCount: number | null;
  lotteryOnline: number | null;
  lotteryInstant: number | null;
  lotteryPaidOut: number | null;
  sourceAdapter: string;
  confidence: number;
  importedAt: string;
  departments: { code: string; name: string; amount: number; count: number | null }[];
  fuel: { grade: string; gallons: number; amount: number; pricePerGallon: number | null }[];
  tenders: { type: string; amount: number; count: number | null }[];
}

interface Connection {
  id: string;
  name: string;
  ingestToken: string;
  lastSeenAt: string | null;
  lastAdapter: string | null;
  lastStatus: string | null;
}

const GRADE_LABEL: Record<string, string> = {
  REG: "Regular",
  MID: "Mid grade",
  PRE: "Premium",
  DSL: "Diesel",
  KERO: "Kerosene",
  E85: "E85",
};

function fmtWhen(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} hr ago`;
  return d.toLocaleDateString();
}

export function PosModule({ onToast }: { onToast: (msg: string) => void }) {
  const [days, setDays] = useState<PosDay[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"sheet" | "sales" | "import" | "connections" | "cloud">("sheet");
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, c] = await Promise.all([
        fetch("/api/pos/days").then((r) => r.json()),
        fetch("/api/pos/connections").then((r) => r.json()),
      ]);
      setDays(d.days || []);
      setConnections(c.connections || []);
      if (!selected && d.days?.length) setSelected(d.days[0].id);
    } catch {
      onToast("Couldn't load register data");
    } finally {
      setLoading(false);
    }
  }, [onToast, selected]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const day = useMemo(() => days.find((d) => d.id === selected) ?? days[0] ?? null, [days, selected]);

  return (
    <div className="pos-wrap">
      <div className="pill-tabs">
        <button className={tab === "sheet" ? "active" : ""} onClick={() => setTab("sheet")}>
          Day sheet
        </button>
        <button className={tab === "sales" ? "active" : ""} onClick={() => setTab("sales")}>
          Imported days
        </button>
        <button className={tab === "import" ? "active" : ""} onClick={() => setTab("import")}>
          Import a report
        </button>
        <button className={tab === "connections" ? "active" : ""} onClick={() => setTab("connections")}>
          Registers {connections.length > 0 && <span className="count-pill">{connections.length}</span>}
        </button>
        <button className={tab === "cloud" ? "active" : ""} onClick={() => setTab("cloud")}>
          Cloud POS
        </button>
      </div>

      {tab === "sheet" && <DaySheet onToast={onToast} />}
      {tab === "sales" && <SalesTab days={days} day={day} loading={loading} onSelect={setSelected} />}
      {tab === "import" && <ImportTab onImported={load} onToast={onToast} />}
      {tab === "connections" && <ConnectionsTab connections={connections} onChange={load} onToast={onToast} />}
      {tab === "cloud" && <CloudTab onToast={onToast} />}
    </div>
  );
}

/* ---------------------------------------------------------
   Daily sales
--------------------------------------------------------- */
function SalesTab({
  days,
  day,
  loading,
  onSelect,
}: {
  days: PosDay[];
  day: PosDay | null;
  loading: boolean;
  onSelect: (id: string) => void;
}) {
  if (loading) return <div className="empty-state">Loading register data…</div>;

  if (!day) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700, marginBottom: 6 }}>No register data yet</p>
        <p>
          Import a report from the tab above, or connect a register so it sends automatically at close of day.
        </p>
      </div>
    );
  }

  const deptTotal = day.departments.reduce((s, d) => s + d.amount, 0);
  const fuelTotal = day.fuel.reduce((s, f) => s + f.amount, 0);
  const fuelGallons = day.fuel.reduce((s, f) => s + f.gallons, 0);

  return (
    <>
      {days.length > 1 && (
        <div className="pos-daystrip">
          {days.slice(0, 14).map((d) => (
            <button key={d.id} className={d.id === day.id ? "active" : ""} onClick={() => onSelect(d.id)}>
              {d.businessDate.slice(5)}
            </button>
          ))}
        </div>
      )}

      <div className="tiles">
        <div className="tile hero">
          <span className="lbl">Net sales</span>
          <span className="val">{money(day.netSales)}</span>
          <span className="sub">{day.businessDate}</span>
        </div>
        <div className="tile">
          <span className="lbl">Gross sales</span>
          <span className="val">{money(day.grossSales)}</span>
          <span className="sub">Tax {money(day.taxTotal)}</span>
        </div>
        <div className="tile">
          <span className="lbl">Inside sales</span>
          <span className="val">{money(deptTotal)}</span>
          <span className="sub">{day.departments.length} departments</span>
        </div>
        {fuelTotal > 0 && (
          <div className="tile">
            <span className="lbl">Fuel sales</span>
            <span className="val">{money(fuelTotal)}</span>
            <span className="sub">{fuelGallons.toLocaleString()} gal</span>
          </div>
        )}
        <div className="tile">
          <span className="lbl">Customers</span>
          <span className="val">{day.customerCount ?? "—"}</span>
          <span className="sub">
            {day.customerCount ? `${money(day.netSales / day.customerCount)} avg` : "not reported"}
          </span>
        </div>
      </div>

      <p className="source-line">
        Read as <strong>{day.sourceAdapter}</strong> · {Math.round(day.confidence * 100)}% match · imported{" "}
        {fmtWhen(day.importedAt)}
      </p>

      <div className="pos-grid">
        {day.departments.length > 0 && (
          <div className="card">
            <div className="card-head">
              <h3>Departments</h3>
              <span className="row-value">{money(deptTotal)}</span>
            </div>
            <div className="card-body tight">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Count</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {day.departments.map((d, i) => (
                      <tr key={i}>
                        <td>{d.name}</td>
                        <td>{d.count ?? "—"}</td>
                        <td>{money(d.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {day.fuel.length > 0 && (
          <div className="card">
            <div className="card-head">
              <h3>Fuel</h3>
              <span className="row-value">{money(fuelTotal)}</span>
            </div>
            <div className="card-body tight">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Grade</th>
                      <th>Gallons</th>
                      <th>Price</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {day.fuel.map((f, i) => (
                      <tr key={i}>
                        <td>{GRADE_LABEL[f.grade] ?? f.grade}</td>
                        <td>{f.gallons.toLocaleString(undefined, { maximumFractionDigits: 3 })}</td>
                        <td>{f.pricePerGallon ? `$${f.pricePerGallon.toFixed(3)}` : "—"}</td>
                        <td>{money(f.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {day.tenders.length > 0 && (
          <div className="card">
            <div className="card-head">
              <h3>Tenders</h3>
            </div>
            <div className="card-body tight">
              <ul className="row-list">
                {day.tenders.map((t, i) => (
                  <li key={i} className="row-item">
                    <div className="row-top">
                      <span className="row-game">
                        <span className="gname" style={{ textTransform: "capitalize" }}>
                          {t.type}
                        </span>
                      </span>
                      <span className="row-value">{money(t.amount)}</span>
                    </div>
                    {t.count ? <div className="row-sub">{t.count} transactions</div> : null}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {(day.lotteryOnline !== null || day.lotteryInstant !== null) && (
          <div className="card">
            <div className="card-head">
              <h3>Lottery from register</h3>
            </div>
            <div className="card-body">
              <div className="field-row readonly">
                <label>Online / lotto</label>
                <input readOnly value={day.lotteryOnline === null ? "—" : money(day.lotteryOnline)} />
              </div>
              <div className="field-row readonly">
                <label>Instant / scratch-off</label>
                <input readOnly value={day.lotteryInstant === null ? "—" : money(day.lotteryInstant)} />
              </div>
              <div className="field-row readonly">
                <label>Paid out</label>
                <input readOnly value={day.lotteryPaidOut === null ? "—" : money(day.lotteryPaidOut)} />
              </div>
              <p className="helper-inline">
                Compare these against what the Lottery module computed from book readings — a gap usually means a
                book reading was missed.
              </p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   Import
--------------------------------------------------------- */
function ImportTab({ onImported, onToast }: { onImported: () => void; onToast: (m: string) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    adapterLabel: string;
    confidence: number;
    report: { businessDate: string; netSales: number; grossSales: number; departments: unknown[]; fuel: unknown[] };
    candidates: { label: string; confidence: number; reason: string }[];
  } | null>(null);
  const [error, setError] = useState<{ message: string; candidates: { label: string; confidence: number; reason: string }[] } | null>(
    null
  );
  const fileRef = useRef<HTMLInputElement>(null);

  async function send(dryRun: boolean) {
    if (!text.trim()) {
      onToast("Paste a report or choose a file first");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/pos/ingest${dryRun ? "?dryRun=1" : ""}`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: text,
      });
      const data = await res.json();
      if (!res.ok) {
        setPreview(null);
        setError({ message: data.error || "Could not read that report", candidates: data.candidates || [] });
        return;
      }
      if (dryRun) {
        setPreview(data);
      } else {
        setPreview(null);
        setText("");
        onToast(`Imported ${data.day.businessDate} from ${data.adapterLabel}`);
        onImported();
      }
    } catch {
      setError({ message: "Network error", candidates: [] });
    } finally {
      setBusy(false);
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setText(String(reader.result || ""));
      setPreview(null);
      setError(null);
    };
    reader.readAsText(f);
  }

  return (
    <div className="card">
      <div className="card-head">
        <h3>Import a register report</h3>
      </div>
      <div className="card-body">
        <p className="helper-inline" style={{ marginTop: 0 }}>
          Paste the report or choose the file your register exports. The format is worked out automatically — XML
          (NAXML), CSV, or JSON all work, and you don&apos;t need to say which brand it came from.
        </p>

        <div className="action-bar" style={{ padding: "10px 0" }}>
          <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
            Choose file
          </button>
          <input ref={fileRef} type="file" accept=".xml,.csv,.tsv,.json,.txt" onChange={onFile} style={{ display: "none" }} />
          {text && <span className="status-tag">{(text.length / 1024).toFixed(1)} KB loaded</span>}
        </div>

        <textarea
          className="pos-textarea"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPreview(null);
            setError(null);
          }}
          placeholder="…or paste the report contents here"
          rows={8}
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
            <strong>{error.message}</strong>
            {error.candidates.length > 0 && (
              <ul className="candidate-list">
                {error.candidates.map((c, i) => (
                  <li key={i}>
                    {c.label} — {Math.round(c.confidence * 100)}% ({c.reason})
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {preview && (
          <div className="preview-box">
            <div className="preview-head">
              <span>
                Read as <strong>{preview.adapterLabel}</strong>
              </span>
              <span className="badge-settled">{Math.round(preview.confidence * 100)}% match</span>
            </div>
            <div className="field-row readonly">
              <label>Business date</label>
              <input readOnly value={preview.report.businessDate} />
            </div>
            <div className="field-row readonly">
              <label>Net sales</label>
              <input readOnly value={money(preview.report.netSales)} />
            </div>
            <div className="field-row readonly">
              <label>Gross sales</label>
              <input readOnly value={money(preview.report.grossSales)} />
            </div>
            <div className="field-row readonly">
              <label>Departments / fuel rows</label>
              <input readOnly value={`${preview.report.departments.length} / ${preview.report.fuel.length}`} />
            </div>
            <p className="helper-inline">Nothing is saved until you press Import.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------
   Connections
--------------------------------------------------------- */
function ConnectionsTab({
  connections,
  onChange,
  onToast,
}: {
  connections: Connection[];
  onChange: () => void;
  onToast: (m: string) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  async function add() {
    setBusy(true);
    try {
      const res = await fetch("/api/pos/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "Register" }),
      });
      if (!res.ok) throw new Error();
      setName("");
      onToast("Register added");
      onChange();
    } catch {
      onToast("Couldn't add that register");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      const res = await fetch(`/api/pos/connections?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      onToast("Register removed");
      onChange();
    } catch {
      onToast("Couldn't remove that register");
    }
  }

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>Connected registers</h3>
        </div>
        <div className="card-body">
          <p className="helper-inline" style={{ marginTop: 0 }}>
            Each register gets its own address and key. Point the register&apos;s report export — or a small
            forwarder running on the back-office PC — at that address, and each day&apos;s numbers arrive here on
            their own.
          </p>

          {connections.length === 0 ? (
            <p className="empty-state" style={{ padding: "18px 0" }}>
              No registers connected yet.
            </p>
          ) : (
            <ul className="row-list">
              {connections.map((c) => (
                <li key={c.id} className="row-item">
                  <div className="row-top">
                    <span className="row-game">
                      <span className="gname">{c.name}</span>
                      {c.lastStatus === "ok" && <span className="badge-settled">OK</span>}
                      {c.lastStatus && c.lastStatus !== "ok" && <span className="badge-80">Error</span>}
                    </span>
                    <button className="btn btn-danger btn-sm" onClick={() => remove(c.id)}>
                      Remove
                    </button>
                  </div>
                  <div className="row-sub">
                    Last seen {fmtWhen(c.lastSeenAt)}
                    {c.lastAdapter ? ` · read as ${c.lastAdapter}` : ""}
                  </div>
                  <code className="token-box">
                    {origin}/api/pos/ingest?token={c.ingestToken}
                  </code>
                  {c.lastStatus && c.lastStatus !== "ok" && <p className="mismatch-note show">{c.lastStatus}</p>}
                </li>
              ))}
            </ul>
          )}

          <div className="form-row2" style={{ marginTop: 14 }}>
            <input
              className="search-input"
              placeholder="Register name, e.g. Front counter"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn btn-primary" disabled={busy} onClick={add}>
              Add register
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>How to point a register here</h3>
        </div>
        <div className="card-body">
          <ol className="how-list">
            <li>
              <strong>If the register can post its own report</strong> (most modern systems, and anything speaking
              NAXML): set the report destination to the address above. Nothing else to configure.
            </li>
            <li>
              <strong>If it writes report files to a folder or a back-office PC</strong> (Gilbarco Passport,
              Verifone Ruby, older systems): a small forwarder on that PC watches the folder and posts each new
              file to the same address.
            </li>
            <li>
              <strong>If it can only print or export by hand:</strong> use the Import tab. Same parsing, just
              triggered by a person instead of a schedule.
            </li>
          </ol>
          <p className="helper-inline">
            Any of the three ends up in the same place — the format is detected on arrival, so a register that
            changes its export, or a second store on a different brand, doesn&apos;t need new setup.
          </p>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   Cloud POS — OAuth connections to Clover, Toast, Square.
--------------------------------------------------------- */
interface ProviderStatus {
  id: string;
  label: string;
  configured: boolean;
  credentialEnvVars: string[];
  connected: boolean;
  merchantRef: string | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
}

function CloudTab({ onToast }: { onToast: (m: string) => void }) {
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetch("/api/pos/oauth/status").then((r) => r.json());
      setProviders(d.providers || []);
    } catch {
      onToast("Couldn't load cloud connections");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  async function disconnect(id: string) {
    const res = await fetch(`/api/pos/oauth/status?provider=${id}`, { method: "DELETE" });
    if (res.ok) {
      onToast("Disconnected");
      load();
    } else onToast("Couldn't disconnect");
  }

  if (loading) return <div className="empty-state">Loading…</div>;

  const anyConfigured = providers.some((p) => p.configured);

  return (
    <>
      {!anyConfigured && (
        <div className="alert-banner" style={{ marginBottom: 14 }}>
          <strong>No cloud provider is set up on the server yet.</strong>
          <p style={{ margin: "6px 0 0", fontWeight: 400, fontSize: 12.5, lineHeight: 1.6 }}>
            Connecting to Clover, Toast, or Square needs API credentials from a developer account with that
            provider — they can&apos;t be created from here. Once you have them, set the environment variables
            listed below and the connect buttons go live.
          </p>
        </div>
      )}

      <div className="pos-grid">
        {providers.map((p) => (
          <div className="card" key={p.id}>
            <div className="card-head">
              <h3>{p.label}</h3>
              {p.connected ? (
                <span className="badge-settled">Connected</span>
              ) : p.configured ? (
                <span className="status-tag">Ready</span>
              ) : (
                <span className="status-tag">Needs keys</span>
              )}
            </div>
            <div className="card-body">
              {p.connected ? (
                <>
                  <div className="field-row readonly">
                    <label>Merchant</label>
                    <input readOnly value={p.merchantRef || "—"} />
                  </div>
                  <div className="field-row readonly">
                    <label>Last sync</label>
                    <input readOnly value={p.lastSyncAt ? fmtWhen(p.lastSyncAt) : "never"} />
                  </div>
                  <div className="action-bar" style={{ padding: "10px 0 0" }}>
                    <button className="btn btn-danger btn-sm" onClick={() => disconnect(p.id)}>
                      Disconnect
                    </button>
                  </div>
                </>
              ) : p.configured ? (
                <>
                  <p className="helper-inline" style={{ marginTop: 0 }}>
                    You&apos;ll be sent to {p.label} to approve access, then returned here.
                  </p>
                  <div className="action-bar" style={{ padding: "10px 0 0" }}>
                    <a className="btn btn-primary btn-sm" href={`/api/pos/oauth/${p.id}/authorize`}>
                      Connect {p.label}
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <p className="helper-inline" style={{ marginTop: 0 }}>
                    Set these on the server to enable {p.label}:
                  </p>
                  {p.credentialEnvVars.map((v) => (
                    <code className="token-box" key={v}>
                      {v}
                    </code>
                  ))}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
