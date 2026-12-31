// ============================================================
//  db/index.js talks to the database (PostgreSQL).
//  It has five functions:
//    1. isEnabled       -> do we have a database?
//    2. redact          -> hide the private details in a text
//    3. saveAnalysis    -> save one analysis
//    4. getRecent       -> read the last analyses
//    5. deleteAnalysis  -> delete one analysis
//  The database is optional. The table is in schema.sql.
// ============================================================

import { Pool } from 'pg';

// ---------- CONNECTION ----------
// A pool is a group of open connections that we use again and again.
// It only exists when DATABASE_URL is set. If not, pool is null (nothing).
// connectionTimeoutMillis: stop after 3 seconds if the database does not answer.
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 })
  : null;

// If a connection breaks while nobody uses it, show the error. Do not crash the server.
// The ?. means: if pool is null, do nothing.
pool?.on('error', (err) => console.error('Database error:', err.message));

// ---------- FUNCTION 1: isEnabled ----------
// Returns: true if there is a database, false if not
// Used in: server.js and server/routes/history.js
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

// ---------- FUNCTION 3: saveAnalysis ----------
// Job:     save the level and the summary. The user's message is NOT saved.
// Takes:   the result from the AI (we only take riskLevel and summary)
// Used in: server/routes/analyze.js
async function saveAnalysis({ riskLevel, summary }) {
  if (!pool) return; // no database? Stop here. This is not an error.
  // $1 and $2 are parameters: values are never glued into the SQL text.
  await pool.query('INSERT INTO analyses (risk_level, summary) VALUES ($1, $2)', [
    riskLevel,
    redact(summary),
  ]);
}

// ---------- FUNCTION 4: getRecent ----------
// Job:     read the last analyses, the newest first.
// Takes:   limit -> how many we want
// Returns: an array (a list) of { id, riskLevel, summary, createdAt }
// In the SQL, AS gives a new name: risk_level in the table is riskLevel in JavaScript.
// Used in: server/routes/history.js
async function getRecent(limit) {
  const { rows } = await pool.query(
    `SELECT id, risk_level AS "riskLevel", summary, created_at AS "createdAt"
     FROM analyses ORDER BY created_at DESC, id DESC LIMIT $1`,
    [limit]
  );
  return rows;
}

// ---------- FUNCTION 5: deleteAnalysis ----------
// Job:     delete one analysis.
// Takes:   id -> the number of the analysis
// Returns: true if it is deleted, false when no entry has this id
// Used in: server/routes/history.js
async function deleteAnalysis(id) {
  const { rowCount } = await pool.query('DELETE FROM analyses WHERE id = $1', [id]);
  return rowCount > 0; // rowCount = how many rows were deleted
}

// ---------- EXPORT ----------
// We export one object, so the tests can replace its functions.
export default { isEnabled, saveAnalysis, getRecent, deleteAnalysis, redact };
