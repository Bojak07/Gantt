// Ports src/components/common/Header.jsx.
import { setCurrentView, setSelectedProjectId, getDerived, refreshAll, resetDemo, getState } from '../../state/store.js';
import { openOverlay } from '../../state/overlay.js';
import { VIEW_ITEMS } from '../../utils/navigation.js';
import { ROLE_NAMES } from '../../utils/roles.js';
import { esc } from '../../utils/dom.js';
import { renderAccountPanel } from './AccountPanel.js';
import { renderSettingsPanel } from './SettingsPanel.js';

export function renderHeader(mount, state) {
  const s = state ?? getState();
  const derived = getDerived();

  const showProjectPicker = !['dashboard', 'portfolio', 'plan'].includes(s.currentView);
  const tabs = VIEW_ITEMS.filter((item) => item.inHeader && item.roles.includes(s.user?.role)).map((item) => `
    <button type="button" data-view="${item.id}" class="nav-tab-btn ${s.currentView === item.id ? 'active' : ''}"
      role="tab" aria-selected="${s.currentView === item.id}" title="${esc(item.hint)}">
      <i class="fa-solid ${item.icon}"></i><span>${esc(item.label)}</span>
    </button>`).join('');

  const projectPicker = showProjectPicker ? `
    <label class="header-project-picker" title="Välj vilket projekt som visas i Resurser, Management och Presentation">
      <i class="fa-solid fa-folder"></i>
      <select id="header-project-select" aria-label="Valt projekt">
        <option value="ALL">Alla projekt</option>
        ${s.projectsData.projects.map((p) => `<option value="${esc(p.id)}" ${s.selectedProjectId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
      </select>
    </label>` : '';

  const resetBtnHtml = derived.canResetDemo ? `
    <button class="btn-link" id="header-reset-demo" title="Återställ all exempeldata till ursprungsläget">
      <i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i>
      <span>Återställ demo</span>
    </button>` : '';

  mount.innerHTML = `
    <header class="app-header">
      <div class="header-left">
        <button type="button" class="brand-wrapper" id="header-brand" title="Till startsidan">
          <span class="brand-icon"><i class="fa-solid fa-layer-group"></i></span>
          <span class="brand-title">ZupaViz</span>
        </button>
        <nav class="nav-tabs" role="tablist" aria-label="Huvudvyer">${tabs}</nav>
      </div>
      <div class="header-actions">
        ${projectPicker}
        <button class="btn-icon" id="header-refresh" title="Hämta senaste data" aria-label="Uppdatera" ${s.loading ? 'disabled' : ''}>
          <i class="fa-solid fa-arrows-rotate ${s.loading ? 'fa-spin' : ''}"></i>
        </button>
        <button class="btn-icon" id="header-settings" title="Inställningar (accentfärg)" aria-label="Inställningar">
          <i class="fa-solid fa-gear"></i>
        </button>
        ${resetBtnHtml}
        <button class="btn btn-secondary btn-compact" id="header-account" title="${esc(`${s.user.name} · ${ROLE_NAMES[s.user.role]}`)}">
          <i class="fa-solid fa-circle-user" aria-hidden="true"></i> Konto
        </button>
      </div>
    </header>`;

  // --- wire events ------------------------------------------------------
  mount.querySelector('#header-brand').addEventListener('click', () => setCurrentView('dashboard'));
  mount.querySelectorAll('.nav-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setCurrentView(btn.dataset.view));
  });
  const select = mount.querySelector('#header-project-select');
  if (select) {
    select.addEventListener('change', (e) => setSelectedProjectId(e.target.value === 'ALL' ? null : e.target.value));
  }
  const refreshBtn = mount.querySelector('#header-refresh');
  if (refreshBtn) refreshBtn.addEventListener('click', () => refreshAll());
  const settingsBtn = mount.querySelector('#header-settings');
  if (settingsBtn) settingsBtn.addEventListener('click', () => openOverlay((container, close) => renderSettingsPanel(container, close)));
  const resetBtn = mount.querySelector('#header-reset-demo');
  if (resetBtn) {
    resetBtn.addEventListener('click', async () => {
      if (!window.confirm('Vill du återställa all demodata? Dina ändringar försvinner.')) return;
      const original = resetBtn.innerHTML;
      resetBtn.disabled = true;
      resetBtn.querySelector('span').textContent = 'Återställer…';
      resetBtn.querySelector('i').classList.add('fa-spin');
      await resetDemo();
      resetBtn.disabled = false;
      resetBtn.innerHTML = original;
    });
  }
  const accountBtn = mount.querySelector('#header-account');
  if (accountBtn) accountBtn.addEventListener('click', () => openOverlay((container, close) => renderAccountPanel(container, close)));
}
