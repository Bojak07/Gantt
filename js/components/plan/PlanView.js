// Ports src/components/plan/PlanView.jsx — vanilla-JS rewrite.
// Full re-render on store/view changes; hover/drag are patched directly to the
// DOM to avoid rebuilding the timeline on every pointer event.
import { api } from '../../services/api.js';
import { DAY, dependencyConflicts, isDateOnly, shiftSchedule, validSchedule } from '../../utils/schedule.js';
import { ALL_FILTERS, matchesItem, sanitizeFilters, selected } from '../../utils/planFilters.js';
import { paletteColor, shade } from '../../utils/colors.js';
import {
  getCenteredViewport,
  calculateFitCoordinates,
  formatShortDate,
  todayISO,
  addDaysISO,
  ZOOM_SPAN_DAYS,
  ZOOM_LABELS
} from '../../utils/dateUtils.js';
import {
  getState, getDerived, saveGanttPreferences, refreshAll, refreshProjects,
  addToast, setPlanProjectId, formatMoney
} from '../../state/store.js';
import { renderCheckboxFilter } from './CheckboxFilter.js';
import { renderWorkItemModal } from './WorkItemModal.js';
import { renderPhaseModal } from './PhaseModal.js';
import { renderDependencyModal } from './DependencyModal.js';
import { openOverlay } from '../../state/overlay.js';
import { esc } from '../../utils/dom.js';

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };
const ROW_HEIGHT = 30;
const ZOOMS = Object.keys(ZOOM_LABELS);
const COLUMNS = [{ id: 'dates', name: 'Period' }, { id: 'owner', name: 'Ansvarig' }];

const normalizeStatus = (status) => {
  const s = String(status || '').toUpperCase();
  return s === 'YELLOW' || s === 'RED' ? s : 'GREEN';
};

// ------------------------------------------------------------------------------
// Module-level local state (persists across store-driven re-renders)
// ------------------------------------------------------------------------------
const L = {
  initialized: false,
  searchQuery: '',
  filters: null,
  columns: null,
  zoomLevel: 'YEAR',
  centerDate: todayISO(),
  filtersOpen: false,
  containerWidth: 0,
  editingPhase: null,
  defaultProjectId: null,
  viewMode: 'GANTT',
  collapsedProjects: {},
  collapsedPhases: {},
  selectedItemId: null,
  editingItem: null,
  selectedPhaseId: null,
  modalOpen: false,
  phaseModalOpen: false,
  depModalOpen: false,
  hoveredItemId: null,
  focusedItemId: null,
  drag: null,        // { id, error, dates } — transient, not persisted
  saving: false,
  saveState: '',
  preferenceError: '',
  openFilterKey: null,
  projectsOrder: 0
};

let host = null;
let observer = null;
let lastSaved = null;
let bound = false;
let gesture = null;
let itemPress = null;
let suppressClick = false;

function initOnce() {
  if (L.initialized) return;
  const s = getState();
  const saved = s.preferences.gantt || {};
  L.filters = sanitizeFilters({
    ...saved.filters,
    ...(s.planProjectId ? { projects: [s.planProjectId] } : {})
  });
  L.columns = Array.isArray(saved.columns)
    ? saved.columns.filter((id) => COLUMNS.some((column) => column.id === id))
    : [];
  L.zoomLevel = ZOOMS.includes(saved.zoom) ? saved.zoom : 'YEAR';
  L.filtersOpen = Object.values(L.filters).some((value) => value !== null);
  L.initialized = true;
  if (s.planProjectId) setTimeout(() => setPlanProjectId(null), 0);
}

function maybeSavePreferences() {
  const next = { filters: L.filters, columns: L.columns, zoom: L.zoomLevel };
  const key = JSON.stringify(next);
  if (lastSaved === key) return;
  lastSaved = key;
  saveGanttPreferences(next)
    .then(() => { L.preferenceError = ''; })
    .catch((error) => {
      L.preferenceError = error.message;
      if (host) renderPlanView(host, { preserveScroll: true });
    });
}

function todayStr() { return todayISO(); }

// ------------------------------------------------------------------------------
// Computed views
// ------------------------------------------------------------------------------
function computeData(s) {
  const scopedProjects = s.projectsData.projects.filter((project) => selected(L.filters.projects, project.id));

  const hasActivityFilters = L.searchQuery || [L.filters.teams, L.filters.tribes, L.filters.domains, L.filters.statuses].some((value) => value !== null);
  const filteredProjects = hasActivityFilters
    ? scopedProjects.map((project) => ({
        ...project,
        phases: project.phases.map((phase) => ({
          ...phase,
          workItems: phase.workItems.filter((item) => matchesItem(item, L.filters, s.hierarchyData, L.searchQuery))
        })).filter((phase) => phase.workItems.length > 0)
      })).filter((project) => project.phases.length > 0)
    : scopedProjects;

  const activeProjectId = scopedProjects.length === 1 ? scopedProjects[0].id : null;

  const visibleRows = [];
  filteredProjects.forEach((project) => {
    const projExpanded = !L.collapsedProjects[project.id];
    visibleRows.push({ type: 'project', id: project.id, data: project, isExpanded: projExpanded, level: 1 });
    if (projExpanded) {
      project.phases.forEach((phase) => {
        const phaseExpanded = !L.collapsedPhases[phase.id];
        visibleRows.push({ type: 'phase', id: phase.id, projectId: project.id, data: phase, isExpanded: phaseExpanded, level: 2 });
        if (phaseExpanded) {
          phase.workItems.forEach((item) => {
            visibleRows.push({ type: 'item', id: item.id, phaseId: phase.id, projectId: project.id, data: item, level: 3 });
          });
        }
      });
    }
  });

  const tableRows = filteredProjects.flatMap((project) =>
    project.phases.flatMap((phase) => phase.workItems.map((item) => ({ project, phase, item })))
  ).sort((a, b) => a.item.start_date.localeCompare(b.item.start_date));

  const previewItems = s.projectsData.flatWorkItems.map((item) =>
    L.drag?.id === item.id ? { ...item, ...L.drag.dates } : item
  );
  const itemMap = new Map(previewItems.map((item) => [item.id, item]));

  const filterGroups = [['projects', 'Projekt', s.projectsData.projects],
    ['statuses', 'Status', Object.entries(STATUS_LABELS).map(([id, name]) => ({ id, name, color: id.toLowerCase() }))],
    ['domains', 'Domän', s.hierarchyData.domains],
    ['tribes', 'Tribe', s.hierarchyData.tribes],
    ['teams', 'Team', s.hierarchyData.teams]
  ];

  const visibleItems = new Set(tableRows.map(({ item }) => item.id));
  const conflicts = dependencyConflicts(previewItems, s.projectsData.dependencies)
    .filter((dep) => visibleItems.has(dep.predecessor_id) || visibleItems.has(dep.successor_id));
  const conflictIds = new Set(conflicts.map((dep) => dep.id));
  const conflictedItems = new Set(conflicts.flatMap((dep) => [dep.predecessor_id, dep.successor_id]));

  const projectColorMap = {};
  s.projectsData.projects.forEach((p, i) => { projectColorMap[p.id] = paletteColor(i); });
  const teamColorMap = {};
  s.hierarchyData.teams.forEach((t, i) => { teamColorMap[t.id] = paletteColor(i + 4); });

  const viewport = getCenteredViewport(L.zoomLevel, L.centerDate);
  const fine = L.zoomLevel === 'DAY' || L.zoomLevel === 'WEEK';
  const innerWidthPx = fine ? Math.max(L.containerWidth, L.zoomLevel === 'DAY' ? 960 : 1344) : L.containerWidth;
  const today = todayStr();
  const todayCoords = calculateFitCoordinates(today, today, viewport.startDate, viewport.totalDays);
  const todayCenterPct = todayCoords.rawLeft + todayCoords.rawWidth / 2;

  return { scopedProjects, filteredProjects, visibleRows, tableRows, itemMap, filterGroups, activeProjectId, conflicts, conflictIds, conflictedItems, projectColorMap, teamColorMap, viewport, fine, innerWidthPx, today, todayCoords, todayCenterPct };
}

