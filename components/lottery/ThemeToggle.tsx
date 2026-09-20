"use client";

import { useSyncExternalStore } from "react";

// One switch: Night, on or off.
//
// Not a three-way Auto / Day / Night, and deliberately not tied to the
// monitor's own light-dark schedule. A back office that changed appearance
// by itself because the screen rolled over at sunset would be worse than
// one that never offered a dark theme — so this stays exactly where it is
// put, on this browser, until somebody moves it.
//
// The attribute it writes is the one the stylesheet's night block keys on,
// and it is read back before first paint by the inline script in
// app/layout.tsx.

const KEY = "theme";
// The browser's own "storage" event fires only in OTHER tabs, so without
// this the switch in the tab you clicked would not update itself.
const CHANGED = "ticketledger:themechange";

function isNight(): boolean {
  try {
    return localStorage.getItem(KEY) === "dark";
  } catch {
    // Private browsing, or site data blocked. Light is a fine answer.
    return false;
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

// Read through useSyncExternalStore rather than an effect: it takes a server
// snapshot, so there is no hydration mismatch to suppress, and the storage
// listener keeps a store running two terminals in step.
export function ThemeToggle() {
  const night = useSyncExternalStore(subscribe, isNight, () => false);

  function toggle() {
    const next = !night;
    const root = document.documentElement;
    if (next) root.setAttribute("data-theme", "dark");
    else root.removeAttribute("data-theme");
    try {
      if (next) localStorage.setItem(KEY, "dark");
      else localStorage.removeItem(KEY);
    } catch {
      // The theme still applies for this session.
    }
    window.dispatchEvent(new Event(CHANGED));
  }

  return (
    <button
      type="button"
      className={`night-switch${night ? " on" : ""}`}
      role="switch"
      aria-checked={night}
      onClick={toggle}
      title={night ? "Switch back to the light theme" : "Switch to the dark theme"}
    >
      <span className="night-track" aria-hidden="true">
        <span className="night-knob" />
      </span>
      <span className="night-label">Night</span>
    </button>
  );
}
