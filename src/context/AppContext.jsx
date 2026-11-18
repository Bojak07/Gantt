import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../services/api.js';
import { shade } from '../utils/colors.js';
import { formatMoney as formatMoneyUtil, formatMoneyCompact as formatMoneyCompactUtil } from '../utils/formatters.js';
import { hasCapability } from '../../shared/roles.js';

const AppContext = createContext();

export function AppProvider({ children }) {
  const [currentView, setCurrentView] = useState('dashboard');
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [preferences, setPreferences] = useState({});
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [planProjectId, setPlanProjectId] = useState(null);
  const preferenceQueue = useRef(Promise.resolve());
  const currentPreferences = useRef(preferences);
  currentPreferences.current = preferences;

  const savePreferencesPatch = useCallback((patch) => {
    const next = { ...currentPreferences.current, ...patch };
    currentPreferences.current = next;
    setPreferences(next);
    const pending = preferenceQueue.current.catch(() => {}).then(() => api.savePreferences(next));
    preferenceQueue.current = pending;
    return pending;
  }, []);

  const saveGanttPreferences = useCallback((gantt) => savePreferencesPatch({ gantt }), [savePreferencesPatch]);
  const saveAccent = useCallback((accent) => savePreferencesPatch({ accent }), [savePreferencesPatch]);
  const saveCurrency = useCallback((currency) => savePreferencesPatch({ currency }), [savePreferencesPatch]);

  // Valuta + fast växelkurs (basvaluta USD). Belopp i DB:en är alltid USD.
  const currency = preferences.currency || 'USD';
  const [fx, setFx] = useState({ base: 'USD', rates: { USD: 1 } });
  const formatMoney = useCallback((amountUsd) => formatMoneyUtil(amountUsd, currency, fx.rates), [currency, fx]);
  const formatMoneyCompact = useCallback((amountUsd) => formatMoneyCompactUtil(amountUsd, currency, fx.rates), [currency, fx]);

  const loadSession = useCallback(async () => {
    const session = await api.session();
    setUser(session.user);
    setSetupRequired(session.setupRequired);
    setPreferencesReady(false);
    setPreferences(session.user ? await api.getPreferences() : {});
    setPreferencesReady(true);
    setAuthReady(true);
  }, []);

  const refreshProjects = useCallback(async () => {
    setProjectsData(await api.getProjects());
  }, []);
  const [selectedProjectId, setSelectedProjectId] = useState(null); // valt projekt (per-projektvyer)
  const [projectsData, setProjectsData] = useState({ projects: [], flatPhases: [], flatWorkItems: [], dependencies: [] });
  const [hierarchyData, setHierarchyData] = useState({ tree: [], domains: [], tribes: [], teams: [], people: [] });
  const [capacityData, setCapacityData] = useState(null);
  const [decisions, setDecisions] = useState([]);
  const [auditHistory, setAuditHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const role = user?.role;
  const canManageAccounts = hasCapability(role, 'accounts.manage');
  const canManageProjects = hasCapability(role, 'project.create');
  const canEditActivities = hasCapability(role, 'workitem.update');
  const canManageAssignments = hasCapability(role, 'assignment.create');
  const canManageRisks = hasCapability(role, 'risk.create');
  const canManageDecisions = hasCapability(role, 'decision.create');
  const canManageResources = hasCapability(role, 'hierarchy.manage');
  const canSeeManagement = hasCapability(role, 'management.view');
  const canSeeResources = hasCapability(role, 'capacity.view') || hasCapability(role, 'hierarchy.manage');
  const canSeeFinanceSummary = hasCapability(role, 'finance.summary') || hasCapability(role, 'finance.view');
  const canSeeFinanceDetails = hasCapability(role, 'finance.view');
  const canResetDemo = hasCapability(role, 'demo.reset');

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, hierRes, capRes, histRes, decRes, fxRes] = await Promise.all([
        api.getProjects(),
        canSeeResources ? api.getHierarchy() : Promise.resolve({ tree: [], domains: [], tribes: [], teams: [], people: [] }),
        canSeeResources ? api.getCapacityMatrix() : Promise.resolve(null),
        canSeeManagement ? api.getHistory() : Promise.resolve(null),
        canSeeManagement ? api.getDecisions() : Promise.resolve(null),
        api.getFx()
      ]);

      setProjectsData(projRes);
      setHierarchyData(hierRes);
      setCapacityData(capRes);
      setAuditHistory(histRes);
      setDecisions(decRes);
      setFx(fxRes);
    } catch (err) {
      if (err.status === 401) { setUser(null); setPreferencesReady(false); }
      console.error('Failed to load application data:', err);
      setError(err.message);
      addToast(`Kunde inte hämta data: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, canSeeResources, canSeeManagement]);

  const resetDemo = useCallback(async () => {
    try {
      setLoading(true);
      await api.resetDemoData();
      addToast('Demodatan är återställd.', 'success');
      await refreshAll();
    } catch (err) {
      addToast(`Kunde inte återställa demodata: ${err.message}`, 'error');
      setLoading(false);
    }
  }, [addToast, refreshAll]);

  useEffect(() => {
    if (window.location.pathname.startsWith('/share/')) return;
    loadSession().catch(err => { setError(err.message); setAuthReady(true); });
  }, [loadSession]);
  useEffect(() => { if (user) refreshAll(); }, [user, refreshAll]);

  // Användarvald accentfärg → CSS-variabler på <html> (fallback = standardutseendet)
  useEffect(() => {
    const root = document.documentElement;
    const accent = preferences.accent;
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
  }, [preferences.accent]);

  return (
    <AppContext.Provider
      value={{
        user, authReady, setupRequired, loadSession, preferences, saveGanttPreferences, saveAccent,
        preferencesReady,
        currency, saveCurrency, fx, formatMoney, formatMoneyCompact,
        canManageAccounts, canManageProjects, canEditActivities, canManageAssignments,
        canManageRisks, canManageDecisions, canManageResources,
        canSeeManagement, canSeeResources, canSeeFinanceSummary, canSeeFinanceDetails,
        canResetDemo, refreshProjects,
        planProjectId, setPlanProjectId,
        currentView,
        setCurrentView,
        selectedProjectId,
        setSelectedProjectId,
        projectsData,
        hierarchyData,
        capacityData,
        decisions,
        auditHistory,
        loading,
        error,
        toasts,
        addToast,
        refreshAll,
        resetDemo
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
