// ============================================================
//  server.js is the start of the project. "npm start" runs this file.
//  The steps:
//    1. read the secret values from .env
//    2. create the Express app
//    3. add the security headers
//    4. connect the addresses (routes)
//    5. handle the errors
//    6. start the server
//  The order is important: Express checks the lines from top to bottom.
// ============================================================

// ---------- IMPORTS (tools from other files) ----------
// This import must stay first: the imports below read the variables from .env.
import 'dotenv/config';

// fileURLToPath = makes a normal folder path, express = the web server, helmet = the security headers
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';

// Our own files
import analyzeRouter from './server/routes/analyze.js';
import historyRouter from './server/routes/history.js';
import modelsRouter from './server/routes/models.js';
import db from './server/db/index.js';
import { isAIConfigured } from './server/services/providers.js';

// ---------- THE APP ----------
const app = express();
// The "door number" of the server. Use PORT from .env. If there is no PORT, use 3000.
const PORT = process.env.PORT || 3000;

// Online, one proxy (Vercel) stands between the visitor and this server.
// It writes the visitor's IP in the X-Forwarded-For header.
// 1 = trust only the last proxy. Without this line, all visitors look like one IP,
// and the limiter in analyze.js stops everybody together.
// Do not write true: then a visitor could send a false IP and escape the limiter.
app.set('trust proxy', 1);

// ---------- SECURITY ----------
// app.use() adds a step that runs for each request.
// helmet adds security headers. The Content-Security-Policy tells the browser:
// "only load files from our own website".
app.use(
  helmet({
    contentSecurityPolicy: {
      // Do not force HTTPS: the demo runs on http://localhost
      directives: { upgradeInsecureRequests: null },
    },
  })
);

// ---------- ROUTE: GET /api/health ----------
// Job:     a quick test: is the server OK?
// Returns: { ok, aiConfigured, historyEnabled }
// We only say if the key exists (true or false). We never send the key.
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    aiConfigured: isAIConfigured(),
    historyEnabled: db.isEnabled(),
  });
});

// ---------- CONNECT THE OTHER ROUTES ----------
// The code of these addresses is in server/routes/.
app.use('/api/analyze', analyzeRouter);
app.use('/api/history', historyRouter);
app.use('/api/models', modelsRouter);

// Any other address that starts with /api does not exist: 404 = not found.
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Send the files of the public folder: the page, the styles, the scripts, the images.
// Only this folder is visible. The server code and .env stay private.
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

// ---------- ERROR HANDLER ----------
// If a route has an error that nobody handled, it arrives here.
// It must have 4 parameters: this is how Express knows it is an error handler.
// Never send the real error to the browser: it can show private details.
app.use((err, req, res, next) => {
  // The body is too big. The limit is in server/routes/analyze.js.
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The message or the image is too big.' });
  }
  // The body is not correct JSON.
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request was not valid JSON.' });
  }
  // All other errors: the detail stays on the server, the user sees a simple message.
  console.error(err.message);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

// ---------- START ----------
// Start the server and wait for requests.
// The function runs one time, when the server is ready.
app.listen(PORT, () => {
  console.log(`ScamShield is running on http://localhost:${PORT}`);
  if (!isAIConfigured()) {
    console.warn('WARNING: there is no AI key. Add GROQ_API_KEY to .env to analyze messages.');
  }
  console.log(db.isEnabled() ? 'History: enabled' : 'History: disabled (no DATABASE_URL)');
});
