import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/auth/require";
import { hashPassword } from "@/lib/auth/password";
import { emailProblem, normalizeEmail, passwordProblem } from "@/lib/auth/users";

/**
 * Another login for a store that already exists.
 *
 * Owner's mode could stand a store up with its first owner and then had
 * nothing more to say: every login after that one had to be added from
 * inside that store, by somebody already signed into it. Which is no help
 * at all when the person who needs an account is the reason you are
 * there — and no help from a phone, where there is no terminal to fall
 * back to.
 *
 * Deliberately not the same thing as the staff screen inside a store.
 * That one is scoped to the store you are signed into; this one crosses
 * the boundary on purpose, which is why it asks whether you run the app
 * rather than whether you own a store.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/platform/stores/[id]/users">) {
  const { session, response } = await requirePlatformAdmin(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const store = await prisma.store.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!store) return NextResponse.json({ error: "No such store" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Expected a login to add" }, { status: 400 });

  const email = normalizeEmail(body.username);
  const password = String(body.password ?? "");
  const role = body.role === "CLERK" ? "CLERK" : "OWNER";

  const bad = emailProblem(email) ?? passwordProblem(password);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });

  /* A username is unique across the whole app, not per store, so the
     clash may be with an account in a store the caller is not looking
     at. Checked before anything is written, so the message names the
     real problem rather than a constraint violation. */
  const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (taken) return NextResponse.json({ error: `"${email}" is already a login on this app. Pick another.` }, { status: 409 });

  const user = await prisma.user.create({
    data: { email, passwordHash: hashPassword(password), role, storeId: store.id },
    select: { id: true, email: true, role: true },
  });

  return NextResponse.json({ user, store: { id: store.id, name: store.name } });
}
