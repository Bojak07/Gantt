import { Router } from 'express';
import { getDatabase } from '../db/database.js';
import { logChange } from '../services/audit.js';
import { calculateRollups } from '../services/calculations.js';
import { enrichProject } from '../services/projectEnrich.js';
import { validSchedule, canonicalDate, dependencyConflicts, isDateOnly } from '../../shared/schedule.js';
import { guard, visibleProjectIds } from '../services/permissions.js';

const router = Router();

const VALID_STATUSES = ['GREEN', 'YELLOW', 'RED'];

function touchProject(db, projectId) {
  if (projectId) db.prepare("UPDATE projects SET updated_at = datetime('now') WHERE id = ?").run(projectId);
}

function inClause(ids) {
  return ids.length ? `IN (${ids.map(() => '?').join(', ')})` : 'IN (NULL)';
}

function restrictFinancialDetails(result, role) {
  if (role === 'CFO') return;
  const summaryAllowed = role === 'VD';
  const phases = new Set(result.flatPhases);
  result.projects.forEach(project => {
    if (!summaryAllowed) {
      delete project.budget;
      delete project.totalBudget;
    }
    project.phases.forEach(phase => phases.add(phase));
  });
  phases.forEach(phase => {
    delete phase.budget;
    delete phase.totalBudget;
  });
  result.flatWorkItems.forEach(item => { delete item.budget; });
}

function workItemResponse(item, role) {
  const response = { ...item };
  if (role !== 'CFO') delete response.budget;
  return response;
}

function projectIdOfPhase(db, phaseId) {
  return phaseId ? db.prepare('SELECT project_id FROM phases WHERE id = ?').get(phaseId)?.project_id || null : null;
}

const CURRENT_YEAR = new Date().getFullYear();

