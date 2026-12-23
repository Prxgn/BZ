"use client";

import { useEffect } from "react";
import type { SaveStatus } from "./autosave";

/** Send what is held when the page goes away or the connection comes back. */
export function useFlushOnLeave(savers: { flush(): Promise<void>; state(): { status: SaveStatus } }[]) {
  useEffect(() => {
    const flush = () => savers.forEach((s) => void s.flush());
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    // Only when closing would really lose something. With a connection the
    // flush gets there, and a warning every night is one nobody reads.
    const onLeave = (e: BeforeUnloadEvent) => {
      flush();
      if (savers.some((s) => s.state().status === "offline")) e.preventDefault();
    };
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onLeave);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onLeave);
      document.removeEventListener("visibilitychange", onHidden);
    };
    // The savers are made once and live as long as their owner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
