import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { taskScope, threadScope } from "@/lib/inbox/access";

// The notification centre in one request.
//
// A clerk opens the app on a counter between customers; this has to answer
// "is there anything for me?" without them navigating anywhere. So it returns
// counts plus just enough of each item to render a list, and nothing heavy —
// no message bodies, no attachment bytes.
export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  const threadWhere = threadScope(session.role, session.storeId, session.userId);
  const taskWhere = taskScope(session.role, session.storeId, session.userId);

  const [openTasks, threads, unreadRows] = await Promise.all([
    prisma.task.findMany({
      where: { ...taskWhere, status: "OPEN" },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
      take: 50,
      select: {
        id: true, title: true, detail: true, dueDate: true, status: true, createdAt: true,
        assignedTo: { select: { id: true, email: true } },
        createdBy: { select: { email: true } },
      },
    }),
    prisma.thread.findMany({
      where: threadWhere,
      orderBy: { lastMessageAt: "desc" },
      take: 50,
      select: {
        id: true, subject: true, closed: true, lastMessageAt: true, taskId: true,
        staff: { select: { id: true, email: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            body: true, createdAt: true,
            author: { select: { email: true } },
            _count: { select: { attachments: true } },
          },
        },
      },
    }),
    // Unread = a message in a visible thread, not written by me, with no read
    // row for me. Counted per thread so the list can show its own badge.
    //
    // The NULL case is load-bearing. A message keeps its text when its author
    // is removed from staff (authorId is set to NULL rather than cascading),
    // and `not: me` becomes `authorId <> 'me'` in SQL — which is NULL, not
    // true, for a NULL author. Without the explicit branch, a message from a
    // manager who has since left would never be counted as unread by anyone,
    // so nobody would be told it was there.
    prisma.message.groupBy({
      by: ["threadId"],
      where: {
        thread: threadWhere,
        OR: [{ authorId: null }, { authorId: { not: session.userId } }],
        reads: { none: { userId: session.userId } },
      },
      _count: { _all: true },
    }),
  ]);

  const unreadByThread = new Map(unreadRows.map((r) => [r.threadId, r._count._all]));

  return NextResponse.json({
    you: { id: session.userId, role: session.role },
    tasks: openTasks.map((t) => ({
      id: t.id,
      title: t.title,
      detail: t.detail,
      dueDate: t.dueDate,
      status: t.status,
      assignedTo: t.assignedTo,
      createdBy: t.createdBy?.email ?? null,
      createdAt: t.createdAt.toISOString(),
    })),
    threads: threads.map((t) => ({
      id: t.id,
      subject: t.subject,
      closed: t.closed,
      taskId: t.taskId,
      staff: t.staff,
      lastMessageAt: t.lastMessageAt.toISOString(),
      unread: unreadByThread.get(t.id) ?? 0,
      preview: t.messages[0]
        ? {
            body: t.messages[0].body.slice(0, 140),
            author: t.messages[0].author?.email ?? "someone",
            attachments: t.messages[0]._count.attachments,
            at: t.messages[0].createdAt.toISOString(),
          }
        : null,
    })),
    unreadTotal: [...unreadByThread.values()].reduce((a, b) => a + b, 0),
    openTaskCount: openTasks.length,
  });
}
