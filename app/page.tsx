import { getSession } from "@/lib/auth/session";
import { getLotteryData } from "@/lib/lottery/getData";
import { prisma } from "@/lib/prisma";
import { LoginForm } from "@/components/lottery/LoginForm";
import { AppShell } from "@/components/lottery/AppShell";
import { actingStore } from "@/lib/auth/acting";

export default async function Home() {
  const session = await getSession();
  if (!session) return <LoginForm />;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      email: true,
      role: true,
      disabled: true,
      storeId: true,
      platformAdmin: true,
      store: { select: { name: true } },
    },
  });

  // The cookie is signed for 30 days and cannot be withdrawn, so it is only a
  // claim. An account that has since been removed or switched off gets the
  // sign-in screen, not the app.
  if (!user || user.disabled) return <LoginForm />;

  /* And it may only name the store it belongs to, unless owner's mode is on
     — which is read here out of the live row, not out of the cookie. The
     page is rendered for whichever store that resolves to. */
  const acting = actingStore(user, session.storeId);
  if (!acting) return <LoginForm />;

  const data = await getLotteryData(acting.storeId);
  if (!data) return <LoginForm />;

  // Role comes from the database rather than the cookie: a session minted
  // before a role change would otherwise keep the old access until it expired.
  return (
    <AppShell
      initialData={data}
      userEmail={user.email || ""}
      role={user.role ?? "CLERK"}
      platformAdmin={user.platformAdmin ?? false}
      /* Named so the banner can say which books are open and offer the way
         back. Only ever set in owner's mode. */
      visitingFrom={acting.visiting ? user.store.name : null}
      homeStoreId={user.storeId}
    />
  );
}
