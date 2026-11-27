// Calculations — ported from server/services/calculations.js + projectEnrich.js.
import { instant, isDateOnly, wallTime } from '../utils/schedule.js';

const calendarDay = (value) => `${wallTime(value).slice(0, 10)}T00:00:00Z`;
const calendarEndDay = (value) => calendarDay(isDateOnly(value) ? value : new Date(Date.parse(value) - 1).toISOString());

export function getWorkingDaysInMonth(year, month) {
  const daysInMonth = new Date(year, month, 0).getDate();
  let workingDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) workingDays++;
  }
  return workingDays;
}

export function getDynamicMonthlyCapacity(year, month, weeklyHours = 40) {
  const workingDays = getWorkingDaysInMonth(year, month);
  return Math.round((weeklyHours / 5) * workingDays * 10) / 10;
}

export function getInclusiveDays(startStr, endStr) {
  if (!startStr || !endStr) return 1;
  const start = new Date(calendarDay(startStr));
  const end = new Date(calendarEndDay(endStr));
  const diffTime = end.getTime() - start.getTime();
  if (Number.isNaN(diffTime) || diffTime < 0) return 1;
  return Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1);
}

export function getMonthlyOverlapDays(taskStartStr, taskEndStr, yearMonthStr) {
  if (!taskStartStr || !taskEndStr || !yearMonthStr) return 0;
  const [year, month] = yearMonthStr.split('-').map(Number);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0));
  const taskStart = new Date(calendarDay(taskStartStr));
  const taskEnd = new Date(calendarEndDay(taskEndStr));
  const overlapStart = new Date(Math.max(taskStart.getTime(), monthStart.getTime()));
  const overlapEnd = new Date(Math.min(taskEnd.getTime(), monthEnd.getTime()));
  if (overlapStart.getTime() > overlapEnd.getTime()) return 0;
  const diffTime = overlapEnd.getTime() - overlapStart.getTime();
  return Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1;
}

export function calculateMonthlyDemandForAssignment(taskStart, taskEnd, allocatedHours, yearMonth) {
  const totalDays = getInclusiveDays(taskStart, taskEnd);
  const overlapDays = getMonthlyOverlapDays(taskStart, taskEnd, yearMonth);
  if (totalDays <= 0 || overlapDays <= 0) return 0;
  const demand = (allocatedHours * overlapDays) / totalDays;
  return Math.round(demand * 10) / 10;
}

export function calculateRollups(projects, phases, workItems) {
  const phaseMap = {};
  phases.forEach((p) => {
    phaseMap[p.id] = {
      ...p,
      items: [],
      computedStartDate: null,
      computedEndDate: null,
      computedProgress: 0,
      totalItems: 0,
      completedItems: 0
    };
  });
  workItems.forEach((item) => {
    if (phaseMap[item.phase_id]) phaseMap[item.phase_id].items.push(item);
  });
  Object.values(phaseMap).forEach((p) => {
    if (p.items.length > 0) {
      const startDates = p.items.map((i) => i.start_date).filter(Boolean);
      const endDates = p.items.map((i) => i.end_date).filter(Boolean);
      p.computedStartDate = startDates.length > 0 ? startDates.sort((a, b) => instant(a) - instant(b))[0] : p.start_date;
      p.computedEndDate = endDates.length > 0 ? endDates.sort((a, b) => instant(b, true) - instant(a, true))[0] : p.end_date;
      const totalProgress = p.items.reduce((sum, i) => sum + (Number(i.progress) || 0), 0);
      p.computedProgress = Math.round(totalProgress / p.items.length);
      p.totalItems = p.items.length;
      p.completedItems = p.items.filter((i) => (Number(i.progress) || 0) === 100 || i.status === 'COMPLETED').length;
    } else {
      p.computedStartDate = p.start_date;
      p.computedEndDate = p.end_date;
      p.computedProgress = p.progress || 0;
    }
  });

  const projectMap = {};
  projects.forEach((proj) => {
    projectMap[proj.id] = { ...proj, phases: [], computedStartDate: null, computedEndDate: null, computedProgress: 0 };
  });
  Object.values(phaseMap).forEach((p) => {
    if (projectMap[p.project_id]) projectMap[p.project_id].phases.push(p);
  });
  Object.values(projectMap).forEach((proj) => {
    if (proj.phases.length > 0) {
      const startDates = proj.phases.map((ph) => ph.computedStartDate).filter(Boolean);
      const endDates = proj.phases.map((ph) => ph.computedEndDate).filter(Boolean);
      proj.computedStartDate = startDates.length > 0 ? startDates.sort((a, b) => instant(a) - instant(b))[0] : proj.start_date;
      proj.computedEndDate = endDates.length > 0 ? endDates.sort((a, b) => instant(b, true) - instant(a, true))[0] : proj.end_date;
      const totalProgress = proj.phases.reduce((sum, ph) => sum + ph.computedProgress, 0);
      proj.computedProgress = Math.round(totalProgress / proj.phases.length);
    } else {
      proj.computedStartDate = proj.start_date;
      proj.computedEndDate = proj.end_date;
      proj.computedProgress = 0;
    }
  });
  return { projects: Object.values(projectMap), phases: Object.values(phaseMap) };
}

