import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import app from '../server/index.js';
import { initAuth } from '../server/routes/auth.js';
import { fetchAs, setBaseUrl } from './helpers.js';

let BASE_URL;
let httpServer = null;

before(async () => {
  await new Promise((resolve, reject) => {
    httpServer = app.listen(0, '127.0.0.1', resolve);
    httpServer.once('error', reject);
  });
  BASE_URL = `http://127.0.0.1:${httpServer.address().port}/api`;
  setBaseUrl(BASE_URL);
  // Rent seed-läge för deterministiska scoping-kontroller.
  await fetchAs('VD', `${BASE_URL}/demo/reset`, { method: 'POST' });
}, { timeout: 15000 });

after(() => {
  if (httpServer) httpServer.close();
});

test('Permissions: projekt-scoping per roll', async () => {
  const vd = await (await fetchAs('VD', `${BASE_URL}/projects`)).json();
  assert.ok(vd.projects.length >= 4, 'VD ska se alla projekt');

  const chef = await (await fetchAs('CHEF', `${BASE_URL}/projects`)).json();
  assert.deepEqual(chef.projects.map((p) => p.id).sort(), ['proj-1', 'proj-2'], 'CHEF ska se proj-1 + proj-2');

  const pl = await (await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects`)).json();
  assert.deepEqual(pl.projects.map((p) => p.id), ['proj-3'], 'PL ska se proj-3');

  const saljare = await (await fetchAs('SALJARE', `${BASE_URL}/projects`)).json();
  assert.deepEqual(saljare.projects.map((p) => p.id), ['proj-4'], 'SALJARE ska se proj-4');
});

test('Permissions: SALJARE får 403 på capacity, history och decisions', async () => {
  for (const path of ['/capacity/matrix', '/capacity/records', '/history', '/decisions']) {
    const res = await fetchAs('SALJARE', `${BASE_URL}${path}`);
    assert.equal(res.status, 403, `${path} ska ge 403 för SALJARE`);
  }
});

test('Permissions: VD kan inte skapa projekt (endast Operations Manager)', async () => {
  const res = await fetchAs('VD', `${BASE_URL}/projects/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Förbjudet projekt', code: 'PROJ-X', start_date: '2026-01-01', end_date: '2026-06-30' })
  });
  assert.equal(res.status, 403);
});

