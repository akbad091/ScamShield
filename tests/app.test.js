// ============================================================
//  app.test.js checks that the code works. Run it with: npm test
//  It does not need internet, a real key or a real database.
//
//  Words to know:
//    assert = "this must be true". If it is not true, the test fails.
//    mock   = a fake function that replaces the real one in a test.
//             Node puts the real one back at the end of the test.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import { validateMessage, validateResult } from '../server/services/validate.js';
import { analyzeMessage } from '../server/services/aiService.js';
import express from 'express';
import db from '../server/db/index.js';
import historyRouter from '../server/routes/history.js';

const { redact } = db;

// A correct AI answer. The tests copy it and change one thing.
// { ...good, riskScore: 5 } = a copy of good, but with riskScore 5.
const good = {
  riskLevel: 'HIGH',
  riskScore: 91,
  headline: 'Likely a phishing attempt',
  summary: 'This message may be fraudulent.',
  warningSigns: [{ category: 'urgency', title: 'Urgency', description: 'It pressures the reader.' }],
  recommendations: ['Do not click the link.'],
};

// ---------- TEST 1: the message from the user ----------
// Empty, only spaces, or 2001 characters: we want an error.
test('rejects empty, missing and oversized messages', () => {
  assert.ok(validateMessage({}).error);
  assert.ok(validateMessage({ message: '   ' }).error);
  assert.ok(validateMessage({ message: 'a'.repeat(2001) }).error);
  // A good message comes back without the spaces.
  assert.equal(validateMessage({ message: ' hello ' }).message, 'hello');
});

// ---------- TEST 2: the answer from the AI ----------
// A bad answer must give null. A good answer must stay the same.
test('rejects AI answers with the wrong shape', () => {
  assert.equal(validateResult(null), null);
  assert.equal(validateResult({ ...good, riskLevel: 'SAFE' }), null);
  assert.equal(validateResult({ ...good, warningSigns: 'none' }), null);
  assert.equal(validateResult({ ...good, warningSigns: [] }), null);
  assert.deepEqual(validateResult(good), good);
  // A score that contradicts the level is pulled back into its range.
  assert.equal(validateResult({ ...good, riskScore: 5 }).riskScore, 67);
  assert.equal(validateResult({ ...good, riskScore: 'high' }), null);
});

// ---------- TEST 3: the AI service ----------
// We replace fetch, so we never call the real AI.
test('handles a mocked provider answer and errors', async (t) => {
  process.env.GROQ_API_KEY = 'test-key';
  // reply makes a fake fetch. status = the HTTP code, body = the answer.
  const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });

  // 1. A good answer
  t.mock.method(global, 'fetch', reply(200, { choices: [{ message: { content: JSON.stringify(good) } }] }));
  assert.equal((await analyzeMessage('x')).riskLevel, 'HIGH');

  // 2. Too many requests: we want the error 429
  global.fetch.mock.mockImplementation(reply(429, { error: { message: 'slow down' } }));
  await assert.rejects(analyzeMessage('x'), { status: 429 });

  // 3. The answer is not JSON: we want the error 502
  global.fetch.mock.mockImplementation(reply(200, { choices: [{ message: { content: 'not json' } }] }));
  await assert.rejects(analyzeMessage('x'), { status: 502 });
});

// ---------- TEST 4: hide private details ----------
// The phone number, the link and the email must not be in the text.
test('redacts details before saving history', () => {
  const out = redact('Call +212 600-000000, visit http://bad.example or mail a@b.com');
  assert.ok(!/600|bad\.example|a@b\.com/.test(out), out);
});

// ---------- TEST 5: delete a history entry ----------
// We start a small real server, but the database functions are fake.
test('deletes a history entry and rejects bad ids', async (t) => {
  // Hide the error messages in the terminal: here they are expected.
  t.mock.method(console, 'error', () => {});
  const enabled = t.mock.method(db, 'isEnabled', () => true);
  // The fake database has only one entry: number 7.
  const remove = t.mock.method(db, 'deleteAnalysis', async (id) => id === 7);
  // Port 0 = the computer chooses a free port.
  const server = express().use('/api/history', historyRouter).listen(0);
  // Close the server at the end of the test.
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  // Send a DELETE request and give back only the HTTP code.
  const status = async (id) =>
    (await fetch(`http://localhost:${server.address().port}/api/history/${id}`, { method: 'DELETE' })).status;

  assert.equal(await status('7'), 204); // it exists: deleted
  assert.equal(await status('8'), 404); // it does not exist
  for (const id of ['abc', '0', '-1', '1.5', '2147483648']) assert.equal(await status(id), 400);
  // Only 7 and 8 arrived at the database. The bad ids were stopped before.
  assert.equal(remove.mock.callCount(), 2);

  // The database has a problem: we want 503.
  remove.mock.mockImplementation(async () => { throw new Error('down'); });
  assert.equal(await status('7'), 503);

  // There is no database: we want 404.
  enabled.mock.mockImplementation(() => false);
  assert.equal(await status('7'), 404);
});
