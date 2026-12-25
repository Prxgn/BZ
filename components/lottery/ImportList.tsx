"use client";

import { useState } from "react";
import { fmtDate, lottoMoney, tierClass } from "@/lib/lottery/logic";
import type { ImportPreview } from "@/lib/lottery/client";
import { useLottery } from "./context";
import { Overlay } from "./primitives";

/**
 * Paste a list — bringing a safe over from another app.
 *
 * Three things on one screen, in the order they are done: paste what was
 * copied, say which day it was the safe on, and check it. Checking writes
 * nothing. It answers with how many books and how many dollars, which are
 * the two figures the old app shows at the bottom of its own safe — so the
 * owner is comparing two numbers, not reading down a hundred rows.
 *
 * Only then does the button that adds them appear, and it says the count
 * and the total it is about to add. If the list is changed after checking,
 * the check is thrown away: a total read against one list must not be the
 * one that is added from another.
 */
export function ImportListModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { selectedDate, actions, showToast } = useLottery();
  const [text, setText] = useState("");
  const [date, setDate] = useState(selectedDate);
  const [plan, setPlan] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const close = () => {
    setText("");
    setPlan(null);
    setDate(selectedDate);
    onClose();
  };

  // One line per price, dearest first — the same bands the safe itself is
  // read in, and short enough to check at a glance.
  const bands = plan
    ? [...new Set(plan.ready.map((b) => b.price))]
        .sort((a, b) => b - a)
        .map((price) => {
          const of = plan.ready.filter((b) => b.price === price);
          return { price, count: of.length, value: of.reduce((s, b) => s + b.totalValue, 0) };
        })
    : [];

  return (
    <Overlay open onClose={close} title="Paste a list into the Safe">
      <p className="wb-lead">
        For bringing a safe over from another app. Copy the safe list from the old screen, paste it here, and every book
        in it is added to the Safe at once.
      </p>
      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="imp-text">The list</label>
          <textarea
            id="imp-text"
            className="imp-text"
            rows={6}
            placeholder={"1539-0849643\n $20 $600\n1539-0862154\n $20 $600"}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPlan(null);
            }}
          />
        </div>
        <div className="form-field">
          <label htmlFor="imp-date">In the safe on</label>
          <input
            id="imp-date"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setPlan(null);
            }}
          />
        </div>
      </div>

      {!plan && (
        <button
          className="btn btn-gold btn-block"
          disabled={busy || !text.trim() || !date}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await actions.previewImport(text, date);
              if (res) setPlan(res);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Reading…" : "Check the list"}
        </button>
      )}

      {plan && (
        <>
          <div className="imp-sum">
            <span>
              <b>{plan.ready.length}</b> {plan.ready.length === 1 ? "book" : "books"} to add
            </span>
            <span className="imp-total">{lottoMoney(plan.total)}</span>
          </div>
          <ul className="imp-bands">
            {bands.map((b) => (
              <li key={b.price}>
                <span className={`flag ${tierClass(b.price)}`}>${b.price}</span>
                <span>
                  {b.count} {b.count === 1 ? "book" : "books"}
                </span>
                <span className="imp-val">{lottoMoney(b.value)}</span>
              </li>
            ))}
          </ul>
          {plan.skipped.length > 0 && (
            <details className="imp-skipped" open={plan.ready.length === 0}>
              <summary>
                {plan.skipped.length} left out — see why
              </summary>
              <ul>
                {plan.skipped.map((s) => (
                  <li key={`${s.line}-${s.bookNumber}`}>
                    <b>{s.bookNumber || `line ${s.line}`}</b> — {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <button
            className="btn btn-gold btn-block"
            disabled={busy || plan.ready.length === 0}
            onClick={async () => {
              setBusy(true);
              try {
                const added = await actions.importSafeList(text, date);
                if (!added) return;
                showToast(`${added.count} books added to the Safe — ${lottoMoney(added.total)}`);
                close();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy
              ? "Adding…"
              : `Add ${plan.ready.length} ${plan.ready.length === 1 ? "book" : "books"} to the Safe — ${lottoMoney(plan.total)}`}
          </button>
          <p className="footer-note">
            They are added as received on {fmtDate(plan.date)}, all in the Safe and not activated. Check the count and the
            total against the old app before adding.
          </p>
        </>
      )}
    </Overlay>
  );
}