export function enrichProject(project, phases, workItems) {
  const projectPhases = phases.filter((p) => p.project_id === project.id).sort((a, b) => a.sort_order - b.sort_order || String(a.start_date).localeCompare(String(b.start_date)));
  const items = workItems.filter((i) => projectPhases.some((p) => p.id === i.phase_id)).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));

  const openPhases = projectPhases.filter((p) => (Number(p.progress) || 0) < 100);
  const currentPhase = openPhases[openPhases.length - 1] || projectPhases[projectPhases.length - 1];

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

export function restrictFinancialDetails(result, role) {
  if (role === 'CFO') return;
  const summaryAllowed = role === 'VD';
  const phases = new Set(result.flatPhases);
  result.projects.forEach((project) => {
    if (!summaryAllowed) {
      delete project.budget;
      delete project.totalBudget;
    }
    project.phases.forEach((phase) => phases.add(phase));
  });
  phases.forEach((phase) => {
    delete phase.budget;
    delete phase.totalBudget;
  });
  result.flatWorkItems.forEach((item) => { delete item.budget; });
}

export function workItemResponse(item, role) {
  const response = { ...item };
  if (role !== 'CFO') delete response.budget;
  return response;
}

export function hasCircularDependency(allDependencies, newPredecessorId, newSuccessorId) {
  if (newPredecessorId === newSuccessorId) return true;
  const adjList = new Map();
  allDependencies.forEach((dep) => {
    if (!adjList.has(dep.predecessor_id)) adjList.set(dep.predecessor_id, []);
    adjList.get(dep.predecessor_id).push(dep.successor_id);
  });
  if (!adjList.has(newPredecessorId)) adjList.set(newPredecessorId, []);
  adjList.get(newPredecessorId).push(newSuccessorId);

  const visited = new Set();
  const queue = [newSuccessorId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === newPredecessorId) return true;
    if (!visited.has(current)) {
      visited.add(current);
      const neighbors = adjList.get(current) || [];
      for (const next of neighbors) {
        if (!visited.has(next)) queue.push(next);
      }
    }
  }
  return false;
}

// Milstolpe blir DONE när alla dess direkta föregångare har progress = 100,
// annars NOT_STARTED. Milstolpar utan föregångare behåller sin manuella status.
export function computeMilestoneSync(items, dependencies) {
  const itemById = new Map(items.map((i) => [i.id, i]));
  const updates = [];
  items.forEach((item) => {
    if (!item.is_milestone) return;
    const preds = dependencies
      .filter((d) => d.successor_id === item.id)
      .map((d) => itemById.get(d.predecessor_id))
      .filter(Boolean);
    if (preds.length === 0) return;
    const done = preds.every((p) => (Number(p.progress) || 0) >= 100);
    const target = done ? 'DONE' : 'NOT_STARTED';
    if (item.milestone_status !== target) updates.push({ id: item.id, milestone_status: target });
  });
  return updates;
}
