// ============================================================
//  analyze.js is the route (the address) that checks a message.
//  Address: POST /api/analyze
//  The steps:
//    1. count the requests          -> limiter
//       and read the JSON           -> express.json
//    2. check the user's message    -> validateMessage
//       and the key for a file      -> readUserKey
//    3. ask the AI                  -> analyzeMessage
//    4. save the result             -> db.saveAnalysis
//    5. send the result to the page -> res.json
// ============================================================

// ---------- IMPORTS (tools from other files) ----------
import express from 'express';
import { createLimiter } from './limiter.js';
import { validateMessage } from '../services/validate.js';
import { analyzeMessage } from '../services/aiService.js';
import { AIError } from '../services/providers.js';
import { readUserKey } from '../services/userKey.js';
import { ensureVisitorId } from '../services/visitor.js';
import db from '../db/index.js';

// A router is a small group of routes. server.js connects it to /api/analyze.
const router = express.Router();

// ---------- JSON ----------
// Read the JSON that the browser sends and put it in req.body.
// Two images of 1 MB fit in 3 MB. More is refused: server.js sends the 413 error.
// Vercel refuses more than 4.5 MB.
const readJson = express.json({ limit: '3mb' });

// ---------- ROUTE: POST /api/analyze ----------
// Job:     analyze one message or image. The image is never saved.
// Takes:   req.body -> { message: "..." }, and source: "file" for the text of a file
//          { images: ["data:image/jpeg..."] } for a photo
//          { apiKey, company, model } if the visitor uses their own key. We never save it.
// Returns: the result from the AI   if everything is good
//          { error: "..." }         if there is a problem
// Order:   limiter runs first (before we read a big request), then readJson, then our function.
router.post('/', createLimiter(), readJson, async (req, res) => {
  // Step 1: Check the message. We get a message OR an error.
  const { message, isFile, images, error } = validateMessage(req.body);
  if (error) return res.status(400).json({ error }); // 400 = the user sent something wrong
  const userKey = readUserKey(req.body);
  if (userKey.error) return res.status(400).json({ error: userKey.error });
  // A file or a photo uses many tokens, so it needs the visitor's own key.
  // The page asks for the key too, but a request can come without our page.
  if ((isFile || images.length > 0) && !userKey.apiKey) {
    return res.status(403).json({ error: 'To scan a file or a photo, add your own API key. A Groq key is free.' });
  }

  try {
    // Step 2: Ask the AI. await = wait for the answer.
    const result = await analyzeMessage(message, {
      isFile,
      images,
      userKey,
      country: req.get('x-vercel-ip-country'), // Vercel adds it. On your computer it is undefined.
    });

    // Step 3: Save the result in the database, with the id of this visitor.
    // ensureVisitorId also sends the cookie. No database? Then no cookie.
    // History is optional: a database problem must not break the analysis.
    // This is why there is a second try/catch here.
    try {
      if (db.isEnabled()) await db.saveAnalysis(ensureVisitorId(req, res), result);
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
