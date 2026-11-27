// App store — vanilla-JS replacement for src/context/AppContext.jsx.
// One central <html>-level state object; components subscribe and re-render.
import { api } from '../services/api.js';
import { shade } from '../utils/colors.js';
import { formatMoney as formatMoneyUtil, formatMoneyCompact as formatMoneyCompactUtil } from '../utils/formatters.js';
import { hasCapability } from '../utils/roles.js';

const state = {
  user: null,
  authReady: false,
  setupRequired: false,
  preferences: {},
  preferencesReady: false,
  planProjectId: null,
  selectedProjectId: null,
  currentView: 'dashboard',
  projectsData: { projects: [], flatPhases: [], flatWorkItems: [], dependencies: [] },
  hierarchyData: { tree: [], domains: [], tribes: [], teams: [], people: [] },
  capacityData: null,
  decisions: [],
  auditHistory: [],
  loading: true,
  error: null,
  toasts: [],
  fx: { base: 'USD', rates: { USD: 1 } }
};

const listeners = new Set();
let preferenceQueue = Promise.resolve();

function commit(next) {
  Object.assign(state, next);
  applyAccent();
  listeners.forEach((fn) => fn());
}

export function getState() { return state; }

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function applyAccent() {
  const root = document.documentElement;
  const accent = state.preferences.accent;
  if (accent) {
    root.style.setProperty('--user-accent', accent);
    root.style.setProperty('--user-accent-hover', shade(accent, 0.18));
    root.style.setProperty('--user-accent-light', shade(accent, 0.9));
    root.style.setProperty('--user-accent-pop', shade(accent, 0.5));
    root.style.setProperty('--user-accent-today', accent);
  } else {
    ['--user-accent', '--user-accent-hover', '--user-accent-light', '--user-accent-pop', '--user-accent-today']
      .forEach((v) => root.style.removeProperty(v));
  }
}

// Brand/util derived getters — mirror the values the old useApp() exposed.
export function getDerived() {
  const role = state.user?.role;
  const canManageAccounts = hasCapability(role, 'accounts.manage');
  return {
    role,
    canManageAccounts,
    canManageProjects: hasCapability(role, 'project.create'),
    canEditActivities: hasCapability(role, 'workitem.update'),
    canManageAssignments: hasCapability(role, 'assignment.create'),
    canManageRisks: hasCapability(role, 'risk.create'),
    canManageDecisions: hasCapability(role, 'decision.create'),
    canManageResources: hasCapability(role, 'hierarchy.manage'),
    canSeeManagement: hasCapability(role, 'management.view'),
    canSeeResources: hasCapability(role, 'capacity.view') || hasCapability(role, 'hierarchy.manage'),
    canSeeFinanceSummary: hasCapability(role, 'finance.summary') || hasCapability(role, 'finance.view'),
    canSeeFinanceDetails: hasCapability(role, 'finance.view'),
    canResetDemo: hasCapability(role, 'demo.reset')
  };
}

export function currency() { return state.preferences.currency || 'USD'; }

export function formatMoney(amountUsd) {
  return formatMoneyUtil(amountUsd, currency(), state.fx.rates);
}

export function formatMoneyCompact(amountUsd) {
  return formatMoneyCompactUtil(amountUsd, currency(), state.fx.rates);
}

// Actions -------------------------------------------------------------------

export function setCurrentView(view) { commit({ currentView: view }); }

export function setSelectedProjectId(id) { commit({ selectedProjectId: id }); }

export function setPlanProjectId(id) { commit({ planProjectId: id }); }

export async function loadSession() {
  const session = await api.session();
  commit({
    user: session.user,
    setupRequired: session.setupRequired,
    preferencesReady: false,
    preferences: {}
  });
  const preferences = session.user ? await api.getPreferences() : {};
  commit({ preferences, preferencesReady: true, authReady: true });
}

export function addToast(message, type = 'info') {
  const id = Date.now() + Math.random();
  const toasts = [...state.toasts, { id, message, type }];
  commit({ toasts });
  setTimeout(() => {
    commit({ toasts: state.toasts.filter((t) => t.id !== id) });
  }, 4000);
}

export function savePreferencesPatch(patch) {
  const next = { ...state.preferences, ...patch };
  commit({ preferences: next });
  const pending = preferenceQueue.catch(() => {}).then(() => api.savePreferences(next));
  preferenceQueue = pending;
  return pending;
}

export function saveGanttPreferences(gantt) { return savePreferencesPatch({ gantt }); }
export function saveAccent(accent) { return savePreferencesPatch({ accent }); }
export function saveCurrency(currency) { return savePreferencesPatch({ currency }); }

export async function refreshProjects() {
  commit({ projectsData: await api.getProjects() });
}

export async function refreshAll() {
  const { canSeeResources, canSeeManagement } = getDerived();
  commit({ loading: true, error: null });
  try {
    const [projRes, hierRes, capRes, histRes, decRes, fxRes] = await Promise.all([
      api.getProjects(),
      canSeeResources ? api.getHierarchy() : Promise.resolve({ tree: [], domains: [], tribes: [], teams: [], people: [] }),
      canSeeResources ? api.getCapacityMatrix() : Promise.resolve(null),
      canSeeManagement ? api.getHistory() : Promise.resolve(null),
      canSeeManagement ? api.getDecisions() : Promise.resolve(null),
      api.getFx()
    ]);
    commit({
      projectsData: projRes,
      hierarchyData: hierRes,
      capacityData: capRes,
      auditHistory: histRes,
      decisions: decRes,
      fx: fxRes,
      loading: false
    });
  } catch (err) {
    if (err.status === 401) commit({ user: null, preferencesReady: false });
    console.error('Failed to load application data:', err);
    commit({ error: err.message, loading: false });
    addToast(`Kunde inte hämta data: ${err.message}`, 'error');
  }
}

export async function resetDemo() {
  try {
    commit({ loading: true });
    await api.resetDemoData();
    addToast('Demodatan är återställd.', 'success');
    await refreshAll();
  } catch (err) {
    addToast(`Kunde inte återställa demodata: ${err.message}`, 'error');
    commit({ loading: false });
  }
}
