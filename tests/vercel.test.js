// ============================================================
//  vercel.test.js checks the file vercel.json. Run it with: npm test
//  On Vercel, the page does not pass through Express, so helmet cannot
//  protect it. vercel.json must send the same security headers.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { startServer } from './helpers/startServer.js';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

// These headers describe the answer. They are not security settings.
const NORMAL_HEADERS = ['connection', 'content-length', 'content-type', 'date', 'etag', 'keep-alive'];

// ---------- TEST 1: the security headers ----------
test('vercel.json sends the same security headers as helmet', async (t) => {
  const response = await fetch(`${await startServer(t)}/api/health`);
  const fromHelmet = Object.fromEntries([...response.headers].filter(([name]) => !NORMAL_HEADERS.includes(name)));
  const [rule] = readJson('../vercel.json').headers;
  const fromVercel = Object.fromEntries(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]));

  assert.ok(fromHelmet['content-security-policy']);
  assert.deepEqual(fromVercel, fromHelmet);
});

// ---------- TEST 2: which addresses get these headers ----------
// The /api addresses already have the headers of helmet.
test('vercel.json covers the page and its files, not the API', () => {
  const [rule] = readJson('../vercel.json').headers;
  const pattern = new RegExp(`^${rule.source}$`);
  for (const path of ['/', '/index.html', '/css/styles.css', '/js/app.js']) assert.match(path, pattern);
  for (const path of ['/api/health', '/api/history/5']) assert.doesNotMatch(path, pattern);
});

// ---------- TEST 3: the build ----------
// styles.css and the vendor folder are not in git, so Vercel must make them.
test('vercel.json builds the CSS and copies the libraries', () => {
  const { scripts } = readJson('../package.json');
  assert.equal(readJson('../vercel.json').buildCommand, 'npm run build');
  assert.match(scripts.build, /npm run build:css && npm run build:vendor/);
  assert.match(scripts['build:css'], /-o \.\/public\/css\/styles\.css/);
  assert.match(scripts['build:vendor'], /copyVendor\.js/);
});
