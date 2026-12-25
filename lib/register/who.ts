import { prisma } from "@/lib/prisma";
import type { Who } from "./server";

/** Who is on the till: the login, by the name a receipt prints. */
export async function whoIs(session: { userId: string; role: "OWNER" | "CLERK" }): Promise<Who> {
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
  return { userId: session.userId, cashier: user?.email ?? "", role: session.role };
}
