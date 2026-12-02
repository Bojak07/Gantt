// Firestore-backed API service — same surface as the old Express API.
// All visibility/financial filtering happens client-side; Firebase Auth + the
// Firestore rules enforce access server-side.
import {
  collection, doc, getDoc, getDocs, setDoc, deleteDoc, addDoc,
  query, where, orderBy, limit, writeBatch, serverTimestamp
} from 'firebase/firestore';
import { firestore } from './firebase.js';
import * as auth from './auth.js';
import {
  visibleProjectIds, visibleResourceScope, buildLookups
} from './visibility.js';
import {
  calculateRollups, enrichProject, restrictFinancialDetails, workItemResponse,
  hasCircularDependency, computeMilestoneSync,
  getWorkingDaysInMonth, getDynamicMonthlyCapacity, calculateMonthlyDemandForAssignment
} from './calculations.js';
import {
  instant, isDateOnly, canonicalDate, validSchedule, dependencyConflicts, nextDate
} from '../utils/schedule.js';
import { normalizeRole, hasCapability } from '../utils/roles.js';
import { downloadIcs } from '../utils/ics.js';
import { demoSeed, DEMO_ACCOUNTS, DEMO_ROLE_CREDENTIALS } from '../data/demoSeed.js';

const CURRENT_YEAR = new Date().getFullYear();
const MONTHS = Array.from({ length: 12 }, (_, i) => `${CURRENT_YEAR}-${String(i + 1).padStart(2, '0')}`);

class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function fail(message, status = 400) {
  throw new ApiError(message, status);
}

// ---------- collection helpers ----------
const col = (name) => collection(firestore, name);

