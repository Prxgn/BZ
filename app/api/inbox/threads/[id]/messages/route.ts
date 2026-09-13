import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { threadScope } from "@/lib/inbox/access";
import { buildRecordAttachments, touchThread } from "@/lib/inbox/messages";

export async function POST(request: Request, ctx: RouteContext<"/api/inbox/threads/[id]/messages">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const thread = await prisma.thread.findFirst({
    where: { id, ...threadScope(session.role, session.storeId, session.userId) },
    select: { id: true, closed: true },
  });
  if (!thread) return NextResponse.json({ error: "No such conversation" }, { status: 404 });
  if (thread.closed) return NextResponse.json({ error: "That conversation is closed" }, { status: 409 });

  const body = await request.json().catch(() => null);
  const text = typeof body?.body === "string" ? body.body.trim().slice(0, 8000) : "";

  const records = await buildRecordAttachments(session.storeId, body?.records);
  if ("error" in records) return NextResponse.json({ error: records.error }, { status: 400 });

  if (!text && records.rows.length === 0 && !body?.willAttachFile) {
    return NextResponse.json({ error: "Write something, or attach something" }, { status: 400 });
  }

  const message = await prisma.message.create({
    data: {
      threadId: thread.id,
      storeId: session.storeId,
      authorId: session.userId,
      body: text,
      attachments: records.rows.length ? { create: records.rows } : undefined,
      reads: { create: { userId: session.userId } },
    },
    select: { id: true },
  });
  await touchThread(thread.id);

  return NextResponse.json({ id: message.id }, { status: 201 });
}
