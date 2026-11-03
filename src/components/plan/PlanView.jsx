import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
import {
  getCenteredViewport,
  calculateFitCoordinates,
  formatShortDate,
  todayISO,
  addDaysISO,
  ZOOM_SPAN_DAYS,
  ZOOM_LABELS
} from '../../utils/dateUtils.js';
import WorkItemModal from './WorkItemModal.jsx';
import PhaseModal from './PhaseModal.jsx';
import DependencyModal from './DependencyModal.jsx';

// Status är endast GREEN / YELLOW / RED (kanonisk R/G/Y)
const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };

const normalizeStatus = (status) => {
  const s = String(status || '').toUpperCase();
  return s === 'YELLOW' || s === 'RED' ? s : 'GREEN';
};

export default function PlanView() {
  const { projectsData, hierarchyData, selectedProjectId, setSelectedProjectId, refreshAll, addToast } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [zoomLevel, setZoomLevel] = useState('YEAR'); // '1M', '3M', '6M', '12M', 'YEAR'
  // Datumet som ligger i mitten av tidslinjen (standard: idag)
  const [centerDate, setCenterDate] = useState(todayISO());
  const [levelFilter, setLevelFilter] = useState('ALL'); // 'ALL', 'PROJECTS', 'PHASES', 'TASKS'
  // Projektval delas med övriga vyer (Portfölj → Plan → Resurser → Management → Presentation)
  const projectFilter = selectedProjectId || 'ALL';
  const setProjectFilter = (value) => setSelectedProjectId(value === 'ALL' ? null : value);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0); // Measured timeline panel width (Fit Year + zoom overflow)
  const [phaseModalOpen, setPhaseModalOpen] = useState(false);
  const [editingPhase, setEditingPhase] = useState(null);
  const [defaultProjectId, setDefaultProjectId] = useState(null);
  const [depModalOpen, setDepModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState('GANTT'); // 'GANTT' | 'TABLE'
  const [teamFilter, setTeamFilter] = useState('ALL'); // 'ALL' eller ett enskilt team-id
  const [tribeFilter, setTribeFilter] = useState('ALL'); // 'ALL' eller ett enskilt tribe-id
  const [domainFilter, setDomainFilter] = useState('ALL'); // 'ALL' eller ett enskilt domain-id

  // Allt är utfällt som standard; vi sparar bara det användaren fällt ihop
  const [collapsedProjects, setCollapsedProjects] = useState({});
  const [collapsedPhases, setCollapsedPhases] = useState({});

  const [selectedItemId, setSelectedItemId] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [selectedPhaseId, setSelectedPhaseId] = useState(null);

  const treePanelRef = useRef(null);
  const timelinePanelRef = useRef(null);

  // Measure the timeline panel so Fit Year matches the viewport exactly and zoomed modes can overflow
  useEffect(() => {
    const el = timelinePanelRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Synchronized vertical scroll
  const handleTreeScroll = (e) => {
    if (timelinePanelRef.current) {
      timelinePanelRef.current.scrollTop = e.target.scrollTop;
    }
  };

  const handleTimelineScroll = (e) => {
    if (treePanelRef.current) {
      treePanelRef.current.scrollTop = e.target.scrollTop;
    }
  };

  const toggleProject = (id) => {
    setCollapsedProjects((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const togglePhase = (id) => {
    setCollapsedPhases((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAll = () => {
    setCollapsedProjects({});
    setCollapsedPhases({});
  };

  const collapseAll = () => {
    const allPh = {};
    projectsData.projects.forEach((p) => {
      (p.phases || []).forEach((ph) => { allPh[ph.id] = true; });
    });
    setCollapsedProjects({});
    setCollapsedPhases(allPh);
  };

  const activeFilterCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (domainFilter !== 'ALL' ? 1 : 0) +
    (tribeFilter !== 'ALL' ? 1 : 0) +
    (teamFilter !== 'ALL' ? 1 : 0) +
    (levelFilter !== 'ALL' ? 1 : 0);

  const clearFilters = () => {
    setStatusFilter('ALL');
    setDomainFilter('ALL');
    setTribeFilter('ALL');
    setTeamFilter('ALL');
    setLevelFilter('ALL');
    setSearchQuery('');
  };

  const jumpToToday = () => setCenterDate(todayISO());

  // Bläddra ett halvt fönster bakåt/framåt
  const shiftWindow = (direction) => {
    const step = Math.floor((ZOOM_SPAN_DAYS[zoomLevel] || 365) / 2);
    setCenterDate((c) => addDaysISO(c, direction * step));
  };

  // Mushjul över tidslinjen = zooma in/ut (mitten behålls)
  const zoomLevelRef = useRef(zoomLevel);
  useEffect(() => {
    zoomLevelRef.current = zoomLevel;
  }, [zoomLevel]);

  useEffect(() => {
    const el = timelinePanelRef.current;
    if (!el) return;
    const ORDER = ['1M', '3M', '6M', '12M', 'YEAR'];
    const onWheel = (e) => {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      if (!e.ctrlKey && !e.altKey && el.scrollHeight > el.clientHeight) return; // vanlig scroll = scrolla rader
      e.preventDefault();
      const idx = ORDER.indexOf(zoomLevelRef.current);
      const next = e.deltaY > 0 ? Math.min(ORDER.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (ORDER[next] !== zoomLevelRef.current) setZoomLevel(ORDER[next]);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleZoomChange = (mode) => setZoomLevel(mode);

  // Fönstret med centerDate i mitten – får alltid plats på skärmen (ingen sidscroll)
  const viewport = useMemo(() => getCenteredViewport(zoomLevel, centerDate), [zoomLevel, centerDate]);
  const innerWidthPx = containerWidth;
  const isCenteredOnToday = centerDate === todayISO();

  // Org-hierarki-lookup för org-filtret: team-id → tribe-id / domain-id
  const teamOrgMap = useMemo(() => {
    const tribeDomain = {};
    (hierarchyData.tribes || []).forEach((tr) => { tribeDomain[tr.id] = tr.domain_id; });
    const map = {};
    (hierarchyData.teams || []).forEach((t) => {
      map[t.id] = { tribeId: t.tribe_id, domainId: tribeDomain[t.tribe_id] };
    });
    return map;
  }, [hierarchyData.tribes, hierarchyData.teams]);

  // Flatten visible rows (respecting Level and Project filters)
  const visibleRows = useMemo(() => {
    const rows = [];
    const filteredProjects = projectFilter === 'ALL'
      ? projectsData.projects
      : projectsData.projects.filter((p) => p.id === projectFilter);

    filteredProjects.forEach((project) => {
      const projExpanded = levelFilter === 'TASKS' ? true : !collapsedProjects[project.id];
      const showPhases = levelFilter !== 'PROJECTS';
      const showItems = levelFilter === 'ALL' || levelFilter === 'TASKS';

      rows.push({
        type: 'project',
        id: project.id,
        data: project,
        isExpanded: projExpanded,
        level: 1
      });

      if (projExpanded && showPhases) {
        project.phases.forEach((phase) => {
          const phaseExpanded = levelFilter === 'TASKS' ? true : !collapsedPhases[phase.id];

          rows.push({
            type: 'phase',
            id: phase.id,
            projectId: project.id,
            data: phase,
            isExpanded: phaseExpanded,
            level: 2
          });

          if (phaseExpanded && showItems) {
            phase.workItems.forEach((item) => {
              const itemSearchMatch = !searchQuery || item.name.toLowerCase().includes(searchQuery.toLowerCase()) || item.description?.toLowerCase().includes(searchQuery.toLowerCase());
              const itemStatusMatch = statusFilter === 'ALL' || normalizeStatus(item.status) === statusFilter;
              const itemAssignments = item.assignments || [];
              const itemOrgMatch =
                (teamFilter === 'ALL' || itemAssignments.some((a) => a.team_id === teamFilter)) &&
                (tribeFilter === 'ALL' || itemAssignments.some((a) => teamOrgMap[a.team_id]?.tribeId === tribeFilter)) &&
                (domainFilter === 'ALL' || itemAssignments.some((a) => teamOrgMap[a.team_id]?.domainId === domainFilter));

              if (itemSearchMatch && itemStatusMatch && itemOrgMatch) {
                rows.push({
                  type: 'item',
                  id: item.id,
                  phaseId: phase.id,
                  projectId: project.id,
                  data: item,
                  level: 3
                });
              }
            });
          }
        });
      }
    });

    return rows;
  }, [projectsData.projects, collapsedProjects, collapsedPhases, searchQuery, statusFilter, teamFilter, tribeFilter, domainFilter, teamOrgMap, levelFilter, projectFilter]);

  // Aktuellt projekt för tabellvy + .ics-export (delat projektval, fallback till projektfiltret)
  const activeProjectId = selectedProjectId || (projectFilter !== 'ALL' ? projectFilter : null);

  // Aktivitetsrader för tabellvyn, filtrerade (domän + tribe + team + status, AND)
  const tableRows = useMemo(() => {
    const scopedProjects = activeProjectId
      ? projectsData.projects.filter((p) => p.id === activeProjectId)
      : projectsData.projects;
    const rows = [];
    scopedProjects.forEach((project) => {
      (project.phases || []).forEach((phase) => {
        (phase.workItems || []).forEach((item) => {
          if (statusFilter !== 'ALL' && normalizeStatus(item.status) !== statusFilter) return;
          const itemAssignments = item.assignments || [];
          if (teamFilter !== 'ALL' && !itemAssignments.some((a) => a.team_id === teamFilter)) return;
          if (tribeFilter !== 'ALL' && !itemAssignments.some((a) => teamOrgMap[a.team_id]?.tribeId === tribeFilter)) return;
          if (domainFilter !== 'ALL' && !itemAssignments.some((a) => teamOrgMap[a.team_id]?.domainId === domainFilter)) return;
          rows.push({ phase, item });
        });
      });
    });
    rows.sort((a, b) => String(a.item.start_date || '').localeCompare(String(b.item.start_date || '')));
    return rows;
  }, [projectsData.projects, activeProjectId, statusFilter, teamFilter, tribeFilter, domainFilter, teamOrgMap]);

  // Dependency coordinate map for SVG arrows inside current viewport
  const dependencyLines = useMemo(() => {
    const rowPositions = {};
    visibleRows.forEach((row, index) => {
      rowPositions[row.id] = index;
    });

    const lines = [];
    const ROW_H = 46; // px

    projectsData.dependencies.forEach((dep) => {
      const predRowIdx = rowPositions[dep.predecessor_id];
      const succRowIdx = rowPositions[dep.successor_id];

      if (predRowIdx !== undefined && succRowIdx !== undefined) {
        const predItem = projectsData.flatWorkItems.find((i) => i.id === dep.predecessor_id);
        const succItem = projectsData.flatWorkItems.find((i) => i.id === dep.successor_id);

        if (predItem && succItem) {
          const predCoords = calculateFitCoordinates(predItem.start_date, predItem.end_date, viewport.startDate, viewport.totalDays);
          const succCoords = calculateFitCoordinates(succItem.start_date, succItem.end_date, viewport.startDate, viewport.totalDays);

          if ((predCoords.isVisible || succCoords.isVisible) && innerWidthPx > 0) {
            // Pixel coordinates (SVG path data does not support percentages)
            const startX = (Math.max(0, Math.min(100, predCoords.leftPct + predCoords.widthPct)) / 100) * innerWidthPx;
            const startY = predRowIdx * ROW_H + ROW_H / 2;
            const endX = (Math.max(0, Math.min(100, succCoords.leftPct)) / 100) * innerWidthPx;
            const endY = succRowIdx * ROW_H + ROW_H / 2;

            lines.push({
              id: dep.id,
              startX,
              startY,
              endX,
              endY,
              type: dep.type
            });
          }
        }
      }
    });

    return lines;
  }, [visibleRows, projectsData.dependencies, projectsData.flatWorkItems, viewport, innerWidthPx]);

  // Today marker: always the real current date (only visible when the viewport contains it)
  const todayStr = useMemo(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  }, []);

  const todayCoords = useMemo(() => {
    const c = calculateFitCoordinates(todayStr, todayStr, viewport.startDate, viewport.totalDays);
    // Mitt i dagens cell (rå position, inte den klampade bredden)
    return { ...c, centerPct: c.rawLeft + c.rawWidth / 2 };
  }, [viewport, todayStr]);

  const handleEditItem = (item, e) => {
    e.stopPropagation();
    setEditingItem(item);
    setModalOpen(true);
  };

  const handleAddNew = (phaseId = null) => {
    setEditingItem(null);
    setSelectedPhaseId(phaseId);
    setModalOpen(true);
  };

  const handleEditPhase = (phase, projectId, e) => {
    e.stopPropagation();
    setEditingPhase(phase);
    setDefaultProjectId(projectId);
    setPhaseModalOpen(true);
  };

  const handleAddPhase = (projectId = null) => {
    setEditingPhase(null);
    setDefaultProjectId(projectId || (projectFilter !== 'ALL' ? projectFilter : projectsData.projects[0]?.id || null));
    setPhaseModalOpen(true);
  };

  const handleDeleteItem = async (item) => {
    if (!window.confirm(`Ta bort "${item.name}"? Detta kan inte ångras.`)) return;
    try {
      await api.deleteWorkItem(item.id);
      addToast('Aktiviteten togs bort.', 'success');
      await refreshAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const getStatusBadge = (status) => {
    const norm = normalizeStatus(status);
    return <span className={`badge badge-${norm.toLowerCase()}`}>{STATUS_LABELS[norm]}</span>;
  };

  const getStatusDot = (status) => {
    const norm = normalizeStatus(status);
    return <span className={`status-dot status-dot-${norm.toLowerCase()}`} title={`Status: ${STATUS_LABELS[norm]}`} aria-label={STATUS_LABELS[norm]}></span>;
  };

  const getStatusBarClass = (status) => `gantt-bar-${normalizeStatus(status).toLowerCase()}`;

  // Milstolpar får alltid egen mörk/neutral diamantfärg, oberoende av status
  const getMilestoneClass = () => 'milestone-neutral';


  return (
    <div className="gantt-view-container">
      {/* Rad 1: vy, sök, projekt, filter + skapa-knappar */}
      <div className="gantt-toolbar">
        <div className="toolbar-left">
          <div className="zoom-switcher" role="tablist" aria-label="Visningsläge">
            <button
              type="button"
              className={`zoom-btn ${viewMode === 'GANTT' ? 'active' : ''}`}
              onClick={() => setViewMode('GANTT')}
              title="Visa som tidslinje"
            >
              <i className="fa-solid fa-chart-gantt"></i> Tidslinje
            </button>
            <button
              type="button"
              className={`zoom-btn ${viewMode === 'TABLE' ? 'active' : ''}`}
              onClick={() => setViewMode('TABLE')}
              title="Visa som tabell"
            >
              <i className="fa-solid fa-table-list"></i> Tabell
            </button>
          </div>

          <div className="search-input-wrapper">
            <i className="fa-solid fa-magnifying-glass"></i>
            <input
              type="text"
              className="search-input"
              placeholder="Sök aktivitet…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <button
            type="button"
            className={`btn btn-secondary btn-compact ${filtersOpen || activeFilterCount > 0 ? 'btn-toggled' : ''}`}
            onClick={() => setFiltersOpen((o) => !o)}
            title="Visa fler filter"
            aria-expanded={filtersOpen}
          >
            <i className="fa-solid fa-filter"></i>
            <span>Filter</span>
            {activeFilterCount > 0 && <span className="count-pill">{activeFilterCount}</span>}
          </button>
        </div>

        <div className="toolbar-right">
          {activeProjectId && (
            <a
              className="btn btn-secondary btn-compact"
              href={api.milestonesIcsUrl(activeProjectId)}
              download
              title="Hämta projektets milstolpar som kalenderfil (.ics)"
            >
              <i className="fa-solid fa-calendar-plus"></i>
              <span>Kalender</span>
            </a>
          )}
          <button className="btn btn-secondary btn-compact" onClick={() => setDepModalOpen(true)} title="Koppla ihop två aktiviteter">
            <i className="fa-solid fa-link"></i>
            <span>Nytt beroende</span>
          </button>
          <button className="btn btn-secondary btn-compact" onClick={() => handleAddPhase()} title="Lägg till en fas i ett projekt">
            <i className="fa-solid fa-layer-group"></i>
            <span>Ny fas</span>
          </button>
          <button className="btn btn-primary btn-compact" onClick={() => handleAddNew()} title="Lägg till en aktivitet eller milstolpe">
            <i className="fa-solid fa-plus"></i>
            <span>Ny aktivitet</span>
          </button>
        </div>
      </div>

      {/* Fler filter (fälls ut) */}
      {filtersOpen && (
        <div className="filter-bar">
          <label className="filter-field">
            <span>Status</span>
            <select className={`form-select toolbar-select ${statusFilter !== 'ALL' ? 'is-active' : ''}`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">Alla</option>
              <option value="GREEN">Grön</option>
              <option value="YELLOW">Gul</option>
              <option value="RED">Röd</option>
            </select>
          </label>
          <label className="filter-field">
            <span>Domän</span>
            <select className={`form-select toolbar-select ${domainFilter !== 'ALL' ? 'is-active' : ''}`} value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}>
              <option value="ALL">Alla domäner</option>
              {(hierarchyData.domains || []).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>Tribe</span>
            <select className={`form-select toolbar-select ${tribeFilter !== 'ALL' ? 'is-active' : ''}`} value={tribeFilter} onChange={(e) => setTribeFilter(e.target.value)}>
              <option value="ALL">Alla tribes</option>
              {(hierarchyData.tribes || []).map((tr) => (
                <option key={tr.id} value={tr.id}>{tr.name}</option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            <span>Team</span>
            <select className={`form-select toolbar-select ${teamFilter !== 'ALL' ? 'is-active' : ''}`} value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
              <option value="ALL">Alla team</option>
              {(hierarchyData.teams || []).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
          {viewMode === 'GANTT' && (
            <label className="filter-field">
              <span>Visa nivå</span>
              <select className={`form-select toolbar-select ${levelFilter !== 'ALL' ? 'is-active' : ''}`} value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
                <option value="ALL">Projekt, faser och aktiviteter</option>
                <option value="PROJECTS">Endast projekt</option>
                <option value="PHASES">Projekt och faser</option>
                <option value="TASKS">Allt utfällt</option>
              </select>
            </label>
          )}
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

      {/* Rad 2: tidslinjens kontroller */}
      {viewMode === 'GANTT' && (
        <div className="timeline-toolbar">
          <div className="toolbar-left">
            <button type="button" className="btn-link" onClick={expandAll} title="Visa alla faser och aktiviteter">
              <i className="fa-solid fa-angles-down"></i> Fäll ut alla
            </button>
            <button type="button" className="btn-link" onClick={collapseAll} title="Dölj aktiviteterna och visa bara faser">
              <i className="fa-solid fa-angles-up"></i> Fäll ihop alla
            </button>
            <div className="plan-legend" aria-label="Förklaring">
              <span><i className="legend-dot legend-green"></i>Grön</span>
              <span><i className="legend-dot legend-yellow"></i>Gul</span>
              <span><i className="legend-dot legend-red"></i>Röd</span>
              <span><i className="legend-diamond"></i>Milstolpe</span>
              <span><i className="legend-arrow fa-solid fa-arrow-right-long"></i>Beroende</span>
            </div>
          </div>

          <div className="toolbar-right">
            <div className="timeline-nav-pills" title="Bläddra i tiden">
              <button type="button" className="timeline-nav-btn" onClick={() => shiftWindow(-1)} aria-label="Bakåt i tiden">
                <i className="fa-solid fa-chevron-left"></i>
              </button>
              <span className="timeline-nav-label">{viewport.label}</span>
              <button type="button" className="timeline-nav-btn" onClick={() => shiftWindow(1)} aria-label="Framåt i tiden">
                <i className="fa-solid fa-chevron-right"></i>
              </button>
            </div>

            <button
              type="button"
              className={`btn btn-secondary btn-compact ${isCenteredOnToday ? '' : 'btn-toggled'}`}
              onClick={jumpToToday}
              disabled={isCenteredOnToday}
              title="Centrera tidslinjen på dagens datum"
            >
              <i className="fa-solid fa-crosshairs"></i> Idag
            </button>

            <div className="zoom-switcher" title="Zooma (även Ctrl + mushjul över tidslinjen)">
              {Object.entries(ZOOM_LABELS).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`zoom-btn ${zoomLevel === mode ? 'active' : ''}`}
                  onClick={() => handleZoomChange(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {viewMode === 'TABLE' ? (
        /* Tabellvy över aktiviteterna (per valt projekt) */
        <div className="plan-table-wrapper">
          <table className="plan-table">
            <thead>
              <tr>
                <th className="pt-name">Aktivitet</th>
                <th className="pt-date">Start</th>
                <th className="pt-date">Slut</th>
                <th className="pt-num">Klart</th>
                <th className="pt-person">Ansvarig</th>
                <th className="pt-team">Team</th>
                <th className="pt-num">Budget</th>
                <th className="pt-num">Resursbehov (h)</th>
                <th className="pt-status">Status</th>
                <th className="pt-deps">Beror på</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="pt-empty">
                    Inga aktiviteter matchar filtren. Prova att rensa filtren.
                  </td>
                </tr>
              ) : (
                tableRows.map(({ phase, item }) => {
                  const teams = [...new Set((item.assignments || []).map((a) => a.team_name).filter(Boolean))];
                  const predecessors = (item.dependencies || [])
                    .map((depId) => projectsData.flatWorkItems.find((i) => i.id === depId)?.name)
                    .filter(Boolean);
                  return (
                    <tr
                      key={item.id}
                      title="Klicka för att redigera aktiviteten"
                      onClick={() => { setEditingItem(item); setModalOpen(true); }}
                    >
                      <td className="pt-name">
                        <span className="pt-name-cell">
                          {item.is_milestone
                            ? <i className="fa-solid fa-diamond table-milestone-icon" title="Milstolpe"></i>
                            : <i className="fa-solid fa-check-circle table-task-icon"></i>}
                          <span className="pt-name-text">
                            <span className="pt-item-name">{item.name}</span>
                            <span className="pt-item-phase">{phase.name}</span>
                          </span>
                        </span>
                      </td>
                      <td className="pt-date">{formatShortDate(item.start_date)}</td>
                      <td className="pt-date">{item.is_milestone ? '–' : formatShortDate(item.end_date)}</td>
                      <td className="pt-num">{item.progress || 0}%</td>
                      <td className="pt-person">{item.primaryAssignee || '–'}</td>
                      <td className="pt-team">{teams.length > 0 ? teams.join(', ') : '–'}</td>
                      <td className="pt-num">{(Number(item.budget) || 0).toLocaleString('sv-SE')} kr</td>
                      <td className="pt-num">{item.allocatedHours || 0}</td>
                      <td className="pt-status">{getStatusBadge(item.status)}</td>
                      <td className="pt-deps">{predecessors.length > 0 ? predecessors.join(', ') : '–'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
      <div className="gantt-split-pane">
        {/* Vänster panel: Projekt → Fas → Aktivitet */}
        <div className="gantt-tree-panel">
          <div className="tree-header-row">
            <span className="tree-header-col-name" title="Klicka på pilen för att fälla ut/ihop. Dubbelklicka på en rad för att redigera.">
              Projekt / fas / aktivitet
            </span>
            <span className="tree-header-col-state">Status</span>
            <span className="tree-header-col-dates">Period</span>
            <span className="tree-header-col-progress">Klart</span>
            <span className="tree-header-col-assignee">Ansvarig</span>
          </div>

          <div className="tree-body" ref={treePanelRef} onScroll={handleTreeScroll}>
            {visibleRows.length === 0 && (
              <div className="tree-empty">
                <i className="fa-solid fa-magnifying-glass"></i>
                <p>Inga rader matchar sökningen eller filtren.</p>
                <button type="button" className="btn btn-secondary btn-compact" onClick={clearFilters}>Rensa filter</button>
              </div>
            )}
            {visibleRows.map((row) => {
              const isSelected = selectedItemId === row.id;

              if (row.type === 'project') {
                const p = row.data;
                return (
                  <div
                    key={row.id}
                    className={`tree-row tree-row-project ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedItemId(row.id)}
                  >
                    <span
                      className="tree-expander"
                      onClick={(e) => { e.stopPropagation(); toggleProject(p.id); }}
                      title={row.isExpanded ? 'Fäll ihop' : 'Fäll ut'}
                    >
                      <i className={`fa-solid fa-chevron-${row.isExpanded ? 'down' : 'right'}`}></i>
                    </span>
                    <div className="tree-name-wrapper">
                      <i className="fa-solid fa-folder tree-icon-project"></i>
                      <span className="tree-name-text" title={p.name}>{p.name}</span>
                    </div>
                    <div className="tree-meta-state">{getStatusDot(p.status)}</div>
                    <div className="tree-meta-dates">
                      {formatShortDate(p.computedStartDate || p.start_date)} – {formatShortDate(p.computedEndDate || p.end_date)}
                    </div>
                    <div className="tree-meta-progress">{p.computedProgress || 0}%</div>
                    <div className="tree-meta-assignee">
                      <span className="avatar" title={`Projektägare: ${p.owner_name || 'ej satt'}`}>
                        {p.owner_avatar || '–'}
                      </span>
                    </div>
                    <span className="tree-row-actions"></span>
                  </div>
                );
              }

              if (row.type === 'phase') {
                const ph = row.data;
                return (
                  <div
                    key={row.id}
                    className={`tree-row tree-row-phase ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedItemId(row.id)}
                    onDoubleClick={(e) => handleEditPhase(ph, row.projectId, e)}
                  >
                    <span className="tree-indent-1"></span>
                    <span
                      className="tree-expander"
                      onClick={(e) => { e.stopPropagation(); togglePhase(ph.id); }}
                      title={row.isExpanded ? 'Fäll ihop' : 'Fäll ut'}
                    >
                      <i className={`fa-solid fa-chevron-${row.isExpanded ? 'down' : 'right'}`}></i>
                    </span>
                    <div className="tree-name-wrapper">
                      <i className="fa-solid fa-layer-group tree-icon-phase"></i>
                      <span className="tree-name-text" title={ph.name}>{ph.name}</span>
                    </div>
                    <div className="tree-meta-state">{getStatusDot(ph.status)}</div>
                    <div className="tree-meta-dates">
                      {formatShortDate(ph.computedStartDate || ph.start_date)} – {formatShortDate(ph.computedEndDate || ph.end_date)}
                    </div>
                    <div className="tree-meta-progress">{ph.computedProgress || 0}%</div>
                    <div className="tree-meta-assignee">
                      <span className="tree-count" title={`${ph.workItemsCount || 0} aktiviteter i fasen`}>
                        {ph.workItemsCount || 0} st
                      </span>
                    </div>
                    <span className="tree-row-actions">
                      <button type="button" className="tree-row-action" title="Lägg till aktivitet i fasen" onClick={(e) => { e.stopPropagation(); handleAddNew(ph.id); }}>
                        <i className="fa-solid fa-plus"></i>
                      </button>
                      <button type="button" className="tree-row-action" title="Redigera fas" onClick={(e) => handleEditPhase(ph, row.projectId, e)}>
                        <i className="fa-solid fa-pen"></i>
                      </button>
                    </span>
                  </div>
                );
              }

              const item = row.data;
              return (
                <div
                  key={row.id}
                  className={`tree-row tree-row-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => setSelectedItemId(row.id)}
                  onDoubleClick={(e) => handleEditItem(item, e)}
                >
                  <span className="tree-indent-2"></span>
                  <div className="tree-name-wrapper">
                    <i
                      className={`fa-solid ${item.is_milestone ? 'fa-diamond tree-icon-milestone' : 'fa-circle-check tree-icon-item'}`}
                      title={item.is_milestone ? 'Milstolpe' : 'Aktivitet'}
                    ></i>
                    <span className="tree-name-text" title={item.name}>{item.name}</span>
                  </div>
                  <div className="tree-meta-state">{getStatusDot(item.status)}</div>
                  <div className="tree-meta-dates">
                    {item.is_milestone
                      ? formatShortDate(item.start_date)
                      : `${formatShortDate(item.start_date)} – ${formatShortDate(item.end_date)}`}
                  </div>
                  <div className="tree-meta-progress">{item.progress || 0}%</div>
                  <div className="tree-meta-assignee">
                    {item.primaryAssignee ? (
                      <span className="avatar" title={`Ansvarig: ${item.primaryAssignee}`}>{item.avatar || '?'}</span>
                    ) : (
                      <span className="tree-count" title="Ingen ansvarig ännu">–</span>
                    )}
                  </div>
                  <span className="tree-row-actions">
                    <button type="button" className="tree-row-action" title="Redigera" onClick={(e) => handleEditItem(item, e)}>
                      <i className="fa-solid fa-pen"></i>
                    </button>
                    <button type="button" className="tree-row-action tree-row-action-danger" title="Ta bort" onClick={(e) => { e.stopPropagation(); handleDeleteItem(item); }}>
                      <i className="fa-solid fa-trash-can"></i>
                    </button>
                  </span>
                </div>
              );
            })}
          </div>

        </div>

        {/* Right Timeline Canvas Panel - horizontal scrolling when zoomed into granular modes */}
        <div className="gantt-timeline-panel" ref={timelinePanelRef} onScroll={handleTimelineScroll}>
          <div className="timeline-inner-container" style={{ width: innerWidthPx ? `${innerWidthPx}px` : '100%' }}>
            {/* Dynamic Header based on active Zoom Level */}
            <div className="timeline-header">
              <div className="timeline-header-top">
                {viewport.topHeader.map((th, idx) => (
                  <div key={idx} className="timeline-header-top-cell" style={{ flex: th.flex }}>
                    {th.name}
                  </div>
                ))}
              </div>
              <div className="timeline-header-bottom">
                {viewport.bottomHeader.map((bh, idx) => (
                  <div key={idx} className={`timeline-header-bottom-cell ${bh.current ? 'is-current' : ''}`} style={{ flex: bh.flex }}>
                    <span>{bh.name}</span>
                    {bh.sub && <span style={{ fontSize: '8px', opacity: 0.7 }}>{bh.sub}</span>}
                  </div>
                ))}
              </div>
            </div>

            {/* Background Grid Lines & Today Marker */}
            <div className="timeline-grid-lines">
              {viewport.bottomHeader.map((bh, idx) => (
                <div key={idx} className={`grid-column-cell ${bh.current ? 'grid-column-current' : ''}`} style={{ flex: bh.flex }}></div>
              ))}
              {todayCoords.isVisible && (
                <div className="today-marker" style={{ left: `${todayCoords.centerPct}%` }}></div>
              )}
            </div>

            {/* SVG Dependency Lines */}
            <svg className="gantt-svg-overlay">
              <defs>
                <marker
                  id="arrow"
                  viewBox="0 0 10 10"
                  refX="6"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#c084fc" />
                </marker>
              </defs>
              {dependencyLines.map((line) => {
                const pathD = `M ${line.startX} ${line.startY} C ${line.startX + 24} ${line.startY}, ${
                  line.endX - 24
                } ${line.endY}, ${line.endX} ${line.endY}`;
                return (
                  <path
                    key={line.id}
                    d={pathD}
                    className="dependency-line"
                    markerEnd="url(#arrow)"
                  />
                );
              })}
            </svg>

            {/* Timeline Rows */}
            <div className="timeline-rows-container">
              {visibleRows.map((row) => {
                if (row.type === 'project') {
                  const p = row.data;
                  const coords = calculateFitCoordinates(
                    p.computedStartDate || p.start_date,
                    p.computedEndDate || p.end_date,
                    viewport.startDate,
                    viewport.totalDays
                  );

                  if (!coords.isVisible) {
                    return <div key={row.id} className="timeline-row"></div>;
                  }

                  return (
                    <div key={row.id} className="timeline-row">
                      <div
                        className="gantt-bracket-project"
                        style={{
                          left: `${coords.leftPct}%`,
                          width: `${coords.widthPct}%`,
                          top: '17px'
                        }}
                        title={`${p.name}\nStatus: ${STATUS_LABELS[normalizeStatus(p.status)]}\nKlart: ${p.computedProgress || 0}%`}
                      ></div>
                    </div>
                  );
                }

                if (row.type === 'phase') {
                  const ph = row.data;
                  const coords = calculateFitCoordinates(
                    ph.computedStartDate || ph.start_date,
                    ph.computedEndDate || ph.end_date,
                    viewport.startDate,
                    viewport.totalDays
                  );

                  if (!coords.isVisible) {
                    return <div key={row.id} className="timeline-row"></div>;
                  }

                  return (
                    <div key={row.id} className="timeline-row">
                      <div
                        className="gantt-bracket-phase"
                        style={{
                          left: `${coords.leftPct}%`,
                          width: `${coords.widthPct}%`,
                          top: '19px'
                        }}
                        title={`${ph.name}\nStatus: ${STATUS_LABELS[normalizeStatus(ph.status)]}\nKlart: ${ph.computedProgress || 0}%`}
                      ></div>
                    </div>
                  );
                }

                // Work item bar or milestone diamond
                const item = row.data;
                const coords = calculateFitCoordinates(
                  item.start_date,
                  item.end_date,
                  viewport.startDate,
                  viewport.totalDays
                );

                if (!coords.isVisible) {
                  return <div key={row.id} className="timeline-row"></div>;
                }

                if (item.is_milestone) {
                  return (
                    <div key={row.id} className="timeline-row">
                      <div
                        className={`gantt-milestone-diamond ${getMilestoneClass(item.status)}`}
                        style={{
                          left: `calc(${coords.leftPct}% - 8px)`,
                          top: '15px'
                        }}
                        title={`Milstolpe: ${item.name}\nStatus: ${STATUS_LABELS[normalizeStatus(item.status)]}\nDatum: ${formatShortDate(item.start_date)}`}
                        onClick={(e) => handleEditItem(item, e)}
                      ></div>
                    </div>
                  );
                }

                return (
                  <div key={row.id} className="timeline-row">
                    <div
                      className={`gantt-bar-item ${getStatusBarClass(item.status)}`}
                      style={{
                        left: `${coords.leftPct}%`,
                        width: `${coords.widthPct}%`,
                        top: '12px'
                      }}
                      title={`${item.name}\nStatus: ${STATUS_LABELS[normalizeStatus(item.status)]}\nPeriod: ${formatShortDate(item.start_date)} – ${formatShortDate(item.end_date)}\nKlart: ${item.progress}%\nAnsvarig: ${item.primaryAssignee || '–'}\nKlicka för att redigera`}
                      onClick={(e) => handleEditItem(item, e)}
                    >
                      <div className="gantt-bar-progress" style={{ width: `${item.progress}%` }}></div>
                      <span className="gantt-bar-label">{item.name}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Modal */}
      <WorkItemModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        initialItem={editingItem}
        defaultPhaseId={selectedPhaseId}
      />

      <PhaseModal
        isOpen={phaseModalOpen}
        onClose={() => setPhaseModalOpen(false)}
        initialPhase={editingPhase}
        defaultProjectId={defaultProjectId}
      />

      <DependencyModal
        isOpen={depModalOpen}
        onClose={() => setDepModalOpen(false)}
      />
    </div>
  );
}