async function getAll(name) {
  const snap = await getDocs(col(name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function getOne(name, id) {
  const snap = await getDoc(doc(firestore, name, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

async function audit(entityType, entityId, action, details = '', projectId = null) {
  try {
    await addDoc(col('change_history'), {
      entity_type: entityType,
      entity_id: String(entityId),
      action,
      details: typeof details === 'object' ? JSON.stringify(details) : String(details ?? ''),
      project_id: projectId,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('Failed to log audit change:', err);
  }
}

async function batchDelete(collectionName, ids) {
  const chunk = ids.slice(0, 450);
  const batch = writeBatch(firestore);
  chunk.forEach((id) => batch.delete(doc(firestore, collectionName, id)));
  await batch.commit();
  if (ids.length > chunk.length) return batchDelete(collectionName, ids.slice(450));
}

// ---------- auth-facing ----------
async function session() {
  await auth.authReady();
  const user = await auth.hydrateCurrentUser();
  const setupRequired = await auth.isSetupRequired();
  return {
    user: user ? { id: user.id, username: user.username, name: user.name, role: user.role, email: user.email } : null,
    setupRequired
  };
}

async function login({ email, password, username }) {
  // Legacy compatibility: the old UI passed a username in the "username" slot.
  // Accept either an email (new) or the same @demo.local shorthand.
  const target = (email || username || '').trim();
  if (!target || !password) fail('Ange e-post och lösenord.', 400);
  let userDoc;
  try {
    userDoc = await auth.signIn(target, password);
  } catch (err) {
    if (err?.status === 401) throw err;
    if (err?.code === 'auth/invalid-credential' || err?.code === 'auth/wrong-password' || err?.code === 'auth/user-not-found') {
      fail('Fel e-post eller lösenord.', 401);
    }
    if (err?.code === 'auth/too-many-requests') fail('För många försök. Vänta en stund.', 429);
    throw err;
  }
  const publicUser = { id: userDoc.id, name: userDoc.name, username: userDoc.username, role: userDoc.role, email: userDoc.email };
  return { user: publicUser };
}

async function setup({ name, email, username, password }) {
  if (!name || !email || !password) fail('Namn, e-post och lösenord är obligatoriska.', 400);
  const raw = await auth.setupFirstUser({ name, email, password });
  // setupFirstUser keeps the user signed in; the session is hydrated by the caller.
  await auth.hydrateCurrentUser();
  return { user: { id: raw.id, name: raw.name, username: raw.username, role: raw.role, email: raw.email } };
}

async function logout() {
  await auth.signOut();
  auth.setCurrentUser(null);
  return { success: true };
}

async function switchRole(role) {
  const current = auth.getCurrentUser();
  if (!current || current.role !== 'ADMIN') fail('Endast Admin kan byta demoroll.', 403);
  const creds = DEMO_ROLE_CREDENTIALS[normalizeRole(role)];
  if (!creds) fail('Ogiltig roll.', 400);
  await auth.signOut();
  auth.setCurrentUser(null);
  const userDoc = await auth.signIn(creds.email, creds.password);
  return { user: { id: userDoc.id, name: userDoc.name, username: userDoc.username, role: userDoc.role, email: userDoc.email } };
}

async function getPreferences() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const doc = await auth.fetchUserDoc(user.id);
  return doc?.preferences || {};
}

async function savePreferences(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const value = JSON.stringify(data);
  if (value.length > 50000) fail('För många filterval.', 400);
  await setDoc(doc(firestore, 'users', user.id), { preferences: data }, { merge: true });
  auth.setCurrentUser({ ...user, preferences: data });
  return data;
}

function getFx() {
  return {
    base: 'USD',
    rates: {
      USD: 1,
      SEK: Number(import.meta.env.VITE_FX_USD_SEK) || 10.5,
      EUR: Number(import.meta.env.VITE_FX_USD_EUR) || 0.88
    }
  };
}

async function getUsers() {
  const caller = auth.getCurrentUser();
  if (!caller || caller.role !== 'ADMIN') fail('Endast Admin kan hantera konton.', 403);
  const users = await getAll('users');
  return users
    .map((u) => ({
      id: u.id,
      username: u.username,
      name: u.name,
      role: u.role,
      email: u.email || null,
      projectIds: Array.isArray(u.projectIds) ? u.projectIds : []
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'sv'));
}

async function getProjectOptions() {
  const projects = await getAll('projects');
  return projects.map((p) => ({ id: p.id, name: p.name, code: p.code, owner_account_id: p.owner_account_id || null })).sort((a, b) => String(a.name).localeCompare(String(b.name), 'sv'));
}

async function createUser({ name, email, password, role }) {
  // The client cannot create auth accounts for other users; the new account
  // signs itself in (self-creation). Role is always SALJARE at creation —
  // the admin assigns the real role from the account list afterwards.
  const current = auth.getCurrentUser();
  if (!current || current.role !== 'ADMIN') fail('Endast Admin kan skapa konton.', 403);
  if (!email || !password || !email.includes('@')) fail('Ange ett giltigt e-postadress.', 400);
  if (!name || String(name).trim().length === 0) fail('Ange ett namn.', 400);
  if (password.length < 6) fail('Lösenordet måste vara minst 6 tecken.', 400);
  const trimmedName = String(name).trim().slice(0, 100);
  let raw;
  try {
    raw = await auth.createAccountAsNewUser({ name: trimmedName, email, password });
  } catch (err) {
    if (err?.code === 'auth/email-already-in-use') fail('E-postadressen används redan.', 400);
    throw err;
  }
  return { id: raw.id, username: raw.username, name: raw.name, role: raw.role, email: raw.email };
}

async function updateUserRole(id, role) {
  const caller = auth.getCurrentUser();
  if (!caller || caller.role !== 'ADMIN') fail('Endast Admin kan hantera konton.', 403);
  if (id === caller.id) fail('Du kan inte ändra din egen roll.', 400);
  const normalized = normalizeRole(role);
  if (!normalized) fail('Ogiltig roll.', 400);
  const target = await getOne('users', id);
  if (!target) fail('Kontot hittades inte.', 404);
  await setDoc(doc(firestore, 'users', id), { role: normalized }, { merge: true });
  return { id, role: normalized };
}

async function setUserProjects(id, projectIds) {
  const caller = auth.getCurrentUser();
  if (!caller || caller.role !== 'ADMIN') fail('Endast Admin kan hantera konton.', 403);
  if (!Array.isArray(projectIds) || projectIds.some((p) => typeof p !== 'string') || new Set(projectIds).size !== projectIds.length) {
    fail('Ange en lista med unika projekt-id:n.', 400);
  }
  const target = await getOne('users', id);
  if (!target) fail('Kontot hittades inte.', 404);
  if (projectIds.length) {
    const projects = await getAll('projects');
    const ids = new Set(projects.map((p) => p.id));
    if (projectIds.some((p) => !ids.has(p))) fail('Ett eller flera projekt hittades inte.', 400);
  }
  await setDoc(doc(firestore, 'users', id), { projectIds }, { merge: true });
  return { id, projectIds };
}

// ---------- full read model (projects bundle) ----------
async function fetchData(user) {
  const [projects, phases, workItems, assignments, dependencies, people, tribes, teams, domains] = await Promise.all([
    getAll('projects'), getAll('phases'), getAll('workItems'), getAll('assignments'),
    getAll('dependencies'), getAll('people'), getAll('tribes'), getAll('teams'), getAll('domains')
  ]);
  return { projects, phases, workItems, assignments, dependencies, people, tribes, teams, domains };
}

async function getProjects() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const data = await fetchData(user);
  const visible = visibleProjectIds(user, data.projects);
  const scoped = visible === null ? data : {
    ...data,
    projects: data.projects.filter((p) => visible.includes(p.id)),
    phases: data.phases.filter((ph) => visible.includes(ph.project_id)),
    workItems: data.workItems.filter((w) => {
      const ph = data.phases.find((p) => p.id === w.phase_id);
      return ph && visible.includes(ph.project_id);
    }),
    assignments: data.assignments.filter((a) => {
      const item = data.workItems.find((w) => w.id === a.work_item_id);
      if (!item) return false;
      const ph = data.phases.find((p) => p.id === item.phase_id);
      return ph && visible.includes(ph.project_id);
    }),
    dependencies: data.dependencies.filter((d) => {
      const pred = data.workItems.find((w) => w.id === d.predecessor_id);
      const succ = data.workItems.find((w) => w.id === d.successor_id);
      if (!pred || !succ) return false;
      const predPhase = data.phases.find((p) => p.id === pred.phase_id);
      const succPhase = data.phases.find((p) => p.id === succ.phase_id);
      return visible.includes(predPhase?.project_id) && visible.includes(succPhase?.project_id);
    })
  };

  const lookups = buildLookups(scoped);
  const sortedProjects = [...scoped.projects].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)) || String(a.name).localeCompare(String(b.name)));
  const sortedPhases = [...scoped.phases].sort((a, b) => (a.sort_order - b.sort_order) || String(a.start_date).localeCompare(String(b.start_date)));
  const sortedItems = [...scoped.workItems].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)) || String(a.name).localeCompare(String(b.name)));
  const { projects: rolledProjects, phases: rolledPhases } = calculateRollups(sortedProjects, sortedPhases, sortedItems);

  const assignmentsByItem = {};
  scoped.assignments.forEach((a) => {
    const person = lookups.personById.get(a.person_id);
    const team = lookups.teamById.get(a.team_id);
    const enriched = {
      ...a,
      person_name: person?.name || null,
      avatar_initials: person?.avatar_initials || null,
      person_role: person?.role || null,
      team_name: team?.name || null,
      team_code: team?.code || null
    };
    if (!assignmentsByItem[a.work_item_id]) assignmentsByItem[a.work_item_id] = [];
    assignmentsByItem[a.work_item_id].push(enriched);
  });

  const workItemsWithMeta = sortedItems.map((item) => {
    const itemAssignments = assignmentsByItem[item.id] || [];
    const itemDependencies = scoped.dependencies.filter((d) => d.successor_id === item.id).map((d) => d.predecessor_id);
    return {
      ...item,
      is_milestone: Boolean(item.is_milestone),
      assignments: itemAssignments,
      dependencies: itemDependencies,
      primaryAssignee: itemAssignments[0]?.person_name || 'Unassigned',
      avatar: itemAssignments[0]?.avatar_initials || 'UN',
      allocatedHours: itemAssignments.reduce((s, a) => s + (Number(a.allocated_hours) || 0), 0)
    };
  });

  const workItemsByPhase = {};
  workItemsWithMeta.forEach((w) => {
    if (!workItemsByPhase[w.phase_id]) workItemsByPhase[w.phase_id] = [];
    workItemsByPhase[w.phase_id].push(w);
  });

  const phasesByProject = {};
  rolledPhases.forEach((ph) => {
    const items = workItemsByPhase[ph.id] || [];
    const phaseObj = { ...ph, workItems: items, workItemsCount: items.length };
    if (!phasesByProject[ph.project_id]) phasesByProject[ph.project_id] = [];
    phasesByProject[ph.project_id].push(phaseObj);
  });

  const fullProjects = rolledProjects.map((proj) => {
    const person = lookups.personById.get(proj.owner_id);
    const phases = phasesByProject[proj.id] || [];
    const totalWorkItems = phases.reduce((sum, p) => sum + p.workItems.length, 0);
    return {
      ...enrichProject(proj, scoped.phases, scoped.workItems),
      owner_name: person?.name || null,
      owner_avatar: person?.avatar_initials || null,
      phases,
      totalWorkItems
    };
  });

  const result = {
    projects: fullProjects,
    flatPhases: rolledPhases,
    flatWorkItems: workItemsWithMeta,
    dependencies: scoped.dependencies
  };
  restrictFinancialDetails(result, user.role);
  return result;
}

async function createProject(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'project.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (data?.budget !== undefined) fail('Ekonomiska fält hanteras separat och kan inte ändras här.', 403);
  const { name, code, description, status, start_date, end_date, owner_id } = data || {};
  if (!name || !code) fail('Name och kod är obligatoriska.', 400);
  if (status && !['GREEN', 'YELLOW', 'RED'].includes(status)) fail('Status måste vara GREEN, YELLOW eller RED.', 400);

  const id = `proj-${Date.now()}`;
  const project = {
    id, name, code: String(code).toUpperCase(), description: description || '',
    status: status || 'GREEN',
    start_date: start_date || `${CURRENT_YEAR}-01-01`,
    end_date: end_date || `${CURRENT_YEAR}-12-31`,
    owner_id: owner_id || null, owner_account_id: user.id, budget: 0,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString()
  };
  await setDoc(doc(firestore, 'projects', id), project);

  const phaseId = `ph-${id}-1`;
  const phase = {
    id: phaseId, project_id: id, name: 'Phase 1: Inception & Architecture', sort_order: 1,
    start_date: start_date || `${CURRENT_YEAR}-01-01`,
    end_date: end_date || `${CURRENT_YEAR}-06-30`,
    status: 'GREEN', progress: 0
  };
  await setDoc(doc(firestore, 'phases', phaseId), phase);
  await audit('PROJECT', id, 'CREATE', `Created project: ${name} (${code})`, id);
  return project;
}

async function updateProject(id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (data?.budget !== undefined) fail('Ekonomiska fält hanteras separat och kan inte ändras här.', 403);
  if (data?.status && !['GREEN', 'YELLOW', 'RED'].includes(data.status)) fail('Status måste vara GREEN, YELLOW eller RED.', 400);
  const existing = await getOne('projects', id);
  if (!existing) fail('Projektet hittades inte.', 404);
  if (!hasCapability(user.role, 'project.update')) fail('Din roll tillåter inte denna åtgärd.', 403);
  assertProjectScope(user, existing, id);

  const updates = { ...data, updated_at: new Date().toISOString() };
  delete updates.id;
  if (data.code) updates.code = String(data.code).toUpperCase();
  if (updates.budget !== undefined) delete updates.budget;
  await setDoc(doc(firestore, 'projects', id), updates, { merge: true });
  await audit('PROJECT', id, 'UPDATE', `Updated project ${id}`, id);
  const updated = await getOne('projects', id);
  if (user.role !== 'CFO') delete updated.budget;
  return updated;
}

async function deleteProject(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'project.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  const project = await getOne('projects', id);
  if (!project) fail('Projektet hittades inte.', 404);
  assertProjectScope(user, project, id);

  const data0 = await fetchData(user);
  const phases = data0.phases.filter((p) => p.project_id === id);
  const phaseIds = new Set(phases.map((p) => p.id));
  const workItems = data0.workItems.filter((w) => phaseIds.has(w.phase_id));
  const workItemIds = workItems.map((w) => w.id);
  const [assignments, deps, risks, issues, decisions] = await Promise.all([
    getAll('assignments'), getAll('dependencies'), getAll('risks'), getAll('issues'), getAll('decisions')
  ]);
  const batch = writeBatch(firestore);
  phases.forEach((p) => batch.delete(doc(firestore, 'phases', p.id)));
  workItems.forEach((w) => batch.delete(doc(firestore, 'workItems', w.id)));
  assignments.filter((a) => workItemIds.includes(a.work_item_id)).forEach((a) => batch.delete(doc(firestore, 'assignments', a.id)));
  deps.filter((d) => workItemIds.includes(d.predecessor_id) || workItemIds.includes(d.successor_id)).forEach((d) => batch.delete(doc(firestore, 'dependencies', d.id)));
  risks.filter((r) => r.project_id === id).forEach((r) => batch.delete(doc(firestore, 'risks', r.id)));
  issues.filter((i) => i.project_id === id).forEach((i) => batch.delete(doc(firestore, 'issues', i.id)));
  decisions.filter((d) => d.project_id === id).forEach((d) => {
    batch.update(doc(firestore, 'decisions', d.id), { project_id: null });
  });
  const shareTokens = (await getAll('shareTokens')).filter((share) => share.project_id === id);
  shareTokens.forEach((share) => batch.delete(doc(firestore, 'shareTokens', share.id)));
  batch.delete(doc(firestore, 'projects', id));
  await batch.commit();
  await audit('PROJECT', id, 'DELETE', `Deleted project ${id}`, id);
  return { success: true, deletedId: id };
}

function assertProjectScope(user, project, id) {
  if (user.role === 'VD') return;
  if (project.owner_account_id === user.id) return;
  if ((user.projectIds || []).includes(id)) return;
  fail('Du har inte behörighet för detta projekt.', 403);
}

function requireProjectView(user, projectId) {
  if (!user) fail('Logga in för att fortsätta.', 401);
  // VD sees everything; others must own/be a member (checked at caller via scope).
}

function projectScopeIds(user) {
  // Used to detect un-accessible project ids (→ 404).
  return null;
}

// ---------- phases ----------
async function createPhase(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const { project_id, name, sort_order, start_date, end_date, status, progress } = data || {};
  if (!project_id || !name) fail('project_id and name are required.', 400);
  const project = await getOne('projects', project_id);
  if (!project) fail('Projektet hittades inte.', 404);
  if (!hasCapability(user.role, 'phase.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  assertProjectScope(user, project, project_id);

  const id = `ph-${Date.now()}`;
  const phase = {
    id, project_id, name, sort_order: sort_order || 1,
    start_date: start_date || `${CURRENT_YEAR}-01-01`,
    end_date: end_date || `${CURRENT_YEAR}-06-30`,
    status: status || 'GREEN', progress: progress || 0
  };
  await setDoc(doc(firestore, 'phases', id), phase);
  await touchProject(project_id);
  await audit('PHASE', id, 'CREATE', `Created phase: ${name}`, project_id);
  return phase;
}

async function updatePhase(id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('phases', id);
  if (!existing) fail('Fasen hittades inte.', 404);
  const project = await getOne('projects', existing.project_id);
  if (!hasCapability(user.role, 'phase.update')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);

  const updates = {};
  if (data.name !== undefined) updates.name = data.name;
  if (data.sort_order !== undefined) updates.sort_order = data.sort_order;
  if (data.start_date !== undefined) updates.start_date = data.start_date;
  if (data.end_date !== undefined) updates.end_date = data.end_date;
  if (data.status !== undefined) updates.status = data.status;
  if (data.progress !== undefined) updates.progress = data.progress;
  await setDoc(doc(firestore, 'phases', id), updates, { merge: true });
  await touchProject(existing.project_id);
  await audit('PHASE', id, 'UPDATE', `Updated phase ${id}`, existing.project_id);
  return getOne('phases', id);
}

async function deletePhase(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('phases', id);
  if (!existing) fail('Fasen hittades inte.', 404);
  const project = await getOne('projects', existing.project_id);
  if (!hasCapability(user.role, 'phase.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);

  const [allWorkItems, allAssignments, allDeps] = await Promise.all([
    getAll('workItems'), getAll('assignments'), getAll('dependencies')
  ]);
  const workItems = allWorkItems.filter((w) => w.phase_id === id);
  const itemIds = workItems.map((w) => w.id);
  const depsToDelete = allDeps.filter((d) => itemIds.includes(d.predecessor_id) || itemIds.includes(d.successor_id));
  const batch = writeBatch(firestore);
  workItems.forEach((w) => batch.delete(doc(firestore, 'workItems', w.id)));
  allAssignments.filter((a) => itemIds.includes(a.work_item_id)).forEach((a) => batch.delete(doc(firestore, 'assignments', a.id)));
  depsToDelete.forEach((d) => batch.delete(doc(firestore, 'dependencies', d.id)));
  batch.delete(doc(firestore, 'phases', id));
  await batch.commit();
  await touchProject(existing.project_id);
  await audit('PHASE', id, 'DELETE', `Deleted phase ${id}`, existing.project_id);
  return { success: true, deletedId: id };
}

async function touchProject(projectId) {
  if (!projectId) return;
  await setDoc(doc(firestore, 'projects', projectId), { updated_at: new Date().toISOString() }, { merge: true });
}

// ---------- work items ----------
async function createWorkItem(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const { phase_id, name, description, start_date, end_date, progress, status, milestone_status, priority, assignments, dependencies } = data || {};
  if (!phase_id || !name || !start_date || !end_date) fail('phase_id, name, start_date, and end_date are required.', 400);
  const phase = await getOne('phases', phase_id);
  if (!phase) fail('Fasen hittades inte.', 404);
  if (data?.budget !== undefined) fail('Ekonomiska fält hanteras separat och kan inte ändras här.', 403);
  if (data?.status && !['GREEN', 'YELLOW', 'RED'].includes(data.status)) fail('Status måste vara GREEN, YELLOW eller RED.', 400);
  const isMilestone = Boolean(data?.is_milestone);
  const scheduleError = validSchedule(start_date, end_date, isMilestone);
  if (scheduleError) fail(scheduleError, 400);

  const project = await getOne('projects', phase.project_id);
  if (!hasCapability(user.role, 'workitem.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);

  const id = `item-${Date.now()}`;
  const item = {
    id, phase_id, name, description: description || '',
    start_date: canonicalDate(start_date), end_date: canonicalDate(end_date),
    progress: progress || 0, status: status || 'GREEN',
    is_milestone: isMilestone,
    milestone_status: milestone_status === 'DONE' ? 'DONE' : 'NOT_STARTED',
    priority: priority || 'MEDIUM', budget: 0
  };
  await setDoc(doc(firestore, 'workItems', id), item);

  const batch = writeBatch(firestore);
  if (Array.isArray(assignments)) {
    assignments.forEach((a, idx) => {
      const asgn = {
        id: `asgn-${id}-${idx}`, work_item_id: id,
        person_id: a.person_id || null, team_id: a.team_id || null,
        allocated_hours: a.allocated_hours || 40, allocation_pct: a.allocation_pct || 100,
        role_in_task: a.role_in_task || 'Contributor'
      };
      batch.set(doc(firestore, 'assignments', asgn.id), asgn);
    });
  }
  if (Array.isArray(dependencies)) {
    dependencies.forEach((predId) => {
      const depId = `dep-${predId}-${id}`;
      batch.set(doc(firestore, 'dependencies', depId), {
        id: depId, predecessor_id: predId, successor_id: id, type: 'FS'
      }, { merge: true });
    });
  }
  await batch.commit();
  await syncMilestonesAndTouch(phase.project_id);
  await audit('WORK_ITEM', id, 'CREATE', `Created work item: ${name}`, phase.project_id);
  const created = await getOne('workItems', id);
  return created;
}

async function updateWorkItem(id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('workItems', id);
  if (!existing) fail('Aktiviteten hittades inte.', 404);
  const phase = await getOne('phases', existing.phase_id);
  const project = phase ? await getOne('projects', phase.project_id) : null;
  if (data?.budget !== undefined) fail('Ekonomiska fält hanteras separat och kan inte ändras här.', 403);
  if (data?.status && !['GREEN', 'YELLOW', 'RED'].includes(data.status)) fail('Status måste vara GREEN, YELLOW eller RED.', 400);
  if (!hasCapability(user.role, 'workitem.update')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);

  const isMilestone = data?.is_milestone !== undefined ? Boolean(data.is_milestone) : Boolean(existing.is_milestone);
  const scheduleError = validSchedule(data?.start_date ?? existing.start_date, data?.end_date ?? existing.end_date, isMilestone);
  if (scheduleError) fail(scheduleError, 400);
  const progressChanged = data?.progress != null && Number(data.progress) !== Number(existing.progress);

  // dependencies sync semantics (same as server)
  const existingPreds = data?.dependencies
    ? (await getAll('dependencies')).filter((d) => d.successor_id === id).map((d) => d.predecessor_id).sort()
    : null;
  const depsChanged = Array.isArray(data?.dependencies) && JSON.stringify([...(data.dependencies || [])].sort()) !== JSON.stringify(existingPreds);

  const updates = {};
  if (data?.phase_id) updates.phase_id = data.phase_id;
  if (data?.name !== undefined) updates.name = data.name;
  if (data?.description !== undefined) updates.description = data.description;
  if (data?.start_date !== undefined) updates.start_date = canonicalDate(data.start_date);
  if (data?.end_date !== undefined) updates.end_date = canonicalDate(data.end_date);
  if (data?.progress !== undefined) updates.progress = data.progress;
  if (data?.status !== undefined) updates.status = data.status;
  if (data?.is_milestone !== undefined) updates.is_milestone = Boolean(data.is_milestone);
  if (data?.milestone_status !== undefined && ['DONE', 'NOT_STARTED'].includes(data.milestone_status)) {
    updates.milestone_status = data.milestone_status;
  }
  if (data?.priority !== undefined) updates.priority = data.priority;
  await setDoc(doc(firestore, 'workItems', id), updates, { merge: true });

  if (Array.isArray(data?.assignments)) {
    const existingAssignments = (await getAll('assignments')).filter((a) => a.work_item_id === id);
    const batch = writeBatch(firestore);
    existingAssignments.forEach((a) => batch.delete(doc(firestore, 'assignments', a.id)));
    data.assignments.forEach((a, idx) => {
      const asgn = {
        id: `asgn-${id}-${idx}-${Date.now()}`, work_item_id: id,
        person_id: a.person_id || null, team_id: a.team_id || null,
        allocated_hours: a.allocated_hours || 40, allocation_pct: a.allocation_pct || 100,
        role_in_task: a.role_in_task || 'Contributor'
      };
      batch.set(doc(firestore, 'assignments', asgn.id), asgn);
    });
    await batch.commit();
  }

  if (Array.isArray(data?.dependencies)) {
    const deps = (await getAll('dependencies')).filter((d) => d.successor_id === id);
    const batch = writeBatch(firestore);
    deps.forEach((d) => batch.delete(doc(firestore, 'dependencies', d.id)));
    data.dependencies.forEach((predId) => {
      const depId = `dep-${predId}-${id}`;
      batch.set(doc(firestore, 'dependencies', depId), {
        id: depId, predecessor_id: predId, successor_id: id, type: 'FS'
      }, { merge: true });
    });
    await batch.commit();
  }

  const item = await getOne('workItems', id);
  const itemPhase = item ? await getOne('phases', item.phase_id) : null;
  const itemProject = itemPhase ? await getOne('projects', itemPhase.project_id) : null;
  await touchProject(itemPhase?.project_id);
  if (progressChanged || depsChanged) await syncMilestonesAndTouch(itemPhase?.project_id);

  const allItems = (await getAll('workItems'));
  const allDeps = (await getAll('dependencies'));
  const conflicts = dependencyConflicts(allItems, allDeps);
  await audit('WORK_ITEM', id, 'UPDATE', `Updated work item ${id}`, itemPhase?.project_id);
  return { ...workItemResponse(item, user.role), conflicts };
}

async function syncMilestonesAndTouch(projectId) {
  if (!projectId) return;
  const phases = (await getAll('phases')).filter((p) => p.project_id === projectId);
  const phaseIds = new Set(phases.map((p) => p.id));
  const items = (await getAll('workItems')).filter((w) => phaseIds.has(w.phase_id));
  const deps = await getAll('dependencies');
  const updates = computeMilestoneSync(items, deps);
  if (updates.length) {
    const batch = writeBatch(firestore);
    updates.forEach((u) => batch.update(doc(firestore, 'workItems', u.id), { milestone_status: u.milestone_status }));
    await batch.commit();
  }
}

async function deleteWorkItem(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const item = await getOne('workItems', id);
  if (!item) fail('Aktiviteten hittades inte.', 404);
  const phase = item ? await getOne('phases', item.phase_id) : null;
  const project = phase ? await getOne('projects', phase.project_id) : null;
  if (!hasCapability(user.role, 'workitem.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);

  const [assignments, deps] = await Promise.all([
    getAll('assignments'), getAll('dependencies')
  ]);
  const batch = writeBatch(firestore);
  assignments.filter((a) => a.work_item_id === id).forEach((a) => batch.delete(doc(firestore, 'assignments', a.id)));
  deps.filter((d) => d.predecessor_id === id || d.successor_id === id).forEach((d) => batch.delete(doc(firestore, 'dependencies', d.id)));
  batch.delete(doc(firestore, 'workItems', id));
  await batch.commit();
  await touchProject(phase?.project_id);
  await syncMilestonesAndTouch(phase?.project_id);
  await audit('WORK_ITEM', id, 'DELETE', `Deleted work item ${id}`, phase?.project_id);
  return { success: true, deletedId: id };
}

async function updateSchedule(id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const item = await getOne('workItems', id);
  if (!item) fail('Aktiviteten hittades inte.', 404);
  const phase = item ? await getOne('phases', item.phase_id) : null;
  const project = phase ? await getOne('projects', phase.project_id) : null;
  if (!hasCapability(user.role, 'workitem.update')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);

  const { start_date, end_date, expected_start, expected_end } = data || {};
  const scheduleError = validSchedule(start_date, end_date, Boolean(item.is_milestone));
  if (scheduleError) fail(scheduleError, 400);
  if (typeof expected_start !== 'string' || typeof expected_end !== 'string') fail('Tidigare datum krävs för säker uppdatering.', 400);
  if (item.start_date !== expected_start || item.end_date !== expected_end) {
    fail('Aktiviteten har ändrats av någon annan. Vyn har uppdaterats; försök igen.', 409);
  }
  await setDoc(doc(firestore, 'workItems', id), {
    start_date: canonicalDate(start_date), end_date: canonicalDate(end_date)
  }, { merge: true });
  await touchProject(phase?.project_id);
  await audit('WORK_ITEM', id, 'UPDATE', `Schedule changed by ${user.id}: ${start_date} – ${end_date}`, phase?.project_id);
  const updated = await getOne('workItems', id);
  const allItems = await getAll('workItems');
  const allDeps = await getAll('dependencies');
  const conflicts = dependencyConflicts(allItems, allDeps);
  return { ...workItemResponse(updated, user.role), conflicts };
}

// ---------- hierarchy (domains / tribes / teams / people) ----------
async function getHierarchy() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'capacity.view') && !hasCapability(user.role, 'hierarchy.manage')) {
    fail('Din roll tillåter inte att visa resursorganisationen.', 403);
  }
  const data = await fetchData(user);
  const scope = visibleResourceScope(user, data);
  let { domains, tribes, teams, people } = data;
  if (scope) {
    people = people.filter((p) => scope.personIds.has(p.id) || scope.teamIds.has(p.team_id));
    teams = teams.filter((t) => scope.teamIds.has(t.id));
    const tribeIds = new Set(teams.map((t) => t.tribe_id));
    tribes = tribes.filter((t) => tribeIds.has(t.id));
    const domainIds = new Set(tribes.map((t) => t.domain_id));
    domains = domains.filter((d) => domainIds.has(d.id));
  }

  const tree = domains.map((domain) => {
    const domainTribes = tribes
      .filter((t) => t.domain_id === domain.id)
      .map((tribe) => {
        const tribeTeams = teams
          .filter((tm) => tm.tribe_id === tribe.id)
          .map((team) => {
            const teamPeople = people.filter((p) => p.team_id === team.id);
            return { ...team, people: teamPeople, memberCount: teamPeople.length };
          });
        const totalPeopleInTribe = tribeTeams.reduce((sum, tm) => sum + tm.people.length, 0);
        return { ...tribe, teams: tribeTeams, teamCount: tribeTeams.length, memberCount: totalPeopleInTribe };
      });
    const totalPeopleInDomain = domainTribes.reduce((sum, tr) => sum + tr.memberCount, 0);
    return { ...domain, tribes: domainTribes, tribeCount: domainTribes.length, memberCount: totalPeopleInDomain };
  });

  return { tree, domains, tribes, teams, people };
}

async function hierarchyCreate(kind, collectionName, requiredFields, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'hierarchy.manage')) fail('Din roll tillåter inte denna åtgärd.', 403);
  for (const field of requiredFields) if (!data?.[field]) fail(`${field} is required.`, 400);
  const id = `${kind}-${Date.now()}`;
  const record = { id, ...data };
  if (kind === 'dom' || kind === 'trb' || kind === 'team' || kind === 'pers') {
    // normalize codes uppercase like the server
  }
  if (data.code) record.code = String(data.code).toUpperCase();
  await setDoc(doc(firestore, collectionName, id), record);
  await audit(kind.toUpperCase(), id, 'CREATE', `Created ${kind}: ${data.name || record.name}`);
  return record;
}

async function hierarchyUpdate(kind, collectionName, id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'hierarchy.manage')) fail('Din roll tillåter inte denna åtgärd.', 403);
  const existing = await getOne(collectionName, id);
  if (!existing) fail('Hittades inte.', 404);
  const updates = {};
  Object.entries(data).forEach(([key, value]) => {
    if (value !== undefined && key !== 'id') updates[key] = key === 'code' ? String(value).toUpperCase() : value;
  });
  if (Object.keys(updates).length === 0) return existing;
  await setDoc(doc(firestore, collectionName, id), updates, { merge: true });
  await audit(kind.toUpperCase(), id, 'UPDATE', `Updated ${kind} ${id}`);
  return getOne(collectionName, id);
}

async function hierarchyDelete(kind, collectionName, ids, cascadeFn) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'hierarchy.manage')) fail('Din roll tillåter inte denna åtgärd.', 403);
  const existing = await getOne(collectionName, ids);
  if (!existing) fail('Hittades inte.', 404);
  await cascadeFn(ids);
  await audit(kind.toUpperCase(), ids, 'DELETE', `Deleted ${kind} ${ids}`);
  return { success: true, deletedId: ids };
}

