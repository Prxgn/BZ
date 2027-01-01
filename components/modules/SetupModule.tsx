"use client";

import { useEffect, useState } from "react";
import { routeParam, writeRoute } from "@/lib/hashRoute";
import { CrudPanel, useCollection } from "./common";
import { DepartmentsPanel } from "./DepartmentsPanel";
import { StorePanel } from "./StorePanel";
import { ScannerPanel } from "./ScannerPanel";
import { StaffPanel } from "./StaffPanel";
import { LayoutPanel } from "./LayoutPanel";
import { AppearancePanel } from "./AppearancePanel";
import { FuelSetupPanel } from "./FuelSetupPanel";

export function SetupModule({ onToast, start }: { onToast: (m: string) => void; start?: string }) {
  /* Daily sends people straight to Departments; otherwise wherever the
     address bar says they were, so a reload keeps the tab; otherwise Store. */
  const [tab, setTab] = useState(() => start ?? routeParam("tab") ?? "store");
  useEffect(() => {
    writeRoute("setup", { tab });
  }, [tab]);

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
    { id: "appearance", label: "Appearance", icon: "\u25D0" },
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

      {tab === "appearance" && <AppearancePanel />}

      {tab === "scanner" && <ScannerPanel onToast={onToast} />}

      {/* The whole of what the Daily close-out is made of, and the only
          place it is changed. Daily used to carry an editing mode of its
          own for half of this. */}
      {tab === "departments" && <DepartmentsPanel onToast={onToast} onChanged={departments.reload} />}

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
