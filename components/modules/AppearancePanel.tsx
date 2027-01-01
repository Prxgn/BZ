"use client";

import { useSyncExternalStore } from "react";
import { LOOKS, LOOK_KEY, attrOf, lookOf, type LookId } from "@/lib/appearance";

/**
 * Appearance: which look this device wears.
 *
 * This is where the Night switch went. It sat in the side bar on every
 * screen, one stray click from turning the whole back office dark, and a
 * second look could not be a second switch beside it. Choosing a look is
 * done once, so it lives with the other things done once.
 *
 * It never changes by itself: not with the monitor's light-dark schedule
 * and not with the time. A back office that changed appearance on its own
 * at sunset would be worse than one that offered no choice.
 */

// The browser's own "storage" event fires only in OTHER tabs, so without
// this the panel in the tab you clicked would not move its own tick.
const CHANGED = "ticketledger:themechange";

function saved(): LookId {
  try {
    return lookOf(localStorage.getItem(LOOK_KEY));
  } catch {
    // Private browsing, or site data blocked. The default is a fine answer.
    return "classic";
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

export function AppearancePanel() {
  // Through useSyncExternalStore rather than an effect: it takes a server
  // snapshot, so there is no hydration mismatch to suppress, and the storage
  // listener keeps two tabs of one browser in step.
  const on = useSyncExternalStore(subscribe, saved, () => "classic" as LookId);

  function choose(id: LookId) {
    const attr = attrOf(id);
    const root = document.documentElement;
    if (attr) root.setAttribute("data-theme", attr);
    else root.removeAttribute("data-theme");
    try {
      if (attr) localStorage.setItem(LOOK_KEY, attr);
      else localStorage.removeItem(LOOK_KEY);
    } catch {
      // The look still applies until the page is closed.
    }
    window.dispatchEvent(new Event(CHANGED));
  }

  return (
    <div className="card">
      <div className="card-head">
        <h3>Appearance</h3>
      </div>
      <div className="card-body">
        <p className="helper-inline" style={{ marginTop: 0 }}>
          How the app looks on this device. It changes the moment you pick one, and only here: another computer or phone keeps its own.
        </p>
        <div className="looks" role="radiogroup" aria-label="Appearance">
          {LOOKS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={on === l.id}
              className={`look${on === l.id ? " on" : ""}`}
              onClick={() => choose(l.id)}
            >
              {/* A picture of it in its own colours, whichever look is on. */}
              <span className="look-pic" aria-hidden="true" style={{ background: l.swatch.page }}>
                <span className="look-rail" style={{ background: l.swatch.rail }}>
                  <i style={{ background: l.swatch.accent }} />
                </span>
                <span className="look-card" style={{ background: l.swatch.card }}>
                  <b style={{ background: l.swatch.ink }} />
                  <b style={{ background: l.swatch.ink, opacity: 0.35, width: "70%" }} />
                  <em style={{ background: l.swatch.accent }} />
                </span>
              </span>
              <span className="look-name">
                {l.name}
                {on === l.id && <span className="count-pill">On</span>}
              </span>
              <span className="look-blurb">{l.blurb}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