async function createDomain(data) { return hierarchyCreate('dom', 'domains', ['name', 'code'], data); }
async function updateDomain(id, data) { return hierarchyUpdate('dom', 'domains', id, data); }
// FK semantics mirror the server: tribe/team deletes cascade children and
// orphan people/assignments with team_id = null (they survive).
async function orphanTeamReferences(batch, teamIds) {
  const people = await getAll('people');
  people.filter((p) => teamIds.has(p.team_id)).forEach((p) => batch.update(doc(firestore, 'people', p.id), { team_id: null }));
  const assignments = await getAll('assignments');
  assignments.filter((a) => teamIds.has(a.team_id)).forEach((a) => batch.update(doc(firestore, 'assignments', a.id), { team_id: null }));
}

async function deleteDomain(id) {
  return hierarchyDelete('dom', 'domains', id, async (domainId) => {
    const tribes = (await getAll('tribes')).filter((t) => t.domain_id === domainId);
    const tribeIds = new Set(tribes.map((t) => t.id));
    const teams = (await getAll('teams')).filter((t) => tribeIds.has(t.tribe_id));
    const teamIds = new Set(teams.map((t) => t.id));
    const batch = writeBatch(firestore);
    await orphanTeamReferences(batch, teamIds);
    [...tribeIds].forEach((tid) => batch.delete(doc(firestore, 'tribes', tid)));
    [...teamIds].forEach((tid) => batch.delete(doc(firestore, 'teams', tid)));
    batch.delete(doc(firestore, 'domains', id));
    await batch.commit();
  });
}
async function createTribe(data) { return hierarchyCreate('trb', 'tribes', ['name', 'code', 'domain_id'], data); }
async function updateTribe(id, data) { return hierarchyUpdate('trb', 'tribes', id, data); }
async function deleteTribe(id) {
  return hierarchyDelete('trb', 'tribes', id, async (tribeId) => {
    const teams = (await getAll('teams')).filter((t) => t.tribe_id === tribeId);
    const teamIds = new Set(teams.map((t) => t.id));
    const batch = writeBatch(firestore);
    await orphanTeamReferences(batch, teamIds);
    [...teamIds].forEach((tid) => batch.delete(doc(firestore, 'teams', tid)));
    batch.delete(doc(firestore, 'tribes', id));
    await batch.commit();
  });
}
async function createTeam(data) { return hierarchyCreate('team', 'teams', ['name', 'code', 'tribe_id'], data); }
async function updateTeam(id, data) { return hierarchyUpdate('team', 'teams', id, data); }
async function deleteTeam(id) {
  return hierarchyDelete('team', 'teams', id, async (teamId) => {
    const teamIds = new Set([teamId]);
    const batch = writeBatch(firestore);
    await orphanTeamReferences(batch, teamIds);
    batch.delete(doc(firestore, 'teams', id));
    await batch.commit();
  });
}
async function createPerson(data) { return hierarchyCreate('pers', 'people', ['name', 'email', 'role'], data); }
async function updatePerson(id, data) { return hierarchyUpdate('pers', 'people', id, data); }
async function deletePerson(id) {
  return hierarchyDelete('pers', 'people', id, async (personId) => {
    const assignments = (await getAll('assignments')).filter((a) => a.person_id === personId);
    const risks = (await getAll('risks')).filter((r) => r.owner_id === personId);
    const issues = (await getAll('issues')).filter((i) => i.owner_id === personId);
    const batch = writeBatch(firestore);
    assignments.forEach((a) => batch.delete(doc(firestore, 'assignments', a.id)));
    risks.forEach((r) => batch.update(doc(firestore, 'risks', r.id), { owner_id: null }));
    issues.forEach((i) => batch.update(doc(firestore, 'issues', i.id), { owner_id: null }));
    batch.delete(doc(firestore, 'people', id));
    await batch.commit();
  });
}

