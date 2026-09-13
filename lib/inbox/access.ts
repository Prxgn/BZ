import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/lib/auth/policy";

// Who sees which conversation, and which task.
//
// Expressed as Prisma `where` fragments rather than as a filter applied after
// the query, so a clerk's own request can never load a row it isn't allowed
// to see — not even briefly, and not into a count.

/**
 * Threads a person may read.
 *
 * An owner sees everything in their store: they are management, and the point
 * of the feature is that management can answer. A clerk sees the threads that
 * are with them, or that they started. There is no participant table because
 * a small store's messages are between one employee and management, and
 * inventing a general group-chat model would be building for a case that
 * doesn't exist.
 */
export function threadScope(role: Role, storeId: string, userId: string): Prisma.ThreadWhereInput {
  if (role === "OWNER") return { storeId };
  return { storeId, OR: [{ staffId: userId }, { createdById: userId }] };
}

/**
 * Tasks a person may see.
 *
 * Unassigned tasks are visible to every clerk on purpose: a store with one
 * person on shift is the normal case, and "restock the $5 slot" doesn't need
 * a name attached to get done.
 */
export function taskScope(role: Role, storeId: string, userId: string): Prisma.TaskWhereInput {
  if (role === "OWNER") return { storeId };
  return { storeId, OR: [{ assignedToId: userId }, { assignedToId: null }] };
}

/** A clerk may complete a task, and nothing else about it. */
export function clerkMayEditTask(field: string): boolean {
  return field === "status";
}
