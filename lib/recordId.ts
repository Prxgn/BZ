/**
 * An id chosen by the form rather than by the database.
 *
 * A form that saves itself has to be able to send the same record twice: the
 * first answer may simply never arrive. If the database named the record,
 * the second send would be a second purchase. Named here, before anything is
 * sent, it is the same purchase however many times it goes.
 *
 * The shape is its own so that nothing else can be mistaken for one. An id
 * in any other shape is ignored on the way in, as it always was.
 */
export function newRecordId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return "r" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function recordId(raw: unknown): string | null {
  return typeof raw === "string" && /^r[0-9a-f]{32}$/.test(raw) ? raw : null;
}