// ---------- projects CRUD extras (capacity etc.) ----------
async function getCapacityMatrix() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'capacity.view')) fail('Din roll tillåter inte att visa resurskapacitet.', 403);

  const data = await fetchData(user);
  const scope = visibleResourceScope(user, data);
  let people = data.people.map((p) => {
    const team = data.teams.find((t) => t.id === p.team_id);
    const tribe = team ? data.tribes.find((t) => t.id === team.tribe_id) : null;
    const domain = tribe ? data.domains.find((d) => d.id === tribe.domain_id) : null;
    return {
      ...p,
      team_name: team?.name || null, team_code: team?.code || null,
      tribe_id: tribe?.id || null, tribe_name: tribe?.name || null, tribe_code: tribe?.code || null,
      domain_id: domain?.id || null, domain_name: domain?.name || null, domain_code: domain?.code || null
    };
  });
  if (scope) people = people.filter((p) => scope.personIds.has(p.id) || scope.teamIds.has(p.team_id));

  const allowedPersonIds = new Set(people.map((p) => p.id));
  const capacityRecords = await getAll('capacityRecords');
  const capacityMap = {};
  capacityRecords.filter((r) => allowedPersonIds.has(r.person_id)).forEach((r) => {
    capacityMap[`${r.person_id}-${r.year_month}`] = r.capacity_hours;
  });

  const visible = visibleProjectIds(user, data.projects);
  const visibleIdSet = visible === null ? null : new Set(visible);
  const phaseToProject = new Map(data.phases.map((p) => [p.id, p.project_id]));
  const assignmentsInScope = data.assignments.filter((a) => {
    const item = data.workItems.find((w) => w.id === a.work_item_id);
    if (!item) return false;
    const projId = phaseToProject.get(item.phase_id);
    if (visibleIdSet && !visibleIdSet.has(projId)) return false;
    return Boolean(data.projects.find((p) => p.id === projId));
  }).map((a) => {
    const item = data.workItems.find((w) => w.id === a.work_item_id);
    const phase = data.phases.find((p) => p.id === item.phase_id);
    const project = data.projects.find((p) => p.id === phase.project_id);
    return {
      ...a,
      start_date: item.start_date, end_date: item.end_date,
      work_item_name: item.name, phase_name: phase?.name || null, project_name: project?.name || null
    };
  });

  const peopleMetrics = people.map((person) => {
    const personAssignments = assignmentsInScope.filter((a) => a.person_id === person.id);
    const monthlyData = {};
    let totalAnnualDemand = 0;
    let totalAnnualCapacity = 0;

    MONTHS.forEach((month) => {
      const [yy, mm] = month.split('-').map(Number);
      const capacity = Math.round(
        capacityMap[`${person.id}-${month}`] ?? getDynamicMonthlyCapacity(yy, mm, person.default_weekly_hours ?? 40)
      );
      let monthDemand = 0;
      const matchingTasks = [];
      personAssignments.forEach((asgn) => {
        const demand = calculateMonthlyDemandForAssignment(asgn.start_date, asgn.end_date, asgn.allocated_hours, month);
        if (demand > 0) {
          monthDemand += demand;
          matchingTasks.push({
            work_item_id: asgn.work_item_id,
            work_item_name: asgn.work_item_name,
            project_name: asgn.project_name,
            allocated_hours: asgn.allocated_hours,
            monthlyDemandHours: demand
          });
        }
      });
      monthDemand = Math.round(monthDemand * 10) / 10;
      const utilizationPct = capacity > 0 ? Math.round((monthDemand / capacity) * 100) : 0;
      let status = 'OPTIMAL';
      if (utilizationPct > 100) status = 'OVERBOOKED';
      else if (utilizationPct >= 90) status = 'HIGH';

      monthlyData[month] = {
        capacityHours: capacity,
        demandHours: monthDemand,
        utilizationPct,
        status,
        workingDays: getWorkingDaysInMonth(yy, mm),
        tasks: matchingTasks
      };
      totalAnnualDemand += monthDemand;
      totalAnnualCapacity += capacity;
    });

    const avgUtilization = totalAnnualCapacity > 0 ? Math.round((totalAnnualDemand / totalAnnualCapacity) * 100) : 0;
    return {
      person,
      monthlyData,
      annualSummary: {
        totalCapacity: totalAnnualCapacity,
        totalDemand: Math.round(totalAnnualDemand * 10) / 10,
        avgUtilization
      }
    };
  });

  const teamAggregates = {};
  const tribeAggregates = {};
  const domainAggregates = {};
  const portfolioAggregate = { monthlyData: {}, totalCapacity: 0, totalDemand: 0, avgUtilization: 0 };

  MONTHS.forEach((m) => {
    portfolioAggregate.monthlyData[m] = { capacity: 0, demand: 0, utilizationPct: 0 };
  });

  peopleMetrics.forEach((pm) => {
    const p = pm.person;
    const teamKey = p.team_id || 'unassigned-team';
    const tribeKey = p.tribe_id || 'unassigned-tribe';
    const domainKey = p.domain_id || 'unassigned-domain';

    if (!teamAggregates[teamKey]) {
      teamAggregates[teamKey] = { id: teamKey, name: p.team_name || 'No Team', code: p.team_code || 'N/A', tribe_id: p.tribe_id, monthlyData: {} };
      MONTHS.forEach((m) => {
        const [yy, mm] = m.split('-').map(Number);
        teamAggregates[teamKey].monthlyData[m] = { capacity: 0, demand: 0, utilizationPct: 0, workingDays: getWorkingDaysInMonth(yy, mm) };
      });
    }
    if (!tribeAggregates[tribeKey]) {
      tribeAggregates[tribeKey] = { id: tribeKey, name: p.tribe_name || 'No Tribe', code: p.tribe_code || 'N/A', domain_id: p.domain_id, monthlyData: {} };
      MONTHS.forEach((m) => {
        const [yy, mm] = m.split('-').map(Number);
        tribeAggregates[tribeKey].monthlyData[m] = { capacity: 0, demand: 0, utilizationPct: 0, workingDays: getWorkingDaysInMonth(yy, mm) };
      });
    }
    if (!domainAggregates[domainKey]) {
      domainAggregates[domainKey] = { id: domainKey, name: p.domain_name || 'No Domain', code: p.domain_code || 'N/A', monthlyData: {} };
      MONTHS.forEach((m) => {
        const [yy, mm] = m.split('-').map(Number);
        domainAggregates[domainKey].monthlyData[m] = { capacity: 0, demand: 0, utilizationPct: 0, workingDays: getWorkingDaysInMonth(yy, mm) };
      });
    }

    MONTHS.forEach((m) => {
      const mData = pm.monthlyData[m];
      teamAggregates[teamKey].monthlyData[m].capacity += mData.capacityHours;
      teamAggregates[teamKey].monthlyData[m].demand += mData.demandHours;
      tribeAggregates[tribeKey].monthlyData[m].capacity += mData.capacityHours;
      tribeAggregates[tribeKey].monthlyData[m].demand += mData.demandHours;
      domainAggregates[domainKey].monthlyData[m].capacity += mData.capacityHours;
      domainAggregates[domainKey].monthlyData[m].demand += mData.demandHours;
      portfolioAggregate.monthlyData[m].capacity += mData.capacityHours;
      portfolioAggregate.monthlyData[m].demand += mData.demandHours;
    });
  });

  const finalizeAggregate = (agg) => {
    Object.values(agg).forEach((node) => {
      MONTHS.forEach((m) => {
        const cap = node.monthlyData[m].capacity;
        const dem = Math.round(node.monthlyData[m].demand * 10) / 10;
        node.monthlyData[m].demand = dem;
        node.monthlyData[m].utilizationPct = cap > 0 ? Math.round((dem / cap) * 100) : 0;
        let status = 'OPTIMAL';
        if (node.monthlyData[m].utilizationPct > 100) status = 'OVERBOOKED';
        else if (node.monthlyData[m].utilizationPct >= 90) status = 'HIGH';
        node.monthlyData[m].status = status;
      });
    });
  };

  finalizeAggregate(teamAggregates);
  finalizeAggregate(tribeAggregates);
  finalizeAggregate(domainAggregates);

  MONTHS.forEach((m) => {
    const cap = portfolioAggregate.monthlyData[m].capacity;
    const dem = Math.round(portfolioAggregate.monthlyData[m].demand * 10) / 10;
    portfolioAggregate.monthlyData[m].demand = dem;
    portfolioAggregate.monthlyData[m].utilizationPct = cap > 0 ? Math.round((dem / cap) * 100) : 0;
    portfolioAggregate.totalCapacity += cap;
    portfolioAggregate.totalDemand += dem;
  });
  portfolioAggregate.avgUtilization = portfolioAggregate.totalCapacity > 0
    ? Math.round((portfolioAggregate.totalDemand / portfolioAggregate.totalCapacity) * 100)
    : 0;

  return { months: MONTHS, peopleMetrics, teamAggregates, tribeAggregates, domainAggregates, portfolioAggregate };
}

