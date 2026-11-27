import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoSeed, DEMO_ACCOUNTS } from '../js/data/demoSeed.js';

test('demoSeed returns the full dataset with expected counts', () => {
  const s = demoSeed(2026);
  assert.equal(s.domains.length, 3);
  assert.equal(s.tribes.length, 6);
  assert.equal(s.teams.length, 7);
  assert.equal(s.people.length, 16);
  assert.equal(s.projects.length, 4);
  assert.equal(s.phases.length, 13);
  assert.equal(s.workItems.length, 28);
  assert.equal(s.assignments.length, 43);
  assert.equal(s.dependencies.length, 25);
  assert.equal(s.risks.length, 5);
  assert.equal(s.issues.length, 3);
  assert.equal(s.decisions.length, 5);
  assert.equal(s.capacityRecords.length, 32);
  assert.equal(s.projectMembers.length, 9);
});

test('demoSeed is deterministic for a given base year and respects it', () => {
  const s2026 = demoSeed(2026);
  const s2026b = demoSeed(2026);
  assert.deepEqual(s2026.workItems, s2026b.workItems);
  assert.ok(s2026.projects.every((p) => p.start_date.startsWith('2026-')));
});

test('hierarchy is consistent: domains → tribes → teams → people', () => {
  const s = demoSeed(2026);
  const domainIds = new Set(s.domains.map((d) => d.id));
  const tribeIds = new Set(s.tribes.map((t) => t.id));
  const teamIds = new Set(s.teams.map((t) => t.id));
  const personIds = new Set(s.people.map((p) => p.id));

  for (const tribe of s.tribes) {
    assert.ok(domainIds.has(tribe.domain_id), `unknown domain ${tribe.domain_id}`);
  }
  for (const team of s.teams) {
    assert.ok(tribeIds.has(team.tribe_id), `unknown tribe ${team.tribe_id}`);
  }
  for (const person of s.people) {
    assert.ok(teamIds.has(person.team_id), `unknown team ${person.team_id}`);
  }
});

test('work items reference existing phases with matching project', () => {
  const s = demoSeed(2026);
  const projectIds = new Set(s.projects.map((p) => p.id));
  const phaseOf = new Map(s.phases.map((p) => [p.id, p]));

  for (const item of s.workItems) {
    const phase = phaseOf.get(item.phase_id);
    assert.ok(phase, `unknown phase ${item.phase_id}`);
    assert.ok(projectIds.has(phase.project_id));
    assert.ok(item.name && item.start_date && item.end_date);
    assert.ok(item.progress >= 0 && item.progress <= 100);
    assert.ok(['GREEN', 'YELLOW', 'RED'].includes(item.status));
    assert.ok(item.budget >= 0);
  }
});

test('assignments reference existing work items, people and teams', () => {
  const s = demoSeed(2026);
  const itemIds = new Set(s.workItems.map((i) => i.id));
  const personIds = new Set(s.people.map((p) => p.id));
  const teamIds = new Set(s.teams.map((t) => t.id));

  for (const a of s.assignments) {
    assert.ok(itemIds.has(a.work_item_id), `unknown work_item_id ${a.work_item_id}`);
    assert.ok(personIds.has(a.person_id), `unknown person_id ${a.person_id}`);
    assert.ok(teamIds.has(a.team_id), `unknown team_id ${a.team_id}`);
  }
});

test('dependencies link existing items and use FS/SS types', () => {
  const s = demoSeed(2026);
  const itemIds = new Set(s.workItems.map((i) => i.id));
  for (const dep of s.dependencies) {
    assert.ok(itemIds.has(dep.predecessor_id), `unknown predecessor ${dep.predecessor_id}`);
    assert.ok(itemIds.has(dep.successor_id), `unknown successor ${dep.successor_id}`);
    assert.ok(['FS', 'SS'].includes(dep.type), `unknown type ${dep.type}`);
  }
});

test('risks/issues/decisions reference existing projects and people', () => {
  const s = demoSeed(2026);
  const projectIds = new Set(s.projects.map((p) => p.id));
  const personIds = new Set(s.people.map((p) => p.id));

  for (const risk of s.risks) {
    assert.ok(projectIds.has(risk.project_id));
    assert.ok(personIds.has(risk.owner_id), `unknown risk owner ${risk.owner_id}`);
  }
  for (const issue of s.issues) {
    assert.ok(projectIds.has(issue.project_id));
    assert.ok(personIds.has(issue.owner_id), `unknown issue owner ${issue.owner_id}`);
  }
  for (const dec of s.decisions) {
    assert.ok(projectIds.has(dec.project_id));
    assert.ok(personIds.has(dec.person_id), `unknown decision person ${dec.person_id}`);
  }
});

test('project members reference known roles and projects', () => {
  const s = demoSeed(2026);
  const roles = new Set(DEMO_ACCOUNTS.map((a) => a.role));
  const projectIds = new Set(s.projects.map((p) => p.id));
  for (const [projectId, role] of s.projectMembers) {
    assert.ok(projectIds.has(projectId), `unknown project ${projectId}`);
    assert.ok(roles.has(role), `unknown role ${role}`);
  }
});

test('DEMO_ACCOUNTS has 9 accounts with unique emails', () => {
  assert.equal(DEMO_ACCOUNTS.length, 9);
  const emails = new Set(DEMO_ACCOUNTS.map((a) => a.email));
  assert.equal(emails.size, 9);
  for (const account of DEMO_ACCOUNTS) {
    assert.ok(account.email.endsWith('@demo.local'), `bad email ${account.email}`);
    assert.ok(account.password.length >= 6, `short password for ${account.role}`);
    assert.ok(account.role && account.name && account.username);
  }
});
