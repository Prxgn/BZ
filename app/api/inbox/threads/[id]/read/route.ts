import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { threadScope } from "@/lib/inbox/access";

// Marking a conversation read. Idempotent by construction: MessageRead is
// unique on (messageId, userId) and createMany skips duplicates, so opening a
// thread twice writes nothing the second time.
export async function POST(request: Request, ctx: RouteContext<"/api/inbox/threads/[id]/read">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const thread = await prisma.thread.findFirst({
    where: { id, ...threadScope(session.role, session.storeId, session.userId) },
    select: { id: true },
  });
  if (!thread) return NextResponse.json({ error: "No such conversation" }, { status: 404 });

  const unread = await prisma.message.findMany({
    where: { threadId: thread.id, reads: { none: { userId: session.userId } } },
    select: { id: true },
  });
  if (unread.length > 0) {
    await prisma.messageRead.createMany({
      data: unread.map((m) => ({ messageId: m.id, userId: session.userId })),
      skipDuplicates: true,
    });
  }
  return NextResponse.json({ ok: true, marked: unread.length });
}