test('Permissions: SALJARE kan inte redigera främmande projekt', async () => {
  // proj-1 ägs av CHEF
  const res = await fetchAs('SALJARE', `${BASE_URL}/projects/projects/proj-1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'RED' })
  });
  assert.equal(res.status, 403);
});

test('Permissions: endast Admin kan hantera konton och tilldela projekt', async () => {
  const adminRes = await fetchAs('ADMIN', `${BASE_URL}/auth/users`);
  assert.equal(adminRes.status, 200);
  const users = await adminRes.json();
  assert.ok(users.length >= 9, 'seeden ska ha en demoanvändare per intern roll');

  const chefRes = await fetchAs('CHEF', `${BASE_URL}/auth/users`);
  assert.equal(chefRes.status, 403);
  assert.equal((await fetchAs('VD', `${BASE_URL}/auth/users`)).status, 403);
  const assignRes = await fetchAs('ADMIN', `${BASE_URL}/auth/users/user-cfo/projects`, {
    method: 'PUT',
    body: JSON.stringify({ projectIds: ['proj-1'] })
  });
  assert.equal(assignRes.status, 200);
  const cfo = await (await fetchAs('CFO', `${BASE_URL}/projects`)).json();
  assert.deepEqual(cfo.projects.map(project => project.id), ['proj-1']);
});

test('Permissions: role-based finance visibility and demo-role switching', async () => {
  const vd = await (await fetchAs('VD', `${BASE_URL}/projects`)).json();
  assert.ok(vd.projects[0].budget !== undefined, 'VD får se projektsammanfattning');
  assert.equal(vd.flatWorkItems[0].budget, undefined, 'VD får inte se aktivitetsbudget');

  const sales = await (await fetchAs('SALJARE', `${BASE_URL}/projects`)).json();
  assert.equal(sales.projects[0].budget, undefined);
  assert.equal(sales.flatWorkItems[0].budget, undefined);

  const cfo = await (await fetchAs('CFO', `${BASE_URL}/projects`)).json();
  assert.ok(cfo.projects[0].budget !== undefined, 'CFO får se ekonomidetaljer inom tilldelade projekt');
  assert.equal((await fetchAs('CHEF', `${BASE_URL}/projects/projects/proj-1`, {
    method: 'PUT',
    body: JSON.stringify({ budget: 1 })
  })).status, 403, 'projektroller får inte ändra ekonomi via projekt-API:t');
  assert.equal((await fetchAs('CHEF', `${BASE_URL}/projects/work-items/item-1-1-1`, {
    method: 'PUT',
    body: JSON.stringify({ budget: 1 })
  })).status, 403, 'projektroller får inte ändra ekonomi via aktivitets-API:t');

  const switchRes = await fetchAs('SALJARE', `${BASE_URL}/auth/switch-role`, {
    method: 'POST',
    body: JSON.stringify({ role: 'VD' })
  });
  assert.equal(switchRes.status, 403);
});

test('Permissions: resource views and history follow assigned project scope', async () => {
  const capacity = await (await fetchAs('CHEF', `${BASE_URL}/capacity/matrix`)).json();
  const allowedProjects = new Set(['Projekt B – Ny kundportal', 'Projekt C – Nytt betalsystem']);
  const taskProjects = capacity.peopleMetrics.flatMap(person => Object.values(person.monthlyData).flatMap(month => month.tasks))
    .map(task => task.project_name);
  assert.ok(taskProjects.every(projectName => allowedProjects.has(projectName)), 'Operations Manager must not see demand from unassigned projects');

  const hierarchy = await fetchAs('SALJARE', `${BASE_URL}/hierarchy`);
  assert.equal(hierarchy.status, 403, 'Säljare får inte läsa hela resursorganisationen');

  const plHistory = await (await fetchAs('PROJEKTLEDARE', `${BASE_URL}/history`)).json();
  assert.ok(plHistory.every(entry => !['SYSTEM', 'PERSON', 'TEAM', 'DOMAIN', 'TRIBE'].includes(entry.entity_type)));
});

test('Permissions: ej inloggad får 401', async () => {
  const res = await globalThis.fetch(`${BASE_URL}/projects`);
  assert.equal(res.status, 401);
});

test('Permissions: PL kan inte hantera hierarki (endast Admin eller Operations Manager)', async () => {
  const res = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/hierarchy/people`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test Person', email: 'test.person@bank.com', role: 'Developer' })
  });
  assert.equal(res.status, 403);
});

test('Auth migration preserves accounts and sessions while mapping legacy roles', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE app_users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        password_hash TEXT NOT NULL, salt TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('ADMIN','EDITOR','VIEWER')),
        preferences TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE app_sessions (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        expires INTEGER NOT NULL
      );
      INSERT INTO app_users (id, username, name, password_hash, salt, role)
        VALUES ('legacy-admin', 'legacy-admin', 'Old admin', 'hash', 'salt', 'ADMIN'),
               ('legacy-editor', 'legacy-editor', 'Old editor', 'hash', 'salt', 'EDITOR'),
               ('legacy-viewer', 'legacy-viewer', 'Old viewer', 'hash', 'salt', 'VIEWER');
      INSERT INTO app_sessions (token_hash, user_id, expires) VALUES ('session-hash', 'legacy-editor', 9999999999999);
    `);

    initAuth(db);

    assert.deepEqual(
      db.prepare('SELECT id, role FROM app_users ORDER BY id').all().map(row => ({ ...row })),
      [
        { id: 'legacy-admin', role: 'VD' },
        { id: 'legacy-editor', role: 'OPERATIONS_MANAGER' },
        { id: 'legacy-viewer', role: 'SALJARE' }
      ]
    );
    assert.equal(db.prepare('SELECT user_id FROM app_sessions WHERE token_hash = ?').get('session-hash').user_id, 'legacy-editor');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});
