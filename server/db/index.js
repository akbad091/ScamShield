import { Pool } from 'pg';

// The pool only exists when DATABASE_URL is set.
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 })
  : null;

// An idle connection error must not crash the server.
pool?.on('error', (err) => console.error('Database error:', err.message));

const isEnabled = () => pool !== null;

// The AI summary could still quote a detail, so mask links, emails and long numbers.
function redact(text) {
  return text
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link]')
    .replace(/\S+@\S+\.\S+/g, '[email]')
    .replace(/\+?\d[\d ().-]{4,}\d/g, '[number]');
}

async function saveAnalysis({ riskLevel, summary }) {
  if (!pool) return;
  // $1 and $2 are parameters: values are never glued into the SQL text.
  await pool.query('INSERT INTO analyses (risk_level, summary) VALUES ($1, $2)', [
    riskLevel,
    redact(summary),
  ]);
}

async function getRecent(limit) {
  const { rows } = await pool.query(
    `SELECT id, risk_level AS "riskLevel", summary, created_at AS "createdAt"
     FROM analyses ORDER BY created_at DESC, id DESC LIMIT $1`,
    [limit]
  );
  return rows;
}

// Returns false when no entry has this id.
async function deleteAnalysis(id) {
  const { rowCount } = await pool.query('DELETE FROM analyses WHERE id = $1', [id]);
  return rowCount > 0;
}

// One object, so the tests can replace its functions.
export default { isEnabled, saveAnalysis, getRecent, deleteAnalysis, redact };
