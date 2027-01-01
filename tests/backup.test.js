// ============================================================
//  backup.test.js checks two things:
//    1. when Groq cannot answer, OpenRouter answers, then Gemini
//    2. a file or a photo needs the visitor's own API key
//  Run it with: npm test. It never calls the real AI.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import { analyzeMessage } from '../server/services/aiService.js';
import { startServer } from './helpers/startServer.js';

const GROQ_KEY = `gsk_${'S'.repeat(52)}`;
const GEMINI_KEY = 'fake-gemini-key';
const KEYS = { groq: GROQ_KEY, openrouter: 'fake-openrouter-key', gemini: GEMINI_KEY };
const HOSTS = { 'api.groq.com': 'groq', 'openrouter.ai': 'openrouter', 'generativelanguage.googleapis.com': 'gemini' };
const USER_KEY = `gsk_${'U'.repeat(52)}`;
const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

const answer = JSON.stringify({
  riskLevel: 'LOW', riskScore: 5, headline: 'No obvious scam indicators', summary: 'Nothing found.',
  warningSigns: [], recommendations: ['Stay careful.'],
});
const good = () => Response.json({ choices: [{ message: { content: answer } }] });
const problem = (status) => () => Response.json({ error: { message: 'problem' } }, { status });
const tooSlow = () => { throw new DOMException('slow', 'TimeoutError'); };
const noNetwork = () => { throw new TypeError('fetch failed'); };

// Returns: the list of requests: { company, key, body }
// Without openrouter, the site has no OpenRouter key.
function fakeAI(t, { groq, openrouter, gemini }) {
  process.env.GROQ_API_KEY = GROQ_KEY;
  process.env.GEMINI_API_KEY = GEMINI_KEY;
  delete process.env.OPENROUTER_API_KEY;
  if (openrouter) process.env.OPENROUTER_API_KEY = KEYS.openrouter;
  for (const name of ['GROQ_MODEL', 'GROQ_VISION_MODEL', 'GEMINI_MODEL', 'OPENROUTER_MODELS']) delete process.env[name];
  const requests = [];
  t.mock.method(console, 'error', () => {});
  t.mock.method(global, 'fetch', async (url, options) => {
    const company = HOSTS[new URL(url).hostname];
    requests.push({ company, key: options.headers.Authorization.replace('Bearer ', ''), body: JSON.parse(options.body) });
    return { groq, openrouter, gemini }[company]();
  });
  return requests;
}
const companies = (requests) => requests.map((request) => request.company);

// ---------- PART 1: Gemini helps ----------
test('does not use Gemini when Groq answers', async (t) => {
  const requests = fakeAI(t, { groq: good, gemini: good });
  await analyzeMessage('hello');
  assert.deepEqual(companies(requests), ['groq']);
});

test('goes to Gemini when Groq is full, slow, broken, or refuses the key', async (t) => {
  // For a wrong key (401), the second Groq model has the same key: do not try it.
  for (const [groq, expected] of [
    [problem(429), ['groq', 'groq', 'gemini']],
    [problem(500), ['groq', 'groq', 'gemini']],
    [tooSlow, ['groq', 'groq', 'gemini']],
    [noNetwork, ['groq', 'groq', 'gemini']],
    [problem(401), ['groq', 'gemini']],
  ]) {
    const requests = fakeAI(t, { groq, gemini: good });
    assert.equal((await analyzeMessage('hello')).riskLevel, 'LOW');
    assert.deepEqual(companies(requests), expected);
    // Each company gets only its own key.
    for (const { company, key } of requests) assert.equal(key, KEYS[company]);
    // A setting that only Groq knows.
    assert.equal('include_reasoning' in requests.at(-1).body, false);
    t.mock.restoreAll();
  }
});

