"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Keeping the television honest.
 *
 * Nobody reloads a screen bolted above a counter, so the board has to do it
 * itself or it spends the day telling customers to ask for a book that sold
 * out at eleven — or pointing at number 9 for a book somebody moved to box
 * 4 twenty minutes ago.
 *
 * Half a minute, because the thing it is tracking is a clerk at the counter
 * with this app open: they type a box number, turn round, and the wall
 * should already agree with them. Two minutes was long enough for that to
 * feel broken. It is one small query against one store, so the cost of
 * asking more often is nothing next to a board that is wrong.
 *
 * `router.refresh()` rather than `location.reload()`: it re-fetches the
 * server render and swaps it in, so the picture does not blink white in
 * front of the shop every time.
 *
 * It also refreshes the moment the screen is shown again. A television that
 * was switched off, or a tab that was in the background, comes back stale
 * and would otherwise wait out the rest of its interval showing yesterday.
 */
const EVERY_MS = 30_000;

export function BoardRefresh() {
  const router = useRouter();

  useEffect(() => {
    const tick = () => router.refresh();
    const timer = setInterval(tick, EVERY_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  return null;
}