async function updateCapacityRecord(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'capacity.edit')) fail('Din roll tillåter inte denna åtgärd.', 403);
  const { person_id, year_month, capacity_hours, notes } = data || {};
  if (!person_id || !year_month || capacity_hours === undefined) fail('person_id, year_month, and capacity_hours are required.', 400);
  const id = `cap-${person_id}-${year_month}`;
  await setDoc(doc(firestore, 'capacityRecords', id), {
    id, person_id, year_month, capacity_hours, notes: notes || ''
  }, { merge: true });
  await audit('CAPACITY', id, 'UPDATE', `Updated capacity for person ${person_id} (${year_month}): ${capacity_hours}h`, null);
  return { success: true, id, person_id, year_month, capacity_hours, notes };
}

// ---------- dependencies ----------
async function getDependencies() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const data = await fetchData(user);
  const visible = visibleProjectIds(user, data.projects);
  const visibleSet = visible === null ? null : new Set(visible);
  const phaseToProject = new Map(data.phases.map((p) => [p.id, p.project_id]));
  const itemToProject = new Map(data.workItems.map((w) => [w.id, phaseToProject.get(w.phase_id)]));
  const rows = data.dependencies.filter((d) => {
    const pred = itemToProject.get(d.predecessor_id);
    const succ = itemToProject.get(d.successor_id);
    return (visibleSet === null || (visibleSet.has(pred) && visibleSet.has(succ)));
  }).map((d) => ({
    ...d,
    predecessor_name: data.workItems.find((w) => w.id === d.predecessor_id)?.name || null,
    successor_name: data.workItems.find((w) => w.id === d.successor_id)?.name || null
  }));
  return rows;
}

