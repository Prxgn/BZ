"use client";

// What a clerk sees where an owner sees the books.
//
// Blurred rather than hidden: a clerk who can see that Reports exists knows to
// ask their manager for it, instead of assuming the app can't do it. The blur
// is decoration, not the control — the API refuses these paths outright, so
// nothing real is behind it to read.

const PREVIEWS: Record<string, { rows: [string, string][]; note: string }> = {
  report: {
    rows: [
      ["Total sales", "$00,000.00"],
      ["Gross profit", "$00,000.00"],
      ["Expenses", "$0,000.00"],
      ["Net profit", "$00,000.00"],
    ],
    note: "Sales, margin, and profit for any date range.",
  },
  monthly: {
    rows: [
      ["Month to date", "$00,000.00"],
      ["Days counted", "00"],
      ["Customers", "0,000"],
    ],
    note: "The month so far, day by day.",
  },
  tax: {
    rows: [
      ["Tax due", "$0,000.00"],
      ["Tax collected", "$0,000.00"],
      ["Variance", "$00.00"],
    ],
    note: "What's owed against what the registers took.",
  },
  pricebook: {
    rows: [
      ["Items", "0,000"],
      ["Average margin", "00.0%"],
      ["Below cost", "0"],
    ],
    note: "Cost, retail, and margin per item.",
  },
  invoices: {
    rows: [
      ["This month", "$00,000.00"],
      ["Cost changes", "00"],
      ["Unmatched items", "0"],
    ],
    note: "Vendor invoices and what they do to your margins.",
  },
};

const GENERIC = {
  rows: [
    ["—", "$0,000.00"],
    ["—", "$0,000.00"],
    ["—", "$000.00"],
  ] as [string, string][],
  note: "Back-office reporting for the store.",
};

export function LockedModule({ moduleId, label }: { moduleId: string; label: string }) {
  const preview = PREVIEWS[moduleId] ?? GENERIC;

  return (
    <div className="locked-wrap">
      <div className="locked-preview" aria-hidden="true">
        <div className="tiles">
          {preview.rows.map(([k, v], i) => (
            <div key={k + i} className={`tile${i === 0 ? " hero" : ""}`}>
              <div className="lbl">{k}</div>
              <div className="val">{v}</div>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="card-head">
            <h3>{label}</h3>
          </div>
          <div className="card-body tight">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {[0, 1, 2, 3, 4].map((i) => (
                  <tr key={i}>
                    <td>00-00</td>
                    <td>$0,000.00</td>
                    <td>$0,000.00</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="locked-overlay">
        <div className="locked-card">
          <div className="locked-icon">&#128274;</div>
          <h3>{label} is manager-only</h3>
          <p>{preview.note}</p>
          <p className="locked-sub">
            Your account is set up for lottery. Ask your manager if you need this.
          </p>
        </div>
      </div>
    </div>
  );
}
