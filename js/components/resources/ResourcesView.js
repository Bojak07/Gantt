// Ports src/components/resources/ResourcesView.jsx.
// Module-level L persists view state across store-driven re-renders; modals
// live in the overlay root so they survive re-renders.
import { MONTH_NAMES } from '../../utils/dateUtils.js';
import { summarizePersonForMonths, utilizationClass } from '../../utils/resourceMetrics.js';
import { api } from '../../services/api.js';
import { getState, getDerived, refreshAll, addToast } from '../../state/store.js';
import { renderCheckboxFilter } from '../plan/CheckboxFilter.js';
import { openOverlay } from '../../state/overlay.js';
import { renderCapacityModal } from './CapacityModal.js';
import { renderPersonModal } from './PersonModal.js';
import { renderTeamModal } from './TeamModal.js';
import { esc } from '../../utils/dom.js';

const EMPTY_RESOURCE_FILTERS = { domains: null, tribes: null, teams: null };

/**
 * Day-based monthly capacity math — pure client-side replica of the
 * authoritative server implementation in server/services/calculations.js.
 * Capacity = (weeklyHours / 5) * workingDays (Mon–Fri only), NOT a flat 160h.
 */
function getWorkingDaysInMonth(year, month) {
  // month is 1-indexed (1 = Jan)
  const daysInMonth = new Date(year, month, 0).getDate();
  let workingDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) workingDays++;
  }
  return workingDays;
}

function getDynamicMonthlyCapacity(year, month, weeklyHours = 40) {
  const workingDays = getWorkingDaysInMonth(year, month);
  return Math.round((weeklyHours / 5) * workingDays * 10) / 10;
}

const L = {
  viewMode: 'people', // 'people' | 'squads' | 'chart'
  filters: { ...EMPTY_RESOURCE_FILTERS },
  filtersOpen: false,
  searchQuery: '',
  quarterFocus: `Q${Math.floor(new Date().getMonth() / 3) + 1}`,
  expandedPersonId: null,
  deleteTarget: null, // { kind: 'person' | 'team', id, name }
  deleting: false,
  openFilterKey: null
};

let host = null;
let bound = false;

function bindGlobalOnce() {
  if (bound) return;
  bound = true;

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (L.openFilterKey != null) {
      L.openFilterKey = null;
      closeOpenFilterMenus();
    }
  });

  // One global outside-click close for filter menus (parent owns open state).
  document.addEventListener('pointerdown', (event) => {
    if (L.openFilterKey == null) return;
    if (event.target.closest('.gp-filter')) return;
    L.openFilterKey = null;
    closeOpenFilterMenus();
  });
}

// Hide the open filter menu without a full re-render (keeps focus where it is).
function closeOpenFilterMenus() {
  host?.querySelectorAll('.gp-filter-menu').forEach((menu) => menu.remove());
  host?.querySelectorAll('.gp-filter-button[aria-expanded="true"]').forEach((btn) => btn.setAttribute('aria-expanded', 'false'));
}

// ----- Filters ---------------------------------------------------------------

function clearFilters() {
  L.filters = { ...EMPTY_RESOURCE_FILTERS };
  L.searchQuery = '';
  L.openFilterKey = null;
  renderResourcesView(host, { preserveScroll: true });
}

// ----- Modals ----------------------------------------------------------------

function openCapacityModal(person, month, currentHours, weeklyHours) {
  openOverlay((ov, close) => renderCapacityModal(ov, close, {
    personId: person.id,
    personName: person.name,
    month,
    currentHours,
    weeklyHours
  }));
}

function openPersonModal(mode, person) {
  // JSX: create mode prefills the team when exactly one team filter is active.
  const prefillTeamId = mode === 'create' && L.filters.teams?.length === 1 ? L.filters.teams[0] : '';
  openOverlay((ov, close) => renderPersonModal(ov, close, person, { teamId: prefillTeamId }));
}

function openTeamModal(mode, team) {
  // JSX: create mode prefills the tribe when exactly one tribe filter is active.
  const prefillTribeId = mode === 'create' && L.filters.tribes?.length === 1 ? L.filters.tribes[0] : '';
  openOverlay((ov, close) => renderTeamModal(ov, close, team, prefillTribeId));
}

function requestDeletePerson(person) {
  L.deleteTarget = { kind: 'person', id: person.id, name: person.name };
  renderResourcesView(host, { preserveScroll: true });
}

function requestDeleteTeam(team) {
  L.deleteTarget = { kind: 'team', id: team.id, name: team.name };
  renderResourcesView(host, { preserveScroll: true });
}

async function handleConfirmDelete() {
  if (!L.deleteTarget || L.deleting) return;
  L.deleting = true;
  renderResourcesView(host, { preserveScroll: true });
  try {
    if (L.deleteTarget.kind === 'person') {
      await api.deletePerson(L.deleteTarget.id);
    } else {
      await api.deleteTeam(L.deleteTarget.id);
    }
    addToast(`${L.deleteTarget.name} deleted`, 'success');
    L.deleteTarget = null;
    await refreshAll();
  } catch (err) {
    addToast(err.message, 'error');
  } finally {
    L.deleting = false;
    renderResourcesView(host, { preserveScroll: true });
  }
}

