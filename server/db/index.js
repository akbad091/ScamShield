// ============================================================
//  db/index.js talks to the database (PostgreSQL).
//  Each record belongs to one visitor (one browser).
//  It has six functions:
//    1. isEnabled       -> do we have a database?
//    2. redact          -> hide the private details in a text
//    3. checkVisitorId  -> stop if the visitor id is not correct
//    4. saveAnalysis    -> save one analysis
//    5. getRecent       -> read the last analyses of one visitor
//    6. deleteAnalysis  -> delete one analysis of one visitor
//  The database is optional. The table is in schema.sql.
// ============================================================

import { Pool } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { isVisitorId } from '../services/visitor.js';

// ---------- CONNECTION ----------
// A pool is a group of open connections that we use again and again.
// It only exists when DATABASE_URL is set. If not, pool is null (nothing).
// connectionTimeoutMillis: stop after 3 seconds if the database does not answer.
// idleTimeoutMillis: close a connection that nobody used for 5 seconds.
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 5000,
    })
  : null;

// Vercel can pause our function when there are no requests. A paused function
// cannot close its connections, and the database has a limited number of them.
// attachDatabasePool keeps the function awake until the free connections are closed.
// On your computer it does nothing special.
if (pool) attachDatabasePool(pool);

// If a connection breaks while nobody uses it, show the error. Do not crash the server.
// The ?. means: if pool is null, do nothing.
pool?.on('error', (err) => console.error('Database error:', err.message));

// ---------- FUNCTION 1: isEnabled ----------
// Returns: true if there is a database, false if not
// Used in: server.js and the two routes
const isEnabled = () => pool !== null;

// ---------- FUNCTION 2: redact ----------
// Job:     hide links, emails and long numbers.
// Why:     we ask the AI not to repeat private details, but it can make a mistake.
// Example: redact("Mail a@b.com") gives "Mail [email]"
// The code between / and / is a regex: a pattern to find text.
//   g = find all of them, i = big and small letters are the same
function redact(text) {
  return text
    // Links: start with http://, https:// or www.
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link]')
    // Emails: text @ text . text
    .replace(/\S+@\S+\.\S+/g, '[email]')
    // Long numbers, for example a phone or a card number: 6 characters or more.
    .replace(/\+?\d[\d ().-]{4,}\d/g, '[number]');
}

// ---------- FUNCTION 3: checkVisitorId ----------
// Job:    the last guard before the SQL: no correct visitor id, no query.
// Throws: an error if the id is missing or has a bad shape
// Used in: the three functions below
function checkVisitorId(visitorId) {
  if (!isVisitorId(visitorId)) throw new Error('A correct visitor id is required.');
}

// ---------- FUNCTION 4: saveAnalysis ----------
// Job:     save the level and the summary. The user's message is NOT saved.
// Takes:   visitorId -> the owner of this analysis
//          the result from the AI (we only take riskLevel and summary)
// Used in: server/routes/analyze.js
async function saveAnalysis(visitorId, { riskLevel, summary }) {
  checkVisitorId(visitorId);
  // $1, $2 and $3 are parameters: values are never glued into the SQL text.
  await pool.query('INSERT INTO analyses (visitor_id, risk_level, summary) VALUES ($1, $2, $3)', [
    visitorId,
    riskLevel,
    redact(summary),
  ]);
}

// ---------- FUNCTION 5: getRecent ----------
// Job:     read the last analyses of one visitor, the newest first.
// The old records have visitor_id NULL. "NULL = something" is never true in SQL,
// so nobody can see them.
// Takes:   visitorId -> the owner
//          limit     -> how many we want
// Returns: an array (a list) of { id, riskLevel, summary, createdAt }
// In the SQL, AS gives a new name: risk_level in the table is riskLevel in JavaScript.
// Used in: server/routes/history.js
async function getRecent(visitorId, limit) {
  checkVisitorId(visitorId);
  const { rows } = await pool.query(
    `SELECT id, risk_level AS "riskLevel", summary, created_at AS "createdAt"
     FROM analyses WHERE visitor_id = $1
     ORDER BY created_at DESC, id DESC LIMIT $2`,
    [visitorId, limit]
  );
  return rows;
}

// ---------- FUNCTION 6: deleteAnalysis ----------
// Job:     delete one analysis, only if it belongs to this visitor.
// Takes:   visitorId -> the owner
//          id        -> the number of the analysis
// Returns: true if it is deleted, false when this visitor has no entry with this id
// Used in: server/routes/history.js
async function deleteAnalysis(visitorId, id) {
  checkVisitorId(visitorId);
  const { rowCount } = await pool.query('DELETE FROM analyses WHERE id = $1 AND visitor_id = $2', [
    id,
    visitorId,
  ]);
  return rowCount > 0; // rowCount = how many rows were deleted
}

// ---------- EXPORT ----------
// We export one object, so the tests can replace its functions.
export default { isEnabled, saveAnalysis, getRecent, deleteAnalysis, redact };
