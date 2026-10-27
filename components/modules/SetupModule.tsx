"use client";

import { useState } from "react";
import { CrudPanel } from "./common";
import { TAX_CLASSES } from "@/lib/tax/rates";
import { StorePanel } from "./StorePanel";
import { ScannerPanel } from "./ScannerPanel";
import { StaffPanel } from "./StaffPanel";
import { LayoutPanel } from "./LayoutPanel";

export function SetupModule({ onToast }: { onToast: (m: string) => void }) {
  const [tab, setTab] = useState("store");

  return (
    <>
      <div className="pill-tabs">
        {[
          ["store", "Store"],
          ["staff", "Staff"],
          ["layout", "Layout"],
          ["departments", "Departments"],
          ["vendors", "Vendors"],
          ["accounts", "Expense accounts"],
          ["banks", "Banks"],
          ["scanner", "Scanner"],
        ].map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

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
          defaults={{ taxable: true, active: true, sortOrder: 0, taxClass: "STANDARD" }}
          fields={[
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
            { key: "sortOrder", label: "Sort order", type: "number" },
          ]}
          columns={[
            { key: "name", label: "Name" },
            {
              key: "taxClass",
              label: "Tax class",
              format: (r) => TAX_CLASSES.find((c) => c.value === r.taxClass)?.label ?? "Standard",
            },
            { key: "sortOrder", label: "Order" },
          ]}
        />
      )}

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
    </>
  );
}
