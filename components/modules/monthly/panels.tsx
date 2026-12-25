"use client";

import { money } from "../common";
import { DayBars, GraphPanel } from "../charts";
import { TAX_CLASSES } from "@/lib/tax/rates";

export interface MoneyDay {
  date: string;
  sales: number;
  salesTax: number;
  otherIncome: number;
  lottery: number;
  /** False at a store that keeps its lottery money in a drawer of its own:
      the figure is shown, and is no part of the day's over and short. */
  lotteryCounted?: boolean;
  fuel: number;
  accountedFor: number;
  paidOut: number;
  gap: number;
  safe: number;
  change: number;
  drawerOpen: number;
  drawerClose: number;
  checksIn: number;
  checksBanked: number;
  checkCommission: number;
  checkRemaining: number;
  customerCount: number;
}

export interface SheetLineTotal {
  id: string;
  name: string;
  section: string;
  taxClass: string;
  amount: number;
}

export interface Summary {
  totals: Record<string, number> & { basis: { hasPurchaseBasis: boolean; hasFuelBasis: boolean } };
  daily: { date: string; insideSales: number; fuelSales: number; expenses: number; purchaseCost: number }[];
  departments: { name: string; cost: number; retail: number; sales: number }[];
  expensesByAccount: { name: string; amount: number }[];
  sheetLines: SheetLineTotal[];
  money: MoneyDay[];
  vendors: { name: string; cost: number; retail: number; invoices: number }[];
}

const dayLabel = (iso: string) => iso.slice(8);

