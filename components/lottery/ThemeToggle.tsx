"use client";

import { useSyncExternalStore } from "react";

// Day / Night / Auto.
//
// Auto is the default and follows the monitor, which is right for most
// stores — but a back office is used at 2am on a screen somebody set to
// light years ago and never touched, so the choice has to be available
// without leaving the app.
//
// The attribute this writes is the one the stylesheet's dark block keys on,
// and it is read back before first paint by the inline script in
// app/layout.tsx. Without that script a saved choice would flash the other
// theme on every page load.

export type ThemeChoice = "auto" | "light" | "dark";

const KEY = "theme";
// Dispatched on this tab when the choice changes. The browser's own
// "storage" event only fires in OTHER tabs, so without this the buttons in
// the tab you clicked would not update.
const CHANGED = "ticketledger:themechange";

function read(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "dark" || v === "light" ? v : "auto";
  } catch {
    // Private browsing, or site data blocked. Auto is a fine answer.
    return "auto";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

// The server has no localStorage, so it renders "auto" and the client
// corrects it. Read through useSyncExternalStore rather than an effect: it
// is the API built for client-only state, it takes a server snapshot so
// there is no hydration mismatch to suppress, and the "storage" listener
// means a store running two terminals keeps them in step.
export function ThemeToggle() {
  const choice = useSyncExternalStore(subscribe, read, () => "auto" as ThemeChoice);

  function choose(next: ThemeChoice) {
    const root = document.documentElement;
    if (next === "auto") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", next);
    try {
      if (next === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      // The theme still applies for this session.
    }
    window.dispatchEvent(new Event(CHANGED));
  }

  return (
    <div className="layout-toggle theme-toggle" role="group" aria-label="Theme">
      {(
        [
          ["auto", "Auto", "Follow this screen's setting"],
          ["light", "Day", "Always the light theme"],
          ["dark", "Night", "Always the dark theme"],
        ] as const
      ).map(([value, label, title]) => (
        <button
          key={value}
          className={choice === value ? "on" : ""}
          aria-pressed={choice === value}
          title={title}
          onClick={() => choose(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
