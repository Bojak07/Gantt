import { getDatabase } from '../db/database.js';

// Roller för inloggning. EXTERN är ingen login-roll — extern åtkomst sker
// via tokeniserade read-only share-länkar (se routes/share.js).
export const ROLES = ['VD', 'CHEF', 'PROJEKTLEDARE', 'SALJARE'];

// Behörighetsmatris: vilka roller som får utföra vilka åtgärder.
// Äganderätt (project.owner_account_id) kontrolleras separat i guard().
const MATRIX = {
  'project.view_all': ['VD'],
  'project.create': ['CHEF'],
  'project.update': ['CHEF'],
  'project.delete': ['CHEF'],
  'phase.create': ['CHEF'],
  'phase.update': ['CHEF'],
  'phase.delete': ['CHEF'],
  'workitem.create': ['CHEF', 'PROJEKTLEDARE'],
  'workitem.update': ['CHEF', 'PROJEKTLEDARE'],
  'workitem.delete': ['CHEF', 'PROJEKTLEDARE'],
  'assignment.create': ['CHEF'],
  'assignment.delete': ['CHEF'],
  'dependency.create': ['CHEF', 'PROJEKTLEDARE'],
  'dependency.delete': ['CHEF', 'PROJEKTLEDARE'],
  'risk.create': ['PROJEKTLEDARE'],
  'risk.update': ['PROJEKTLEDARE'],
  'risk.delete': ['PROJEKTLEDARE'],
  'issue.create': ['PROJEKTLEDARE'],
  'issue.update': ['PROJEKTLEDARE'],
  'issue.delete': ['PROJEKTLEDARE'],
  'decision.create': ['PROJEKTLEDARE'],
  'decision.update': ['PROJEKTLEDARE'],
  'decision.delete': ['PROJEKTLEDARE'],
  'capacity.view': ['VD', 'CHEF'],
  'capacity.edit': ['CHEF'],
  'hierarchy.manage': ['CHEF'],
  'share.manage': ['CHEF', 'PROJEKTLEDARE'],
  'management.view': ['VD', 'CHEF', 'PROJEKTLEDARE'],
  'accounts.manage': ['VD'],
  'demo.reset': ['VD', 'CHEF']
};

export function can(role, action) {
  const allowed = MATRIX[action];
  return Boolean(allowed && allowed.includes(role));
}

/**
 * Guard för mutations-routes. Returnerar true om req.user får utföra
 * `action` (och, om projectId anges, äger/ser projektet). Annars skickas
 * 401/403/404 och false returneras — route-hanteraren ska returnera direkt.
 */
export function guard(req, res, action, projectId) {
  if (!req.user) {
    res.status(401).json({ error: 'Logga in för att fortsätta.' });
    return false;
  }
  if (!can(req.user.role, action)) {
    res.status(403).json({ error: 'Din roll tillåter inte denna åtgärd.' });
    return false;
  }
  if (projectId !== undefined) {
    const db = getDatabase();
    const project = db.prepare('SELECT id, owner_account_id FROM projects WHERE id = ?').get(projectId);
    if (!project) {
      res.status(404).json({ error: 'Projektet hittades inte.' });
      return false;
    }
    if (req.user.role !== 'VD' && project.owner_account_id !== req.user.id) {
      res.status(403).json({ error: 'Du har inte behörighet för detta projekt.' });
      return false;
    }
  }
  return true;
}

/**
 * Projekt-id som användaren ser. null = alla projekt (VD).
 */
export function visibleProjectIds(db, user) {
  if (!user) return [];
  if (user.role === 'VD') return null;
  return db.prepare('SELECT id FROM projects WHERE owner_account_id = ?').all(user.id).map((r) => r.id);
}

/** Projekt-id för en work item (via fas), eller null. */
export function projectOfWorkItem(db, workItemId) {
  const row = db.prepare('SELECT ph.project_id FROM work_items w JOIN phases ph ON w.phase_id = ph.id WHERE w.id = ?').get(workItemId);
  return row ? row.project_id : null;
}
