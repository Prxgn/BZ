import {
  DRAFT_DAYS,
  OUTBOX_MS,
  createAutosaver,
  createOutbox,
  type DraftStore,
  type SaveStatus,
  type SendResult,
} from "./autosave";

/**
 * Whole records that save themselves: a shift, a purchase, a bank line.
 *
 * The first send creates it and every one after corrects it. That only works
 * because the form names the record before anything is sent (lib/recordId.ts):
 * the answer to the first send can be lost, and the same record going twice
 * has to end up as one.
 *
 * It outlives the form on purpose. Somebody files a purchase with no
 * connection and starts the next one, or wanders off to another module, and
 * the first still has to get there.
 *
 * No React and no browser in here, so check.ts can run it.
 */
export type RecordBody = Record<string, unknown>;

export interface RecordState {
  /** The server has this record, whatever has been typed since. */
  filed: boolean;
  status: SaveStatus;
  problem: string | null;
}

export interface RecordQueue {
  /** What the form says now. Nothing is sent if that is what was last sent. */
  offer(id: string, body: RecordBody, keep?: unknown): void;
  /** No longer enough to be a record: do not send what was waiting. */
  withdraw(id: string): void;
  /** Already on file, and this is what it says. */
  opened(id: string, body: RecordBody): void;
  /** Deleted. It must not come back on a retry or a refresh. */
  forget(id: string): void;
  flush(): Promise<void>;
  of(id: string): RecordState;
  /** For the browser's sake: `status` alone, over everything waiting. */
  state(): { status: SaveStatus; held: Record<string, unknown>; problem: string | null };
  subscribe(listener: () => void): () => void;
  onFiled(listener: (id: string) => void): () => void;
  /** Told no, perhaps long after its form moved on. `keep` is what was
      offered with it, so what somebody typed can be given back to them. */
  onRefused(listener: (id: string, why: string, keep: unknown) => void): () => void;
  /** Changes whenever anything above might answer differently. */
  version(): number;
}

interface Job {
  /** Known to be on file when this was typed. */
  filed: boolean;
  body: RecordBody;
  keep?: unknown;
}

export function createRecordQueue({
  send,
  storage,
  key,
  left = [],
  delay = 1500,
  retryDelay,
  clock,
}: {
  send: (method: "POST" | "PATCH", body: RecordBody) => Promise<SendResult>;
  storage: () => DraftStore;
  /** Where this page notes what it is still waiting to hear about. */
  key: string;
  /** Where earlier pages noted theirs. Taken over, and sent again. */
  left?: string[];
  delay?: number;
  retryDelay?: number;
  clock?: () => number;
}): RecordQueue {
  const onFile = new Set<string>();
  const last = new Map<string, string>();
  const refusals = new Map<string, string>();
  const listeners = new Set<() => void>();
  const filedListeners = new Set<(id: string) => void>();
  const refusedListeners = new Set<(id: string, why: string, keep: unknown) => void>();
  let version = 0;

  /* One never filed is worth sending days later: nobody else has a copy of
     it. A correction is not, because by then somebody may have made another
     and an old one landing on top would quietly undo it. */
  const keepFor = (raw: string) => ((JSON.parse(raw) as Job).filed ? OUTBOX_MS : DRAFT_DAYS * 86_400_000);
  const outbox = createOutbox<string>(storage, key, clock, keepFor);

  const changed = () => {
    version += 1;
    listeners.forEach((l) => l());
  };

  const saver = createAutosaver<string>({
    delay,
    retryDelay,
    send: async ([[id, raw]]) => {
      const job = JSON.parse(raw) as Job;
      const result = await send(job.filed || onFile.has(id) ? "PATCH" : "POST", { ...job.body, id });
      if (result === "ok") {
        onFile.add(id);
        filedListeners.forEach((l) => l(id));
      } else if (result !== "retry") {
        refusals.set(id, result.refused);
        refusedListeners.forEach((l) => l(id, result.refused, job.keep));
      }
      return result;
    },
    onChange: (s) => {
      // A refused one is not on its way to anywhere, so it is not noted.
      outbox.mirror(Object.fromEntries(Object.entries(s.held).filter(([id]) => !refusals.has(id))));
      for (const id of refusals.keys()) outbox.forget(id);
      changed();
    },
  });

  for (const from of left) {
    const waiting = createOutbox<string>(storage, from, clock, keepFor).take();
    try {
      storage().removeItem(from);
    } catch {
      /* no storage, so there was nothing there either */
    }
    for (const [id, raw] of waiting) saver.set(id, raw);
  }

  return {
    offer(id, body, keep) {
      const text = JSON.stringify(body);
      if (last.get(id) === text) return;
      last.set(id, text);
      refusals.delete(id);
      saver.set(id, JSON.stringify({ filed: onFile.has(id), body, keep } satisfies Job));
    },
    withdraw(id) {
      if (!last.delete(id)) return;
      refusals.delete(id);
      outbox.forget(id);
      saver.drop(id);
      changed();
    },
    opened(id, body) {
      onFile.add(id);
      refusals.delete(id);
      last.set(id, JSON.stringify(body));
      changed();
    },
    forget(id) {
      last.delete(id);
      refusals.delete(id);
      saver.drop(id);
      outbox.forget(id);
      changed();
    },
    flush: () => saver.flush(),
    of(id) {
      const problem = refusals.get(id) ?? null;
      const waiting = id in saver.state().held;
      const status = problem ? "refused" : !waiting ? "saved" : saver.state().status === "offline" ? "offline" : "saving";
      return { filed: onFile.has(id), status, problem };
    },
    state: () => saver.state(),
    subscribe(l) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    onFiled(l) {
      filedListeners.add(l);
      return () => void filedListeners.delete(l);
    },
    onRefused(l) {
      refusedListeners.add(l);
      return () => void refusedListeners.delete(l);
    },
    version: () => version,
  };
}
