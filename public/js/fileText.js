// ============================================================
//  fileText.js reads a file: PDF, Word (.docx), .txt or an image.
//  The file never goes to the server. For a file with text, app.js puts the
//  text in the message box, and the user can check it.
//  A photo and a scanned PDF have no text: fileImage.js makes small images,
//  and the AI looks at them.
//  The steps:
//    1. find the type                    -> readFile, fileKind
//    2. read the text and the links      -> readPdf, readDocx, readTxt
//    3. make a small message             -> buildMessage, compressText.js
//  The links are important: in a scam file, a button often hides its address.
// ============================================================

import { compressText } from './compressText.js';
import { drawPdfPages, shrinkImage } from './fileImage.js';

// We do not refuse a long file: we compress its text.
// These two limits only protect the browser: a file must not block the page.
export const MAX_PAGES = 200;           // the pages that we read in a PDF
const MAX_XML_BYTES = 50 * 1024 * 1024; // stops a small zip that becomes very big
const MIN_PDF_TEXT = 30; // a PDF with less text is probably a scan
const MAX_LINKS = 5;
const MAX_LINK_LENGTH = 200;

// An error with a message that we can show to the user.
export class FileError extends Error {
  name = 'FileError'; // app.js reads this name
}

const UNKNOWN_TYPE = 'This file type is not supported. Use a photo (JPG, PNG, WebP), PDF, Word (.docx) or .txt file.';

