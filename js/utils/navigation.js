const ALL_ROLES = ['ADMIN', 'VD', 'SALJCHEF', 'SALJARE', 'PROJEKTLEDARE', 'UTFORARE', 'CFO', 'OPERATIONS_MANAGER', 'PMO'];
const DELIVERY_ROLES = ['VD', 'PROJEKTLEDARE', 'UTFORARE', 'OPERATIONS_MANAGER', 'PMO'];
const MANAGEMENT_ROLES = ['VD', 'PROJEKTLEDARE', 'OPERATIONS_MANAGER', 'PMO'];

export const VIEW_ITEMS = [
  { id: 'dashboard', label: 'Start', icon: 'fa-house', hint: 'Startsida och rollanpassad översikt', roles: ALL_ROLES, inHeader: true },
  { id: 'portfolio', label: 'Portfölj', icon: 'fa-table-cells-large', hint: 'Projektöversikt inom din åtkomst', roles: ['VD', 'SALJCHEF', 'SALJARE', 'PROJEKTLEDARE', 'UTFORARE', 'CFO', 'OPERATIONS_MANAGER', 'PMO'], inHeader: true },
  { id: 'plan', label: 'Plan', icon: 'fa-chart-gantt', hint: 'Tidslinje med faser, aktiviteter och milstolpar', roles: DELIVERY_ROLES.concat(['SALJCHEF', 'SALJARE', 'CFO']), inHeader: true },
  { id: 'resources', label: 'Resurser', icon: 'fa-users', hint: 'Personer, team och beläggning', roles: ['ADMIN', 'VD', 'OPERATIONS_MANAGER', 'PMO'], inHeader: true },
  { id: 'management', label: 'Management', icon: 'fa-gauge-high', hint: 'Status, risker och beslut', roles: MANAGEMENT_ROLES, inHeader: true },
  { id: 'presentation', label: 'Presentation', icon: 'fa-person-chalkboard', hint: 'Presentera projektets status', roles: MANAGEMENT_ROLES, inHeader: false }
];

export function canAccessView(viewId, role) {
  return VIEW_ITEMS.some((item) => item.id === viewId && item.roles.includes(role));
}
