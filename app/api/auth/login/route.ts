import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { setSessionCookie } from "@/lib/auth/session";
import { checkRate, clientKey, recordFailure, recordSuccess } from "@/lib/auth/rateLimit";
import { databaseReady, readinessMessage } from "@/lib/db/ready";

export async function POST(request: Request) {
  // Login does not go through requireSession, so it checks for itself.
  // Otherwise somebody signs in fine and hits the wall one click later.
  const ready = await databaseReady();
  if (!ready.ok) {
    return NextResponse.json({ error: readinessMessage(ready) }, { status: 503, headers: { "Retry-After": "15" } });
  }

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }

  // Throttle per source address and per account, so neither one address
  // grinding many accounts nor many addresses grinding one account runs free.
  const ipKey = clientKey(request, "login");
  const acctKey = `acct:${email}`;

  for (const key of [ipKey, acctKey]) {
    const rate = checkRate(key);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many attempts. Try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minutes.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }
  }

  const user = await prisma.user.findUnique({ where: { email } });
  // A disabled account is treated exactly like a wrong password, including
  // the throttling. Saying "this account is disabled" would confirm to an
  // outsider that the name is real.
  if (!user || user.disabled || !verifyPassword(password, user.passwordHash)) {
    recordFailure(ipKey);
    const rate = recordFailure(acctKey);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many attempts. Try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minutes.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }
    // Same message whether the account exists or the password was wrong —
    // distinguishing them tells an attacker which emails are real.
    return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
  }

  recordSuccess(ipKey);
  recordSuccess(acctKey);

  await setSessionCookie({ userId: user.id, storeId: user.storeId, role: user.role });
  return NextResponse.json({ ok: true });
}
