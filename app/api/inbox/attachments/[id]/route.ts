import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";
import { threadScope } from "@/lib/inbox/access";
import { safeDisposition } from "@/lib/inbox/files";

// The one place `data` is ever selected.
//
// Authorised through the thread, not by id: an attachment id in a URL is a
// bearer token otherwise, and photos of till slips and bank movements are
// exactly the things that must not be readable by anyone who happens to have
// the link.
export async function GET(request: Request, ctx: RouteContext<"/api/inbox/attachments/[id]">) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const att = await prisma.attachment.findFirst({
    where: {
      id,
      message: { thread: threadScope(session.role, session.storeId, session.userId) },
    },
    select: { name: true, mimeType: true, data: true, kind: true },
  });
  if (!att || !att.data || att.kind === "RECORD") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const bytes = Buffer.from(att.data);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      // The stored mime type was checked against the file's own signature on
      // upload, so serving it back can't be used to have the browser treat an
      // upload as something it isn't.
      "Content-Type": att.mimeType || "application/octet-stream",
      "Content-Length": String(bytes.length),
      "Content-Disposition": safeDisposition(att.name || "attachment"),
      // Private: it is authorised per user, so no shared cache may keep it.
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