// ---------- FUNCTION 1: fileKind ----------
// Job:     find the type from the first bytes, because a name can lie.
// Returns: "pdf", "docx", "image", "txt", or null if we do not know it
export function fileKind(name, bytes) {
  const start = String.fromCharCode(...bytes.subarray(0, 1024));
  if (start.includes('%PDF-')) return 'pdf';
  if (start.startsWith('PK')) return 'docx'; // PK = a zip. readDocx checks the rest.
  const isImage = start.startsWith('\xff\xd8\xff') // JPEG
    || start.startsWith('\x89PNG')
    || (start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP');
  if (isImage) return 'image';
  return name.toLowerCase().endsWith('.txt') ? 'txt' : null;
}

// ---------- FUNCTION 2: readPdf ----------
// Takes:   pdfjs -> the PDF library, bytes -> the file
// Returns: { text, links, hasMorePages }. hasMorePages = we did not read the last pages.
export async function readPdf(pdfjs, bytes) {
  const task = pdfjs.getDocument({ data: bytes, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const pageCount = Math.min(pdf.numPages, MAX_PAGES);
    const texts = [];
    const links = [];
    for (let number = 1; number <= pageCount; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      texts.push(items.map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join(''));
      const annotations = await page.getAnnotations();
      links.push(...annotations.map((item) => item.url ?? item.unsafeUrl).filter(Boolean));
    }
    return { text: texts.join('\n'), links, hasMorePages: pdf.numPages > MAX_PAGES };
  } catch (err) {
    if (err.name === 'PasswordException') throw new FileError('This PDF has a password. We cannot read it.');
    throw new FileError('We could not read this PDF. It may be damaged.');
  } finally {
    await task.destroy(); // free the memory
  }
}

// ---------- FUNCTION 3: readDocx ----------
// A .docx is a zip. The text is in <w:t> tags, and the addresses of the
// links are in a second file.
// Takes:   fflate -> the zip library, bytes -> the file
// Returns: { text, links }
export function readDocx(fflate, bytes) {
  const paths = ['word/document.xml', 'word/_rels/document.xml.rels'];
  let files;
  try {
    files = fflate.unzipSync(bytes, {
      filter: (file) => paths.includes(file.name) && file.originalSize <= MAX_XML_BYTES,
    });
  } catch {
    throw new FileError('We could not read this Word file. It may be damaged.');
  }
  const [documentXml, linksXml] = paths.map((path) => files[path] && new TextDecoder().decode(files[path]));
  if (!documentXml) throw new FileError(UNKNOWN_TYPE);

  // Take each text, and replace the end of a paragraph, a break and a tab.
  const parts = documentXml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<\/w:p>|<w:br\b[^>]*>|<w:tab\/>/g);
  const text = [...parts]
    .map(([tag, content]) => content ?? (tag === '<w:tab/>' ? ' ' : '\n'))
    .join('');
  const links = [...(linksXml ?? '').matchAll(/<Relationship\b[^>]*>/g)]
    .map(([tag]) => (/\bType="[^"]*\/hyperlink"/.test(tag) ? tag.match(/\bTarget="([^"]*)"/)?.[1] : null))
    .filter(Boolean);
  return { text: decodeXml(text), links: links.map(decodeXml) };
}

// XML writes some characters with a code, for example &amp; is &.
function decodeXml(text) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex, decimal, name) => {
    if (name) return names[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

// ---------- FUNCTION 4: readTxt ----------
// Returns: { text, links }. The links are already in the text.
export function readTxt(bytes) {
  // Windows can save a text as "Unicode" (UTF-16). It starts with FF FE.
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8';
  try {
    // fatal: true = an error if the bytes are not a text
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error('Not a text');
    return { text, links: [] };
  } catch {
    throw new FileError('We could not read this text file. Save it as UTF-8 and try again.');
  }
}

// ---------- FUNCTION 5: buildMessage ----------
// Job:     clean the text, compress it, and add the hidden links at the end.
// Takes:   max -> the biggest message, in characters
// Returns: { message, isCut, hasMorePages, originalLength }
//          isCut = the text was compressed, or there were too many links
//          originalLength = the size of the text before the compression
export function buildMessage({ text, links, hasMorePages = false }, max) {
  const clean = text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const hidden = [...new Set(links)].filter((link) => !clean.includes(link));
  const shown = hidden.slice(0, MAX_LINKS).map((link) => link.slice(0, MAX_LINK_LENGTH));
  const ending = shown.length ? `Links in the file:\n${shown.join('\n')}` : '';

  // The links come first: we keep room for them, then we compress the text.
  const room = Math.max(0, max - (ending ? ending.length + 2 : 0)); // 2 = the empty line
  return {
    message: [compressText(clean, room), ending].filter(Boolean).join('\n\n'),
    isCut: clean.length > room || hidden.length > shown.length,
    hasMorePages,
    originalLength: clean.length,
  };
}

// ---------- FUNCTION 6: readFile (the main function) ----------
// Takes:   file -> the file that the user chose, max -> the biggest message
// Returns: the same object as buildMessage, and images (a list, often empty)
// Throws:  a FileError with a message for the user
// The libraries are big, so the browser downloads them only when it needs them.
export async function readFile(file, max) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = fileKind(file.name, bytes);
  if (!kind) throw new FileError(UNKNOWN_TYPE);

  if (kind === 'image') return { ...buildMessage({ text: '', links: [] }, max), images: [await readImage(file)] };
  if (kind === 'pdf') return readPdfFile(bytes, max);

  let content;
  if (kind === 'docx') {
    content = readDocx(await import('/vendor/fflate.js'), bytes);
  } else {
    content = readTxt(bytes);
  }

  const result = buildMessage(content, max);
  if (!result.message) {
    throw new FileError('No text found in this file. Please send a screenshot of the message.');
  }
  return { ...result, images: [] };
}

async function readImage(file) {
  try {
    return await shrinkImage(file);
  } catch {
    throw new FileError('We could not open this image. It may be damaged.');
  }
}

// A PDF with text: we read the text. A scanned PDF: we make images of its first pages.
async function readPdfFile(bytes, max) {
  const pdfjs = await import('/vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
  // PDF.js empties the bytes that we give it, so we keep a copy for the images.
  const copy = bytes.slice();
  const content = await readPdf(pdfjs, bytes);
  const result = buildMessage(content, max);
  if (content.text.trim().length >= MIN_PDF_TEXT) return { ...result, images: [] };

  try {
    // useWasm: false = the security rules of our page do not allow WebAssembly,
    // so PDF.js reads some scans with the normal JavaScript files in vendor.
    const scan = await drawPdfPages(pdfjs, { data: copy, verbosity: 0, useWasm: false, wasmUrl: '/vendor/' });
    return { ...result, ...scan };
  } catch {
    throw new FileError('We could not open the pages of this PDF. Please send a screenshot.');
  }
}
