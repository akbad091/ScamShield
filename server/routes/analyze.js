import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateMessage } from '../services/validate.js';
import { analyzeMessage, AIError } from '../services/aiService.js';
import db from '../db/index.js';

const router = express.Router();

// 10 analyses per minute per IP protects the free API quota.
const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute and try again.' },
});

router.post('/', limiter, async (req, res) => {
  const { message, error } = validateMessage(req.body);
  if (error) return res.status(400).json({ error });

  try {
    const result = await analyzeMessage(message);

    // History is optional: a database problem must not break the analysis.
    try {
      await db.saveAnalysis(result);
    } catch (dbError) {
      console.error('Could not save history:', dbError.message);
    }

    res.json(result);
  } catch (err) {
    if (!(err instanceof AIError)) throw err;
    console.error('AI error:', err.message);
    res.status(err.status).json({ error: err.publicMessage });
  }
});

export default router;
