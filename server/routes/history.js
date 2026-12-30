const express = require('express');
const db = require('../db');

const router = express.Router();
const MAX_ID = 2147483647; // largest PostgreSQL SERIAL value

router.get('/', async (req, res) => {
  if (!db.isEnabled()) return res.json({ enabled: false, items: [] });

  try {
    res.json({ enabled: true, items: await db.getRecent(10) });
  } catch (err) {
    console.error('Could not read history:', err.message);
    res.status(503).json({ error: 'History is temporarily unavailable.' });
  }
});

router.delete('/:id', async (req, res) => {
  if (!db.isEnabled()) return res.status(404).json({ error: 'History is disabled.' });

  const id = Number(req.params.id);
  if (!/^\d+$/.test(req.params.id) || id < 1 || id > MAX_ID) {
    return res.status(400).json({ error: 'Invalid history entry.' });
  }

  try {
    if (!(await db.deleteAnalysis(id))) return res.status(404).json({ error: 'This entry no longer exists.' });
    res.status(204).end();
  } catch (err) {
    console.error('Could not delete history entry:', err.message);
    res.status(503).json({ error: 'History is temporarily unavailable.' });
  }
});

module.exports = router;
