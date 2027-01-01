"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clearDraft, draftKey, readDraft, writeDraft, type SendResult } from "@/lib/autosave";
import { newRecordId } from "@/lib/recordId";
import { createRecordQueue, type RecordBody, type RecordQueue, type RecordState } from "@/lib/recordQueue";
import { useFlushOnLeave } from "@/lib/useFlushOnLeave";

/** Store id and login, so one person's half-typed shift is not another's. */
export const DraftScope = createContext("");

/* ---------------------------------------------------------
   One queue per kind of record for as long as the page is open, so leaving
   the module does not abandon what it was still sending. Signing out
   reloads the page, which is what keeps one store's queue out of the next.
--------------------------------------------------------- */
const queues = new Map<string, RecordQueue>();
const PAGE = newPageId();

function newPageId(): string {
  return typeof window === "undefined" ? "" : newRecordId().slice(1, 9);
}

const PREFIX = "tl.records.";

/** The notes earlier pages left for this login, by the route they were for. */
function leftBehind(scope: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(`${PREFIX}${scope}.`)) continue;
      const rest = key.slice(`${PREFIX}${scope}.`.length);
      // "ann" is also how "ann.b" starts, and those are Ann B's.
      if (!rest.startsWith("/api/")) continue;
      const cut = rest.lastIndexOf(".");
      if (rest.slice(cut + 1) === PAGE) continue;
      found.set(rest.slice(0, cut), [...(found.get(rest.slice(0, cut)) ?? []), key]);
    }
  } catch {
    /* No storage in this browser. */
  }
  return found;
}

