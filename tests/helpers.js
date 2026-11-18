// Test-hjälp: loggar in som seedade demo-användare (se server/db/seed.js)
// och hämtar med deras session-cookie. Varje roll cachas efter första inloggningen.
const DEMO_USERS = {
  ADMIN: { username: 'admin', password: 'admin123' },
  VD: { username: 'vd1', password: 'vd123' },
  CHEF: { username: 'chef', password: 'chef123' },
  OPERATIONS_MANAGER: { username: 'chef', password: 'chef123' },
  SALJCHEF: { username: 'saljchef', password: 'saljchef123' },
  PROJEKTLEDARE: { username: 'pl1', password: 'pl123' },
  UTFORARE: { username: 'utforare', password: 'utforare123' },
  CFO: { username: 'cfo', password: 'cfo123' },
  SALJARE: { username: 'saljare', password: 'saljare123' },
  PMO: { username: 'pmo', password: 'pmo123' }
};

let BASE_URL = null;
export function setBaseUrl(url) { BASE_URL = url; }

const cookies = {};

async function loginAs(role) {
  if (cookies[role]) return cookies[role];
  const res = await globalThis.fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ProjectPlanningHub' },
    body: JSON.stringify(DEMO_USERS[role])
  });
  if (!res.ok) throw new Error(`Login failed for ${role}: ${res.status} ${await res.text()}`);
  const match = (res.headers.get('set-cookie') || '').match(/planning_session=[^;]+/);
  if (!match) throw new Error(`No session cookie for ${role}`);
  cookies[role] = match[0];
  return cookies[role];
}

export async function fetchAs(role, url, options = {}) {
  const cookie = await loginAs(role);
  return globalThis.fetch(url, { ...options, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ProjectPlanningHub', Cookie: cookie, ...options.headers } });
}

// Bakhållande alias: VD har tillgång till allt.
export const authenticatedFetch = (url, options) => fetchAs('VD', url, options);
