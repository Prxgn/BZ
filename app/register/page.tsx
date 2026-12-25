import type { Metadata, Viewport } from "next";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { LoginForm } from "@/components/lottery/LoginForm";
import { actingStore } from "@/lib/auth/acting";
import { databaseReady, readinessMessage } from "@/lib/db/ready";
import { NeedsDatabaseUpdate } from "@/components/NeedsDatabaseUpdate";
import { RegisterApp } from "@/components/register/RegisterApp";

export const metadata: Metadata = { title: "Register — Ticket Ledger" };
// A till is not pinch-zoomed. Double-tapping a key twice quickly must ring
// it twice, not zoom the page.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false };

/**
 * The register, on its own page.
 *
 * Its own address so it can be left open on the machine at the counter —
 * bookmarked, or opened full-screen — without the back office's sidebar
 * around it. Signed in the same way and held to the same rules as the
 * rest of the app: the database has to be the one this version was built
 * for, the account has to still exist, and it may only name the store it
 * belongs to unless owner's mode says otherwise.
 */
export default async function RegisterPage() {
  const ready = await databaseReady();
  if (!ready.ok) return <NeedsDatabaseUpdate message={readinessMessage(ready)} />;

  const session = await getSession();
  if (!session) return <LoginForm />;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { disabled: true, storeId: true, platformAdmin: true, store: { select: { name: true } } },
  });
  if (!user || user.disabled) return <LoginForm />;
  const acting = actingStore(user, session.storeId);
  if (!acting) return <LoginForm />;

  return <RegisterApp visitingFrom={acting.visiting ? user.store.name : null} />;
}
