import { getSession } from "@/lib/auth/session";
import { getLotteryData } from "@/lib/lottery/getData";
import { prisma } from "@/lib/prisma";
import { LoginForm } from "@/components/lottery/LoginForm";
import { AppShell } from "@/components/lottery/AppShell";

export default async function Home() {
  const session = await getSession();
  if (!session) return <LoginForm />;

  const [data, user] = await Promise.all([
    getLotteryData(session.storeId),
    prisma.user.findUnique({ where: { id: session.userId }, select: { email: true, role: true, disabled: true, storeId: true, platformAdmin: true } }),
  ]);

  if (!data) return <LoginForm />;
  // The cookie is signed for 30 days and cannot be withdrawn, so it is only a
  // claim. An account that has since been removed, switched off, or moved to
  // another store gets the sign-in screen, not the app.
  if (!user || user.disabled || user.storeId !== session.storeId) return <LoginForm />;

  // Role comes from the database rather than the cookie: a session minted
  // before a role change would otherwise keep the old access until it expired.
  return (
    <AppShell
      initialData={data}
      userEmail={user?.email || ""}
      role={user?.role ?? "CLERK"}
      platformAdmin={user?.platformAdmin ?? false}
    />
  );
}
