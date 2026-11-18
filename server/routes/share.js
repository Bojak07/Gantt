import { Router } from 'express';
import crypto from 'node:crypto';
import { getDatabase } from '../db/database.js';
import { logChange } from '../services/audit.js';
import { enrichProject } from '../services/projectEnrich.js';
import { guard } from '../services/permissions.js';

const router = Router();

/**
 * READ-ONLY bundle för externt delande.
 * Monterad på både /api/projects (POST/DELETE /:id/share) och /api/share (GET /:token).
 */

function buildBundle(db, projectId) {
  const project = db.prepare('SELECT p.*, pe.name as owner_name FROM projects p LEFT JOIN people pe ON p.owner_id = pe.id WHERE p.id = ?').get(projectId);
  if (!project) return null;

  const phases = db.prepare('SELECT * FROM phases WHERE project_id = ? ORDER BY sort_order ASC, start_date ASC').all(projectId);
  const items = db.prepare(`
    SELECT w.*, ph.project_id FROM work_items w
    JOIN phases ph ON w.phase_id = ph.id
    WHERE ph.project_id = ? ORDER BY w.start_date ASC, w.name ASC
  `).all(projectId);
  const assignments = db.prepare(`
    SELECT a.*, p.name as person_name, t.name as team_name
    FROM assignments a
    LEFT JOIN people p ON a.person_id = p.id
    LEFT JOIN teams t ON a.team_id = t.id
    WHERE a.work_item_id IN (SELECT id FROM work_items WHERE phase_id IN
      (SELECT id FROM phases WHERE project_id = ?))
  `).all(projectId);
  const assignmentsByItem = {};
  assignments.forEach((a) => {
    if (!assignmentsByItem[a.work_item_id]) assignmentsByItem[a.work_item_id] = [];
    assignmentsByItem[a.work_item_id].push(a);
  });
  const workItems = items.map((i) => {
    const sharedItem = {
      ...i,
      assignments: assignmentsByItem[i.id] || [],
      primaryAssignee: (assignmentsByItem[i.id] || [])[0]?.person_name || 'Otilldelad'
    };
    delete sharedItem.budget;
    return sharedItem;
  });

  const dependencies = db.prepare(`
    SELECT d.*, p.name as predecessor_name, s.name as successor_name
    FROM dependencies d
    JOIN work_items p ON d.predecessor_id = p.id
    JOIN work_items s ON d.successor_id = s.id
    WHERE p.phase_id IN (SELECT id FROM phases WHERE project_id = ?)
       OR s.phase_id IN (SELECT id FROM phases WHERE project_id = ?)
  `).all(projectId, projectId);

  const hierarchy = {
    domains: db.prepare('SELECT * FROM domains').all(),
    tribes: db.prepare('SELECT * FROM tribes').all(),
    teams: db.prepare('SELECT * FROM teams').all(),
    people: db.prepare('SELECT id, team_id, name, role, avatar_initials FROM people').all()
  };

  const risks = db.prepare('SELECT r.*, pe.name as owner_name FROM risks r LEFT JOIN people pe ON r.owner_id = pe.id WHERE r.project_id = ? ORDER BY r.created_at DESC').all(projectId);
  const issues = db.prepare('SELECT i.*, pe.name as owner_name FROM issues i LEFT JOIN people pe ON i.owner_id = pe.id WHERE i.project_id = ? ORDER BY i.created_at DESC').all(projectId);
  const decisions = db.prepare(`
    SELECT dl.*, pe.name as person_name
    FROM decision_log dl
    LEFT JOIN people pe ON dl.person_id = pe.id
    WHERE dl.project_id = ?
    ORDER BY dl.date DESC
  `).all(projectId);

  const sharedProject = enrichProject(db, project);
  delete sharedProject.budget;
  delete sharedProject.totalBudget;

  return {
    project: sharedProject,
    phases,
    workItems,
    dependencies,
    hierarchy,
    risks,
    issues,
    decisions
  };
}

// POST generera share-token
router.post('/:id/share', (req, res) => {
  try {
    const db = getDatabase();
    if (!guard(req, res, 'share.manage', req.params.id)) return;

    const token = crypto.randomUUID();
    db.prepare('INSERT INTO share_tokens (id, token, project_id) VALUES (?, ?, ?)').run(token, token, req.params.id);
    logChange(db, 'SHARE', token, 'CREATE', `Share-länk skapad för projekt ${req.params.id}`);
    res.status(201).json({ token, url: `/share/${token}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE revoque share-token
router.delete('/:id/share', (req, res) => {
  try {
    const db = getDatabase();
    if (!guard(req, res, 'share.manage', req.params.id)) return;
    const result = db.prepare('DELETE FROM share_tokens WHERE project_id = ?').run(req.params.id);
    logChange(db, 'SHARE', req.params.id, 'DELETE', `Share-länkar revoqueade för projekt ${req.params.id}`);
    res.json({ success: true, deleted: result.changes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET read-only bundle via token (ENDAST LÄSNING — inga mutationer här)
router.get('/:token', (req, res) => {
  try {
    const db = getDatabase();
    const row = db.prepare('SELECT project_id FROM share_tokens WHERE token = ?').get(req.params.token);
    if (!row) return res.status(404).json({ error: 'Dela-länken är ogiltig eller har tagits bort.' });
    const bundle = buildBundle(db, row.project_id);
    if (!bundle) return res.status(404).json({ error: 'Projektet hittades inte.' });
    res.json(bundle);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
