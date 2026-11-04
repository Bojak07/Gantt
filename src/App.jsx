import React from 'react';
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

  const { currentView, user, authReady, preferencesReady } = useApp();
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
