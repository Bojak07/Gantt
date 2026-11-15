import React, { useEffect } from 'react';
import { useApp } from './context/AppContext.jsx';
import Header from './components/common/Header.jsx';
import ToastContainer from './components/common/ToastContainer.jsx';
import PortfolioView from './components/portfolio/PortfolioView.jsx';
import PlanView from './components/plan/PlanView.jsx';
import ResourcesView from './components/resources/ResourcesView.jsx';
import ManagementView from './components/management/ManagementView.jsx';
import PresentationView from './components/presentation/PresentationView.jsx';
import ShareView from './components/share/ShareView.jsx';
import AccountPanel from './components/common/AccountPanel.jsx';

export default function App() {
  // Extern delad länk: standalone read-only vy, ingen app-context
  if (window.location.pathname.startsWith('/share/')) {
    return <ShareView />;
  }

  const { currentView, setCurrentView, user, authReady, preferencesReady } = useApp();

  // Säkerställ att aktuell vy är tillåten för inloggad roll (t.ex. efter kontoväxling).
  useEffect(() => {
    if (!user) return;
    const role = user.role;
    const allowed = {
      portfolio: true,
      plan: true,
      resources: role === 'VD' || role === 'CHEF',
      management: role === 'VD' || role === 'CHEF' || role === 'PROJEKTLEDARE',
      presentation: role === 'VD' || role === 'CHEF' || role === 'PROJEKTLEDARE'
    };
    if (!allowed[currentView]) setCurrentView('portfolio');
  }, [user, currentView, setCurrentView]);

  if (!authReady) return <div className="account-gate">Laddar…</div>;
  if (!user) return <AccountPanel />;
  if (!preferencesReady) return <div className="account-gate">Laddar din vy…</div>;

  return (
    <div className="app-container">
      <Header />
      <main className="main-content">
        {currentView === 'portfolio' && <PortfolioView />}
        {currentView === 'plan' && <PlanView />}
        {currentView === 'resources' && <ResourcesView />}
        {currentView === 'management' && <ManagementView />}
        {currentView === 'presentation' && <PresentationView />}
      </main>
      <ToastContainer />
    </div>
  );
}
