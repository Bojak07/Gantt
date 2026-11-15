import { Router } from 'express';
import { getDatabase } from '../db/database.js';
import { logChange } from '../services/audit.js';
import { guard, can, visibleProjectIds } from '../services/permissions.js';

const router = Router();

// GET decisions — VD ser alla, övriga (CHEF/PL) ser beslut i sina projekt.
// SALJARE har ingen management-data → 403.
router.get('/', (req, res) => {
  try {
    if (!can(req.user.role, 'management.view')) {
      return res.status(403).json({ error: 'Din roll har inte tillgång till management-data.' });
    }
    const db = getDatabase();
    const visible = visibleProjectIds(db, req.user); // null = alla (VD)
    const projectId = req.query.project_id || null;
    const decisions = projectId
      ? db.prepare(`
          SELECT dl.*, p.name as project_name, p.code as project_code,
                 pe.name as person_name, pe.avatar_initials as person_avatar
          FROM decision_log dl
          LEFT JOIN projects p ON dl.project_id = p.id
          LEFT JOIN people pe ON dl.person_id = pe.id
          WHERE dl.project_id = ?
          ORDER BY dl.date DESC
        `).all(projectId)
      : visible === null
        ? db.prepare(`
            SELECT dl.*, p.name as project_name, p.code as project_code,
                   pe.name as person_name, pe.avatar_initials as person_avatar
            FROM decision_log dl
            LEFT JOIN projects p ON dl.project_id = p.id
            LEFT JOIN people pe ON dl.person_id = pe.id
            ORDER BY dl.date DESC
          `).all()
        : db.prepare(`
            SELECT dl.*, p.name as project_name, p.code as project_code,
                   pe.name as person_name, pe.avatar_initials as person_avatar
            FROM decision_log dl
            LEFT JOIN projects p ON dl.project_id = p.id
            LEFT JOIN people pe ON dl.person_id = pe.id
            WHERE dl.project_id IN (${visible.map(() => '?').join(', ')})
            ORDER BY dl.date DESC
          `).all(...visible);
    res.json(decisions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create decision
router.post('/', (req, res) => {
  try {
    const db = getDatabase();
    const { title, project_id, date, person_id, decision_summary, impact_status } = req.body;
    if (!title || !date) {
      return res.status(400).json({ error: 'Title and date are required.' });
    }
    if (!guard(req, res, 'decision.create', project_id || undefined)) return;
    const id = `dec-${Date.now()}`;
    db.prepare(`
      INSERT INTO decision_log (id, title, project_id, date, person_id, decision_summary, impact_status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, project_id || null, date, person_id || null, decision_summary || '', impact_status || 'NEUTRAL');
    
    logChange(db, 'DECISION', id, 'CREATE', title);
    res.json({ id, message: 'Decision created.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update decision
router.put('/:id', (req, res) => {
  try {
    const db = getDatabase();
    const existing = db.prepare('SELECT project_id FROM decision_log WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Beslutet hittades inte.' });
    if (!guard(req, res, 'decision.update', existing.project_id || undefined)) return;
    const { title, project_id, date, person_id, decision_summary, impact_status } = req.body;
    db.prepare(`
      UPDATE decision_log SET title = ?, project_id = ?, date = ?, person_id = ?, decision_summary = ?, impact_status = ?
      WHERE id = ?
    `).run(title, project_id || null, date, person_id || null, decision_summary || '', impact_status || 'NEUTRAL', req.params.id);
    
    logChange(db, 'DECISION', req.params.id, 'UPDATE', title);
    res.json({ message: 'Decision updated.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE decision
router.delete('/:id', (req, res) => {
  try {
    const db = getDatabase();
    const existing = db.prepare('SELECT project_id FROM decision_log WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Beslutet hittades inte.' });
    if (!guard(req, res, 'decision.delete', existing.project_id || undefined)) return;
    db.prepare('DELETE FROM decision_log WHERE id = ?').run(req.params.id);
    logChange(db, 'DECISION', req.params.id, 'DELETE', '');
    res.json({ message: 'Decision deleted.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
