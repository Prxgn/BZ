"use client";

import { useEffect } from "react";

/** How long a finished-looking field is left before it is taken as finished. */
export const SETTLE_MS = 8000;

/**
 * Save a field nobody left.
 *
 * End numbers and the day sheet store a figure when the cursor leaves its
 * box. That misses the last one typed: the phone is locked, the tab is
 * closed, or somebody walks off with the cursor still in it. So when the page
 * goes away, or a `data-autosave` box has sat untouched for a while, the box
 * is told it was left. The cursor does not actually move, because taking it
 * away from somebody mid-count would be its own nuisance.
 */
export function useSettleFields() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const settle = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const el = document.activeElement;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
      // React listens for focusout and calls it onBlur. A real blur() on a
      // page that is already hidden does not reliably fire one.
      el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") settle();
    };
    const onInput = (e: Event) => {
      if (timer) clearTimeout(timer);
      timer = null;
      const el = e.target;
      if (!(el instanceof HTMLElement) || !el.closest("[data-autosave]")) return;
      timer = setTimeout(() => {
        if (document.activeElement === el) settle();
      }, SETTLE_MS);
    };

    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", settle);
    document.addEventListener("input", onInput);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", settle);
      document.removeEventListener("input", onInput);
    };
  }, []);
}
