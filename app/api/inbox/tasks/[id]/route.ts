import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { taskScope } from "@/lib/inbox/access";

const SELECT = {
  id: true, title: true, detail: true, dueDate: true, status: true, createdAt: true, doneAt: true,
  assignedTo: { select: { id: true, email: true } },
  createdBy: { select: { email: true } },
  doneBy: { select: { email: true } },
} as const;

export async function PATCH(request: Request, ctx: RouteContext<"/api/inbox/tasks/[id]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { id } = await ctx.params;
  // Scoped by the same rule that decides visibility, so a clerk can't reach a
  // task belonging to someone else by pasting its id.
  const task = await prisma.task.findFirst({
    where: { id, ...taskScope(session.role, session.storeId, session.userId) },
    select: { id: true, status: true },
  });
  if (!task) return NextResponse.json({ error: "No such task" }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  const isOwner = session.role === "OWNER";
  const fields = Object.keys(body);
  // Ticking a task off is the clerk's whole interaction with it. Retitling,
  // reassigning or moving the date is management's.
  if (!isOwner && fields.some((f) => f !== "status")) {
    return NextResponse.json({ error: "You can mark a task done, but not change it" }, { status: 403 });
  }

  const data: Record<string, unknown> = {};

  if ("status" in body) {
    const status = body.status;
    if (status !== "OPEN" && status !== "DONE" && status !== "CANCELLED") {
      return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    }
    data.status = status;
    // Who finished it and when, recorded once. Reopening clears it so a task
    // never claims to have been completed by someone at a time it wasn't.
    data.doneAt = status === "DONE" ? new Date() : null;
    data.doneById = status === "DONE" ? session.userId : null;
  }
  if (isOwner) {
    if (typeof body.title === "string") {
      const title = body.title.trim().slice(0, 200);
      if (!title) return NextResponse.json({ error: "Give the task a title" }, { status: 400 });
      data.title = title;
    }
    if (typeof body.detail === "string") data.detail = body.detail.trim().slice(0, 4000);
    if ("dueDate" in body) {
      data.dueDate =
        typeof body.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? body.dueDate : null;
    }
    if ("assignedToId" in body) {
      if (!body.assignedToId) data.assignedToId = null;
      else {
        const who = await prisma.user.findFirst({
          where: { id: String(body.assignedToId), storeId: session.storeId },
          select: { id: true },
        });
        if (!who) return NextResponse.json({ error: "That person isn't at this store" }, { status: 400 });
        data.assignedToId = who.id;
      }
    }
  }

  if (Object.keys(data).length === 0) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });

  const updated = await prisma.task.update({ where: { id: task.id }, data, select: SELECT });
  return NextResponse.json(updated);
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/inbox/tasks/[id]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  if (session.role !== "OWNER") {
    return NextResponse.json({ error: "Only a manager can remove a task" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const task = await prisma.task.findFirst({ where: { id, storeId: session.storeId }, select: { id: true } });
  if (!task) return NextResponse.json({ error: "No such task" }, { status: 404 });
  await prisma.task.delete({ where: { id: task.id } });
  return NextResponse.json({ ok: true });
}
