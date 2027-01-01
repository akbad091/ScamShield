// ============================================================
//  startServer.js starts the real server.js for a test.
//  It uses a free port, no real key and no real database.
// ============================================================

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

// Takes:   t -> the test. The server stops at the end of the test.
// Returns: the address of the server, for example "http://localhost:51234"
export async function startServer(t) {
  // Find a free port: open a small server on port 0, read its number, close it.
  const probe = createServer().listen(0);
  await new Promise((resolve) => probe.once('listening', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));

  // The empty values hide the ones in .env.
  const server = spawn(process.execPath, ['server.js'], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    env: { ...process.env, PORT: String(port), DATABASE_URL: '', GROQ_API_KEY: '', GEMINI_API_KEY: '', OPENROUTER_API_KEY: '' },
  });
  t.after(() => server.kill());
  // Wait for the first text in the terminal: it means the server is ready.
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('error', reject);
    server.once('exit', (code) => reject(new Error(`server.js stopped with code ${code}`)));
  });
  return `http://localhost:${port}`;
}