// ------------------------------------------------------------------------------
// DOM helpers
// ------------------------------------------------------------------------------
function getStatusDot(status) {
  const norm = normalizeStatus(status);
  return `<span class="status-dot status-dot-${norm.toLowerCase()}" title="Status: ${esc(STATUS_LABELS[norm])}" aria-label="${esc(STATUS_LABELS[norm])}"></span>`;
}

function getBarColor(item, projectId, data) {
  const teamId = (item.assignments || []).find((a) => a.team_id)?.team_id;
  return (teamId && data.teamColorMap[teamId]) || data.projectColorMap[projectId] || paletteColor(0);
}

function getMilestoneClass(item) {
  return item.milestone_status === 'DONE' ? 'milestone-done' : 'milestone-neutral';
}

// ------------------------------------------------------------------------------
// Transient details box (hovered/focused item or live drag preview)
// ------------------------------------------------------------------------------
function renderTransientBox(container, data) {
  const box = container.querySelector('#schedule-details');
  if (!box) return;

  if (L.drag) {
    const dates = L.drag.dates;
    const item = L.drag.item;
    if (L.drag.error) {
      box.className = 'schedule-preview schedule-preview-error';
      box.innerHTML = `${esc(L.drag.error)}<small>Esc avbryter · ${data.fine ? '15 min' : '1 dag'} per steg</small>`;
    } else if (dates) {
      box.className = 'schedule-preview';
      box.innerHTML = `${esc(formatShortDate(dates.start_date))} – ${esc(formatShortDate(dates.end_date))}<small>Esc avbryter · ${data.fine ? '15 min' : '1 dag'} per steg</small>`;
    } else {
      box.className = 'schedule-preview';
      box.innerHTML = `${esc(formatShortDate(item.start_date))}<small>Esc avbryter</small>`;
    }
    box.style.display = 'flex';
    return;
  }

  const inspected = L.hoveredItemId ?? L.focusedItemId;
  const item = inspected && data.visibleRows.some((row) => row.type === 'item' && row.id === inspected)
    ? data.itemMap.get(inspected)
    : null;

  if (L.viewMode === 'GANTT' && !L.modalOpen && !L.phaseModalOpen && !L.depModalOpen && item) {
    const canEdit = getDerived().canEditActivities;
    box.className = 'schedule-preview schedule-item-details';
    box.id = 'schedule-item-details';
    box.setAttribute('role', 'tooltip');
    box.innerHTML = `
      <strong>${esc(item.name)}</strong>
      <div>Status: ${esc(STATUS_LABELS[normalizeStatus(item.status)])}</div>
      <div>${item.is_milestone ? 'Datum' : 'Period'}: ${esc(formatShortDate(item.start_date))}
        ${!item.is_milestone ? ` – ${esc(formatShortDate(item.end_date))}` : ''}
      </div>
      ${item.is_milestone
        ? `<div>Status: ${item.milestone_status === 'DONE' ? 'Klar' : 'Ej påbörjad'}</div>`
        : `<div>Klart: ${item.progress ?? 0} %</div>`}
      <div>Ansvarig: ${esc(item.primaryAssignee || '–')}</div>
      ${canEdit ? '<small>Klicka för att redigera</small>' : ''}`;
    box.style.display = 'flex';
  } else {
    box.style.display = 'none';
    box.innerHTML = '';
    box.removeAttribute('role');
    if (box.id === 'schedule-item-details') box.id = 'schedule-details';
  }
}

// ------------------------------------------------------------------------------
// Drag preview patch — moves the dragged bar + the preview box without a re-render
// ------------------------------------------------------------------------------
function applyDragPatch(container, data) {
  const g = gesture;
  if (!g) return;
  // Keep the dragged bar positioned at the preview dates (or original on error)
  const preview = g.dates ? { ...g.item, ...g.dates } : g.item;
  const coords = calculateFitCoordinates(preview.start_date, preview.end_date, data.viewport.startDate, data.viewport.totalDays);
  const bar = container.querySelector(`[data-item-id="${g.item.id}"]`);
  if (bar) {
    if (g.item.is_milestone) {
      bar.style.left = `calc(${coords.leftPct}% - 8px)`;
    } else {
      bar.style.left = `${coords.leftPct}%`;
      bar.style.width = `max(8px, ${coords.widthPct}%)`;
    }
  }
  const svg = container.querySelector('.gantt-svg-overlay');
  if (svg) svg.style.display = 'none';
  renderTransientBox(container, data);
}

function restoreDragBars(container) {
  // Restore the svg overlay visibility after a drag ends.
  const svg = container.querySelector('.gantt-svg-overlay');
  if (svg) svg.style.display = '';
}

// ------------------------------------------------------------------------------
// Init & binding
// ------------------------------------------------------------------------------
function bindGlobalOnce() {
  if (bound) return;
  bound = true;

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    L.hoveredItemId = null;
    L.focusedItemId = null;
    if (L.openFilterKey != null) {
      L.openFilterKey = null;
      closeOpenFilterMenus();
      return;
    }
    if (!gesture) {
      if (host) renderTransientBox(host, currentData());
      return;
    }
    gesture.dates = null;
    gesture.moved = true;
    gesture.cancelled = true;
    L.drag = null;
    const svg = host?.querySelector('.gantt-svg-overlay');
    if (svg) svg.style.display = '';
    if (host) renderTransientBox(host, currentData());
  });

  // One global outside-click close for filter menus (parent owns open state).
  document.addEventListener('pointerdown', (event) => {
    if (L.openFilterKey == null) return;
    if (event.target.closest('.gp-filter')) return;
    L.openFilterKey = null;
    closeOpenFilterMenus();
  });

  document.addEventListener('overlay-closed', () => {
    L.modalOpen = false;
    L.phaseModalOpen = false;
    L.depModalOpen = false;
    if (host) renderPlanView(host, { preserveScroll: true });
  });
}

// Hide the open filter menu without a full re-render (keeps focus where it is).
function closeOpenFilterMenus() {
  host?.querySelectorAll('.gp-filter-menu').forEach((menu) => menu.remove());
  host?.querySelectorAll('.gp-filter-button[aria-expanded="true"]').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
}

function currentData() { return L._lastData || {}; }

