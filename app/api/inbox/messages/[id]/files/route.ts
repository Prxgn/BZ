import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { decodeFile, MAX_FILES_PER_MESSAGE } from "@/lib/inbox/files";
import { threadScope } from "@/lib/inbox/access";

// One file per request.
//
// Not a batch, on purpose: base64 inflates a payload by a third and the
// platform caps a request at a few megabytes, so three phone photos in one
// call would fail at the edge — before any of this code could explain why.
// The client posts them in a loop and shows each one land.
export async function POST(request: Request, ctx: RouteContext<"/api/inbox/messages/[id]/files">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { id } = await ctx.params;
  // Reachable only through a thread this person can see, and only on their
  // own message — attaching a file to somebody else's message would let it
  // appear over their name.
  const message = await prisma.message.findFirst({
    where: { id, authorId: session.userId, thread: threadScope(session.role, session.storeId, session.userId) },
    select: { id: true, _count: { select: { attachments: true } } },
  });
  if (!message) return NextResponse.json({ error: "No such message" }, { status: 404 });

  if (message._count.attachments >= MAX_FILES_PER_MESSAGE) {
    return NextResponse.json(
      { error: `A message can hold ${MAX_FILES_PER_MESSAGE} attachments. Send another.` },
      { status: 409 }
    );
  }

  const body = await request.json().catch(() => null);
  const decoded = decodeFile(body);
  if ("error" in decoded) return NextResponse.json({ error: decoded.error }, { status: 400 });
  const { file } = decoded;

  const saved = await prisma.attachment.create({
    data: {
      messageId: message.id,
      kind: file.kind,
      name: file.name,
      mimeType: file.mimeType,
      sizeBytes: file.bytes.length,
      data: new Uint8Array(file.bytes),
    },
    select: { id: true, kind: true, name: true, mimeType: true, sizeBytes: true },
  });

  return NextResponse.json(saved, { status: 201 });
}
