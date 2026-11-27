export const ROLE_NAMES = {
  ADMIN: 'Admin',
  VD: 'VD / Ledning',
  SALJCHEF: 'Säljchef',
  SALJARE: 'Säljare',
  PROJEKTLEDARE: 'Projektledare',
  UTFORARE: 'Utförare',
  CFO: 'CFO / Ekonomi',
  OPERATIONS_MANAGER: 'Operations Manager',
  PMO: 'PMO'
};

export const ROLE_IDS = Object.keys(ROLE_NAMES);

export const LEGACY_ROLE_ALIASES = {
  CHEF: 'OPERATIONS_MANAGER'
};

export function normalizeRole(role) {
  return ROLE_IDS.includes(role) ? role : LEGACY_ROLE_ALIASES[role] || null;
}

export const ROLE_CAPABILITIES = {
  ADMIN: ['accounts.manage', 'capacity.view', 'capacity.edit', 'hierarchy.manage', 'demo.reset'],
  VD: ['project.view_all', 'finance.summary', 'capacity.view', 'management.view', 'demo.reset'],
  SALJCHEF: [],
  SALJARE: [],
  PROJEKTLEDARE: ['workitem.create', 'workitem.update', 'workitem.delete', 'dependency.create', 'dependency.delete', 'risk.create', 'risk.update', 'risk.delete', 'issue.create', 'issue.update', 'issue.delete', 'decision.create', 'decision.update', 'decision.delete', 'share.manage', 'management.view'],
  UTFORARE: [],
  CFO: ['finance.view'],
  OPERATIONS_MANAGER: ['project.create', 'project.update', 'project.delete', 'phase.create', 'phase.update', 'phase.delete', 'workitem.create', 'workitem.update', 'workitem.delete', 'assignment.create', 'assignment.delete', 'dependency.create', 'dependency.delete', 'capacity.view', 'share.manage', 'management.view', 'project.members.manage', 'demo.reset'],
  PMO: ['capacity.view', 'management.view']
};

export function hasCapability(role, capability) {
  return ROLE_CAPABILITIES[role]?.includes(capability) || false;
}
