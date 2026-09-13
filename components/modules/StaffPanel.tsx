"use client";

import { useCallback, useEffect, useState } from "react";

// Who can sign in, and what they can see.
//
// Until now every account existed because someone ran a script against the
// database. That made the app unusable by anyone but its author: a store
// couldn't hire, couldn't rotate a shared password, and couldn't cut off
// access when somebody left.
//
// The screen leans on the server for every rule rather than re-deciding them
// here — the last-owner guard in particular. A client-side check would only
// hide the button; the server refusing it is what actually keeps a store from
// locking itself out.

interface StaffUser {
  id: string;
  email: string;
  role: "OWNER" | "CLERK";
  disabled: boolean;
  unblurLockedModules: boolean;
  createdAt: string;
}

const ROLE_BLURB: Record<StaffUser["role"], string> = {
  OWNER: "Everything — books, margins, settlement, staff.",
  CLERK: "Lottery only. Every other module is locked.",
};

export function StaffPanel({ onToast }: { onToast: (m: string) => void }) {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [youAre, setYouAre] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<StaffUser["role"]>("CLERK");

  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/users");
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        onToast(d.error || "Couldn't load staff");
        return;
      }
      const d = await res.json();
      setUsers(d.users ?? []);
      setYouAre(d.youAre ?? null);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  // One place for every write, so a refusal from the server is surfaced the
  // same way wherever it comes from — including the last-owner guard, whose
  // whole job is to say no.
  async function send(url: string, init: RequestInit, okMessage: string, key: string) {
    setBusy(key);
    try {
      const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast(d.error || "That didn't work");
        return false;
      }
      onToast(okMessage);
      if (d.selfDowngraded) onToast("You changed your own access — reload to see the new view.");
      await load();
      return true;
    } finally {
      setBusy(null);
    }
  }

  async function create() {
    const ok = await send(
      "/api/users",
      { method: "POST", body: JSON.stringify({ email, password, role }) },
      `${email.trim().toLowerCase()} can now sign in`,
      "create"
    );
    if (!ok) return;
    setEmail("");
    setPassword("");
    setRole("CLERK");
    setAdding(false);
  }

  const owners = users.filter((u) => u.role === "OWNER" && !u.disabled).length;

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>Who can sign in</h3>
          <span className="row-value">{users.length}</span>
        </div>
        <div className="card-body">
          <p className="helper-inline">
            A <strong>clerk</strong> gets the lottery and nothing else — every other module is locked and blurred. An{" "}
            <strong>owner</strong> sees everything, including this screen.
          </p>
          {owners === 1 && (
            <p className="helper-inline">
              There is one owner on this store. Adding a second is worth doing before anyone goes on holiday — the last
              owner can&apos;t be removed or demoted, because that would lock the store out of itself.
            </p>
          )}
        </div>
        <div className="action-bar">
          {adding ? (
            <div className="staff-form">
              <div className="form-field">
                <label htmlFor="staff-email">Username or email</label>
                <input
                  id="staff-email"
                  value={email}
                  autoComplete="off"
                  placeholder="employee"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="staff-pw">Password</label>
                <input
                  id="staff-pw"
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  placeholder="at least 8 characters"
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="staff-role">Access</label>
                <select id="staff-role" value={role} onChange={(e) => setRole(e.target.value as StaffUser["role"])}>
                  <option value="CLERK">Clerk — lottery only</option>
                  <option value="OWNER">Owner — everything</option>
                </select>
              </div>
              <p className="helper-inline">{ROLE_BLURB[role]}</p>
              <div className="staff-form-actions">
                <button className="btn btn-ghost" onClick={() => setAdding(false)} disabled={busy === "create"}>
                  Cancel
                </button>
                <button className="btn btn-primary btn-block" onClick={create} disabled={busy === "create"}>
                  {busy === "create" ? "Adding…" : "Add person"}
                </button>
              </div>
            </div>
          ) : (
            <button className="btn btn-gold btn-block" onClick={() => setAdding(true)}>
              + Add a person
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-body tight">
          {loading ? (
            <div className="empty-state">
              <p>Loading…</p>
            </div>
          ) : (
            <ul className="row-list">
              {users.map((u) => {
                const you = u.id === youAre;
                return (
                  <li key={u.id} className={`row-item staff-row${u.disabled ? " staff-off" : ""}`}>
                    <div className="row-top">
                      <span className="row-game">
                        <span className={`role-chip role-${u.role.toLowerCase()}`}>
                          {u.role === "OWNER" ? "Owner" : "Clerk"}
                        </span>
                        <span className="gname">{u.email}</span>
                        {you && <span className="badge-settled">YOU</span>}
                        {u.disabled && <span className="rflag">OFF</span>}
                      </span>
                    </div>
                    <div className="row-sub">
                      <span>{ROLE_BLURB[u.role]}</span>
                    </div>

                    {resetFor === u.id ? (
                      <div className="staff-reset">
                        <input
                          type="password"
                          value={resetPw}
                          autoComplete="new-password"
                          placeholder="new password, 8+ characters"
                          onChange={(e) => setResetPw(e.target.value)}
                        />
                        <button className="btn btn-ghost btn-sm" onClick={() => setResetFor(null)}>
                          Cancel
                        </button>
                        <button
                          className="btn btn-primary btn-sm"
                          disabled={busy === u.id}
                          onClick={async () => {
                            const ok = await send(
                              `/api/users/${u.id}`,
                              { method: "PATCH", body: JSON.stringify({ password: resetPw }) },
                              `Password changed for ${u.email}`,
                              u.id
                            );
                            if (ok) {
                              setResetFor(null);
                              setResetPw("");
                            }
                          }}
                        >
                          Set password
                        </button>
                      </div>
                    ) : (
                      <div className="staff-actions">
                        <button className="btn btn-ghost btn-sm" onClick={() => setResetFor(u.id)}>
                          Reset password
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={busy === u.id}
                          onClick={() =>
                            send(
                              `/api/users/${u.id}`,
                              { method: "PATCH", body: JSON.stringify({ role: u.role === "OWNER" ? "CLERK" : "OWNER" }) },
                              `${u.email} is now ${u.role === "OWNER" ? "a clerk" : "an owner"}`,
                              u.id
                            )
                          }
                        >
                          Make {u.role === "OWNER" ? "clerk" : "owner"}
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={busy === u.id}
                          onClick={() =>
                            send(
                              `/api/users/${u.id}`,
                              { method: "PATCH", body: JSON.stringify({ disabled: !u.disabled }) },
                              u.disabled ? `${u.email} can sign in again` : `${u.email} can no longer sign in`,
                              u.id
                            )
                          }
                        >
                          {u.disabled ? "Turn back on" : "Switch off"}
                        </button>
                        {!you && (
                          <button
                            className="btn btn-danger btn-sm"
                            disabled={busy === u.id}
                            onClick={() =>
                              send(`/api/users/${u.id}`, { method: "DELETE" }, `${u.email} removed`, u.id)
                            }
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!loading && users.length === 0 && (
            <div className="empty-state">
              <span className="glyph">&#128100;</span>
              <p>Nobody yet.</p>
            </div>
          )}
        </div>
      </div>

      <p className="footer-note">
        Switching someone off ends their access on their next action, even if they&apos;re already signed in. Removing
        them deletes the account; switching off keeps it so you can turn it back on.
      </p>
    </>
  );
}
