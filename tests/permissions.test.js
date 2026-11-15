import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../server/index.js';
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

test('Permissions: VD kan inte skapa projekt (endast CHEF)', async () => {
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

test('Permissions: endast VD kan hantera konton', async () => {
  const vdRes = await fetchAs('VD', `${BASE_URL}/auth/users`);
  assert.equal(vdRes.status, 200);
  const users = await vdRes.json();
  assert.ok(users.length >= 4, 'seeden ska ha fyra demo-användare');

  const chefRes = await fetchAs('CHEF', `${BASE_URL}/auth/users`);
  assert.equal(chefRes.status, 403);
});

test('Permissions: ej inloggad får 401', async () => {
  const res = await globalThis.fetch(`${BASE_URL}/projects`);
  assert.equal(res.status, 401);
});

test('Permissions: PL kan inte hantera hierarki (endast CHEF)', async () => {
  const res = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/hierarchy/people`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test Person', email: 'test.person@bank.com', role: 'Developer' })
  });
  assert.equal(res.status, 403);
});