// ------------------------------------------------------------------------------
// Main render
// ------------------------------------------------------------------------------
export function renderPlanView(container, { preserveScroll = false } = {}) {
  host = container;
  initOnce();
  bindGlobalOnce();

  const scroll = {
    main: null,
    tree: null,
    timelineLeft: null,
    timelineTop: null
  };
  if (preserveScroll) {
    const tree = container.querySelector('.tree-body');
    const timeline = container.querySelector('.gantt-timeline-panel');
    if (tree) scroll.tree = tree.scrollTop;
    if (timeline) { scroll.timelineLeft = timeline.scrollLeft; scroll.timelineTop = timeline.scrollTop; }
  }

  const s = getState();
  const derived = getDerived();
  const canEdit = derived.canEditActivities;
  const canSeeFinanceDetails = derived.canSeeFinanceDetails;

  const data = computeData(s);
  L._lastData = data;

  const { scopedProjects, filteredProjects, visibleRows, tableRows, itemMap, filterGroups, activeProjectId, conflicts, conflictIds, conflictedItems, projectColorMap, teamColorMap, viewport, fine, innerWidthPx, today, todayCoords, todayCenterPct } = data;

  const isCenteredOnToday = L.centerDate === todayISO();

  // ----- HTML build -----
  container.innerHTML = `
    <div class="gantt-view-container gantt-interactive">
      <div class="gantt-toolbar">
        <div class="toolbar-left">
          <div class="zoom-switcher" role="tablist" aria-label="Visningsläge">
            <button type="button" id="plan-view-gantt" class="zoom-btn ${L.viewMode === 'GANTT' ? 'active' : ''}" title="Visa som tidslinje">
              <i class="fa-solid fa-chart-gantt"></i> Tidslinje
            </button>
            <button type="button" id="plan-view-table" class="zoom-btn ${L.viewMode === 'TABLE' ? 'active' : ''}" title="Visa som tabell">
              <i class="fa-solid fa-table-list"></i> Tabell
            </button>
          </div>
          <div class="search-input-wrapper">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input type="text" class="search-input" id="plan-search" placeholder="Sök aktivitet…" value="${esc(L.searchQuery)}" />
          </div>
          <button type="button" id="plan-filter-toggle" class="btn btn-secondary btn-compact ${L.filtersOpen || activeFilterCount(L.filters) > 0 ? 'btn-toggled' : ''}" title="Visa fler filter" aria-expanded="${L.filtersOpen}">
            <i class="fa-solid fa-filter"></i>
            <span>Filter</span>
            ${activeFilterCount(L.filters) > 0 ? `<span class="count-pill">${activeFilterCount(L.filters)}</span>` : ''}
          </button>
        </div>

        <div class="toolbar-right">
          ${L.viewMode === 'GANTT' ? `<div id="plan-columns-filter"></div>` : ''}
          ${activeProjectId ? `
            <button type="button" class="btn btn-secondary btn-compact" id="plan-ics" title="Hämta projektets milstolpar som kalenderfil (.ics)">
              <i class="fa-solid fa-calendar-plus"></i>
              <span>Kalender</span>
            </button>` : ''}
          ${canEdit ? `
            <button class="btn btn-secondary btn-compact" id="plan-dep" title="Koppla ihop två aktiviteter">
              <i class="fa-solid fa-link"></i>
              <span>Nytt beroende</span>
            </button>
            <button class="btn btn-secondary btn-compact" id="plan-add-phase" title="Lägg till en fas i ett projekt">
              <i class="fa-solid fa-layer-group"></i>
              <span>Ny fas</span>
            </button>
            <button class="btn btn-primary btn-compact" id="plan-add-item" title="Lägg till en aktivitet eller milstolpe">
              <i class="fa-solid fa-plus"></i>
              <span>Ny aktivitet</span>
            </button>` : ''}
        </div>
      </div>

      ${L.filtersOpen ? `
        <div class="filter-bar" id="plan-filter-bar" aria-label="Planfilter"></div>
      ` : ''}

      ${L.preferenceError ? `
        <div class="gantt-notice" role="alert" id="plan-pref-error">
          Filtervalen kunde inte sparas: ${esc(L.preferenceError)}
          <button type="button" class="btn-link" id="plan-pref-retry">Försök igen</button>
        </div>` : ''}

      ${conflicts.length > 0 ? `
        <details class="gantt-notice" open ${L.drag ? 'open' : ''}>
          <summary>${conflicts.length} beroendekonflikt${conflicts.length === 1 ? '' : 'er'}</summary>
          <ul>${conflicts.map((dep) => `<li>${esc(dep.successor_name)} överlappar eller börjar före ${esc(dep.predecessor_name)}.</li>`).join('')}</ul>
        </details>` : ''}

      ${L.viewMode === 'GANTT' ? `
      <div class="timeline-toolbar">
        <div class="toolbar-left">
          <button type="button" class="btn-link" id="plan-expand-all" title="Visa alla faser och aktiviteter">
            <i class="fa-solid fa-angles-down"></i> Fäll ut alla
          </button>
          <button type="button" class="btn-link" id="plan-collapse-all" title="Dölj aktiviteterna och visa bara faser">
            <i class="fa-solid fa-angles-up"></i> Fäll ihop alla
          </button>
          <div class="plan-legend" aria-label="Förklaring">
            <span><i class="legend-swatch legend-swatch-a"></i><i class="legend-swatch legend-swatch-b"></i>Färg = projekt/team</span>
            <span><i class="legend-diamond"></i>Milstolpe</span>
            <span><i class="legend-arrow fa-solid fa-arrow-right-long"></i>Beroende</span>
          </div>
        </div>

        <div class="toolbar-right">
          <div class="timeline-nav-pills" title="Bläddra i tiden">
            <button type="button" class="timeline-nav-btn" id="plan-nav-back" aria-label="Bakåt i tiden">
              <i class="fa-solid fa-chevron-left"></i>
            </button>
            <span class="timeline-nav-label">${esc(viewport.label)}</span>
            <button type="button" class="timeline-nav-btn" id="plan-nav-forward" aria-label="Framåt i tiden">
              <i class="fa-solid fa-chevron-right"></i>
            </button>
          </div>
          <button type="button" id="plan-jump-today" class="btn btn-secondary btn-compact ${isCenteredOnToday ? '' : 'btn-toggled'}" ${isCenteredOnToday ? 'disabled' : ''} title="Centrera tidslinjen på dagens datum">
            <i class="fa-solid fa-crosshairs"></i> Idag
          </button>
          <div class="zoom-switcher" title="Zooma (även Ctrl + mushjul över tidslinjen)">
            ${Object.entries(ZOOM_LABELS).map(([mode, label]) => `
              <button type="button" class="zoom-btn ${L.zoomLevel === mode ? 'active' : ''}" data-plan-zoom="${esc(mode)}">${esc(label)}</button>`).join('')}
          </div>
        </div>
      </div>` : ''}

      ${L.viewMode === 'TABLE' ? tableHtml(data, canEdit, canSeeFinanceDetails) : ganttHtml(data, canEdit, projectColorMap, teamColorMap)}

      <div class="schedule-preview" id="schedule-details" role="status"></div>

      <footer class="gantt-footer">
        <span>Visar ${tableRows.length} av ${s.projectsData.flatWorkItems.length} aktiviteter</span>
        <span role="status">${canEdit ? esc(L.saveState || 'Dra i kanten för att ändra start eller slut') : 'Läsläge · Du kan filtrera och spara din vy'}</span>
      </footer>
    </div>`;

  // ---- Wire toolbar ----
  container.querySelector('#plan-view-gantt')?.addEventListener('click', () => { L.viewMode = 'GANTT'; renderPlanView(container, { preserveScroll: true }); });
  container.querySelector('#plan-view-table')?.addEventListener('click', () => { L.viewMode = 'TABLE'; renderPlanView(container, { preserveScroll: true }); });
  container.querySelector('#plan-search')?.addEventListener('input', (e) => {
    L.searchQuery = e.target.value;
    renderPlanView(container, { preserveScroll: true });
    const el = container.querySelector('#plan-search');
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });
  container.querySelector('#plan-filter-toggle')?.addEventListener('click', () => {
    L.filtersOpen = !L.filtersOpen;
    L.openFilterKey = null;
    renderPlanView(container, { preserveScroll: true });
  });

  container.querySelector('#plan-columns-filter') && renderColumnsFilter(container, data);

  container.querySelector('#plan-add-item')?.addEventListener('click', () => openWorkItemModal(null, scopedProjects[0]?.phases?.[0]?.id));
  container.querySelector('#plan-add-phase')?.addEventListener('click', () => openPhaseModal(null, scopedProjects[0]?.id || null));
  container.querySelector('#plan-dep')?.addEventListener('click', () => openDependencyModal());
  container.querySelector('#plan-ics')?.addEventListener('click', async () => {
    try { await api.downloadMilestonesIcs(activeProjectId); }
    catch (err) { addToast(`Kunde inte hämta kalenderfilen: ${err.message}`, 'error'); }
  });

  const filterBar = container.querySelector('#plan-filter-bar');
  if (filterBar) renderFilterBar(filterBar, data);

  container.querySelector('#plan-pref-retry')?.addEventListener('click', () => {
    L.preferenceError = '';
    lastSaved = null;
    maybeSavePreferences();
    renderPlanView(container, { preserveScroll: true });
  });

  const conflictSummary = container.querySelector('.gantt-notice details > summary');
  if (conflictSummary) conflictSummary.addEventListener('click', (e) => e.preventDefault());

  // ---- Wire timeline toolbar ----
  if (L.viewMode === 'GANTT') {
    container.querySelector('#plan-expand-all')?.addEventListener('click', () => { L.collapsedProjects = {}; L.collapsedPhases = {}; renderPlanView(container, { preserveScroll: true }); });
    container.querySelector('#plan-collapse-all')?.addEventListener('click', () => {
      const allPh = {};
      s.projectsData.projects.forEach((p) => (p.phases || []).forEach((ph) => { allPh[ph.id] = true; }));
      L.collapsedProjects = {};
      L.collapsedPhases = allPh;
      renderPlanView(container, { preserveScroll: true });
    });
    container.querySelector('#plan-nav-back')?.addEventListener('click', () => shiftWindow(-1, container));
    container.querySelector('#plan-nav-forward')?.addEventListener('click', () => shiftWindow(1, container));
    container.querySelector('#plan-jump-today')?.addEventListener('click', () => { L.centerDate = todayISO(); renderPlanView(container, { preserveScroll: true }); });
    container.querySelectorAll('[data-plan-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => { if (!L.saving && !gesture) { L.zoomLevel = btn.dataset.planZoom; renderPlanView(container, { preserveScroll: true }); } });
    });
  }

  // ---- Wire table/gantt rows ----
  if (L.viewMode === 'TABLE') wireTable(container, data, canEdit);
  else wireGantt(container, data, canEdit);

  // ---- Restore scroll ----
  if (preserveScroll) {
    const tree = container.querySelector('.tree-body');
    const timeline = container.querySelector('.gantt-timeline-panel');
    if (tree && scroll.tree != null) tree.scrollTop = scroll.tree;
    if (timeline) {
      if (scroll.timelineLeft != null) timeline.scrollLeft = scroll.timelineLeft;
      if (scroll.timelineTop != null) timeline.scrollTop = scroll.timelineTop;
    }
  }

  // ---- Initial measure (so bars/header fit the viewport) ----
  const timeline = container.querySelector('.gantt-timeline-panel');
  if (timeline) {
    const w = timeline.clientWidth;
    if (w > 0 && w !== L.containerWidth) {
      L.containerWidth = w;
      setTimeout(() => { if (host) renderPlanView(host, { preserveScroll: true }); }, 0);
    }
    if (observer) observer.disconnect();
    observer = new ResizeObserver(() => {
      const nw = timeline.clientWidth;
      if (nw > 0 && nw !== L.containerWidth) {
        L.containerWidth = nw;
        renderPlanView(container, { preserveScroll: true });
      }
    });
    observer.observe(timeline);
  }

  maybeSavePreferences();
  renderTransientBox(container, data);
}