async function createDependency(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const { predecessor_id, successor_id, type } = data || {};
  if (!predecessor_id || !successor_id) fail('predecessor_id and successor_id are required.', 400);
  if (predecessor_id === successor_id) fail('A work item cannot depend on itself.', 400);

  const data0 = await fetchData(user);
  const itemToProject = new Map(data0.workItems.map((w) => [w.id, data0.phases.find((p) => p.id === w.phase_id)?.project_id]));
  const predProject = itemToProject.get(predecessor_id);
  const succProject = itemToProject.get(successor_id);
  if (!predProject || !succProject) fail('Projektet hittades inte.', 404);
  if (!hasCapability(user.role, 'dependency.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  const predProj = await getOne('projects', predProject);
  const succProj = await getOne('projects', succProject);
  if (predProj) assertProjectScope(user, predProj, predProject);
  if (succProj) assertProjectScope(user, succProj, succProject);

  const allDeps = await getAll('dependencies');
  if (hasCircularDependency(allDeps, predecessor_id, successor_id)) {
    fail('Circular dependency detected! This link would create a loop in the project schedule.', 400);
  }
  const id = `dep-${predecessor_id}-${successor_id}`;
  await setDoc(doc(firestore, 'dependencies', id), { id, predecessor_id, successor_id, type: type || 'FS' }, { merge: true });
  await touchProject(predProject);
  if (succProject !== predProject) await touchProject(succProject);
  await audit('DEPENDENCY', id, 'CREATE', `Created dependency: ${predecessor_id} -> ${successor_id}`, predProject);
  return getOne('dependencies', id);
}

async function deleteDependency(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const dep = await getOne('dependencies', id);
  if (!dep) fail('Beroendet hittades inte.', 404);
  if (!hasCapability(user.role, 'dependency.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  const data0 = await fetchData(user);
  const itemToProject = new Map(data0.workItems.map((w) => [w.id, data0.phases.find((p) => p.id === w.phase_id)?.project_id]));
  const predProject = itemToProject.get(dep.predecessor_id);
  const succProject = itemToProject.get(dep.successor_id);
  if (predProject) {
    const predProj = await getOne('projects', predProject);
    if (predProj) assertProjectScope(user, predProj, predProject);
  }
  if (succProject) {
    const succProj = await getOne('projects', succProject);
    if (succProj) assertProjectScope(user, succProj, succProject);
  }
  await deleteDoc(doc(firestore, 'dependencies', id));
  if (predProject) await touchProject(predProject);
  if (succProject && succProject !== predProject) await touchProject(succProject);
  await audit('DEPENDENCY', id, 'DELETE', `Deleted dependency ${id}`, predProject || succProject);
  return { success: true, deletedId: id };
}

// ---------- assignments ----------
async function getAssignments() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const data = await fetchData(user);
  const visible = visibleProjectIds(user, data.projects);
  const visibleSet = visible === null ? null : new Set(visible);
  const phaseToProject = new Map(data.phases.map((p) => [p.id, p.project_id]));
  const itemToProject = new Map(data.workItems.map((w) => [w.id, phaseToProject.get(w.phase_id)]));
  const rows = data.assignments
    .filter((a) => itemToProject.get(a.work_item_id) !== undefined && (visibleSet === null || visibleSet.has(itemToProject.get(a.work_item_id))))
    .map((a) => ({
      ...a,
      person_name: data.people.find((p) => p.id === a.person_id)?.name || null,
      team_name: data.teams.find((t) => t.id === a.team_id)?.name || null,
      work_item_name: data.workItems.find((w) => w.id === a.work_item_id)?.name || null
    }));
  return rows;
}

async function createAssignment(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const { work_item_id, person_id, team_id, allocated_hours, allocation_pct, role_in_task } = data || {};
  if (!work_item_id) fail('work_item_id is required.', 400);
  const data0 = await fetchData(user);
  const item = data0.workItems.find((w) => w.id === work_item_id);
  if (!item) fail('Aktiviteten hittades inte.', 404);
  const phase = data0.phases.find((p) => p.id === item.phase_id);
  const project = phase ? await getOne('projects', phase.project_id) : null;
  if (!hasCapability(user.role, 'assignment.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);
  const id = `asgn-${Date.now()}`;
  const assignment = {
    id, work_item_id, person_id: person_id || null, team_id: team_id || null,
    allocated_hours: allocated_hours || 40, allocation_pct: allocation_pct || 100,
    role_in_task: role_in_task || 'Contributor'
  };
  await setDoc(doc(firestore, 'assignments', id), assignment);
  await touchProject(project?.id);
  await audit('ASSIGNMENT', id, 'CREATE', `Assigned person ${person_id} to task ${work_item_id}`, project?.id);
  return assignment;
}

async function deleteAssignment(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const assignment = await getOne('assignments', id);
  if (!assignment) fail('Tilldelningen hittades inte.', 404);
  const data0 = await fetchData(user);
  const item = data0.workItems.find((w) => w.id === assignment.work_item_id);
  const phase = item ? data0.phases.find((p) => p.id === item.phase_id) : null;
  const project = phase ? await getOne('projects', phase.project_id) : null;
  if (!hasCapability(user.role, 'assignment.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);
  await deleteDoc(doc(firestore, 'assignments', id));
  await touchProject(project?.id);
  await audit('ASSIGNMENT', id, 'DELETE', `Deleted assignment ${id}`, project?.id);
  return { success: true, deletedId: id };
}

// ---------- history ----------
async function getHistory() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'management.view')) fail('Din roll tillåter inte att visa ändringshistorik.', 403);
  const data = await fetchData(user);
  const visible = visibleProjectIds(user, data.projects);
  const visibleSet = visible === null ? null : new Set(visible);
  const phaseIdsOfVisible = new Set(data.phases.filter((p) => visibleSet === null || visibleSet.has(p.project_id)).map((p) => p.id));
  const itemIdsOfVisible = new Set(data.workItems.filter((w) => phaseIdsOfVisible.has(w.phase_id)).map((w) => w.id));
  const riskIdsOfVisible = new Set((await getAll('risks')).filter((r) => visibleSet === null || visibleSet.has(r.project_id)).map((r) => r.id));
  const issueIdsOfVisible = new Set((await getAll('issues')).filter((i) => visibleSet === null || visibleSet.has(i.project_id)).map((i) => i.id));
  const decisionIdsOfVisible = new Set((await getAll('decisions')).filter((d) => visibleSet === null || visibleSet.has(d.project_id)).map((d) => d.id));
  const assignmentIdsOfVisible = new Set(data.assignments.filter((a) => itemIdsOfVisible.has(a.work_item_id)).map((a) => a.id));
  const dependencyIdsOfVisible = new Set(data.dependencies.filter((d) => itemIdsOfVisible.has(d.predecessor_id) || itemIdsOfVisible.has(d.successor_id)).map((d) => d.id));
  const shareIdsOfVisible = new Set((await getAll('shareTokens')).filter((s) => visibleSet === null || visibleSet.has(s.project_id)).map((s) => s.id));

  const all = await getAll('change_history');
  const filtered = all.filter((row) => {
    const type = row.entity_type;
    if (visibleSet === null) return true;
    switch (type) {
      case 'PROJECT': return visibleSet.has(row.entity_id);
      case 'PHASE': return phaseIdsOfVisible.has(row.entity_id);
      case 'WORK_ITEM': return itemIdsOfVisible.has(row.entity_id);
      case 'RISK': return riskIdsOfVisible.has(row.entity_id);
      case 'ISSUE': return issueIdsOfVisible.has(row.entity_id);
      case 'DECISION': return decisionIdsOfVisible.has(row.entity_id);
      case 'ASSIGNMENT': return assignmentIdsOfVisible.has(row.entity_id);
      case 'DEPENDENCY': return dependencyIdsOfVisible.has(row.entity_id);
      case 'SHARE': return visibleSet.has(row.entity_id) || shareIdsOfVisible.has(row.entity_id);
      default: return false;
    }
  });

  return filtered
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 200);
}

// ---------- decisions ----------
async function getDecisions(projectId) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'management.view')) fail('Din roll har inte tillgång till management-data.', 403);
  const data = await fetchData(user);
  const visible = visibleProjectIds(user, data.projects);
  const visibleSet = visible === null ? null : new Set(visible);
  let decisions = await getAll('decisions');
  if (visibleSet) decisions = decisions.filter((d) => visibleSet.has(d.project_id));
  decisions = decisions.map((d) => {
    const project = data.projects.find((p) => p.id === d.project_id);
    const person = data.people.find((p) => p.id === d.person_id);
    return {
      ...d,
      project_name: project?.name || null,
      project_code: project?.code || null,
      person_name: person?.name || null,
      person_avatar: person?.avatar_initials || null
    };
  });
  if (projectId) decisions = decisions.filter((d) => d.project_id === projectId);
  return decisions.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

async function createDecision(data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const { title, project_id, date, person_id, decision_summary, impact_status } = data || {};
  if (!title || !date) fail('Title and date are required.', 400);
  if (!hasCapability(user.role, 'decision.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project_id) {
    const project = await getOne('projects', project_id);
    if (project) assertProjectScope(user, project, project_id);
  }
  const id = `dec-${Date.now()}`;
  await setDoc(doc(firestore, 'decisions', id), {
    id, title, project_id: project_id || null, date, person_id: person_id || null,
    decision_summary: decision_summary || '', impact_status: impact_status || 'NEUTRAL',
    created_at: new Date().toISOString()
  });
  await audit('DECISION', id, 'CREATE', title, project_id || null);
  return { id, message: 'Decision created.' };
}

async function updateDecision(id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('decisions', id);
  if (!existing) fail('Beslutet hittades inte.', 404);
  if (!hasCapability(user.role, 'decision.update')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (existing.project_id) {
    const project = await getOne('projects', existing.project_id);
    if (project) assertProjectScope(user, project, project.id);
  }
  const { title, project_id, date, person_id, decision_summary, impact_status } = data || {};
  const project_id_ = project_id ?? existing.project_id ?? null;
  await setDoc(doc(firestore, 'decisions', id), {
    title: title ?? existing.title,
    project_id: project_id === undefined ? existing.project_id : project_id_,
    date: date ?? existing.date,
    person_id: person_id ?? existing.person_id ?? null,
    decision_summary: decision_summary ?? existing.decision_summary ?? '',
    impact_status: impact_status ?? existing.impact_status ?? 'NEUTRAL'
  }, { merge: true });
  await audit('DECISION', id, 'UPDATE', title || existing.title, project_id_);
  return { message: 'Decision updated.' };
}

async function deleteDecision(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('decisions', id);
  if (!existing) fail('Beslutet hittades inte.', 404);
  if (!hasCapability(user.role, 'decision.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (existing.project_id) {
    const project = await getOne('projects', existing.project_id);
    if (project) assertProjectScope(user, project, project.id);
  }
  await deleteDoc(doc(firestore, 'decisions', id));
  await audit('DECISION', id, 'DELETE', '', existing.project_id);
  return { message: 'Decision deleted.' };
}

// ---------- risks / issues ----------
async function getRisks(projectId) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const project = await getOne('projects', projectId);
  if (!project) fail('Projektet hittades inte.', 404);
  const data = await fetchData(user);
  const visible = visibleProjectIds(user, data.projects);
  if (visible !== null && !visible.includes(projectId)) fail('Projektet hittades inte.', 404);
  const risks = (await getAll('risks')).filter((r) => r.project_id === projectId);
  return risks
    .map((r) => ({ ...r, owner_name: data.people.find((p) => p.id === r.owner_id)?.name || null }))
    .sort((a, b) => {
      const statusA = a.status === 'OPEN' ? 0 : 1;
      const statusB = b.status === 'OPEN' ? 0 : 1;
      if (statusA !== statusB) return statusA - statusB;
      const impactOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      const ia = impactOrder[a.impact] ?? 2;
      const ib = impactOrder[b.impact] ?? 2;
      return ia - ib;
    });
}

async function createRisk(projectId, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const project = await getOne('projects', projectId);
  if (!project) fail('Projektet hittades inte.', 404);
  if (!hasCapability(user.role, 'risk.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  assertProjectScope(user, project, projectId);
  const { title, description, likelihood, impact, owner_id } = data || {};
  if (!title) fail('Titel är obligatorisk.', 400);
  const validLevels = ['HIGH', 'MEDIUM', 'LOW'];
  const id = `risk-${Date.now()}`;
  const risk = {
    id, project_id: projectId, title, description: description || '',
    likelihood: validLevels.includes(likelihood) ? likelihood : 'MEDIUM',
    impact: validLevels.includes(impact) ? impact : 'MEDIUM',
    status: 'OPEN', owner_id: owner_id || null, created_at: new Date().toISOString()
  };
  await setDoc(doc(firestore, 'risks', id), risk);
  await touchProject(projectId);
  await audit('RISK', id, 'CREATE', title, projectId);
  return risk;
}

async function updateRisk(id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('risks', id);
  if (!existing) fail('Risken hittades inte.', 404);
  const project = await getOne('projects', existing.project_id);
  if (!hasCapability(user.role, 'risk.update')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);
  const { title, description, likelihood, impact, status, owner_id } = data || {};
  const validLevels = ['HIGH', 'MEDIUM', 'LOW'];
  const updates = {};
  if (title !== undefined) updates.title = title;
  if (description !== undefined) updates.description = description;
  if (likelihood !== undefined && validLevels.includes(likelihood)) updates.likelihood = likelihood;
  if (impact !== undefined && validLevels.includes(impact)) updates.impact = impact;
  if (status !== undefined && ['OPEN', 'CLOSED'].includes(status)) updates.status = status;
  if (owner_id !== undefined) updates.owner_id = owner_id;
  await setDoc(doc(firestore, 'risks', id), updates, { merge: true });
  await touchProject(existing.project_id);
  await audit('RISK', id, 'UPDATE', title || existing.title, existing.project_id);
  return getOne('risks', id);
}

async function deleteRisk(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('risks', id);
  if (!existing) fail('Risken hittades inte.', 404);
  const project = await getOne('projects', existing.project_id);
  if (!hasCapability(user.role, 'risk.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);
  await deleteDoc(doc(firestore, 'risks', id));
  await touchProject(existing.project_id);
  await audit('RISK', id, 'DELETE', '', existing.project_id);
  return { success: true, deletedId: id };
}

async function getIssues(projectId) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const project = await getOne('projects', projectId);
  if (!project) fail('Projektet hittades inte.', 404);
  const data = await fetchData(user);
  const visible = visibleProjectIds(user, data.projects);
  if (visible !== null && !visible.includes(projectId)) fail('Projektet hittades inte.', 404);
  const issues = (await getAll('issues')).filter((i) => i.project_id === projectId);
  return issues
    .map((i) => ({ ...i, owner_name: data.people.find((p) => p.id === i.owner_id)?.name || null }))
    .sort((a, b) => {
      const statusA = a.status === 'OPEN' ? 0 : 1;
      const statusB = b.status === 'OPEN' ? 0 : 1;
      if (statusA !== statusB) return statusA - statusB;
      const sevOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      return (sevOrder[a.severity] ?? 2) - (sevOrder[b.severity] ?? 2);
    });
}

async function createIssue(projectId, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const project = await getOne('projects', projectId);
  if (!project) fail('Projektet hittades inte.', 404);
  if (!hasCapability(user.role, 'issue.create')) fail('Din roll tillåter inte denna åtgärd.', 403);
  assertProjectScope(user, project, projectId);
  const { title, description, severity, owner_id } = data || {};
  if (!title) fail('Titel är obligatorisk.', 400);
  const id = `issue-${Date.now()}`;
  const issue = {
    id, project_id: projectId, title, description: description || '',
    severity: ['HIGH', 'MEDIUM', 'LOW'].includes(severity) ? severity : 'MEDIUM',
    status: 'OPEN', owner_id: owner_id || null, resolved_at: null, created_at: new Date().toISOString()
  };
  await setDoc(doc(firestore, 'issues', id), issue);
  await touchProject(projectId);
  await audit('ISSUE', id, 'CREATE', title, projectId);
  return issue;
}

async function updateIssue(id, data) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('issues', id);
  if (!existing) fail('Issuen hittades inte.', 404);
  const project = await getOne('projects', existing.project_id);
  if (!hasCapability(user.role, 'issue.update')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);
  const { title, description, severity, status, owner_id } = data || {};
  const newStatus = status && ['OPEN', 'CLOSED'].includes(status) ? status : existing.status;
  const resolvedAt = newStatus === 'CLOSED'
    ? (existing.resolved_at || new Date().toISOString())
    : null;
  const updates = {};
  if (title !== undefined) updates.title = title;
  if (description !== undefined) updates.description = description;
  if (severity !== undefined && ['HIGH', 'MEDIUM', 'LOW'].includes(severity)) updates.severity = severity;
  updates.status = newStatus;
  if (owner_id !== undefined) updates.owner_id = owner_id;
  updates.resolved_at = resolvedAt;
  await setDoc(doc(firestore, 'issues', id), updates, { merge: true });
  await touchProject(existing.project_id);
  await audit('ISSUE', id, 'UPDATE', title || existing.title, existing.project_id);
  return getOne('issues', id);
}

async function deleteIssue(id) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  const existing = await getOne('issues', id);
  if (!existing) fail('Issuen hittades inte.', 404);
  const project = await getOne('projects', existing.project_id);
  if (!hasCapability(user.role, 'issue.delete')) fail('Din roll tillåter inte denna åtgärd.', 403);
  if (project) assertProjectScope(user, project, project.id);
  await deleteDoc(doc(firestore, 'issues', id));
  await touchProject(existing.project_id);
  await audit('ISSUE', id, 'DELETE', '', existing.project_id);
  return { success: true, deletedId: id };
}

// ---------- share ----------
// The share link is a FROZEN, budget-stripped snapshot of the project as it was
// at creation time. The only public read in the app is shareTokens/{token} —
// the bundle is stored in that one document. Data stays budget-free and
// unreadable by anonymous visitors.
async function buildShareBundle(project, projectId, data) {
  const phases = data.phases.filter((p) => p.project_id === projectId).sort((a, b) => a.sort_order - b.sort_order);
  const items = data.workItems.filter((i) => phases.some((p) => p.id === i.phase_id)).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  const assignments = data.assignments.filter((a) => items.some((i) => i.id === a.work_item_id));
  const assignmentsByItem = {};
  assignments.forEach((a) => {
    const person = data.people.find((p) => p.id === a.person_id);
    const team = data.teams.find((t) => t.id === a.team_id);
    const enriched = { ...a, person_name: person?.name || null, team_name: team?.name || null };
    if (!assignmentsByItem[a.work_item_id]) assignmentsByItem[a.work_item_id] = [];
    assignmentsByItem[a.work_item_id].push(enriched);
  });
  const workItems = items.map((i) => {
    const sharedItem = { ...i, assignments: assignmentsByItem[i.id] || [], primaryAssignee: (assignmentsByItem[i.id] || [])[0]?.person_name || 'Otilldelad' };
    delete sharedItem.budget;
    return sharedItem;
  });
  const dependencies = data.dependencies.filter((d) => {
    const pred = items.find((i) => i.id === d.predecessor_id);
    const succ = items.find((i) => i.id === d.successor_id);
    return pred || succ;
  }).map((d) => ({
    ...d,
    predecessor_name: items.find((i) => i.id === d.predecessor_id)?.name || null,
    successor_name: items.find((i) => i.id === d.successor_id)?.name || null
  }));

  const hierarchy = {
    domains: data.domains,
    tribes: data.tribes,
    teams: data.teams,
    people: data.people.map((p) => ({ id: p.id, team_id: p.team_id, name: p.name, role: p.role, avatar_initials: p.avatar_initials }))
  };

  const risks = (await getAll('risks')).filter((r) => r.project_id === projectId)
    .map((r) => ({ ...r, owner_name: data.people.find((p) => p.id === r.owner_id)?.name || null }));
  const issues = (await getAll('issues')).filter((i) => i.project_id === projectId)
    .map((i) => ({ ...i, owner_name: data.people.find((p) => p.id === i.owner_id)?.name || null }));
  const decisions = (await getAll('decisions')).filter((d) => d.project_id === projectId)
    .map((d) => ({ ...d, person_name: data.people.find((p) => p.id === d.person_id)?.name || null }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const owner = data.people.find((p) => p.id === project.owner_id);
  const sharedProject = enrichProject(project, data.phases, data.workItems);
  sharedProject.owner_name = owner?.name || null;
  delete sharedProject.budget;
  delete sharedProject.totalBudget;

  return { project: sharedProject, phases, workItems, dependencies, hierarchy, risks, issues, decisions };
}

async function createShare(projectId) {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'share.manage')) fail('Din roll tillåter inte denna åtgärd.', 403);
  const project = await getOne('projects', projectId);
  if (!project) fail('Projektet hittades inte.', 404);
  assertProjectScope(user, project, projectId);

  const data = await fetchData(user);
  const bundle = await buildShareBundle(project, projectId, data);

  const token = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  await setDoc(doc(firestore, 'shareTokens', token), {
    token, project_id: projectId, created_at: new Date().toISOString(), created_by: user.id, bundle
  });
  await audit('SHARE', token, 'CREATE', `Share-länk skapad för projekt ${projectId}`, projectId);
  return { token, url: `#/share/${token}` };
}

async function getShare(token) {
  // Public read of the frozen bundle stored at createShare time — no auth,
  // and no access to the live project/collection data. Budgets are stripped
  // by the bundle itself, never by this read.
  const snap = await getDoc(doc(firestore, 'shareTokens', token));
  if (!snap.exists()) fail('Dela-länken är ogiltig eller har tagits bort.', 404);
  const bundle = snap.data().bundle;
  if (!bundle || !bundle.project) fail('Delningen har inte längre någon data.', 404);
  return bundle;
}

// ---------- .ics (client-side) ----------
async function downloadMilestonesIcs(projectId) {
  const user = auth.getCurrentUser();
  const project = await getOne('projects', projectId);
  if (!project) fail('Projektet hittades inte.', 404);
  const data = await fetchData(user);
  const phases = data.phases.filter((p) => p.project_id === projectId);
  const phaseIds = new Set(phases.map((p) => p.id));
  const items = data.workItems.filter((i) => phaseIds.has(i.phase_id) && i.is_milestone)
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  downloadIcs(project, items);
  return { success: true };
}

// ---------- demo reset (client-side reseed) ----------
async function resetDemoData() {
  const user = auth.getCurrentUser();
  if (!user) fail('Logga in för att fortsätta.', 401);
  if (!hasCapability(user.role, 'demo.reset')) fail('Din roll tillåter inte denna åtgärd.', 403);
  await reseedDemoData(user);
  return { success: true, message: 'Full demo återställd i Firebase.' };
}

async function wipeCollection(name) {
  const snap = await getDocs(col(name));
  for (let i = 0; i < snap.docs.length; i += 450) {
    const batch = writeBatch(firestore);
    snap.docs.slice(i, i + 450).forEach((d) => batch.delete(doc(firestore, name, d.id)));
    await batch.commit();
  }
}

async function reseedDemoData(currentUser) {
  // Load current users to map roles → uids (the seed data references accounts by role).
  const users = await getAll('users');
  const uidByRole = new Map(users.map((u) => [u.role, u.id]));

  const seed = demoSeed(); // current-year relative dates
  const roleUid = (role) => uidByRole.get(role) || null;

  const projects = seed.projects.map((p) => {
    const { owner_account_role, ...rest } = p;
    return {
      ...rest,
      owner_account_id: roleUid(owner_account_role) || currentUser?.id || null
    };
  });

  // Wipe data collections (auth users are preserved — only data is re-seeded).
  const collectionsToWipe = [
    'domains', 'tribes', 'teams', 'people', 'projects', 'phases', 'workItems',
    'assignments', 'dependencies', 'capacityRecords', 'decisions', 'risks',
    'issues', 'change_history', 'shareTokens'
  ];
  for (const name of collectionsToWipe) {
    await wipeCollection(name);
  }

  // Re-insert from the shared demo dataset.
  const docsToWrite = [
    ['domains', seed.domains], ['tribes', seed.tribes], ['teams', seed.teams], ['people', seed.people],
    ['projects', projects], ['phases', seed.phases], ['workItems', seed.workItems],
    ['assignments', seed.assignments], ['dependencies', seed.dependencies],
    ['risks', seed.risks], ['issues', seed.issues], ['decisions', seed.decisions],
    ['capacityRecords', seed.capacityRecords]
  ];
  const flat = docsToWrite.flatMap(([name, docs]) => docs.map((d) => ({ name, d })));
  for (let i = 0; i < flat.length; i += 500) {
    const batch = writeBatch(firestore);
    flat.slice(i, i + 500).forEach(({ name, d }) => batch.set(doc(firestore, name, d.id), d));
    await batch.commit();
  }

  // project memberships (roles → uids on the users docs)
  const membershipsByUser = new Map();
  seed.projectMembers.forEach(([projectId, role]) => {
    const uid = roleUid(role);
    if (!uid) return;
    if (!membershipsByUser.has(uid)) membershipsByUser.set(uid, []);
    membershipsByUser.get(uid).push(projectId);
  });
  const membershipBatch = writeBatch(firestore);
  for (const [uid, projectIds] of membershipsByUser) {
    const user = await getOne('users', uid);
    const merged = [...new Set([...(user?.projectIds || []), ...projectIds])];
    membershipBatch.set(doc(firestore, 'users', uid), { projectIds: merged }, { merge: true });
  }
  await membershipBatch.commit();

  await audit('SYSTEM', 'ALL', 'RESET', 'Demodata återställd till ursprungligt läge.', null);
  return true;
}

// ---------- public API object (same surface as the old Express wrapper) ----------
export const api = {
  session,
  login,
  setup,
  logout,
  switchRole,
  getPreferences,
  savePreferences,
  getFx,
  getUsers,
  getProjectOptions,
  createUser,
  updateUserRole,
  setUserProjects,
  updateSchedule,
  getHierarchy,
  createDomain,
  updateDomain,
  deleteDomain,
  createTribe,
  updateTribe,
  deleteTribe,
  createTeam,
  updateTeam,
  deleteTeam,
  createPerson,
  updatePerson,
  deletePerson,
  getProjects,
  createProject,
  updateProject,
  deleteProject,
  createPhase,
  updatePhase,
  deletePhase,
  createWorkItem,
  updateWorkItem,
  deleteWorkItem,
  getCapacityMatrix,
  updateCapacityRecord,
  getDependencies,
  createDependency,
  deleteDependency,
  getAssignments,
  createAssignment,
  deleteAssignment,
  getHistory,
  getDecisions,
  createDecision,
  updateDecision,
  deleteDecision,
  getRisks,
  createRisk,
  updateRisk,
  deleteRisk,
  getIssues,
  createIssue,
  updateIssue,
  deleteIssue,
  createShare,
  getShare,

  downloadMilestonesIcs,
  resetDemoData
};
