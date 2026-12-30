const express = require('express');
const db = require('../db');

const router = express.Router();

router.get('/', async (req, res) => {
  if (!db.isEnabled()) return res.json({ enabled: false, items: [] });

  try {
    res.json({ enabled: true, items: await db.getRecent(10) });
  } catch (err) {
    console.error('Could not read history:', err.message);
    res.status(503).json({ error: 'History is temporarily unavailable.' });
  }
});

module.exports = router;
