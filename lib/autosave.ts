/**
 * Saving without a Save button.
 *
 * Holds what has been typed and not yet stored, sends it once the typing
 * stops, and keeps hold of it until the server says it has it. No React and
 * no browser in here, so check.ts can run it.
 *
 * Three things it is careful about:
 *
 *  - An edit made while its older value is in flight is not lost: an entry is
 *    only let go of if it still holds the value that was sent.
 *  - One request at a time. Two saves of one figure racing each other can
 *    land in either order, and the older one landing last is a wrong figure
 *    with nothing on screen to show for it.
 *  - Failing to reach the server and being told no are different. The first
 *    is tried again; the second never is, because it will be no every time.
 */
export type SendResult = "ok" | "retry" | { refused: string };
export type SaveStatus = "saved" | "saving" | "offline" | "refused";

export interface SaveState<V> {
  status: SaveStatus;
  /** Typed and not yet stored. What the screen should show over the saved. */
  held: Record<string, V>;
  /** Why the server would not take something, in its own words. */
  problem: string | null;
}

export interface Autosaver<V> {
  set(key: string, value: V): void;
  /** Stop holding this one: something newer has been stored for it. */
  drop(key: string): void;
  /** Send now rather than waiting for the pause. */
  flush(): Promise<void>;
  state(): SaveState<V>;
}

export function createAutosaver<V>({
  send,
  groupOf = (key) => key,
  onChange,
  delay = 1200,
  retryDelay = 5000,
}: {
  send: (entries: [key: string, value: V][]) => Promise<SendResult>;
  /** Entries sharing a group go in one request. */
  groupOf?: (key: string) => string;
  onChange?: (state: SaveState<V>) => void;
  delay?: number;
  retryDelay?: number;
}): Autosaver<V> {
  const held = new Map<string, V>();
  const refused = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let offline = false;

  const state = (): SaveState<V> => ({
    status: offline ? "offline" : held.size > refused.size ? "saving" : refused.size > 0 ? "refused" : "saved",
    held: Object.fromEntries(held),
    problem: [...refused.values()][0] ?? null,
  });
  const changed = () => onChange?.(state());

  function arm(ms: number) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void flush(), ms);
  }

  async function run() {
    for (;;) {
      const first = [...held.keys()].find((k) => !refused.has(k));
      if (first === undefined) return;
      const group = groupOf(first);
      const batch = [...held].filter(([k]) => !refused.has(k) && groupOf(k) === group);
      // A sender that throws has not stored anything, so it is a retry.
      const result = await send(batch).catch((): SendResult => "retry");
      if (result === "retry") {
        offline = true;
        arm(retryDelay);
        return;
      }
      offline = false;
      for (const [k, v] of batch) {
        if (!held.has(k) || !Object.is(held.get(k), v)) continue;
        if (result === "ok") held.delete(k);
        else refused.set(k, result.refused);
      }
      changed();
    }
  }

  function flush(): Promise<void> {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    running ??= run().finally(() => {
      running = null;
      changed();
    });
    return running;
  }

  return {
    set(key, value) {
      held.set(key, value);
      refused.delete(key);
      arm(delay);
      changed();
    },
    drop(key) {
      if (!held.delete(key)) return;
      refused.delete(key);
      if (held.size === 0) offline = false;
      changed();
    },
    flush,
    state,
  };
}

/* ---------------------------------------------------------
   Drafts: a new record that has been started and not saved.

   A shift or an invoice cannot save itself a field at a time — half of one
   filed in the books is worse than none. So the form is kept on the device
   instead, and is still there after a reload, a locked phone or a wander
   into another module. Pressing Save is still what files it.
--------------------------------------------------------- */
export interface DraftStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Long enough to survive a weekend, short enough not to haunt a till. */
export const DRAFT_DAYS = 7;
const DAY_MS = 86_400_000;

/** Scoped to the store AND the login: a till is shared, a draft is not. */
export function draftKey(scope: string, form: string, date: string): string {
  return `tl.draft.${scope}.${form}.${date}`;
}

export function writeDraft(store: DraftStore, key: string, value: unknown, now = Date.now()): void {
  try {
    store.setItem(key, JSON.stringify({ at: now, value }));
  } catch {
    /* Full, or a private window that allows none. The form still works. */
  }
}

export function readDraft<T>(store: DraftStore, key: string, now = Date.now()): T | null {
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const kept = JSON.parse(raw) as { at?: number; value?: T };
    if (typeof kept?.at !== "number" || now - kept.at > DRAFT_DAYS * DAY_MS) {
      store.removeItem(key);
      return null;
    }
    return kept.value ?? null;
  } catch {
    return null;
  }
}

export function clearDraft(store: DraftStore, key: string): void {
  try {
    store.removeItem(key);
  } catch {
    /* as above */
  }
}