function recordQueue(scope: string, endpoint: string): RecordQueue {
  const name = `${scope}.${endpoint}`;
  const open = queues.get(name);
  if (open) return open;
  const queue = createRecordQueue({
    storage: () => window.localStorage,
    key: `${PREFIX}${name}.${PAGE}`,
    left: typeof window === "undefined" ? [] : leftBehind(scope).get(endpoint),
    send: async (method, body): Promise<SendResult> => {
      const res = await fetch(endpoint, {
        method,
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
      // Signed out is not a no: the same record is fine once they are back.
      if (!res || res.status >= 500 || [401, 408, 429].includes(res.status)) return "retry";
      if (res.ok) return "ok";
      if (method === "PATCH" && res.status === 404) return { refused: "This was deleted on another device." };
      return { refused: (await res.json().catch(() => ({})))?.error ?? "The server would not take it." };
    },
  });
  /* A shift can be refused an hour after it was typed, when the line comes
     back and another till has used its number. Its form has moved on by
     then, so what was typed goes back to where it was typed. */
  queue.onRefused((id, _why, keep) => {
    const { key, value } = (keep ?? {}) as { key?: string; value?: unknown };
    if (key && !readDraft(window.localStorage, key)) writeDraft(window.localStorage, key, { id, value });
  });
  if (typeof window !== "undefined") queues.set(name, queue);
  return queue;
}

/** Send what the last visit could not, without waiting for its form. */
export function useResumeRecords(scope: string) {
  useEffect(() => {
    for (const endpoint of leftBehind(scope).keys()) recordQueue(scope, endpoint);
  }, [scope]);
}

interface Kept<T> {
  id: string;
  value: T;
}
interface Current<T> extends Kept<T> {
  /** What it said when it was opened from the list; null for a new one. */
  opened: T | null;
}

export interface RecordForm<T> {
  id: string;
  value: T;
  setValue: (next: T | ((was: T) => T)) => void;
  blank: boolean;
  /** What is missing before it can be filed, in words. Null when nothing is. */
  missing: string | null;
  state: RecordState;
  editing: boolean;
  touched: boolean;
  busy: boolean;
  /** File this one and start the next. False if it could not be. */
  done: () => Promise<boolean>;
  /** False if it is still there. */
  discard: () => Promise<boolean>;
  undo: () => void;
  open: (id: string, value: T) => void;
  /** Its row was deleted from the list. */
  removed: (id: string) => void;
}

/**
 * A form for one record that files itself.
 *
 * Before there is enough in it to be a record it is a draft on this device.
 * From then on it is on file, and typing corrects it. Nobody has to press
 * anything, so nothing is lost by forgetting to.
 */
export function useRecordForm<T extends object>({
  form,
  endpoint,
  date = "",
  empty,
  initial,
  isBlank = (v) => JSON.stringify(v) === JSON.stringify(empty()),
  missing,
  toBody,
  onFiled,
  onToast,
}: {
  form: string;
  endpoint: string;
  /** The day on screen. A finished record stays under the day it was for. */
  date?: string;
  empty: () => T;
  /** Start on one that is already on file. */
  initial?: Kept<T>;
  isBlank?: (value: T) => boolean;
  missing: (value: T) => string | null;
  toBody: (value: T) => RecordBody;
  onFiled: () => void;
  onToast: (m: string) => void;
}): RecordForm<T> {
  const scope = useContext(DraftScope);
  const [queue] = useState(() => recordQueue(scope, endpoint));
  const [current, setCurrent] = useState<Current<T>>(() =>
    initial ? { ...initial, opened: initial.value } : { id: newRecordId(), value: empty(), opened: null }
  );
  const [busy, setBusy] = useState(false);
  const { id, value, opened } = current;

  // As text, so that a state that says the same thing is the same thing.
  const snapshot = useSyncExternalStore(
    queue.subscribe,
    () => JSON.stringify(queue.of(id)),
    () => '{"filed":false,"status":"saved","problem":null}'
  );
  const state = JSON.parse(snapshot) as RecordState;
  const blank = isBlank(value);
  const why = missing(value);
  const key = draftKey(scope, form, date);

  /** The next one: whatever was left half-typed here, or an empty form. */
  function next(not?: string) {
    const raw = readDraft<Kept<T> | T>(window.localStorage, key);
    // Drafts from before records had ids were the form and nothing else.
    const kept = raw && ("id" in raw && "value" in raw ? raw : { id: newRecordId(), value: { ...empty(), ...raw } });
    const usable = kept && kept.id !== not && !queue.of(kept.id).filed;
    if (kept && !usable) clearDraft(window.localStorage, key);
    setCurrent({ ...(usable ? kept : { id: newRecordId(), value: empty() }), opened: null });
  }

  const at = useRef<{ key: string; date: string } | null>(null);
  /** Put what the form says now where it belongs: the queue, or a draft. */
  function keepUp() {
    const was = at.current;
    if (was?.key !== key) {
      at.current = { key, date };
      if (!was && opened) queue.opened(id, toBody(opened));
      /* Finished for the day it was typed under, so it stays there. Taking
         it along would move Monday's invoice to Tuesday because somebody
         went to look at Tuesday. */
      if (was && !blank && (opened || state.filed || why === null)) {
        void queue.flush();
        next();
        return;
      }
      if (blank && !opened) {
        next();
        return;
      }
      // Barely started, which is most likely somebody fixing the date.
      if (was) {
        clearDraft(window.localStorage, was.key);
        const v = value as { date?: unknown };
        if (v.date === was.date) {
          setCurrent({ ...current, value: { ...value, date } });
          return;
        }
      }
    }
    if (blank || why !== null) queue.withdraw(id);
    else queue.offer(id, toBody(value), opened ? undefined : { key, value });
    if (opened) return;
    if (blank || state.filed) clearDraft(window.localStorage, key);
    else writeDraft(window.localStorage, key, { id, value });
  }

  const step = useRef(() => {});
  useEffect(() => {
    step.current = keepUp;
  });
  const typed = JSON.stringify(value);
  useEffect(() => step.current(), [key, id, typed, snapshot]);

  const told = useRef(onFiled);
  const refused = useRef<(which: string, no: string) => void>(() => {});
  useEffect(() => {
    told.current = onFiled;
    refused.current = (which, no) => {
      if (which === id) return;
      onToast(`One from earlier was not saved. ${no}`);
      if (blank) next();
    };
  });
  useEffect(() => {
    const stop = queue.onFiled(() => told.current());
    const stopNo = queue.onRefused((which, no) => refused.current(which, no));
    return () => {
      stop();
      stopNo();
      void queue.flush();
    };
  }, [queue]);
  useFlushOnLeave([queue]);

  /** Not for ever: with no connection it is kept, and sent when there is. */
  const settle = () => Promise.race([queue.flush(), new Promise<void>((r) => setTimeout(r, 4000))]);

  async function done() {
    if (why !== null) {
      onToast(`This still needs ${why}`);
      return false;
    }
    setBusy(true);
    queue.offer(id, toBody(value));
    await settle();
    setBusy(false);
    // Stays on screen, with the reason under it.
    if (queue.of(id).problem) return false;
    next(id);
    return true;
  }

  async function discard() {
    const onFile = queue.of(id).filed;
    if (onFile && !window.confirm("Delete this? It is already saved.")) return false;
    // The form moves on first, or it would offer the same thing again.
    clearDraft(window.localStorage, key);
    next(id);
    queue.withdraw(id);
    await settle();
    if (queue.of(id).filed) {
      const res = await fetch(`${endpoint}?id=${id}`, { method: "DELETE" }).catch(() => null);
      if (!res || (!res.ok && res.status !== 404)) {
        onToast("Couldn't delete that. It is still in the list.");
        return false;
      }
    }
    queue.forget(id);
    told.current();
    return true;
  }

  return {
    id,
    value,
    setValue: (to) =>
      setCurrent((c) => ({ ...c, value: typeof to === "function" ? (to as (was: T) => T)(c.value) : to })),
    // Emptied, but the record is still there: that is not a fresh form.
    blank: blank && !state.filed && !opened,
    missing: why,
    state: opened ? { ...state, filed: true } : state,
    editing: opened !== null,
    touched: opened !== null && JSON.stringify(opened) !== JSON.stringify(value),
    busy,
    done,
    discard,
    undo: () => setCurrent((c) => ({ ...c, value: c.opened ?? c.value })),
    open(rowId, rowValue) {
      void queue.flush();
      queue.opened(rowId, toBody(rowValue));
      setCurrent({ id: rowId, value: rowValue, opened: rowValue });
    },
    removed(rowId) {
      queue.forget(rowId);
      if (rowId === id) next(rowId);
    },
  };
}

/** Where the record stands, in words, and the way on to the next one. */
export function RecordBar<T>({ rec, what, onNext, single }: {
  rec: RecordForm<T>;
  what: string;
  onNext?: () => void;
  /** The only one this place can hold, like a tank's reading for a day:
      there is no next one to move on to, so it offers to undo or delete
      and nothing else. "Next" would leave an empty form over a record
      that is still on file, and the second one typed would be refused. */
  single?: boolean;
}) {
  const { state, missing, blank, editing } = rec;
  const waiting = !blank && missing !== null;
  const bad = state.status === "refused" || state.status === "offline";
  const note = blank
    ? `Saves by itself${missing ? ` once it has ${missing}` : ""}.`
    : waiting
      ? state.filed
        ? `Needs ${missing}. Until then the last saved ${what} stands.`
        : `Not saved yet: needs ${missing}. What you typed is kept on this device.`
      : state.problem
        ? `Not saved. ${state.problem}`
        : state.status === "offline"
          ? "No connection. This is kept and saves when it comes back."
          : state.status === "saving" || !state.filed
            ? "Saving…"
            : "Saved.";

  return (
    <div className={`save-bar draft-note${waiting || bad ? " dirty" : ""}`} role="status">
      <span className="save-note">{note}</span>
      {!blank && (
        <span className="save-acts">
          {editing ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={!rec.touched} onClick={rec.undo}>
              Undo changes
            </button>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void rec.discard().then((ok) => ok && onNext?.())}>
              {state.filed ? "Delete it" : "Clear it"}
            </button>
          )}
          {single ? (
            editing && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void rec.discard()}>
                Delete it
              </button>
            )
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={rec.busy || missing !== null}
              onClick={() => void rec.done().then((ok) => ok && onNext?.())}
            >
              {onNext || editing ? "Done" : `Next ${what}`}
            </button>
          )}
        </span>
      )}
    </div>
  );
}
