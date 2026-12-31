// ============================================================
//  copyVendor.js copies the libraries that the browser needs
//  from node_modules to public/vendor. "npm run build" runs it.
//  The page can only load files from our own website (see helmet in server.js),
//  so we do not use a CDN.
// ============================================================

import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

// [file in node_modules, name in public/vendor]
// "legacy" is the PDF.js version that also works in older browsers.
const FILES = [
  ['pdfjs-dist/legacy/build/pdf.min.mjs', 'pdf.min.mjs'],
  ['pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
  ['pdfjs-dist/LICENSE', 'pdfjs-LICENSE.txt'],
  // Two image types that some scanners use: JBIG2 and JPEG 2000
  ['pdfjs-dist/wasm/jbig2_nowasm_fallback.js', 'jbig2_nowasm_fallback.js'],
  ['pdfjs-dist/wasm/LICENSE_JBIG2', 'jbig2-LICENSE.txt'],
  ['pdfjs-dist/wasm/openjpeg_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js'],
  ['pdfjs-dist/wasm/LICENSE_OPENJPEG', 'openjpeg-LICENSE.txt'],
  ['fflate/esm/browser.js', 'fflate.js'],
  ['fflate/LICENSE', 'fflate-LICENSE.txt'],
];

mkdirSync(`${root}/public/vendor`, { recursive: true });
for (const [from, to] of FILES) copyFileSync(`${root}/node_modules/${from}`, `${root}/public/vendor/${to}`);
