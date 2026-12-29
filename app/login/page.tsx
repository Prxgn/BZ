import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { LoginForm } from "@/components/lottery/LoginForm";
import { actingStore } from "@/lib/auth/acting";
import { databaseReady, readinessMessage } from "@/lib/db/ready";
import { NeedsDatabaseUpdate } from "@/components/NeedsDatabaseUpdate";

export const metadata: Metadata = { title: "Sign in — Dawn POS" };

/**
 * The sign-in form at an address of its own.
 *
 * On the company's domain the front page is public, so the form needs
 * somewhere to live that the public page can link to. On every other
 * address the front page still IS the form, and this is merely a second
 * way to reach it.
 *
 * Somebody already signed in is sent to the app. That is also how signing
 * in from here finishes: the form reloads the page it is on, and the reload
 * lands in this branch.
 *
 * "Signed in" is decided the way the front page decides it — the live row,
 * not the cookie. Redirecting on the cookie alone would trap an account
 * that has since been switched off: the front page would show it the
 * public page, whose link leads here, which would send it straight back.
 */
export default async function LoginPage() {
  const ready = await databaseReady();
  if (!ready.ok) return <NeedsDatabaseUpdate message={readinessMessage(ready)} />;

  const session = await getSession();
  if (!session) return <LoginForm />;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { disabled: true, storeId: true, platformAdmin: true },
  });
  if (!user || user.disabled) return <LoginForm />;
  if (!actingStore(user, session.storeId)) return <LoginForm />;

  redirect("/");
}
