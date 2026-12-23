/**
 * What the database would not take, said in words.
 *
 * This matters more than it looks. A form that saves itself tries again when
 * the server falls over, because that usually passes. A second tank with the
 * same number does not pass, however often it is sent, and left as a 500 it
 * would be retried for ever behind a message about the connection.
 */
export function refusal(e: unknown): { error: string; status: number } | null {
  const code = (e as { code?: unknown } | null)?.code;
  if (code === "P2002") return { error: "There is already one with that number or name.", status: 409 };
  if (code === "P2003") return { error: "Something picked here has since been deleted. Pick it again.", status: 409 };
  if (code === "P2025") return { error: "This was deleted on another device.", status: 404 };
  // The app was published before its database update was run. Nothing on the
  // screen can fix that, so it names what will.
  if (code === "P2021" || code === "P2022") {
    return { error: "This version of the app needs a database update that hasn't been run yet.", status: 503 };
  }
  return null;
}

export const ownedElsewhere = { error: "Something picked here isn't in this store.", status: 404 };
