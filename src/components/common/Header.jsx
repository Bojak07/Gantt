import React, { useState } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import AccountPanel, { ROLE_NAMES } from './AccountPanel.jsx';

export default function Header() {
  const { currentView, setCurrentView, resetDemo, refreshAll, loading, user, canEdit } = useApp();
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const handleReset = async () => {
    if (window.confirm('Vill du återställa all demo-data till ursprungligt skick?')) {
      setResetting(true);
      await resetDemo();
      setResetting(false);
    }
  };

  const navItems = [
    { id: 'portfolio', label: 'Portfölj', icon: 'fa-chart-pie' },
    { id: 'plan', label: 'Plan', icon: 'fa-chart-gantt' },
    { id: 'resources', label: 'Resurser', icon: 'fa-users-gear' },
    { id: 'management', label: 'Management', icon: 'fa-sliders' },
    { id: 'presentation', label: 'Presentation', icon: 'fa-display' }
  ];

  return (
    <header className="app-header">
      <div className="header-left">
        <div className="brand-wrapper" onClick={() => setCurrentView('portfolio')}>
          <div className="brand-icon">
            <i className="fa-solid fa-layer-group"></i>
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="brand-title">Project Planning Hub</span>
              {/*<span className="brand-tag">Enterprise</span>*/}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="nav-tabs" role="tablist">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-tab-btn ${currentView === item.id ? 'active' : ''}`}
              onClick={() => setCurrentView(item.id)}
              role="tab"
              aria-selected={currentView === item.id}
            >
              <i className={`fa-solid ${item.icon}`}></i>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="header-actions">
        <button className="btn btn-secondary" onClick={() => setAccountsOpen(true)} title={ROLE_NAMES[user?.role]}>{user?.name} · {ROLE_NAMES[user?.role]}</button>
        {accountsOpen && <AccountPanel onClose={() => setAccountsOpen(false)} />}
        <button
          className="btn btn-secondary"
          onClick={handleReset}
          disabled={resetting || loading || !canEdit}
          title="Återställ standarddemo-data i SQLite"
        >
          <i className={`fa-solid fa-arrow-rotate-left ${resetting ? 'fa-spin' : ''}`}></i>
          <span>{resetting ? 'Återställer…' : 'Återställ demo'}</span>
        </button>

        <button
          className="btn btn-icon"
          onClick={refreshAll}
          disabled={loading}
          title="Uppdatera data från servern"
        >
          <i className={`fa-solid fa-arrows-rotate ${loading ? 'fa-spin' : ''}`}></i>
        </button>
      </div>
    </header>
  );
}
