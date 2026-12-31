// ============================================================
//  fileText.test.js checks that we can read the text of a file.
//  Run it with: npm test
//  The code normally runs in the browser. Here we give it the same
//  libraries from node_modules.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import * as fflate from 'fflate';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { FileError, MAX_PAGES, buildMessage, fileKind, readDocx, readFile, readPdf, readTxt } from '../public/js/fileText.js';
import { MAX_SCANNED_PAGES, fitSize } from '../public/js/fileImage.js';
import { makeDocx, makePdf } from './helpers/makeFiles.js';

const bytes = (text) => new TextEncoder().encode(text);

// ---------- TEST 1: the type of the file ----------
// We look at the content. A name can lie.
test('finds the type from the content of the file', () => {
  assert.equal(fileKind('a.pdf', makePdf(['hi'])), 'pdf');
  assert.equal(fileKind('false-name.txt', makePdf(['hi'])), 'pdf');
  assert.equal(fileKind('a.docx', makeDocx('')), 'docx');
  assert.equal(fileKind('NOTE.TXT', bytes('hi')), 'txt');
  assert.equal(fileKind('photo', new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image');
  assert.equal(fileKind('photo', new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 'image');
  assert.equal(fileKind('photo', bytes('RIFF1234WEBP')), 'image');
  assert.equal(fileKind('sound.wav', bytes('RIFF1234WAVE')), null);
  assert.equal(fileKind('a.exe', bytes('MZ')), null);
  assert.equal(fileKind('a.pdf', bytes('not a pdf')), null);
});

// ---------- TEST 2: PDF ----------
test('reads the text and the hidden links of a PDF', async () => {
  const { text, links } = await readPdf(pdfjs, makePdf(['Your account is locked.', 'Click the button.'], 'http://bad.example/login'));
  assert.match(text, /Your account is locked\.\s+Click the button\./);
  assert.deepEqual(links, ['http://bad.example/login']);
});

test('finds the scam sentence in the middle of a PDF with many pages', async () => {
  const lines = Array.from({ length: 3000 }, (_, i) => `Paragraph ${i} talks about the garden and the weather.`);
  const scam = 'Send your bank card number today.';
  const pdf = makePdf([...lines.slice(0, 1500), scam, ...lines.slice(1500)], 'http://bad.example');
  const { message, isCut, hasMorePages, originalLength } = buildMessage(await readPdf(pdfjs, pdf), 6000);
  assert.ok(originalLength > 100000 && message.length <= 6000);
  assert.ok(message.includes(scam));
  assert.ok(message.endsWith('http://bad.example/')); // PDF.js adds the last /
  assert.deepEqual([isCut, hasMorePages], [true, false]);
});

test('says when a PDF has too many pages', async () => {
  // 45 lines make one page, so this PDF has one page too many.
  const lines = Array.from({ length: 45 * MAX_PAGES + 1 }, (_, i) => `Line ${i}`);
  assert.equal((await readPdf(pdfjs, makePdf(lines))).hasMorePages, true);
});

test('explains the problem when a PDF is broken', async () => {
  await assert.rejects(readPdf(pdfjs, bytes('%PDF-1.4 broken')), FileError);
});

// ---------- TEST 3: Word ----------
test('reads the text and the hidden links of a Word file', () => {
  const file = makeDocx(
    '<w:p><w:r><w:t>You won &amp; must pay</w:t></w:r><w:r><w:t xml:space="preserve"> 5 &lt; 10 &#8364;</w:t></w:r></w:p>' +
      '<w:p><w:r><w:instrText>HIDDEN CODE</w:instrText><w:tab/><w:t>Hurry</w:t></w:r></w:p>',
    '<Relationship Id="1" Type="http://x/hyperlink" Target="http://bad.example/?a=1&amp;b=2" TargetMode="External"/>' +
      '<Relationship Id="2" Type="http://x/styles" Target="styles.xml"/>'
  );
  const { text, links } = readDocx(fflate, file);
  assert.equal(text.trim(), 'You won & must pay 5 < 10 €\n Hurry');
  assert.deepEqual(links, ['http://bad.example/?a=1&b=2']);
});

test('refuses a zip that is not a Word file', () => {
  assert.throws(() => readDocx(fflate, fflate.zipSync({ 'a.txt': bytes('hi') })), FileError);
  assert.throws(() => readDocx(fflate, bytes('PK\u0003\u0004 broken')), FileError);
});

// ---------- TEST 4: TXT ----------
test('reads text files and refuses other data', () => {
  assert.equal(readTxt(bytes('مرحبا é')).text, 'مرحبا é');
  assert.equal(readTxt(new Uint8Array([0xff, 0xfe, 0x68, 0x00, 0x69, 0x00])).text, 'hi'); // Windows "Unicode"
  assert.throws(() => readTxt(new Uint8Array([0xc3, 0x28])), FileError);
  assert.throws(() => readTxt(new Uint8Array([0x61, 0x00, 0x62])), FileError);
});

// ---------- TEST 5: the message for the text box ----------
test('keeps the message under the limit and never loses the links', () => {
  const short = buildMessage({ text: ' a  b \n\n\n\n c ', links: [] }, 100);
  assert.deepEqual(short, { message: 'a b\n\nc', isCut: false, hasMorePages: false, originalLength: 6 });

  const link = 'http://bad.example';
  const long = buildMessage({ text: 'x'.repeat(5000), links: [link, link] }, 2000);
  assert.ok(long.message.length <= 2000);
  assert.ok(long.message.endsWith(`Links in the file:\n${link}`));
  assert.equal(long.isCut, true);
  assert.equal(long.originalLength, 5000);

  // The link is already in the text: do not write it two times.
  assert.equal(buildMessage({ text: `go to ${link}`, links: [link] }, 100).message, `go to ${link}`);
  // Only an image with a link: this is common in scams, so we keep the link.
  assert.equal(buildMessage({ text: '', links: [link] }, 100).message, `Links in the file:\n${link}`);
  // The last pages were not read: we say it.
  assert.equal(buildMessage({ text: 'hi', links: [], hasMorePages: true }, 100).hasMorePages, true);
  // Too many links: we say that something is missing.
  const many = buildMessage({ text: 'hi', links: Array.from({ length: 50 }, (_, i) => `${link}/${i}`) }, 2000);
  assert.ok(many.message.length <= 2000);
  assert.equal(many.isCut, true);
});

// ---------- TEST 6: all together ----------
test('compresses a big file and refuses unknown or empty files', async () => {
  const small = await readFile(new File(['Pay now'], 'a.txt'), 2000);
  assert.deepEqual(small, { message: 'Pay now', isCut: false, hasMorePages: false, originalLength: 7, images: [] });

  // More than 6 MB: not refused, but the message stays small.
  const text = Array.from({ length: 120000 }, (_, i) => `Line ${i} of a very long and normal document.`).join('\n');
  const big = await readFile(new File([text, '\nSend your password now.'], 'big.txt'), 6000);
  assert.ok(big.message.length <= 6000 && big.message.includes('Send your password now.'));
  assert.equal(big.isCut, true);

  await assert.rejects(readFile(new File(['MZ'], 'a.exe'), 2000), /PDF, Word/);
  await assert.rejects(readFile(new File(['  '], 'a.txt'), 2000), /No text/);
});

// ---------- TEST 7: the size of an image ----------
test('makes a big image smaller and keeps its shape', () => {
  assert.deepEqual(fitSize(4000, 3000), { scale: 0.4, width: 1600, height: 1200 });
  assert.deepEqual(fitSize(800, 600), { scale: 1, width: 800, height: 600 }); // already small
  assert.deepEqual(fitSize(400, 800, true), { scale: 2, width: 800, height: 1600 }); // a PDF page
  assert.equal(fitSize(100000, 1).height, 1);
  assert.equal(MAX_SCANNED_PAGES, 2); // the server accepts two images
});
