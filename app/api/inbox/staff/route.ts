import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth/require";

export async function GET(request: Request) {
  const { session, response } = await requireSession(request);
  if (!session) return response;

  // A clerk needs to know who is at the store to address a message; they do
  // not need roles, flags, or whether an account is switched off. An owner
  // gets the role so their pickers can say who is management.
  const users = await prisma.user.findMany({
    where: { storeId: session.storeId, disabled: false },
    orderBy: [{ role: "asc" }, { email: "asc" }],
    select: { id: true, email: true, role: session.role === "OWNER" },
  });
  return NextResponse.json({ staff: users });
}