// GET all projects with nested phases, work items, assignments, dependencies, and rollups
router.get('/', (req, res) => {
  try {
    const db = getDatabase();
    // Dataisolering: VD ser alla projekt, övriga ser sina (owner_account_id).
    const visible = visibleProjectIds(db, req.user);
    const visParams = visible || [];

    const rawProjects = db.prepare(`
      SELECT p.*, pe.name as owner_name, pe.avatar_initials as owner_avatar
      FROM projects p
      LEFT JOIN people pe ON p.owner_id = pe.id
      WHERE ${visible === null ? '1=1' : `p.id ${inClause(visible)}`}
      ORDER BY p.start_date ASC, p.name ASC
    `).all(...visParams);

    const rawPhases = db.prepare(`
      SELECT * FROM phases
      WHERE ${visible === null ? '1=1' : `project_id ${inClause(visible)}`}
      ORDER BY sort_order ASC, start_date ASC
    `).all(...visParams);

    const rawWorkItems = db.prepare(`
      SELECT w.*, ph.project_id
      FROM work_items w
      JOIN phases ph ON w.phase_id = ph.id
      WHERE ${visible === null ? '1=1' : `ph.project_id ${inClause(visible)}`}
      ORDER BY w.start_date ASC, w.name ASC
    `).all(...visParams);

    const rawAssignments = db.prepare(`
      SELECT a.*, p.name as person_name, p.avatar_initials, p.role as person_role, t.name as team_name, t.code as team_code
      FROM assignments a
      LEFT JOIN people p ON a.person_id = p.id
      LEFT JOIN teams t ON a.team_id = t.id
      JOIN work_items w ON a.work_item_id = w.id
      JOIN phases ph ON w.phase_id = ph.id
      WHERE ${visible === null ? '1=1' : `ph.project_id ${inClause(visible)}`}
    `).all(...visParams);

    const rawDependencies = db.prepare(`
      SELECT d.*
      FROM dependencies d
      JOIN work_items p ON d.predecessor_id = p.id
      JOIN work_items s ON d.successor_id = s.id
      JOIN phases pp ON p.phase_id = pp.id
      JOIN phases ss ON s.phase_id = ss.id
      WHERE ${visible === null ? '1=1' : `pp.project_id ${inClause(visible)} AND ss.project_id ${inClause(visible)}`}
    `).all(...visParams, ...visParams);

    // Calculate rollups
    const { projects: rolledProjects, phases: rolledPhases } = calculateRollups(
      rawProjects,
      rawPhases,
      rawWorkItems
    );

    // Attach assignments & dependencies to work items
    const assignmentsByItem = {};
    rawAssignments.forEach((a) => {
      if (!assignmentsByItem[a.work_item_id]) assignmentsByItem[a.work_item_id] = [];
      assignmentsByItem[a.work_item_id].push(a);
    });

    const workItemsWithMeta = rawWorkItems.map((item) => {
      const itemAssignments = assignmentsByItem[item.id] || [];
      const itemDependencies = rawDependencies
        .filter((d) => d.successor_id === item.id)
        .map((d) => d.predecessor_id);

      return {
        ...item,
        assignments: itemAssignments,
        dependencies: itemDependencies,
        primaryAssignee: itemAssignments[0]?.person_name || 'Unassigned',
        avatar: itemAssignments[0]?.avatar_initials || 'UN',
        allocatedHours: itemAssignments.reduce((s, a) => s + (Number(a.allocated_hours) || 0), 0)
      };
    });

    // Assemble nested structure
    const workItemsByPhase = {};
    workItemsWithMeta.forEach((w) => {
      if (!workItemsByPhase[w.phase_id]) workItemsByPhase[w.phase_id] = [];
      workItemsByPhase[w.phase_id].push(w);
    });

    const phasesByProject = {};
    rolledPhases.forEach((ph) => {
      const items = workItemsByPhase[ph.id] || [];
      const phaseObj = {
        ...ph,
        workItems: items,
        workItemsCount: items.length
      };
      if (!phasesByProject[ph.project_id]) phasesByProject[ph.project_id] = [];
      phasesByProject[ph.project_id].push(phaseObj);
    });

    const fullProjects = rolledProjects.map((proj) => {
      const phases = phasesByProject[proj.id] || [];
      const totalWorkItems = phases.reduce((sum, p) => sum + p.workItems.length, 0);
      return {
        ...enrichProject(db, proj),
        phases,
        totalWorkItems
      };
    });

    const result = {
      projects: fullProjects,
      flatPhases: rolledPhases,
      flatWorkItems: workItemsWithMeta,
      dependencies: rawDependencies
    };
    restrictFinancialDetails(result, req.user.role);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Project CRUD
router.post('/projects', (req, res) => {
  try {
    const { name, code, description, status, start_date, end_date, owner_id, budget } = req.body;
    if (!name || !code) return res.status(400).json({ error: 'Name och kod är obligatoriska.' });
    if (budget !== undefined) return res.status(403).json({ error: 'Ekonomiska fält hanteras separat och kan inte ändras här.' });
    if (status && !VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status måste vara GREEN, YELLOW eller RED.' });
    }
    if (!guard(req, res, 'project.create')) return;

    const db = getDatabase();
    const id = `proj-${Date.now()}`;
    db.prepare(`
      INSERT INTO projects (id, name, code, description, status, start_date, end_date, owner_id, owner_account_id, budget)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, name, code.toUpperCase(), description || '',
      status || 'GREEN',
      start_date || `${CURRENT_YEAR}-01-01`, end_date || `${CURRENT_YEAR}-12-31`,
      owner_id || null, req.user.id, budget || 0
    );

    // Auto-create a default Phase 1
    const phaseId = `ph-${id}-1`;
    db.prepare(`
      INSERT INTO phases (id, project_id, name, sort_order, start_date, end_date, status, progress)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(phaseId, id, 'Phase 1: Inception & Architecture', 1, start_date || `${CURRENT_YEAR}-01-01`, end_date || `${CURRENT_YEAR}-06-30`, 'GREEN', 0);

    logChange(db, 'PROJECT', id, 'CREATE', `Created project: ${name} (${code})`);
    const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/projects/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name, code, description, status, start_date, end_date, owner_id, budget } = req.body;
    if (budget !== undefined) return res.status(403).json({ error: 'Ekonomiska fält hanteras separat och kan inte ändras här.' });
    if (status && !VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status måste vara GREEN, YELLOW eller RED.' });
    }
    if (!guard(req, res, 'project.update', id)) return;
    const db = getDatabase();
    db.prepare(`
      UPDATE projects
      SET name = COALESCE(?, name),
          code = COALESCE(?, code),
          description = COALESCE(?, description),
          status = COALESCE(?, status),
          start_date = COALESCE(?, start_date),
          end_date = COALESCE(?, end_date),
          owner_id = COALESCE(?, owner_id),
          budget = COALESCE(?, budget),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      name ?? null, code ? code.toUpperCase() : null, description ?? null, status ?? null,
      start_date ?? null, end_date ?? null, owner_id ?? null, budget ?? null, id
    );
    logChange(db, 'PROJECT', id, 'UPDATE', `Updated project ${id}`);
    const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (req.user.role !== 'CFO') delete updated.budget;
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/projects/:id', (req, res) => {
  try {
    const { id } = req.params;
    if (!guard(req, res, 'project.delete', id)) return;
    const db = getDatabase();
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    logChange(db, 'PROJECT', id, 'DELETE', `Deleted project ${id}`);
    res.json({ success: true, deletedId: id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Phase CRUD
router.post('/phases', (req, res) => {
  try {
    const { project_id, name, sort_order, start_date, end_date, status, progress } = req.body;
    if (!project_id || !name) return res.status(400).json({ error: 'project_id and name are required.' });
    if (!guard(req, res, 'phase.create', project_id)) return;

    const db = getDatabase();
    const id = `ph-${Date.now()}`;
    db.prepare(`
      INSERT INTO phases (id, project_id, name, sort_order, start_date, end_date, status, progress)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, project_id, name, sort_order || 1,
      start_date || `${CURRENT_YEAR}-01-01`, end_date || `${CURRENT_YEAR}-06-30`,
      status || 'GREEN', progress || 0
    );
    touchProject(db, project_id);
    logChange(db, 'PHASE', id, 'CREATE', `Created phase: ${name}`);
    const created = db.prepare('SELECT * FROM phases WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/phases/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name, sort_order, start_date, end_date, status, progress } = req.body;
    const db = getDatabase();
    if (!guard(req, res, 'phase.update', db.prepare('SELECT project_id FROM phases WHERE id = ?').get(id)?.project_id)) return;
    db.prepare(`
      UPDATE phases
      SET name = COALESCE(?, name),
          sort_order = COALESCE(?, sort_order),
          start_date = COALESCE(?, start_date),
          end_date = COALESCE(?, end_date),
          status = COALESCE(?, status),
          progress = COALESCE(?, progress)
      WHERE id = ?
    `).run(name ?? null, sort_order ?? null, start_date ?? null, end_date ?? null, status ?? null, progress ?? null, id);
    const phaseRow = db.prepare('SELECT project_id FROM phases WHERE id = ?').get(id);
    touchProject(db, phaseRow?.project_id);
    logChange(db, 'PHASE', id, 'UPDATE', `Updated phase ${id}`);
    const updated = db.prepare('SELECT * FROM phases WHERE id = ?').get(id);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/phases/:id', (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();
    const phaseRow = db.prepare('SELECT project_id FROM phases WHERE id = ?').get(id);
    if (!guard(req, res, 'phase.delete', phaseRow?.project_id)) return;
    db.prepare('DELETE FROM phases WHERE id = ?').run(id);
    touchProject(db, phaseRow?.project_id);
    logChange(db, 'PHASE', id, 'DELETE', `Deleted phase ${id}`);
    res.json({ success: true, deletedId: id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Work Items CRUD
router.post('/work-items', (req, res) => {
  try {
    const { phase_id, name, description, start_date, end_date, progress, status, is_milestone, milestone_status, priority, budget, assignments, dependencies } = req.body;
    if (!phase_id || !name || !start_date || !end_date) {
      return res.status(400).json({ error: 'phase_id, name, start_date, and end_date are required.' });
    }
    const scheduleError = validSchedule(start_date, end_date, Boolean(is_milestone));
    if (scheduleError) return res.status(400).json({ error: scheduleError });
    if (status && !VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status måste vara GREEN, YELLOW eller RED.' });
    }
    if (budget !== undefined) return res.status(403).json({ error: 'Ekonomiska fält hanteras separat och kan inte ändras här.' });

    const db = getDatabase();
    if (!guard(req, res, 'workitem.create', projectIdOfPhase(db, phase_id))) return;
    const id = `item-${Date.now()}`;
    db.prepare(`
      INSERT INTO work_items (id, phase_id, name, description, start_date, end_date, progress, status, is_milestone, milestone_status, priority, budget)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, phase_id, name, description || '',
      canonicalDate(start_date), canonicalDate(end_date), progress || 0,
      status || 'GREEN', is_milestone ? 1 : 0, milestone_status === 'DONE' ? 'DONE' : 'NOT_STARTED',
      priority || 'MEDIUM', Math.max(0, Number(budget) || 0)
    );
    touchProjectForPhase(db, phase_id);

    // Save assignments if provided
    if (Array.isArray(assignments)) {
      const insertAsgn = db.prepare(`
        INSERT INTO assignments (id, work_item_id, person_id, team_id, allocated_hours, allocation_pct, role_in_task)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      assignments.forEach((a, idx) => {
        insertAsgn.run(`asgn-${id}-${idx}`, id, a.person_id || null, a.team_id || null, a.allocated_hours || 40, a.allocation_pct || 100, a.role_in_task || 'Contributor');
      });
    }

    // Save dependencies if provided
    if (Array.isArray(dependencies)) {
      const insertDep = db.prepare(`
        INSERT OR IGNORE INTO dependencies (id, predecessor_id, successor_id, type)
        VALUES (?, ?, ?, ?)
      `);
      dependencies.forEach((predId) => {
        insertDep.run(`dep-${predId}-${id}`, predId, id, 'FS');
      });
    }

    syncMilestoneStatusesForPhase(db, phase_id);
    logChange(db, 'WORK_ITEM', id, 'CREATE', `Created work item: ${name}`);
    const created = db.prepare('SELECT * FROM work_items WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/work-items/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { phase_id, name, description, start_date, end_date, progress, status, is_milestone, milestone_status, priority, budget, assignments, dependencies } = req.body;
    if (budget !== undefined) return res.status(403).json({ error: 'Ekonomiska fält hanteras separat och kan inte ändras här.' });
    if (status && !VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status måste vara GREEN, YELLOW eller RED.' });
    }
    const db = getDatabase();

    const existing = db.prepare('SELECT * FROM work_items WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Aktiviteten hittades inte.' });
    if (!guard(req, res, 'workitem.update', projectIdOfPhase(db, existing.phase_id))) return;
    const scheduleError = validSchedule(start_date ?? existing.start_date, end_date ?? existing.end_date, Boolean(is_milestone ?? existing.is_milestone));
    if (scheduleError) return res.status(400).json({ error: scheduleError });
    // Milstolpe-regeln utvärderas när en föregångares progress sparas eller när
    // beroendena ändras — inte när bara milstolpens egen status sparas (manuell status bevaras).
    const progressChanged = progress != null && Number(progress) !== Number(existing.progress);
    const existingPreds = db.prepare('SELECT predecessor_id FROM dependencies WHERE successor_id = ? ORDER BY predecessor_id').all(id).map((r) => r.predecessor_id);
    const depsChanged = Array.isArray(dependencies) && JSON.stringify([...dependencies].sort()) !== JSON.stringify(existingPreds);

    db.prepare(`
      UPDATE work_items
      SET phase_id = COALESCE(?, phase_id),
          name = COALESCE(?, name),
          description = COALESCE(?, description),
          start_date = COALESCE(?, start_date),
          end_date = COALESCE(?, end_date),
          progress = COALESCE(?, progress),
          status = COALESCE(?, status),
          is_milestone = COALESCE(?, is_milestone),
          milestone_status = COALESCE(?, milestone_status),
          priority = COALESCE(?, priority),
          budget = COALESCE(?, budget)
      WHERE id = ?
    `).run(
      phase_id ?? null, name ?? null, description ?? null, start_date ? canonicalDate(start_date) : null, end_date ? canonicalDate(end_date) : null,
      progress ?? null, status ?? null, is_milestone !== undefined ? (is_milestone ? 1 : 0) : null,
      milestone_status === 'DONE' || milestone_status === 'NOT_STARTED' ? milestone_status : null,
      priority ?? null, budget !== undefined ? Math.max(0, Number(budget)) : null, id
    );
    const itemRow = db.prepare('SELECT phase_id FROM work_items WHERE id = ?').get(id);
    touchProjectForPhase(db, itemRow?.phase_id);

    // Sync assignments if provided
    if (Array.isArray(assignments)) {
      db.prepare('DELETE FROM assignments WHERE work_item_id = ?').run(id);
      const insertAsgn = db.prepare(`
        INSERT INTO assignments (id, work_item_id, person_id, team_id, allocated_hours, allocation_pct, role_in_task)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      assignments.forEach((a, idx) => {
        insertAsgn.run(`asgn-${id}-${idx}-${Date.now()}`, id, a.person_id || null, a.team_id || null, a.allocated_hours || 40, a.allocation_pct || 100, a.role_in_task || 'Contributor');
      });
    }

    // Sync dependencies if provided
    if (Array.isArray(dependencies)) {
      db.prepare('DELETE FROM dependencies WHERE successor_id = ?').run(id);
      const insertDep = db.prepare(`
        INSERT OR IGNORE INTO dependencies (id, predecessor_id, successor_id, type)
        VALUES (?, ?, ?, ?)
      `);
      dependencies.forEach((predId) => {
        insertDep.run(`dep-${predId}-${id}`, predId, id, 'FS');
      });
    }

    if (progressChanged || depsChanged) syncMilestoneStatusesForPhase(db, itemRow?.phase_id);
    logChange(db, 'WORK_ITEM', id, 'UPDATE', `Updated work item ${id}`);
    const updated = db.prepare('SELECT * FROM work_items WHERE id = ?').get(id);
    res.json({ ...workItemResponse(updated, req.user.role), conflicts: dependencyConflicts(db.prepare('SELECT * FROM work_items').all(), db.prepare('SELECT * FROM dependencies').all()) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A drag only patches dates; optimistic concurrency prevents overwriting another edit.
router.patch('/work-items/:id/schedule', (req, res) => {
  const db = getDatabase();
  const item = db.prepare('SELECT * FROM work_items WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Aktiviteten hittades inte.' });
  if (!guard(req, res, 'workitem.update', projectIdOfPhase(db, item.phase_id))) return;
  const { start_date, end_date, expected_start, expected_end } = req.body;
  const error = validSchedule(start_date, end_date, Boolean(item.is_milestone));
  if (error) return res.status(400).json({ error });
  if (typeof expected_start !== 'string' || typeof expected_end !== 'string') return res.status(400).json({ error: 'Tidigare datum krävs för säker uppdatering.' });
  try {
    db.exec('BEGIN IMMEDIATE');
    const result = db.prepare('UPDATE work_items SET start_date = ?, end_date = ? WHERE id = ? AND start_date = ? AND end_date = ?')
      .run(canonicalDate(start_date), canonicalDate(end_date), item.id, expected_start, expected_end);
    if (!result.changes) {
      db.exec('ROLLBACK');
      return res.status(409).json({ error: 'Aktiviteten har ändrats av någon annan. Vyn har uppdaterats; försök igen.' });
    }
    touchProjectForPhase(db, item.phase_id);
    logChange(db, 'WORK_ITEM', item.id, 'UPDATE', `Schedule changed by ${req.user?.id || 'unknown'}: ${start_date} – ${end_date}`);
    const updated = db.prepare('SELECT * FROM work_items WHERE id = ?').get(item.id);
    const conflicts = dependencyConflicts(db.prepare('SELECT * FROM work_items').all(), db.prepare('SELECT * FROM dependencies').all());
    db.exec('COMMIT');
    res.json({ ...workItemResponse(updated, req.user.role), conflicts });
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK');
    res.status(500).json({ error: err.message });
  }
});

function touchProjectForPhase(db, phaseId) {
  if (!phaseId) return;
  const ph = db.prepare('SELECT project_id FROM phases WHERE id = ?').get(phaseId);
  touchProject(db, ph?.project_id);
}

// Milstolpe blir DONE när alla dess direkta föregångare har progress = 100,
// annars NOT_STARTED. Milstolpar utan föregångare behåller sin manuella status.
function syncMilestoneStatuses(db, projectId) {
  if (!projectId) return;
  const phaseIds = db.prepare('SELECT id FROM phases WHERE project_id = ?').all(projectId).map((p) => p.id);
  if (phaseIds.length === 0) return;
  const placeholders = phaseIds.map(() => '?').join(', ');
  const items = db.prepare(`SELECT id, is_milestone, progress FROM work_items WHERE phase_id IN (${placeholders})`).all(...phaseIds);
  const byId = {};
  items.forEach((i) => { byId[i.id] = i; });
  const deps = db.prepare('SELECT predecessor_id, successor_id FROM dependencies').all();
  const setStatus = db.prepare('UPDATE work_items SET milestone_status = ? WHERE id = ?');
  items.forEach((item) => {
    if (!item.is_milestone) return;
    const preds = deps
      .filter((d) => d.successor_id === item.id)
      .map((d) => byId[d.predecessor_id])
      .filter(Boolean);
    if (preds.length === 0) return;
    const done = preds.every((p) => (Number(p.progress) || 0) >= 100);
    setStatus.run(done ? 'DONE' : 'NOT_STARTED', item.id);
  });
}

function syncMilestoneStatusesForPhase(db, phaseId) {
  if (!phaseId) return;
  const ph = db.prepare('SELECT project_id FROM phases WHERE id = ?').get(phaseId);
  syncMilestoneStatuses(db, ph?.project_id);
}

router.delete('/work-items/:id', (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();
    const itemRow = db.prepare('SELECT phase_id FROM work_items WHERE id = ?').get(id);
    if (!guard(req, res, 'workitem.delete', projectIdOfPhase(db, itemRow?.phase_id))) return;
    db.prepare('DELETE FROM work_items WHERE id = ?').run(id);
    touchProjectForPhase(db, itemRow?.phase_id);
    syncMilestoneStatusesForPhase(db, itemRow?.phase_id);
    logChange(db, 'WORK_ITEM', id, 'DELETE', `Deleted work item ${id}`);
    res.json({ success: true, deletedId: id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// .ics-export av milstolpar (giltig ICS, VEVENT per milstolpe)
function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function foldIcsLine(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return [line];
  const parts = [];
  let current = '';
  let currentLen = 0;
  let limit = 75;
  for (const ch of line) {
    const len = Buffer.byteLength(ch, 'utf8');
    if (currentLen + len > limit) {
      parts.push(current);
      current = ch;
      currentLen = len;
      limit = 75;
    } else {
      current += ch;
      currentLen += len;
    }
  }
  if (current) parts.push(current);
  return parts;
}

router.get('/:id/milestones.ics', (req, res) => {
  try {
    const db = getDatabase();
    const visible = visibleProjectIds(db, req.user);
    if (visible !== null && !visible.includes(req.params.id)) return res.status(404).json({ error: 'Projektet hittades inte.' });
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return res.status(404).json({ error: 'Projektet hittades inte.' });

    const items = db.prepare(`
      SELECT w.* FROM work_items w
      JOIN phases ph ON w.phase_id = ph.id
      WHERE ph.project_id = ? AND w.is_milestone = 1
      ORDER BY w.start_date ASC
    `).all(req.params.id);

    const dtStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const toIcsDate = (iso) => String(iso).slice(0, 10).replace(/-/g, '');

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ZupaViz//ProjectPlanningHub//SV',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText(`${project.name} — Milstolpar`)}`
    ];

    items.forEach((item) => {
      const start = toIcsDate(item.start_date);
      const endDay = new Date(`${String(item.start_date).slice(0, 10)}T00:00:00Z`);
      endDay.setUTCDate(endDay.getUTCDate() + 1);
      const end = endDay.toISOString().slice(0, 10).replace(/-/g, '');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${item.id}@zupaviz`,
        `DTSTAMP:${dtStamp}`,
        isDateOnly(item.start_date) ? `DTSTART;VALUE=DATE:${start}` : `DTSTART:${new Date(item.start_date).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
        // RFC 5545 §3.6.1: a timed point milestone has DTSTART and no DTEND.
        ...(isDateOnly(item.start_date) ? [`DTEND;VALUE=DATE:${end}`] : []),
        `SUMMARY:${escapeIcsText(item.name)}`,
        `DESCRIPTION:${escapeIcsText(project.name)}`,
        'END:VEVENT'
      );
    });
    lines.push('END:VCALENDAR');

    const ics = foldIcsLine ? lines.flatMap(foldIcsLine).join('\r\n') + '\r\n' : '';
    res.set({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="milestones-${project.code || project.id}.ics"`
    });
    res.send(ics);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
