import { Router } from 'express';
import { getDatabase } from '../db/database.js';
import { can } from '../services/permissions.js';

const router = Router();

router.get('/', (req, res) => {
  try {
    const db = getDatabase();
    if (!can(req.user.role, 'management.view')) {
      return res.status(403).json({ error: 'Din roll tillåter inte att visa ändringshistorik.' });
    }
    const rows = db.prepare(`
      SELECT * FROM change_history
      ORDER BY id DESC
      LIMIT 200
    `).all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