// ----- Render ----------------------------------------------------------------

export function renderResourcesView(container, { preserveScroll = false } = {}) {
  host = container;
  bindGlobalOnce();

  const s = getState();
  const derived = getDerived();
  const canEdit = derived.canManageResources;
  const capacityData = s.capacityData;
  const hierarchyData = s.hierarchyData;

  if (!capacityData) {
    container.innerHTML = '<div class="resources-view-container"><div class="resources-loading">Loading resource capacity analytics...</div></div>';
    return;
  }

  // ----- Derived data (mirrors ResourcesView.jsx) -----
  const filters = L.filters;

  const availableTribes = filters.domains === null
    ? hierarchyData.tribes
    : hierarchyData.tribes.filter((tribe) => filters.domains.includes(tribe.domain_id));

  const availableTeams = (() => {
    const availableTribeIds = new Set(availableTribes
      .filter((tribe) => filters.tribes === null || filters.tribes.includes(tribe.id))
      .map((tribe) => tribe.id));
    return hierarchyData.teams.filter((team) => {
      if (!team.tribe_id) return filters.domains === null && filters.tribes === null;
      return availableTribeIds.has(team.tribe_id);
    });
  })();

  const tribeNameById = new Map(hierarchyData.tribes.map((tribe) => [tribe.id, tribe.name]));

  const filteredTeamAggregates = Object.values(capacityData.teamAggregates || {}).filter((team) => {
    if (team.id === 'unassigned-team') {
      return filters.domains === null && filters.tribes === null && filters.teams === null;
    }
    const availableTeamIds = new Set(availableTeams.map((team) => team.id));
    if (!availableTeamIds.has(team.id)) return false;
    return filters.teams === null || filters.teams.includes(team.id);
  });

  const visibleMonths = (() => {
    if (!capacityData?.months) return [];
    switch (L.quarterFocus) {
      case 'Q1': return capacityData.months.slice(0, 3);
      case 'Q2': return capacityData.months.slice(3, 6);
      case 'Q3': return capacityData.months.slice(6, 9);
      case 'Q4': return capacityData.months.slice(9, 12);
      case 'ALL':
      default: return capacityData.months;
    }
  })();

  const year = capacityData?.months?.[0]?.slice(0, 4);
  const periodLabel = `${L.quarterFocus === 'ALL' ? 'Hela året' : L.quarterFocus} ${year || ''}`.trim();
  const activeFilterCount = Object.values(filters).filter((value) => value !== null).length;
  const filterGroups = [
    ['domains', 'Domän', hierarchyData.domains],
    ['tribes', 'Tribe', availableTribes],
    ['teams', 'Team', availableTeams]
  ];

  const monthCapacityContext = visibleMonths.map((m) => {
    const [yy, mm] = m.split('-').map(Number);
    return {
      month: m,
      label: MONTH_NAMES[mm - 1],
      workingDays: getWorkingDaysInMonth(yy, mm),
      baseline40: getDynamicMonthlyCapacity(yy, mm, 40)
    };
  });

  const searchQuery = L.searchQuery;
  const filteredPeople = (capacityData.peopleMetrics || []).filter((pm) => {
    const p = pm.person;
    if (filters.domains !== null && !filters.domains.includes(p.domain_id)) return false;
    if (filters.tribes !== null && !filters.tribes.includes(p.tribe_id)) return false;
    if (filters.teams !== null && !filters.teams.includes(p.team_id)) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const matchName = (p.name || '').toLowerCase().includes(query);
      const matchRole = (p.role || '').toLowerCase().includes(query);
      const matchTeam = (p.team_name || '').toLowerCase().includes(query);
      if (!matchName && !matchRole && !matchTeam) return false;
    }
    return true;
  });

  const filteredPortfolioMonthlyData = Object.fromEntries(
    visibleMonths.map((month) => {
      const totals = filteredPeople.reduce((sum, person) => {
        const monthData = person.monthlyData[month];
        if (!monthData) return sum;
        sum.capacity += monthData.capacityHours;
        sum.demand += monthData.demandHours;
        return sum;
      }, { capacity: 0, demand: 0 });
      return [month, {
        ...totals,
        utilizationPct: totals.capacity > 0 ? Math.round((totals.demand / totals.capacity) * 100) : 0
      }];
    })
  );

  const periodPeople = filteredPeople.map((pm) => ({
    ...pm,
    periodSummary: summarizePersonForMonths(pm, visibleMonths)
  }));

  const sortedPeople = [...periodPeople].sort((a, b) =>
    b.periodSummary.maxMonthlyUtilizationPct - a.periodSummary.maxMonthlyUtilizationPct
    || a.person.name.localeCompare(b.person.name)
  );

  const attentionItems = (() => {
    const overbooked = periodPeople.flatMap((pm) =>
      visibleMonths
        .filter((month) => pm.monthlyData[month]?.utilizationPct > 100)
        .map((month) => ({
          person: pm.person,
          period: month,
          utilizationPct: pm.monthlyData[month].utilizationPct,
          demandHours: pm.monthlyData[month].demandHours,
          capacityHours: pm.monthlyData[month].capacityHours,
          category: 'overbooked'
        }))
    ).sort((a, b) => b.utilizationPct - a.utilizationPct);

    if (overbooked.length > 0) return overbooked.slice(0, 5);

    return periodPeople
      .filter((pm) => pm.periodSummary.underutilized)
      .sort((a, b) => a.periodSummary.utilizationPct - b.periodSummary.utilizationPct)
      .slice(0, 5)
      .map((pm) => ({
        person: pm.person,
        period: null,
        utilizationPct: pm.periodSummary.utilizationPct,
        demandHours: pm.periodSummary.totalDemand,
        capacityHours: pm.periodSummary.totalCapacity,
        category: 'underutilized'
      }));
  })();

  const summaryMetrics = (() => {
    const totalCap = periodPeople.reduce((sum, pm) => sum + pm.periodSummary.totalCapacity, 0);
    const totalDem = periodPeople.reduce((sum, pm) => sum + pm.periodSummary.totalDemand, 0);
    const overbookedPeopleCount = periodPeople.filter((pm) => pm.periodSummary.overbookedMonths > 0).length;
    const overbookedMonthCount = periodPeople.reduce((sum, pm) => sum + pm.periodSummary.overbookedMonths, 0);
    const underutilizedPeopleCount = periodPeople.filter((pm) => pm.periodSummary.underutilized).length;
    const avgUtil = totalCap > 0 ? Math.round((totalDem / totalCap) * 100) : 0;

    return {
      totalCapacityHours: totalCap,
      totalDemandHours: Math.round(totalDem),
      avgUtilizationPct: avgUtil,
      overbookedPeopleCount,
      overbookedMonthCount,
      underutilizedPeopleCount,
      headcount: periodPeople.length
    };
  })();

  const capacityFor = (weeklyHours, yearMonth) => {
    const [yy, mm] = yearMonth.split('-').map(Number);
    return getDynamicMonthlyCapacity(yy, mm, weeklyHours ?? 40);
  };

  const teamMemberCount = (teamId) =>
    hierarchyData.people.filter((p) => p.team_id === teamId).length;

  const chartMax = Math.max(
    ...visibleMonths.map((m) => {
      const d = filteredPortfolioMonthlyData[m];
      return d ? Math.max(d.capacity, d.demand) : 0;
    }),
    1
  );

  // ----- HTML -----
  container.innerHTML = buildHtml({
    canEdit,
    availableTribes,
    availableTeams,
    tribeNameById,
    filteredTeamAggregates,
    visibleMonths,
    periodLabel,
    activeFilterCount,
    monthCapacityContext,
    filteredPeople,
    filteredPortfolioMonthlyData,
    sortedPeople,
    attentionItems,
    summaryMetrics,
    capacityFor,
    teamMemberCount,
    chartMax,
    hierarchyData,
    filters,
    L
  });

  // ----- Wire -----
  container.querySelector('#resource-add-person')?.addEventListener('click', () => openPersonModal('create', null));
  container.querySelector('#resource-add-team')?.addEventListener('click', () => openTeamModal('create', null));

  container.querySelectorAll('[data-quarter-focus]').forEach((btn) => {
    btn.addEventListener('click', () => {
      L.quarterFocus = btn.dataset.quarterFocus;
      renderResourcesView(host, { preserveScroll: true });
    });
  });

  container.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      L.viewMode = btn.dataset.viewMode;
      renderResourcesView(host, { preserveScroll: true });
    });
  });

  container.querySelector('#resource-search')?.addEventListener('input', (e) => {
    L.searchQuery = e.target.value;
    renderResourcesView(container, { preserveScroll: true });
    const el = container.querySelector('#resource-search');
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });

  container.querySelector('#resource-filter-toggle')?.addEventListener('click', () => {
    L.filtersOpen = !L.filtersOpen;
    L.openFilterKey = null;
    renderResourcesView(host, { preserveScroll: true });
  });

  const filterBar = container.querySelector('#resource-checkbox-filters');
  if (filterBar) {
    renderFilterGroups(filterBar);
    container.querySelector('#resource-clear-filters')?.addEventListener('click', clearFilters);
  }

  // People-table rows
  container.querySelectorAll('[data-person-row-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const id = row.dataset.personRowId;
      L.expandedPersonId = L.expandedPersonId === id ? null : id;
      renderResourcesView(host, { preserveScroll: true });
    });
  });

  container.querySelectorAll('[data-edit-person-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = s.hierarchyData.people.find((person) => person.id === btn.dataset.editPersonId);
      if (p) openPersonModal('edit', p);
    });
  });

  container.querySelectorAll('[data-delete-person-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = s.hierarchyData.people.find((person) => person.id === btn.dataset.deletePersonId);
      if (p) requestDeletePerson(p);
    });
  });

  container.querySelectorAll('[data-edit-team-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = s.capacityData?.teamAggregates?.[btn.dataset.editTeamId];
      if (t) openTeamModal('edit', t);
    });
  });

  container.querySelectorAll('[data-delete-team-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = s.capacityData?.teamAggregates?.[btn.dataset.deleteTeamId];
      if (t) requestDeleteTeam(t);
    });
  });

  // Capacity cell click (open override modal)
  container.querySelectorAll('[data-capacity-cell-person-id]').forEach((cell) => {
    cell.addEventListener('click', (e) => {
      e.stopPropagation();
      const personId = cell.dataset.capacityCellPersonId;
      const month = cell.dataset.capacityCellMonth;
      const weeklyHours = Number(cell.dataset.capacityCellWeeklyHours ?? 40);
      const currentHours = Number(cell.dataset.capacityCellCurrentHours);
      const p = s.hierarchyData.people.find((person) => person.id === personId);
      if (!p) return;
      openCapacityModal(p, month, currentHours, weeklyHours);
    });
  });

  // Delete confirmation modal
  container.querySelector('#resource-delete-cancel')?.addEventListener('click', () => {
    if (L.deleting) return;
    L.deleteTarget = null;
    renderResourcesView(host, { preserveScroll: true });
  });
  container.querySelector('#resource-delete-close')?.addEventListener('click', () => {
    if (L.deleting) return;
    L.deleteTarget = null;
    renderResourcesView(host, { preserveScroll: true });
  });
  container.querySelector('#resource-delete-confirm')?.addEventListener('click', handleConfirmDelete);
  container.querySelector('#resource-delete-overlay')?.addEventListener('pointerdown', (e) => {
    if (e.target !== e.currentTarget) return;
    if (L.deleting) return;
    L.deleteTarget = null;
    renderResourcesView(host, { preserveScroll: true });
  });

  // Chart bar widths (data-width)
  wireChartBars(container);
}

