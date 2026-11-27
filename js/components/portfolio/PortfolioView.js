// Ports src/components/portfolio/PortfolioView.jsx.
import { api } from '../../services/api.js';
import { describeNextMilestone } from '../../utils/dateUtils.js';
import { getState, getDerived, setCurrentView, setSelectedProjectId, setPlanProjectId, refreshAll, addToast, formatMoney } from '../../state/store.js';
import { openOverlay } from '../../state/overlay.js';
import { renderProjectModal } from './ProjectModal.js';
import { esc } from '../../utils/dom.js';

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };

function formatUpdated(iso) {
  if (!iso) return '–';
  const d = new Date(String(iso).replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Local view state persists across store-driven re-renders (React preserved it
// via DOM identity; vanilla re-renders innerHTML).
const local = {
  editingProject: null,
  search: '',
  statusFilter: 'ALL',
  phaseFilter: 'ALL'
};

function milestoneStats(p) {
  const items = (p.phases || []).flatMap((ph) => ph.workItems || []);
  const milestones = items.filter((i) => i.is_milestone);
  return { total: milestones.length, done: milestones.filter((i) => i.milestone_status === 'DONE').length };
}

function filteredProjects(projects) {
  return projects.filter((p) => {
    const q = local.search.trim().toLowerCase();
    const matchesSearch = !q || (p.name || '').toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q);
    const matchesStatus = local.statusFilter === 'ALL' || p.status === local.statusFilter;
    const matchesPhase = local.phaseFilter === 'ALL' || p.phase === local.phaseFilter;
    return matchesSearch && matchesStatus && matchesPhase;
  });
}

function cardsHtml(container) {
  const s = getState();
  const derived = getDerived();
  const projects = filteredProjects(s.projectsData.projects);
  const canEdit = derived.canManageProjects;
  const canSeeFinanceSummary = derived.canSeeFinanceSummary;

  return `
    ${projects.map((p) => `
      <div class="project-card" data-open-project="${esc(p.id)}">
        <div class="project-card-top">
          <span class="badge badge-${esc((p.status || 'YELLOW').toLowerCase())}">
            ${esc(STATUS_LABELS[p.status] || p.status || 'Okänd')}
          </span>
          <span class="project-card-phase">
            <i class="fa-solid fa-layer-group"></i>
            ${esc(p.phase || 'Ingen fas')}
          </span>
        </div>

        <div>
          <div class="project-card-name">
            <span class="badge badge-domain">${esc(p.code)}</span>
            ${esc(p.name)}
          </div>
          <div class="project-card-summary">${esc(p.description || 'Ingen sammanfattning')}</div>
        </div>

        <div class="project-card-meta">
          <div class="meta-item">
            <span class="meta-label"><i class="fa-solid fa-flag"></i> Nästa milstolpe</span>
            <span class="meta-value">${esc(describeNextMilestone(p.nextMilestone))}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label"><i class="fa-solid fa-diamond"></i> Milstolpar</span>
            <span class="meta-value">${milestoneStats(p).done}/${milestoneStats(p).total}</span>
          </div>
          ${canSeeFinanceSummary ? `<div class="meta-item">
            <span class="meta-label"><i class="fa-solid fa-wallet"></i> Total budget</span>
            <span class="meta-value">${esc(formatMoney(p.totalBudget))}</span>
          </div>` : ''}
          <div class="meta-item">
            <span class="meta-label"><i class="fa-solid fa-clock"></i> Senast uppdaterad</span>
            <span class="meta-value">${esc(formatUpdated(p.updated_at))}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label"><i class="fa-solid fa-user"></i> Ansvarig</span>
            <span class="meta-value">${esc(p.owner_name || 'Ej tilldelad')}</span>
          </div>
        </div>

        <div class="project-card-actions">
          <button class="btn-icon" title="Öppna projekt" data-action="open" aria-label="Öppna projekt">
            <i class="fa-solid fa-arrow-right"></i>
          </button>
          ${canEdit ? `<button class="btn-icon" title="Redigera projekt" data-action="edit" aria-label="Redigera projekt">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button class="btn-icon" title="Ta bort projekt" data-action="delete" aria-label="Ta bort projekt">
            <i class="fa-solid fa-trash-can"></i>
          </button>` : ''}
        </div>
      </div>`).join('')}
    ${projects.length === 0 ? `
      <div class="portfolio-empty">
        <i class="fa-solid fa-folder-open"></i>
        Inga projekt matchar sökningen eller filtren.
      </div>` : ''}`;
}

function wireCards(container) {
  const s = getState();
  const projects = s.projectsData.projects;
  container.querySelectorAll('.project-card').forEach((card) => {
    const project = projects.find((p) => p.id === card.dataset.openProject);
    if (!project) return;
    card.addEventListener('click', () => openProject(project));
    card.querySelector('[data-action="open"]')?.addEventListener('click', (e) => { e.stopPropagation(); openProject(project); });
    card.querySelector('[data-action="edit"]')?.addEventListener('click', (e) => { e.stopPropagation(); openEdit(project); });
    card.querySelector('[data-action="delete"]')?.addEventListener('click', (e) => { e.stopPropagation(); handleDeleteProject(project); });
  });
}

function openProject(project) {
  setSelectedProjectId(project.id);
  setPlanProjectId(project.id);
  setCurrentView('plan');
}

function openEdit(project) {
  local.editingProject = project;
  openOverlay((ovEl, close) => renderProjectModal(ovEl, close, project));
}

async function handleDeleteProject(project) {
  if (!window.confirm(`Vill du verkligen ta bort projektet "${project.name}"? Alla dess faser och aktiviteter tas bort.`)) return;
  try {
    await api.deleteProject(project.id);
    addToast('Projektet togs bort.', 'success');
    await refreshAll();
  } catch (err) {
    addToast(err.message, 'error');
  }
}

function renderCardsInto(container) {
  const cards = container.querySelector('.portfolio-cards');
  if (!cards) return;
  cards.innerHTML = cardsHtml(container);
  wireCards(container);
}

export function renderPortfolioView(container) {
  const s = getState();
  const derived = getDerived();
  const projects = s.projectsData.projects;
  const canEdit = derived.canManageProjects;

  const phaseOptions = Array.from(new Set(projects.map((p) => p.phase).filter(Boolean))).sort();

  const count = (st) => projects.filter((p) => p.status === st).length;
  const summaryCards = [
    { key: 'total', label: 'Projekt totalt', value: projects.length, icon: 'fa-folder-open', tone: 'active' },
    { key: 'green', label: 'Gröna projekt', value: count('GREEN'), icon: 'fa-circle-check', tone: 'ontrack' },
    { key: 'yellow', label: 'Gula projekt', value: count('YELLOW'), icon: 'fa-triangle-exclamation', tone: 'atrisk' },
    { key: 'red', label: 'Röda projekt', value: count('RED'), icon: 'fa-circle-xmark', tone: 'critical' }
  ];

  const openCreate = () => {
    local.editingProject = null;
    openOverlay((ovEl, close) => renderProjectModal(ovEl, close, null));
  };

  container.innerHTML = `
    <div class="portfolio-view">
      <div class="portfolio-header">
        <div>
          <h2 class="portfolio-title">Portfölj</h2>
          <p class="portfolio-subtitle">Klicka på ett projekt för att öppna dess plan.</p>
        </div>
        ${canEdit ? `<div class="portfolio-header-actions">
          <button class="btn btn-primary" id="portfolio-new-project">
            <i class="fa-solid fa-plus"></i>
            <span>Nytt projekt</span>
          </button>
        </div>` : ''}
      </div>

      <div class="portfolio-summary-grid">
        ${summaryCards.map((card) => `
          <div class="summary-card">
            <span class="summary-card-icon ${card.tone}">
              <i class="fa-solid ${card.icon}"></i>
            </span>
            <div>
              <div class="summary-card-value">${card.value}</div>
              <div class="summary-card-label">${esc(card.label)}</div>
            </div>
          </div>`).join('')}
      </div>

      <div class="portfolio-filters">
        <div class="form-group portfolio-search">
          <input type="text" class="form-input" id="portfolio-search" placeholder="Sök projekt (namn eller beskrivning)…" value="${esc(local.search)}" />
        </div>
        <div class="form-group">
          <select class="form-select ${local.statusFilter !== 'ALL' ? 'is-active' : ''}" id="portfolio-status-filter">
            <option value="ALL" ${local.statusFilter === 'ALL' ? 'selected' : ''}>Alla statusar</option>
            <option value="GREEN" ${local.statusFilter === 'GREEN' ? 'selected' : ''}>Grön</option>
            <option value="YELLOW" ${local.statusFilter === 'YELLOW' ? 'selected' : ''}>Gul</option>
            <option value="RED" ${local.statusFilter === 'RED' ? 'selected' : ''}>Röd</option>
          </select>
        </div>
        <div class="form-group">
          <select class="form-select ${local.phaseFilter !== 'ALL' ? 'is-active' : ''}" id="portfolio-phase-filter">
            <option value="ALL" ${local.phaseFilter === 'ALL' ? 'selected' : ''}>Alla faser</option>
            ${phaseOptions.map((ph) => `<option value="${esc(ph)}" ${local.phaseFilter === ph ? 'selected' : ''}>${esc(ph)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="portfolio-cards"></div>
    </div>`;

  container.querySelector('#portfolio-new-project')?.addEventListener('click', openCreate);

  container.querySelector('#portfolio-search')?.addEventListener('input', (e) => {
    local.search = e.target.value;
    renderCardsInto(container);
  });
  container.querySelector('#portfolio-status-filter')?.addEventListener('change', (e) => {
    local.statusFilter = e.target.value;
    e.target.classList.toggle('is-active', local.statusFilter !== 'ALL');
    renderCardsInto(container);
  });
  container.querySelector('#portfolio-phase-filter')?.addEventListener('change', (e) => {
    local.phaseFilter = e.target.value;
    e.target.classList.toggle('is-active', local.phaseFilter !== 'ALL');
    renderCardsInto(container);
  });

  renderCardsInto(container);
}
