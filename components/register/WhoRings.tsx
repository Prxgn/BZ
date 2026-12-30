"use client";

import { useEffect, useState } from "react";
import { EMP_PIN_MAX, EMP_PIN_MIN } from "@/lib/register/timeclock";

// Who is ringing: an employee signs in to the till with the PIN they
// clock in with, and the sales made there carry their name.
//
// The login stays the login — it says which store and which drawer. This
// only says which person, so a shared clerk login no longer makes every
// void "the clerk's".

const API = "/api/register/person";
interface PersonRow {
  id: string;
  name: string;
  hasPin: boolean;
}

export function WhoRings({ login, ringing, asked, onClose, onChanged }: { /** The login's own name: who the till is without a sign-in. */ login: string; ringing: { id: string; name: string } | null; /** The owner asks everybody to sign in before they ring. */ asked?: boolean; onClose: () => void; /** Somebody signed in or off. */ onChanged: (said: string) => void }) {
  const [people, setPeople] = useState<PersonRow[] | null>(null);
  const [person, setPerson] = useState<PersonRow | null>(null);
  const [pin, setPin] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stale = false;
    void (async () => {
      const res = await fetch(API).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (stale) return;
      if (!body) return setWhy("The list of employees could not be read. Check the connection.");
      setPeople(body.people);
    })();
    return () => {
      stale = true;
    };
  }, []);

  async function send(method: "POST" | "DELETE", body?: unknown) {
    setBusy(true);
    setWhy(null);
    const res = await fetch(API, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
    const got = res ? await res.json().catch(() => null) : null;
    setBusy(false);
    setPin("");
    if (!res?.ok || !got) {
      setWhy(got?.error ?? "The app could not be reached. Nothing changed.");
      return null;
    }
    return got as { ringing: { id: string; name: string } | null };
  }

  async function signIn() {
    if (!person || pin.length < EMP_PIN_MIN) return;
    const got = await send("POST", { cashierId: person.id, pin });
    if (got?.ringing) onChanged(`${got.ringing.name} is ringing now.`);
  }

  async function signOff() {
    const got = await send("DELETE");
    if (got) onChanged(`Signed off. Sales are under ${login || "the login"} again.`);
  }

  return (
    <div className="reg-modal" role="dialog" aria-label="Who is ringing" onClick={(e) => e.stopPropagation()}>
      <div className="reg-card reg-whocard">
        <h2>
          Who is ringing
          <button className="reg-link" onClick={onClose}>
            Close
          </button>
        </h2>
        {person ? (
          <>
            <p className="reg-fine">
              {person.name}, enter the PIN you clock in with.
            </p>
            <input
              className="reg-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={EMP_PIN_MAX}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") void signIn();
              }}
              placeholder="Your PIN"
              aria-label="Your PIN"
            />
            {why && <p className="reg-bad">{why}</p>}
            <div className="reg-cardacts">
              <button className="reg-key reg-go" disabled={busy || pin.length < EMP_PIN_MIN} onClick={() => void signIn()}>
                {busy ? "Checking…" : "Sign in"}
              </button>
              <button className="reg-key" onClick={() => (setPerson(null), setPin(""), setWhy(null))}>
                Somebody else
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="reg-fine">
              {ringing ? `${ringing.name} is signed in. ` : asked ? "The owner asks everybody to sign in before they ring. " : `Nobody is signed in, so sales are under ${login || "the login"}. `}
              Pick your name and sales, voids and refunds here carry it.
            </p>
            {why && <p className="reg-bad">{why}</p>}
            {!people ? (
              !why && <p className="reg-fine">Opening…</p>
            ) : people.length === 0 ? (
              <p className="reg-empty">No employees yet. The owner adds them under Clock, Employees.</p>
            ) : (
              <div className="reg-wholist">
                {people.map((p) => (
                  <button key={p.id} className={`reg-key${ringing?.id === p.id ? " on" : ""}`} disabled={!p.hasPin || busy} onClick={() => (setPerson(p), setWhy(null))}>
                    {p.name}
                    {!p.hasPin && <em>No PIN yet</em>}
                    {ringing?.id === p.id && <em>Ringing now</em>}
                  </button>
                ))}
              </div>
            )}
            {ringing && (
              <div className="reg-cardacts">
                <button className="reg-key reg-warn" disabled={busy} onClick={() => void signOff()}>
                  Sign {ringing.name} off
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
