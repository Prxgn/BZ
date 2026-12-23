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

/**
 * Give a login owner's mode, or take it away.
 *
 * The bootstrap stays a script — the first one has to be granted by
 * whoever holds the database credentials, because otherwise there is
 * nobody to grant it. After that, refusing to let an existing owner's-mode
 * account promote a second one buys nothing: it can already create stores
 * and put an OWNER login into every one of them, which is the same power
 * by a longer route. What it costs is real — a second main account, or a
 * replacement for one whose password is out, needs a terminal and the
 * live database, and that is not something to need from a phone.
 *
 * Two refusals, both about being locked out rather than about security:
 * the last one cannot be taken away, and nobody can take away their own —
 * one tap would otherwise end the session making the tap.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/platform/stores/[id]/users">) {
  const { session, response } = await requirePlatformAdmin(request);
  if (!session) return response;

  const { id } = await ctx.params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const userId = typeof body?.userId === "string" ? body.userId : "";
  if (!userId || typeof body?.platformAdmin !== "boolean") {
    return NextResponse.json({ error: "Expected a login and whether it runs the app" }, { status: 400 });
  }
  const on = body.platformAdmin;

  // Scoped to the store in the path, so an id from elsewhere finds nothing
  // even though this route is allowed to cross stores.
  const user = await prisma.user.findFirst({
    where: { id: userId, storeId: id },
    select: { id: true, email: true, role: true, platformAdmin: true, disabled: true },
  });
  if (!user) return NextResponse.json({ error: "No such login in that store" }, { status: 404 });

  if (user.platformAdmin === on) {
    return NextResponse.json({ user: { id: user.id, email: user.email, platformAdmin: on } });
  }

  if (on) {
    /* A clerk is somebody who may see the lottery and nothing else. Owner's
       mode would hand them every store's books, which is not a promotion
       anyone means to make from this screen by accident. */
    if (user.role !== "OWNER") {
      return NextResponse.json({ error: `${user.email} is a clerk. Make them an owner of their store first.` }, { status: 409 });
    }
    if (user.disabled) {
      return NextResponse.json({ error: `${user.email} is switched off.` }, { status: 409 });
    }
  } else {
    if (user.id === session.userId) {
      return NextResponse.json({ error: "You can't take owner's mode off yourself — that would end this session." }, { status: 409 });
    }
    const others = await prisma.user.count({ where: { platformAdmin: true, id: { not: user.id }, disabled: false } });
    if (others === 0) {
      return NextResponse.json(
        { error: `${user.email} is the last account that runs this app. Give another one owner's mode first.` },
        { status: 409 }
      );
    }
  }

  await prisma.user.update({ where: { id: user.id }, data: { platformAdmin: on } });
  return NextResponse.json({ user: { id: user.id, email: user.email, platformAdmin: on } });
}
