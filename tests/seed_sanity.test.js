import test from 'node:test';
import assert from 'node:assert/strict';
import { getDatabase } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';

// YYYY-MM-DD -> jämförbart heltal (lexikografisk ordning = kronologisk ordning)
function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return y * 10000 + m * 100 + d;
}

test('Seed sanity: hårda invarianter (datum, nästning, progress, budget)', () => {
  const db = getDatabase();
  seedDatabase(db);

  const projects = db.prepare('SELECT * FROM projects').all();
  const phases = db.prepare('SELECT * FROM phases').all();
  const items = db.prepare('SELECT * FROM work_items').all();
  const phaseById = Object.fromEntries(phases.map((p) => [p.id, p]));
  const projectById = Object.fromEntries(projects.map((p) => [p.id, p]));

  // 1. start <= end för alla nivåer
  for (const p of projects) {
    assert.ok(parseDate(p.start_date) <= parseDate(p.end_date),
      `projekt ${p.id}: start ${p.start_date} > slut ${p.end_date}`);
  }
  for (const p of phases) {
    assert.ok(parseDate(p.start_date) <= parseDate(p.end_date),
      `fas ${p.id}: start ${p.start_date} > slut ${p.end_date}`);
  }
  for (const i of items) {
    assert.ok(parseDate(i.start_date) <= parseDate(i.end_date),
      `aktivitet ${i.id}: start ${i.start_date} > slut ${i.end_date}`);
  }

  // 2. faser inom sin projektperiod
  for (const p of phases) {
    const proj = projectById[p.project_id];
    assert.ok(proj, `fas ${p.id} refererar till saknat projekt ${p.project_id}`);
    assert.ok(parseDate(p.start_date) >= parseDate(proj.start_date),
      `fas ${p.id} startar före projekt ${proj.id}`);
    assert.ok(parseDate(p.end_date) <= parseDate(proj.end_date),
      `fas ${p.id} slutar efter projekt ${proj.id}`);
  }

  // 3. aktiviteter inom sin fas
  for (const i of items) {
    const phase = phaseById[i.phase_id];
    assert.ok(phase, `aktivitet ${i.id} refererar till saknad fas ${i.phase_id}`);
    assert.ok(parseDate(i.start_date) >= parseDate(phase.start_date),
      `aktivitet ${i.id} startar före fas ${phase.id}`);
    assert.ok(parseDate(i.end_date) <= parseDate(phase.end_date),
      `aktivitet ${i.id} slutar efter fas ${phase.id}`);
  }

  // 4. progress 0-100
  for (const p of phases) {
    assert.ok(p.progress >= 0 && p.progress <= 100, `fas ${p.id} progress ${p.progress} utanför 0-100`);
  }
  for (const i of items) {
    assert.ok(i.progress >= 0 && i.progress <= 100, `aktivitet ${i.id} progress ${i.progress} utanför 0-100`);
  }

  // 5. budgeter positiva
  for (const p of projects) {
    assert.ok(p.budget > 0, `projekt ${p.id} budget ${p.budget} inte positiv`);
  }
  for (const i of items) {
    assert.ok(i.budget >= 0, `aktivitet ${i.id} budget ${i.budget} inte icke-negativ`);
  }

  // 6. projektbudget >= summa aktivitetsbudgeter (rapportera marginalen)
  for (const p of projects) {
    const phaseIds = phases.filter((ph) => ph.project_id === p.id).map((ph) => ph.id);
    const itemSum = items.filter((i) => phaseIds.includes(i.phase_id)).reduce((s, i) => s + i.budget, 0);
    console.log(`  budget ${p.id}: projekt ${p.budget} vs aktiviteter ${itemSum} (marginal ${p.budget - itemSum})`);
    assert.ok(p.budget >= itemSum, `projekt ${p.id} budget ${p.budget} < aktivitetssumma ${itemSum}`);
  }
});

test('Seed sanity: beroenden — kända, avsiktliga konflikter (demo-innehåll)', () => {
  const db = getDatabase();
  seedDatabase(db);

  const items = db.prepare('SELECT * FROM work_items').all();
  const itemById = Object.fromEntries(items.map((i) => [i.id, i]));
  const deps = db.prepare('SELECT * FROM dependencies').all();

  const conflicts = [];
  for (const dep of deps) {
    const pred = itemById[dep.predecessor_id];
    const succ = itemById[dep.successor_id];
    assert.ok(pred, `beroende ${dep.id} refererar till saknad föregångare ${dep.predecessor_id}`);
    assert.ok(succ, `beroende ${dep.id} refererar till saknad efterföljare ${dep.successor_id}`);

    if (dep.type === 'FS') {
      if (parseDate(pred.end_date) > parseDate(succ.start_date)) {
        conflicts.push(dep.id);
      }
    } else if (dep.type === 'SS') {
      if (parseDate(pred.start_date) > parseDate(succ.start_date)) {
        conflicts.push(dep.id);
      }
    }
  }

  // Seed-datan innehåller avsiktliga beroendekonflikter för att demo:a
  // appens konflikt-rapportering (ägarbeslut: seed-datumen fixas inte).
  // Om listan ändras har seed-datan ändrats och konflikterna bör granskas.
  const expected = ['dep-4', 'dep-5', 'dep-7', 'dep-8', 'dep-10', 'dep-11', 'dep-14', 'dep-16', 'dep-18', 'dep-19', 'dep-21', 'dep-23', 'dep-25'];
  console.log(`  ${conflicts.length} avsiktliga beroendekonflikter i seed-datan: ${conflicts.join(', ')}`);
  assert.deepEqual([...conflicts].sort(), [...expected].sort(),
    `seed-datan har oväntade beroendekonflikter: ${conflicts.join(', ')}`);
});
