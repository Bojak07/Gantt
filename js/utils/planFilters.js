export const ALL_FILTERS = { projects: null, teams: null, tribes: null, domains: null, statuses: null };
export function selected(values, id) { return values == null || values.includes(id); }
export function matchesItem(item, filters, hierarchy, search = '') {
  if (!selected(filters.statuses, item.status)) return false;
  if (search && !`${item.name} ${item.description || ''}`.toLocaleLowerCase('sv-SE').includes(search.toLocaleLowerCase('sv-SE'))) return false;
  const orgFilters = [filters.teams, filters.tribes, filters.domains];
  if (orgFilters.some(values => Array.isArray(values) && values.length === 0)) return false;
  if (orgFilters.every(values => values == null)) return true;
  return (item.assignments || []).some(assignment => {
    const person = hierarchy.people.find(p => p.id === assignment.person_id);
    const teamId = assignment.team_id || person?.team_id;
    const team = hierarchy.teams.find(t => t.id === teamId);
    const tribe = hierarchy.tribes.find(t => t.id === team?.tribe_id);
    return selected(filters.teams, teamId) && selected(filters.tribes, team?.tribe_id) && selected(filters.domains, tribe?.domain_id);
  });
}
export function sanitizeFilters(value = {}) {
  return Object.fromEntries(Object.keys(ALL_FILTERS).map(key => [key, Array.isArray(value[key]) ? [...new Set(value[key].filter(id => typeof id === 'string'))] : null]));
}
