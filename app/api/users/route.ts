import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/auth/require";
import { hashPassword } from "@/lib/auth/password";
import { emailProblem, normalizeEmail, parseRole, passwordProblem, publicUser } from "@/lib/auth/users";

const SELECT = {
  id: true,
  email: true,
  role: true,
  disabled: true,
  unblurLockedModules: true,
  createdAt: true,
} as const;

// The staff list for one store.
//
// Scoped to session.storeId rather than filtered client-side: an owner must
// not be able to see, let alone name, an account belonging to another store.
export async function GET(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const users = await prisma.user.findMany({
    where: { storeId: session.storeId },
    select: SELECT,
    orderBy: [{ disabled: "asc" }, { role: "asc" }, { email: "asc" }],
  });

  return NextResponse.json({ users: users.map(publicUser), youAre: session.userId });
}

export async function POST(request: Request) {
  const { session, response } = await requireOwner(request);
  if (!session) return response;

  const body = await request.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  const password = typeof body?.password === "string" ? body.password : "";
  const role = parseRole(body?.role) ?? "CLERK";

  const bad = emailProblem(email) ?? passwordProblem(password);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });

  // Email is unique across the whole app, so a clash may be with an account
  // in a store this owner can't see. The message says the name is taken and
  // nothing else — naming the other store would leak who else uses the app.
  const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (taken) {
    return NextResponse.json({ error: `"${email}" is already taken. Pick another.` }, { status: 409 });
  }

  const created = await prisma.user.create({
    data: {
      email,
      passwordHash: hashPassword(password),
      role,
      storeId: session.storeId,
    },
    select: SELECT,
  });

  return NextResponse.json(publicUser(created), { status: 201 });
}
