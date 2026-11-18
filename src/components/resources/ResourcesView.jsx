import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { MONTH_NAMES } from '../../utils/dateUtils.js';
import { summarizePersonForMonths, utilizationClass } from '../../utils/resourceMetrics.js';
import { api } from '../../services/api.js';
import CheckboxFilter from '../plan/CheckboxFilter.jsx';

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

export default function ResourcesView() {
  const { capacityData, hierarchyData, refreshAll, addToast, canManageResources: canEdit } = useApp();
  const [viewMode, setViewMode] = useState('people'); // 'people', 'squads', 'chart'
  const [filters, setFilters] = useState(EMPTY_RESOURCE_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [quarterFocus, setQuarterFocus] = useState(() => `Q${Math.floor(new Date().getMonth() / 3) + 1}`);

  // Expandable row states
  const [expandedPersonId, setExpandedPersonId] = useState(null);

  // Capacity override modal state
  const [editingCapacity, setEditingCapacity] = useState(null);
  const [overrideHours, setOverrideHours] = useState(170);
  const [overrideNotes, setOverrideNotes] = useState('');
  const [savingCap, setSavingCap] = useState(false);

  // Specialist (person) CRUD modal state
  const [personModal, setPersonModal] = useState(null); // null | { mode: 'create' } | { mode: 'edit', person }
  const [personForm, setPersonForm] = useState({ name: '', email: '', role: '', team_id: '', default_weekly_hours: 40 });
  const [savingPerson, setSavingPerson] = useState(false);

  // Squad (team) CRUD modal state
  const [teamModal, setTeamModal] = useState(null); // null | { mode: 'create' } | { mode: 'edit', team }
  const [teamForm, setTeamForm] = useState({ name: '', code: '', tribe_id: '', focus_area: '' });
  const [savingTeam, setSavingTeam] = useState(false);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState(null); // { kind: 'person' | 'team', id, name }
  const [deleting, setDeleting] = useState(false);

  // Keep the hierarchy choices scoped to their parent selections.
  const availableTribes = useMemo(() => {
    if (filters.domains === null) return hierarchyData.tribes;
    return hierarchyData.tribes.filter((tribe) => filters.domains.includes(tribe.domain_id));
  }, [hierarchyData.tribes, filters.domains]);

  const availableTeams = useMemo(() => {
    const availableTribeIds = new Set(availableTribes
      .filter((tribe) => filters.tribes === null || filters.tribes.includes(tribe.id))
      .map((tribe) => tribe.id));
    return hierarchyData.teams.filter((team) => {
      if (!team.tribe_id) return filters.domains === null && filters.tribes === null;
      return availableTribeIds.has(team.tribe_id);
    });
  }, [hierarchyData.teams, availableTribes, filters.domains, filters.tribes]);
  const tribeNameById = useMemo(
    () => new Map(hierarchyData.tribes.map((tribe) => [tribe.id, tribe.name])),
    [hierarchyData.tribes]
  );

  const filteredTeamAggregates = useMemo(() => {
    const availableTeamIds = new Set(availableTeams.map((team) => team.id));
    return Object.values(capacityData?.teamAggregates || {}).filter((team) => {
      if (team.id === 'unassigned-team') {
        return filters.domains === null && filters.tribes === null && filters.teams === null;
      }
      if (!availableTeamIds.has(team.id)) return false;
      return filters.teams === null || filters.teams.includes(team.id);
    });
  }, [capacityData?.teamAggregates, availableTeams, filters]);

  // Months to display based on quarter focus
  const visibleMonths = useMemo(() => {
    if (!capacityData?.months) return [];
    switch (quarterFocus) {
      case 'Q1': return capacityData.months.slice(0, 3);
      case 'Q2': return capacityData.months.slice(3, 6);
      case 'Q3': return capacityData.months.slice(6, 9);
      case 'Q4': return capacityData.months.slice(9, 12);
      case 'ALL':
      default:
        return capacityData.months;
    }
  }, [capacityData?.months, quarterFocus]);
  const year = capacityData?.months?.[0]?.slice(0, 4);
  const periodLabel = `${quarterFocus === 'ALL' ? 'Hela året' : quarterFocus} ${year || ''}`.trim();
  const activeFilterCount = Object.values(filters).filter((value) => value !== null).length;
  const filterGroups = [
    ['domains', 'Domän', hierarchyData.domains],
    ['tribes', 'Tribe', availableTribes],
    ['teams', 'Team', availableTeams]
  ];

  const clearFilters = () => {
    setFilters({ ...EMPTY_RESOURCE_FILTERS });
    setSearchQuery('');
  };

  // Day-based capacity context for the visible year/month range (40 h/week baseline)
  const monthCapacityContext = useMemo(() => {
    return visibleMonths.map((m) => {
      const [yy, mm] = m.split('-').map(Number);
      return {
        month: m,
        label: MONTH_NAMES[mm - 1],
        workingDays: getWorkingDaysInMonth(yy, mm),
        baseline40: getDynamicMonthlyCapacity(yy, mm, 40)
      };
    });
  }, [visibleMonths]);

  // Filtered people metrics
  const filteredPeople = useMemo(() => {
    if (!capacityData || !capacityData.peopleMetrics) return [];
    return capacityData.peopleMetrics.filter((pm) => {
      const p = pm.person;
      if (filters.domains !== null && !filters.domains.includes(p.domain_id)) return false;
      if (filters.tribes !== null && !filters.tribes.includes(p.tribe_id)) return false;
      if (filters.teams !== null && !filters.teams.includes(p.team_id)) return false;
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        const matchName = p.name.toLowerCase().includes(query);
        const matchRole = p.role.toLowerCase().includes(query);
        const matchTeam = p.team_name?.toLowerCase().includes(query);
        if (!matchName && !matchRole && !matchTeam) return false;
      }
      return true;
    });
  }, [capacityData, filters, searchQuery]);

  const filteredPortfolioMonthlyData = useMemo(() => Object.fromEntries(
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
  ), [filteredPeople, visibleMonths]);

  const periodPeople = useMemo(() => filteredPeople.map((pm) => ({
    ...pm,
    periodSummary: summarizePersonForMonths(pm, visibleMonths)
  })), [filteredPeople, visibleMonths]);

  const sortedPeople = useMemo(() => [...periodPeople].sort((a, b) =>
    b.periodSummary.maxMonthlyUtilizationPct - a.periodSummary.maxMonthlyUtilizationPct
      || a.person.name.localeCompare(b.person.name)
  ), [periodPeople]);

  const attentionItems = useMemo(() => {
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
  }, [periodPeople, visibleMonths]);

  // Summary metrics follow the selected months and the active organization filters.
  const summaryMetrics = useMemo(() => {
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
  }, [periodPeople]);

  // Day-based capacity for a person's weekly hours in a given YYYY-MM month
  const capacityFor = (weeklyHours, yearMonth) => {
    const [yy, mm] = yearMonth.split('-').map(Number);
    return getDynamicMonthlyCapacity(yy, mm, weeklyHours ?? 40);
  };

  const teamMemberCount = (teamId) =>
    hierarchyData.people.filter((p) => p.team_id === teamId).length;

  // ---- Capacity override (existing record flow, now with day-based formula) ----

  const handleOpenCapEditor = (person, month, currentHours, e) => {
    e.stopPropagation();
    setEditingCapacity({
      personId: person.id,
      personName: person.name,
      month,
      currentHours,
      weeklyHours: person.default_weekly_hours ?? 40
    });
    setOverrideHours(currentHours);
    setOverrideNotes('');
  };

  const handleSaveCapOverride = async (e) => {
    e.preventDefault();
    if (!editingCapacity) return;
    setSavingCap(true);
    try {
      await api.updateCapacityRecord({
        person_id: editingCapacity.personId,
        year_month: editingCapacity.month,
        capacity_hours: Number(overrideHours),
        notes: overrideNotes
      });
      addToast(`Updated capacity for ${editingCapacity.personName} (${editingCapacity.month})`, 'success');
      await refreshAll();
      setEditingCapacity(null);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingCap(false);
    }
  };

  // ---- Specialist (person) CRUD ----

  const openPersonModal = (mode, person) => {
    if (mode === 'edit' && person) {
      setPersonForm({
        name: person.name || '',
        email: person.email || '',
        role: person.role || '',
        team_id: person.team_id || '',
        default_weekly_hours: person.default_weekly_hours ?? 40
      });
    } else {
      setPersonForm({
        name: '',
        email: '',
        role: '',
        team_id: filters.teams?.length === 1 ? filters.teams[0] : '',
        default_weekly_hours: 40
      });
    }
    setPersonModal({ mode, person: person || null });
  };

  const closePersonModal = () => setPersonModal(null);

  const handleSavePerson = async (e) => {
    e.preventDefault();
    if (!personModal) return;
    setSavingPerson(true);
    const payload = {
      name: personForm.name.trim(),
      email: personForm.email.trim(),
      role: personForm.role.trim(),
      team_id: personForm.team_id || null,
      default_weekly_hours: Number(personForm.default_weekly_hours) || 40
    };
    try {
      if (personModal.mode === 'create') {
        await api.createPerson(payload);
        addToast(`Added specialist ${payload.name}`, 'success');
      } else {
        await api.updatePerson(personModal.person.id, payload);
        addToast(`Updated specialist ${payload.name}`, 'success');
      }
      await refreshAll();
      closePersonModal();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingPerson(false);
    }
  };

  // ---- Squad (team) CRUD ----

  const openTeamModal = (mode, team) => {
    if (mode === 'edit' && team) {
      setTeamForm({
        name: team.name || '',
        code: team.code || '',
        tribe_id: team.tribe_id || '',
        focus_area: team.focus_area || ''
      });
    } else {
      setTeamForm({
        name: '',
        code: '',
        tribe_id: filters.tribes?.length === 1 ? filters.tribes[0] : '',
        focus_area: ''
      });
    }
    setTeamModal({ mode, team: team || null });
  };

  const closeTeamModal = () => setTeamModal(null);

  const handleSaveTeam = async (e) => {
    e.preventDefault();
    if (!teamModal) return;
    setSavingTeam(true);
    const payload = {
      name: teamForm.name.trim(),
      code: teamForm.code.trim(),
      tribe_id: teamForm.tribe_id,
      focus_area: teamForm.focus_area.trim()
    };
    try {
      if (teamModal.mode === 'create') {
        await api.createTeam(payload);
        addToast(`Added squad ${payload.name} (${payload.code.toUpperCase()})`, 'success');
      } else {
        await api.updateTeam(teamModal.team.id, payload);
        addToast(`Updated squad ${payload.name}`, 'success');
      }
      await refreshAll();
      closeTeamModal();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSavingTeam(false);
    }
  };

  // ---- Delete (person / team) with confirmation ----

  const requestDeletePerson = (person) => setDeleteTarget({ kind: 'person', id: person.id, name: person.name });
  const requestDeleteTeam = (team) => setDeleteTarget({ kind: 'team', id: team.id, name: team.name });

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'person') {
        await api.deletePerson(deleteTarget.id);
      } else {
        await api.deleteTeam(deleteTarget.id);
      }
      addToast(`${deleteTarget.name} deleted`, 'success');
      await refreshAll();
      setDeleteTarget(null);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const togglePersonExpand = (id) => {
    setExpandedPersonId((prev) => (prev === id ? null : id));
  };

  if (!capacityData) {
    return <div style={{ padding: '24px', color: 'var(--text-secondary)' }}>Loading resource capacity analytics...</div>;
  }

  const chartMax = Math.max(
    ...visibleMonths.map((m) => {
      const d = filteredPortfolioMonthlyData[m];
      return d ? Math.max(d.capacity, d.demand) : 0;
    }),
    1
  );

  // Day-based formula values for the capacity override modal
  const capModalYear = editingCapacity ? Number(editingCapacity.month.split('-')[0]) : null;
  const capModalMonth = editingCapacity ? Number(editingCapacity.month.split('-')[1]) : null;
  const capModalWorkingDays = editingCapacity ? getWorkingDaysInMonth(capModalYear, capModalMonth) : 0;
  const capModalBaseline = editingCapacity
    ? getDynamicMonthlyCapacity(capModalYear, capModalMonth, editingCapacity.weeklyHours)
    : 0;

  return (
    <div className="resources-view-container">
      {/* Page Header with direct Add actions (Decentralized CRUD: People & Teams live here) */}
      <div className="resource-page-header">
        <div>
          <h2 className="resource-page-title">Resurser &amp; kapacitet</h2>
          <span className="resource-page-subtitle">
            Vem som jobbar med vad och hur belastade alla är under {periodLabel}. Organisation: Domän → Tribe → Team → Person.
          </span>
        </div>
        {canEdit && <div className="resource-add-actions">
          <button type="button" className="btn btn-add" onClick={() => openPersonModal('create')}>
            <i className="fa-solid fa-user-plus"></i>
            <span>Lägg till resurs</span>
          </button>
          <button type="button" className="btn btn-add" onClick={() => openTeamModal('create')}>
            <i className="fa-solid fa-people-group"></i>
            <span>Lägg till team</span>
          </button>
        </div>}
      </div>

      <div className="resource-period-control">
        <div className="resource-period-label">
          <span className="filter-label">Period</span>
          <strong>{periodLabel}</strong>
        </div>
        <div className="zoom-switcher" role="group" aria-label="Välj period">
          {['ALL', 'Q1', 'Q2', 'Q3', 'Q4'].map((q) => (
            <button
              key={q}
              type="button"
              className={`zoom-btn ${quarterFocus === q ? 'active' : ''}`}
              aria-pressed={quarterFocus === q}
              onClick={() => setQuarterFocus(q)}
            >
              {q === 'ALL' ? 'Hela året' : q}
            </button>
          ))}
        </div>
      </div>

      {/* Top KPI Summary Cards */}
      <div className="resource-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span>Kapacitet &amp; behov</span>
            <i className="fa-solid fa-scale-balanced"></i>
          </div>
          <div className="kpi-value">
            {summaryMetrics.totalDemandHours.toLocaleString('sv-SE')} h{' '}
            <span className="kpi-value-sep">av</span>{' '}
            {summaryMetrics.totalCapacityHours.toLocaleString('sv-SE')} h
          </div>
          <div className="kpi-subtitle">Behov av kapacitet under {periodLabel}</div>
        </div>

        <div className={`kpi-card ${utilizationClass(summaryMetrics.avgUtilizationPct)}`}>
          <div className="kpi-header">
            <span>Viktat utnyttjande</span>
            <i className="fa-solid fa-chart-line"></i>
          </div>
          <div className="kpi-value">{summaryMetrics.avgUtilizationPct}%</div>
          <div className="kpi-subtitle">
            {summaryMetrics.headcount} resurser · {summaryMetrics.underutilizedPeopleCount} under 60 % · {periodLabel}
          </div>
        </div>

        <div className={`kpi-card ${summaryMetrics.overbookedPeopleCount > 0 ? 'overbooked' : 'balanced'}`}>
          <div className="kpi-header">
            <span>Överbelastade personer</span>
            <i className="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div className="kpi-value">{summaryMetrics.overbookedPeopleCount}</div>
          <div className="kpi-subtitle">{summaryMetrics.overbookedMonthCount} personmånader över 100 %</div>
        </div>

      </div>

      {/* Filter Bar: Domain -> Tribe -> Team + Person Search and View Switcher */}
      <div className="resource-filter-bar">
        <div className="resource-view-mode-tabs">
          <button
            type="button"
            className={`view-mode-pill ${viewMode === 'people' ? 'active' : ''}`}
            onClick={() => setViewMode('people')}
          >
            <i className="fa-solid fa-user"></i>
            <span>Resurser ({filteredPeople.length})</span>
          </button>
          <button
            type="button"
            className={`view-mode-pill ${viewMode === 'squads' ? 'active' : ''}`}
            onClick={() => setViewMode('squads')}
          >
            <i className="fa-solid fa-people-group"></i>
            <span>Team &amp; tribes ({filteredTeamAggregates.length})</span>
          </button>
          <button
            type="button"
            className={`view-mode-pill ${viewMode === 'chart' ? 'active' : ''}`}
            onClick={() => setViewMode('chart')}
          >
            <i className="fa-solid fa-chart-simple"></i>
            <span>Månadskarta</span>
          </button>
        </div>

        <div className="resource-filter-actions">
          <div className="search-input-wrapper resource-search-wrapper">
            <i className="fa-solid fa-magnifying-glass"></i>
            <input
              type="text"
              className="search-input"
              placeholder="Sök person eller roll…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className={`btn btn-secondary btn-compact ${filtersOpen || activeFilterCount > 0 ? 'btn-toggled' : ''}`}
            onClick={() => setFiltersOpen((open) => !open)}
            title="Visa fler filter"
            aria-expanded={filtersOpen}
          >
            <i className="fa-solid fa-filter"></i>
            <span>Filter</span>
            {activeFilterCount > 0 && <span className="count-pill">{activeFilterCount}</span>}
          </button>
        </div>
      </div>
      {filtersOpen && (
        <div className="filter-bar resource-checkbox-filters" aria-label="Resursfilter">
          {filterGroups.map(([key, label, options]) => (
            <CheckboxFilter
              key={key}
              label={label}
              options={options}
              values={filters[key]}
              onChange={(values) => {
                if (key === 'domains') {
                  setFilters((previous) => ({ ...previous, domains: values, tribes: null, teams: null }));
                } else if (key === 'tribes') {
                  setFilters((previous) => ({ ...previous, tribes: values, teams: null }));
                } else {
                  setFilters((previous) => ({ ...previous, teams: values }));
                }
              }}
            />
          ))}
          <button
            type="button"
            className="btn-link"
            onClick={clearFilters}
            disabled={activeFilterCount === 0 && !searchQuery}
          >
            <i className="fa-solid fa-xmark"></i> Rensa filter
          </button>
        </div>
      )}

      <section className="resource-attention-panel" aria-labelledby="resource-attention-title">
        <div className="resource-attention-header">
          <div>
            <h3 id="resource-attention-title">Resurser att granska</h3>
            <p>
              {summaryMetrics.overbookedMonthCount > 0
                ? `Högsta överbelastningen under ${periodLabel}`
                : summaryMetrics.underutilizedPeopleCount > 0
                  ? `Lägst beläggning under ${periodLabel}`
                  : `Belastningen under ${periodLabel}`}
            </p>
          </div>
          <span className={`resource-attention-count${
            summaryMetrics.overbookedMonthCount > 0
              ? ''
              : summaryMetrics.underutilizedPeopleCount > 0
                ? ' low'
                : ' clear'
          }`}>
            {summaryMetrics.overbookedMonthCount > 0
              ? `${summaryMetrics.overbookedMonthCount} överbelastade personmånader`
              : `${summaryMetrics.underutilizedPeopleCount} resurser under 60 %`}
          </span>
        </div>
        {attentionItems.length > 0 ? (
          <div className="resource-attention-list">
            {attentionItems.map((item) => {
              const monthIndex = item.period ? Number(item.period.split('-')[1]) - 1 : null;
              return (
                <div className={`resource-attention-item ${item.category}`} key={`${item.person.id}-${item.period || 'period'}`}>
                  <div className="resource-attention-person">
                    <strong>{item.person.name}</strong>
                    <span>
                      {item.person.team_name || 'Inget team'}
                      {item.period ? ` · ${MONTH_NAMES[monthIndex]} ${item.period.slice(0, 4)}` : ''}
                    </span>
                  </div>
                  <div className="resource-attention-load">
                    <strong>{item.utilizationPct}%</strong>
                    <span>{Math.round(item.demandHours)} / {item.capacityHours} h</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="resource-attention-empty">
            Inga resurser ligger under 60 % eller över 100 % under {periodLabel}.
          </p>
        )}
      </section>

      {/* 1. People Matrix View */}
      {viewMode === 'people' && (
        <div className="matrix-container">
          <div className="matrix-header-title">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <i className="fa-solid fa-calendar-week" style={{ color: 'var(--primary)' }}></i>
              <h3 style={{ fontSize: '15px', fontWeight: 700 }}>{periodLabel} · resursutnyttjande per månad</h3>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                Klicka på en person för aktivitetsdetaljer · timmar visas som behov / kapacitet
                {quarterFocus === 'ALL' ? ' · helårsvyn kan scrollas i sidled' : ''}
              </span>
            </div>

            <div className="util-legend">
              <span className="util-legend-item">
                <span style={{ background: 'var(--util-overbooked)' }}></span>{'>100% överbelastad'}
              </span>
              <span className="util-legend-item">
                <span style={{ background: 'var(--util-high)' }}></span>90–100% hög
              </span>
              <span className="util-legend-item">
                <span style={{ background: 'var(--util-optimal)' }}></span>60–89% balanserad
              </span>
              <span className="util-legend-note">{'<60% låg beläggning (neutral)'}</span>
            </div>
          </div>

          <div className="matrix-table-wrapper">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th style={{ minWidth: '260px' }}>Resurs &amp; team</th>
                  {visibleMonths.map((m) => {
                    const monthIdx = parseInt(m.split('-')[1], 10) - 1;
                    return (
                      <th key={m} style={{ textAlign: 'center', minWidth: '85px' }}>
                        {MONTH_NAMES[monthIdx]}
                      </th>
                    );
                  })}
                  <th style={{ textAlign: 'center', minWidth: '110px' }}>Period</th>
                </tr>
              </thead>
              <tbody>
                {sortedPeople.map((pm) => {
                  const p = pm.person;
                  const isExpanded = expandedPersonId === p.id;
                  const weeklyHours = p.default_weekly_hours ?? 40;

                  // Collect all assigned tasks across months
                  const allTasks = [];
                  const seenTaskIds = new Set();
                  Object.values(pm.monthlyData).forEach((m) => {
                    m.tasks.forEach((t) => {
                      if (!seenTaskIds.has(t.work_item_id)) {
                        seenTaskIds.add(t.work_item_id);
                        allTasks.push(t);
                      }
                    });
                  });

                  return (
                    <React.Fragment key={p.id}>
                      <tr onClick={() => togglePersonExpand(p.id)} style={{ cursor: 'pointer' }}>
                        <td>
                          <div className="matrix-person-cell">
                            <i
                              className={`fa-solid fa-chevron-${isExpanded ? 'down' : 'right'}`}
                              style={{ fontSize: '11px', color: 'var(--text-muted)', width: '12px' }}
                            ></i>
                            <span className="avatar">{p.avatar_initials || 'P'}</span>
                            <div className="person-name-box">
                              <span className="person-name-text">{p.name}</span>
                              <span className="person-role-text">
                                {p.role} • <span style={{ color: 'var(--primary)' }}>{p.team_name || 'Inget team'}</span>
                              </span>
                            </div>
                            <span className="weekly-hours-chip" title="Standard veckotimmar — fördelade per arbetsdag">
                              {weeklyHours} h/v
                            </span>
                            {canEdit && <div className="row-actions">
                              <button
                                type="button"
                                className="row-action-btn"
                                title={`Redigera ${p.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openPersonModal('edit', p);
                                }}
                              >
                                <i className="fa-solid fa-pen"></i>
                              </button>
                              <button
                                type="button"
                                className="row-action-btn danger"
                                title={`Ta bort ${p.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  requestDeletePerson(p);
                                }}
                              >
                                <i className="fa-solid fa-trash"></i>
                              </button>
                            </div>}
                          </div>
                        </td>

                        {visibleMonths.map((m) => {
                          const mData = pm.monthlyData[m];
                          const statusClass = utilizationClass(mData.utilizationPct);

                          const taskSummary = mData.tasks.map((t) => `• ${t.work_item_name} (${t.monthlyDemandHours}h)`).join('\n');
                          const tooltip = `${p.name} — ${m}\nBehov: ${mData.demandHours}h / Kapacitet: ${mData.capacityHours}h (${mData.utilizationPct}%)\n${
                            taskSummary ? `\nTilldelade aktiviteter:\n${taskSummary}` : '\nInga aktuella aktivitetstilldelningar'
                          }${canEdit ? '\n\n[Klicka på cellen för att justera kapacitet]' : ''}`;

                          return (
                            <td key={m} className="util-cell">
                              <div
                                className={`util-badge-box ${statusClass}${canEdit ? ' editable' : ''}`}
                                title={tooltip}
                                onClick={canEdit ? (e) => handleOpenCapEditor(p, m, mData.capacityHours, e) : undefined}
                                aria-label={`${p.name}, ${m}: ${mData.utilizationPct}% utnyttjande, ${Math.round(mData.demandHours)} av ${mData.capacityHours} timmar`}
                              >
                                <span>{mData.utilizationPct}%</span>
                                <span className="util-hours-sub">
                                  {Math.round(mData.demandHours)} / {mData.capacityHours} h
                                </span>
                              </div>
                            </td>
                          );
                        })}

                        <td className="util-cell" style={{ fontWeight: 800 }}>
                          <div className={`util-badge-box ${utilizationClass(pm.periodSummary.utilizationPct)}`}>
                            <span>{pm.periodSummary.utilizationPct}%</span>
                            <span className="util-hours-sub">
                              {Math.round(pm.periodSummary.totalDemand)} / {pm.periodSummary.totalCapacity} h
                            </span>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Drawer for Person's Tasks */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={visibleMonths.length + 2} style={{ padding: 0 }}>
                            <div className="person-expanded-drawer">
                              <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '8px', color: 'var(--text-primary)' }}>
                                <i className="fa-solid fa-list-check" style={{ marginRight: '6px', color: 'var(--primary)' }}></i>
                                Aktuella aktiviteter &amp; projektallokeringar för {p.name} ({allTasks.length} st):
                              </div>
                              {allTasks.length === 0 ? (
                                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Inga aktiviteter tilldelade just nu.</div>
                              ) : (
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '8px' }}>
                                  {allTasks.map((t) => (
                                    <div key={t.work_item_id} className="expanded-task-item">
                                      <div>
                                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t.work_item_name}</div>
                                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Projekt: {t.project_name}</div>
                                      </div>
                                      <span className="badge badge-team">{t.allocated_hours}h totalt</span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Day-based capacity formula for this person */}
                              <div className="drawer-section">
                                <span className="drawer-section-title">
                                  <i className="fa-solid fa-calculator"></i>
                                  Dagbaserad månadskapacitet för {p.name} @ {weeklyHours} h/vecka — ({weeklyHours} ÷ 5) × arbetsdagar:
                                </span>
                                <div className="working-days-strip">
                                  {monthCapacityContext.map((mc) => (
                                    <span
                                      key={mc.month}
                                      className="working-days-chip"
                                      title={`${mc.label}: ${mc.workingDays} arbetsdagar`}
                                    >
                                      <strong>{mc.label}</strong> {mc.workingDays} wd · {capacityFor(weeklyHours, mc.month).toFixed(1)} h
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. Squads & Tribes Aggregate View */}
      {viewMode === 'squads' && (
        <div className="matrix-container">
          <div className="matrix-header-title">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 700 }}>Team &amp; tribe — sammanfattat utnyttjande</h3>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                Behov mot kapacitet per team{quarterFocus === 'ALL' ? ' · scrolla i sidled för hela året' : ''}
              </span>
            </div>
            <div className="util-legend">
              <span className="util-legend-item">
                <span style={{ background: 'var(--util-overbooked)' }}></span>{'>100%'}
              </span>
              <span className="util-legend-item">
                <span style={{ background: 'var(--util-high)' }}></span>90–100%
              </span>
              <span className="util-legend-item">
                <span style={{ background: 'var(--util-optimal)' }}></span>60–89%
              </span>
              <span className="util-legend-note">{'<60% låg beläggning (neutral)'}</span>
            </div>
          </div>

          <div className="matrix-table-wrapper">
            <table className="matrix-table">
              <thead>
                <tr>
                  <th style={{ minWidth: '260px' }}>Team</th>
                  <th style={{ minWidth: '170px' }}>Tribe</th>
                  {visibleMonths.map((m) => {
                    const monthIdx = parseInt(m.split('-')[1], 10) - 1;
                    return (
                      <th key={m} style={{ textAlign: 'center', minWidth: '85px' }}>
                        {MONTH_NAMES[monthIdx]}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filteredTeamAggregates.length === 0 ? (
                  <tr>
                    <td colSpan={visibleMonths.length + 2} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      Inga team matchar de valda filtren.
                    </td>
                  </tr>
                ) : filteredTeamAggregates.map((tm) => {
                  const isPseudoRow = tm.id === 'unassigned-team';
                  return (
                    <tr key={tm.id}>
                      <td>
                        <div className="matrix-person-cell">
                          <span className="badge badge-team" style={{ width: '32px', textAlign: 'center' }}>
                            {tm.code}
                          </span>
                          <div className="person-name-box">
                            <span className="person-name-text">{tm.name}</span>
                            <span className="person-role-text">{teamMemberCount(tm.id)} resurser</span>
                          </div>
                          {canEdit && !isPseudoRow && (
                            <div className="row-actions">
                              <button
                                type="button"
                                className="row-action-btn"
                                title={`Redigera ${tm.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openTeamModal('edit', tm);
                                }}
                              >
                                <i className="fa-solid fa-pen"></i>
                              </button>
                              <button
                                type="button"
                                className="row-action-btn danger"
                                title={`Ta bort ${tm.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  requestDeleteTeam(tm);
                                }}
                              >
                                <i className="fa-solid fa-trash"></i>
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-tribe matrix-tribe-badge">
                          {tm.tribe_id ? tribeNameById.get(tm.tribe_id) || 'Okänd tribe' : 'Ingen tribe'}
                        </span>
                      </td>

                      {visibleMonths.map((m) => {
                        const mData = tm.monthlyData[m] || { capacity: 0, demand: 0, utilizationPct: 0, status: 'OPTIMAL' };
                        const statusClass = utilizationClass(mData.utilizationPct);
                        return (
                          <td key={m} className="util-cell">
                            <div className={`util-badge-box ${statusClass}`}>
                              <span>{mData.utilizationPct}%</span>
                              <span className="util-hours-sub">
                                {Math.round(mData.demand)} / {mData.capacity} h
                              </span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Monthly Chart Overview */}
      {viewMode === 'chart' && (
        <div className="matrix-container chart-container">
          <h3 style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
            {periodLabel} · valt urvals behov mot tillgänglig kapacitet
          </h3>
          <div className="chart-legend">
            <span className="chart-legend-item">
              <span className="chart-legend-swatch" style={{ background: 'var(--util-overbooked)' }}></span>
              Överbokad ({'>100%'})
            </span>
            <span className="chart-legend-item">
              <span className="chart-legend-swatch" style={{ background: 'var(--util-high)' }}></span>
              Hög (90–100%)
            </span>
            <span className="chart-legend-item">
              <span className="chart-legend-swatch" style={{ background: 'var(--util-optimal)' }}></span>
              Balanserad (60–89%)
            </span>
            <span className="chart-legend-item">
              Låg beläggning ({'<60%'}, neutral)
            </span>
            <span className="chart-legend-item">
              <span className="chart-legend-swatch" style={{ background: 'rgba(148, 163, 184, 0.3)' }}></span>
              Tillgänglig kapacitet (bakgrund)
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {visibleMonths.map((m) => {
              const pData = filteredPortfolioMonthlyData[m];
              if (!pData) return null;
              const maxVal = chartMax;
              const demWidth = `${(pData.demand / maxVal) * 100}%`;
              const capWidth = `${(pData.capacity / maxVal) * 100}%`;
              const [yy, mm] = m.split('-').map(Number);
              const monthIdx = mm - 1;
              const statusClass = utilizationClass(pData.utilizationPct);

              return (
                <div key={m} className="chart-bar-row">
                  <div className="chart-month-label">
                    <span>{MONTH_NAMES[monthIdx]} {yy}</span>
                    <span className="chart-month-sub">
                      {getWorkingDaysInMonth(yy, mm)} arbetsdagar · {pData.capacity} h kapacitet
                    </span>
                  </div>
                  <div className="chart-bars-wrapper">
                    <div
                      className={`chart-bar chart-bar-demand ${statusClass}`}
                      style={{ width: demWidth }}
                      title={`Behov: ${pData.demand}h / ${pData.capacity}h kapacitet (${pData.utilizationPct}%)`}
                    ></div>
                    <div className="chart-bar chart-bar-capacity" style={{ width: capWidth }} title={`Kapacitet: ${pData.capacity}h`}></div>
                  </div>
                  <span className={`util-chip ${statusClass}`}>{pData.utilizationPct}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Capacity Override Modal (existing record flow + day-based formula) */}
      {editingCapacity && (
        <div className="modal-overlay" onClick={() => setEditingCapacity(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                <i className="fa-solid fa-clock-rotate-left" style={{ marginRight: '8px', color: 'var(--primary)' }}></i>
                Justera månadskapacitet
              </h3>
              <button className="btn-icon" onClick={() => setEditingCapacity(null)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSaveCapOverride}>
              <div className="modal-body">
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Uppdaterar kapacitet för <strong>{editingCapacity.personName}</strong> i <strong>{editingCapacity.month}</strong>.
                </div>

                <div className="capacity-formula-box">
                  <i className="fa-solid fa-calculator"></i>
                  <span>
                    Dagbaserad baslinje: <strong>{capModalWorkingDays} arbetsdagar</strong> × (
                    <strong>{editingCapacity.weeklyHours} h/vecka ÷ 5</strong>) = <strong>{capModalBaseline.toFixed(1)} h</strong>
                  </span>
                </div>

                <div className="form-group">
                  <label className="form-label">Tillgängliga kapacitetstimmar *</label>
                  <input
                    type="number"
                    min="0"
                    max="300"
                    className="form-input"
                    value={overrideHours}
                    onChange={(e) => setOverrideHours(e.target.value)}
                    required
                  />
                  <span className="form-hint">
                    Baslinje = (veckotimmar ÷ 5) × antalet arbetsdagar i månaden — t.ex. 40 h/vecka · 21 arbetsdagar → 168,0 h. Ange totalt antal tillgängliga timmar denna månad.
                  </span>
                </div>

                <div className="form-group">
                  <label className="form-label">Justeringsanledning / anteckningar</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="T.ex. godkänd semester, helgdagar, uppstart"
                    value={overrideNotes}
                    onChange={(e) => setOverrideNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setEditingCapacity(null)}>
                  Avbryt
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingCap}>
                  <i className="fa-solid fa-check"></i>
                  <span>{savingCap ? 'Sparar…' : 'Uppdatera kapacitet'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Specialist Modal */}
      {personModal && (
        <div className="modal-overlay" onClick={closePersonModal}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                <i
                  className={`fa-solid ${personModal.mode === 'create' ? 'fa-user-plus' : 'fa-pen'}`}
                  style={{ marginRight: '8px', color: 'var(--primary)' }}
                ></i>
                {personModal.mode === 'create' ? 'Lägg till resurs' : `Redigera resurs — ${personModal.person.name}`}
              </h3>
              <button className="btn-icon" onClick={closePersonModal}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSavePerson}>
              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Namn *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="T.ex. Ada Lovelace"
                      value={personForm.name}
                      onChange={(e) => setPersonForm((f) => ({ ...f, name: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Roll / titel *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="T.ex. Senior backend-utvecklare"
                      value={personForm.role}
                      onChange={(e) => setPersonForm((f) => ({ ...f, role: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">E-post *</label>
                  <input
                    type="email"
                    className="form-input"
                    placeholder="name@company.com"
                    value={personForm.email}
                    onChange={(e) => setPersonForm((f) => ({ ...f, email: e.target.value }))}
                    required
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Team</label>
                    <select
                      className="form-select"
                      value={personForm.team_id}
                      onChange={(e) => setPersonForm((f) => ({ ...f, team_id: e.target.value }))}
                    >
                      <option value="">Inget team (ej tilldelad)</option>
                      {hierarchyData.tribes.map((tribe) => {
                        const tribeTeams = hierarchyData.teams.filter((t) => t.tribe_id === tribe.id);
                        if (tribeTeams.length === 0) return null;
                        return (
                          <optgroup key={tribe.id} label={tribe.name}>
                            {tribeTeams.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name} ({t.code})
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Standard veckotimmar</label>
                    <input
                      type="number"
                      min="1"
                      max="80"
                      step="1"
                      className="form-input"
                      value={personForm.default_weekly_hours}
                      onChange={(e) => setPersonForm((f) => ({ ...f, default_weekly_hours: e.target.value }))}
                    />
                  </div>
                </div>

                <span className="form-hint">
                  Månadskapaciteten beräknas dagbaserat: (veckotimmar ÷ 5) × arbetsdagar i månaden — t.ex. 40 h/vecka → 21 arbetsdagar · 168,0 h.
                </span>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={closePersonModal}>
                  Avbryt
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingPerson}>
                  <i className="fa-solid fa-check"></i>
                  <span>{savingPerson ? 'Sparar…' : personModal.mode === 'create' ? 'Lägg till resurs' : 'Spara ändringar'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Squad Modal */}
      {teamModal && (
        <div className="modal-overlay" onClick={closeTeamModal}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                <i
                  className={`fa-solid ${teamModal.mode === 'create' ? 'fa-people-group' : 'fa-pen'}`}
                  style={{ marginRight: '8px', color: 'var(--primary)' }}
                ></i>
                {teamModal.mode === 'create' ? 'Lägg till team' : `Redigera team — ${teamModal.team.name}`}
              </h3>
              <button className="btn-icon" onClick={closeTeamModal}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSaveTeam}>
              <div className="modal-body">
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Teamnamn *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="T.ex. Payments Platform"
                      value={teamForm.name}
                      onChange={(e) => setTeamForm((f) => ({ ...f, name: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Kod *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="T.ex. PAY"
                      maxLength={6}
                      value={teamForm.code}
                      onChange={(e) => setTeamForm((f) => ({ ...f, code: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Tribe *</label>
                    <select
                      className="form-select"
                      value={teamForm.tribe_id}
                      onChange={(e) => setTeamForm((f) => ({ ...f, tribe_id: e.target.value }))}
                      required
                    >
                      <option value="">Välj tribe…</option>
                      {hierarchyData.tribes.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {tr.name} ({tr.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Fokusområde</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="T.ex. ISO 20022-migration"
                      value={teamForm.focus_area}
                      onChange={(e) => setTeamForm((f) => ({ ...f, focus_area: e.target.value }))}
                    />
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={closeTeamModal}>
                  Avbryt
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingTeam}>
                  <i className="fa-solid fa-check"></i>
                  <span>{savingTeam ? 'Sparar…' : teamModal.mode === 'create' ? 'Lägg till team' : 'Spara ändringar'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="modal-overlay" onClick={() => !deleting && setDeleteTarget(null)}>
          <div className="modal-card modal-card-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                <i className="fa-solid fa-triangle-exclamation" style={{ marginRight: '8px', color: 'var(--util-overbooked)' }}></i>
                Ta bort {deleteTarget.kind === 'person' ? 'resurs' : 'team'}
              </h3>
              <button className="btn-icon" onClick={() => setDeleteTarget(null)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div className="modal-body">
              <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                Ta bort <strong>{deleteTarget.name}</strong>? Detta går inte ångra.
              </span>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)}>
                Avbryt
              </button>
              <button type="button" className="btn btn-danger" disabled={deleting} onClick={handleConfirmDelete}>
                <i className="fa-solid fa-trash"></i>
                <span>{deleting ? 'Tar bort…' : 'Ta bort'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