// Render the three filter groups into the bar (parent owns open state).
function renderFilterGroups(filterBar) {
  filterBar.innerHTML = '';
  const s = getState();
  const hierarchyData = s.hierarchyData;
  const availableTribes = L.filters.domains === null
    ? hierarchyData.tribes
    : hierarchyData.tribes.filter((tribe) => L.filters.domains.includes(tribe.domain_id));
  const availableTeams = (() => {
    const availableTribeIds = new Set(availableTribes
      .filter((tribe) => L.filters.tribes === null || L.filters.tribes.includes(tribe.id))
      .map((tribe) => tribe.id));
    return hierarchyData.teams.filter((team) => {
      if (!team.tribe_id) return L.filters.domains === null && L.filters.tribes === null;
      return availableTribeIds.has(team.tribe_id);
    });
  })();
  const filterGroups = [
    ['domains', 'Domän', hierarchyData.domains],
    ['tribes', 'Tribe', availableTribes],
    ['teams', 'Team', availableTeams]
  ];

  filterGroups.forEach(([key, label, options]) => {
    const slot = document.createElement('div');
    filterBar.appendChild(slot);
    // CheckboxFilter expects [{id, name}] options; hierarchy entities use `name`.
    renderCheckboxFilter(slot, {
      label,
      options: (options || []).map((o) => ({ id: o.id, name: o.name })),
      values: L.filters[key],
      open: L.openFilterKey === key,
      onOpenChange: (open) => {
        L.openFilterKey = open ? key : null;
        renderResourcesView(host, { preserveScroll: true });
      },
      onChange: (values) => {
        if (key === 'domains') {
          L.filters = { ...L.filters, domains: values, tribes: null, teams: null };
        } else if (key === 'tribes') {
          L.filters = { ...L.filters, tribes: values, teams: null };
        } else {
          L.filters = { ...L.filters, teams: values };
        }
        L.openFilterKey = null;
        renderResourcesView(host, { preserveScroll: true });
      }
    });
  });

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'btn-link';
  clearBtn.id = 'resource-clear-filters';
  clearBtn.innerHTML = '<i class="fa-solid fa-xmark"></i> Rensa filter';
  const active = Object.values(L.filters).filter((value) => value !== null).length;
  clearBtn.disabled = active === 0 && !L.searchQuery;
  filterBar.appendChild(clearBtn);
}

