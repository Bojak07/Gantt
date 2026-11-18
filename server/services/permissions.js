import { getDatabase } from '../db/database.js';
import { ROLE_IDS, hasCapability } from '../../shared/roles.js';

// Extern är ingen inloggningsroll; extern åtkomst sker via delningslänkar.
export const ROLES = ROLE_IDS;

export function can(role, action) {
  return hasCapability(role, action);
}

/**
 * Guard för mutations-routes. Returnerar true om req.user får utföra
 * `action` (och, om projectId anges, äger/är medlem i projektet). Annars skickas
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
      const membership = db.prepare('SELECT 1 FROM project_members WHERE user_id = ? AND project_id = ?').get(req.user.id, projectId);
      if (membership) return true;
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
  return db.prepare(`
    SELECT id FROM projects WHERE owner_account_id = ?
    UNION
    SELECT project_id AS id FROM project_members WHERE user_id = ?
  `).all(user.id, user.id).map((r) => r.id);
}

export function visibleResourceScope(db, user) {
  if (!user || ['ADMIN', 'VD'].includes(user.role)) return null;
  const projectIds = visibleProjectIds(db, user);
  if (!projectIds.length) return { teamIds: new Set(), personIds: new Set() };
  const placeholders = projectIds.map(() => '?').join(', ');
  const assignments = db.prepare(`
    SELECT a.person_id, a.team_id, p.team_id AS person_team_id
    FROM assignments a
    JOIN work_items w ON a.work_item_id = w.id
    JOIN phases ph ON w.phase_id = ph.id
    LEFT JOIN people p ON a.person_id = p.id
    WHERE ph.project_id IN (${placeholders})
  `).all(...projectIds);
  const teamIds = new Set(assignments.flatMap(row => [row.team_id, row.person_team_id]).filter(Boolean));
  const peopleInTeams = teamIds.size
    ? db.prepare(`SELECT id FROM people WHERE team_id IN (${[...teamIds].map(() => '?').join(', ')})`).all(...teamIds).map(row => row.id)
    : [];
  return {
    teamIds,
    personIds: new Set([...assignments.map(row => row.person_id).filter(Boolean), ...peopleInTeams])
  };
}

/** Projekt-id för en work item (via fas), eller null. */
export function projectOfWorkItem(db, workItemId) {
  const row = db.prepare('SELECT ph.project_id FROM work_items w JOIN phases ph ON w.phase_id = ph.id WHERE w.id = ?').get(workItemId);
  return row ? row.project_id : null;
}
