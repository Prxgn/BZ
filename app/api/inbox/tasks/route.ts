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

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const status = new URL(request.url).searchParams.get("status");
  const tasks = await prisma.task.findMany({
    where: {
      ...taskScope(session.role, session.storeId, session.userId),
      ...(status === "OPEN" || status === "DONE" || status === "CANCELLED" ? { status } : {}),
    },
    orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
    take: 200,
    select: SELECT,
  });
  return NextResponse.json({ tasks });
}

// Only management sets work. A clerk creating their own tasks would be
// harmless but the list is management's instrument — if anyone can add to it,
// "what am I supposed to do today" stops having one answer.
export async function POST(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;
  if (session.role !== "OWNER") {
    return NextResponse.json({ error: "Only a manager can add tasks" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 200) : "";
  const detail = typeof body?.detail === "string" ? body.detail.trim().slice(0, 4000) : "";
  const dueDate = typeof body?.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? body.dueDate : null;
  if (!title) return NextResponse.json({ error: "Give the task a title" }, { status: 400 });

  // An assignee must be someone in this store, or nobody. Accepting a foreign
  // id would put a task on a person the owner can't see.
  let assignedToId: string | null = null;
  if (typeof body?.assignedToId === "string" && body.assignedToId) {
    const who = await prisma.user.findFirst({
      where: { id: body.assignedToId, storeId: session.storeId },
      select: { id: true },
    });
    if (!who) return NextResponse.json({ error: "That person isn't at this store" }, { status: 400 });
    assignedToId = who.id;
  }

  const task = await prisma.task.create({
    data: { storeId: session.storeId, title, detail, dueDate, assignedToId, createdById: session.userId },
    select: SELECT,
  });
  return NextResponse.json(task, { status: 201 });
}