function activeFilterCount(filters) {
  return Object.values(filters).filter((value) => value !== null).length;
}

function shiftWindow(direction, container) {
  const span = ZOOM_SPAN_DAYS[L.zoomLevel];
  const step = span <= 7 ? span : Math.floor(span / 2);
  L.centerDate = addDaysISO(L.centerDate, direction * step);
  renderPlanView(container, { preserveScroll: true });
}

function openWorkItemModal(item, phaseId) {
  L.modalOpen = true;
  L.editingItem = item;
  L.selectedPhaseId = phaseId ?? null;
  openOverlay((ov, close) => renderWorkItemModal(ov, close, item, phaseId));
}

function openPhaseModal(phase, defaultProjectId) {
  L.phaseModalOpen = true;
  L.editingPhase = phase;
  L.defaultProjectId = defaultProjectId ?? null;
  openOverlay((ov, close) => renderPhaseModal(ov, close, phase, L.defaultProjectId));
}

function openDependencyModal() {
  L.depModalOpen = true;
  openOverlay((ov, close) => renderDependencyModal(ov, close));
}

// ------------------------------------------------------------------------------
// Filter bar
// ------------------------------------------------------------------------------
function renderColumnsFilter(container, data) {
  const slot = container.querySelector('#plan-columns-filter');
  if (!slot) return;
  renderCheckboxFilter(slot, {
    label: 'Kolumner',
    options: COLUMNS,
    values: L.columns,
    align: 'right',
    open: L.openFilterKey === '__columns__',
    onOpenChange: (open) => { L.openFilterKey = open ? '__columns__' : null; renderPlanView(container, { preserveScroll: true }); },
    onChange: (values) => { L.columns = values ?? COLUMNS.map((column) => column.id); renderPlanView(container, { preserveScroll: true }); }
  });
}

function renderFilterBar(bar, data) {
  bar.innerHTML = '';

  // Filters use their own sections to avoid re-rendering all options on change.
  const groups = data.filterGroups;
  groups.forEach(([key, label, options]) => {
    const slot = document.createElement('div');
    bar.appendChild(slot);
    renderCheckboxFilter(slot, {
      label,
      options,
      values: L.filters[key],
      align: 'left',
      open: L.openFilterKey === key,
      onOpenChange: (open) => { L.openFilterKey = open ? key : null; renderPlanView(host, { preserveScroll: true }); },
      onChange: (values) => {
        L.filters = { ...L.filters, [key]: values };
        renderPlanView(host, { preserveScroll: true });
      }
    });
  });

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'btn-link';
  clearBtn.innerHTML = '<i class="fa-solid fa-xmark"></i> Rensa filter';
  const active = activeFilterCount(L.filters);
  clearBtn.disabled = active === 0 && !L.searchQuery;
  clearBtn.addEventListener('click', () => { L.filters = { ...ALL_FILTERS }; L.searchQuery = ''; renderPlanView(host, { preserveScroll: true }); });
  bar.appendChild(clearBtn);
}

