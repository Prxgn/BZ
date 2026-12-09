"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Keeping the television honest.
 *
 * Nobody reloads a screen bolted above a counter, so the board has to do it
 * itself or it spends the day telling customers to ask for a book that sold
 * out at eleven. `router.refresh()` rather than `location.reload()`: it
 * re-fetches the server render and swaps it in, so the picture does not
 * blink white every two minutes in front of the shop.
 *
 * Two minutes is the interval because the thing it is tracking is a clerk
 * pulling a book off a rack, which happens a handful of times a day.
 */
const EVERY_MS = 120_000;

export function BoardRefresh() {
  const router = useRouter();

  useEffect(() => {
    const t = setInterval(() => router.refresh(), EVERY_MS);
    return () => clearInterval(t);
  }, [router]);

  return null;
}
