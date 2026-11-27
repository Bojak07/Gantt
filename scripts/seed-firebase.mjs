#!/usr/bin/env node
// Creates the 9 demo accounts in the Firebase project and writes the full demo
// dataset (js/data/demoSeed.js) into Firestore.
//
// Requires a service-account JSON in Rules/ (any filename) — Firebase console →
// Project settings → Service accounts → Generate new private key. The folder is
// gitignored; never commit the key. Idempotent: existing auth users are updated.

import { readFile, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { demoSeed, DEMO_ACCOUNTS } from '../js/data/demoSeed.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function findServiceAccount() {
  const rulesDir = join(root, 'Rules');
  let files = [];
  try {
    files = (await readdir(rulesDir)).filter((f) => f.endsWith('.json'));
  } catch {
    return null;
  }
  // Prefer the canonical name; otherwise use whatever key was downloaded.
  const preferred = files.find((f) => f === 'serviceAccount.json');
  const file = preferred || files[0];
  if (!file) return null;
  return join(rulesDir, file);
}

async function loadServiceAccount() {
  const serviceAccountPath = await findServiceAccount();
  if (!serviceAccountPath) {
    console.error('❌ Hittade ingen service-account-fil i Rules/.');
    console.error('');
    console.error('   Filen innehåller din Firebase service-account-nyckel.');
    console.error('   Gör så här:');
    console.error('   1. Öppna Firebase-konsolen → ditt projekt (gantt-9d2f2)');
    console.error('   2. Projektinställningar → Tjänstkonton');
    console.error('   3. "Generera ny privatnyckel"');
    console.error('   4. Spara nedladdningen i Rules/ (t.ex. Rules/serviceAccount.json)');
    console.error('');
    console.error('   Filen är gitignorerad. Dela den aldrig.');
    process.exit(1);
  }
  console.log(`→ Använder Rules/${fileNamed(serviceAccountPath)}`);
  return JSON.parse(await readFile(serviceAccountPath, 'utf8'));
}

function fileNamed(p) {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1];
}

let serviceAccount;
try {
  serviceAccount = await loadServiceAccount();
} catch (err) {
  console.error(`❌ Kunde inte läsa service-account-filen: ${err.message}`);
  process.exit(1);
}

if (!serviceAccount.project_id || !serviceAccount.private_key || !serviceAccount.client_email) {
  console.error('❌ Service-account-filen ser inte ut som en giltig service-account-fil.');
  process.exit(1);
}

initializeApp({ credential: cert(serviceAccount) });
const auth = getAuth();
const db = getFirestore();

const WRITE_CHUNK = 450;

async function commitBatches(entries) {
  // entries: [{ ref/id, data }] — existing docs are overwritten.
  for (let i = 0; i < entries.length; i += WRITE_CHUNK) {
    const batch = db.batch();
    entries.slice(i, i + WRITE_CHUNK).forEach(({ name, id, data }) => {
      batch.set(db.collection(name).doc(id), data);
    });
    await batch.commit();
  }
}

async function wipeCollection(name) {
  for (;;) {
    const snap = await db.collection(name).limit(WRITE_CHUNK).get();
    if (snap.empty) return;
    const batch = db.batch();
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

// ---------- 1. auth users + role→uid map ----------
console.log('→ Kontrollerar auth-användare…');
const uidByRole = new Map();
for (const account of DEMO_ACCOUNTS) {
  let uid;
  try {
    const existing = await auth.getUserByEmail(account.email);
    await auth.updateUser(existing.uid, {
      password: account.password,
      displayName: account.name
    });
    uid = existing.uid;
    console.log(`  uppdaterad: ${account.email}`);
  } catch (err) {
    if (err.code !== 'auth/user-not-found') throw err;
    const created = await auth.createUser({
      email: account.email,
      password: account.password,
      displayName: account.name
    });
    uid = created.uid;
    console.log(`  skapad:    ${account.email}`);
  }
  uidByRole.set(account.role, uid);
}

const roleUid = (role) => uidByRole.get(role) || null;

// ---------- 2. users docs (with project memberships) ----------
console.log('→ Skriver användare…');
const seed = demoSeed();
const projectMemberships = new Map(); // uid → [project_id]
seed.projectMembers.forEach(([projectId, role]) => {
  const uid = roleUid(role);
  if (!uid) return;
  if (!projectMemberships.has(uid)) projectMemberships.set(uid, []);
  projectMemberships.get(uid).push(projectId);
});

const userDocs = DEMO_ACCOUNTS.map((account) => {
  const uid = uidByRole.get(account.role);
  return {
    name: account.name,
    username: account.username,
    email: account.email,
    role: account.role,
    preferences: {},
    projectIds: [...new Set(projectMemberships.get(uid) || [])],
    createdAt: new Date().toISOString()
  };
});

const userEntries = DEMO_ACCOUNTS.map((account, i) => ({
  name: 'users',
  id: uidByRole.get(account.role),
  data: userDocs[i]
}));
await commitBatches(userEntries);

// ---------- 3. wipe + re-insert demo data ----------
console.log('→ Rensutar gamla demodata (kunskapsdatabasen är återskapad från scratch)…');
const wipeCollections = [
  'domains', 'tribes', 'teams', 'people', 'projects', 'phases', 'workItems',
  'assignments', 'dependencies', 'capacityRecords', 'decisions', 'risks',
  'issues', 'change_history', 'shareTokens'
];
for (const name of wipeCollections) {
  await wipeCollection(name);
}
console.log('→ Återskapar demodata…');

const projects = seed.projects.map((p) => {
  const { owner_account_role, ...rest } = p;
  return {
    ...rest,
    owner_account_id: roleUid(owner_account_role)
  };
});

const dataEntries = [
  ...seed.domains.map((d) => ({ name: 'domains', id: d.id, data: d })),
  ...seed.tribes.map((d) => ({ name: 'tribes', id: d.id, data: d })),
  ...seed.teams.map((d) => ({ name: 'teams', id: d.id, data: d })),
  ...seed.people.map((d) => ({ name: 'people', id: d.id, data: d })),
  ...projects.map((d) => ({ name: 'projects', id: d.id, data: d })),
  ...seed.phases.map((d) => ({ name: 'phases', id: d.id, data: d })),
  ...seed.workItems.map((d) => ({ name: 'workItems', id: d.id, data: d })),
  ...seed.assignments.map((d) => ({ name: 'assignments', id: d.id, data: d })),
  ...seed.dependencies.map((d) => ({ name: 'dependencies', id: d.id, data: d })),
  ...seed.capacityRecords.map((d) => ({ name: 'capacityRecords', id: d.id, data: d })),
  ...seed.decisions.map((d) => ({ name: 'decisions', id: d.id, data: d })),
  ...seed.risks.map((d) => ({ name: 'risks', id: d.id, data: d })),
  ...seed.issues.map((d) => ({ name: 'issues', id: d.id, data: d }))
];
await commitBatches(dataEntries);

// ---------- 4. setup marker ----------
console.log('→ Ställer meta/setup…');
await db.collection('meta').doc('setup').set({
  createdAt: FieldValue.serverTimestamp()
});

console.log('');
console.log('✅ Firebase-seed klar!');
console.log('');
console.log('Demokonton (lösenord i README.md):');
for (const account of DEMO_ACCOUNTS) {
  console.log(`  ${account.role.padEnd(20)} ${account.email}`);
}