// ------------------------------------------------------------------------------
// Table view
// ------------------------------------------------------------------------------
function tableHtml(data, canEdit, canSeeFinanceDetails) {
  const { tableRows, conflicts, conflictIds, conflictedItems } = data;
  const s = getState();
  return `
    <div class="plan-table-wrapper">
      <table class="plan-table">
        <thead>
          <tr>
            <th class="pt-name">Aktivitet</th>
            <th class="pt-date">Start</th>
            <th class="pt-date">Slut</th>
            <th class="pt-num">Klart</th>
            <th class="pt-person">Ansvarig</th>
            <th class="pt-team">Team</th>
            ${canSeeFinanceDetails ? '<th class="pt-num">Budget</th>' : ''}
            <th class="pt-num">Resursbehov (h)</th>
            <th class="pt-status">Status</th>
            <th class="pt-deps">Beror på</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows.length === 0 ? `
            <tr><td colspan="${canSeeFinanceDetails ? 10 : 9}" class="pt-empty">Inga aktiviteter matchar filtren. Prova att rensa filtren.</td></tr>` : ''}
          ${tableRows.map(({ project, phase, item }) => {
            const teams = [...new Set((item.assignments || []).map((a) => a.team_name).filter(Boolean))];
            const predecessors = (item.dependencies || [])
              .map((depId) => s.projectsData.flatWorkItems.find((i) => i.id === depId)?.name)
              .filter(Boolean);
            const rowConflict = conflictedItems.has(item.id);
            const statusMeta = item.status;
            return `
              <tr class="${rowConflict ? 'pt-conflict' : ''}" data-table-item-id="${esc(item.id)}" title="${canEdit ? 'Klicka för att redigera aktiviteten' : ''}">
                <td class="pt-name">
                  <span class="pt-name-cell">
                    ${item.is_milestone
                      ? `<i class="fa-solid fa-diamond table-milestone-icon" title="Milstolpe"></i>`
                      : `<i class="fa-solid fa-check-circle table-task-icon"></i>`}
                    <span class="pt-name-text">
                      <span class="pt-item-name">${esc(item.name)}</span>
                      <span class="pt-item-phase">${esc(project.name)} / ${esc(phase.name)}</span>
                    </span>
                  </span>
                </td>
                <td class="pt-date">${esc(formatShortDate(item.start_date))}</td>
                <td class="pt-date">${item.is_milestone ? '–' : esc(formatShortDate(item.end_date))}</td>
                <td class="pt-num">${item.is_milestone ? (item.milestone_status === 'DONE' ? 'Klar' : 'Ej påbörjad') : `${item.progress || 0}%`}</td>
                <td class="pt-person">${esc(item.primaryAssignee || '–')}</td>
                <td class="pt-team">${esc(teams.length > 0 ? teams.join(', ') : '–')}</td>
                ${canSeeFinanceDetails ? `<td class="pt-num">${esc(formatMoney(Number(item.budget) || 0))}</td>` : ''}
                <td class="pt-num">${esc(String(item.allocatedHours || 0))}</td>
                <td class="pt-status"><span class="badge badge-${esc(normalizeStatus(statusMeta).toLowerCase())}">${esc(STATUS_LABELS[normalizeStatus(statusMeta)])}</span></td>
                <td class="pt-deps">${esc(predecessors.length > 0 ? predecessors.join(', ') : '–')}</td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}

function wireTable(container, data, canEdit) {
  const s = getState();
  container.querySelectorAll('[data-table-item-id]').forEach((row) => {
    const item = s.projectsData.flatWorkItems.find((i) => i.id === row.dataset.tableItemId);
    if (!item) return;
    row.addEventListener('click', (e) => {
      if (!canEdit || suppressClick) return;
      openWorkItemModal(item, item.phase_id);
    });
  });
}

