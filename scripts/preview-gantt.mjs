// Isolated, disposable browser-verification data. Never opens the user's database.
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
const directory = path.resolve('.test-data');
mkdirSync(directory, { recursive: true });
process.env.GANTT_DB_PATH = path.join(directory, `preview-${process.pid}.db`);
const { default: app } = await import('../server/index.js');
const { getDatabase } = await import('../server/db/database.js');
const { createUser } = await import('../server/routes/auth.js');
const { localToIso } = await import('../shared/schedule.js');
const { createServer } = await import('vite');
const db = getDatabase();
const password = 'Preview-only-2026-local!';
for (const [username, role] of [['preview-admin', 'ADMIN'], ['preview-editor', 'EDITOR'], ['preview-reader', 'VIEWER']]) createUser({ username, role, name: `Test ${role}`, password });
const phase = db.prepare('SELECT id FROM phases ORDER BY id LIMIT 1').get().id;
const count = db.prepare('SELECT count(*) AS n FROM work_items').get().n;
for (let i = count; i < 50; i++) db.prepare('INSERT INTO work_items (id, phase_id, name, start_date, end_date, status, progress) VALUES (?, ?, ?, ?, ?, ?, ?)')
  .run(`preview-${i}`, phase, `Aktivitet ${i + 1} · Kundportal`, '2026-10-19', '2026-10-23', ['GREEN', 'YELLOW', 'RED'][i % 3], (i * 13) % 100);
db.prepare('SELECT id, is_milestone FROM work_items ORDER BY id').all().forEach((item, index) => {
  const date = `2026-10-${19 + index % 5}`;
  db.prepare('UPDATE work_items SET start_date = ?, end_date = ? WHERE id = ?').run(localToIso(`${date}T09:00`), localToIso(`${date}T${item.is_milestone ? '09' : '17'}:00`), item.id);
});
const http = app.listen(3002, '127.0.0.1');
const vite = await createServer({ cacheDir: path.join(directory, 'vite-preview-cache'), server: { host: '127.0.0.1', port: 5174, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:3002', changeOrigin: true } } } });
await vite.listen();
console.log('Isolated Gantt preview ready: http://127.0.0.1:5174 (50 activities)');
async function close() {
  await vite.close(); await new Promise(resolve => http.close(resolve));
  const { closeDatabase } = await import('../server/db/database.js'); closeDatabase();
  for (const suffix of ['', '-wal', '-shm']) rmSync(process.env.GANTT_DB_PATH + suffix, { force: true });
  process.exit(0);
}
process.on('SIGINT', close); process.on('SIGTERM', close);
