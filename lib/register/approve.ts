import { checkManagerPin } from "@/lib/auth/managerPin";
import { approvesAlone } from "./person";
import type { Who } from "./server";

/* ---------------------------------------------------------
   Who may approve what a cashier may not do alone: a return, a void, a
   deep discount, a price level marked manager, a new item.

   One rule for all of them, so a manager is a manager everywhere: the
   owner's login, an employee marked a manager who is signed in to ring,
   or the store's manager PIN.
--------------------------------------------------------- */

export type Approval = { ok: true; by: string } | { ok: false; status: number; error: string };

export async function approval(storeId: string, who: Who, rawPin: unknown): Promise<Approval> {
  const alone = approvesAlone(who);
  if (alone !== null) return { ok: true, by: alone };
  const pin = await checkManagerPin(storeId, rawPin);
  if (!pin.ok) return { ok: false, status: pin.status, error: pin.error };
  return { ok: true, by: "manager PIN" };
}
