"use client";

import { useState } from "react";
import { CrudPanel, useCollection } from "./common";
import { TAX_CLASSES } from "@/lib/tax/rates";
import { StorePanel } from "./StorePanel";
import { ScannerPanel } from "./ScannerPanel";
import { StaffPanel } from "./StaffPanel";
import { LayoutPanel } from "./LayoutPanel";
import { FuelSetupPanel } from "./FuelSetupPanel";

export function SetupModule({ onToast }: { onToast: (m: string) => void }) {
  const [tab, setTab] = useState("store");

  /* The counts beside each heading. A setup list is mostly a question of how
     many of a thing you have — 59 vendors is a different screen from none —
     and a number on the rail answers it without opening anything. Counted
     here rather than inside each panel so the rail is right before you have
     been anywhere. */
  const departments = useCollection("/api/setup/departments", onToast);
  const vendors = useCollection("/api/setup/vendors", onToast);
  const accounts = useCollection("/api/setup/accounts", onToast);
  const banks = useCollection("/api/setup/banks", onToast);
  const tanks = useCollection("/api/setup/tanks", onToast);

  const SECTIONS: { id: string; label: string; icon: string; count?: number }[] = [
    { id: "store", label: "Store", icon: "\u2302" },
    { id: "staff", label: "Staff", icon: "\u263A" },
    { id: "departments", label: "Departments", icon: "\u25A6", count: departments.rows.length },
    { id: "vendors", label: "Vendors", icon: "\u25A4", count: vendors.rows.length },
    { id: "accounts", label: "Accounts", icon: "\u25A7", count: accounts.rows.length },
    { id: "banks", label: "Banks", icon: "\u2616", count: banks.rows.length },
    { id: "fuel", label: "Fuel", icon: "\u26FD", count: tanks.rows.length },
    { id: "layout", label: "Layout", icon: "\u25EB" },
    { id: "scanner", label: "Scanner", icon: "\u2016" },
  ];

  return (
    <div className="setup-shell">
      <nav className="setup-rail" aria-label="Setup sections">
        {SECTIONS.map((s) => (
          <button key={s.id} className={tab === s.id ? "on" : ""} onClick={() => setTab(s.id)}>
            <span className="sr-icon" aria-hidden>{s.icon}</span>
            <span className="sr-label">{s.label}</span>
            {s.count !== undefined && s.count > 0 && <span className="sr-count">{s.count}</span>}
          </button>
        ))}
      </nav>

      <div className="setup-body">

      {tab === "store" && <StorePanel onToast={onToast} />}

      {tab === "staff" && <StaffPanel onToast={onToast} />}

      {tab === "layout" && <LayoutPanel onToast={onToast} />}

      {tab === "scanner" && <ScannerPanel onToast={onToast} />}

      {tab === "departments" && (
        <CrudPanel
          title="Departments"
          endpoint="/api/setup/departments"
          onToast={onToast}
          emptyText="No departments yet. These are the categories purchases and register sales get grouped into."
          defaults={{ taxable: true, active: true, sortOrder: 0, taxClass: "STANDARD", countsToDay: true, negative: false }}
          fields={[
            {
              key: "code",
              label: "Register no.",
              placeholder: "104",
              hint: "What the terminal report calls it. The close-out and Purchases list departments in this order, so a printout can be keyed straight down the page.",
            },
            { key: "name", label: "Name", placeholder: "Tobacco" },
            {
              key: "margin",
              label: "Margin",
              type: "number",
              hint: "Share of the SELLING price this keeps. Retail fills in from cost at this rate — 0.30 turns a $299.98 case into a $428.54 shelf price.",
            },
            {
              key: "taxClass",
              label: "Tax class",
              type: "select",
              options: TAX_CLASSES.map((c) => ({ value: c.value, label: c.label })),
              hint: "Grocery food is exempt or reduced in most states; fuel is never sales-taxed.",
            },
            {
              key: "countsToDay",
              label: "Counted on the close-out",
              type: "checkbox",
              hint: "Turn off for fuel and lottery. The register prints them as departments, but this app already counts them from the pump report and the Lottery screen — counted twice, every day reads over by the forecourt.",
            },
            {
              key: "negative",
              label: "Subtracts from sales",
              type: "checkbox",
              hint: "A paidout department: it comes off the day's sales rather than adding to them.",
            },
            { key: "sortOrder", label: "Sort order", type: "number" },
          ]}
          columns={[
            { key: "code", label: "No.", format: (r) => String(r.code || "\u2014") },
            { key: "name", label: "Name" },
            {
              key: "taxClass",
              label: "Tax class",
              format: (r) => TAX_CLASSES.find((c) => c.value === r.taxClass)?.label ?? "Standard",
            },
            {
              key: "countsToDay",
              label: "On the day",
              /* Both flags, not whichever one is checked first: a lottery
                 paidout is counted elsewhere AND subtracts, and saying only
                 the first hides the one somebody came to check. */
              format: (r) =>
                [r.countsToDay === false ? "Counted elsewhere" : "Counted here", r.negative ? "subtracts" : ""]
                  .filter(Boolean)
                  .join(" \u00B7 "),
            },
            { key: "sortOrder", label: "Order" },
          ]}
        />
      )}

      {tab === "fuel" && <FuelSetupPanel onToast={onToast} />}

      {tab === "vendors" && (
        <CrudPanel
          title="Vendors"
          endpoint="/api/setup/vendors"
          onToast={onToast}
          emptyText="No vendors yet. Add the suppliers you buy from so purchases can be filed against them."
          defaults={{ active: true }}
          fields={[
            { key: "name", label: "Name", placeholder: "Wholesale distributor" },
            { key: "accountNo", label: "Account #" },
            { key: "phone", label: "Phone" },
          ]}
          columns={[
            { key: "name", label: "Name" },
            { key: "accountNo", label: "Account #" },
            { key: "phone", label: "Phone" },
          ]}
        />
      )}

      {tab === "accounts" && (
        <CrudPanel
          title="Expense accounts"
          endpoint="/api/setup/accounts"
          onToast={onToast}
          emptyText="No expense accounts yet. These are the buckets daily expenses get filed under."
          defaults={{ active: true }}
          fields={[{ key: "name", label: "Name", placeholder: "Electricity" }]}
          columns={[{ key: "name", label: "Name" }]}
        />
      )}

      {tab === "banks" && (
        <CrudPanel
          title="Banks"
          endpoint="/api/setup/banks"
          onToast={onToast}
          emptyText="No bank accounts yet. Add one so deposits and card settlements can be reconciled against it."
          defaults={{ active: true }}
          fields={[
            { key: "name", label: "Name", placeholder: "Operating account" },
            { key: "lastFour", label: "Last four" },
          ]}
          columns={[
            { key: "name", label: "Name" },
            { key: "lastFour", label: "Last four" },
          ]}
        />
      )}
      </div>
    </div>
  );
}
