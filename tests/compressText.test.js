// ============================================================
//  compressText.test.js checks that a long text becomes short
//  and keeps its suspicious parts. Run it with: npm test
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import { compressText } from '../public/js/compressText.js';

const MAX = 6000;
// 3000 different, normal lines: about 150,000 characters.
const normalLines = Array.from({ length: 3000 }, (_, i) => `Paragraph ${i} talks about the garden and the weather.`);

test('does not change a short text', () => {
  assert.equal(compressText('hello\nhello', MAX), 'hello\nhello');
});

test('removes repeated lines and page numbers first', () => {
  const page = (i) => `ACME Company\nText number ${i}.\nPage ${i} of 300`;
  const text = Array.from({ length: 300 }, (_, i) => page(i)).join('\n');
  const result = compressText(text, MAX);
  assert.equal(result.match(/ACME Company/g).length, 1);
  assert.doesNotMatch(result, /Page \d+ of 300/);
  // Nothing important is missing, so there is no gap.
  assert.ok(result.includes('Text number 0.') && result.includes('Text number 299.'));
  assert.doesNotMatch(result, /\[\.\.\.\]/);
});

test('keeps the scam sentences of a very long text, in every language', () => {
  const scams = [
    'Send your bank card number and your password now.',
    'Votre compte est suspendu, payez les frais aujourd\'hui.',
    'عاجل: أرسل رمز التحقق ورقم البطاقة',
    'Go to http://bad.example/login',
  ];
  // Hide them in the middle of the normal lines.
  const lines = normalLines.flatMap((line, i) => (i % 600 === 500 && scams[(i - 500) / 600] ? [line, scams[(i - 500) / 600]] : [line]));
  const result = compressText(lines.join('\n'), MAX);

  assert.ok(result.length <= MAX, String(result.length));
  for (const scam of scams) assert.ok(result.includes(scam), scam);
  assert.ok(result.includes(normalLines[0]));      // the start: who writes
  assert.ok(result.includes(normalLines.at(-1)));  // the end: the signature
  assert.ok(result.includes('[...]'));             // we show that a part is missing
  // The order of the text does not change.
  const positions = scams.map((scam) => result.indexOf(scam));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

test('compresses a text without lines or sentences', () => {
  for (const text of ['x'.repeat(50000), 'word '.repeat(20000), 'http://a.example/'.repeat(5000)]) {
    const result = compressText(text, MAX);
    assert.ok(result.length > 0 && result.length <= MAX, String(result.length));
  }
});

test('is fast with a very big text', () => {
  const text = Array.from({ length: 60000 }, (_, i) => `Line ${i} pay the fee now at http://a${i}.example`).join('\n');
  const start = Date.now();
  assert.ok(compressText(text, MAX).length <= MAX);
  assert.ok(Date.now() - start < 3000);
});
