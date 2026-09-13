import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { threadScope } from "@/lib/inbox/access";
import { buildRecordAttachments } from "@/lib/inbox/messages";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const threads = await prisma.thread.findMany({
    where: threadScope(session.role, session.storeId, session.userId),
    orderBy: { lastMessageAt: "desc" },
    take: 100,
    select: {
      id: true, subject: true, closed: true, lastMessageAt: true, taskId: true,
      staff: { select: { id: true, email: true } },
      createdBy: { select: { email: true } },
      _count: { select: { messages: true } },
    },
  });
  return NextResponse.json({ threads });
}

// Start a conversation. Both directions use this: a clerk raising something,
// or a manager asking about something.
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const subject = typeof body?.subject === "string" ? body.subject.trim().slice(0, 200) : "";
  const text = typeof body?.body === "string" ? body.body.trim().slice(0, 8000) : "";
  if (!subject) return NextResponse.json({ error: "Give it a subject" }, { status: 400 });

  const records = await buildRecordAttachments(session.storeId, body?.records);
  if ("error" in records) return NextResponse.json({ error: records.error }, { status: 400 });

  // A message with nothing in it is noise. Attachments count as content —
  // "here is the shift" is a complete thought.
  if (!text && records.rows.length === 0 && !body?.willAttachFile) {
    return NextResponse.json({ error: "Write something, or attach something" }, { status: 400 });
  }

  // Whose thread it is. A clerk can only ever open one about themselves; a
  // manager picks the staff member, and must pick one in their own store.
  let staffId: string | null = session.role === "OWNER" ? null : session.userId;
  if (session.role === "OWNER" && typeof body?.staffId === "string" && body.staffId) {
    const who = await prisma.user.findFirst({
      where: { id: body.staffId, storeId: session.storeId },
      select: { id: true },
    });
    if (!who) return NextResponse.json({ error: "That person isn't at this store" }, { status: 400 });
    staffId = who.id;
  }

  let taskId: string | null = null;
  if (typeof body?.taskId === "string" && body.taskId) {
    const task = await prisma.task.findFirst({
      where: { id: body.taskId, storeId: session.storeId },
      select: { id: true },
    });
    if (!task) return NextResponse.json({ error: "No such task" }, { status: 400 });
    taskId = task.id;
  }

  const thread = await prisma.thread.create({
    data: {
      storeId: session.storeId,
      subject,
      staffId,
      taskId,
      createdById: session.userId,
      messages: {
        create: {
          storeId: session.storeId,
          authorId: session.userId,
          body: text,
          attachments: records.rows.length ? { create: records.rows } : undefined,
          // Your own message is read by you the moment you send it, or your
          // own unread badge would count it.
          reads: { create: { userId: session.userId } },
        },
      },
    },
    select: { id: true, subject: true, messages: { select: { id: true } } },
  });

  return NextResponse.json({ id: thread.id, messageId: thread.messages[0]?.id ?? null }, { status: 201 });
}
