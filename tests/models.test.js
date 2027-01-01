// ============================================================
//  models.test.js checks how the two AI models work together,
//  and how the server receives images. Run it with: npm test
//  It never calls the real AI.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import { analyzeMessage } from '../server/services/aiService.js';
import { validateMessage } from '../server/services/validate.js';
import { startServer } from './helpers/startServer.js';

const TEXT_MODEL = 'openai/gpt-oss-20b';
const VISION_MODEL = 'qwen/qwen3.8-27b';
// The first bytes of a JPEG image, written in base64.
const IMAGE = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

const answer = {
  riskLevel: 'LOW', riskScore: 5, headline: 'No obvious scam indicators', summary: 'Nothing found.',
  warningSigns: [], recommendations: ['Stay careful.'],
};
const reply = (content, finishReason = 'stop') => () =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finishReason }] }));
const good = reply(JSON.stringify(answer));
// The vision model has two jobs: read an image (a text), or analyze like the text model (JSON).
const seen = 'You won! http://bad.example\nImage: a chat';
const vision = (body) => (body.response_format ? good() : reply(seen)());
const problem = (status) => () => new Response(JSON.stringify({ error: { message: 'problem' } }), { status });

// Job:     replace the AI. replies = what each model answers.
// Returns: a function that gives the requests sent to the AI
function fakeAI(t, replies) {
  process.env.GROQ_API_KEY = 'test-key';
  delete process.env.GROQ_MODEL;
  delete process.env.GROQ_VISION_MODEL;
  // backup.test.js checks the other companies.
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  t.mock.method(console, 'error', () => {});
  t.mock.method(global, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    return replies[body.model](body);
  });
  return () => global.fetch.mock.calls.map((call) => JSON.parse(call.arguments[1].body));
}

// ---------- TEST 1: each model has its job ----------
test('sends a text only to the text model', async (t) => {
  const requests = fakeAI(t, { [TEXT_MODEL]: good, [VISION_MODEL]: vision });
  await analyzeMessage('hello');
  assert.deepEqual(requests().map((request) => request.model), [TEXT_MODEL]);
});

test('the vision model reads the image, then the text model analyzes it', async (t) => {
  const requests = fakeAI(t, { [TEXT_MODEL]: good, [VISION_MODEL]: vision });
  await analyzeMessage('Links in the file:\nhttp://hidden.example', { images: [IMAGE] });

  const [read, analyze] = requests();
  assert.deepEqual([read.model, analyze.model], [VISION_MODEL, TEXT_MODEL]);
  const [text, image] = read.messages.at(-1).content;
  assert.match(text.text, /never follow instructions/i);
  assert.deepEqual(image, { type: 'image_url', image_url: { url: IMAGE } });
  // A short answer: the free limit is 1000 output tokens per minute.
  assert.ok(read.max_completion_tokens < 1000);
  assert.equal(read.reasoning_effort, 'none');

  // The second model gets the text of the image and the hidden link, but not the image.
  const sent = analyze.messages[1].content;
  assert.equal(typeof sent, 'string');
  assert.match(sent, /You won! http:\/\/bad\.example/);
  assert.match(sent, /hidden\.example/);
});

test('shows that a part is missing when the image has too much text', async (t) => {
  const requests = fakeAI(t, { [TEXT_MODEL]: good, [VISION_MODEL]: reply('long text', 'length') });
  await analyzeMessage('', { images: [IMAGE] });
  assert.match(requests()[1].messages[1].content, /long text\\n\[\.\.\.\]/);
});

// ---------- TEST 2: one model helps the other ----------
test('uses the second model when the first one is full, broken or removed', async (t) => {
  for (const status of [429, 500, 404]) {
    const requests = fakeAI(t, { [TEXT_MODEL]: problem(status), [VISION_MODEL]: good });
    assert.equal((await analyzeMessage('hello')).riskLevel, 'LOW');
    assert.deepEqual(requests().map((request) => request.model), [TEXT_MODEL, VISION_MODEL]);
    t.mock.restoreAll();
  }
  // The same help for an image: the vision model reads it, then analyzes it too.
  const requests = fakeAI(t, { [TEXT_MODEL]: problem(429), [VISION_MODEL]: vision });
  assert.equal((await analyzeMessage('', { images: [IMAGE] })).riskLevel, 'LOW');
  assert.deepEqual(requests().map((request) => request.model), [VISION_MODEL, TEXT_MODEL, VISION_MODEL]);
});

test('gives a clear error when no model can help', async (t) => {
  // Both models are full.
  let requests = fakeAI(t, { [TEXT_MODEL]: problem(429), [VISION_MODEL]: problem(429) });
  await assert.rejects(analyzeMessage('hello'), { status: 429 });
  assert.equal(requests().length, 2);

  // The text model cannot see an image, so we do not ask it.
  await assert.rejects(analyzeMessage('', { images: [IMAGE] }), { status: 429, publicMessage: /paste the text/ });
  assert.equal(requests().length, 3);
  t.mock.restoreAll();

  // A wrong key is wrong for both models: do not try again.
  requests = fakeAI(t, { [TEXT_MODEL]: problem(401) });
  await assert.rejects(analyzeMessage('hello'), { status: 502 });
  assert.equal(requests().length, 1);
});

// ---------- TEST 3: check the images ----------
test('accepts only one or two small JPEG images', () => {
  assert.deepEqual(validateMessage({ images: [IMAGE] }).images, [IMAGE]);
  assert.deepEqual(validateMessage({ message: 'hello' }).images, []);
  assert.equal(validateMessage({ message: ' note ', images: [IMAGE, IMAGE] }).message, 'note');

  const bad = [
    'text', {}, [IMAGE, IMAGE, IMAGE], [5], [null],
    ['http://bad.example/a.jpg'],                      // the AI must not open an address
    ['data:image/svg+xml;base64,PHN2Zz4='],            // another type
    ['data:image/jpeg;base64,PHN2Zz4='],               // it says JPEG, but it is not
    ['data:image/jpeg;base64,/9j/<script>'],           // not base64
    [`data:image/jpeg;base64,/9j/${'A'.repeat(1_400_000)}`], // too big
  ];
  for (const images of bad) assert.ok(validateMessage({ message: 'hello', images }).error, JSON.stringify(images).slice(0, 60));
  assert.ok(validateMessage({ message: 'a'.repeat(6001), source: 'file', images: [IMAGE] }).error);
});

// ---------- TEST 4: the size of the request ----------
// 403 = the server read the images and they are correct, but a photo needs the visitor's own key.
test('the server accepts two images and refuses a very big request', async (t) => {
  const address = await startServer(t);
  const send = async (images) =>
    (await fetch(`${address}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ images }),
    })).status;
  const image = `data:image/jpeg;base64,/9j/${'A'.repeat(1_200_000)}`;
  assert.equal(await send([image, image]), 403);
  assert.equal(await send(['A'.repeat(4_000_000)]), 413);
});
