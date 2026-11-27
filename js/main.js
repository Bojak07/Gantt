// Bootstrap — vanilla-JS replacement for src/main.jsx + App.jsx.
import '../css/main.css';
import '../css/dashboard.css';
import '../css/gantt.css';
import '../css/plan-controls.css';
import '../css/resources.css';
import '../css/presentation.css';
import '../css/management.css';
import '../css/portfolio.css';
import '../css/share.css';
import '../css/Beams.css';
import '../css/GhostFibers.css';
import '../css/Lightfall.css';

import {
  getState, subscribe, loadSession, refreshAll, setCurrentView
} from './state/store.js';
import { initTheme } from './state/theme.js';
import { canAccessView } from './utils/navigation.js';
import { esc } from './utils/dom.js';
import { renderDashboardView } from './components/dashboard/DashboardView.js';
import { renderPortfolioView } from './components/portfolio/PortfolioView.js';
import { renderPlanView } from './components/plan/PlanView.js';
import { renderResourcesView } from './components/resources/ResourcesView.js';
import { renderManagementView } from './components/management/ManagementView.js';
import { renderPresentationView } from './components/presentation/PresentationView.js';
import { mountShareView } from './components/share/ShareView.js';
import { renderToastsInto } from './components/common/ToastContainer.js';
import { renderAccountGate } from './components/common/AccountPanel.js';
import { renderHeader } from './components/common/Header.js';
import { openOverlay, closeOverlay } from './state/overlay.js';

const root = document.getElementById('root');
let toastsContainer = null;
let activeGate = null;
let gateCleanup = null;
let shareMounted = false;

function ensureToasts() {
  if (!toastsContainer) {
    toastsContainer = document.createElement('div');
    toastsContainer.id = 'toast-root';
    document.body.appendChild(toastsContainer);
  }
  return toastsContainer;
}

// GitHub Pages can't serve /share/:token as a real route, so share links are
// hash-based: #/share/:token
function isShareLink() {
  return window.location.hash.startsWith('#/share/');
}

function shareToken() {
  return window.location.hash.replace(/^#\/share\/?/, '').split('/')[0].split('?')[0].split('#')[0].trim();
}

// --- focused-input preservation ------------------------------------------------
// Vanilla re-renders the shell on every store commit; React preserves input DOM
// state. Restore the active element's value/focus after each shell rebuild.
function captureFocus() {
  const el = document.activeElement;
  if (!el || !el.id) return null;
  if (el.tagName === 'INPUT') return { id: el.id, value: el.value, checked: el.type === 'checkbox' ? el.checked : undefined };
  if (el.tagName === 'TEXTAREA') return { id: el.id, value: el.value };
  if (el.tagName === 'SELECT') return { id: el.id, value: el.value };
  return null;
}

function restoreFocus(snapshot) {
  if (!snapshot) return;
  const el = document.getElementById(snapshot.id);
  if (!el) return;
  if (el.tagName === 'INPUT' && !/^(checkbox|radio|file)/i.test(el.type)) el.value = snapshot.value;
  if (el.tagName === 'TEXTAREA') el.value = snapshot.value;
  if (el.tagName === 'SELECT') el.value = snapshot.value;
  if (snapshot.checked !== undefined && el.tagName === 'INPUT') el.checked = snapshot.checked;
  el.focus();
}

function teardownGate() {
  if (gateCleanup) {
    try { gateCleanup(); } catch { /* keep going */ }
    gateCleanup = null;
  }
  activeGate = null;
}

function enterGate(kind, mountFn) {
  if (activeGate === kind) return;
  teardownGate();
  activeGate = kind;
  const maybeCleanup = mountFn();
  gateCleanup = typeof maybeCleanup === 'function' ? maybeCleanup : null;
}

function renderLoading(text) {
  root.innerHTML = `<div class="account-gate">${esc(text)}</div>`;
}

function renderShare() {
  const token = shareToken();
  root.innerHTML = '';
  mountShareView(root, token);
}

function shellHtml() {
  return `
    <div class="app-container">
      <div id="header-mount"></div>
      <main class="main-content" id="main-content"></main>
    </div>`;
}

function renderView(main, s) {
  main.innerHTML = '';
  if (s.currentView === 'dashboard') renderDashboardView(main);
  else if (s.currentView === 'portfolio') renderPortfolioView(main);
  else if (s.currentView === 'plan') renderPlanView(main);
  else if (s.currentView === 'resources') renderResourcesView(main);
  else if (s.currentView === 'management') renderManagementView(main);
  else if (s.currentView === 'presentation') renderPresentationView(main);
}

function renderApp() {
  const s = getState();

  renderToastsInto(ensureToasts(), s.toasts);

  if (isShareLink()) {
    teardownGate();
    if (!shareMounted) {
      shareMounted = true;
      renderShare();
    }
    return;
  }
  shareMounted = false;

  if (!s.authReady) return enterGate('loading', () => renderLoading('Laddar…'));
  if (!s.user) return enterGate('gate', () => renderAccountGate(root));
  if (!s.preferencesReady) return enterGate('prefs', () => renderLoading('Laddar din vy…'));

  teardownGate();

  if (!canAccessView(s.currentView, s.user.role)) {
    setCurrentView('dashboard');
    return;
  }

  const focus = captureFocus();
  const scroll = document.querySelector('.main-content')?.scrollTop ?? 0;
  root.innerHTML = shellHtml();
  const main = root.querySelector('#main-content');
  main.scrollTop = scroll;
  renderHeader(root.querySelector('#header-mount'), s);
  renderView(main, s);
  restoreFocus(focus);
}

// Boot
initTheme();

// Mirror the old React useEffect(() => { if (user) refreshAll(); }, [user]):
// whenever a signed-in user appears, pull application data. Skipped for share links.
let prevUserId = null;
subscribe(() => {
  const userId = getState().user?.id ?? null;
  if (userId && userId !== prevUserId) {
    prevUserId = userId;
    refreshAll().catch(() => {});
  } else if (!userId && prevUserId && getState().authReady) {
    prevUserId = null; // signed out / session expired
  }
});

subscribe(renderApp);

renderApp();

if (!isShareLink()) {
  loadSession().catch(() => {});
}
