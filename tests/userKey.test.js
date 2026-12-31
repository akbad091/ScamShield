// ============================================================
//  userKey.test.js checks the API key of a visitor:
//  it works, and it never stays anywhere. Run it with: npm test
//  All the keys here are false. It never calls the real AI.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import express from 'express';
import db from '../server/db/index.js';
import analyzeRouter from '../server/routes/analyze.js';
import modelsRouter from '../server/routes/models.js';
import { readUserKey } from '../server/services/userKey.js';

const SITE_KEY = `gsk_${'S'.repeat(52)}`;
const USER_KEY = `gsk_${'U'.repeat(52)}`;
const MODEL = 'openai/gpt-oss-120b';
const VISION_MODEL = 'qwen/qwen3.8-27b';
const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

const answer = JSON.stringify({
  riskLevel: 'LOW', riskScore: 5, headline: 'No obvious scam indicators', summary: 'Nothing found.',
  warningSigns: [], recommendations: ['Stay careful.'],
});
const good = () => Response.json({ choices: [{ message: { content: answer } }] });
// A bad service could repeat the key in its error. We must not repeat it.
const problem = (status) => () => Response.json({ error: { message: `Problem with ${USER_KEY} of org_123` } }, { status });

// Job:     start a small server with a fake Groq and a fake database.
// Returns: send -> sends a request, groq -> the requests to Groq, seen -> all that we saved or logged
async function startApp(t, reply) {
  process.env.GROQ_API_KEY = SITE_KEY;
  const seen = [];
  for (const name of ['log', 'info', 'warn', 'error']) t.mock.method(console, name, (...args) => seen.push(args.join(' ')));
  t.mock.method(db, 'isEnabled', () => true);
  t.mock.method(db, 'saveAnalysis', async (...args) => { seen.push(JSON.stringify(args)); });

  const groq = [];
  const realFetch = global.fetch;
  t.mock.method(global, 'fetch', async (url, options) => {
    if (!String(url).startsWith('https://api.groq.com/')) return realFetch(url, options);
    groq.push({ key: options.headers.Authorization.replace('Bearer ', ''), model: options.body && JSON.parse(options.body).model });
    return reply(url);
  });

  const app = express().use('/api/analyze', analyzeRouter).use('/api/models', modelsRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const send = async (path, body) => {
    const response = await fetch(`http://localhost:${server.address().port}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const text = await response.text();
    seen.push(text, JSON.stringify([...response.headers]));
    return { status: response.status, data: JSON.parse(text), headers: response.headers };
  };
  return { send, groq, seen };
}

// ---------- TEST 1: the shape of the key ----------
test('checks the key and the model before using them', () => {
  assert.deepEqual(readUserKey({ message: 'hi' }), {}); // no key: use the key of the site
  assert.deepEqual(readUserKey({ apiKey: ` ${USER_KEY} `, model: MODEL }), { apiKey: USER_KEY, model: MODEL });

  for (const apiKey of ['', null, 5, 'gsk_short', `${USER_KEY}\r\nX-Header: 1`, `sk-${'a'.repeat(50)}`]) {
    assert.match(readUserKey({ apiKey, model: MODEL }).error, /Groq API key/);
  }
  // Groq and Grok are two companies: explain the difference.
  assert.match(readUserKey({ apiKey: `xai-${'a'.repeat(80)}`, model: MODEL }).error, /Grok/);
  for (const model of [undefined, 'other/model', 'https://bad.example']) {
    assert.match(readUserKey({ apiKey: USER_KEY, model }).error, /model/);
  }
});

// ---------- TEST 2: which key pays ----------
test('uses only the key and the model of the visitor', async (t) => {
  const { send, groq } = await startApp(t, good);
  assert.equal((await send('/api/analyze', { message: 'hi', apiKey: USER_KEY, model: MODEL })).status, 200);
  assert.deepEqual(groq, [{ key: USER_KEY, model: MODEL }]);

  // An image needs a model that sees. It uses the same key.
  await send('/api/analyze', { images: [IMAGE], apiKey: USER_KEY, model: MODEL });
  assert.deepEqual(groq.slice(1), [{ key: USER_KEY, model: VISION_MODEL }, { key: USER_KEY, model: MODEL }]);

  // The next visitor has no key: the server did not remember the old one.
  await send('/api/analyze', { message: 'hi' });
  assert.equal(groq.at(-1).key, SITE_KEY);
});

test('never uses the key of the site when the key of the visitor has a problem', async (t) => {
  for (const [status, expected, message] of [[401, 401, /refused your API key/], [429, 429, /limit of your API key/], [500, 502, /error/]]) {
    const { send, groq } = await startApp(t, problem(status));
    const response = await send('/api/analyze', { message: 'hi', apiKey: USER_KEY, model: MODEL });
    assert.equal(response.status, expected);
    assert.match(response.data.error, message);
    assert.deepEqual(groq, [{ key: USER_KEY, model: MODEL }]);
    t.mock.restoreAll();
  }
});

// ---------- TEST 3: the key stays nowhere ----------
test('never saves, logs or sends back the key', async (t) => {
  const body = { message: 'hi', apiKey: USER_KEY, model: MODEL };
  for (const reply of [good, problem(401), problem(429), problem(500)]) {
    const { send, seen } = await startApp(t, reply);
    await send('/api/analyze', body);
    await send('/api/analyze', { ...body, model: 'wrong' });
    await send('/api/models', { apiKey: USER_KEY });
    assert.ok(seen.length >= 6);
    // Also not the name of the visitor's Groq account.
    assert.doesNotMatch(seen.join('\n'), /UUUU|org_123/);
    t.mock.restoreAll();
  }
});

test('the page keeps the key only in memory', () => {
  const code = readFileSync(new URL('../public/js/apiKey.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|document\.cookie|console\.|location|history\./);
});

// ---------- TEST 4: the list of models ----------
test('checks the key at Groq and gives only the models that work here', async (t) => {
  const list = () => Response.json({ data: [{ id: 'whisper-large-v3' }, { id: VISION_MODEL }, { id: MODEL }] });
  const { send, groq } = await startApp(t, list);
  const { status, data, headers } = await send('/api/models', { apiKey: USER_KEY });
  assert.equal(status, 200);
  assert.deepEqual(data.models.map((model) => model.id), [MODEL, VISION_MODEL]);
  assert.equal(groq[0].key, USER_KEY);
  assert.equal(headers.get('cache-control'), 'no-store');

  assert.equal((await send('/api/models', {})).status, 400);
  assert.equal(groq.length, 1); // no key: no request to Groq
});

test('explains when Groq does not answer', async (t) => {
  const { send, seen } = await startApp(t, () => { throw new DOMException(`slow ${USER_KEY}`, 'TimeoutError'); });
  const { status, data } = await send('/api/models', { apiKey: USER_KEY });
  assert.equal(status, 504);
  assert.match(data.error, /Could not reach Groq/);
  assert.ok(seen.some((line) => line.includes('TimeoutError')));
  assert.doesNotMatch(seen.join('\n'), /UUUU/);
});

test('explains when Groq refuses the key', async (t) => {
  const { send } = await startApp(t, problem(401));
  const { status, data } = await send('/api/models', { apiKey: USER_KEY });
  assert.equal(status, 401);
  assert.match(data.error, /refused your API key/);
});