// ------------------------------------------------------------------------------
// Gantt view
// ------------------------------------------------------------------------------
function ganttHtml(data, canEdit, projectColorMap, teamColorMap) {
  const { visibleRows, viewport, today, todayCoords, todayCenterPct, innerWidthPx, fine, filteredProjects, conflicts, conflictIds, conflictedItems, itemMap } = data;
  const isOverflow = innerWidthPx > L.containerWidth;

  const treeRows = visibleRows.map((row) => {
    const isSelected = L.selectedItemId === row.id;
    if (row.type === 'project') {
      const p = row.data;
      return `
        <div class="tree-row tree-row-project ${isSelected ? 'selected' : ''}" data-tree-row-id="${esc(row.id)}">
          <span class="tree-expander" data-expander-id="${esc(p.id)}" title="${row.isExpanded ? 'Fäll ihop' : 'Fäll ut'}">
            <i class="fa-solid fa-chevron-${row.isExpanded ? 'down' : 'right'}"></i>
          </span>
          <div class="tree-name-wrapper">
            <i class="fa-solid fa-folder tree-icon-project"></i>
            <span class="tree-name-text" title="${esc(p.name)}">${esc(p.name)}</span>
          </div>
          <div class="tree-meta-state">${getStatusDot(p.status)}</div>
          <div class="tree-meta-dates">${esc(formatShortDate(p.computedStartDate || p.start_date))} – ${esc(formatShortDate(p.computedEndDate || p.end_date))}</div>
          <div class="tree-meta-assignee">
            <span class="avatar" title="Projektägare: ${esc(p.owner_name || 'ej satt')}">${esc(p.owner_avatar || '–')}</span>
          </div>
          <span class="tree-row-actions"></span>
        </div>`;
    }
    if (row.type === 'phase') {
      const ph = row.data;
      return `
        <div class="tree-row tree-row-phase ${isSelected ? 'selected' : ''}" data-tree-row-id="${esc(row.id)}">
          <span class="tree-indent-1"></span>
          <span class="tree-expander" data-expander-id="${esc(ph.id)}" title="${row.isExpanded ? 'Fäll ihop' : 'Fäll ut'}">
            <i class="fa-solid fa-chevron-${row.isExpanded ? 'down' : 'right'}"></i>
          </span>
          <div class="tree-name-wrapper">
            <i class="fa-solid fa-layer-group tree-icon-phase"></i>
            <span class="tree-name-text" title="${esc(ph.name)}">${esc(ph.name)}</span>
          </div>
          <div class="tree-meta-state">${getStatusDot(ph.status)}</div>
          <div class="tree-meta-dates">${esc(formatShortDate(ph.computedStartDate || ph.start_date))} – ${esc(formatShortDate(ph.computedEndDate || ph.end_date))}</div>
          <div class="tree-meta-assignee">
            <span class="tree-count" title="${ph.workItemsCount || 0} aktiviteter i fasen">${ph.workItemsCount || 0} st</span>
          </div>
          ${canEdit ? `<span class="tree-row-actions">
            <button type="button" class="tree-row-action" data-phase-add="${esc(ph.id)}" title="Lägg till aktivitet i fasen">
              <i class="fa-solid fa-plus"></i>
            </button>
            <button type="button" class="tree-row-action" data-phase-edit="${esc(ph.id)}" title="Redigera fas">
              <i class="fa-solid fa-pen"></i>
            </button>
          </span>` : ''}
        </div>`;
    }
    const item = row.data;
    return `
      <div class="tree-row tree-row-item ${isSelected ? 'selected' : ''}" data-tree-row-id="${esc(row.id)}">
        <span class="tree-indent-2"></span>
        <div class="tree-name-wrapper">
          <i class="fa-solid ${item.is_milestone ? 'fa-diamond tree-icon-milestone' : 'fa-circle-check tree-icon-item'}" title="${item.is_milestone ? 'Milstolpe' : 'Aktivitet'}"></i>
          <span class="tree-name-text" title="${esc(item.name)}">${esc(item.name)}</span>
        </div>
        <div class="tree-meta-state">${getStatusDot(item.status)}</div>
        <div class="tree-meta-dates">
          ${item.is_milestone
            ? esc(formatShortDate(item.start_date))
            : `${esc(formatShortDate(item.start_date))} – ${esc(formatShortDate(item.end_date))}`}
        </div>
        <div class="tree-meta-assignee">
          ${item.primaryAssignee
            ? `<span class="avatar" title="Ansvarig: ${esc(item.primaryAssignee)}">${esc(item.avatar || '?')}</span>`
            : `<span class="tree-count" title="Ingen ansvarig ännu">–</span>`}
        </div>
        ${canEdit ? `<span class="tree-row-actions">
          <button type="button" class="tree-row-action" data-item-edit="${esc(item.id)}" title="Redigera">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button type="button" class="tree-row-action tree-row-action-danger" data-item-delete="${esc(item.id)}" title="Ta bort">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </span>` : ''}
      </div>`;
  }).join('');

  const timelineRows = visibleRows.map((row) => {
    if (row.type === 'project') {
      const p = row.data;
      const coords = calculateFitCoordinates(p.computedStartDate || p.start_date, p.computedEndDate || p.end_date, viewport.startDate, viewport.totalDays);
      if (!coords.isVisible) return `<div class="timeline-row"></div>`;
      return `
        <div class="timeline-row">
          <div class="gantt-bracket-project"
            data-bar-left="${coords.leftPct}" data-bar-width="${coords.widthPct}" data-bar-top="8px"
            data-bar-color="${esc(projectColorMap[p.id] || paletteColor(0))}"
            title="${esc(`${p.name}\nStatus: ${STATUS_LABELS[normalizeStatus(p.status)]}\nKlart: ${p.computedProgress || 0}%`)}"></div>
        </div>`;
    }
    if (row.type === 'phase') {
      const ph = row.data;
      const coords = calculateFitCoordinates(ph.computedStartDate || ph.start_date, ph.computedEndDate || ph.end_date, viewport.startDate, viewport.totalDays);
      if (!coords.isVisible) return `<div class="timeline-row"></div>`;
      return `
        <div class="timeline-row">
          <div class="gantt-bracket-phase"
            data-bar-left="${coords.leftPct}" data-bar-width="${coords.widthPct}" data-bar-top="10px"
            data-bar-color="${esc(projectColorMap[row.projectId] || paletteColor(0))}"
            title="${esc(`${ph.name}\nStatus: ${STATUS_LABELS[normalizeStatus(ph.status)]}\nKlart: ${ph.computedProgress || 0}%`)}"></div>
        </div>`;
    }

    const item = itemMap.get(row.id) || row.data;
    const dragging = L.drag?.id === item.id;
    const hasConflict = conflictedItems.has(item.id);
    const dragClasses = `${canEdit ? 'schedule-editable' : 'schedule-readonly'} ${dragging ? 'schedule-dragging' : ''} ${hasConflict ? 'schedule-conflict' : ''}`;
    const coords = calculateFitCoordinates(item.start_date, item.end_date, viewport.startDate, viewport.totalDays);
    if (!coords.isVisible && !dragging) return `<div class="timeline-row"></div>`;

    if (item.is_milestone) {
      return `
        <div class="timeline-row">
          <div class="gantt-milestone-diamond ${getMilestoneClass(item)} ${dragClasses}"
            data-item-id="${esc(item.id)}" data-bar-left="${coords.leftPct}" data-bar-top="7px"
            title="${esc(item.name)}"></div>
        </div>`;
    }

    const barColor = getBarColor(item, row.projectId, data);

    return `
      <div class="timeline-row">
        <div class="gantt-bar-item ${dragClasses}"
          data-item-id="${esc(item.id)}"
          data-bar-left="${coords.leftPct}" data-bar-width="${coords.widthPct}" data-bar-top="5px"
          data-bar-color="${esc(barColor)}" data-bar-color-light="${esc(shade(barColor, 0.18))}"
          title="${esc(item.name)}">
          <div class="gantt-bar-progress" data-progress="${esc(String(item.progress || 0))}"></div>
          <span class="gantt-bar-label">${esc(item.name)}</span>
          ${canEdit ? `
            <span class="schedule-handle schedule-handle-start" data-handle-id="${esc(item.id)}" data-handle-mode="start"></span>
            <span class="schedule-handle schedule-handle-end" data-handle-id="${esc(item.id)}" data-handle-mode="end"></span>` : ''}
        </div>
      </div>`;
  }).join('');

  const dependencyLines = buildDependencyLines(data);
  const dependencySvg = dependencyLines.map((line) => {
    const pathD = `M ${line.startX} ${line.startY} C ${line.startX + 24} ${line.startY}, ${line.endX - 24} ${line.endY}, ${line.endX} ${line.endY}`;
    return `<path d="${pathD}" class="dependency-line ${conflictIds.has(line.id) ? 'dependency-conflict' : ''}" markerEnd="url(#arrow)"></path>`;
  }).join('');

  const topCells = viewport.topHeader.map((th, idx) => `<div class="timeline-header-top-cell" data-flex="${esc(String(th.flex))}">${esc(th.name)}</div>`).join('');
  const bottomCells = viewport.bottomHeader.map((bh, idx) => `
    <div class="timeline-header-bottom-cell ${bh.current ? 'is-current' : ''}" data-flex="${esc(String(bh.flex))}">
      <span>${esc(bh.name)}</span>
      ${bh.sub ? `<span class="timeline-header-sub">${esc(bh.sub)}</span>` : ''}
    </div>`).join('');
  const gridCells = viewport.bottomHeader.map((bh, idx) => `<div class="grid-column-cell ${bh.current ? 'grid-column-current' : ''}" data-flex="${esc(String(bh.flex))}"></div>`).join('');

  return `
    <div class="gantt-split-pane">
      <div class="gantt-tree-panel" data-columns="${esc(L.columns.join(' '))}" ${isOverflow ? 'data-timeline-overflow="true"' : ''}>
        <div class="tree-header-row">
          <span class="tree-header-col-name" title="Klicka på pilen för att fälla ut/ihop. Dubbelklicka på en rad för att redigera.">Projekt / fas / aktivitet</span>
          <span class="tree-header-col-state">Status</span>
          <span class="tree-header-col-dates">Period</span>
          <span class="tree-header-col-assignee">Ansvarig</span>
        </div>
        <div class="tree-body">
          ${visibleRows.length === 0 ? `
            <div class="tree-empty">
              <i class="fa-solid fa-magnifying-glass"></i>
              <p>Inga rader matchar sökningen eller filtren.</p>
              <button type="button" class="btn btn-secondary btn-compact" id="plan-empty-clear">Rensa filter</button>
            </div>` : ''}
          ${treeRows}
        </div>
      </div>

      <div class="gantt-timeline-panel ${fine ? 'gantt-timeline-hourly' : ''}">
        <div class="timeline-inner-container" data-inner-width="${innerWidthPx ? Math.round(innerWidthPx) : ''}">
          <div class="timeline-header">
            <div class="timeline-header-top">${topCells}</div>
            <div class="timeline-header-bottom">${bottomCells}</div>
          </div>
          <div class="timeline-grid-lines">
            ${gridCells}
            ${todayCoords.isVisible ? `<div class="today-marker" data-today-left="${todayCenterPct}"></div>` : ''}
          </div>
          <svg class="gantt-svg-overlay">
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke"></path>
              </marker>
            </defs>
            ${dependencySvg}
          </svg>
          <div class="timeline-rows-container">${timelineRows}</div>
        </div>
      </div>
    </div>`;
}

