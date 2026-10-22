// Smoke test: starts the real server (direct-run path, as in Docker), verifies
// the IMPL_PLAN endpoints live, then shuts down. Run: node scripts/smoke.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
const testDirectory = path.join(root, '.test-data');
mkdirSync(testDirectory, { recursive: true });
const databasePath = path.join(testDirectory, `smoke-${process.pid}.db`);
let sessionCookie;
async function fetch(url, options = {}) {
  return globalThis.fetch(url, { ...options, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ProjectPlanningHub', ...(sessionCookie ? { Cookie: sessionCookie } : {}), ...options.headers } });
}

const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT), GANTT_DB_PATH: databasePath },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
child.stdout.on('data', (d) => { serverLog += d; });
child.stderr.on('data', (d) => { serverLog += d; });

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  console.error('--- server log ---\n' + serverLog);
  child.kill();
  process.exit(1);
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {}
    await wait(300);
  }
  throw new Error('server did not become healthy');
}

try {
  await waitForHealth();
  console.log('PASS health');
  const setup = await fetch(`${BASE}/api/auth/setup`, { method: 'POST', body: JSON.stringify({ username: 'smoke-admin', name: 'Smoke Test', password: randomBytes(24).toString('hex') }) });
  if (!setup.ok) throw new Error('failed to create isolated test account');
  sessionCookie = setup.headers.get('set-cookie').split(';')[0];

  // Projects enriched: status R/G/Y, phase, nextMilestone, totalBudget, updated_at
  const pj = await fetch(`${BASE}/api/projects`).then((r) => r.json());
  const projects = Array.isArray(pj) ? pj : pj.projects;
  if (!projects.length) throw new Error('no projects');
  const p0 = projects[0];
  for (const f of ['status', 'phase', 'nextMilestone', 'totalBudget', 'updated_at']) {
    if (!(f in p0)) throw new Error(`project missing field ${f}`);
  }
  if (!['GREEN', 'YELLOW', 'RED'].includes(p0.status)) throw new Error(`bad status ${p0.status}`);
  console.log(`PASS projects enriched (${projects.length} projects, first: ${p0.status} / ${p0.phase} / ${p0.totalBudget}kr)`);

  const projId = p0.id;

  // Work items carry budget
  const detail = await fetch(`${BASE}/api/projects/${projId}`).then((r) => r.json());
  const wis = Array.isArray(detail.workItems) ? detail.workItems : (detail.work_items || []);
  if (wis.length && !('budget' in wis[0])) throw new Error('work items missing budget');
  console.log(`PASS project detail (work items with budget: ${wis.length})`);

  // Share: create token, read bundle, no mutation under /api/share
  const share = await fetch(`${BASE}/api/projects/${projId}/share`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
  }).then((r) => r.json());
  if (!share.token || !share.url) throw new Error('share token/url missing');
  const bundle = await fetch(`${BASE}/api/share/${share.token}`).then((r) => r.json());
  for (const f of ['project', 'phases', 'workItems', 'dependencies', 'hierarchy', 'risks', 'issues', 'decisions']) {
    if (!(f in bundle)) throw new Error(`share bundle missing ${f}`);
  }
  const putRes = await fetch(`${BASE}/api/share/${share.token}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"x":1}'
  });
  if (putRes.status === 200 || putRes.status === 204) throw new Error('share allowed mutation!');
  console.log(`PASS share read-only (${share.url})`);

  // .ics: valid VCALENDAR with VEVENT per milestone
  const icsRes = await fetch(`${BASE}/api/projects/${projId}/milestones.ics`);
  const ics = await icsRes.text();
  if (!ics.includes('BEGIN:VCALENDAR') || !ics.includes('VERSION:2.0')) throw new Error('bad ICS header');
  const events = (ics.match(/BEGIN:VEVENT/g) || []).length;
  if (ics.includes('\n') && !ics.includes('\r\n')) throw new Error('ICS not CRLF');
  console.log(`PASS milestones.ics (${events} VEVENT)`);

  // Risks/issues CRUD + decisions project filter
  const risk = await fetch(`${BASE}/api/projects/${projId}/risks`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'smoke-risk', description: 'x', likelihood: 'HIGH', impact: 'MEDIUM', status: 'OPEN' })
  }).then((r) => r.json());
  const risks = await fetch(`${BASE}/api/projects/${projId}/risks`).then((r) => r.json());
  const list = Array.isArray(risks) ? risks : risks.risks;
  if (!list.some((r) => r.id === risk.id)) throw new Error('risk not listed');
  await fetch(`${BASE}/api/risks/${risk.id}`, { method: 'DELETE' });
  const issue = await fetch(`${BASE}/api/projects/${projId}/issues`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'smoke-issue', description: 'x', severity: 'HIGH', status: 'OPEN' })
  }).then((r) => r.json());
  await fetch(`${BASE}/api/issues/${issue.id}`, { method: 'DELETE' });
  const dec = await fetch(`${BASE}/api/decisions?project_id=${projId}`).then((r) => r.json());
  const decList = Array.isArray(dec) ? dec : dec.decisions;
  console.log(`PASS risks/issues CRUD + decisions?project_id (${decList.length} decisions)`);
  console.log('\nALL SMOKE CHECKS PASSED');
} catch (e) {
  fail(e.message);
} finally {
  if (child.exitCode === null) await new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  for (const suffix of ['', '-wal', '-shm']) rmSync(databasePath + suffix, { force: true });
}
process.exit(0);