function wireChartBars(container) {
  container.querySelectorAll('[data-chart-width]').forEach((bar) => {
    bar.style.width = bar.dataset.chartWidth;
  });
}

// ----- HTML builders -----

function buildHtml(args) {
  const { canEdit, visibleMonths, periodLabel, activeFilterCount, summaryMetrics } = args;
  return `
    <div class="resources-view-container">
      <!-- Page Header with direct Add actions -->
      <div class="resource-page-header">
        <div>
          <h2 class="resource-page-title">Resurser &amp; kapacitet</h2>
          <span class="resource-page-subtitle">
            Vem som jobbar med vad och hur belastade alla är under ${esc(periodLabel)}. Organisation: Domän → Tribe → Team → Person.
          </span>
        </div>
        ${canEdit ? `
          <div class="resource-add-actions">
            <button type="button" class="btn btn-add" id="resource-add-person">
              <i class="fa-solid fa-user-plus"></i>
              <span>Lägg till resurs</span>
            </button>
            <button type="button" class="btn btn-add" id="resource-add-team">
              <i class="fa-solid fa-people-group"></i>
              <span>Lägg till team</span>
            </button>
          </div>` : ''}
      </div>

      <div class="resource-period-control">
        <div class="resource-period-label">
          <span class="filter-label">Period</span>
          <strong>${esc(periodLabel)}</strong>
        </div>
        <div class="zoom-switcher" role="group" aria-label="Välj period">
          ${['ALL', 'Q1', 'Q2', 'Q3', 'Q4'].map((q) => `
            <button
              type="button"
              class="zoom-btn ${args.L.quarterFocus === q ? 'active' : ''}"
              aria-pressed="${args.L.quarterFocus === q}"
              data-quarter-focus="${q}"
            >${q === 'ALL' ? 'Hela året' : q}</button>
          `).join('')}
        </div>
      </div>

      ${kpiCardsHtml(args)}

      <div class="resource-filter-bar">
        <div class="resource-view-mode-tabs">
          ${viewModeButtonHtml('people', 'Resurser', args.filteredPeople.length, args.L.viewMode === 'people')}
          ${viewModeButtonHtml('squads', 'Team &amp; tribes', args.filteredTeamAggregates.length, args.L.viewMode === 'squads')}
          ${viewModeButtonHtml('chart', 'Månadskarta', null, args.L.viewMode === 'chart')}
        </div>

        <div class="resource-filter-actions">
          <div class="search-input-wrapper resource-search-wrapper">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input
              type="text"
              class="search-input"
              id="resource-search"
              placeholder="Sök person eller roll…"
              value="${esc(args.L.searchQuery)}"
            />
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-compact ${args.L.filtersOpen || activeFilterCount > 0 ? 'btn-toggled' : ''}"
            id="resource-filter-toggle"
            title="Visa fler filter"
            aria-expanded="${args.L.filtersOpen}"
          >
            <i class="fa-solid fa-filter"></i>
            <span>Filter</span>
            ${activeFilterCount > 0 ? `<span class="count-pill">${activeFilterCount}</span>` : ''}
          </button>
        </div>
      </div>

      ${args.L.filtersOpen ? `<div class="filter-bar resource-checkbox-filters" id="resource-checkbox-filters" aria-label="Resursfilter"></div>` : ''}

      ${attentionPanelHtml(args)}

      ${args.L.viewMode === 'people' ? peopleMatrixHtml(args) : ''}
      ${args.L.viewMode === 'squads' ? squadsHtml(args) : ''}
      ${args.L.viewMode === 'chart' ? chartHtml(args) : ''}

      ${args.L.deleteTarget ? deleteModalHtml(args) : ''}
    </div>`;
}

