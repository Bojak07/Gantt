import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../server/index.js';
import { getDatabase } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';
import { DAY, localToIso, wallTime, validSchedule, dependencyConflicts, shiftSchedule } from '../shared/schedule.js';
import { getTimelineViewport, calculateFitCoordinates } from '../src/utils/dateUtils.js';
import { ALL_FILTERS, matchesItem, sanitizeFilters } from '../src/utils/planFilters.js';
import { calculateMonthlyDemandForAssignment } from '../server/services/calculations.js';

let server, base, admin, editor, viewer, phaseId;
const password = 'Only-for-automated-tests-2026';
async function request(route, method = 'GET', body, cookie = admin) {
  return fetch(base + route, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ProjectPlanningHub', ...(cookie ? { Cookie: cookie } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
async function login(username) {
  const response = await request('/auth/login', 'POST', { username, password }, null);
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}
before(async () => {
  const db = getDatabase();
  seedDatabase(db);
  db.exec('DELETE FROM app_sessions; DELETE FROM app_users;');
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  const setup = await request('/auth/setup', 'POST', { name: 'Test admin', username: 'admin-gantt', password }, null);
  assert.equal(setup.status, 201);
  assert.match(setup.headers.get('set-cookie'), /HttpOnly/);
  assert.match(setup.headers.get('set-cookie'), /SameSite=Strict/);
  admin = setup.headers.get('set-cookie').split(';')[0];
  const editorUser = await (await request('/auth/users', 'POST', { username: 'editor-gantt', role: 'CHEF', password, name: 'CHEF' })).json();
  const viewerUser = await (await request('/auth/users', 'POST', { username: 'viewer-gantt', role: 'SALJARE', password, name: 'SALJARE' })).json();
  assert.equal(editorUser.role, 'OPERATIONS_MANAGER');
  assert.equal(viewerUser.role, 'SALJARE');
  // Seed-projekten ägs av raderade seed-användare; omfördela ägandet så testanvändarna ser dem.
  db.prepare('UPDATE projects SET owner_account_id = ? WHERE id IN (?, ?)').run(editorUser.id, 'proj-1', 'proj-2');
  db.prepare('UPDATE projects SET owner_account_id = ? WHERE id = ?').run(viewerUser.id, 'proj-4');
  editor = await login('editor-gantt'); viewer = await login('viewer-gantt');
  phaseId = (await (await request('/projects', 'GET', undefined, editor)).json()).flatPhases[0].id;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); });

test('Calendar times handle Swedish summer/winter time and reject nonexistent hours', () => {
  assert.equal(localToIso('2026-10-22T09:00'), '2026-10-22T07:00:00.000Z');
  assert.equal(localToIso('2026-12-22T09:00'), '2026-12-22T08:00:00.000Z');
  assert.equal(wallTime('2026-10-22T07:00:00.000Z'), '2026-10-22T09:00:00');
  assert.throws(() => localToIso('2026-03-29T02:30'), /finns inte/);
  assert.ok(validSchedule('2026-02-30', '2026-03-02'));
  assert.ok(validSchedule('2026-10-22T09:00:00', '2026-10-22T10:00:00'));
  assert.ok(validSchedule('2026-10-22T10:00Z', '2026-10-22T09:00Z'));
  assert.equal(validSchedule('2026-10-22', '2026-10-22'), null);
});
test('Checkbox filters support all, none, partial, AND groups, and person-only assignments', () => {
  const hierarchy = { people: [{ id: 'p', team_id: 'team1' }], teams: [{ id: 'team1', tribe_id: 'tribe1' }, { id: 'team2', tribe_id: 'tribe2' }], tribes: [{ id: 'tribe1', domain_id: 'domain1' }, { id: 'tribe2', domain_id: 'domain2' }] };
  const item = { status: 'GREEN', name: 'Design', assignments: [{ person_id: 'p' }] };
  assert.ok(matchesItem(item, ALL_FILTERS, hierarchy));
  assert.ok(!matchesItem(item, { ...ALL_FILTERS, teams: [] }, hierarchy));
  assert.ok(!matchesItem(item, { ...ALL_FILTERS, statuses: [] }, hierarchy));
  assert.ok(matchesItem(item, { ...ALL_FILTERS, teams: ['team1', 'team2'], domains: ['domain1'], statuses: ['GREEN', 'RED'] }, hierarchy));
  assert.ok(!matchesItem(item, { ...ALL_FILTERS, teams: ['team1'], domains: ['domain2'] }, hierarchy));
  assert.ok(!matchesItem(item, ALL_FILTERS, hierarchy, 'unknown'));
  assert.deepEqual(sanitizeFilters({ teams: [] }).teams, []);
});
test('Timeline preserves real calendar lengths, leap years and hourly coordinates', () => {
  assert.equal(getTimelineViewport('YEAR', 0, 2026).totalDays, 365);
  assert.equal(getTimelineViewport('YEAR', 0, 2024).totalDays, 366);
  assert.equal(getTimelineViewport('1M', 1, 2024).totalDays, 29);
  assert.equal(getTimelineViewport('3M', 1, 2026).totalDays, 91);
  assert.equal(getTimelineViewport('6M', 0, 2026).totalDays, 181);
  assert.equal(getTimelineViewport('12M', 0, 2026).totalDays, 365);
  const day = getTimelineViewport('DAY', 0, 2026, '2026-10-22');
  assert.equal(day.bottomHeader.length, 24);
  const c = calculateFitCoordinates('2026-10-22T07:00Z', '2026-10-22T09:00Z', day.startDate, day.totalDays);
  assert.equal(c.leftPct, 37.5); assert.ok(Math.abs(c.widthPct - 100 / 12) < .001);
  const week = getTimelineViewport('WEEK', 0, 2026, '2026-10-22');
  assert.equal(week.startDate.toISOString().slice(0, 10), '2026-10-19');
  assert.equal(week.totalDays, 7);
  assert.ok(calculateFitCoordinates('2026-10-21T22:00Z', '2026-10-21T22:00Z', day.startDate, 1).isVisible, 'midnight milestone visible');
});
test('Dragging moves both dates, resizes one edge and preserves milestone time', () => {
  const item = { start_date: '2026-10-21', end_date: '2026-10-23' };
  assert.deepEqual(shiftSchedule(item, DAY), { start_date: '2026-10-22', end_date: '2026-10-24' });
  assert.deepEqual(shiftSchedule(item, DAY, 'end'), { start_date: '2026-10-21', end_date: '2026-10-24' });
  const timed = { start_date: '2026-10-22T07:00Z', end_date: '2026-10-22T08:00Z' };
  assert.equal(shiftSchedule(timed, 15 * 60000).start_date, '2026-10-22T07:15:00.000Z');
  const milestone = { ...timed, end_date: timed.start_date, is_milestone: true };
  const moved = shiftSchedule(milestone, DAY);
  assert.equal(moved.start_date, moved.end_date);
  assert.equal(moved.start_date, '2026-10-23T07:00:00.000Z');
});
test('Capacity still works for datetime activities', () => {
  assert.equal(calculateMonthlyDemandForAssignment('2026-10-22T07:00Z', '2026-10-23T15:00Z', 16, '2026-10'), 16);
  assert.equal(calculateMonthlyDemandForAssignment('2026-10-31T08:00Z', '2026-10-31T23:00Z', 8, '2026-11'), 0, 'exclusive midnight end remains in October');
});
test('Anonymous requests cannot read private projects or edit; setup cannot be claimed twice', async () => {
  assert.equal((await request('/projects', 'GET', undefined, null)).status, 401);
  assert.equal((await request('/projects/work-items/none/schedule', 'PATCH', {}, null)).status, 401);
  assert.equal((await request('/auth/setup', 'POST', { name: 'Other', username: 'other-admin', password }, null)).status, 403);
  assert.equal((await request('/auth/login', 'POST', { username: 'viewer-gantt', password: 'wrong' }, null)).status, 401);
});
test('Viewer cannot drag via PATCH, bypass via PUT, create tasks or manage accounts', async () => {
  const bundle = await (await request('/projects', 'GET', undefined, viewer)).json();
  const item = bundle.flatWorkItems[0];
  for (const [route, method, body] of [[`/projects/work-items/${item.id}/schedule`, 'PATCH', {}], [`/projects/work-items/${item.id}`, 'PUT', { name: 'forbidden' }], ['/projects/work-items', 'POST', { phase_id: item.phase_id, name: 'forbidden', start_date: '2026-01-01', end_date: '2026-01-02' }], ['/auth/users', 'POST', { name: 'forbidden' }]]) {
    assert.equal((await request(route, method, body, viewer)).status, 403);
  }
  assert.equal((await request('/auth/users', 'GET', undefined, viewer)).status, 403);
});
test('Preferences persist on the account and remain isolated between users', async () => {
  const prefs = { gantt: { filters: { projects: ['proj-1', 'proj-3'], teams: [], statuses: ['GREEN'] }, zoom: 'WEEK', columns: ['dates'] } };
  assert.equal((await request('/auth/preferences', 'PUT', prefs, viewer)).status, 200);
  const again = await login('viewer-gantt');
  assert.deepEqual(await (await request('/auth/preferences', 'GET', undefined, again)).json(), prefs);
  assert.deepEqual(await (await request('/auth/preferences', 'GET', undefined, editor)).json(), {});
});
test('Schedule changes persist, validate ranges, report conflicts in both directions and reject stale drags', async () => {
  const create = async (name, start_date, end_date, milestone = false) => {
    const response = await request('/projects/work-items', 'POST', { phase_id: phaseId, name, start_date, end_date, is_milestone: milestone }, editor);
    assert.equal(response.status, 201); return response.json();
  };
  const a = await create('Gantt predecessor', '2026-10-22T07:00Z', '2026-10-22T10:00Z');
  const b = await create('Gantt successor', '2026-10-22T11:00Z', '2026-10-22T15:00Z');
  assert.equal((await request('/dependencies', 'POST', { predecessor_id: a.id, successor_id: b.id }, editor)).status, 201);
  const patch = { start_date: '2026-10-22T09:00Z', end_date: '2026-10-22T13:00Z', expected_start: b.start_date, expected_end: b.end_date };
  const moved = await request(`/projects/work-items/${b.id}/schedule`, 'PATCH', patch, editor);
  assert.equal(moved.status, 200);
  const body = await moved.json(); assert.ok(body.conflicts.some(c => c.successor_id === b.id));
  const stored = (await (await request('/projects', 'GET', undefined, editor)).json()).flatWorkItems.find(i => i.id === b.id);
  assert.equal(stored.start_date, '2026-10-22T09:00:00.000Z');
  assert.equal((await request(`/projects/work-items/${b.id}/schedule`, 'PATCH', patch, editor)).status, 409);
  assert.equal((await request(`/projects/work-items/${b.id}`, 'PUT', { end_date: '2026-10-21T07:00Z' }, editor)).status, 400);
  assert.equal((await request(`/projects/work-items/${b.id}/schedule`, 'PATCH', { ...patch, start_date: '2026-02-30', end_date: '2026-03-01' }, editor)).status, 400);
  assert.ok(dependencyConflicts([{ ...a, end_date: '2026-10-22T16:00Z' }, { ...b }], [{ predecessor_id: a.id, successor_id: b.id }]).length);
  const milestone = await create('Timed milestone', '2026-10-22T07:30Z', '2026-10-22T07:30Z', true);
  const ics = await (await request(`/projects/${stored.project_id}/milestones.ics`, 'GET', undefined, editor)).text();
  assert.match(ics, /DTSTART:20261022T073000Z/);
  const timedEvent = ics.split('BEGIN:VEVENT').find(event => event.includes(`UID:${milestone.id}@`));
  assert.ok(!timedEvent.includes('DTEND'), 'point milestones omit DTEND');
  assert.equal((await request(`/projects/work-items/${milestone.id}/schedule`, 'PATCH', { start_date: '2026-10-23T07:30Z', end_date: '2026-10-23T07:30Z', expected_start: milestone.start_date, expected_end: milestone.end_date }, editor)).status, 200);
});
test('Freely chosen passwords work; sessions cannot be forged and logout invalidates them', async () => {
  for (const [index, chosenPassword] of ['a', 'å 🔒', 'x'.repeat(300)].entries()) {
    const username = `free-password-${index}`;
    assert.equal((await request('/auth/users', 'POST', { username, name: 'Valfritt lösenord', password: chosenPassword, role: 'SALJARE' })).status, 201);
    assert.equal((await request('/auth/login', 'POST', { username, password: chosenPassword }, null)).status, 200);
  }
  assert.equal((await request('/auth/users', 'POST', { username: 'empty-password', name: 'Tomt', password: '', role: 'SALJARE' })).status, 400);
  assert.equal((await request('/projects', 'GET', undefined, `planning_session=${'a'.repeat(64)}`)).status, 401);
  const own = await login('editor-gantt');
  assert.equal((await request('/auth/logout', 'POST', {}, own)).status, 200);
  assert.equal((await request('/projects', 'GET', undefined, own)).status, 401);
  assert.equal((await fetch(base + '/projects/work-items', { method: 'POST', headers: { Cookie: admin, 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
});
