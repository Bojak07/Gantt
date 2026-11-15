import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = process.env.GANTT_DB_PATH || path.join(__dirname, 'gantt_platform.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

let dbInstance = null;

export function getDatabase() {
  if (dbInstance) {
    return dbInstance;
  }

  const isNew = !fs.existsSync(DB_PATH);
  dbInstance = new DatabaseSync(DB_PATH);
  
  // Enable WAL mode, foreign keys, and busy timeout
  dbInstance.exec('PRAGMA journal_mode = WAL;');
  dbInstance.exec('PRAGMA foreign_keys = ON;');
  dbInstance.exec('PRAGMA busy_timeout = 5000;');

  // Run schema migration
  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf-8');
  dbInstance.exec(schemaSql);

  // Idempotenta migrationer för befintliga DB-filer (schema.sql är IF NOT EXISTS)
  const projectCols = dbInstance.prepare('PRAGMA table_info(projects)').all().map((c) => c.name);
  if (projectCols.includes('health')) dbInstance.exec('ALTER TABLE projects DROP COLUMN health');
  if (!projectCols.includes('updated_at')) dbInstance.exec("ALTER TABLE projects ADD COLUMN updated_at TEXT DEFAULT (datetime('now'))");
  const itemCols = dbInstance.prepare('PRAGMA table_info(work_items)').all().map((c) => c.name);
  if (!itemCols.includes('budget')) dbInstance.exec('ALTER TABLE work_items ADD COLUMN budget REAL DEFAULT 0.0');
  if (!itemCols.includes('milestone_status')) dbInstance.exec("ALTER TABLE work_items ADD COLUMN milestone_status TEXT DEFAULT 'NOT_STARTED'");
  if (!projectCols.includes('owner_account_id')) {
    dbInstance.exec('ALTER TABLE projects ADD COLUMN owner_account_id TEXT');
    // Backfill för befintliga DB-filer: seed-projekten får samma ägare som i seeden.
    dbInstance.exec(`
      UPDATE projects SET owner_account_id = 'user-saljare' WHERE owner_account_id IS NULL AND code = 'PROJ-A';
      UPDATE projects SET owner_account_id = 'user-pl' WHERE owner_account_id IS NULL AND code = 'PROJ-D';
      UPDATE projects SET owner_account_id = 'user-chef' WHERE owner_account_id IS NULL AND code IN ('PROJ-B', 'PROJ-C');
      UPDATE projects SET owner_account_id = 'user-chef' WHERE owner_account_id IS NULL;
    `);
  }

  return dbInstance;
}

export function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
