import { Router } from 'express';
import crypto from 'node:crypto';
import { getDatabase } from '../db/database.js';
import { logChange } from '../services/audit.js';
import { guard, visibleProjectIds } from '../services/permissions.js';

const router = Router();

const VALID_LEVELS = ['HIGH', 'MEDIUM', 'LOW'];

function validateLevel(value, fallback) {
  return VALID_LEVELS.includes(value) ? value : fallback;
}

function validateStatus(value, fallback) {
  return ['OPEN', 'CLOSED'].includes(value) ? value : fallback;
}

// GET risker för ett projekt
router.get('/projects/:id/risks', (req, res) => {
  try {
    const db = getDatabase();
    const visible = visibleProjectIds(db, req.user);
    if (visible !== null && !visible.includes(req.params.id)) return res.status(404).json({ error: 'Projektet hittades inte.' });
    const rows = db.prepare(`
      SELECT r.*, pe.name as owner_name
      FROM risks r
      LEFT JOIN people pe ON r.owner_id = pe.id
      WHERE r.project_id = ?
      ORDER BY
        CASE r.status WHEN 'OPEN' THEN 0 ELSE 1 END,
        CASE r.impact WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END,
        r.created_at DESC
    `).all(req.params.id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST skapa risk
router.post('/projects/:id/risks', (req, res) => {
  try {
    const db = getDatabase();
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Projektet hittades inte.' });
    if (!guard(req, res, 'risk.create', req.params.id)) return;

    const { title, description, likelihood, impact, owner_id } = req.body;
    if (!title) return res.status(400).json({ error: 'Titel är obligatorisk.' });

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO risks (id, project_id, title, description, likelihood, impact, status, owner_id)
      VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)
    `).run(id, req.params.id, title, description || '', validateLevel(likelihood, 'MEDIUM'), validateLevel(impact, 'MEDIUM'), owner_id || null);

    db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(req.params.id);
    logChange(db, 'RISK', id, 'CREATE', title);
    const created = db.prepare('SELECT * FROM risks WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT uppdatera risk
router.put('/risks/:id', (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();
    const existing = db.prepare('SELECT * FROM risks WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Risken hittades inte.' });
    if (!guard(req, res, 'risk.update', existing.project_id)) return;

    const { title, description, likelihood, impact, status, owner_id } = req.body;
    db.prepare(`
      UPDATE risks SET
        title = COALESCE(?, title),
        description = COALESCE(?, description),
        likelihood = COALESCE(?, likelihood),
        impact = COALESCE(?, impact),
        status = COALESCE(?, status),
        owner_id = COALESCE(?, owner_id)
      WHERE id = ?
    `).run(
      title || null,
      description !== undefined ? description : null,
      likelihood ? validateLevel(likelihood, 'MEDIUM') : null,
      impact ? validateLevel(impact, 'MEDIUM') : null,
      status ? validateStatus(status, 'OPEN') : null,
      owner_id !== undefined ? owner_id : null,
      id
    );

    const updated = db.prepare('SELECT * FROM risks WHERE id = ?').get(id);
    db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(updated.project_id);
    logChange(db, 'RISK', id, 'UPDATE', title || existing.title);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE risk
router.delete('/risks/:id', (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();
    const existing = db.prepare('SELECT project_id FROM risks WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Risken hittades inte.' });
    if (!guard(req, res, 'risk.delete', existing.project_id)) return;
    db.prepare('DELETE FROM risks WHERE id = ?').run(id);
    db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(existing.project_id);
    logChange(db, 'RISK', id, 'DELETE', '');
    res.json({ success: true, deletedId: id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
