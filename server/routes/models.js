// ============================================================
//  models.js checks the API key of a visitor.
//  Address: POST /api/models
//  POST and not GET: a key must never be in an address, because
//  addresses are written in logs and in the browser history.
// ============================================================

import express from 'express';
import { createLimiter } from './limiter.js';
import { AIError } from '../services/aiService.js';
import { checkKey, listUserModels } from '../services/userKey.js';

const router = express.Router();

// ---------- ROUTE: POST /api/models ----------
// Takes:   req.body -> { apiKey: "gsk_..." }
// Returns: { models: [{ id, label }] }  if the key works
//          { error: "..." }             if there is a problem
router.post('/', createLimiter(), express.json({ limit: '2kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store'); // nobody keeps a copy of the answer
  const { apiKey, error } = checkKey(req.body?.apiKey);
  if (error) return res.status(400).json({ error });

  try {
    res.json({ models: await listUserModels(apiKey) });
  } catch (err) {
    if (!(err instanceof AIError)) throw err;
    console.error('User key:', err.message); // the message never contains the key
    res.status(err.status).json({ error: err.publicMessage });
  }
});

// ---------- EXPORT ----------
export default router;
