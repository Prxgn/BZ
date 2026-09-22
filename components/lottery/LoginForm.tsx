"use client";

import { useState } from "react";
import { login } from "@/lib/lottery/client";
import { DemoVideo } from "./DemoVideo";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
      setBusy(false);
    }
  }

  return (
    <div className="login-shell">
      <DemoVideo />
      <form className="login-card" onSubmit={submit}>
        <h1>Ticket Ledger</h1>
        <p>Sign in to manage today&apos;s lottery.</p>
        {error && <p className="login-error">{error}</p>}
        <div className="form-grid">
          <div className="form-field">
            <label>Email</label>
            <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required autoCapitalize="off" autoCorrect="off" />
          </div>
          <div className="form-field">
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
        </div>
        <button className="btn btn-primary btn-block" disabled={busy} type="submit">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
