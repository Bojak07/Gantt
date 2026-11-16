const ALL_ROLES = ['VD', 'CHEF', 'PROJEKTLEDARE', 'SALJARE'];
const MANAGEMENT_ROLES = ['VD', 'CHEF', 'PROJEKTLEDARE'];

export const VIEW_ITEMS = [
  { id: 'dashboard', label: 'Start', icon: 'fa-house', hint: 'Startsida och rollanpassad översikt', roles: ALL_ROLES, inHeader: true },
  { id: 'portfolio', label: 'Portfölj', icon: 'fa-table-cells-large', hint: 'Alla projekt i översikt', roles: ALL_ROLES, inHeader: true },
  { id: 'plan', label: 'Plan', icon: 'fa-chart-gantt', hint: 'Tidslinje med faser, aktiviteter och milstolpar', roles: ALL_ROLES, inHeader: true },
  { id: 'resources', label: 'Resurser', icon: 'fa-users', hint: 'Personer, team och beläggning', roles: ['VD', 'CHEF'], inHeader: true },
  { id: 'management', label: 'Management', icon: 'fa-gauge-high', hint: 'Status, risker och beslut', roles: MANAGEMENT_ROLES, inHeader: true },
  { id: 'presentation', label: 'Presentation', icon: 'fa-person-chalkboard', hint: 'Presentera projektets status', roles: MANAGEMENT_ROLES, inHeader: false }
];

export function canAccessView(viewId, role) {
  return VIEW_ITEMS.some((item) => item.id === viewId && item.roles.includes(role));
}