/* ---------------------------------------------------------
   Money — what came in, where it ended up, what is being held.
--------------------------------------------------------- */
export function MoneyPanel({ d }: { d: Summary }) {
  const rows = d.money;
  if (rows.length === 0) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700, marginBottom: 6 }}>No close-outs in this range</p>
        <p>Fill in a day under Daily → Close out and it appears here.</p>
      </div>
    );
  }

  const t = (pick: (r: MoneyDay) => number) => rows.reduce((s, r) => s + pick(r), 0);
  // Days out by more than a cent. Rounding is not a discrepancy; anything
  // else is a day somebody should look at again.
  const off = rows.filter((r) => Math.abs(r.gap) >= 0.005);
  const last = rows[rows.length - 1];
  // What came into the drawer the close-out reconciles. At a store with a
  // lottery drawer of its own that leaves the lottery out, or "came in" less
  // "accounted for" would not be the over and short shown beside them.
  const ownDrawer = rows.some((r) => r.lotteryCounted === false);
  const tookIn = (r: MoneyDay) => r.sales + r.salesTax + r.otherIncome + (r.lotteryCounted === false ? 0 : r.lottery) + r.fuel;

  return (
    <>
      <div className="tiles">
        <Tile label="Came in" value={money(t(tookIn))} hero sub={ownDrawer ? `${rows.length} days closed · lottery in its own drawer` : `${rows.length} days closed`} />
        <Tile label="Accounted for" value={money(t((r) => r.accountedFor))} />
        <Tile label="Paid out" value={money(t((r) => r.paidOut))} />
        <Tile
          label={off.length ? `${off.length} day${off.length === 1 ? "" : "s"} out` : "Every day balanced"}
          value={off.length ? money(t((r) => r.gap)) : money(0)}
          sub={off.length ? "net of over and short" : "nothing to chase"}
        />
        <Tile label="Check drawer" value={money(last.checkRemaining)} sub="as it stands" />
      </div>

      {rows.length > 1 && (
        <GraphPanel title="What came in, by day" storageKey="monthly-money" summary={`${money(t((r) => r.sales + r.salesTax + r.otherIncome + r.lottery + r.fuel))} over ${rows.length} days`}>
          <DayBars
            labels={rows.map((r) => dayLabel(r.date))}
            series={[
              { label: "Sales", values: rows.map((r) => r.sales), colour: "var(--chart-1)" },
              { label: "Lottery", values: rows.map((r) => r.lottery), colour: "var(--chart-2)" },
              { label: "Fuel", values: rows.map((r) => r.fuel), colour: "var(--chart-3)" },
              { label: "Tax and other", values: rows.map((r) => r.otherIncome + r.salesTax), colour: "var(--chart-4)" },
            ]}
            format={money}
          />
        </GraphPanel>
      )}

      <div className="card">
        <div className="card-head">
          <h3>Day by day</h3>
          <span className="row-value">{money(t((r) => r.accountedFor))}</span>
        </div>
        <div className="card-body tight">
          <div className="table-scroll">
            <table className="data-table grid-table">
              <thead>
                <tr className="group-row">
                  <th />
                  <th colSpan={5}>Came in</th>
                  <th colSpan={3}>Where it went</th>
                  <th colSpan={3}>Held</th>
                </tr>
                <tr>
                  <th>Date</th>
                  <th>Sales</th>
                  <th>Sales tax</th>
                  <th title={ownDrawer ? "Kept in its own drawer — not part of Over / short" : undefined}>
                    Lottery{ownDrawer ? " (own drawer)" : ""}
                  </th>
                  <th>Fuel</th>
                  <th>Other</th>
                  <th>Accounted</th>
                  <th>Paid out</th>
                  <th>Over / short</th>
                  <th>Safe</th>
                  <th>Change</th>
                  <th>Checks</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.date}>
                    <td>{dayLabel(r.date)}</td>
                    <td>{cell(r.sales)}</td>
                    <td>{cell(r.salesTax)}</td>
                    <td>{cell(r.lottery)}</td>
                    <td>{cell(r.fuel)}</td>
                    <td>{cell(r.otherIncome)}</td>
                    <td>{cell(r.accountedFor)}</td>
                    <td>{cell(r.paidOut)}</td>
                    <td className={Math.abs(r.gap) >= 0.005 ? "warn" : ""}>{Math.abs(r.gap) >= 0.005 ? money(r.gap) : "—"}</td>
                    <td>{cell(r.safe)}</td>
                    <td>{cell(r.change)}</td>
                    <td>{cell(r.checkRemaining)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{money(t((r) => r.sales))}</td>
                  <td>{money(t((r) => r.salesTax))}</td>
                  <td>{money(t((r) => r.lottery))}</td>
                  <td>{money(t((r) => r.fuel))}</td>
                  <td>{money(t((r) => r.otherIncome))}</td>
                  <td>{money(t((r) => r.accountedFor))}</td>
                  <td>{money(t((r) => r.paidOut))}</td>
                  <td>{money(t((r) => r.gap))}</td>
                  <td colSpan={3} />
                </tr>
                {/* What a day looks like, which is the figure a manager
                    actually carries around — a month total tells you the
                    month, an average tells you whether today was a good
                    one. Held-money columns are a balance, not a takings,
                    so averaging them would be meaningless. */}
                <tr className="avg">
                  <td>Average</td>
                  <td>{money(t((r) => r.sales) / rows.length)}</td>
                  <td>{money(t((r) => r.salesTax) / rows.length)}</td>
                  <td>{money(t((r) => r.lottery) / rows.length)}</td>
                  <td>{money(t((r) => r.fuel) / rows.length)}</td>
                  <td>{money(t((r) => r.otherIncome) / rows.length)}</td>
                  <td>{money(t((r) => r.accountedFor) / rows.length)}</td>
                  <td>{money(t((r) => r.paidOut) / rows.length)}</td>
                  <td colSpan={4} />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="helper-inline">
            Safe, change and the check drawer are what the store was holding on that day, not what the day took — they
            are counted beside the reconciliation rather than inside it. Over and short is the close-out&apos;s own
            figure, lottery and sales tax included.
          </p>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------
   Dept — what sold, split the way this store splits it.
--------------------------------------------------------- */
export function DeptPanel({ d }: { d: Summary }) {
  const sales = d.sheetLines.filter((l) => l.section === "SALES" && l.amount !== 0);
  const total = sales.reduce((t, l) => t + l.amount, 0);

  if (sales.length === 0 && d.departments.length === 0) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700, marginBottom: 6 }}>Nothing to split yet</p>
        <p>Close out a day under Daily, or record purchases against a department, and the breakdown appears here.</p>
      </div>
    );
  }

  return (
    <>
      {sales.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h3>Sales by line</h3>
            <span className="row-value">{money(total)}</span>
          </div>
          <div className="card-body tight">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>Tax class</th>
                    <th>Sales</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((l) => (
                    <tr key={l.id}>
                      <td>{l.name}</td>
                      <td>{TAX_CLASSES.find((c) => c.value === l.taxClass)?.label ?? l.taxClass}</td>
                      <td>{money(l.amount)}</td>
                      <td>
                        <Share pct={total > 0 ? (l.amount / total) * 100 : 0} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td />
                    <td>{money(total)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="helper-inline">
              These are the lines this store named on its own close-out sheet. For a shop with no register feed they
              are its departments, and they are what the tax base is split on.
            </p>
          </div>
        </div>
      )}

      {d.departments.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h3>Departments, bought against sold</h3>
          </div>
          <div className="card-body tight">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Cost</th>
                    <th>Retail</th>
                    <th>Rang up</th>
                    <th>Margin on cost</th>
                  </tr>
                </thead>
                <tbody>
                  {d.departments.map((x) => (
                    <tr key={x.name}>
                      <td>{x.name}</td>
                      <td>{money(x.cost)}</td>
                      <td>{money(x.retail)}</td>
                      <td>{x.sales ? money(x.sales) : "—"}</td>
                      <td>{x.retail > 0 ? (((x.retail - x.cost) / x.retail) * 100).toFixed(1) + "%" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   Accounting — what was bought, what was spent, what is left.
--------------------------------------------------------- */
export function AccountingPanel({ d }: { d: Summary }) {
  const t = d.totals;
  const expenses = d.expensesByAccount;
  const vendors = d.vendors;
  const knowable = !(t.insideSales > 0 && !t.basis.hasPurchaseBasis) && !(t.fuelSales > 0 && !t.basis.hasFuelBasis);
  const dash = "—";

  if (expenses.length === 0 && vendors.length === 0 && t.totalSales === 0) {
    return (
      <div className="empty-state">
        <p style={{ fontWeight: 700, marginBottom: 6 }}>Nothing posted in this range</p>
        <p>Record purchases and expenses under Daily and they add up here.</p>
      </div>
    );
  }

  return (
    <>
      <div className="tiles">
        <Tile label="Bought" value={money(t.purchaseCost)} hero sub={`${vendors.length} vendor${vendors.length === 1 ? "" : "s"}`} />
        <Tile label="Spent" value={money(t.expenses)} sub={`${expenses.length} account${expenses.length === 1 ? "" : "s"}`} />
        <Tile label="Gross profit" value={knowable ? money(t.grossProfit) : dash} sub={knowable ? undefined : "no cost basis yet"} />
        <Tile label="Net profit" value={knowable ? money(t.netProfit) : dash} />
      </div>

      <div className="pos-grid">
        {vendors.length > 0 && (
          <div className="card">
            <div className="card-head">
              <h3>Bought from</h3>
              <span className="row-value">{money(t.purchaseCost)}</span>
            </div>
            <div className="card-body tight">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Vendor</th>
                      <th>Invoices</th>
                      <th>Cost</th>
                      <th>Retail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendors.map((v) => (
                      <tr key={v.name}>
                        <td>{v.name}</td>
                        <td>{v.invoices}</td>
                        <td>{money(v.cost)}</td>
                        <td>{v.retail ? money(v.retail) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {expenses.length > 0 && (
          <div className="card">
            <div className="card-head">
              <h3>Spent on</h3>
              <span className="row-value">{money(t.expenses)}</span>
            </div>
            <div className="card-body tight">
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Amount</th>
                      <th>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.name}>
                        <td>{e.name}</td>
                        <td>{money(e.amount)}</td>
                        <td>
                          <Share pct={t.expenses > 0 ? (e.amount / t.expenses) * 100 : 0} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {!knowable && (
        <div className="findings">
          <div className="finding finding-warning">
            <div className="finding-title">Profit can&apos;t be worked out for this range</div>
            <div className="finding-detail">
              There are sales with no cost behind them, so gross and net are shown as a dash rather than as a figure.
              Sales with no cost are not profit.
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------
   Shared bits.
--------------------------------------------------------- */

// A share, as a bar rather than a second number to compare by eye. The width
// is the figure; the percentage beside it is for anyone who wants it exact.
function Share({ pct }: { pct: number }) {
  return (
    <span className="share">
      <span className="share-track">
        <span className="share-fill" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </span>
      <span className="share-pct">{pct.toFixed(1)}%</span>
    </span>
  );
}

function cell(n: number): string {
  return n ? money(n) : "—";
}

function Tile({ label, value, sub, hero }: { label: string; value: string; sub?: string; hero?: boolean }) {
  return (
    <div className={`tile${hero ? " hero" : ""}`}>
      <span className="lbl">{label}</span>
      <span className="val">{value}</span>
      {sub && <span className="sub">{sub}</span>}
    </div>
  );
}