function viewModeButtonHtml(mode, label, count, active) {
  return `
    <button type="button" class="view-mode-pill ${active ? 'active' : ''}" data-view-mode="${mode}">
      <i class="fa-solid ${mode === 'people' ? 'fa-user' : mode === 'squads' ? 'fa-people-group' : 'fa-chart-simple'}"></i>
      <span>${label}${count != null ? ` (${count})` : ''}</span>
    </button>`;
}

function kpiCardsHtml(args) {
  const { summaryMetrics: ms, periodLabel } = args;
  return `
    <div class="resource-kpi-grid">
      <div class="kpi-card">
        <div class="kpi-header">
          <span>Kapacitet &amp; behov</span>
          <i class="fa-solid fa-scale-balanced"></i>
        </div>
        <div class="kpi-value">
          ${ms.totalDemandHours.toLocaleString('sv-SE')} h{' '}
          <span class="kpi-value-sep">av</span>{' '}
          ${ms.totalCapacityHours.toLocaleString('sv-SE')} h
        </div>
        <div class="kpi-subtitle">Behov av kapacitet under ${esc(periodLabel)}</div>
      </div>

      <div class="kpi-card ${utilizationClass(ms.avgUtilizationPct)}">
        <div class="kpi-header">
          <span>Viktat utnyttjande</span>
          <i class="fa-solid fa-chart-line"></i>
        </div>
        <div class="kpi-value">${ms.avgUtilizationPct}%</div>
        <div class="kpi-subtitle">
          ${ms.headcount} resurser · ${ms.underutilizedPeopleCount} under 60 % · ${esc(periodLabel)}
        </div>
      </div>

      <div class="kpi-card ${ms.overbookedPeopleCount > 0 ? 'overbooked' : 'balanced'}">
        <div class="kpi-header">
          <span>Överbelastade personer</span>
          <i class="fa-solid fa-triangle-exclamation"></i>
        </div>
        <div class="kpi-value">${ms.overbookedPeopleCount}</div>
        <div class="kpi-subtitle">${ms.overbookedMonthCount} personmånader över 100 %</div>
      </div>
    </div>`;
}

