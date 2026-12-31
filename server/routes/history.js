// ============================================================
//  history.js has the routes for the saved analyses.
//  It does two things:
//    1. GET    /api/history      -> read the last 10 analyses of this visitor
//    2. DELETE /api/history/:id  -> delete one analysis of this visitor
//  The history works only when there is a database (DATABASE_URL).
// ============================================================

import express from 'express';
import db from '../db/index.js';
import { readVisitorId } from '../services/visitor.js';

// A router is a small group of routes. server.js connects it to /api/history.
const router = express.Router();
const MAX_ID = 2147483647; // largest PostgreSQL SERIAL value

// ---------- ROUTE 1: GET /api/history ----------
// Job:     give the last 10 analyses of this visitor.
// Returns: { enabled: true, items: [...] }  if there is a database
//          { enabled: false, items: [] }    if there is no database
//          { error: "..." }                 if the database has a problem
router.get('/', async (req, res) => {
  // The list is private: the browser and the proxies must not keep a copy.
  res.set('Cache-Control', 'private, no-store');

  // No database? This is not an error. We send an empty list.
  if (!db.isEnabled()) return res.json({ enabled: false, items: [] });

  // No correct cookie? This visitor has no history yet.
  const visitorId = readVisitorId(req);
  if (!visitorId) return res.json({ enabled: true, items: [] });

  try {
    res.json({ enabled: true, items: await db.getRecent(visitorId, 10) });
  } catch (err) {
    // The real detail stays on the server. The user sees a simple message.
    console.error('Could not read history:', err.message);
    res.status(503).json({ error: 'History is temporarily unavailable.' }); // 503 = not available now
  }
});

// ---------- ROUTE 2: DELETE /api/history/:id ----------
// Job:     delete one analysis of this visitor.
// Takes:   req.params.id -> the number in the address
// Example: DELETE /api/history/5 deletes the analysis number 5
// Returns: nothing (204)      if it is deleted
//          { error: "..." }   if there is a problem
router.delete('/:id', async (req, res) => {
  // No database? There is nothing to delete.
  if (!db.isEnabled()) return res.status(404).json({ error: 'History is disabled.' }); // 404 = not found

  // The id in the address is a text ("5"). Number() makes it a number (5).
  const id = Number(req.params.id);

  // Check the id before we use it:
  //   1. /^\d+$/ means: only digits (0 to 9). "abc" and "1.5" are bad.
  //   2. it must be 1 or more
  //   3. it must not be bigger than MAX_ID
  if (!/^\d+$/.test(req.params.id) || id < 1 || id > MAX_ID) {
    return res.status(400).json({ error: 'Invalid history entry.' });
  }

  const visitorId = readVisitorId(req);

  try {
    // deleteAnalysis gives false when this visitor has no entry with this id.
    // The answer is the same for "not yours" and "does not exist":
    // the visitor cannot learn which ids exist.
    const isDeleted = visitorId !== null && (await db.deleteAnalysis(visitorId, id));
    if (!isDeleted) return res.status(404).json({ error: 'This entry no longer exists.' });
    res.status(204).end(); // 204 = it worked, and there is nothing to send back
  } catch (err) {
    console.error('Could not delete history entry:', err.message);
    res.status(503).json({ error: 'History is temporarily unavailable.' });
  }
});

// ---------- EXPORT ----------
// server.js imports this router.
export default router;
