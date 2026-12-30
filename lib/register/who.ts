import { prisma } from "@/lib/prisma";
import { ringingNow } from "./personAdmin";
import type { Who } from "./server";

/** Who is on the till, by the name a receipt prints: the employee who
    signed in with their PIN if one has, and otherwise the login. The role
    is always the login's — a PIN names a person and grants nothing. */
export async function whoIs(session: { userId: string; storeId: string; role: "OWNER" | "CLERK" }): Promise<Who> {
  const [user, person] = await Promise.all([prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } }), ringingNow(session.storeId)]);
  const login = user?.email ?? "";
  return { userId: session.userId, cashier: person?.name ?? login, role: session.role, login, ringing: person };
}
