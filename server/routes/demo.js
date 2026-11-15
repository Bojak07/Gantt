import { Router } from 'express';
import { getDatabase } from '../db/database.js';
import { seedDatabase } from '../db/seed.js';
import { guard } from '../services/permissions.js';

const router = Router();

router.post('/reset', (req, res) => {
  try {
    if (!guard(req, res, 'demo.reset')) return;
    const db = getDatabase();
    const result = seedDatabase(db);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