function buildDependencyLines(data) {
  const { visibleRows, itemMap, viewport, innerWidthPx } = data;
  const rowPositions = {};
  visibleRows.forEach((row, index) => { rowPositions[row.id] = index; });

  const lines = [];
  const s = getState();
  s.projectsData.dependencies.forEach((dep) => {
    const predRowIdx = rowPositions[dep.predecessor_id];
    const succRowIdx = rowPositions[dep.successor_id];
    if (predRowIdx === undefined || succRowIdx === undefined) return;
    const predItem = itemMap.get(dep.predecessor_id);
    const succItem = itemMap.get(dep.successor_id);
    if (!predItem || !succItem) return;
    const predCoords = calculateFitCoordinates(predItem.start_date, predItem.end_date, viewport.startDate, viewport.totalDays);
    const succCoords = calculateFitCoordinates(succItem.start_date, succItem.end_date, viewport.startDate, viewport.totalDays);
    if (!(predCoords.isVisible || succCoords.isVisible) || innerWidthPx <= 0) return;
    const startX = (predCoords.leftPct + (predItem.is_milestone ? 0 : predCoords.widthPct)) / 100 * innerWidthPx;
    const startY = predRowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
    const endX = (Math.max(0, Math.min(100, succCoords.leftPct)) / 100) * innerWidthPx;
    const endY = succRowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
    lines.push({ id: dep.id, startX, startY, endX, endY, type: dep.type });
  });
  return lines;
}

// ------------------------------------------------------------------------------
// Gantt wiring
// ------------------------------------------------------------------------------
function wireGantt(container, data, canEdit) {
  const s = getState();

  // Apply dynamic inline-style-like values via element.style (native, no inline style attrs)
  container.querySelectorAll('[data-bar-left]').forEach((el) => {
    const left = parseFloat(el.dataset.barLeft);
    const width = el.dataset.barWidth != null ? parseFloat(el.dataset.barWidth) : null;
    const top = el.dataset.barTop;
    const color = el.dataset.barColor;
    const colorLight = el.dataset.barColorLight;
    if (el.classList.contains('gantt-milestone-diamond')) {
      el.style.left = `calc(${left}% - 8px)`;
    } else {
      el.style.left = `${left}%`;
      if (width != null) el.style.width = `max(8px, ${width}%)`;
    }
    if (top) el.style.top = top;
    if (color) el.style.setProperty('--bar-color', color);
    if (colorLight) el.style.setProperty('--bar-color-light', colorLight);
  });
  container.querySelectorAll('.gantt-bar-progress[data-progress]').forEach((el) => {
    el.style.width = `${parseFloat(el.dataset.progress) || 0}%`;
  });
  container.querySelectorAll('[data-flex]').forEach((el) => {
    el.style.flex = el.dataset.flex;
  });
  const todayMarker = container.querySelector('.today-marker[data-today-left]');
  if (todayMarker) todayMarker.style.left = `${todayMarker.dataset.todayLeft}%`;

  const inner = container.querySelector('.timeline-inner-container');
  if (inner) inner.style.width = inner.dataset.innerWidth ? `${inner.dataset.innerWidth}px` : '100%';

  const tree = container.querySelector('.tree-body');
  const timeline = container.querySelector('.gantt-timeline-panel');

  // Scroll sync
  if (tree) tree.addEventListener('scroll', (e) => { if (timeline) timeline.scrollTop = e.target.scrollTop; });
  if (timeline) timeline.addEventListener('scroll', (e) => { if (tree) tree.scrollTop = e.target.scrollTop; });

  // Tree rows
  container.querySelectorAll('[data-tree-row-id]').forEach((rowEl) => {
    const rowId = rowEl.dataset.treeRowId;
    const row = data.visibleRows.find((r) => r.id === rowId);
    if (!row) return;
    rowEl.addEventListener('click', () => { L.selectedItemId = row.id; renderPlanView(container, { preserveScroll: true }); });
    if (row.type === 'project' || row.type === 'phase') {
      rowEl.querySelector('[data-expander-id]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = rowEl.querySelector('[data-expander-id]').dataset.expanderId;
        if (row.type === 'project') L.collapsedProjects = { ...L.collapsedProjects, [id]: !L.collapsedProjects[id] };
        if (row.type === 'phase') L.collapsedPhases = { ...L.collapsedPhases, [id]: !L.collapsedPhases[id] };
        renderPlanView(container, { preserveScroll: true });
      });
    }
    if (row.type === 'phase') {
      rowEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (!canEdit) return;
        openPhaseModal(row.data, row.projectId);
      });
      rowEl.querySelector('[data-phase-add]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openWorkItemModal(null, row.data.id);
      });
      rowEl.querySelector('[data-phase-edit]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canEdit) return;
        openPhaseModal(row.data, row.projectId);
      });
    }
    if (row.type === 'item') {
      rowEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (!canEdit || suppressClick) return;
        openWorkItemModal(row.data, row.data.phase_id);
      });
      rowEl.querySelector('[data-item-edit]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canEdit) return;
        openWorkItemModal(row.data, row.data.phase_id);
      });
      rowEl.querySelector('[data-item-delete]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        handleDeleteItem(row.data, container);
      });
    }
  });

  container.querySelector('#plan-empty-clear')?.addEventListener('click', () => {
    L.filters = { ...ALL_FILTERS };
    L.searchQuery = '';
    renderPlanView(container, { preserveScroll: true });
  });

  // Timeline panel wheel zoom
  if (timeline) {
    timeline.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || e.deltaY === 0 || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      if (gesture || L.saving) return;
      const idx = ZOOMS.indexOf(L.zoomLevel);
      const next = e.deltaY > 0 ? Math.min(ZOOMS.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (ZOOMS[next] !== L.zoomLevel) { L.zoomLevel = ZOOMS[next]; renderPlanView(container, { preserveScroll: true }); }
    }, { passive: false });
  }

  // Item bars: create per-interaction and wire
  container.querySelectorAll('.timeline-rows-container [data-item-id]').forEach((bar) => {
    const item = data.itemMap.get(bar.dataset.itemId) || data.visibleRows.find((r) => r.type === 'item' && r.id === bar.dataset.itemId)?.data;
    if (!item) return;

    const isMilestone = Boolean(item.is_milestone);
    bar.setAttribute('role', canEdit ? 'button' : 'img');
    bar.setAttribute('tabindex', '0');
    bar.setAttribute('aria-label', item.is_milestone ? `Milstolpe: ${item.name}` : `Aktivitet: ${item.name}`);

    bar.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') {
        L.hoveredItemId = item.id;
        wireBarDescribedBy(bar, data, item);
        renderTransientBox(container, data);
      }
    });
    bar.addEventListener('pointerleave', (e) => {
      if (e.buttons && itemPress?.id === item.id) itemPress.moved = true;
      L.hoveredItemId = null;
      bar.removeAttribute('aria-describedby');
      renderTransientBox(container, data);
    });
    bar.addEventListener('focus', (e) => {
      if (bar.matches(':focus-visible')) {
        L.focusedItemId = item.id;
        wireBarDescribedBy(bar, data, item);
        renderTransientBox(container, data);
      }
    });
    bar.addEventListener('blur', () => { L.focusedItemId = null; bar.removeAttribute('aria-describedby'); renderTransientBox(container, data); });
    bar.addEventListener('pointerdown', (e) => {
      if (e.button === 0) itemPress = { id: item.id, x: e.clientX, y: e.clientY, moved: false };
    });
    bar.addEventListener('pointermove', (e) => {
      const press = itemPress;
      if (e.buttons && press?.id === item.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 4) press.moved = true;
    });
    bar.addEventListener('click', (e) => {
      const press = itemPress;
      itemPress = null;
      if (!e.detail || press?.id !== item.id || !press.moved) handleEditItem(item, e);
    });
    bar.addEventListener('keydown', (e) => {
      if (canEdit && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        handleEditItem(item, e);
      }
    });
  });

  // Resize handles
  container.querySelectorAll('[data-handle-id]').forEach((handle) => {
    const item = data.itemMap.get(handle.dataset.handleId) || data.visibleRows.find((r) => r.type === 'item' && r.id === handle.dataset.handleId)?.data;
    if (!item) return;
    const mode = handle.dataset.handleMode;

    handle.addEventListener('pointerdown', (e) => startResize(e, item, mode, container, data));
    handle.addEventListener('pointermove', (e) => moveDrag(e, container, data));
    handle.addEventListener('pointerup', (e) => finishDrag(e, container, data));
    handle.addEventListener('pointercancel', (e) => finishDrag(e, container, data));
    handle.addEventListener('lostpointercapture', (e) => finishDrag(e, container, data));
    handle.addEventListener('click', (e) => e.stopPropagation());
  });

  // Dynamic width pass — second render not needed (done in innerHTML build)
}

