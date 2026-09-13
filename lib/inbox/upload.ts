"use client";

import { MAX_FILE_BYTES } from "./files";

// Getting a phone photo into a 1.5 MB budget.
//
// A modern phone camera produces 3–6 MB per shot, so uploading what the file
// picker hands over would fail the size check on almost every real photo —
// and the person would read that as the app refusing to accept a photo at
// all. Shrinking it first is the difference between a feature that works at a
// counter and one that only works with screenshots.
//
// A till slip or a void receipt is text on paper: 1600px on the long edge is
// plenty to read it, and re-encoding at that size lands around 200–400 KB.
// Non-images pass through untouched, since there is nothing safe to do to a
// PDF client-side.

const MAX_EDGE = 1600;
const QUALITY = 0.75;

export interface PreparedFile {
  name: string;
  mimeType: string;
  dataBase64: string;
  bytes: number;
}

export async function prepareFile(file: File): Promise<{ file: PreparedFile } | { error: string }> {
  const isImage = file.type.startsWith("image/");

  if (!isImage) {
    if (file.size > MAX_FILE_BYTES) {
      return { error: `${file.name} is too big. Files have to be under 1.5 MB.` };
    }
    return {
      file: {
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        dataBase64: await toBase64(file),
        bytes: file.size,
      },
    };
  }

  // HEIC can't be decoded by canvas in most browsers. If the shrink fails,
  // fall back to sending the original — the server will accept it if it's
  // small enough and explain itself if not.
  const shrunk = await shrink(file).catch(() => null);
  const chosen = shrunk && shrunk.size < file.size ? shrunk : file;

  if (chosen.size > MAX_FILE_BYTES) {
    return {
      error: `${file.name} is still ${(chosen.size / 1_000_000).toFixed(1)} MB after shrinking. Try a photo rather than a scan.`,
    };
  }

  return {
    file: {
      name: renameTo(file.name, chosen === shrunk ? "jpg" : null),
      mimeType: chosen === shrunk ? "image/jpeg" : file.type,
      dataBase64: await toBase64(chosen),
      bytes: chosen.size,
    },
  };
}

async function shrink(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", QUALITY));
}

function renameTo(name: string, ext: string | null): string {
  if (!ext) return name;
  return name.replace(/\.[^.]+$/, "") + "." + ext;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const result = String(reader.result);
      // Drop the "data:mime;base64," prefix — the server wants the payload.
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.readAsDataURL(blob);
  });
}
