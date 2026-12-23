"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { clearDraft, draftKey, readDraft, writeDraft } from "@/lib/autosave";

/** Store id and login, so one person's half-typed shift is not another's. */
export const DraftScope = createContext("");

/**
 * Keep a half-filled form on this device until it is saved.
 *
 * `blank` is whether there is anything in it worth keeping. Changing the date
 * with something typed takes the form along, as it always has; changing it
 * with nothing typed brings back whatever was left on that day.
 */
export function useDraft<T>({
  form,
  date = "",
  value,
  blank,
  onRestore,
}: {
  form: string;
  date?: string;
  value: T;
  blank: boolean;
  onRestore: (value: T) => void;
}) {
  const scope = useContext(DraftScope);
  const key = draftKey(scope, form, date);
  const at = useRef<string | null>(null);
  const restore = useRef(onRestore);
  useEffect(() => {
    restore.current = onRestore;
  });

  const json = JSON.stringify(value);
  useEffect(() => {
    const store = window.localStorage;
    const moved = at.current !== key;
    if (moved) {
      const from = at.current;
      at.current = key;
      if (blank) {
        const kept = readDraft<T>(store, key);
        if (kept !== null) restore.current(kept);
        return;
      }
      if (from) clearDraft(store, from);
    }
    if (blank) clearDraft(store, key);
    else writeDraft(store, key, JSON.parse(json));
  }, [key, json, blank]);
}

/** Says the form is not filed yet, which is what somebody forgets. */
export function DraftNote({ show, what, onDiscard }: { show: boolean; what: string; onDiscard: () => void }) {
  if (!show) return null;
  return (
    <div className="save-bar dirty draft-note" role="status">
      <span className="save-note">This {what} isn&apos;t saved yet. What you typed is kept on this device.</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onDiscard}>
        Clear it
      </button>
    </div>
  );
}
