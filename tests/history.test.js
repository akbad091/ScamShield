// ============================================================
//  history.test.js checks that each visitor has a private history.
//  Run it with: npm test
//  It never connects to a database and never calls the real AI.
// ============================================================

import test from 'node:test';
import assert from 'node:assert';
import express from 'express';
import { Pool } from 'pg';
import db from '../server/db/index.js';
import analyzeRouter from '../server/routes/analyze.js';
import historyRouter from '../server/routes/history.js';
import { isVisitorId } from '../server/services/visitor.js';

// Two correct ids, for two different visitors.
const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';

const aiAnswer = {
  riskLevel: 'HIGH',
  riskScore: 91,
  headline: 'Likely a phishing attempt',
  summary: 'This message may be fraudulent.',
  warningSigns: [{ category: 'urgency', title: 'Urgency', description: 'It pressures the reader.' }],
  recommendations: ['Do not click the link.'],
};

// Job:     start a small server with a fake database and a fake AI.
// Returns: call -> sends a request, rows -> gives the rows of the fake database
async function startApp(t) {
  // Row 1 is an old record: it was saved before visitor_id existed.
  let rows = [
    { id: 1, visitorId: null, summary: 'old' },
    { id: 2, visitorId: ALICE, summary: 'alice' },
    { id: 3, visitorId: BOB, summary: 'bob' },
  ];
  t.mock.method(db, 'isEnabled', () => true);
  t.mock.method(db, 'getRecent', async (visitorId) => rows.filter((row) => row.visitorId === visitorId));
  t.mock.method(db, 'saveAnalysis', async (visitorId, { summary }) => {
    rows = [...rows, { id: rows.length + 1, visitorId, summary }];
  });
  t.mock.method(db, 'deleteAnalysis', async (visitorId, id) => {
    const kept = rows.filter((row) => !(row.id === id && row.visitorId === visitorId));
    const isDeleted = kept.length < rows.length;
    rows = kept;
    return isDeleted;
  });

  // Only the calls to Groq are fake. The calls to our own server are real.
  process.env.GROQ_API_KEY = 'test-key';
  const realFetch = global.fetch;
  t.mock.method(global, 'fetch', async (url, options) =>
    String(url).startsWith('https://api.groq.com')
      ? new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(aiAnswer) } }] }))
      : realFetch(url, options)
  );

  const app = express().set('trust proxy', 1).use(express.json());
  app.use('/api/analyze', analyzeRouter).use('/api/history', historyRouter);
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));

  const call = (method, path, { cookie, headers = {}, body } = {}) =>
    fetch(`http://localhost:${server.address().port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }), ...headers },
      body: body && JSON.stringify(body),
    });
  return { call, rows: () => rows };
}

const summaries = async (response) => (await response.json()).items.map((item) => item.summary);
const cookieId = (setCookie) => setCookie.match(/^visitor_id=([^;]+)/)[1];

// ---------- TEST 1: read ----------
test('shows a visitor only their own history', async (t) => {
  const { call } = await startApp(t);

  const response = await call('GET', '/api/history', { cookie: `visitor_id=${ALICE}` });
  // A shared cache must never keep a private history.
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await summaries(response), ['alice']);
  assert.deepEqual(await summaries(await call('GET', '/api/history', { cookie: `theme=x; visitor_id=${BOB}` })), ['bob']);
  // No cookie: an empty list, not the old records.
  assert.deepEqual(await summaries(await call('GET', '/api/history')), []);
});

// ---------- TEST 2: delete ----------
test('deletes only the entries of the same visitor', async (t) => {
  const { call, rows } = await startApp(t);
  const remove = async (id, cookie) => (await call('DELETE', `/api/history/${id}`, { cookie })).status;

  assert.equal(await remove(3, `visitor_id=${ALICE}`), 404); // Bob's entry
  assert.equal(await remove(1, `visitor_id=${ALICE}`), 404); // an old record
  assert.equal(await remove(2), 404);                        // no cookie
  assert.equal(rows().length, 3);                            // nothing was deleted

  assert.equal(await remove(2, `visitor_id=${ALICE}`), 204); // her own entry
  assert.deepEqual(rows().map((row) => row.id), [1, 3]);
});

// ---------- TEST 3: false cookies ----------
test('refuses forged cookies and never shows old records', async (t) => {
  const { call, rows } = await startApp(t);
  const forged = ['null', 'undefined', '', '1', "' OR '1'='1", `${ALICE}x`, ALICE.replace('-4', '-1'), '%00'];

  for (const value of forged) {
    const cookie = `visitor_id=${value}`;
    assert.deepEqual(await summaries(await call('GET', '/api/history', { cookie })), [], value);
    assert.equal((await call('DELETE', '/api/history/1', { cookie })).status, 404, value);
  }
  // The bad values never arrived at the database functions.
  assert.equal(db.getRecent.mock.callCount(), 0);
  assert.equal(db.deleteAnalysis.mock.callCount(), 0);

  // A correct id that the attacker invented: it has no records.
  const invented = 'visitor_id=33333333-3333-4333-8333-333333333333';
  assert.deepEqual(await summaries(await call('GET', '/api/history', { cookie: invented })), []);

  // An analysis with a false cookie gets a new, correct id.
  const response = await call('POST', '/api/analyze', { cookie: 'visitor_id=null', body: { message: 'hi' } });
  const newId = cookieId(response.headers.get('set-cookie'));
  assert.ok(isVisitorId(newId));
  assert.equal(rows().at(-1).visitorId, newId);
});

// ---------- TEST 4: the cookie of a new analysis ----------
test('gives a new visitor a cookie and keeps it for the next analysis', async (t) => {
  const { call, rows } = await startApp(t);

  const first = await call('POST', '/api/analyze', { body: { message: 'hi' } });
  assert.equal(first.status, 200);
  const id = cookieId(first.headers.get('set-cookie'));
  assert.ok(isVisitorId(id));

  const second = await call('POST', '/api/analyze', { cookie: `visitor_id=${id}`, body: { message: 'hi' } });
  assert.equal(cookieId(second.headers.get('set-cookie')), id);
  assert.deepEqual(rows().slice(-2).map((row) => row.visitorId), [id, id]);

  // Another new visitor gets another id.
  const other = await call('POST', '/api/analyze', { body: { message: 'hi' } });
  assert.notEqual(cookieId(other.headers.get('set-cookie')), id);

  // The id stays in the cookie: the answer for the page does not contain it.
  assert.ok(!(await second.text()).includes(id));
});

// ---------- TEST 5: the cookie settings ----------
test('uses a Secure cookie on HTTPS and a normal one on localhost', async (t) => {
  const { call } = await startApp(t);
  const setCookie = async (headers) =>
    (await call('POST', '/api/analyze', { headers, body: { message: 'hi' } })).headers.get('set-cookie');

  const online = await setCookie({ 'X-Forwarded-Proto': 'https' }); // like Vercel
  const local = await setCookie({});                                // http://localhost
  for (const cookie of [online, local]) {
    for (const setting of [/; HttpOnly/, /; SameSite=Lax/, /; Path=\//, /; Max-Age=31536000/]) assert.match(cookie, setting);
    assert.doesNotMatch(cookie, /Domain=/); // only our own website gets the cookie
  }
  assert.match(online, /; Secure/);
  assert.doesNotMatch(local, /; Secure/);
});

// ---------- TEST 6: no database, no cookie ----------
test('sets no cookie when history is disabled', async (t) => {
  const { call } = await startApp(t);
  db.isEnabled.mock.mockImplementation(() => false);
  const response = await call('POST', '/api/analyze', { body: { message: 'hi' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
});

// Job: load the real db/index.js with a false address. Nothing connects to it.
// "?copy" makes Node load a new copy of the file, so it reads the false address.
async function loadRealDb(copy) {
  const before = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://fake:fake@127.0.0.1:1/fake';
  try {
    return (await import(`../server/db/index.js?${copy}`)).default;
  } finally {
    if (before === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = before;
  }
}

// ---------- TEST 7: the real SQL ----------
// The tests above use fake database functions. Here we use the real ones,
// but Pool.query is fake: it writes down the SQL and never sends it.
test('puts the visitor id in every query and refuses a missing one', async (t) => {
  const query = t.mock.method(Pool.prototype, 'query', async () => ({ rows: [], rowCount: 0 }));
  const realDb = await loadRealDb('sql');

  await realDb.saveAnalysis(ALICE, aiAnswer);
  await realDb.getRecent(ALICE, 10);
  await realDb.deleteAnalysis(ALICE, 5);
  const [insert, select, remove] = query.mock.calls.map((call) => call.arguments);

  assert.match(insert[0], /INSERT INTO analyses \(visitor_id, risk_level, summary\) VALUES \(\$1, \$2, \$3\)/);
  assert.deepEqual(insert[1], [ALICE, 'HIGH', aiAnswer.summary]);
  assert.match(select[0], /WHERE visitor_id = \$1/);
  assert.deepEqual(select[1], [ALICE, 10]);
  assert.match(remove[0], /WHERE id = \$1 AND visitor_id = \$2/);
  assert.deepEqual(remove[1], [5, ALICE]);

  // No correct id: an error, and no SQL.
  for (const bad of [undefined, null, '', 'abc']) {
    await assert.rejects(realDb.saveAnalysis(bad, aiAnswer), /visitor id/);
    await assert.rejects(realDb.getRecent(bad, 10), /visitor id/);
    await assert.rejects(realDb.deleteAnalysis(bad, 5), /visitor id/);
  }
  assert.equal(query.mock.callCount(), 3);
});

// ---------- TEST 8: the connections on Vercel ----------
// attachDatabasePool listens to the "release" event of the pool:
// a query is finished, so the connection is free and can be closed in time.
test('attaches the pool to the Vercel function', async (t) => {
  const on = t.mock.method(Pool.prototype, 'on');
  const realDb = await loadRealDb('pool');
  assert.equal(realDb.isEnabled(), true);
  assert.ok(on.mock.calls.some((call) => call.arguments[0] === 'release'));
});
