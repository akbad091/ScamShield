const test = require('node:test');
const assert = require('node:assert');
const { validateMessage, validateResult } = require('../server/services/validate');
const { analyzeMessage } = require('../server/services/aiService');
const { redact } = require('../server/db');

const good = {
  riskLevel: 'HIGH',
  riskScore: 91,
  headline: 'Likely a phishing attempt',
  summary: 'This message may be fraudulent.',
  warningSigns: [{ category: 'urgency', title: 'Urgency', description: 'It pressures the reader.' }],
  recommendations: ['Do not click the link.'],
};

test('rejects empty, missing and oversized messages', () => {
  assert.ok(validateMessage({}).error);
  assert.ok(validateMessage({ message: '   ' }).error);
  assert.ok(validateMessage({ message: 'a'.repeat(2001) }).error);
  assert.equal(validateMessage({ message: ' hello ' }).message, 'hello');
});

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

test('handles a mocked provider answer and errors', async (t) => {
  process.env.GROQ_API_KEY = 'test-key';
  const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });

  t.mock.method(global, 'fetch', reply(200, { choices: [{ message: { content: JSON.stringify(good) } }] }));
  assert.equal((await analyzeMessage('x')).riskLevel, 'HIGH');

  global.fetch.mock.mockImplementation(reply(429, { error: { message: 'slow down' } }));
  await assert.rejects(analyzeMessage('x'), { status: 429 });

  global.fetch.mock.mockImplementation(reply(200, { choices: [{ message: { content: 'not json' } }] }));
  await assert.rejects(analyzeMessage('x'), { status: 502 });
});

test('redacts details before saving history', () => {
  const out = redact('Call +212 600-000000, visit http://bad.example or mail a@b.com');
  assert.ok(!/600|bad\.example|a@b\.com/.test(out), out);
});
