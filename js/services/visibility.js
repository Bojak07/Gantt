// Visibility & scoping — mirrors server/services/permissions.js with the same semantics.
// visibleProjectIds: VD sees everything (null); others see projects they own
// (owner_account_id) or are members of (projectIds on their user doc).
// visibleResourceScope: ADMIN/VD see everything (null); others see the
// people/teams of their visible projects (via assignments).

export function visibleProjectIds(user, projects) {
  if (!user) return [];
  if (user.role === 'VD') return null;
  const ids = new Set(user.projectIds || []);
  projects.forEach((p) => {
    if (p.owner_account_id === user.id) ids.add(p.id);
  });
  return [...ids];
}

export function visibleResourceScope(user, { projects, phases, workItems, assignments, people }) {
  if (!user || ['ADMIN', 'VD'].includes(user.role)) return null;
  const visible = new Set(visibleProjectIds(user, projects) || []);
  if (visible.size === 0) return { teamIds: new Set(), personIds: new Set() };

  const phaseToProject = new Map(phases.map((p) => [p.id, p.project_id]));
  const itemToProject = new Map(workItems.map((w) => [w.id, phaseToProject.get(w.phase_id)]));
  const peopleById = new Map(people.map((p) => [p.id, p]));

  const assignmentsInScope = assignments.filter((a) => visible.has(itemToProject.get(a.work_item_id)));
  const assignmentsPeople = assignmentsInScope.flatMap((a) => {
    const person = peopleById.get(a.person_id);
    return [...(a.team_id ? [a.team_id] : []), ...(person?.team_id ? [person.team_id] : [])];
  });
  const teamIds = new Set(assignmentsPeople);
  const peopleInTeams = people.filter((p) => p.team_id && teamIds.has(p.team_id)).map((p) => p.id);
  const personIds = new Set([
    ...assignmentsInScope.map((a) => a.person_id).filter(Boolean),
    ...peopleInTeams
  ]);
  return { teamIds, personIds };
}

export function buildLookups({ projects, phases, workItems, assignments, people, tribes, teams, domains }) {
  const phaseToProject = new Map(phases.map((p) => [p.id, p.project_id]));
  const itemToProject = new Map(workItems.map((w) => [w.id, phaseToProject.get(w.phase_id) || w.project_id]));
  const personById = new Map(people.map((p) => [p.id, p]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const phaseById = new Map(phases.map((p) => [p.id, p]));
  const tribeById = new Map(tribes.map((t) => [t.id, t]));
  const domainById = new Map(domains.map((d) => [d.id, d]));
  return { phaseToProject, itemToProject, personById, teamById, projectById, phaseById, tribeById, domainById };
}
