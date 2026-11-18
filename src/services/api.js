/**
 * Client API Service Wrapper for Express + SQLite backend.
 */

const BASE_URL = '/api';

async function fetchJson(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ProjectPlanningHub',
      ...options.headers
    }
  });

  if (!response.ok) {
    let errMsg = `API error ${response.status}: ${response.statusText}`;
    try {
      const body = await response.json();
      if (body.error) errMsg = body.error;
    } catch {}
    const error = new Error(errMsg);
    error.status = response.status;
    throw error;
  }

  return response.json();
}

export const api = {
  session: () => fetchJson('/auth/session'),
  login: data => fetchJson('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  setup: data => fetchJson('/auth/setup', { method: 'POST', body: JSON.stringify(data) }),
  logout: () => fetchJson('/auth/logout', { method: 'POST', body: '{}' }),
  switchRole: role => fetchJson('/auth/switch-role', { method: 'POST', body: JSON.stringify({ role }) }),
  getPreferences: () => fetchJson('/auth/preferences'),
  savePreferences: data => fetchJson('/auth/preferences', { method: 'PUT', body: JSON.stringify(data), keepalive: true }),
  getFx: () => fetchJson('/fx'),
  getUsers: () => fetchJson('/auth/users'),
  getProjectOptions: () => fetchJson('/auth/users/project-options'),
  createUser: data => fetchJson('/auth/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUserRole: (id, role) => fetchJson(`/auth/users/${id}`, { method: 'PUT', body: JSON.stringify({ role }) }),
  setUserProjects: (id, projectIds) => fetchJson(`/auth/users/${id}/projects`, { method: 'PUT', body: JSON.stringify({ projectIds }) }),
  updateSchedule: (id, data) => fetchJson(`/projects/work-items/${id}/schedule`, { method: 'PATCH', body: JSON.stringify(data) }),
  // Hierarchy
  getHierarchy: () => fetchJson('/hierarchy'),
  createDomain: (data) => fetchJson('/hierarchy/domains', { method: 'POST', body: JSON.stringify(data) }),
  updateDomain: (id, data) => fetchJson(`/hierarchy/domains/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteDomain: (id) => fetchJson(`/hierarchy/domains/${id}`, { method: 'DELETE' }),

  createTribe: (data) => fetchJson('/hierarchy/tribes', { method: 'POST', body: JSON.stringify(data) }),
  updateTribe: (id, data) => fetchJson(`/hierarchy/tribes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTribe: (id) => fetchJson(`/hierarchy/tribes/${id}`, { method: 'DELETE' }),

  createTeam: (data) => fetchJson('/hierarchy/teams', { method: 'POST', body: JSON.stringify(data) }),
  updateTeam: (id, data) => fetchJson(`/hierarchy/teams/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTeam: (id) => fetchJson(`/hierarchy/teams/${id}`, { method: 'DELETE' }),

  createPerson: (data) => fetchJson('/hierarchy/people', { method: 'POST', body: JSON.stringify(data) }),
  updatePerson: (id, data) => fetchJson(`/hierarchy/people/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePerson: (id) => fetchJson(`/hierarchy/people/${id}`, { method: 'DELETE' }),

  // Projects & Schedule
  getProjects: () => fetchJson('/projects'),
  createProject: (data) => fetchJson('/projects/projects', { method: 'POST', body: JSON.stringify(data) }),
  updateProject: (id, data) => fetchJson(`/projects/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProject: (id) => fetchJson(`/projects/projects/${id}`, { method: 'DELETE' }),

  createPhase: (data) => fetchJson('/projects/phases', { method: 'POST', body: JSON.stringify(data) }),
  updatePhase: (id, data) => fetchJson(`/projects/phases/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePhase: (id) => fetchJson(`/projects/phases/${id}`, { method: 'DELETE' }),

  createWorkItem: (data) => fetchJson('/projects/work-items', { method: 'POST', body: JSON.stringify(data) }),
  updateWorkItem: (id, data) => fetchJson(`/projects/work-items/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteWorkItem: (id) => fetchJson(`/projects/work-items/${id}`, { method: 'DELETE' }),

  // Capacity & Utilization
  getCapacityMatrix: () => fetchJson('/capacity/matrix'),
  updateCapacityRecord: (data) => fetchJson('/capacity/records', { method: 'POST', body: JSON.stringify(data) }),

  // Dependencies
  getDependencies: () => fetchJson('/dependencies'),
  createDependency: (data) => fetchJson('/dependencies', { method: 'POST', body: JSON.stringify(data) }),
  deleteDependency: (id) => fetchJson(`/dependencies/${id}`, { method: 'DELETE' }),

  // Assignments
  getAssignments: () => fetchJson('/assignments'),
  createAssignment: (data) => fetchJson('/assignments', { method: 'POST', body: JSON.stringify(data) }),
  deleteAssignment: (id) => fetchJson(`/assignments/${id}`, { method: 'DELETE' }),

  // History
  getHistory: () => fetchJson('/history'),

  // Business Decision Log
  getDecisions: () => fetchJson('/decisions'),
  createDecision: (data) => fetchJson('/decisions', { method: 'POST', body: JSON.stringify(data) }),
  updateDecision: (id, data) => fetchJson(`/decisions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteDecision: (id) => fetchJson(`/decisions/${id}`, { method: 'DELETE' }),

  // Risks & Issues (RAID-light)
  getRisks: (projectId) => fetchJson(`/projects/${projectId}/risks`),
  createRisk: (projectId, data) => fetchJson(`/projects/${projectId}/risks`, { method: 'POST', body: JSON.stringify(data) }),
  updateRisk: (id, data) => fetchJson(`/risks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRisk: (id) => fetchJson(`/risks/${id}`, { method: 'DELETE' }),

  getIssues: (projectId) => fetchJson(`/projects/${projectId}/issues`),
  createIssue: (projectId, data) => fetchJson(`/projects/${projectId}/issues`, { method: 'POST', body: JSON.stringify(data) }),
  updateIssue: (id, data) => fetchJson(`/issues/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteIssue: (id) => fetchJson(`/issues/${id}`, { method: 'DELETE' }),

  // Extern delning (read-only share-länk)
  createShare: (projectId) => fetchJson(`/projects/${projectId}/share`, { method: 'POST', body: '{}' }),
  getShare: (token) => fetchJson(`/share/${token}`),

  // Kalender (.ics-export av milstolpar)
  milestonesIcsUrl: (projectId) => `/api/projects/${projectId}/milestones.ics`,

  // Demo Reset
  resetDemoData: () => fetchJson('/demo/reset', { method: 'POST' })
};
