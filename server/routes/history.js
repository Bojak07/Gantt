import { Router } from 'express';
import { getDatabase } from '../db/database.js';
import { can, visibleProjectIds } from '../services/permissions.js';

const router = Router();

router.get('/', (req, res) => {
  try {
    const db = getDatabase();
    if (!can(req.user.role, 'management.view')) {
      return res.status(403).json({ error: 'Din roll tillåter inte att visa ändringshistorik.' });
    }
    const visible = visibleProjectIds(db, req.user);
    let rows;
    if (visible === null) {
      rows = db.prepare('SELECT * FROM change_history ORDER BY id DESC LIMIT 200').all();
    } else if (visible.length) {
      const placeholders = visible.map(() => '?').join(', ');
      const entityIds = new Map([['PROJECT', visible]]);
      const addEntityIds = (type, sql) => {
        const ids = db.prepare(sql).all(...visible).map(row => row.id);
        if (ids.length) entityIds.set(type, ids);
      };
      addEntityIds('PHASE', `SELECT id FROM phases WHERE project_id IN (${placeholders})`);
      addEntityIds('WORK_ITEM', `SELECT w.id FROM work_items w JOIN phases ph ON w.phase_id = ph.id WHERE ph.project_id IN (${placeholders})`);
      addEntityIds('RISK', `SELECT id FROM risks WHERE project_id IN (${placeholders})`);
      addEntityIds('ISSUE', `SELECT id FROM issues WHERE project_id IN (${placeholders})`);
      addEntityIds('DECISION', `SELECT id FROM decision_log WHERE project_id IN (${placeholders})`);
      addEntityIds('ASSIGNMENT', `SELECT a.id FROM assignments a JOIN work_items w ON a.work_item_id = w.id JOIN phases ph ON w.phase_id = ph.id WHERE ph.project_id IN (${placeholders})`);
      addEntityIds('DEPENDENCY', `SELECT d.id FROM dependencies d JOIN work_items w ON d.predecessor_id = w.id JOIN phases ph ON w.phase_id = ph.id WHERE ph.project_id IN (${placeholders})`);
      const shareIds = db.prepare(`SELECT id FROM share_tokens WHERE project_id IN (${placeholders})`).all(...visible).map(row => row.id);
      entityIds.set('SHARE', [...visible, ...shareIds]);

      const clauses = [];
      const params = [];
      for (const [type, ids] of entityIds) {
        clauses.push(`(entity_type = ? AND entity_id IN (${ids.map(() => '?').join(', ')}))`);
        params.push(type, ...ids);
      }
      rows = db.prepare(`
        SELECT * FROM change_history
        WHERE ${clauses.join(' OR ')}
        ORDER BY id DESC
        LIMIT 200
      `).all(...params);
    } else {
      rows = [];
    }
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
