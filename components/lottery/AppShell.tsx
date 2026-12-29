"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clearRoute, readRoute, writeRoute } from "@/lib/hashRoute";
import type { LotteryData } from "@/lib/lottery/types";
import { LotteryApp } from "./LotteryApp";
import { Overlay, Toast } from "./primitives";
import { MODULE_GROUPS, MODULES } from "@/lib/lottery/modules";
import { ThemeToggle } from "./ThemeToggle";
import { canSeeModule } from "@/lib/auth/policy";
import { LockedModule } from "../modules/LockedModule";
import { useLotteryStore } from "@/lib/lottery/store";
import { DraftScope, useResumeRecords } from "../useRecordForm";
import { useSettleFields } from "../useSettleFields";
import { logout } from "@/lib/lottery/client";
import { PosModule } from "../pos/PosModule";
import { SetupModule } from "../modules/SetupModule";
import { DailyModule } from "../modules/DailyModule";
import { InboxModule } from "../modules/InboxModule";
import { ReportModule } from "../modules/ReportModule";
import { MonthlyModule } from "../modules/monthly/MonthlyModule";
import { BankModule, DocumentsModule, ScanDataModule, MultiStoreModule, AccountModule } from "../modules/MiscModules";
import { ShiftModule, FuelModule, PriceBookModule } from "../modules/ShiftModule";
import { JobberModule, InvoiceModule } from "../modules/JobberModule";
import { InvoiceModule as ScanningInvoices } from "../modules/invoices/InvoiceModule";
import { invoiceScanningOn } from "@/lib/invoices/pilot";
import { TaxModule } from "../modules/TaxModule";

type LayoutMode = "sidebar" | "dashboard";
const LAYOUT_KEY = "tl.layout";
// How the panels sit. Read before first paint by the script in app/layout.tsx
// and written here, so the two have to agree on the key and the values.
const PANELS_KEY = "tl.panels";
type PanelMode = "columns" | "rows" | "grid";
const PANEL_MODES: { id: PanelMode; label: string; title: string }[] = [
  { id: "columns", label: "Columns", title: "Two across — what came in beside where it went" },
  { id: "rows", label: "Rows", title: "One column, one panel under the next" },
  { id: "grid", label: "Grid", title: "As many across as fit, smaller" },
];