function attentionPanelHtml(args) {
  const { summaryMetrics: ms, periodLabel, attentionItems } = args;
  const hasOverbooked = ms.overbookedMonthCount > 0;
  const hasUnderutilized = ms.underutilizedPeopleCount > 0;
  const countClass = hasOverbooked ? '' : hasUnderutilized ? ' low' : ' clear';
  const countText = hasOverbooked
    ? `${ms.overbookedMonthCount} överbelastade personmånader`
    : `${ms.underutilizedPeopleCount} resurser under 60 %`;
  const headerText = hasOverbooked
    ? `Högsta överbelastningen under ${periodLabel}`
    : hasUnderutilized
      ? `Lägst beläggning under ${periodLabel}`
      : `Belastningen under ${periodLabel}`;

  return `
    <section class="resource-attention-panel" aria-labelledby="resource-attention-title">
      <div class="resource-attention-header">
        <div>
          <h3 id="resource-attention-title">Resurser att granska</h3>
          <p>${esc(headerText)}</p>
        </div>
        <span class="resource-attention-count${countClass}">${esc(countText)}</span>
      </div>
      ${attentionItems.length > 0 ? `
        <div class="resource-attention-list">
          ${attentionItems.map((item) => {
            const monthIndex = item.period ? Number(item.period.split('-')[1]) - 1 : null;
            return `
              <div class="resource-attention-item ${item.category}">
                <div class="resource-attention-person">
                  <strong>${esc(item.person.name)}</strong>
                  <span>
                    ${esc(item.person.team_name || 'Inget team')}
                    ${item.period ? ` · ${MONTH_NAMES[monthIndex]} ${item.period.slice(0, 4)}` : ''}
                  </span>
                </div>
                <div class="resource-attention-load">
                  <strong>${item.utilizationPct}%</strong>
                  <span>${Math.round(item.demandHours)} / ${item.capacityHours} h</span>
                </div>
              </div>`;
          }).join('')}
        </div>` : `
        <p class="resource-attention-empty">
          Inga resurser ligger under 60 % eller över 100 % under ${esc(periodLabel)}.
        </p>`}
    </section>`;
}

