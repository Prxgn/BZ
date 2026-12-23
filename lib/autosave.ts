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
   Drafts: a new record that has been started and is not one yet.

   A shift or an invoice files itself once there is enough in it to be one
   (lib/recordQueue.ts). Before that, half of one in the books is worse than
   none, so it is kept on the device instead and is still there after a
   reload, a locked phone or a wander into another module.
--------------------------------------------------------- */
export interface DraftStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Long enough to survive a weekend, short enough not to haunt a till. */
export const DRAFT_DAYS = 7;
const DAY_MS = 86_400_000;

/* ---------------------------------------------------------
   The outbox: what this tab has sent, for the next page to know about.

   Refreshing straight after typing did save the figure, but the new page was
   read from the database a moment before the save reached it, so it came up
   showing the old one and looked exactly like a figure lost. What was sent
   is therefore noted in the tab, and the next page shows it and sends it
   again. Sending the same figure twice does no harm.

   A figure is still noted for a few seconds AFTER the server has it. The old
   page stays alive while the new one loads, so it hears "saved" about a
   figure the new page was read too early to include.
--------------------------------------------------------- */
export interface Outbox<V> {
  /** Everything an autosaver is holding. What has left it was stored. */
  mirror(held: Record<string, V>): void;
  /** One sent directly, until `release` says how it went. */
  hold(key: string, value: V): void;
  release(key: string, value: V, stored: boolean): void;
  /** What the page before this one sent that this one may not show. */
  take(): [string, V][];
  /** It is gone, so the next page must not bring it back. */
  forget(key: string): void;
}

/** Never answered. Much later than this, somebody may have corrected it. */
export const OUTBOX_MS = 10 * 60_000;
/** Answered, but maybe after the next page was read. */
export const OUTBOX_STORED_MS = 15_000;

interface Note<V> {
  value: V;
  at: number;
  stored: boolean;
  direct: boolean;
}

export function createOutbox<V>(
  store: () => DraftStore,
  key: string,
  clock: () => number = Date.now,
  /** How long an unanswered one is still worth sending. */
  keepFor: (value: V) => number = () => OUTBOX_MS
): Outbox<V> {
  const notes = new Map<string, Note<V>>();
  const current = (n: Note<V>) => clock() - n.at <= (n.stored ? OUTBOX_STORED_MS : keepFor(n.value));
  const write = () => {
    for (const [k, n] of notes) if (!current(n)) notes.delete(k);
    try {
      if (notes.size > 0) store().setItem(key, JSON.stringify([...notes]));
      else store().removeItem(key);
    } catch {
      /* No storage in this browser. The saving itself does not need it. */
    }
  };
  return {
    mirror(held) {
      for (const [k, n] of notes) {
        if (!n.direct && !n.stored && !(k in held)) notes.set(k, { ...n, stored: true, at: clock() });
      }
      for (const [k, value] of Object.entries(held)) {
        const n = notes.get(k);
        if (!n || n.direct || n.stored || !Object.is(n.value, value)) {
          notes.set(k, { value, at: clock(), stored: false, direct: false });
        }
      }
      write();
    },
    hold(k, value) {
      notes.set(k, { value, at: clock(), stored: false, direct: true });
      write();
    },
    release(k, value, stored) {
      const n = notes.get(k);
      // A newer value for the same thing may be on its way by now.
      if (!n?.direct || !Object.is(n.value, value)) return;
      if (stored) notes.set(k, { ...n, stored: true, at: clock() });
      else notes.delete(k);
      write();
    },
    forget(k) {
      if (notes.delete(k)) write();
    },
    take() {
      try {
        const left = JSON.parse(store().getItem(key) ?? "[]") as [string, Note<V>][];
        return left.filter(([, n]) => current(n)).map(([k, n]) => [k, n.value]);
      } catch {
        return [];
      }
    },
  };
}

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
