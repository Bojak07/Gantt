import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
import { DAY, dependencyConflicts, isDateOnly, shiftSchedule, validSchedule } from '../../../shared/schedule.js';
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
import WorkItemModal from './WorkItemModal.jsx';
import PhaseModal from './PhaseModal.jsx';
import DependencyModal from './DependencyModal.jsx';
import CheckboxFilter from './CheckboxFilter.jsx';

// Status är endast GREEN / YELLOW / RED (kanonisk R/G/Y)
const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };
const ROW_HEIGHT = 30;
const ZOOMS = Object.keys(ZOOM_LABELS);
const COLUMNS = [{ id: 'dates', name: 'Period' }, { id: 'owner', name: 'Ansvarig' }];

const normalizeStatus = (status) => {
  const s = String(status || '').toUpperCase();
  return s === 'YELLOW' || s === 'RED' ? s : 'GREEN';
};

export default function PlanView() {
  const { projectsData, hierarchyData, planProjectId, setPlanProjectId, canEditActivities: canEdit, canSeeFinanceDetails, preferences, saveGanttPreferences, refreshAll, refreshProjects, addToast, formatMoney } = useApp();
  const saved = preferences.gantt || {};
  // Automatisk färgfördelning: palett i ordningsföljd per projekt respektive team
  const projectColorMap = useMemo(() => {
    const map = {};
    projectsData.projects.forEach((p, i) => { map[p.id] = paletteColor(i); });
    return map;
  }, [projectsData.projects]);
  const teamColorMap = useMemo(() => {
    const map = {};
    hierarchyData.teams.forEach((t, i) => { map[t.id] = paletteColor(i + 4); });
    return map;
  }, [hierarchyData.teams]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState(() => sanitizeFilters({
    ...saved.filters,
    ...(planProjectId ? { projects: [planProjectId] } : {})
  }));
  const [columns, setColumns] = useState(() => Array.isArray(saved.columns)
    ? saved.columns.filter(id => COLUMNS.some(column => column.id === id))
    : []);
  const [zoomLevel, setZoomLevel] = useState(() => ZOOMS.includes(saved.zoom) ? saved.zoom : 'YEAR');
  // Datumet som ligger i mitten av tidslinjen (standard: idag)
  const [centerDate, setCenterDate] = useState(todayISO());
  const [filtersOpen, setFiltersOpen] = useState(() => Object.values(filters).some(value => value !== null));
  const [containerWidth, setContainerWidth] = useState(0); // Measured timeline panel width (Fit Year + zoom overflow)
  const [phaseModalOpen, setPhaseModalOpen] = useState(false);
  const [editingPhase, setEditingPhase] = useState(null);
  const [defaultProjectId, setDefaultProjectId] = useState(null);
  const [depModalOpen, setDepModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState('GANTT'); // 'GANTT' | 'TABLE'

  // Allt är utfällt som standard; vi sparar bara det användaren fällt ihop
  const [collapsedProjects, setCollapsedProjects] = useState({});
  const [collapsedPhases, setCollapsedPhases] = useState({});

  const [selectedItemId, setSelectedItemId] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [selectedPhaseId, setSelectedPhaseId] = useState(null);

  const treePanelRef = useRef(null);
  const timelinePanelRef = useRef(null);
  const gesture = useRef(null);
  const itemPress = useRef(null);
  const suppressClick = useRef(false);
  const [hoveredItemId, setHoveredItemId] = useState(null);
  const [focusedItemId, setFocusedItemId] = useState(null);
  const [drag, setDrag] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState('');
  const [preferenceError, setPreferenceError] = useState('');
  const lastPreferences = useRef({ filters, columns, zoom: zoomLevel });

  useEffect(() => {
    if (planProjectId) setPlanProjectId(null);
  }, [planProjectId, setPlanProjectId]);

  useEffect(() => {
    const previous = lastPreferences.current;
    if (previous.filters === filters && previous.columns === columns && previous.zoom === zoomLevel) return;
    const next = { filters, columns, zoom: zoomLevel };
    lastPreferences.current = next;
    let current = true;
    saveGanttPreferences(next)
      .then(() => { if (current) setPreferenceError(''); })
      .catch(error => { if (current) setPreferenceError(error.message); });
    return () => { current = false; };
  }, [filters, columns, zoomLevel, saveGanttPreferences]);

  // Measure the timeline panel so Fit Year matches the viewport exactly and zoomed modes can overflow
  useEffect(() => {
    const el = timelinePanelRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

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

  const activeFilterCount = Object.values(filters).filter(value => value !== null).length;

  const clearFilters = () => {
    setFilters({ ...ALL_FILTERS });
    setSearchQuery('');
  };

  const jumpToToday = () => setCenterDate(todayISO());

  // Bläddra ett halvt fönster bakåt/framåt
  const shiftWindow = (direction) => {
    const span = ZOOM_SPAN_DAYS[zoomLevel];
    const step = span <= 7 ? span : Math.floor(span / 2);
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
    const onWheel = (e) => {
      if (!e.ctrlKey || e.deltaY === 0 || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      if (gesture.current || saving) return;
      const idx = ZOOMS.indexOf(zoomLevelRef.current);
      const next = e.deltaY > 0 ? Math.min(ZOOMS.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (ZOOMS[next] !== zoomLevelRef.current) setZoomLevel(ZOOMS[next]);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [saving, viewMode]);

  const handleZoomChange = (mode) => {
    if (!saving && !gesture.current) setZoomLevel(mode);
  };

  // Fönstret med centerDate i mitten – får alltid plats på skärmen (ingen sidscroll)
  const viewport = useMemo(() => getCenteredViewport(zoomLevel, centerDate), [zoomLevel, centerDate]);
  const fine = zoomLevel === 'DAY' || zoomLevel === 'WEEK';
  const innerWidthPx = fine ? Math.max(containerWidth, zoomLevel === 'DAY' ? 960 : 1344) : containerWidth;
  const isCenteredOnToday = centerDate === todayISO();

  const scopedProjects = useMemo(() => projectsData.projects.filter(project => selected(filters.projects, project.id)), [projectsData.projects, filters.projects]);
  const filteredProjects = useMemo(() => {
    const hasActivityFilters = searchQuery || [filters.teams, filters.tribes, filters.domains, filters.statuses].some(value => value !== null);
    if (!hasActivityFilters) return scopedProjects;
    return scopedProjects.map(project => ({
      ...project,
      phases: project.phases.map(phase => ({
        ...phase,
        workItems: phase.workItems.filter(item => matchesItem(item, filters, hierarchyData, searchQuery))
      })).filter(phase => phase.workItems.length > 0)
    })).filter(project => project.phases.length > 0);
  }, [scopedProjects, filters, hierarchyData, searchQuery]);
  const activeProjectId = scopedProjects.length === 1 ? scopedProjects[0].id : null;
  const filterGroups = [
    ['projects', 'Projekt', projectsData.projects],
    ['statuses', 'Status', Object.entries(STATUS_LABELS).map(([id, name]) => ({ id, name, color: id.toLowerCase() }))],
    ['domains', 'Domän', hierarchyData.domains],
    ['tribes', 'Tribe', hierarchyData.tribes],
    ['teams', 'Team', hierarchyData.teams]
  ];

  // Flatten filtered projects and their expanded groups.
  const visibleRows = useMemo(() => {
    const rows = [];

    filteredProjects.forEach((project) => {
      const projExpanded = !collapsedProjects[project.id];

      rows.push({
        type: 'project',
        id: project.id,
        data: project,
        isExpanded: projExpanded,
        level: 1
      });

      if (projExpanded) {
        project.phases.forEach((phase) => {
          const phaseExpanded = !collapsedPhases[phase.id];

          rows.push({
            type: 'phase',
            id: phase.id,
            projectId: project.id,
            data: phase,
            isExpanded: phaseExpanded,
            level: 2
          });

          if (phaseExpanded) {
            phase.workItems.forEach((item) => {
              rows.push({
                type: 'item',
                id: item.id,
                phaseId: phase.id,
                projectId: project.id,
                data: item,
                level: 3
              });
            });
          }
        });
      }
    });

    return rows;
  }, [filteredProjects, collapsedProjects, collapsedPhases]);

  const tableRows = useMemo(() => filteredProjects.flatMap(project =>
    project.phases.flatMap(phase => phase.workItems.map(item => ({ project, phase, item })))
  ).sort((a, b) => a.item.start_date.localeCompare(b.item.start_date)), [filteredProjects]);

  const previewItems = useMemo(() => projectsData.flatWorkItems.map(item =>
    drag?.id === item.id ? { ...item, ...drag.dates } : item
  ), [projectsData.flatWorkItems, drag]);
  const itemMap = useMemo(() => new Map(previewItems.map(item => [item.id, item])), [previewItems]);
  const inspectedItemId = hoveredItemId ?? focusedItemId;
  const inspectedItem = viewMode === 'GANTT' && !modalOpen && !phaseModalOpen && !depModalOpen &&
    visibleRows.some(row => row.type === 'item' && row.id === inspectedItemId)
    ? itemMap.get(inspectedItemId)
    : null;
  const conflicts = useMemo(() => {
    const visibleItems = new Set(tableRows.map(({ item }) => item.id));
    return dependencyConflicts(previewItems, projectsData.dependencies)
      .filter(dep => visibleItems.has(dep.predecessor_id) || visibleItems.has(dep.successor_id));
  }, [previewItems, projectsData.dependencies, tableRows]);
  const conflictIds = useMemo(() => new Set(conflicts.map(dep => dep.id)), [conflicts]);
  const conflictedItems = useMemo(() => new Set(conflicts.flatMap(dep => [dep.predecessor_id, dep.successor_id])), [conflicts]);

  // Dependency coordinate map for SVG arrows inside current viewport
  const dependencyLines = useMemo(() => {
    const rowPositions = {};
    visibleRows.forEach((row, index) => {
      rowPositions[row.id] = index;
    });

    const lines = [];
    projectsData.dependencies.forEach((dep) => {
      const predRowIdx = rowPositions[dep.predecessor_id];
      const succRowIdx = rowPositions[dep.successor_id];

      if (predRowIdx !== undefined && succRowIdx !== undefined) {
        const predItem = itemMap.get(dep.predecessor_id);
        const succItem = itemMap.get(dep.successor_id);

        if (predItem && succItem) {
          const predCoords = calculateFitCoordinates(predItem.start_date, predItem.end_date, viewport.startDate, viewport.totalDays);
          const succCoords = calculateFitCoordinates(succItem.start_date, succItem.end_date, viewport.startDate, viewport.totalDays);

          if ((predCoords.isVisible || succCoords.isVisible) && innerWidthPx > 0) {
            // Pixel coordinates (SVG path data does not support percentages)
            const startX = (predCoords.leftPct + (predItem.is_milestone ? 0 : predCoords.widthPct)) / 100 * innerWidthPx;
            const startY = predRowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
            const endX = (Math.max(0, Math.min(100, succCoords.leftPct)) / 100) * innerWidthPx;
            const endY = succRowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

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
  }, [visibleRows, projectsData.dependencies, itemMap, viewport, innerWidthPx]);

  // Today marker: always the real current date (only visible when the viewport contains it)
  const todayStr = todayISO();

  const todayCoords = useMemo(() => {
    const c = calculateFitCoordinates(todayStr, todayStr, viewport.startDate, viewport.totalDays);
    // Mitt i dagens cell (rå position, inte den klampade bredden)
    return { ...c, centerPct: c.rawLeft + c.rawWidth / 2 };
  }, [viewport, todayStr]);

  const handleEditItem = (item, e) => {
    e.stopPropagation();
    if (!canEdit || suppressClick.current) return;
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
    if (!canEdit) return;
    setEditingPhase(phase);
    setDefaultProjectId(projectId);
    setPhaseModalOpen(true);
  };

  const handleAddPhase = (projectId = null) => {
    setEditingPhase(null);
    setDefaultProjectId(projectId || scopedProjects[0]?.id || null);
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

  // Stapelfärg: teamfärg om aktiviteten är tilldelad ett team, annars projektfärg
  const getBarColor = (item, projectId) => {
    const teamId = (item.assignments || []).find((a) => a.team_id)?.team_id;
    return (teamId && teamColorMap[teamId]) || projectColorMap[projectId] || paletteColor(0);
  };

  // Milstolpar: neutral diamant när ej påbörjad, grön border när klar
  const getMilestoneClass = (item) => (item.milestone_status === 'DONE' ? 'milestone-done' : 'milestone-neutral');

  const startResize = (event, item, mode) => {
    if (!canEdit || saving || gesture.current || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { item, mode, pointerId: event.pointerId, x: event.clientX, scroll: timelinePanelRef.current.scrollLeft, moved: false, dates: null };
    setSelectedItemId(item.id);
  };

  const moveDrag = event => {
    const current = gesture.current;
    if (!current || current.cancelled || current.pointerId !== event.pointerId) return;
    const delta = event.clientX - current.x + timelinePanelRef.current.scrollLeft - current.scroll;
    if (Math.abs(delta) < 4 && !current.moved) return;
    current.moved = true;
    const step = fine ? 15 * 60000 : DAY;
    const amount = Math.round(delta / innerWidthPx * viewport.totalDays * DAY / step) * step;
    if (amount === 0) {
      current.dates = null;
      setDrag(null);
      return;
    }
    try {
      const dates = shiftSchedule(current.item, amount, current.mode, fine || !isDateOnly(current.item.start_date));
      const error = validSchedule(dates.start_date, dates.end_date);
      current.dates = error ? null : dates;
      setDrag({ id: current.item.id, dates: error ? current.item : dates, error });
    } catch (error) {
      current.dates = null;
      setDrag({ id: current.item.id, dates: current.item, error: error.message });
    }
  };

  const finishDrag = async event => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    suppressClick.current = current.moved;
    if (current.moved) setTimeout(() => { suppressClick.current = false; }, 0);
    if (!current.dates || event.type !== 'pointerup') {
      setDrag(null);
      return;
    }
    const original = current.item;
    setSaving(true);
    setSaveState('Sparar…');
    try {
      const result = await api.updateSchedule(original.id, {
        ...current.dates,
        expected_start: original.start_date,
        expected_end: original.end_date
      });
      await refreshProjects();
      setSaveState('Sparat');
      if (result.conflicts.some(dep => dep.predecessor_id === original.id || dep.successor_id === original.id)) {
        addToast('Ändringen sparades. Kontrollera markerade beroendekonflikter.', 'warning');
      }
    } catch (error) {
      setSaveState('Kunde inte spara');
      addToast(error.message, 'error');
      if (error.status === 409) await refreshProjects().catch(() => {});
    } finally {
      setSaving(false);
      setDrag(null);
    }
  };

  useEffect(() => {
    const cancel = event => {
      if (event.key !== 'Escape') return;
      setHoveredItemId(null);
      setFocusedItemId(null);
      if (!gesture.current) return;
      gesture.current.dates = null;
      gesture.current.moved = true;
      gesture.current.cancelled = true;
      setDrag(null);
    };
    document.addEventListener('keydown', cancel);
    return () => document.removeEventListener('keydown', cancel);
  }, []);

  const resizeInteraction = (item, edge) => ({
    onPointerDown: event => startResize(event, item, edge),
    onPointerMove: moveDrag,
    onPointerUp: finishDrag,
    onPointerCancel: finishDrag,
    onLostPointerCapture: finishDrag,
    onClick: event => event.stopPropagation()
  });

  const itemInteraction = item => ({
    'data-item-id': item.id,
    role: canEdit ? 'button' : 'img',
    tabIndex: 0,
    'aria-label': item.is_milestone ? `Milstolpe: ${item.name}` : `Aktivitet: ${item.name}`,
    'aria-describedby': !drag && inspectedItem?.id === item.id ? 'schedule-item-details' : undefined,
    onPointerEnter: event => {
      if (event.pointerType !== 'touch') setHoveredItemId(item.id);
    },
    onPointerLeave: event => {
      if (event.buttons && itemPress.current?.id === item.id) itemPress.current.moved = true;
      setHoveredItemId(null);
    },
    onFocus: event => {
      if (event.currentTarget.matches(':focus-visible')) setFocusedItemId(item.id);
    },
    onBlur: () => setFocusedItemId(null),
    onPointerDown: event => {
      if (event.button === 0) itemPress.current = { id: item.id, x: event.clientX, y: event.clientY };
    },
    onPointerMove: event => {
      const press = itemPress.current;
      if (event.buttons && press?.id === item.id && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 4) press.moved = true;
    },
    onClick: event => {
      const press = itemPress.current;
      itemPress.current = null;
      if (!event.detail || press?.id !== item.id || !press.moved) handleEditItem(item, event);
    },
    onKeyDown: event => {
      if (canEdit && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        handleEditItem(item, event);
      }
    }
  });

  return (
    <div className="gantt-view-container gantt-interactive" style={{ '--row-height': `${ROW_HEIGHT}px` }}>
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
          {viewMode === 'GANTT' && <CheckboxFilter label="Kolumner" options={COLUMNS} values={columns} onChange={values => setColumns(values ?? COLUMNS.map(column => column.id))} align="right" />}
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
          {canEdit && <><button className="btn btn-secondary btn-compact" onClick={() => setDepModalOpen(true)} title="Koppla ihop två aktiviteter">
            <i className="fa-solid fa-link"></i>
            <span>Nytt beroende</span>
          </button>
          <button className="btn btn-secondary btn-compact" onClick={() => handleAddPhase()} title="Lägg till en fas i ett projekt">
            <i className="fa-solid fa-layer-group"></i>
            <span>Ny fas</span>
          </button>
          <button className="btn btn-primary btn-compact" onClick={() => handleAddNew(scopedProjects[0]?.phases[0]?.id)} title="Lägg till en aktivitet eller milstolpe">
            <i className="fa-solid fa-plus"></i>
            <span>Ny aktivitet</span>
          </button></>}
        </div>
      </div>

      {/* Fler filter (fälls ut) */}
      {filtersOpen && (
        <div className="filter-bar" aria-label="Planfilter">
          {filterGroups.map(([key, label, options]) => (
            <CheckboxFilter
              key={key}
              label={label}
              options={options}
              values={filters[key]}
              onChange={values => setFilters(previous => ({ ...previous, [key]: values }))}
            />
          ))}
          <button type="button" className="btn-link" onClick={clearFilters} disabled={activeFilterCount === 0 && !searchQuery}>
            <i className="fa-solid fa-xmark"></i> Rensa filter
          </button>
        </div>
      )}

      {preferenceError && <div className="gantt-notice" role="alert">
        Filtervalen kunde inte sparas: {preferenceError}
        <button type="button" className="btn-link" onClick={() => setFilters({ ...filters })}>Försök igen</button>
      </div>}
      {conflicts.length > 0 && <details className="gantt-notice" open={drag ? true : undefined}>
        <summary>{conflicts.length} beroendekonflikt{conflicts.length === 1 ? '' : 'er'}</summary>
        <ul>{conflicts.map(dep => <li key={dep.id}>{dep.successor_name} överlappar eller börjar före {dep.predecessor_name}.</li>)}</ul>
      </details>}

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
              <span><i className="legend-swatch legend-swatch-a"></i><i className="legend-swatch legend-swatch-b"></i>Färg = projekt/team</span>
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
                {canSeeFinanceDetails && <th className="pt-num">Budget</th>}
                <th className="pt-num">Resursbehov (h)</th>
                <th className="pt-status">Status</th>
                <th className="pt-deps">Beror på</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.length === 0 ? (
                <tr>
                  <td colSpan={canSeeFinanceDetails ? 10 : 9} className="pt-empty">
                    Inga aktiviteter matchar filtren. Prova att rensa filtren.
                  </td>
                </tr>
              ) : (
                tableRows.map(({ project, phase, item }) => {
                  const teams = [...new Set((item.assignments || []).map((a) => a.team_name).filter(Boolean))];
                  const predecessors = (item.dependencies || [])
                    .map((depId) => projectsData.flatWorkItems.find((i) => i.id === depId)?.name)
                    .filter(Boolean);
                  return (
                    <tr
                      key={item.id}
                      title={canEdit ? 'Klicka för att redigera aktiviteten' : undefined}
                      onClick={event => handleEditItem(item, event)}
                    >
                      <td className="pt-name">
                        <span className="pt-name-cell">
                          {item.is_milestone
                            ? <i className="fa-solid fa-diamond table-milestone-icon" title="Milstolpe"></i>
                            : <i className="fa-solid fa-check-circle table-task-icon"></i>}
                          <span className="pt-name-text">
                            <span className="pt-item-name">{item.name}</span>
                            <span className="pt-item-phase">{project.name} / {phase.name}</span>
                          </span>
                        </span>
                      </td>
                      <td className="pt-date">{formatShortDate(item.start_date)}</td>
                      <td className="pt-date">{item.is_milestone ? '–' : formatShortDate(item.end_date)}</td>
                      <td className="pt-num">{item.is_milestone ? (item.milestone_status === 'DONE' ? 'Klar' : 'Ej påbörjad') : `${item.progress || 0}%`}</td>
                      <td className="pt-person">{item.primaryAssignee || '–'}</td>
                      <td className="pt-team">{teams.length > 0 ? teams.join(', ') : '–'}</td>
                      {canSeeFinanceDetails && <td className="pt-num">{formatMoney(Number(item.budget) || 0)}</td>}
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
        <div
          className="gantt-tree-panel"
          data-columns={columns.join(' ')}
          data-timeline-overflow={innerWidthPx > containerWidth ? 'true' : undefined}
        >
          <div className="tree-header-row">
            <span className="tree-header-col-name" title="Klicka på pilen för att fälla ut/ihop. Dubbelklicka på en rad för att redigera.">
              Projekt / fas / aktivitet
            </span>
            <span className="tree-header-col-state">Status</span>
            <span className="tree-header-col-dates">Period</span>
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
                    <div className="tree-meta-assignee">
                      <span className="tree-count" title={`${ph.workItemsCount || 0} aktiviteter i fasen`}>
                        {ph.workItemsCount || 0} st
                      </span>
                    </div>
                    {canEdit && <span className="tree-row-actions">
                      <button type="button" className="tree-row-action" title="Lägg till aktivitet i fasen" onClick={(e) => { e.stopPropagation(); handleAddNew(ph.id); }}>
                        <i className="fa-solid fa-plus"></i>
                      </button>
                      <button type="button" className="tree-row-action" title="Redigera fas" onClick={(e) => handleEditPhase(ph, row.projectId, e)}>
                        <i className="fa-solid fa-pen"></i>
                      </button>
                    </span>}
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
                  <div className="tree-meta-assignee">
                    {item.primaryAssignee ? (
                      <span className="avatar" title={`Ansvarig: ${item.primaryAssignee}`}>{item.avatar || '?'}</span>
                    ) : (
                      <span className="tree-count" title="Ingen ansvarig ännu">–</span>
                    )}
                  </div>
                  {canEdit && <span className="tree-row-actions">
                    <button type="button" className="tree-row-action" title="Redigera" onClick={(e) => handleEditItem(item, e)}>
                      <i className="fa-solid fa-pen"></i>
                    </button>
                    <button type="button" className="tree-row-action tree-row-action-danger" title="Ta bort" onClick={(e) => { e.stopPropagation(); handleDeleteItem(item); }}>
                      <i className="fa-solid fa-trash-can"></i>
                    </button>
                  </span>}
                </div>
              );
            })}
          </div>

        </div>

        {/* Right Timeline Canvas Panel - horizontal scrolling when zoomed into granular modes */}
        <div className={`gantt-timeline-panel ${fine ? 'gantt-timeline-hourly' : ''}`} ref={timelinePanelRef} onScroll={handleTimelineScroll}>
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
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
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
                    className={`dependency-line ${conflictIds.has(line.id) ? 'dependency-conflict' : ''}`}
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
                          top: '8px',
                          '--bar-color': projectColorMap[p.id]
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
                          top: '10px',
                          '--bar-color': projectColorMap[row.projectId]
                        }}
                        title={`${ph.name}\nStatus: ${STATUS_LABELS[normalizeStatus(ph.status)]}\nKlart: ${ph.computedProgress || 0}%`}
                      ></div>
                    </div>
                  );
                }

                // Work item bar or milestone diamond
                const item = itemMap.get(row.id) || row.data;
                const dragging = drag?.id === item.id;
                const hasConflict = conflictedItems.has(item.id);
                const dragClasses = `${canEdit ? 'schedule-editable' : 'schedule-readonly'} ${dragging ? 'schedule-dragging' : ''} ${hasConflict ? 'schedule-conflict' : ''}`;
                const coords = calculateFitCoordinates(
                  item.start_date,
                  item.end_date,
                  viewport.startDate,
                  viewport.totalDays
                );

                if (!coords.isVisible && !dragging) {
                  return <div key={row.id} className="timeline-row"></div>;
                }

                if (item.is_milestone) {
                  return (
                    <div key={row.id} className="timeline-row">
                      <div
                        className={`gantt-milestone-diamond ${getMilestoneClass(item)} ${dragClasses}`}
                        style={{
                          left: `calc(${coords.leftPct}% - 8px)`,
                          top: '7px'
                        }}
                        {...itemInteraction(row.data)}
                      ></div>
                    </div>
                  );
                }

                const barColor = getBarColor(item, row.projectId);

                return (
                  <div key={row.id} className="timeline-row">
                    <div
                      className={`gantt-bar-item ${dragClasses}`}
                      style={{
                        left: `${coords.leftPct}%`,
                        width: `max(8px, ${coords.widthPct}%)`,
                        top: '5px',
                        '--bar-color': barColor,
                        '--bar-color-light': shade(barColor, 0.18)
                      }}
                      {...itemInteraction(row.data)}
                    >
                      <div className="gantt-bar-progress" style={{ width: `${item.progress}%` }}></div>
                      <span className="gantt-bar-label">{item.name}</span>
                      {canEdit && <>
                        <span className="schedule-handle schedule-handle-start" {...resizeInteraction(row.data, 'start')} />
                        <span className="schedule-handle schedule-handle-end" {...resizeInteraction(row.data, 'end')} />
                      </>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      )}

      {drag ? <div className={`schedule-preview ${drag.error ? 'schedule-preview-error' : ''}`} role="status">
        {drag.error || `${formatShortDate(drag.dates.start_date)} – ${formatShortDate(drag.dates.end_date)}`}
        <small>Esc avbryter · {fine ? '15 min' : '1 dag'} per steg</small>
      </div> : inspectedItem && <div className="schedule-preview schedule-item-details" id="schedule-item-details" role="tooltip">
        <strong>{inspectedItem.name}</strong>
        <div>Status: {STATUS_LABELS[normalizeStatus(inspectedItem.status)]}</div>
        <div>{inspectedItem.is_milestone ? 'Datum' : 'Period'}: {formatShortDate(inspectedItem.start_date)}
          {!inspectedItem.is_milestone && ` – ${formatShortDate(inspectedItem.end_date)}`}
        </div>
        {inspectedItem.is_milestone
          ? <div>Status: {inspectedItem.milestone_status === 'DONE' ? 'Klar' : 'Ej påbörjad'}</div>
          : <div>Klart: {inspectedItem.progress ?? 0} %</div>}
        <div>Ansvarig: {inspectedItem.primaryAssignee || '–'}</div>
        {canEdit && <small>Klicka för att redigera</small>}
      </div>}
      <footer className="gantt-footer">
        <span>Visar {tableRows.length} av {projectsData.flatWorkItems.length} aktiviteter</span>
        <span role="status">{canEdit ? saveState || 'Dra i kanten för att ändra start eller slut' : 'Läsläge · Du kan filtrera och spara din vy'}</span>
      </footer>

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
