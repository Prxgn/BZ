The invoice reader's engine, served by the app itself so that scanning needs
no outside service and the content policy can stay at 'self'.

| File | From |
| --- | --- |
| tesseract.min.js, worker.min.js | tesseract.js 5.1.1 |
| tesseract-core-*.js, .wasm | tesseract.js-core 5.1.1 (simd for current devices, plain for old ones) |
| eng.traineddata.gz | @tesseract.js-data/eng 1.0.0, 4.0.0_best_int |
| pdf.min.js, pdf.worker.min.js | pdfjs-dist 3.11.174 |
| libheif.js, libheif.wasm | libheif-js 1.23.7, for HEIC and HEIF photos |
| UTIF.js | utif2 4.1.0, for TIFF scans |
| pako_inflate.min.js | pako 1.0.11, which UTIF.js needs |
| picture-worker.js | written for this app; loads the three above |

The first four rows are Apache-2.0; see LICENSE.txt. libheif is LGPL-3.0
(LICENSE-libheif.txt): keep it as its own unmodified files, as here, and do not
bundle it into the app's code. UTIF and pako are MIT (LICENSE-utif.txt,
LICENSE-pako.txt). All are unmodified. The HEIC and TIFF files are fetched only
when such a picture is chosen and the browser cannot open it. Used by lib/invoices/scan/reader.js.
The accuracy was measured on exactly these versions, so change them together
and re-read some real invoices afterwards.

Use the separate .js and .wasm files, not the single .wasm.js ones. Those carry
the engine as text, which the content policy refuses on the first try, and which
happens to contain letters that CI's credential scan takes for an AWS key.
