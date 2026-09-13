// What may be attached to a message, and how big.
//
// Files live in Postgres for now. That is a deliberate, temporary choice: the
// app stores no files anywhere else yet, and a photo of a till slip or a void
// receipt is worth more to a store than the tidiness of object storage. The
// constraints below are what make it survivable, and moving to S3 or Vercel
// Blob later means changing where `data` is written — everything else,
// including the download route's contract, stays.
//
// The `data` column is never selected except by the download route. A list of
// twenty messages that each pulled a megabyte of image bytes would be slow in
// a way that looks like the app being broken.

/** Per file. A phone photo downscaled client-side lands well under this. */
export const MAX_FILE_BYTES = 1_500_000;

/** Files arrive one request each: base64 inflates by a third, and the
 *  platform's request ceiling is a few megabytes, so batching several full-size
 *  photos into one call would fail at the edge rather than in our code. */
export const MAX_FILES_PER_MESSAGE = 8;

export const ALLOWED_MIME: Record<string, { ext: string; kind: "IMAGE" | "FILE" }> = {
  "image/jpeg": { ext: "jpg", kind: "IMAGE" },
  "image/png": { ext: "png", kind: "IMAGE" },
  "image/webp": { ext: "webp", kind: "IMAGE" },
  "image/heic": { ext: "heic", kind: "IMAGE" },
  "application/pdf": { ext: "pdf", kind: "FILE" },
  "text/plain": { ext: "txt", kind: "FILE" },
  "text/csv": { ext: "csv", kind: "FILE" },
};

export interface DecodedFile {
  name: string;
  mimeType: string;
  kind: "IMAGE" | "FILE";
  bytes: Buffer;
}

/**
 * Decode and check one uploaded file.
 *
 * The declared mime type is checked against the first bytes of the file for
 * the formats that have a recognisable signature. A browser will happily
 * label anything as image/jpeg, and the download route serves the type back
 * as a Content-Type header — so trusting the label would let an upload decide
 * how the browser interprets it later.
 */
export function decodeFile(input: unknown): { file: DecodedFile } | { error: string } {
  if (!input || typeof input !== "object") return { error: "No file" };
  const raw = input as Record<string, unknown>;

  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 160) : "";
  const mimeType = typeof raw.mimeType === "string" ? raw.mimeType.toLowerCase() : "";
  const b64 = typeof raw.dataBase64 === "string" ? raw.dataBase64 : "";

  if (!name) return { error: "That file has no name" };
  const allowed = ALLOWED_MIME[mimeType];
  if (!allowed) {
    return { error: `${mimeType || "That file type"} can't be attached. Photos, PDFs, and CSV or text files can.` };
  }
  if (!b64) return { error: "That file was empty" };

  // Base64 is 4 characters per 3 bytes, so the encoded length bounds the
  // decoded size — checked before decoding so an oversized payload is never
  // materialised in memory.
  if (Math.floor((b64.length * 3) / 4) > MAX_FILE_BYTES + 1024) {
    return { error: `Files have to be under ${Math.round(MAX_FILE_BYTES / 100000) / 10} MB. Try a photo instead of a scan.` };
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(b64, "base64");
  } catch {
    return { error: "That file couldn't be read" };
  }
  if (bytes.length === 0) return { error: "That file was empty" };
  if (bytes.length > MAX_FILE_BYTES) {
    return { error: `Files have to be under ${Math.round(MAX_FILE_BYTES / 100000) / 10} MB.` };
  }
  if (!signatureMatches(mimeType, bytes)) {
    return { error: `That file isn't really a ${allowed.ext.toUpperCase()}.` };
  }

  return { file: { name, mimeType, kind: allowed.kind, bytes } };
}

function signatureMatches(mimeType: string, b: Buffer): boolean {
  const starts = (...sig: number[]) => sig.every((byte, i) => b[i] === byte);
  switch (mimeType) {
    case "image/jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "image/png":
      return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "image/webp":
      return starts(0x52, 0x49, 0x46, 0x46) && b.subarray(8, 12).toString("ascii") === "WEBP";
    case "image/heic":
      // ISO-BMFF: bytes 4..8 are "ftyp", the brand follows.
      return b.subarray(4, 8).toString("ascii") === "ftyp";
    case "application/pdf":
      return starts(0x25, 0x50, 0x44, 0x46); // %PDF
    case "text/plain":
    case "text/csv":
      // Text has no signature. Reject anything with a NUL byte in the first
      // kilobyte, which is what a binary file mislabelled as text looks like.
      return !b.subarray(0, 1024).includes(0x00);
    default:
      return false;
  }
}

/**
 * A Content-Disposition value that can't be used to smuggle a header.
 * Filenames come from a phone and can contain anything at all.
 */
export function safeDisposition(name: string): string {
  const ascii = name.replace(/[^\w.\- ]/g, "_").slice(0, 120) || "attachment";
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