function NavButtons({
  selected,
  onSelect,
  role,
  badges,
  grouped = false,
}: {
  selected: string;
  onSelect: (id: string) => void;
  role: "OWNER" | "CLERK";
  badges?: Record<string, number>;
  /** Sidebar and menu render section headings; the horizontal bar can't. */
  grouped?: boolean;
}) {
  const button = (m: (typeof MODULES)[number]) => {
    const locked = !canSeeModule(role, m.id);
    const badge = badges?.[m.id] ?? 0;
    return (
      <button
        key={m.id}
        className={`${selected === m.id ? "active" : ""}${locked ? " nav-locked" : ""}`}
        onClick={() => onSelect(m.id)}
        title={locked ? `${m.label} is manager-only` : undefined}
      >
        {m.label}
        {/* A task nobody knows about is the same as no task at all, so the
            count has to be visible without opening anything. */}
        {badge > 0 && <span className="nav-badge">{badge}</span>}
        {locked && <span className="nav-lock" aria-label="locked">&#128274;</span>}
      </button>
    );
  };

  if (!grouped) return <>{MODULES.map(button)}</>;

  // Every module, for everybody — the locked ones dimmed and padlocked
  // rather than missing.
  //
  // Grouping these originally filtered out whatever the signed-in person
  // could not open, which quietly undid the point of the lock: a clerk who
  // can SEE that Reports exists knows to ask their manager for it, while one
  // who never sees it assumes the app cannot do it. Same reasoning as the
  // blurred preview behind LockedModule. Nothing is exposed by showing the
  // name — the API refuses these paths outright, and the module never mounts.
  return (
    <>
      {MODULE_GROUPS.map((g) => {
        const mine = MODULES.filter((m) => m.group === g.id);
        if (mine.length === 0) return null;
        return (
          <div className="nav-group" key={g.id}>
            <div className="nav-group-head">
              <span className="nav-group-label">{g.label}</span>
              <span className="nav-group-blurb">{g.blurb}</span>
            </div>
            {mine.map(button)}
          </div>
        );
      })}
    </>
  );
}

export function AppShell({
  initialData,
  userEmail,
  role,
  platformAdmin,
  visitingFrom = null,
  homeStoreId = "",
}: {
  initialData: LotteryData;
  userEmail: string;
  role: "OWNER" | "CLERK";
  /* Whether this person runs the app, as opposed to running a store. Only
     decides what the Stores screen offers — the API checks it again, from
     the live row, on every request. */
  platformAdmin: boolean;
  /* The name of this account's OWN store, set only while owner's mode has
     opened a different one. Every screen on the page is then another
     store's books, and the one unforgivable thing would be for that to be
     quiet about it: a figure typed into the wrong store is worse than a
     figure not typed at all. */
  visitingFrom?: string | null;
  homeStoreId?: string;
}) {
  const [selected, setSelected] = useState("lottery");
  /* Where Setup should open, when another screen sent the person there. */
  const [setupStart, setSetupStart] = useState<string | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);

  /* Where the address bar says we were. Read after mount and applied in a
     microtask rather than in the effect body: the server rendered the
     lottery screen, and a different module in the first client render
     would be a hydration mismatch; a synchronous setState in an effect is
     the lint rule this file already has a baseline of. */
  useEffect(() => {
    const r = readRoute();
    if (!r || r.module === "register" || !MODULES.some((m) => m.id === r.module)) return;
    /* Only somewhere this login can go. The place is remembered per
       device, not per person: on a shared machine an owner's last screen
       must not become the first thing a clerk is shown locked. */
    if (!canSeeModule(role, r.module)) return;
    /* Put it back in the address bar if it came from the device's memory,
       so the module's own tab and day are read from one place. */
    writeRoute(r.module, r.params);
    queueMicrotask(() => setSelected(r.module));
    // Once, on arrival. A role does not change under a mounted shell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const router = useRouter();
  /* Choosing a module writes it down, so a reload comes back to it. The
     module's own tab and day are written by the module (Daily, Setup)
     after this, into the same hash. */
  const pick = useCallback((id: string) => {
    // The register is its own full-screen page, not a panel in this shell.
    if (id === "register") {
      router.push("/register");
      return;
    }
    setSelected(id);
    writeRoute(id);
  }, [router]);
  const [layout, setLayout] = useState<LayoutMode>("sidebar");
  const [panels, setPanels] = useState<PanelMode>("columns");
  const current = MODULES.find((m) => m.id === selected) ?? MODULES[0];

  const [inboxCount, setInboxCount] = useState(0);
  /* Costs a supplier has moved and nobody has answered. On the menu, because
     the invoice is recorded by whoever took the delivery and the price is
     set by whoever looks at the app next. */
  const [priceCount, setPriceCount] = useState(0);
  /* Every store has the scanning screen now. Asked rather than assumed:
     lib/invoices/pilot.ts can put the stores back on the screen they had,
     and one on that screen is not asked about prices it cannot answer. */
  const scanning = invoiceScanningOn(initialData.storeName);
  const refreshInbox = useCallback(async () => {
    try {
      const res = await fetch("/api/inbox");
      if (!res.ok) return;
      const d = await res.json();
      setInboxCount((d.unreadTotal ?? 0) + (d.openTaskCount ?? 0));
    } catch {
      // A failed poll is not worth a toast: the badge just stays as it was.
    }
    if (!scanning || !canSeeModule(role, "invoices")) return;
    try {
      const res = await fetch("/api/invoices/prices");
      if (res.ok) setPriceCount(((await res.json()).rows ?? []).length);
    } catch {
      // As above.
    }
  }, [role, scanning]);

  useEffect(() => {
    void refreshInbox();
    // Two minutes. Often enough that a task set at the office shows up on the
    // counter within a shift, rare enough that it costs nothing.
    const t = setInterval(() => void refreshInbox(), 120_000);
    return () => clearInterval(t);
  }, [refreshInbox]);

  // Coming back to the tab is the moment someone is actually looking.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshInbox();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refreshInbox]);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    // Long enough to read. A refusal is a sentence or two and "added" is
    // three words; at one speed for both, the reason a scan was refused was
    // gone before anybody at a counter had looked up.
    toastTimer.current = setTimeout(() => setToast(null), Math.min(9000, Math.max(2600, msg.length * 75)));
  }, []);

  const lotteryStore = useLotteryStore(initialData, showToast);
  useSettleFields();
  useResumeRecords(`${initialData.storeId}.${userEmail}`);

  // Layout is a per-person preference, not a store setting — two people
  // sharing one login can still each get the view they prefer.
  useEffect(() => {
    const saved = window.localStorage.getItem(LAYOUT_KEY);
    if (saved === "sidebar" || saved === "dashboard") setLayout(saved);
    const p = window.localStorage.getItem(PANELS_KEY);
    if (p === "rows" || p === "grid") setPanels(p);
  }, []);

  const setLayoutMode = useCallback((mode: LayoutMode) => {
    setLayout(mode);
    window.localStorage.setItem(LAYOUT_KEY, mode);
  }, []);

  // The attribute is what the CSS keys off, and it is already on the element
  // before React runs — the script in app/layout.tsx puts it there so the
  // sheet does not visibly reflow out of two columns on every page load.
  // Columns is the default, so it carries no attribute at all.
  const setPanelMode = useCallback((mode: PanelMode) => {
    setPanels(mode);
    window.localStorage.setItem(PANELS_KEY, mode);
    const el = document.documentElement;
    if (mode === "columns") el.removeAttribute("data-panels");
    else el.setAttribute("data-panels", mode);
  }, []);

  function renderModule() {
    // The API refuses these paths anyway; this stops the component from
    // mounting and firing requests that would only 403.
    if (!canSeeModule(role, selected)) {
      return <LockedModule moduleId={selected} label={current.label} />;
    }
    switch (selected) {
      case "inbox":
        return <InboxModule onToast={showToast} onCountsChanged={refreshInbox} />;
      case "pos":
        return <PosModule onToast={showToast} />;
      case "setup":
        // Keyed on where it was asked to open, so arriving from Daily lands
        // on Departments even when Setup was last left on another section.
        return <SetupModule key={setupStart ?? "setup"} onToast={showToast} start={setupStart} />;
      case "daily":
        return (
          <DailyModule
            onToast={showToast}
            onSetup={
              canSeeModule(role, "setup")
                ? () => {
                    setSetupStart("departments");
                    setSelected("setup");
                  }
                : undefined
            }
          />
        );
      case "monthly":
        return <MonthlyModule onToast={showToast} />;
      case "report":
        return <ReportModule mode="report" onToast={showToast} />;
      case "inventory":
        return <ReportModule mode="inventory" onToast={showToast} />;
      case "tax":
        return <TaxModule onToast={showToast} />;
      case "shifts":
        return <ShiftModule onToast={showToast} />;
      case "fuel":
        return <FuelModule onToast={showToast} />;
      case "pricebook":
        return <PriceBookModule onToast={showToast} />;
      case "jobber":
        return <JobberModule onToast={showToast} />;
      case "invoices":
        return scanning
          ? <ScanningInvoices onToast={showToast} onCountsChanged={refreshInbox} />
          : <InvoiceModule onToast={showToast} />;
      case "bank":
        return <BankModule onToast={showToast} />;
      case "documents":
        return <DocumentsModule onToast={showToast} />;
      case "scandata":
        return <ScanDataModule onToast={showToast} />;
      case "multistore":
        return <MultiStoreModule storeName={initialData.storeName} platformAdmin={platformAdmin} onToast={showToast} />;
      case "account":
        return <AccountModule userEmail={userEmail} onToast={showToast} />;
      default:
        return null;
    }
  }

  const body =
    selected === "lottery" ? (
      <LotteryApp store={lotteryStore} showToast={showToast} role={role} />
    ) : (
      <div className="module-body">
        <h1 className="module-title">{current.label}</h1>
        {renderModule()}
      </div>
    );

  const layoutToggle = (
    <div className="layout-toggle" role="group" aria-label="Layout">
      <button
        className={layout === "sidebar" ? "on" : ""}
        onClick={() => setLayoutMode("sidebar")}
        aria-pressed={layout === "sidebar"}
        title="Sidebar layout"
      >
        Sidebar
      </button>
      <button
        className={layout === "dashboard" ? "on" : ""}
        onClick={() => setLayoutMode("dashboard")}
        aria-pressed={layout === "dashboard"}
        title="Dashboard layout"
      >
        Dashboard
      </button>
    </div>
  );

  // How the panels sit. Beside the sidebar/dashboard switch because it is the
  // same kind of thing — how this looks to me, kept in one place rather than
  // scattered across the screens it affects.
  const panelToggle = (
    <div className="layout-toggle panel-toggle" role="group" aria-label="Panel arrangement">
      {PANEL_MODES.map((m) => (
        <button
          key={m.id}
          className={panels === m.id ? "on" : ""}
          onClick={() => setPanelMode(m.id)}
          aria-pressed={panels === m.id}
          title={m.title}
        >
          {m.label}
        </button>
      ))}
    </div>
  );

  const signedIn = (
    <>
      Signed in as {userEmail}
      <br />
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault();
          logout().then(() => {
                    // The next person starts at the front door.
                    clearRoute();
                    window.location.reload();
                  });
        }}
      >
        Log out
      </a>
    </>
  );

  return (
    <DraftScope.Provider value={`${initialData.storeId}.${userEmail}`}>
    <div className={`side-shell layout-${layout}`}>
      {layout === "sidebar" ? (
        <nav className="side-nav">
          {/* The nav is the full height of the page so the colour never runs
              out; this is the part that stays on screen while it scrolls. */}
          <div className="side-nav-inner">
            <div className="side-nav-title">Modules</div>
            <NavButtons selected={selected} onSelect={pick} role={role} badges={{ inbox: inboxCount, invoices: priceCount }} grouped />
            <div className="side-nav-footer">
              {layoutToggle}
              {panelToggle}
              <ThemeToggle />
              {signedIn}
            </div>
          </div>
        </nav>
      ) : (
        <nav className="top-nav">
          <div className="top-nav-in">
            <span className="top-brand">{initialData.storeName || "Your Store"}</span>
            <div className="top-tabs">
              <NavButtons selected={selected} onSelect={pick} role={role} badges={{ inbox: inboxCount, invoices: priceCount }} />
            </div>
            <div className="top-nav-right">
              {layoutToggle}
            {panelToggle}
              <ThemeToggle />
              <a
                href="#"
                className="top-logout"
                onClick={(e) => {
                  e.preventDefault();
                  logout().then(() => {
                    // The next person starts at the front door.
                    clearRoute();
                    window.location.reload();
                  });
                }}
              >
                Log out
              </a>
            </div>
          </div>
        </nav>
      )}

      <div className="side-main">
        {/* Loud on purpose, and across the top of everything rather than
            tucked into a corner. The whole app is pointed somewhere else;
            a quiet note would be read once and then stopped being read. */}
        {visitingFrom && (
          <div className="visiting-bar">
            <span className="visiting-what">
              You are in <strong>{initialData.storeName || "another store"}</strong>
            </span>
            <span className="visiting-who">Everything on this screen is their books, not {visitingFrom}&apos;s.</span>
            <button
              className="btn btn-sm"
              onClick={() => {
                void fetch("/api/platform/switch", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ storeId: homeStoreId }),
                }).then(() => window.location.reload());
              }}
            >
              Back to {visitingFrom}
            </button>
          </div>
        )}
        <div className="mobile-module-bar">
          <button aria-label="Modules" onClick={() => setMenuOpen(true)}>
            &#9776;
          </button>
          <span className="current">{current.label}</span>
        </div>
        {body}
      </div>

      <Overlay open={menuOpen} onClose={() => setMenuOpen(false)} title="Modules">
        <div className="module-menu-list">
          <NavButtons
            grouped
            role={role}
            badges={{ inbox: inboxCount, invoices: priceCount }}
            selected={selected}
            onSelect={(id) => {
              pick(id);
              setMenuOpen(false);
            }}
          />
        </div>
        <div style={{ padding: "12px 4px 0", display: "flex", gap: 8, flexWrap: "wrap" }}>
          {layoutToggle}
            {panelToggle}
          <ThemeToggle />
        </div>
        <p className="footer-note">
          Signed in as {userEmail} ·{" "}
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              logout().then(() => {
                    // The next person starts at the front door.
                    clearRoute();
                    window.location.reload();
                  });
            }}
          >
            Log out
          </a>
        </p>
      </Overlay>

      <Toast message={toast} />
    </div>
    </DraftScope.Provider>
  );
}
