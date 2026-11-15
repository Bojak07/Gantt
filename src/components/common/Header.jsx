import React, { useState } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import AccountPanel, { ROLE_NAMES } from './AccountPanel.jsx';
import SettingsPanel from './SettingsPanel.jsx';

const NAV_ITEMS = [
  { id: 'portfolio', label: 'Portfölj', icon: 'fa-table-cells-large', hint: 'Alla projekt i översikt', roles: ['VD', 'CHEF', 'PROJEKTLEDARE', 'SALJARE'] },
  { id: 'plan', label: 'Plan', icon: 'fa-chart-gantt', hint: 'Tidslinje med faser, aktiviteter och milstolpar', roles: ['VD', 'CHEF', 'PROJEKTLEDARE', 'SALJARE'] },
  { id: 'resources', label: 'Resurser', icon: 'fa-users', hint: 'Personer, team och beläggning', roles: ['VD', 'CHEF'] },
  { id: 'management', label: 'Management', icon: 'fa-gauge-high', hint: 'Status, risker och beslut', roles: ['VD', 'CHEF', 'PROJEKTLEDARE'] }
];

export default function Header() {
  const {
    currentView,
    setCurrentView,
    resetDemo,
    refreshAll,
    loading,
    projectsData,
    selectedProjectId,
    setSelectedProjectId,
    user,
    canResetDemo
  } = useApp();
  const [resetting, setResetting] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleReset = async () => {
    if (window.confirm('Vill du återställa all demodata? Dina ändringar försvinner.')) {
      setResetting(true);
      await resetDemo();
      setResetting(false);
    }
  };

  const showProjectPicker = currentView !== 'portfolio' && currentView !== 'plan';

  return (
    <header className="app-header">
      <div className="header-left">
        <button type="button" className="brand-wrapper" onClick={() => setCurrentView('portfolio')} title="Till portföljen">
          <span className="brand-icon">
            <i className="fa-solid fa-layer-group"></i>
          </span>
          <span className="brand-title">ZupaViz</span>
        </button>

        <nav className="nav-tabs" role="tablist" aria-label="Huvudvyer">
          {NAV_ITEMS.filter((item) => item.roles.includes(user?.role)).map((item) => (
            <button
              key={item.id}
              type="button"
              data-view={item.id}
              className={`nav-tab-btn ${currentView === item.id ? 'active' : ''}`}
              onClick={() => setCurrentView(item.id)}
              role="tab"
              aria-selected={currentView === item.id}
              title={item.hint}
            >
              <i className={`fa-solid ${item.icon}`}></i>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="header-actions">
        {showProjectPicker && (
          <label className="header-project-picker" title="Välj vilket projekt som visas i Resurser, Management och Presentation">
            <i className="fa-solid fa-folder"></i>
            <select
              value={selectedProjectId || 'ALL'}
              onChange={(e) => setSelectedProjectId(e.target.value === 'ALL' ? null : e.target.value)}
              aria-label="Valt projekt"
            >
              <option value="ALL">Alla projekt</option>
              {projectsData.projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        )}

        <button
          className="btn-icon"
          onClick={refreshAll}
          disabled={loading}
          title="Hämta senaste data"
          aria-label="Uppdatera"
        >
          <i className={`fa-solid fa-arrows-rotate ${loading ? 'fa-spin' : ''}`}></i>
        </button>

        <button
          className="btn-icon"
          onClick={() => setSettingsOpen(true)}
          title="Inställningar (accentfärg)"
          aria-label="Inställningar"
        >
          <i className="fa-solid fa-gear"></i>
        </button>

        {canResetDemo && <button
          className="btn-link"
          onClick={handleReset}
          disabled={resetting || loading}
          title="Återställ all exempeldata till ursprungsläget"
        >
          <i className={`fa-solid fa-clock-rotate-left ${resetting ? 'fa-spin' : ''}`}></i>
          <span>{resetting ? 'Återställer…' : 'Återställ demo'}</span>
        </button>}
        <button className="btn btn-secondary btn-compact" onClick={() => setAccountsOpen(true)} title={`${user.name} · ${ROLE_NAMES[user.role]}`}>
          <i className="fa-solid fa-circle-user" aria-hidden="true"></i> Konto
        </button>
        {accountsOpen && <AccountPanel onClose={() => setAccountsOpen(false)} />}
        {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
      </div>
    </header>
  );
}
