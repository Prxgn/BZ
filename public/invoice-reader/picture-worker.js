/* Opens the pictures a browser cannot: HEIC/HEIF, which is what iPhones and
   some Androids take, and TIFF, which is what office scanners make. Written for
   this app; the decoders it loads are other people's (see README.md).

   A worker of its own because the policy lets compiled code start only in the
   reader's files, and because opening a phone photo would freeze the page.

   In:  { kind: "heif" | "tiff", buffer }
   Out: { pages: [{ width, height, data }] } or { error: "load" | "decode" } */

const load = (...files) => {
  try { importScripts(...files); } catch { throw "load"; }
};

async function heif(buffer) {
  load("libheif.js");
  // A failure to fetch the compiled half is a bad connection, not a bad photo.
  let wasmBinary;
  try {
    const res = await fetch("libheif.wasm");
    if (!res.ok) throw 0;
    wasmBinary = await res.arrayBuffer();
  } catch { throw "load"; }
  // It says it is ready before it has returned, so it cannot be named in that call.
  let ready;
  const started = new Promise((done, fail) => { ready = { onRuntimeInitialized: done, onAbort: fail }; });
  const lib = self.libheif({ wasmBinary, ...ready });
  await started;
  const images = new lib.HeifDecoder().decode(new Uint8Array(buffer));
  // A burst or a live photo holds several; the primary is the one that was seen.
  const image = images.find((i) => i.is_primary && i.is_primary()) || images[0];
  if (!image) throw "decode";
  const width = image.get_width(), height = image.get_height();
  // Turned the right way up by the decoder, which reads the rotation itself.
  const out = { data: new Uint8ClampedArray(width * height * 4), width, height };
  await new Promise((done, fail) => image.display(out, (ok) => (ok ? done() : fail("decode"))));
  return [out];
}

function tiff(buffer) {
  self.window = self; // UTIF looks there for an optional colour table
  load("pako_inflate.min.js", "UTIF.js");
  const pages = [];
  for (const page of self.UTIF.decode(buffer)) {
    if (!page.t256 || (page.t254 && page.t254[0] & 1)) continue; // no picture, or only a thumbnail
    self.UTIF.decodeImage(buffer, page);
    if (!page.width || !page.height || !page.data) continue;
    const rgba = self.UTIF.toRGBA8(page);
    pages.push({ width: page.width, height: page.height, data: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, page.width * page.height * 4) });
  }
  if (!pages.length) throw "decode";
  return pages;
}

self.onmessage = async ({ data: { kind, buffer } }) => {
  try {
    const pages = kind === "tiff" ? tiff(buffer) : await heif(buffer);
    self.postMessage({ pages }, [...new Set(pages.map((p) => p.data.buffer))]);
  } catch (e) {
    self.postMessage({ error: e === "load" ? "load" : "decode" });
  }
};