test('asks OpenRouter before Gemini, and tries again after a bad answer', async (t) => {
  const emptyAnswer = () => Response.json({ choices: [{ message: { content: '' } }] });
  const badAnswer = () => Response.json({ choices: [{ message: { content: 'Sure! Here is my answer' } }] });
  // OpenRouter can send an error with the code 200.
  const hiddenError = () => Response.json({ error: { code: 502, message: 'problem' } });
  for (const [openrouter, expected] of [
    [good, ['groq', 'groq', 'openrouter']],
    [problem(401), ['groq', 'groq', 'openrouter', 'gemini']],
    ...[problem(402), problem(429), emptyAnswer, badAnswer, hiddenError].map((reply) => [
      reply, ['groq', 'groq', 'openrouter', 'openrouter', 'gemini'],
    ]),
  ]) {
    const requests = fakeAI(t, { groq: problem(429), openrouter, gemini: good });
    assert.equal((await analyzeMessage('Call +212 600-000000')).riskLevel, 'LOW');
    assert.deepEqual(companies(requests), expected);
    for (const { company, key, body } of requests) {
      assert.equal(key, KEYS[company]);
      if (company === 'groq') continue;
      assert.equal('include_reasoning' in body, false);
      assert.doesNotMatch(body.messages[1].content, /600-000000/);
      // Only free models: the site must never pay by surprise.
      if (company === 'openrouter') assert.match(body.model, /:free$/);
    }
    t.mock.restoreAll();
  }
});

test('works with only a Gemini key, and gives an error when all are full', async (t) => {
  let requests = fakeAI(t, { groq: good, gemini: good });
  delete process.env.GROQ_API_KEY;
  await analyzeMessage('hello');
  assert.deepEqual(companies(requests), ['gemini']);
  t.mock.restoreAll();

  requests = fakeAI(t, { groq: problem(429), gemini: problem(429) });
  await assert.rejects(analyzeMessage('hello'), { status: 429 });
  assert.equal(requests.length, 3);
});

test('hides emails and phone numbers from Gemini, but keeps the links', async (t) => {
  const requests = fakeAI(t, { groq: problem(429), gemini: good });
  await analyzeMessage('Call +212 600-000000 or sara@mail.example, see http://bad.example/pay');
  const sent = (request) => request.body.messages[1].content;
  assert.match(sent(requests[0]), /600-000000/);
  assert.doesNotMatch(sent(requests.at(-1)), /600-000000|sara@/);
  assert.match(sent(requests.at(-1)), /http:\/\/bad\.example\/pay/);
});

test('does not use the free Gemini for visitors in Europe', async (t) => {
  for (const country of ['FR', 'GB', 'CH', 'NO']) {
    const requests = fakeAI(t, { groq: problem(429), gemini: good });
    await assert.rejects(analyzeMessage('hello', { country }), { status: 429 });
    assert.ok(!companies(requests).includes('gemini'), country);
    t.mock.restoreAll();
  }
  const requests = fakeAI(t, { groq: problem(429), gemini: good });
  await analyzeMessage('hello', { country: 'MA' });
  assert.equal(companies(requests).at(-1), 'gemini');
});

test('never uses the keys of the site for a visitor with their own key', async (t) => {
  const requests = fakeAI(t, { groq: problem(429), gemini: good });
  const userKey = { apiKey: USER_KEY, company: 'groq', model: 'openai/gpt-oss-20b' };
  await assert.rejects(analyzeMessage('hello', { userKey }), { status: 429 });
  assert.deepEqual(requests.map((request) => request.key), [USER_KEY]);
});

// ---------- PART 2: files need the visitor's own key ----------
test('the server refuses files and photos without an own key', async (t) => {
  const address = await startServer(t);
  const send = async (body) => {
    const response = await fetch(`${address}/api/analyze`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, error: (await response.json()).error };
  };
  for (const body of [{ images: [IMAGE] }, { message: 'text of a file', source: 'file' }, { message: 'hi', images: [IMAGE] }]) {
    const { status, error } = await send(body);
    assert.equal(status, 403);
    assert.match(error, /your own API key/);
  }
  // A normal message is still free. 503 = it passed the check (this test server has no AI key).
  assert.equal((await send({ message: 'hello' })).status, 503);
});
