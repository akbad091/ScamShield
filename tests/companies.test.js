// ============================================================
//  companies.test.js checks that a visitor can use a key of many companies,
//  and that a key goes only to its own company. Run it with: npm test
//  All the keys here are false. It never calls a real AI.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import { analyzeMessage } from '../server/services/aiService.js';
import { checkKey, readUserKey, listUserModels } from '../server/services/userKey.js';

const LONG = 'a1B2'.repeat(12);
const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
// company, a false key, the only address that can receive this key
const CASES = [
  ['groq', `gsk_${LONG}`, 'api.groq.com', 'openai/gpt-oss-20b'],
  ['openrouter', `sk-or-v1-${LONG}`, 'openrouter.ai', 'z-ai/glm-5.3:free'],
  ['gemini', `AIza${LONG}`, 'generativelanguage.googleapis.com', 'gemini-3.8-flash'],
  ['openai', `sk-proj-${LONG}`, 'api.openai.com', 'gpt-x'],
  ['anthropic', `sk-ant-api03-${LONG}`, 'api.anthropic.com', 'claude-x'],
  ['xai', `xai-${LONG}`, 'api.x.ai', 'grok-x'],
  ['mistral', LONG, 'api.mistral.ai', 'mistral-x'],
  ['deepseek', `sk-${LONG}`, 'api.deepseek.com', 'deepseek-x'],
];
const answer = JSON.stringify({
  riskLevel: 'LOW', riskScore: 5, headline: 'No obvious scam indicators', summary: 'Nothing found.',
  warningSigns: [], recommendations: ['Stay careful.'],
});

// Job:     replace the internet.
// Returns: the list of requests: { host, headers, body }
function fakeInternet(t, reply) {
  for (const name of ['GROQ_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY']) process.env[name] = 'key-of-the-site';
  const requests = [];
  t.mock.method(console, 'error', () => {});
  t.mock.method(global, 'fetch', async (url, { headers, body }) => {
    requests.push({ host: new URL(url).hostname, headers, body: body && JSON.parse(body) });
    return reply(body && JSON.parse(body));
  });
  return requests;
}
const good = (body) => Response.json({ choices: [{ message: { content: body.response_format ? answer : 'You won!' } }] });

// ---------- TEST 1: which company? ----------
test('finds the company from the start of the key', () => {
  for (const [company, apiKey] of CASES.slice(0, 6)) {
    assert.deepEqual(checkKey({ apiKey }), { apiKey, company });
    // A wrong choice in the list must not send the key to another company.
    assert.deepEqual(checkKey({ apiKey, company: 'mistral' }), { apiKey, company });
  }
  assert.equal(checkKey({ apiKey: `AQ.${LONG}` }).company, 'gemini'); // the new Gemini keys
});

test('asks for the company when the key does not show it', () => {
  for (const [company, apiKey] of CASES.slice(6)) {
    assert.match(checkKey({ apiKey }).error, /[Cc]hoose the company/);
    assert.deepEqual(checkKey({ apiKey, company }), { apiKey, company });
  }
  for (const company of ['other', '__proto__', 'constructor', 'https://bad.example', {}, 5]) {
    assert.match(checkKey({ apiKey: LONG, company }).error, /[Cc]hoose the company/);
  }
});

// ---------- TEST 2: the analysis ----------
test('sends the key only to its own company, in the format of this company', async (t) => {
  for (const [company, apiKey, host, model] of CASES) {
    const requests = fakeInternet(t, good);
    const userKey = readUserKey({ apiKey, company, model });
    assert.equal(userKey.error, undefined, company);
    await analyzeMessage('hello', { userKey });
    await analyzeMessage('', { userKey, images: [IMAGE] });

    assert.equal(requests.length, 3, company); // a text, then read the image + analyze
    for (const request of requests) {
      assert.equal(request.host, host);
      assert.equal(request.headers.Authorization, `Bearer ${apiKey}`);
    }
    const [{ body }, { body: read }] = requests;
    assert.equal(body.model, model);
    // Mistral and DeepSeek have another name for this setting.
    const hasOldName = ['mistral', 'deepseek'].includes(company);
    assert.equal('max_tokens' in body, hasOldName, company);
    assert.equal('max_completion_tokens' in body, !hasOldName, company);
    // The new models of these companies refuse a temperature.
    if (['openai', 'anthropic'].includes(company)) assert.equal('temperature' in body, false);
    // DeepSeek has no schema, so the shape is in our rules.
    if (company === 'deepseek') {
      assert.deepEqual(body.response_format, { type: 'json_object' });
      assert.match(body.messages[0].content, /JSON.*"riskLevel"/s);
    } else assert.equal(body.response_format.json_schema.strict, true);
    // Only Groq has a special model for the images.
    assert.equal(read.model, company === 'groq' ? 'qwen/qwen3.8-27b' : model);
    assert.equal(read.messages[0].content[1].image_url.url, IMAGE);
    t.mock.restoreAll();
  }
});

