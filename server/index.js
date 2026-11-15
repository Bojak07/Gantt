import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabase } from './db/database.js';
import { seedDatabase, ensureDemoUsers } from './db/seed.js';

import hierarchyRouter from './routes/hierarchy.js';
import projectsRouter from './routes/projects.js';
import capacityRouter from './routes/capacity.js';
import assignmentsRouter from './routes/assignments.js';
import dependenciesRouter from './routes/dependencies.js';
import historyRouter from './routes/history.js';
import decisionsRouter from './routes/decisions.js';
import risksRouter from './routes/risks.js';
import issuesRouter from './routes/issues.js';
import shareRouter from './routes/share.js';
import demoRouter from './routes/demo.js';
import authRouter, { initAuth, sessionUser, requireUser } from './routes/auth.js';

const app = express();
const PORT = process.env.PORT || 3002;

app.use(express.json());
// JSON mutation requests require a same-origin custom header (no cross-origin CORS).
app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'ProjectPlanningHub') {
    return res.status(403).json({ error: 'Anropet måste göras från appen.' });
  }
  next();
});

// Initialize DB and auto-seed if empty
const db = getDatabase();
initAuth(db);
ensureDemoUsers(db);
const projectCount = db.prepare('SELECT COUNT(*) as count FROM projects').get();
if (projectCount.count === 0) {
  console.log('Database is empty. Running initial idempotent seed...');
  seedDatabase(db);
}

// Register API Routes
app.use('/api', sessionUser);
app.use('/api/auth', authRouter);
// Allt under /api kräver inloggning (undantag: health + publika share-länkar).
// Behörighet per åtgärd kontrolleras i varje route via guard() (services/permissions.js).
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path.startsWith('/share/')) return next();
  return requireUser(req, res, next);
});
app.use('/api/hierarchy', hierarchyRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/capacity', capacityRouter);
app.use('/api/assignments', assignmentsRouter);
app.use('/api/dependencies', dependenciesRouter);
app.use('/api/history', historyRouter);
app.use('/api/decisions', decisionsRouter);
app.use('/api', risksRouter);
app.use('/api', issuesRouter);
app.use('/api/projects', shareRouter);
app.use('/api/share', shareRouter);
app.use('/api/demo', demoRouter);

// Fast växelkurs för omräkning av belopp (basvaluta USD, sätts i .env).
// Monteras efter auth-middleware:en så att requireUser gäller.
app.get('/api/fx', (req, res) => {
  res.json({
    base: 'USD',
    rates: {
      USD: 1,
      SEK: Number(process.env.FX_USD_SEK) || 10.5,
      EUR: Number(process.env.FX_USD_EUR) || 0.88
    }
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Only bind the port when run directly (npm run server). Imports (e.g. the
// e2e test suite) receive the app without listening and bind on their own.
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  app.listen(PORT, () => {
    console.log(`[ZupaViz Server] Express API running on http://localhost:${PORT}`);
  });
}

export default app;
