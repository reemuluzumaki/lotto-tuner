import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { getGame, SOURCES, DATA_DIR } from './data.mjs';
import { getJackpot } from './jackpot.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROD = process.argv.includes('--prod');
const ON_RENDER = Boolean(process.env.RENDER || process.env.RENDER_EXTERNAL_URL);
const PORT = Number(process.env.PORT) || 5173;
const HOST = ON_RENDER ? '0.0.0.0' : '127.0.0.1';

const app = express();

// Allow Google Sites (and similar) to embed the app in an iframe.
app.use((_req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "frame-ancestors 'self' https://sites.google.com https://*.googleusercontent.com https://*.google.com",
  );
  res.removeHeader('X-Frame-Options');
  next();
});

app.get('/api/draws/:game', async (req, res) => {
  const { game } = req.params;
  if (!SOURCES[game]) return res.status(404).json({ error: 'unknown game' });
  try {
    res.json(await getGame(game, { refresh: req.query.refresh === '1', auto: req.query.auto === '1' }));
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});


app.get('/api/jackpot/:game', async (req, res) => {
  const { game } = req.params;
  if (!SOURCES[game]) return res.status(404).json({ error: 'unknown game' });
  try {
    res.json(await getJackpot(game, { refresh: req.query.refresh === '1' }));
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'lotto-tuner', mode: PROD ? 'production' : 'dev', pid: process.pid, host: HOST }));
// Used by stop-lotto-tuner.vbs on the local PC. Disabled on Render so it cannot be called publicly.
if (!ON_RENDER) {
  app.post('/api/shutdown', (req, res) => {
    // custom header => browsers can't send this cross-site without a CORS preflight (which we never allow)
    if (req.get('X-Lotto-Tuner') !== 'stop') return res.status(403).json({ error: 'missing X-Lotto-Tuner: stop header' });
    res.json({ ok: true, stopping: true });
    setTimeout(() => process.exit(0), 200);
  });
}

if (PROD) {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

const PID_FILE = path.join(DATA_DIR, 'server.pid');
async function warmCaches() {
  for (const game of Object.keys(SOURCES)) {
    try {
      await getGame(game, { refresh: true });
      console.log(`Warmed draw cache for ${game}`);
    } catch (e) {
      console.warn(`Startup draw fetch failed for ${game}: ${e.message}`);
    }
    try {
      await getJackpot(game, { refresh: true });
      console.log(`Warmed jackpot cache for ${game}`);
    } catch (e) {
      console.warn(`Startup jackpot fetch failed for ${game}: ${e.message}`);
    }
  }
}
const server = app.listen(PORT, HOST, () => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PID_FILE, String(process.pid));
  const where = ON_RENDER ? `port ${PORT} on ${HOST}` : `http://localhost:${PORT}`;
  console.log(`\n  🎸 Lotto Tuner running at ${where}  (${PROD ? 'production' : 'dev'} mode)\n`);
  // Free-tier disks are ephemeral: always fetch official data at boot, do not rely on a leftover cache.
  if (ON_RENDER) warmCaches();
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use (is Lotto Tuner already running?).` : e);
  process.exit(1);
});
const cleanup = () => {
  try {
    if (fs.readFileSync(PID_FILE, 'utf8') === String(process.pid)) fs.unlinkSync(PID_FILE);
  } catch {}
};
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => process.exit(0));