function peopleMatrixHtml(args) {
  const { visibleMonths, periodLabel, sortedPeople, summaryMetrics, monthCapacityContext, capacityFor, L, canEdit, hierarchyData } = args;
  return `
    <div class="matrix-container">
      <div class="matrix-header-title">
        <div class="matrix-header-flex">
          <i class="fa-solid fa-calendar-week matrix-title-icon"></i>
          <h3 class="matrix-title">${esc(periodLabel)} · resursutnyttjande per månad</h3>
          <span class="matrix-header-sub">
            Klicka på en person för aktivitetsdetaljer · timmar visas som behov / kapacitet
            ${L.quarterFocus === 'ALL' ? ' · helårsvyn kan scrollas i sidled' : ''}
          </span>
        </div>

        <div class="util-legend">
          <span class="util-legend-item"><span class="util-legend-swatch overbooked"></span>${'>'}100% överbelastad</span>
          <span class="util-legend-item"><span class="util-legend-swatch high"></span>90–100% hög</span>
          <span class="util-legend-item"><span class="util-legend-swatch optimal"></span>60–89% balanserad</span>
          <span class="util-legend-note">${'<'}60% låg beläggning (neutral)</span>
        </div>
      </div>

      <div class="matrix-table-wrapper">
        <table class="matrix-table">
          <thead>
            <tr>
              <th>Resurs &amp; team</th>
              ${visibleMonths.map((m) => {
                const monthIdx = parseInt(m.split('-')[1], 10) - 1;
                return `<th class="matrix-th-month">${MONTH_NAMES[monthIdx]}</th>`;
              }).join('')}
              <th class="matrix-th-period">Period</th>
            </tr>
          </thead>
          <tbody>
            ${sortedPeople.map((pm) => personRowHtml(pm, args, canEdit)).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function personRowHtml(pm, args, canEdit) {
  const { visibleMonths, L } = args;
  const p = pm.person;
  const isExpanded = L.expandedPersonId === p.id;
  const weeklyHours = p.default_weekly_hours ?? 40;

  const allTasks = [];
  const seenTaskIds = new Set();
  Object.values(pm.monthlyData).forEach((m) => {
    (m.tasks || []).forEach((t) => {
      if (!seenTaskIds.has(t.work_item_id)) {
        seenTaskIds.add(t.work_item_id);
        allTasks.push(t);
      }
    });
  });

  const tasksHtml = allTasks.length === 0
    ? '<div class="drawer-empty">Inga aktiviteter tilldelade just nu.</div>'
    : `<div class="drawer-tasks-grid">
        ${allTasks.map((t) => `
          <div class="expanded-task-item">
            <div>
              <div class="expanded-task-item-name">${esc(t.work_item_name)}</div>
              <div class="expanded-task-item-project">Projekt: ${esc(t.project_name)}</div>
            </div>
            <span class="badge badge-team">${t.allocated_hours}h totalt</span>
          </div>`).join('')}
      </div>`;

  const workingDaysStrip = args.monthCapacityContext.map((mc) => `
    <span class="working-days-chip" title="${esc(`${mc.label}: ${mc.workingDays} arbetsdagar`)}">
      <strong>${esc(mc.label)}</strong> ${mc.workingDays} wd · ${args.capacityFor(weeklyHours, mc.month).toFixed(1)} h
    </span>`).join('');

  return `
    <tr class="matrix-person-row" data-person-row-id="${esc(p.id)}">
      <td>
        <div class="matrix-person-cell">
          <i class="fa-solid fa-chevron-${isExpanded ? 'down' : 'right'} person-chevron"></i>
          <span class="avatar">${esc(p.avatar_initials || 'P')}</span>
          <div class="person-name-box">
            <span class="person-name-text">${esc(p.name)}</span>
            <span class="person-role-text">
              ${esc(p.role || '')} • <span class="person-team-name">${esc(p.team_name || 'Inget team')}</span>
            </span>
          </div>
          <span class="weekly-hours-chip" title="Standard veckotimmar — fördelade per arbetsdag">
            ${weeklyHours} h/v
          </span>
          ${canEdit ? `
            <div class="row-actions">
              <button type="button" class="row-action-btn" title="Redigera ${esc(p.name)}" data-edit-person-id="${esc(p.id)}">
                <i class="fa-solid fa-pen"></i>
              </button>
              <button type="button" class="row-action-btn danger" title="Ta bort ${esc(p.name)}" data-delete-person-id="${esc(p.id)}">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>` : ''}
        </div>
      </td>

      ${visibleMonths.map((m) => {
        const mData = pm.monthlyData[m];
        if (!mData) return '<td class="util-cell"></td>';
        const statusClass = utilizationClass(mData.utilizationPct);
        const taskSummary = (mData.tasks || []).map((t) => `• ${t.work_item_name} (${t.monthlyDemandHours}h)`).join('\n');
        const tooltip = `${p.name} — ${m}\nBehov: ${mData.demandHours}h / Kapacitet: ${mData.capacityHours}h (${mData.utilizationPct}%)\n${
          taskSummary ? `\nTilldelade aktiviteter:\n${taskSummary}` : '\nInga aktuella aktivitetstilldelningar'
        }${canEdit ? '\n\n[Klicka på cellen för att justera kapacitet]' : ''}`;

        return `
          <td class="util-cell">
            <div
              class="util-badge-box ${statusClass}${canEdit ? ' editable' : ''}"
              title="${esc(tooltip)}"
              ${canEdit ? `data-capacity-cell-person-id="${esc(p.id)}" data-capacity-cell-month="${esc(m)}" data-capacity-cell-weekly-hours="${weeklyHours}" data-capacity-cell-current-hours="${mData.capacityHours}"` : ''}
              aria-label="${esc(`${p.name}, ${m}: ${mData.utilizationPct}% utnyttjande, ${Math.round(mData.demandHours)} av ${mData.capacityHours} timmar`)}"
            >
              <span>${mData.utilizationPct}%</span>
              <span class="util-hours-sub">${Math.round(mData.demandHours)} / ${mData.capacityHours} h</span>
            </div>
          </td>`;
      }).join('')}

      <td class="util-cell matrix-period-td">
        <div class="util-badge-box ${utilizationClass(pm.periodSummary.utilizationPct)}">
          <span>${pm.periodSummary.utilizationPct}%</span>
          <span class="util-hours-sub">
            ${Math.round(pm.periodSummary.totalDemand)} / ${pm.periodSummary.totalCapacity} h
          </span>
        </div>
      </td>
    </tr>

    ${isExpanded ? `
      <tr>
        <td colSpan="${visibleMonths.length + 2}" class="expanded-drawer-td">
          <div class="person-expanded-drawer">
            <div class="drawer-title">
              <i class="fa-solid fa-list-check"></i>
              Aktuella aktiviteter &amp; projektallokeringar för ${esc(p.name)} (${allTasks.length} st):
            </div>
            ${tasksHtml}

            <div class="drawer-section">
              <span class="drawer-section-title">
                <i class="fa-solid fa-calculator"></i>
                Dagbaserad månadskapacitet för ${esc(p.name)} @ ${weeklyHours} h/vecka — (${weeklyHours} ÷ 5) × arbetsdagar:
              </span>
              <div class="working-days-strip">${workingDaysStrip}</div>
            </div>
          </div>
        </td>
      </tr>` : ''}`;
}

function squadsHtml(args) {
  const { visibleMonths, filteredTeamAggregates, tribeNameById, teamMemberCount, L, canEdit } = args;
  return `
    <div class="matrix-container">
      <div class="matrix-header-title">
        <div class="matrix-header-flex">
          <h3 class="matrix-title">Team &amp; tribe — sammanfattat utnyttjande</h3>
          <span class="matrix-header-sub">
            Behov mot kapacitet per team${L.quarterFocus === 'ALL' ? ' · scrolla i sidled för hela året' : ''}
          </span>
        </div>
        <div class="util-legend">
          <span class="util-legend-item"><span class="util-legend-swatch overbooked"></span>${'>'}100%</span>
          <span class="util-legend-item"><span class="util-legend-swatch high"></span>90–100%</span>
          <span class="util-legend-item"><span class="util-legend-swatch optimal"></span>60–89%</span>
          <span class="util-legend-note">${'<'}60% låg beläggning (neutral)</span>
        </div>
      </div>

      <div class="matrix-table-wrapper">
        <table class="matrix-table">
          <thead>
            <tr>
              <th>Team</th>
              <th>Tribe</th>
              ${visibleMonths.map((m) => {
                const monthIdx = parseInt(m.split('-')[1], 10) - 1;
                return `<th class="matrix-th-month">${MONTH_NAMES[monthIdx]}</th>`;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            ${filteredTeamAggregates.length === 0 ? `
              <tr>
                <td colSpan="${visibleMonths.length + 2}" class="matrix-td-empty">
                  Inga team matchar de valda filtren.
                </td>
              </tr>` : filteredTeamAggregates.map((tm) => {
                const isPseudoRow = tm.id === 'unassigned-team';
                return `
                  <tr>
                    <td>
                      <div class="matrix-person-cell">
                        <span class="badge badge-team matrix-team-badge">${esc(tm.code)}</span>
                        <div class="person-name-box">
                          <span class="person-name-text">${esc(tm.name)}</span>
                          <span class="person-role-text">${teamMemberCount(tm.id)} resurser</span>
                        </div>
                        ${canEdit && !isPseudoRow ? `
                          <div class="row-actions">
                            <button type="button" class="row-action-btn" title="Redigera ${esc(tm.name)}" data-edit-team-id="${esc(tm.id)}">
                              <i class="fa-solid fa-pen"></i>
                            </button>
                            <button type="button" class="row-action-btn danger" title="Ta bort ${esc(tm.name)}" data-delete-team-id="${esc(tm.id)}">
                              <i class="fa-solid fa-trash"></i>
                            </button>
                          </div>` : ''}
                      </div>
                    </td>
                    <td>
                      <span class="badge badge-tribe matrix-tribe-badge">
                        ${tm.tribe_id ? esc(tribeNameById.get(tm.tribe_id) || 'Okänd tribe') : 'Ingen tribe'}
                      </span>
                    </td>
                    ${visibleMonths.map((m) => {
                      const mData = tm.monthlyData[m] || { capacity: 0, demand: 0, utilizationPct: 0 };
                      const statusClass = utilizationClass(mData.utilizationPct);
                      return `
                        <td class="util-cell">
                          <div class="util-badge-box ${statusClass}">
                            <span>${mData.utilizationPct}%</span>
                            <span class="util-hours-sub">${Math.round(mData.demand)} / ${mData.capacity} h</span>
                          </div>
                        </td>`;
                    }).join('')}
                  </tr>`;
              }).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function chartHtml(args) {
  const { visibleMonths, periodLabel, filteredPortfolioMonthlyData, chartMax } = args;
  return `
    <div class="matrix-container chart-container">
      <h3 class="chart-overview-title">
        ${esc(periodLabel)} · valt urvals behov mot tillgänglig kapacitet
      </h3>
      <div class="chart-legend">
        <span class="chart-legend-item">
          <span class="chart-legend-swatch overbooked"></span>
          Överbokad (${'>'}100%)
        </span>
        <span class="chart-legend-item">
          <span class="chart-legend-swatch high"></span>
          Hög (90–100%)
        </span>
        <span class="chart-legend-item">
          <span class="chart-legend-swatch optimal"></span>
          Balanserad (60–89%)
        </span>
        <span class="chart-legend-item">
          Låg beläggning (${'<'}60%, neutral)
        </span>
        <span class="chart-legend-item">
          <span class="chart-legend-swatch capacity"></span>
          Tillgänglig kapacitet (bakgrund)
        </span>
      </div>

      <div class="chart-bars-list">
        ${visibleMonths.map((m) => {
          const pData = filteredPortfolioMonthlyData[m];
          if (!pData) return '';
          const demWidth = `${(pData.demand / chartMax) * 100}%`;
          const capWidth = `${(pData.capacity / chartMax) * 100}%`;
          const [yy, mm] = m.split('-').map(Number);
          const monthIdx = mm - 1;
          const statusClass = utilizationClass(pData.utilizationPct);

          return `
            <div class="chart-bar-row">
              <div class="chart-month-label">
                <span>${MONTH_NAMES[monthIdx]} ${yy}</span>
                <span class="chart-month-sub">
                  ${getWorkingDaysInMonth(yy, mm)} arbetsdagar · ${pData.capacity} h kapacitet
                </span>
              </div>
              <div class="chart-bars-wrapper">
                <div
                  class="chart-bar chart-bar-demand ${statusClass}"
                  data-chart-width="${demWidth}"
                  title="Behov: ${pData.demand}h / ${pData.capacity}h kapacitet (${pData.utilizationPct}%)"
                ></div>
                <div class="chart-bar chart-bar-capacity" data-chart-width="${capWidth}" title="Kapacitet: ${pData.capacity}h"></div>
              </div>
              <span class="util-chip ${statusClass}">${pData.utilizationPct}%</span>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

function deleteModalHtml(args) {
  const { L } = args;
  const t = L.deleteTarget;
  return `
    <div class="modal-overlay" id="resource-delete-overlay">
      <div class="modal-card modal-card-sm" role="dialog" aria-modal="true" aria-label="Bekräfta borttagning">
        <div class="modal-header">
          <h3 class="modal-title">
            <i class="fa-solid fa-triangle-exclamation modal-title-icon-danger"></i>
            Ta bort ${t.kind === 'person' ? 'resurs' : 'team'}
          </h3>
          <button class="btn-icon" id="resource-delete-close" type="button" aria-label="Stäng">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="modal-body">
          <span class="modal-note">
            Ta bort <strong>${esc(t.name)}</strong>? Detta går inte ångra.
          </span>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" id="resource-delete-cancel">Avbryt</button>
          <button type="button" class="btn btn-danger" id="resource-delete-confirm" ${L.deleting ? 'disabled' : ''}>
            <i class="fa-solid fa-trash"></i>
            <span>${L.deleting ? 'Tar bort…' : 'Ta bort'}</span>
          </button>
        </div>
      </div>
    </div>`;
}
