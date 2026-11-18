import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../server/index.js';
import { authenticatedFetch as fetch, fetchAs, setBaseUrl } from './helpers.js';

let BASE_URL;
let httpServer = null;

before(async () => {
  await new Promise((resolve, reject) => {
    httpServer = app.listen(0, '127.0.0.1', resolve);
    httpServer.once('error', reject);
  });
  BASE_URL = `http://127.0.0.1:${httpServer.address().port}/api`;
  setBaseUrl(BASE_URL);
}, { timeout: 15000 });

after(() => {
  if (httpServer) httpServer.close();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VALID = ['GREEN', 'YELLOW', 'RED'];

test('ImplPlan: GET /api/projects contains enriched fields and R/G/Y statuses', async () => {
  await fetchAs('VD', `${BASE_URL}/demo/reset`, { method: 'POST' });
  const res = await fetchAs('VD', `${BASE_URL}/projects`);
  assert.equal(res.ok, true);
  const data = await res.json();

  assert.ok(data.projects.length >= 1);
  for (const p of data.projects) {
    assert.ok(VALID.includes(p.status), `project status ${p.status} not R/G/Y`);
    assert.ok('phase' in p);
    assert.ok('nextMilestone' in p);
    assert.ok('totalBudget' in p);
    assert.ok(p.totalBudget > 0);
    assert.ok(p.updated_at, 'updated_at missing');
    for (const ph of p.phases) {
      assert.ok(VALID.includes(ph.status), `phase status ${ph.status} not R/G/Y`);
      for (const wi of ph.workItems) {
        assert.ok(VALID.includes(wi.status), `work item status ${wi.status} not R/G/Y`);
          assert.equal(wi.budget, undefined, 'VD does not see activity-level budgets');
      }
    }
  }

  // Seed covers all three colors at project level
  const statuses = new Set(data.projects.map((p) => p.status));
  assert.ok(statuses.has('GREEN') && statuses.has('YELLOW') && statuses.has('RED'));

  // Next milestone är en framtida (eller närmaste) milstolpe
  const withMilestone = data.projects.find((p) => p.nextMilestone);
  assert.ok(withMilestone, 'no project has nextMilestone');
  assert.ok(withMilestone.nextMilestone.name);
  assert.match(withMilestone.nextMilestone.date, /^\d{4}-\d{2}-\d{2}$/);

  const financeData = await (await fetchAs('CFO', `${BASE_URL}/projects`)).json();
  assert.ok(financeData.flatWorkItems.some(item => typeof item.budget === 'number'), 'CFO can see activity-level budgets within assigned projects');
});

test('ImplPlan: share-länk (tokeniserad, strikt read-only)', async () => {
  // PL äger proj-3 och får hantera share-länkar.
  // Skapa token
  const createRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/proj-3/share`, { method: 'POST', body: '{}' });
  assert.equal(createRes.status, 201);
  const { token, url } = await createRes.json();
  assert.ok(token);
  assert.equal(url, `/share/${token}`);

  // Read-only bundle (public via token)
  const getRes = await globalThis.fetch(`${BASE_URL}/share/${token}`);
  assert.equal(getRes.ok, true);
  const bundle = await getRes.json();
  assert.equal(bundle.project.id, 'proj-3');
  assert.equal(bundle.project.totalBudget, undefined, 'extern delning visar inte ekonomiska uppgifter');
  assert.ok(Array.isArray(bundle.workItems) && bundle.workItems.length > 0);
  assert.equal(bundle.workItems[0].budget, undefined);
  assert.ok(Array.isArray(bundle.dependencies));
  assert.ok(bundle.hierarchy && bundle.hierarchy.domains.length >= 3);
  assert.ok(Array.isArray(bundle.risks) && bundle.risks.length >= 1);
  assert.ok(Array.isArray(bundle.issues));
  assert.ok(Array.isArray(bundle.decisions));

  // Ogiltig token → 404
  const badRes = await globalThis.fetch(`${BASE_URL}/share/ogiltig-token`);
  assert.equal(badRes.status, 404);

  // Inga mutationer under /api/share
  const mutRes = await globalThis.fetch(`${BASE_URL}/share/${token}`, { method: 'PUT', body: '{}' });
  assert.ok(!mutRes.ok, 'share-endpointet måste vara read-only');

  // Revoque → 404 afterwards
  const delRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/proj-3/share`, { method: 'DELETE' });
  assert.equal(delRes.ok, true);
  const afterRes = await globalThis.fetch(`${BASE_URL}/share/${token}`);
  assert.equal(afterRes.status, 404);
});

test('ImplPlan: milestones.ics är giltig ICS med VEVENT per milstolpe', async () => {
  const res = await fetchAs('VD', `${BASE_URL}/projects/proj-1/milestones.ics`);
  assert.equal(res.ok, true);
  const type = res.headers.get('content-type') || '';
  assert.ok(type.includes('text/calendar'), `content-type var ${type}`);
  const ics = await res.text();

  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('VERSION:2.0'));
  assert.ok(ics.includes('END:VCALENDAR'));
  assert.ok(ics.includes('\r\n'), 'ICS radavslut måste vara CRLF');

  const projRes = await fetchAs('VD', `${BASE_URL}/projects`);
  const { projects } = await projRes.json();
  const proj1 = projects.find((p) => p.id === 'proj-1');
  const milestoneCount = proj1.phases.reduce(
    (sum, ph) => sum + ph.workItems.filter((w) => w.is_milestone).length, 0);
  assert.ok(milestoneCount >= 2, 'proj-1 ska ha minst 2 milstolpar i seeden');
  const eventCount = (ics.match(/BEGIN:VEVENT/g) || []).length;
  assert.equal(eventCount, milestoneCount, 'ett VEVENT per milstolpe');
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20'));
});

