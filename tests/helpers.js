import { randomBytes, createHash } from 'node:crypto';
import { getDatabase } from '../server/db/database.js';
import { createUser, initAuth } from '../server/routes/auth.js';
let cookie;
export async function authenticatedFetch(url, options = {}) {
  if (!cookie) {
    const db = getDatabase(); initAuth(db);
    const user = createUser({ username: `test-${randomBytes(6).toString('hex')}`, name: 'Test admin', password: randomBytes(20).toString('hex'), role: 'ADMIN' });
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO app_sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), user.id, Date.now() + 60000);
    cookie = `planning_session=${token}`;
  }
  return globalThis.fetch(url, { ...options, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ProjectPlanningHub', Cookie: cookie, ...options.headers } });
}
