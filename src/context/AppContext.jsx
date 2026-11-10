import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../services/api.js';

const AppContext = createContext();

export function AppProvider({ children }) {
  const [currentView, setCurrentView] = useState('portfolio');
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [preferences, setPreferences] = useState({});
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [planProjectId, setPlanProjectId] = useState(null);
  const preferenceQueue = useRef(Promise.resolve());
  const currentPreferences = useRef(preferences);
  currentPreferences.current = preferences;

  const saveGanttPreferences = useCallback((gantt) => {
    const next = { ...currentPreferences.current, gantt };
    currentPreferences.current = next;
    setPreferences(next);
    const pending = preferenceQueue.current.catch(() => {}).then(() => api.savePreferences(next));
    preferenceQueue.current = pending;
    return pending;
  }, []);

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

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, hierRes, capRes, histRes, decRes] = await Promise.all([
        api.getProjects(),
        api.getHierarchy(),
        api.getCapacityMatrix(),
        api.getHistory(),
        api.getDecisions()
      ]);

      setProjectsData(projRes);
      setHierarchyData(hierRes);
      setCapacityData(capRes);
      setAuditHistory(histRes);
      setDecisions(decRes);
    } catch (err) {
      if (err.status === 401) { setUser(null); setPreferencesReady(false); }
      console.error('Failed to load application data:', err);
      setError(err.message);
      addToast(`Kunde inte hämta data: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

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

  return (
    <AppContext.Provider
      value={{
        user, authReady, setupRequired, loadSession, preferences, saveGanttPreferences, preferencesReady,
        canEdit: user?.role === 'ADMIN' || user?.role === 'EDITOR', refreshProjects,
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
