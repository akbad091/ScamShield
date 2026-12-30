const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { validateMessage } = require('../services/validate');
const { analyzeMessage, AIError } = require('../services/aiService');
const db = require('../db');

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

module.exports = router;
