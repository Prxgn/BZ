"use client";

import { useCallback, useEffect, useState } from "react";
import { useScannerCapture, type ScanAttempt, MAX_GAP_MS, MIN_SCAN_LENGTH } from "../lottery/useScannerCapture";
import { parseTicketBarcode } from "@/lib/lottery/scan/parse";
import { effectiveProfile, type CalibratedProfile } from "@/lib/lottery/scan/profiles";
import type { LotteryStateCode } from "@/lib/lottery/types";

// "The scanner doesn't work" is unanswerable without knowing what the scanner
// actually sent. This shows the raw capture, the timing, and how it parsed —
// so a wrong suffix, a disabled symbology, or a mis-set state profile each
// look different instead of all looking like nothing happening.

export function ScannerPanel({ onToast }: { onToast?: (m: string) => void }) {
  const [state, setState] = useState<LotteryStateCode>("OTHER");
  const [attempts, setAttempts] = useState<ScanAttempt[]>([]);
  const [cal, setCal] = useState<CalibratedProfile | null>(null);
  const [game, setGame] = useState("");
  const [pack, setPack] = useState("");
  const [ticket, setTicket] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/store")
      .then((r) => r.json())
      .then((d) => setState((d.lotteryState as LotteryStateCode) ?? "OTHER"))
      .catch(() => {});
    fetch("/api/lottery/scan-profile")
      .then((r) => r.json())
      .then(setCal)
      .catch(() => {});
  }, []);

  const record = useCallback((a: ScanAttempt) => {
    setAttempts((prev) => [a, ...prev].slice(0, 10));
  }, []);

  // Accepted scans are already reported through onAttempt, so this is a no-op.
  useScannerCapture(() => {}, true, record);

  const profile = effectiveProfile(state, cal);
  const latest = attempts[0];
  const parsed = latest?.accepted ? parseTicketBarcode(latest.buffer, state, cal) : null;

  async function calibrate() {
    if (!latest?.accepted) return;
    setBusy(true);
    const res = await fetch("/api/lottery/scan-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ digits: latest.buffer, game, pack, ticket }),
    });
    setBusy(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast?.(d.error || "Couldn't save that layout");
      return;
    }
    setCal(d);
    setGame("");
    setPack("");
    setTicket("");
    onToast?.("Ticket layout saved");
  }

  async function clearCalibration() {
    setBusy(true);
    const res = await fetch("/api/lottery/scan-profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: true }),
    });
    setBusy(false);
    if (res.ok) {
      setCal(await res.json());
      onToast?.("Back to the default layout");
    }
  }

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>Scanner test</h3>
          <span className="count-pill">{attempts.length}</span>
        </div>
        <div className="card-body">
          <p className="helper-inline">
            Click anywhere on this page, then scan a ticket. Every read shows up below — including ones the app
            rejected, and why.
          </p>

          {!latest ? (
            <div className="empty-state">Waiting for a scan…</div>
          ) : (
            <>
              <div className="field-row readonly">
                <label>Last read</label>
                <input readOnly value={latest.buffer} />
              </div>
              <div className="field-row readonly">
                <label>Characters</label>
                <input readOnly value={String(latest.buffer.length)} />
              </div>
              <div className="field-row readonly">
                <label>Speed</label>
                <input
                  readOnly
                  value={latest.avgGap === Infinity ? "—" : `${latest.avgGap.toFixed(1)} ms between keystrokes`}
                />
              </div>
              <div className="field-row readonly">
                <label>Suffix sent</label>
                <input readOnly value={latest.terminator === "idle" ? "none (detected by pause)" : latest.terminator} />
              </div>

              <div className="findings">
                <div className={`finding finding-${latest.accepted ? "info" : "critical"}`}>
                  <div className="finding-title">
                    {latest.accepted ? "Recognised as a scan" : "Not recognised as a scan"}
                  </div>
                  <div className="finding-detail">
                    {latest.accepted
                      ? `${latest.buffer.length} digits at ${latest.avgGap.toFixed(0)}ms apart. Your scanner is working with the app.`
                      : latest.reason}
                  </div>
                  {!latest.accepted && <div className="finding-action">{fixFor(latest)}</div>}
                </div>
              </div>

              {latest.accepted && (
                <div className="findings">
                  {parsed ? (
                    <div className={`finding finding-${profile.confirmed ? "info" : "warning"}`}>
                      <div className="finding-title">
                        Game {parsed.gameNumber} · Pack {parsed.packNumber} · Ticket {parsed.ticketNumber}
                      </div>
                      <div className="finding-detail">
                        Read using the {parsed.stateLabel} layout ({profile.gameDigits}+{profile.packDigits}+
                        {profile.ticketDigits} digits).
                        {profile.confirmed
                          ? ""
                          : " This split hasn't been confirmed against a real ticket from your state yet."}
                      </div>
                      {!profile.confirmed && (
                        <div className="finding-action">
                          Compare these three numbers against what&apos;s printed on the ticket. If they don&apos;t
                          line up, the layout needs adjusting.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="finding finding-warning">
                      <div className="finding-title">Scanned fine, but not a {profile.label} ticket layout</div>
                      <div className="finding-detail">
                        Got {latest.buffer.length} digits; the {profile.label} profile expects {profile.totalDigits}.
                        The scan itself worked — this is the ticket format, not the hardware.
                      </div>
                      <div className="finding-action">
                        Check the lottery state under the Store tab, or tell me the digit count and what&apos;s printed
                        on the ticket and the layout can be corrected.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Ticket layout</h3>
          <span className="row-value">
            {profile.gameDigits}+{profile.packDigits}+{profile.ticketDigits}
          </span>
        </div>
        <div className="card-body">
          {profile.confirmed ? (
            <div className="findings">
              <div className="finding finding-info">
                <div className="finding-title">
                  {cal?.scanTotalDigits ? "Calibrated from your own ticket" : `Using the confirmed ${profile.label} layout`}
                </div>
                <div className="finding-detail">
                  {profile.totalDigits} digits: {profile.gameDigits} game, {profile.packDigits} pack,{" "}
                  {profile.ticketDigits} ticket.
                </div>
              </div>
            </div>
          ) : (
            <div className="findings">
              <div className="finding finding-warning">
                <div className="finding-title">The {profile.label} layout is a best guess</div>
                <div className="finding-detail">
                  No state lottery publishes how its retailer barcode is split into game, pack, and ticket numbers — so
                  this starts from the common {profile.totalDigits}-digit shape. Teach it the real one below and it
                  stops guessing.
                </div>
              </div>
            </div>
          )}

          <p className="helper-inline">
            Scan a ticket, then type the three numbers <strong>exactly as printed on it</strong>, digits only. The
            layout is worked out from how they line up against the barcode.
          </p>

          <div className="field-grid">
            <div className="form-field">
              <label>Game #</label>
              <input value={game} disabled={busy} placeholder="e.g. 1234" onChange={(e) => setGame(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="form-field">
              <label>Pack #</label>
              <input value={pack} disabled={busy} placeholder="e.g. 567890" onChange={(e) => setPack(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="form-field">
              <label>Ticket #</label>
              <input value={ticket} disabled={busy} placeholder="e.g. 042" onChange={(e) => setTicket(e.target.value.replace(/\D/g, ""))} />
            </div>
          </div>

          {latest?.accepted && game && pack && ticket && (
            <p className="helper-inline">
              Checking against the last read <strong>{latest.buffer}</strong> ({latest.buffer.length} digits); you
              entered {game.length}+{pack.length}+{ticket.length} = {game.length + pack.length + ticket.length}.
            </p>
          )}

          <div className="toolbar-actions" style={{ marginTop: 10 }}>
            <button
              className="btn btn-primary btn-sm"
              disabled={busy || !latest?.accepted || !game || !pack || !ticket}
              onClick={calibrate}
            >
              Save this layout
            </button>
            {cal?.scanTotalDigits ? (
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={clearCalibration}>
                Reset to default
              </button>
            ) : null}
          </div>
          {!latest?.accepted && <p className="helper-inline">Scan a ticket first — there&apos;s nothing to match against yet.</p>}
        </div>
      </div>

      {attempts.length > 1 && (
        <div className="card">
          <div className="card-head">
            <h3>Recent reads</h3>
          </div>
          <div className="card-body tight">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Read</th>
                    <th>Chars</th>
                    <th>Speed</th>
                    <th>Suffix</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {attempts.map((a, i) => (
                    <tr key={i}>
                      <td>{a.buffer.slice(0, 24)}</td>
                      <td>{a.buffer.length}</td>
                      <td>{a.avgGap === Infinity ? "—" : `${a.avgGap.toFixed(0)}ms`}</td>
                      <td>{a.terminator}</td>
                      <td>{a.accepted ? "ok" : <span className="badge-80">rejected</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h3>What the app needs</h3>
        </div>
        <div className="card-body tight">
          <ul className="row-list">
            <li className="row-item">
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">USB HID keyboard mode</span>
                </span>
                <span className="row-value">default</span>
              </div>
              <div className="helper-inline">
                The scanner types into the page like a keyboard. This is the default on wired USB models — no driver,
                no pairing.
              </div>
            </li>
            <li className="row-item">
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">Enter or Tab suffix</span>
                </span>
                <span className="row-value">either</span>
              </div>
              <div className="helper-inline">
                Both work, and so does no suffix at all — a pause is treated as the end of the read.
              </div>
            </li>
            <li className="row-item">
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">Ticket symbology enabled</span>
                </span>
                <span className="row-value">check</span>
              </div>
              <div className="helper-inline">
                Lottery packs commonly use Interleaved 2 of 5, which many scanners ship with <em>disabled</em> because
                it isn&apos;t self-checking. If the beam reads store products but never a ticket, this is why — enable
                I 2 of 5 with the scanner&apos;s manual barcodes.
              </div>
            </li>
            <li className="row-item">
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">Inter-character delay</span>
                </span>
                <span className="row-value">under {MAX_GAP_MS}ms</span>
              </div>
              <div className="helper-inline">
                Speed is what separates a scan from typing. Default is a few milliseconds; only a deliberately raised
                delay causes trouble. Minimum {MIN_SCAN_LENGTH} digits.
              </div>
            </li>
            <li className="row-item">
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">No prefix / AIM identifier</span>
                </span>
                <span className="row-value">off</span>
              </div>
              <div className="helper-inline">
                A prepended symbology letter makes the read non-numeric and it gets rejected. Turn off &ldquo;transmit
                AIM ID&rdquo; or any prefix setting.
              </div>
            </li>
          </ul>
        </div>
      </div>
    </>
  );
}

function fixFor(a: ScanAttempt): string {
  if (!/^[0-9]+$/.test(a.buffer)) {
    return "Turn off any prefix or AIM identifier in the scanner's settings so it sends digits only.";
  }
  if (a.avgGap > MAX_GAP_MS) return "Lower the scanner's inter-character delay to its minimum.";
  return `Scan a full ticket barcode — this read was only ${a.buffer.length} characters.`;
}
