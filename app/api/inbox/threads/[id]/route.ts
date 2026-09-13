import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { threadScope } from "@/lib/inbox/access";
import { MESSAGE_SELECT } from "@/lib/inbox/messages";

export async function GET(request: Request, ctx: RouteContext<"/api/inbox/threads/[id]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const thread = await prisma.thread.findFirst({
    where: { id, ...threadScope(session.role, session.storeId, session.userId) },
    select: {
      id: true, subject: true, closed: true, taskId: true, createdAt: true,
      staff: { select: { id: true, email: true } },
      createdBy: { select: { email: true } },
      task: { select: { id: true, title: true, status: true } },
      messages: { orderBy: { createdAt: "asc" }, select: MESSAGE_SELECT },
    },
  });
  if (!thread) return NextResponse.json({ error: "No such conversation" }, { status: 404 });

  return NextResponse.json({
    ...thread,
    createdAt: thread.createdAt.toISOString(),
    messages: thread.messages.map((m) => ({
      ...m,
      createdAt: m.createdAt.toISOString(),
      mine: m.author?.id === session.userId,
      attachments: m.attachments.map((a) => ({
        ...a,
        // The snapshot is stored as JSON text; parsed here so the client
        // doesn't have to know that.
        record: a.snapshot ? safeParse(a.snapshot) : null,
        snapshot: undefined,
      })),
    })),
  });
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

// Closing a conversation is management's call — a clerk closing the thread
// they raised would end the exchange before it was answered.
export async function PATCH(request: Request, ctx: RouteContext<"/api/inbox/threads/[id]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  if (session.role !== "OWNER") {
    return NextResponse.json({ error: "Only a manager can close a conversation" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const thread = await prisma.thread.findFirst({ where: { id, storeId: session.storeId }, select: { id: true } });
  if (!thread) return NextResponse.json({ error: "No such conversation" }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (typeof body?.closed !== "boolean") return NextResponse.json({ error: "Nothing to change" }, { status: 400 });

  await prisma.thread.update({ where: { id: thread.id }, data: { closed: body.closed } });
  return NextResponse.json({ ok: true, closed: body.closed });
}
