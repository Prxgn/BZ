"use client";

import { useCallback, useEffect, useState } from "react";
import { createAutosaver } from "@/lib/autosave";
import { sendSetting } from "@/lib/sendSetting";
import { useFlushOnLeave } from "@/lib/useFlushOnLeave";
import { CrudPanel } from "./common";
import { FUEL_GRADES, TANK_GRADES, gradeName, midBlendPercents } from "@/lib/modules/fuel";

/**
 * What this forecourt is made of: the tanks, and the mid-grade recipe.
 *
 * Mid grade is the reason this screen exists. It is not a product anybody
 * buys — there is no mid tank and no mid delivery — it is regular and
 * premium mixed at the pump, so every gallon of it drains two tanks and
 * costs what those two cost. Which two-thirds depends on the octanes a
 * store posts and on the jobber's recipe: 87/89/93 blends a third premium,
 * and a real Florida station runs 65/35. That was a constant in the code,
 * which is the right answer for exactly one store.
 */
export function FuelSetupPanel({ onToast }: { onToast: (m: string) => void }) {
  const [share, setShare] = useState<number | null>(null);
  const [draft, setDraft] = useState("");

  const load = useCallback(
    (signal?: AbortSignal) =>
      fetch("/api/store", { signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((s: { midPremiumShare?: number } | null) => {
          if (!s) return;
          const pct = midBlendPercents(s.midPremiumShare ?? 0).premium;
          setShare(pct);
          setDraft(String(pct));
        }),
    []
  );

  useEffect(() => {
    const ac = new AbortController();
    load(ac.signal).catch(() => {
      /* aborted, or offline — the panel keeps what it had */
    });
    return () => ac.abort();
  }, [load]);

  const premium = Number(draft);
  const valid = Number.isFinite(premium) && premium > 0 && premium < 100;
  const regular = valid ? Math.round((100 - premium) * 10) / 10 : null;

  const [saver] = useState(() => createAutosaver<number>({ send: ([[, pct]]) => sendSetting({ midPremiumShare: pct / 100 }, onToast) }));
  useFlushOnLeave([saver]);

  // On leaving the box, not while it is typed: 65 goes through 6 on the way,
  // and a six percent blend is a real price on every gallon until it is 65.
  function save() {
    if (!valid || share === null || Math.abs(premium - share) <= 0.001) return;
    setShare(premium);
    saver.set("blend", premium);
    void saver.flush().then(() => {
      if (saver.state().status === "saved") onToast("Mid-grade blend saved");
    });
  }

  return (
    <>
      <CrudPanel
        title="Tanks"
        endpoint="/api/setup/tanks"
        onToast={onToast}
        emptyText="No tanks yet. Add one per tank in the ground — the grade it holds and how much it takes."
        defaults={{ active: true, grade: "REG", capacity: 0 }}
        required={["tankNumber", "grade"]}
        fields={[
          { key: "tankNumber", label: "Tank #", type: "number" },
          {
            key: "grade",
            label: "Grade",
            type: "select",
            // Mid grade is deliberately absent: there is no mid tank. It is
            // mixed at the pump out of the two below.
            options: TANK_GRADES.map(([g]) => ({ value: g, label: `${g} — ${gradeName(g)}` })),
            hint: "Mid grade is not here because no store has a mid tank — it is blended at the pump.",
          },
          {
            key: "capacity",
            label: "Capacity",
            type: "number",
            hint: "Gallons when full. The Begin figure on the fuel day is read against this.",
          },
        ]}
        columns={[
          { key: "tankNumber", label: "#" },
          { key: "grade", label: "Grade", format: (r) => gradeName(String(r.grade)) },
          { key: "capacity", label: "Gallons", format: (r) => Number(r.capacity || 0).toLocaleString() },
        ]}
      />

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h3>Mid grade</h3>
          <span className="row-value">
            {valid && regular !== null ? `${regular}% / ${premium}%` : "—"}
          </span>
        </div>
        <div className="card-body">
          <p className="blend-note">
            There is no mid-grade tank. Every gallon sold as mid is drawn from the regular and premium tanks and
            costs what those two cost, so the split below is what decides the margin on it.
          </p>

          <div className="blend-rows">
            {/* Regular is shown, not typed. Two boxes that have to add to a
                hundred is two ways to be wrong about one number. */}
            <div className="blend-row">
              <span className="blend-k">{FUEL_GRADES.find(([g]) => g === "REG")?.[1] ?? "Regular"}</span>
              {/* Same geometry as the row below, so the two percentages
                  read as one column: digits under digits, % under %. */}
              <span className="blend-in">
                <span className="blend-v">{regular !== null ? regular : "—"}</span>
                <span className="blend-pc">%</span>
              </span>
            </div>
            <div className="blend-row">
              <span className="blend-k">{FUEL_GRADES.find(([g]) => g === "PRE")?.[1] ?? "Premium"}</span>
              <span className="blend-in">
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="99.9"
                  inputMode="decimal"
                  className="no-spin"
                  aria-label="Premium share of a mid-grade gallon"
                  value={draft}
                  data-autosave=""
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={save}
                  onKeyDown={(e) => e.key === "Enter" && save()}
                />
                <span className="blend-pc">%</span>
              </span>
            </div>
          </div>

          {!valid && draft !== "" && (
            <p className="blend-bad">
              Not saved. Neither 0 nor 100 is a blend — at those it is just regular, or just premium.
            </p>
          )}

          <p className="footer-note">
            Octane blends straight, so a store posting 87, 89 and 93 mixes a third premium. A store posting other
            numbers, or following its jobber&apos;s recipe, mixes something else — one Florida forecourt runs 65 / 35.
          </p>
        </div>
      </div>
    </>
  );
}
