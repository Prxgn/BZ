"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CrudPanel, RowActs, Tiles, money, todayStr, useCollection, type Row } from "./common";
import { LOTTERY_STATES } from "@/lib/lottery/types";
import { MIN_PASSWORD } from "@/lib/auth/passwordRules";
import { RecordBar, useRecordForm } from "../useRecordForm";
import { AppearancePanel } from "./AppearancePanel";

/* ---------------------------------------------------------
   Bank — pending in/out, cleared by ticking a row.
--------------------------------------------------------- */
export function BankModule({ onToast }: { onToast: (m: string) => void }) {
  const { rows, loading, update, remove, reload } = useCollection("/api/bank/transactions", onToast);
  const { rows: banks } = useCollection("/api/setup/banks", onToast);
  const rec = useRecordForm<Record<string, string>>({
    form: "bank",
    endpoint: "/api/bank/transactions",
    empty: () => ({ date: todayStr(), kind: "debit" }),
    missing: (v) => (!v.name?.trim() ? "a name" : !Number(v.amount) ? "an amount" : !v.date ? "a date" : null),
    toBody: (v) => v,
    onFiled: () => void reload(),
    onToast,
  });
  const draft = rec.value;
  const set = (patch: Record<string, string>) => rec.setValue((d) => ({ ...d, ...patch }));

  const pending = rows.filter((r) => !r.cleared);
  const credits = pending.filter((r) => r.kind === "credit").reduce((s, r) => s + Number(r.amount), 0);
  const debits = pending.filter((r) => r.kind === "debit").reduce((s, r) => s + Number(r.amount), 0);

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
                    <tr key={r.id} className={r.id === rec.id ? "editing" : undefined}>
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
                      <RowActs
                        onEdit={() =>
                          rec.open(
                            r.id,
                            Object.fromEntries(["date", "name", "amount", "kind", "bankId"].map((k) => [k, String(r[k] ?? "")]))
                          )
                        }
                        onDelete={() => void remove(r.id).then((ok) => ok && rec.removed(r.id))}
                      />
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
              <input type="date" value={String(draft.date ?? "")} onChange={(e) => set({ date: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Name</label>
              <input value={String(draft.name ?? "")} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Amount</label>
              <input
                type="number"
                step="0.01"
                value={String(draft.amount ?? "")}
                onChange={(e) => set({ amount: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Type</label>
              <select value={String(draft.kind ?? "debit")} onChange={(e) => set({ kind: e.target.value })}>
                <option value="debit">Money out</option>
                <option value="credit">Money in</option>
              </select>
            </div>
            {banks.length > 0 && (
              <div className="form-field">
                <label>Bank</label>
                <select value={String(draft.bankId ?? "")} onChange={(e) => set({ bankId: e.target.value })}>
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
          <RecordBar rec={rec} what="transaction" />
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
        defaults={{ category: "license" }}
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
        required={["weekStart", "program"]}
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
interface PlatformStore {
  id: string;
  name: string;
  legalEntity: string;
  state: string;
  hasManagerPin: boolean;
  books: number;
  people: { id: string; email: string; role: string; platformAdmin: boolean }[];
  current: boolean;
}

const BLANK = { name: "", legalEntity: "", state: "PA", username: "", password: "", managerPin: "" };

async function fetchStores(signal?: AbortSignal): Promise<PlatformStore[] | null> {
  try {
    const res = await fetch("/api/platform/stores", { signal });
    if (!res.ok) return null;
    const d = (await res.json()) as { stores: PlatformStore[] };
    return d.stores;
  } catch {
    // Aborted, or offline. The screen keeps whatever it already had.
    return null;
  }
}

/* ---------------------------------------------------------
   Stores — owner's mode.

   For a store owner this is still what it was: one store, named, with a
   note that everything in the app is already tagged to it.

   For whoever runs the app it is the signup the app never had. Every store
   so far was created by running a script against the database, which is
   workable for one store the author owns and impossible for a business. The
   screen only writes through the same function the script does, so there is
   one definition of what a valid store is.
--------------------------------------------------------- */
export function MultiStoreModule({
  storeName,
  platformAdmin,
  onToast,
}: {
  storeName: string;
  platformAdmin: boolean;
  onToast: (m: string) => void;
}) {
  const [stores, setStores] = useState<PlatformStore[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ ...BLANK });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /* Which store's row is showing the add-a-login form, and what is in
     it. One at a time: two open forms is two places to lose a password. */
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [login, setLogin] = useState({ username: "", password: "", role: "OWNER" });
  const [loginProblem, setLoginProblem] = useState<string | null>(null);

  /* The read is a plain function outside the component so the effect can
     hand its result to setState in a callback rather than calling one
     synchronously — which is the difference between synchronising with
     something outside React and kicking off a cascade of renders. */
  const load = useCallback(() => {
    void fetchStores().then((rows) => {
      if (rows) setStores(rows);
    });
  }, []);

  useEffect(() => {
    if (!platformAdmin) return;
    const ac = new AbortController();
    fetchStores(ac.signal).then((rows) => {
      if (rows) setStores(rows);
    });
    return () => ac.abort();
  }, [platformAdmin]);

  async function save() {
    setBusy(true);
    setProblem(null);
    const res = await fetch("/api/platform/stores", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string; store?: { name: string }; duplicateName?: boolean };
    setBusy(false);
    if (!res.ok) {
      // On the form, next to what has to change — not in a toast that is
      // gone before the password has been re-read.
      setProblem(d.error || "Couldn't create that store");
      return;
    }
    setAdding(false);
    setDraft({ ...BLANK });
    onToast(
      d.duplicateName
        ? `${d.store?.name} created — there was already a store of that name`
        : `${d.store?.name} created. Sign in as ${draft.username.trim().toLowerCase()} to set it up.`
    );
    load();
  }

  /* Opening a store re-mints the cookie and reloads, rather than threading
     a store id through every screen. The whole app already points at
     session.storeId — there is nothing per-module to change, and a full
     load is the only way to be sure nothing is left on screen from the
     store just left. */
  async function openStore(storeId: string, name: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/platform/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        onToast(d.error || `Couldn't open ${name}`);
        setBusy(false);
        return;
      }
      window.location.reload();
    } catch {
      onToast(`Couldn't open ${name}`);
      setBusy(false);
    }
  }

  /** Owner's mode on or off for one login, from the row it is named in. */
  async function setOwnersMode(storeId: string, user: { id: string; email: string }, on: boolean) {
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/stores/${storeId}/users`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, platformAdmin: on }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      // Refused for a reason worth reading — the last one, or your own.
      if (!res.ok) onToast(d.error || "Couldn't change that");
      else onToast(`${user.email} ${on ? "now runs this app" : "no longer runs this app"}`);
      void load();
    } catch {
      onToast("Couldn't change that");
    } finally {
      setBusy(false);
    }
  }

  async function addLogin(storeId: string, storeName: string) {
    setBusy(true);
    setLoginProblem(null);
    try {
      const res = await fetch(`/api/platform/stores/${storeId}/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(login),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string; user?: { email: string; role: string } };
      if (!res.ok) {
        // On the form, beside the thing that has to change.
        setLoginProblem(d.error || "Couldn't add that login");
        return;
      }
      onToast(`${d.user?.email} can now sign in to ${storeName}`);
      setAddingTo(null);
      setLogin({ username: "", password: "", role: "OWNER" });
      void load();
    } catch {
      setLoginProblem("Couldn't add that login");
    } finally {
      setBusy(false);
    }
  }

  /* A store owner who does not run the app sees their own store, and no
     sign that an owner's mode exists. */
  if (!platformAdmin) {
    return (
      <>
        <Tiles items={[{ label: "Stores on this login", value: "1", hero: true, sub: storeName || "Your store" }]} />
        <div className="card">
          <div className="card-head">
            <h3>Your store</h3>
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
              Every record in the app is already tagged to a store, so a second location is a matter of creating
              it — there is no data to migrate. Ask whoever set this app up to add one.
            </p>
          </div>
        </div>
      </>
    );
  }

  const list = stores ?? [];
  const people = list.reduce((n, s) => n + s.people.length, 0);

  return (
    <>
      <Tiles
        items={[
          { label: "Stores", value: String(list.length || "—"), hero: true, sub: "on this app" },
          { label: "Logins", value: String(people || "—"), sub: "across all of them" },
        ]}
      />

      <div className="card">
        <div className="card-head">
          <h3>Every store</h3>
          {!adding && (
            <button className="btn btn-gold btn-sm" onClick={() => setAdding(true)}>
              + Add a store
            </button>
          )}
        </div>
        <div className="card-body">
          {adding && (
            <div className="newstore">
              <div className="field-grid">
                <div className="form-field">
                  <label>Store name</label>
                  <input
                    value={draft.name}
                    placeholder="Punxsutawney"
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                  />
                </div>
                <div className="form-field">
                  <label>
                    State<span className="hint">Decides the lottery barcode layout</span>
                  </label>
                  <select value={draft.state} onChange={(e) => setDraft((d) => ({ ...d, state: e.target.value }))}>
                    {LOTTERY_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>
                    Legal entity<span className="hint">Optional — for the tax screens</span>
                  </label>
                  <input
                    value={draft.legalEntity}
                    onChange={(e) => setDraft((d) => ({ ...d, legalEntity: e.target.value }))}
                  />
                </div>
              </div>

              <p className="newstore-k">The first login for it</p>
              <div className="field-grid">
                <div className="form-field">
                  <label>Username</label>
                  <input
                    value={draft.username}
                    autoComplete="off"
                    placeholder="punxstore"
                    onChange={(e) => setDraft((d) => ({ ...d, username: e.target.value }))}
                  />
                </div>
                <div className="form-field">
                  <label>
                    Password<span className="hint">At least {MIN_PASSWORD} characters</span>
                  </label>
                  <input
                    type="password"
                    value={draft.password}
                    autoComplete="new-password"
                    onChange={(e) => setDraft((d) => ({ ...d, password: e.target.value }))}
                  />
                </div>
                <div className="form-field">
                  <label>
                    Manager PIN<span className="hint">Until one is set, no book can be removed</span>
                  </label>
                  <input
                    value={draft.managerPin}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="4 to 12 digits"
                    onChange={(e) => setDraft((d) => ({ ...d, managerPin: e.target.value }))}
                  />
                </div>
              </div>

              {problem && <p className="newstore-bad">{problem}</p>}

              <div className="newstore-do">
                <button className="btn btn-gold" disabled={busy} onClick={() => void save()}>
                  {busy ? "Creating…" : "Create the store"}
                </button>
                <button
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    setAdding(false);
                    setProblem(null);
                    setDraft({ ...BLANK });
                  }}
                >
                  Cancel
                </button>
                <span className="newstore-note">
                  It starts empty — no departments, vendors, tanks or games. That login sets those up itself.
                </span>
              </div>
            </div>
          )}

          {stores === null ? (
            <p className="helper-inline">Reading the stores…</p>
          ) : list.length === 0 ? (
            <p className="helper-inline">No stores yet.</p>
          ) : (
            <ul className="row-list">
              {list.map((s) => (
                <li className="row-item" key={s.id}>
                  <div className="row-top">
                    <span className="row-game">
                      <span className="gname">{s.name || "Unnamed store"}</span>
                      <span className="badge-settled">{s.state}</span>
                      {s.current && <span className="badge-settled">Open now</span>}
                    </span>
                    <span className="row-value">{s.books.toLocaleString()} books</span>
                  </div>
                  <div className="row-sub">
                    {s.legalEntity ? `${s.legalEntity} — ` : ""}
                    {s.hasManagerPin ? "manager PIN set" : "no manager PIN, so nothing can be removed"}
                  </div>

                  {/* The logins, one per line rather than run together in a
                      sentence: this is the list somebody comes here to
                      read, and each row has a switch on it. */}
                  <ul className="store-people">
                    {s.people.length === 0 && <li className="store-person none">No logins yet</li>}
                    {s.people.map((p) => (
                      <li className="store-person" key={p.id}>
                        <span className="sp-name">{p.email}</span>
                        <span className="sp-role">{p.role.toLowerCase()}</span>
                        {/* Owner's mode is the power to see and work in
                            every store, so the switch that grants it says
                            so in those words rather than in a flag name. */}
                        <label className={`sp-admin${p.platformAdmin ? " on" : ""}`} title="Can see and work in every store on this app">
                          <input
                            type="checkbox"
                            checked={p.platformAdmin}
                            disabled={busy}
                            aria-label={`${p.email} runs this app`}
                            onChange={(e) => void setOwnersMode(s.id, p, e.target.checked)}
                          />
                          <span>Runs this app</span>
                        </label>
                      </li>
                    ))}
                  </ul>

                  {/* Working in a store no longer means holding one of its
                      passwords. The cookie names the store; owner's mode is
                      what allows it to name one that is not its own, and
                      that is re-checked out of the live row on every single
                      request rather than trusted from the cookie. */}
                  {!s.current && (
                    <button
                      className="btn btn-sm btn-gold store-open"
                      disabled={busy}
                      onClick={() => void openStore(s.id, s.name)}
                    >
                      Open {s.name || "this store"}
                    </button>
                  )}

                  {/* Every login after the first one used to have to be
                      added from inside that store, by somebody already
                      signed into it — no use when the person who needs
                      the account is the reason you are here. */}
                  {addingTo === s.id ? (
                    <div className="newstore sub-login">
                      <div className="field-grid">
                        <div className="form-field">
                          <label>Username</label>
                          <input
                            value={login.username}
                            autoFocus
                            autoComplete="off"
                            onChange={(e) => setLogin((l) => ({ ...l, username: e.target.value }))}
                          />
                        </div>
                        <div className="form-field">
                          <label>
                            Password<span className="hint">At least {MIN_PASSWORD} characters</span>
                          </label>
                          <input
                            type="password"
                            value={login.password}
                            autoComplete="new-password"
                            onChange={(e) => setLogin((l) => ({ ...l, password: e.target.value }))}
                          />
                        </div>
                        <div className="form-field">
                          <label>
                            Can see<span className="hint">Owner sees everything; staff see the lottery</span>
                          </label>
                          <select value={login.role} onChange={(e) => setLogin((l) => ({ ...l, role: e.target.value }))}>
                            <option value="OWNER">Everything — owner</option>
                            <option value="CLERK">Lottery and messages — staff</option>
                          </select>
                        </div>
                      </div>
                      {loginProblem && <p className="newstore-bad">{loginProblem}</p>}
                      <div className="newstore-do">
                        <button className="btn btn-gold btn-sm" disabled={busy} onClick={() => void addLogin(s.id, s.name)}>
                          {busy ? "Adding…" : "Add this login"}
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => {
                            setAddingTo(null);
                            setLoginProblem(null);
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="btn btn-sm btn-ghost store-addlogin"
                      onClick={() => {
                        setAddingTo(s.id);
                        setLogin({ username: "", password: "", role: "OWNER" });
                        setLoginProblem(null);
                      }}
                    >
                      + Add a login to this store
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          <p className="helper-inline">
            A store is the tenancy boundary: books, reports, staff, tasks and messages all hang off its id, and
            every query in the app scopes to whichever one is open. Creating a store here shares nothing with any
            other. <strong>Open</strong> points this login at a store without needing one of its passwords — a
            banner across the top says whose books you are in until you come back.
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

      {/* Here as well as in Setup, because Setup is the owner's and the look
          is the device's: a till signed in as a clerk would otherwise have
          no way to change it, and one left dark would stay dark. */}
      <AppearancePanel />
    </div>
  );
}