function wireBarDescribedBy(bar, data, item) {
  const inspected = L.hoveredItemId ?? L.focusedItemId;
  const inspectedItem = inspected && data.visibleRows.some((row) => row.type === 'item' && row.id === inspected)
    ? data.itemMap.get(inspected)
    : null;
  if (!L.drag && inspectedItem?.id === item.id) {
    bar.setAttribute('aria-describedby', 'schedule-item-details');
  } else {
    bar.removeAttribute('aria-describedby');
  }
}

function handleEditItem(item, e) {
  e.stopPropagation();
  if (!getDerived().canEditActivities || suppressClick) return;
  openWorkItemModal(item, item.phase_id);
}

async function handleDeleteItem(item, container) {
  if (!window.confirm(`Ta bort "${item.name}"? Detta kan inte ångras.`)) return;
  try {
    await api.deleteWorkItem(item.id);
    addToast('Aktiviteten togs bort.', 'success');
    await refreshAll();
  } catch (err) {
    addToast(err.message, 'error');
  }
}

// ------------------------------------------------------------------------------
// Drag / resize
// ------------------------------------------------------------------------------
function startResize(event, item, mode, container, data) {
  if (!getDerived().canEditActivities || L.saving || gesture || event.button !== 0) return;
  event.stopPropagation();
  event.currentTarget.setPointerCapture(event.pointerId);
  const timeline = container.querySelector('.gantt-timeline-panel');
  gesture = { item, mode, pointerId: event.pointerId, x: event.clientX, scroll: timeline.scrollLeft, moved: false, dates: null };
  L.selectedItemId = item.id;
}

function moveDrag(event, container, data) {
  const current = gesture;
  if (!current || current.cancelled || current.pointerId !== event.pointerId) return;
  const timeline = container.querySelector('.gantt-timeline-panel');
  const delta = event.clientX - current.x + timeline.scrollLeft - current.scroll;
  if (Math.abs(delta) < 4 && !current.moved) return;
  current.moved = true;
  const fine = data.fine;
  const step = fine ? 15 * 60000 : DAY;
  const amount = Math.round(delta / data.innerWidthPx * data.viewport.totalDays * DAY / step) * step;
  if (amount === 0) {
    current.dates = null;
    L.drag = null;
    renderTransientBox(container, data);
    return;
  }
  try {
    const dates = shiftSchedule(current.item, amount, current.mode, fine || !isDateOnly(current.item.start_date));
    const error = validSchedule(dates.start_date, dates.end_date);
    if (error) {
      current.dates = null;
      L.drag = { id: current.item.id, item: current.item, dates: null, error };
    } else {
      current.dates = dates;
      L.drag = { id: current.item.id, item: current.item, dates, error: null };
    }
    applyDragPatch(container, data);
  } catch (error) {
    current.dates = null;
    L.drag = { id: current.item.id, item: current.item, dates: null, error: error.message };
    applyDragPatch(container, data);
  }
}

async function finishDrag(event, container, data) {
  const current = gesture;
  if (!current || current.pointerId !== event.pointerId) return;
  gesture = null;
  suppressClick = current.moved;
  if (current.moved) setTimeout(() => { suppressClick = false; }, 0);
  restoreDragBars(container);
  if (!current.dates || event.type !== 'pointerup') {
    L.drag = null;
    renderTransientBox(container, data);
    return;
  }
  const original = current.item;
  const dates = current.dates;
  L.saving = true;
  L.saveState = 'Sparar…';
  L.drag = null;
  renderPlanView(container, { preserveScroll: true });
  try {
    const result = await api.updateSchedule(original.id, {
      ...dates,
      expected_start: original.start_date,
      expected_end: original.end_date
    });
    await refreshProjects();
    L.saveState = 'Sparat';
    if (result.conflicts.some((dep) => dep.predecessor_id === original.id || dep.successor_id === original.id)) {
      addToast('Ändringen sparades. Kontrollera markerade beroendekonflikter.', 'warning');
    }
  } catch (error) {
    L.saveState = 'Kunde inte spara';
    addToast(error.message, 'error');
    if (error.status === 409) await refreshProjects().catch(() => {});
  } finally {
    L.saving = false;
    L.drag = null;
    if (host === container) renderTransientBox(container, data);
  }
}

// alias for Escape handlers
function handleDeleteItemWrapper() {}
