// ============================================================
//  analyze.js is the route (the address) that checks a message.
//  Address: POST /api/analyze
//  The steps:
//    1. count the requests          -> limiter
//    2. check the user's message    -> validateMessage
//    3. ask the AI                  -> analyzeMessage
//    4. save the result             -> db.saveAnalysis
//    5. send the result to the page -> res.json
// ============================================================

// ---------- IMPORTS (tools from other files) ----------
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateMessage } from '../services/validate.js';
import { analyzeMessage, AIError } from '../services/aiService.js';
import db from '../db/index.js';

// A router is a small group of routes. server.js connects it to /api/analyze.
const router = express.Router();

// ---------- LIMITER (stops too many requests) ----------
// 10 analyses per minute per IP protects the free API quota.
// An IP is the internet address of the user.
const limiter = rateLimit({
  windowMs: 60 * 1000,        // the time: 60 seconds x 1000 = 1 minute in milliseconds
  limit: 10,                  // 10 requests in this time, not more
  standardHeaders: 'draft-8', // tell the browser how many requests are left
  legacyHeaders: false,       // do not send the old type of headers
  message: { error: 'Too many requests. Please wait a minute and try again.' },
});

// ---------- ROUTE: POST /api/analyze ----------
// Job:     analyze one message.
// Takes:   req.body -> { message: "..." }
// Returns: the result from the AI   if everything is good
//          { error: "..." }         if there is a problem
// Order:   limiter runs first, then our function.
router.post('/', limiter, async (req, res) => {
  // Step 1: Check the message. We get a message OR an error.
  const { message, error } = validateMessage(req.body);
  if (error) return res.status(400).json({ error }); // 400 = the user sent something wrong

  try {
    // Step 2: Ask the AI. await = wait for the answer.
    const result = await analyzeMessage(message);

    // Step 3: Save the result in the database.
    // History is optional: a database problem must not break the analysis.
    // This is why there is a second try/catch here.
    try {
      await db.saveAnalysis(result);
    } catch (dbError) {
      console.error('Could not save history:', dbError.message);
    }

    // Step 4: Send the result to the page.
    res.json(result);
  } catch (err) {
    // Not an AI problem? Throw it again. The error handler in server.js takes it.
    if (!(err instanceof AIError)) throw err;

    // An AI problem: the real detail stays on the server,
    // and the user sees only the simple message.
    console.error('AI error:', err.message);
    res.status(err.status).json({ error: err.publicMessage });
  }
});

// ---------- EXPORT ----------
// server.js imports this router.
export default router;
