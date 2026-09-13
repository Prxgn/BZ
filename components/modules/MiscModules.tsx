"use client";

import { useMemo, useState } from "react";
import { CrudPanel, Tiles, money, todayStr, useCollection, type Row } from "./common";

/* ---------------------------------------------------------
   Bank — pending in/out, cleared by ticking a row.
--------------------------------------------------------- */
export function BankModule({ onToast }: { onToast: (m: string) => void }) {
  const { rows, loading, create, update, remove } = useCollection("/api/bank/transactions", onToast);
  const { rows: banks } = useCollection("/api/setup/banks", onToast);
  const [draft, setDraft] = useState<Record<string, unknown>>({ date: todayStr(), kind: "debit" });
  const [busy, setBusy] = useState(false);

  const pending = rows.filter((r) => !r.cleared);
  const credits = pending.filter((r) => r.kind === "credit").reduce((s, r) => s + Number(r.amount), 0);
  const debits = pending.filter((r) => r.kind === "debit").reduce((s, r) => s + Number(r.amount), 0);

  async function add() {
    if (!draft.name) {
      onToast("Give the transaction a name");
      return;
    }
    setBusy(true);
    const okSaved = await create(draft);
    setBusy(false);
    if (okSaved) {
      setDraft({ date: todayStr(), kind: "debit" });
      onToast("Transaction added");
    }
  }

  return (
    <>
      <Tiles
        items={[
          { label: "Pending net", value: money(credits - debits), hero: true, sub: `${pending.length} uncleared` },
          { label: "Pending in", value: money(credits) },
          { label: "Pending out", value: money(debits) },
        ]}
      />

      <div className="card">
        <div className="card-head">
          <h3>Transactions</h3>
          <span className="count-pill">{rows.length}</span>
        </div>
        <div className="card-body tight">
          {loading ? (
            <div className="empty-state">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="empty-state">Nothing recorded yet. Add deposits, drafts, and fees as they happen.</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Name</th>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Cleared</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{String(r.date).slice(5)}</td>
                      <td>{String(r.name)}</td>
                      <td>{String(r.kind)}</td>
                      <td>{money(Number(r.amount))}</td>
                      <td>
                        <input
                          type="checkbox"
                          checked={Boolean(r.cleared)}
                          onChange={(e) =>
                            update({ id: r.id, cleared: e.target.checked, clearedAt: e.target.checked ? todayStr() : null })
                          }
                        />
                      </td>
                      <td>
                        <button className="rowbtn" onClick={() => remove(r.id)} title="Delete">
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

        <div className="card-body" style={{ borderTop: "1px solid var(--line)" }}>
          <div className="field-grid">
            <div className="form-field">
              <label>Date</label>
              <input type="date" value={String(draft.date ?? "")} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Name</label>
              <input value={String(draft.name ?? "")} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Amount</label>
              <input
                type="number"
                step="0.01"
                value={String(draft.amount ?? "")}
                onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Type</label>
              <select value={String(draft.kind ?? "debit")} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                <option value="debit">Money out</option>
                <option value="credit">Money in</option>
              </select>
            </div>
            {banks.length > 0 && (
              <div className="form-field">
                <label>Bank</label>
                <select value={String(draft.bankId ?? "")} onChange={(e) => setDraft({ ...draft, bankId: e.target.value })}>
                  <option value="">—</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {String(b.name)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={add}>
            {busy ? "Saving…" : "Add transaction"}
          </button>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   Documents — expiry is the point, so it leads with what's
   lapsing rather than an undifferentiated list.
--------------------------------------------------------- */
export function DocumentsModule({ onToast }: { onToast: (m: string) => void }) {
  const { rows } = useCollection("/api/documents", onToast);
  const today = todayStr();

  const status = (r: Row) => {
    const exp = String(r.expiresOn || "");
    if (!exp) return { label: "No expiry", cls: "status-tag" };
    if (exp < today) return { label: "Expired", cls: "badge-80" };
    const soon = new Date(today);
    soon.setDate(soon.getDate() + 30);
    if (exp <= soon.toISOString().slice(0, 10)) return { label: "Expiring", cls: "badge-80" };
    return { label: "Valid", cls: "badge-settled" };
  };

  const expiring = rows.filter((r) => {
    const s = status(r).label;
    return s === "Expired" || s === "Expiring";
  }).length;

  return (
    <>
      <Tiles
        items={[
          { label: "Documents", value: String(rows.length), hero: true },
          { label: "Need attention", value: String(expiring), sub: "Expired or within 30 days" },
        ]}
      />
      <CrudPanel
        title="Documents"
        endpoint="/api/documents"
        onToast={onToast}
        emptyText="No documents tracked yet. Add licenses and permits so renewals don't get missed."
        fields={[
          { key: "name", label: "Name", placeholder: "Tobacco license" },
          {
            key: "category",
            label: "Category",
            type: "select",
            options: [
              { value: "license", label: "License" },
              { value: "permit", label: "Permit" },
              { value: "tax", label: "Tax" },
              { value: "insurance", label: "Insurance" },
              { value: "other", label: "Other" },
            ],
          },
          { key: "issuedOn", label: "Issued", type: "date" },
          { key: "expiresOn", label: "Expires", type: "date" },
          { key: "reference", label: "Reference #" },
        ]}
        columns={[
          { key: "name", label: "Name" },
          { key: "category", label: "Category" },
          { key: "expiresOn", label: "Expires", format: (r) => String(r.expiresOn || "—") },
          { key: "status", label: "Status", format: (r) => status(r).label },
        ]}
      />
    </>
  );
}

/* ---------------------------------------------------------
   Scan Data — weekly manufacturer submissions.
--------------------------------------------------------- */
export function ScanDataModule({ onToast }: { onToast: (m: string) => void }) {
  const { rows } = useCollection("/api/scan-data", onToast);
  const submitted = rows.filter((r) => r.submitted).length;
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);

  return (
    <>
      <Tiles
        items={[
          { label: "Rebates tracked", value: money(total), hero: true },
          { label: "Weeks submitted", value: `${submitted} / ${rows.length}` },
        ]}
      />
      <CrudPanel
        title="Weekly submissions"
        endpoint="/api/scan-data"
        onToast={onToast}
        emptyText="No submissions tracked yet. Record each week's scan-data file and rebate."
        defaults={{ submitted: false }}
        fields={[
          { key: "weekStart", label: "Week starting", type: "date" },
          { key: "program", label: "Program", placeholder: "Manufacturer or program name" },
          { key: "amount", label: "Rebate", type: "money" },
          { key: "submitted", label: "Submitted", type: "checkbox" },
        ]}
        columns={[
          { key: "weekStart", label: "Week" },
          { key: "program", label: "Program" },
          { key: "amount", label: "Rebate", format: (r) => money(Number(r.amount)) },
          { key: "submitted", label: "Status", format: (r) => (r.submitted ? "Submitted" : "Pending") },
        ]}
      />
    </>
  );
}

/* ---------------------------------------------------------
   Multi-Store
--------------------------------------------------------- */
export function MultiStoreModule({ storeName }: { storeName: string }) {
  return (
    <>
      <Tiles items={[{ label: "Stores on this login", value: "1", hero: true, sub: storeName || "Your store" }]} />
      <div className="card">
        <div className="card-head">
          <h3>Your stores</h3>
        </div>
        <div className="card-body">
          <ul className="row-list">
            <li className="row-item">
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">{storeName || "Your store"}</span>
                  <span className="badge-settled">Active</span>
                </span>
              </div>
              <div className="row-sub">All modules on this login point at this store.</div>
            </li>
          </ul>
          <p className="helper-inline">
            Every record in the app is already tagged to a store, so adding a second location is a matter of
            creating it and switching between them here — no data migration. Say the word when there&apos;s a
            second store to add and this becomes a switcher plus a side-by-side rollup.
          </p>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   Account — profile and password.
--------------------------------------------------------- */
export function AccountModule({ userEmail, onToast }: { userEmail: string; onToast: (m: string) => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  const mismatch = useMemo(() => next.length > 0 && confirm.length > 0 && next !== confirm, [next, confirm]);

  async function change() {
    if (next !== confirm) {
      onToast("New passwords don't match");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/account/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    });
    setBusy(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(data.error || "Couldn't change the password");
      return;
    }
    setCurrent("");
    setNext("");
    setConfirm("");
    onToast("Password changed");
  }

  return (
    <div className="pos-grid">
      <div className="card">
        <div className="card-head">
          <h3>Profile</h3>
        </div>
        <div className="card-body">
          <div className="field-row readonly">
            <label>Signed in as</label>
            <input readOnly value={userEmail} />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Change password</h3>
        </div>
        <div className="card-body">
          <div className="form-field">
            <label>Current password</label>
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="form-field">
            <label>
              New password <span className="hint">at least 8 characters</span>
            </label>
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <div className="form-field">
            <label>Confirm new password</label>
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          {mismatch && <p className="mismatch-note show">Those two passwords don&apos;t match.</p>}
          <div className="action-bar" style={{ padding: "10px 0 0" }}>
            <button className="btn btn-primary" disabled={busy || !current || next.length < 8 || mismatch} onClick={change}>
              {busy ? "Changing…" : "Change password"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
