import { Router } from 'express';
import crypto from 'node:crypto';
import { getDatabase } from '../db/database.js';
import { logChange } from '../services/audit.js';
import { guard, visibleProjectIds } from '../services/permissions.js';

const router = Router();

const VALID_SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'];

// GET issues för ett projekt
router.get('/projects/:id/issues', (req, res) => {
  try {
    const db = getDatabase();
    const visible = visibleProjectIds(db, req.user);
    if (visible !== null && !visible.includes(req.params.id)) {
      return res.status(404).json({ error: 'Projektet hittades inte.' });
    }
    const rows = db.prepare(`
      SELECT i.*, pe.name as owner_name
      FROM issues i
      LEFT JOIN people pe ON i.owner_id = pe.id
      WHERE i.project_id = ?
      ORDER BY
        CASE i.status WHEN 'OPEN' THEN 0 ELSE 1 END,
        CASE i.severity WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END,
        i.created_at DESC
    `).all(req.params.id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST skapa issue
router.post('/projects/:id/issues', (req, res) => {
  try {
    const db = getDatabase();
    if (!guard(req, res, 'issue.create', req.params.id)) return;

    const { title, description, severity, owner_id } = req.body;
    if (!title) return res.status(400).json({ error: 'Titel är obligatorisk.' });

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO issues (id, project_id, title, description, severity, status, owner_id)
      VALUES (?, ?, ?, ?, ?, 'OPEN', ?)
    `).run(id, req.params.id, title, description || '', VALID_SEVERITIES.includes(severity) ? severity : 'MEDIUM', owner_id || null);

    db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(req.params.id);
    logChange(db, 'ISSUE', id, 'CREATE', title);
    const created = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT uppdatera issue
router.put('/issues/:id', (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Issuen hittades inte.' });
    if (!guard(req, res, 'issue.update', existing.project_id)) return;

    const { title, description, severity, status, owner_id } = req.body;
    const newStatus = status && ['OPEN', 'CLOSED'].includes(status) ? status : existing.status;
    const resolvedAt = newStatus === 'CLOSED'
      ? (existing.resolved_at || new Date().toISOString())
      : null;

    db.prepare(`
      UPDATE issues SET
        title = COALESCE(?, title),
        description = COALESCE(?, description),
        severity = COALESCE(?, severity),
        status = ?,
        owner_id = COALESCE(?, owner_id),
        resolved_at = ?
      WHERE id = ?
    `).run(
      title || null,
      description !== undefined ? description : null,
      severity && VALID_SEVERITIES.includes(severity) ? severity : null,
      newStatus,
      owner_id !== undefined ? owner_id : null,
      resolvedAt,
      id
    );

    const updated = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
    db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(updated.project_id);
    logChange(db, 'ISSUE', id, 'UPDATE', title || existing.title);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE issue
router.delete('/issues/:id', (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();
    const existing = db.prepare('SELECT project_id FROM issues WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Issuen hittades inte.' });
    if (!guard(req, res, 'issue.delete', existing.project_id)) return;
    db.prepare('DELETE FROM issues WHERE id = ?').run(id);
    db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(existing.project_id);
    logChange(db, 'ISSUE', id, 'DELETE', '');
    res.json({ success: true, deletedId: id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
