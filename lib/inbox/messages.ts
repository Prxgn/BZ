import { prisma } from "@/lib/prisma";
import { isRecordKind, snapshotRecord } from "./records";

/**
 * Turn a request's `records: [{kind, id}]` into attachment rows.
 *
 * Every record is snapshotted through snapshotRecord, which scopes the lookup
 * to the store — so a pasted id from somewhere else resolves to nothing and
 * is reported as not found rather than silently attached.
 */
export async function buildRecordAttachments(
  storeId: string,
  raw: unknown
): Promise<{ rows: { kind: "RECORD"; recordKind: never; recordId: string; snapshot: string }[] } | { error: string }> {
  if (!Array.isArray(raw) || raw.length === 0) return { rows: [] };
  if (raw.length > 10) return { error: "That's too many records on one message" };

  const rows: { kind: "RECORD"; recordKind: never; recordId: string; snapshot: string }[] = [];
  for (const item of raw) {
    const kind = (item as Record<string, unknown>)?.kind;
    const id = (item as Record<string, unknown>)?.id;
    if (!isRecordKind(kind) || typeof id !== "string" || !id) {
      return { error: "One of those records wasn't recognised" };
    }
    const snap = await snapshotRecord(storeId, kind, id);
    if (!snap) return { error: "One of those records isn't in this store any more" };
    rows.push({
      kind: "RECORD",
      recordKind: kind as never,
      recordId: id,
      snapshot: JSON.stringify(snap),
    });
  }
  return { rows };
}

export const MESSAGE_SELECT = {
  id: true,
  body: true,
  createdAt: true,
  author: { select: { id: true, email: true } },
  // `data` is deliberately absent: a thread of twenty photos would otherwise
  // pull twenty megabytes into a list view.
  attachments: {
    select: {
      id: true,
      kind: true,
      name: true,
      mimeType: true,
      sizeBytes: true,
      recordKind: true,
      recordId: true,
      snapshot: true,
    },
  },
} as const;

/** Bump the thread so the list orders by real activity. */
export async function touchThread(threadId: string) {
  await prisma.thread.update({ where: { id: threadId }, data: { lastMessageAt: new Date() } });
}