test('ImplPlan: risks & issues CRUD (RAID-light)', async () => {
  // PL äger proj-3 och hanterar risker/issues.
  // Seedade poster
  const riskRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/proj-3/risks`);
  assert.equal(riskRes.ok, true);
  const seededRisks = await riskRes.json();
  assert.ok(seededRisks.length >= 2, 'seeden ska ha risker för proj-3');
  assert.ok(seededRisks[0].owner_name !== undefined);

  const issueRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/proj-3/issues`);
  assert.equal(issueRes.ok, true);
  const seededIssues = await issueRes.json();
  assert.ok(seededIssues.length >= 1);

  // CRUD risk
  const createRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/proj-3/risks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Testrisk', description: 'Skapad av test', likelihood: 'HIGH', impact: 'LOW' })
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.status, 'OPEN');

  const putRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/risks/${created.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'CLOSED' })
  });
  assert.equal(putRes.ok, true);
  const closed = await putRes.json();
  assert.equal(closed.status, 'CLOSED');

  const delRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/risks/${created.id}`, { method: 'DELETE' });
  assert.equal(delRes.ok, true);
  const afterDel = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/proj-3/risks`);
  const afterList = await afterDel.json();
  assert.ok(!afterList.some((r) => r.id === created.id));

  // CRUD issue (CLOSED sätter resolved_at)
  const createIssue = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/proj-3/issues`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Testissue', severity: 'HIGH' })
  });
  assert.equal(createIssue.status, 201);
  const createdIssue = await createIssue.json();
  const closeIssue = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/issues/${createdIssue.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'CLOSED' })
  });
  const closedIssue = await closeIssue.json();
  assert.equal(closedIssue.status, 'CLOSED');
  assert.ok(closedIssue.resolved_at, 'resolved_at saknas vid CLOSE');
  await fetchAs('PROJEKTLEDARE', `${BASE_URL}/issues/${createdIssue.id}`, { method: 'DELETE' });
});

test('ImplPlan: updated_at uppdateras vid work item-ändring', async () => {
  // PL äger proj-3 och redigerar aktiviteter.
  const res = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects`);
  const { projects, flatWorkItems } = await res.json();
  const proj = projects.find((p) => p.id === 'proj-3');
  const item = flatWorkItems.find((w) => w.project_id === 'proj-3' && !w.is_milestone);
  assert.ok(item, 'hittar ingen aktivitet i proj-3');

  const before = proj.updated_at;
  await sleep(1100); // datetime('now') har 1s-upplösning
  const putRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/work-items/${item.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ progress: Math.min(100, (item.progress || 0) + 1) })
  });
  assert.equal(putRes.ok, true);

  const afterRes = await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects`);
  const { projects: afterProjects } = await afterRes.json();
  const after = afterProjects.find((p) => p.id === 'proj-3').updated_at;
  assert.notEqual(after, before, 'updated_at uppdaterades inte');

  // Återställ progress
  await fetchAs('PROJEKTLEDARE', `${BASE_URL}/projects/work-items/${item.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ progress: item.progress })
  });
});

test('ImplPlan: decisions stödjer project_id-filter', async () => {
  // VD ser alla seedade beslut (andra roller ser bara egna projekt).
  const allRes = await fetchAs('VD', `${BASE_URL}/decisions`);
  const all = await allRes.json();
  assert.ok(all.length >= 5);

  const filteredRes = await fetchAs('VD', `${BASE_URL}/decisions?project_id=proj-1`);
  const filtered = await filteredRes.json();
  assert.ok(filtered.length >= 1);
  assert.ok(filtered.every((d) => d.project_id === 'proj-1'));
});
