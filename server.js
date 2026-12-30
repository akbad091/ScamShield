// Must stay first: the imports below read the variables from .env.
import 'dotenv/config';

import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';

import analyzeRouter from './server/routes/analyze.js';
import historyRouter from './server/routes/history.js';
import db from './server/db/index.js';

const app = express();
const PORT = process.env.PORT || 3000;

// Security headers. The Content-Security-Policy only allows our own files.
app.use(
  helmet({
    contentSecurityPolicy: {
      // Do not force HTTPS: the demo runs on http://localhost
      directives: { upgradeInsecureRequests: null },
    },
  })
);

// Same-origin only, unless ALLOWED_ORIGIN is set.
app.use('/api', cors({ origin: process.env.ALLOWED_ORIGIN || false }));
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GROQ_API_KEY),
    historyEnabled: db.isEnabled(),
  });
});

app.use('/api/analyze', analyzeRouter);
app.use('/api/history', historyRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

// Last-resort error handler: never send stack traces to the browser.
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The message is too long.' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request was not valid JSON.' });
  }
  console.error(err.message);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.listen(PORT, () => {
  console.log(`ScamShield is running on http://localhost:${PORT}`);
  if (!process.env.GROQ_API_KEY) {
    console.warn('WARNING: GROQ_API_KEY is missing. Add it to .env to analyze messages.');
  }
  console.log(db.isEnabled() ? 'History: enabled' : 'History: disabled (no DATABASE_URL)');
});
