/**
 * Fyljer ett projekt-objekt med avledda fält enligt API-kontraktet (HANDOFF.md):
 * phase, nextMilestone, totalBudget. Används av projects.js och share.js.
 */
import { instant } from '../../shared/schedule.js';
export function enrichProject(db, project) {
  const phases = db.prepare(
    'SELECT * FROM phases WHERE project_id = ? ORDER BY sort_order ASC, start_date ASC'
  ).all(project.id);

  const items = db.prepare(
    `SELECT w.* FROM work_items w
     JOIN phases ph ON w.phase_id = ph.id
     WHERE ph.project_id = ?
     ORDER BY w.start_date ASC`
  ).all(project.id);

  // Aktuell fas = senaste fasen med progress < 100, annars sista fasen
  const openPhases = phases.filter((p) => (Number(p.progress) || 0) < 100);
  const currentPhase = openPhases[openPhases.length - 1] || phases[phases.length - 1];

  // Nästa milstolpe = närmaste framtida, annars närmaste överhuvudtaget
  const now = Date.now();
  const milestones = items.filter((i) => i.is_milestone).sort((a, b) => instant(a.start_date) - instant(b.start_date));
  const futureMilestone = milestones.find((m) => instant(m.start_date, !m.start_date.includes('T')) >= now) || null;
  const nearestMilestone = milestones[0] || null;

  const budgetSum = items.reduce((sum, i) => sum + (Number(i.budget) || 0), 0);

  return {
    ...project,
    phase: currentPhase ? currentPhase.name : null,
    nextMilestone: futureMilestone
      ? { name: futureMilestone.name, date: futureMilestone.start_date }
      : nearestMilestone
        ? { name: nearestMilestone.name, date: nearestMilestone.start_date }
        : null,
    totalBudget: budgetSum > 0 ? budgetSum : (Number(project.budget) || 0)
  };
}