test('explains a problem with the name of the company', async (t) => {
  const [, apiKey, , model] = CASES[5];
  const userKey = { apiKey, company: 'xai', model };
  // xAI and Gemini answer 400, not 401, for a wrong key. The error of xAI is a text.
  fakeInternet(t, () => Response.json({ error: `Incorrect API key provided ${apiKey}` }, { status: 400 }));
  await assert.rejects(analyzeMessage('hi', { userKey }), (err) => {
    assert.equal(err.status, 401);
    assert.match(err.publicMessage, /xAI \(Grok\) refused your API key/);
    assert.ok(!err.message.includes(apiKey));
    return true;
  });
  t.mock.restoreAll();
  fakeInternet(t, () => Response.json({ error: { message: 'no images' } }, { status: 400 }));
  await assert.rejects(analyzeMessage('', { userKey, images: [IMAGE] }), { status: 502, publicMessage: /cannot read images/ });
  t.mock.restoreAll();
  // A broken company is not a problem of the model.
  fakeInternet(t, () => Response.json({ error: { message: 'down' } }, { status: 503 }));
  await assert.rejects(analyzeMessage('', { userKey, images: [IMAGE] }), { status: 502, publicMessage: /returned an error/ });
});

test('refuses a strange model name', () => {
  for (const model of [undefined, '', 5, 'a b', 'a\nb', 'x'.repeat(200)]) {
    assert.match(readUserKey({ apiKey: CASES[3][1], model }).error, /model/);
  }
});

// ---------- TEST 3: the list of models ----------
test('shows only the models that can analyze a message', async (t) => {
  const structured = { supported_parameters: ['structured_outputs'], architecture: { output_modalities: ['text'] } };
  const lists = {
    openrouter: [[{ id: 'a/paid', name: 'Paid', ...structured }, { id: 'b/old' }, { id: 'c/free:free', name: 'Free', ...structured }], ['c/free:free', 'a/paid']],
    gemini: [[{ id: 'models/gemini-3.8-flash' }, { id: 'models/gemini-embedding-1' }, { id: 'models/gemini-3-pro-image' }, { id: 'models/veo-3' }], ['gemini-3.8-flash']],
    openai: [[{ id: 'gpt-4.1', created: 1 }, { id: 'gpt-9', created: 9 }, { id: 'gpt-4' }, { id: 'gpt-realtime' }, { id: 'whisper-1' }, { id: 'gpt-image-2' }], ['gpt-9', 'gpt-4.1']],
    anthropic: [[{ id: 'claude-x', display_name: 'Claude X' }], ['claude-x']],
    xai: [[{ id: 'grok-5' }, { id: 'grok-imagine-image' }], ['grok-5']],
    mistral: [[{ id: 'mistral-x', capabilities: { completion_chat: true } }, { id: 'mistral-embed', capabilities: {} }], ['mistral-x']],
    deepseek: [[{ id: 'deepseek-x' }], ['deepseek-x']],
  };
  for (const [company, apiKey, host] of CASES.slice(1)) {
    const [data, expected] = lists[company];
    const requests = fakeInternet(t, () => Response.json({ data }));
    const models = await listUserModels({ apiKey, company });
    assert.deepEqual(models.map(({ id }) => id), expected, company);
    assert.ok(models.every(({ label }) => label), company);
    assert.equal(requests[0].host, host);
    assert.ok(Object.values(requests[0].headers).some((value) => value.includes(apiKey)));
    t.mock.restoreAll();
  }
});
