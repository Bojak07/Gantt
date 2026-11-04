import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
import { getTimelineViewport, calculateFitCoordinates, formatShortDate } from '../../utils/dateUtils.js';
import { DAY, dependencyConflicts, isDateOnly, nextDate, shiftSchedule, validSchedule, wallTime } from '../../../shared/schedule.js';
import { ALL_FILTERS, matchesItem, selected, sanitizeFilters } from '../../utils/planFilters.js';
import CheckboxFilter from './CheckboxFilter.jsx';
import WorkItemModal from './WorkItemModal.jsx';
import PhaseModal from './PhaseModal.jsx';
import DependencyModal from './DependencyModal.jsx';

const STATUS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };
const ZOOMS = ['DAY', 'WEEK', '1M', '3M', '6M', '12M', 'YEAR'];
const ZOOM_NAMES = { DAY: 'Dag', WEEK: 'Vecka', YEAR: 'År' };
const COLUMNS = [{ id: 'dates', name: 'Datum', width: 170 }, { id: 'progress', name: 'Klart', width: 55 }, { id: 'owner', name: 'Ansvarig', width: 95 }];
const ROW_HEIGHT = 30;
const today = () => wallTime(new Date().toISOString()).slice(0, 10);

export default function PlanView() {
  const { projectsData, hierarchyData, selectedProjectId, canEdit, preferences, setPreferences, user, refreshProjects, refreshAll, addToast } = useApp();
  const saved = preferences.gantt || {};
  const [filters, setFilters] = useState(() => sanitizeFilters(saved.filters || { ...ALL_FILTERS, projects: selectedProjectId ? [selectedProjectId] : null }));
  const [columns, setColumns] = useState(() => Array.isArray(saved.columns) ? saved.columns.filter(id => COLUMNS.some(c => c.id === id)) : []);
  const [zoom, setZoom] = useState(ZOOMS.includes(saved.zoom) ? saved.zoom : 'YEAR');
  const [year, setYear] = useState(Number(today().slice(0, 4)));
  const [anchor, setAnchor] = useState(today()), [offset, setOffset] = useState(0);
  const [query, setQuery] = useState(''), [view, setView] = useState('GANTT'), [level, setLevel] = useState('ALL');
  const [collapsed, setCollapsed] = useState(new Set());
  const [itemModal, setItemModal] = useState(null), [phaseModal, setPhaseModal] = useState(null), [dependencyModal, setDependencyModal] = useState(false);
  const [selectedId, setSelectedId] = useState(null), [drag, setDrag] = useState(null), [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState('Sparat'), [preferenceError, setPreferenceError] = useState('');
  const [width, setWidth] = useState(1000);
  const stage = useRef(null), gesture = useRef(null), suppressClick = useRef(false), saveQueue = useRef(Promise.resolve());
  const latestPreferences = useRef(preferences);
  latestPreferences.current = preferences;

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element); setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, [view]);

  useEffect(() => {
    const next = { ...latestPreferences.current, gantt: { filters, columns, zoom } };
    saveQueue.current = saveQueue.current.catch(() => {}).then(async () => {
      try { await api.savePreferences(next); setPreferences(next); setPreferenceError(''); }
      catch (err) { setPreferenceError(`Filtervalen kunde inte sparas: ${err.message}`); }
    });
  }, [filters, columns, zoom, setPreferences, user.id]);

  const viewport = useMemo(() => getTimelineViewport(zoom, offset, year, anchor), [zoom, offset, year, anchor]);
  const treeWidth = 300 + COLUMNS.filter(c => columns.includes(c.id)).reduce((sum, c) => sum + c.width, 0);
  const timelineWidth = zoom === 'YEAR' ? Math.max(320, width - treeWidth) : Math.max(width - treeWidth, viewport.totalDays * ({ DAY: 1152, WEEK: 192, '1M': 42, '3M': 15, '6M': 8, '12M': 4 }[zoom] || 4));
  const gridWidth = treeWidth + timelineWidth;
  const options = {
    projects: projectsData.projects.map(p => ({ id: p.id, name: p.name })),
    teams: hierarchyData.teams, tribes: hierarchyData.tribes, domains: hierarchyData.domains,
    statuses: Object.entries(STATUS).map(([id, name]) => ({ id, name, color: id.toLowerCase() }))
  };
  const filtered = useMemo(() => projectsData.projects.filter(p => selected(filters.projects, p.id)).map(project => ({ ...project,
    phases: project.phases.map(phase => ({ ...phase, workItems: phase.workItems.filter(item => matchesItem(item, filters, hierarchyData, query)) })).filter(phase => phase.workItems.length)
  })).filter(project => project.phases.length), [projectsData, filters, hierarchyData, query]);
  const tableRows = useMemo(() => filtered.flatMap(p => p.phases.flatMap(ph => ph.workItems.map(item => ({ item, phase: ph, project: p })))), [filtered]);
  const rows = useMemo(() => filtered.flatMap(project => {
    const result = level === 'TASKS' ? [] : [{ id: project.id, type: 'project', data: project }];
    if (level === 'PROJECTS' || (level !== 'TASKS' && collapsed.has(project.id))) return result;
    project.phases.forEach(phase => {
      if (level !== 'TASKS') result.push({ id: phase.id, type: 'phase', data: phase, projectId: project.id });
      if (level === 'PHASES' || (level !== 'TASKS' && collapsed.has(phase.id))) return;
      phase.workItems.forEach(item => result.push({ id: item.id, type: 'item', data: item, projectId: project.id }));
    });
    return result;
  }), [filtered, collapsed, level]);
  const items = useMemo(() => projectsData.flatWorkItems.map(item => drag?.id === item.id ? { ...item, ...drag.dates } : item), [projectsData.flatWorkItems, drag]);
  const conflicts = useMemo(() => {
    const visible = new Set(tableRows.map(row => row.item.id));
    return dependencyConflicts(items, projectsData.dependencies).filter(dep => visible.has(dep.predecessor_id) || visible.has(dep.successor_id));
  }, [items, projectsData.dependencies, tableRows]);
  const rowMap = new Map(rows.map((row, index) => [row.id, index]));
  const itemMap = new Map(items.map(item => [item.id, item]));
  const coords = item => calculateFitCoordinates(item.start_date || item.computedStartDate, item.end_date || item.computedEndDate, viewport.startDate, viewport.totalDays);
  const coordData = data => ({ start_date: data.computedStartDate || data.start_date, end_date: data.computedEndDate || data.end_date });
  const activeIds = projectsData.projects.filter(p => selected(filters.projects, p.id)).map(p => p.id);

  const toggle = id => setCollapsed(previous => { const next = new Set(previous); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const changeZoom = mode => {
    if (saving || gesture.current) return;
    const date = ['YEAR', '12M'].includes(zoom) ? today() : viewport.startDate.toISOString().slice(0, 10);
    const month = Number(date.slice(5, 7)) - 1;
    setZoom(mode); setYear(Number(date.slice(0, 4))); setAnchor(date);
    setOffset(['DAY', 'WEEK'].includes(mode) ? 0 : Math.floor(month / ({ '1M': 1, '3M': 3, '6M': 6 }[mode] || 12)));
    if (stage.current) stage.current.scrollLeft = 0;
  };
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    let last = 0;
    const wheel = event => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (Date.now() - last < 200 || event.deltaY === 0) return;
      last = Date.now();
      const index = ZOOMS.indexOf(zoom);
      changeZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, index + (event.deltaY > 0 ? 1 : -1)))]);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [zoom, viewport, saving, view]);
  const navigate = direction => {
    if (zoom === 'DAY' || zoom === 'WEEK') { setAnchor(nextDate(anchor, direction * (zoom === 'DAY' ? 1 : 7))); setOffset(0); return; }
    const count = { '1M': 12, '3M': 4, '6M': 2 }[zoom] || 1;
    const next = offset + direction;
    if (next < 0) { setYear(year - 1); setOffset(count - 1); }
    else if (next >= count) { setYear(year + 1); setOffset(0); }
    else setOffset(next);
  };
  const goToday = () => {
    setYear(Number(today().slice(0, 4))); setAnchor(today());
    setOffset(['DAY', 'WEEK'].includes(zoom) ? 0 : Math.floor((Number(today().slice(5, 7)) - 1) / ({ '1M': 1, '3M': 3, '6M': 6 }[zoom] || 12)));
    if (stage.current) stage.current.scrollLeft = 0;
  };

  const startDrag = (event, item, mode) => {
    if (!canEdit || saving || event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { item, mode, x: event.clientX, scroll: stage.current.scrollLeft, changed: false, dates: null };
    setSelectedId(item.id); setDrag({ id: item.id, dates: item });
  };
  const moveDrag = event => {
    const current = gesture.current;
    if (!current) return;
    const delta = event.clientX - current.x + stage.current.scrollLeft - current.scroll;
    if (Math.abs(delta) < 4 && !current.changed) return;
    const fine = zoom === 'DAY' || zoom === 'WEEK';
    const step = fine ? 15 * 60000 : DAY;
    const amount = Math.round(delta / timelineWidth * viewport.totalDays * DAY / step) * step;
    try {
      const dates = shiftSchedule(current.item, amount, current.mode, fine || !isDateOnly(current.item.start_date));
      const error = validSchedule(dates.start_date, dates.end_date, Boolean(current.item.is_milestone));
      current.changed = true; current.dates = error ? null : dates;
      setDrag({ id: current.item.id, dates: dates, error });
    } catch (err) { current.changed = true; current.dates = null; setDrag({ id: current.item.id, dates: current.item, error: err.message }); }
  };
  const finishDrag = async event => {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    suppressClick.current = current.changed;
    setTimeout(() => { suppressClick.current = false; }, 0);
    if (!current.changed || !current.dates || event.type === 'pointercancel') { setDrag(null); return; }
    const original = current.item;
    if (current.dates.start_date === original.start_date && current.dates.end_date === original.end_date) { setDrag(null); return; }
    setSaving(true); setSaveState('Sparar…');
    try {
      const result = await api.updateSchedule(original.id, { ...current.dates, expected_start: original.start_date, expected_end: original.end_date });
      await refreshProjects(); setSaveState('Sparat');
      if (result.conflicts.some(c => c.predecessor_id === original.id || c.successor_id === original.id)) addToast('Ändringen sparades. Kontrollera markerade beroendekonflikter.', 'warning');
    } catch (err) {
      setSaveState('Kunde inte spara'); addToast(err.message, 'error');
      if (err.status === 409) await refreshProjects().catch(() => {});
    } finally { setSaving(false); setDrag(null); }
  };
  useEffect(() => {
    const cancel = event => { if (event.key === 'Escape' && gesture.current) { gesture.current = null; setDrag(null); } };
    document.addEventListener('keydown', cancel); return () => document.removeEventListener('keydown', cancel);
  }, []);
  const editItem = item => { if (!suppressClick.current) { setSelectedId(item.id); if (canEdit) setItemModal({ item }); } };

  return <div className="gp-view">
    <div className="gp-heading"><h1>Projektplanering</h1><span role="status" className="gp-save">{saving ? '◌' : '☁'} {saveState}</span>{!canEdit && <span className="gp-readonly">Läsläge</span>}
      <div className="gp-heading-actions"><input className="gp-search" aria-label="Sök aktivitet" placeholder="Sök aktivitet" value={query} onChange={e => setQuery(e.target.value)} />
        <button className="btn btn-secondary" onClick={goToday}>Idag</button>
        <CheckboxFilter label="Kolumner" options={COLUMNS} values={columns} onChange={values => setColumns(values ?? COLUMNS.map(c => c.id))} />
        {canEdit && <button className="btn btn-primary" onClick={() => setItemModal({ item: null })}>+ Aktivitet</button>}
      </div>
    </div>
    <div className="gp-filters">{[['projects', 'Projekt'], ['teams', 'Team'], ['tribes', 'Tribe'], ['domains', 'Domain'], ['statuses', 'Status']].map(([key, label]) => <CheckboxFilter key={key} label={label} options={options[key]} values={filters[key]} onChange={values => setFilters(previous => ({ ...previous, [key]: values }))} />)}
      <button className="gp-link" onClick={() => setFilters({ ...ALL_FILTERS })}>Återställ filter</button>
      <span className="gp-view-note">Din vy sparas automatiskt</span>
    </div>
    {preferenceError && <div className="gp-warning" role="alert">{preferenceError}<button onClick={() => setFilters({ ...filters })}>Försök igen</button></div>}
    {conflicts.length > 0 && <details className="gp-warning" open={Boolean(drag)}><summary>{conflicts.length} beroendekonflikt{conflicts.length !== 1 ? 'er' : ''} · Kontrollera ordningen</summary><ul>{conflicts.map(c => <li key={c.id}>{c.successor_name} börjar innan {c.predecessor_name} är klar.</li>)}</ul></details>}
    <div className="gp-controls">
      <div className="gp-segment" aria-label="Visning">{['GANTT', 'TABLE'].map(mode => <button key={mode} className={view === mode ? 'active' : ''} onClick={() => setView(mode)}>{mode === 'GANTT' ? 'Gantt' : 'Tabell'}</button>)}</div>
      <button className="gp-icon" onClick={() => navigate(-1)} aria-label="Föregående period">‹</button><span className="gp-period">{viewport.label}</span><button className="gp-icon" onClick={() => navigate(1)} aria-label="Nästa period">›</button>
      <div className="gp-segment gp-zooms" aria-label="Zoom">{ZOOMS.map(mode => <button key={mode} className={zoom === mode ? 'active' : ''} onClick={() => changeZoom(mode)}>{ZOOM_NAMES[mode] || mode}</button>)}</div>
      <details className="gp-more"><summary>Fler val</summary><div className="gp-more-menu">
        <label>Nivå<select className="form-select" value={level} onChange={e => setLevel(e.target.value)}><option value="ALL">Alla nivåer</option><option value="PROJECTS">Endast projekt</option><option value="PHASES">Projekt och faser</option><option value="TASKS">Endast aktiviteter</option></select></label>
        <button onClick={() => setCollapsed(new Set())}>Expandera alla</button><button onClick={() => setCollapsed(new Set(rows.filter(r => r.type !== 'item').map(r => r.id)))}>Fäll ihop alla</button>
        {canEdit && <><button onClick={() => setPhaseModal({ projectId: activeIds[0] })}>+ Fas</button><button onClick={() => setDependencyModal(true)}>Hantera beroenden</button></>}
        {activeIds.length === 1 && <a href={api.milestonesIcsUrl(activeIds[0])} download>Hämta kalender (.ics)</a>}
      </div></details>
    </div>
    {view === 'TABLE' ? <div className="gp-table-scroll"><table className="plan-table"><thead><tr>{['Aktivitet', 'Projekt / fas', 'Start', 'Slut', 'Status', 'Klart', 'Ansvarig', 'Team', 'Budget', 'Resursbehov (h)', 'Beror på'].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
      {tableRows.map(({ item, phase, project }) => <tr key={item.id} onDoubleClick={() => editItem(item)}><td><button className="gp-link" onClick={() => editItem(item)}>{item.is_milestone ? '◆ ' : ''}{item.name}</button></td><td>{project.name} / {phase.name}</td><td>{formatShortDate(item.start_date)}</td><td>{item.is_milestone ? '–' : formatShortDate(item.end_date)}</td><td><span className={`gp-dot ${item.status.toLowerCase()}`} /> {STATUS[item.status]}</td><td>{item.progress}%</td><td>{item.primaryAssignee}</td><td>{[...new Set((item.assignments || []).map(a => a.team_name).filter(Boolean))].join(', ') || '–'}</td><td>{(item.budget || 0).toLocaleString('sv-SE')} kr</td><td>{item.allocatedHours || 0}</td><td>{(item.dependencies || []).map(id => itemMap.get(id)?.name).filter(Boolean).join(', ') || '–'}</td></tr>)}
    </tbody></table>{!tableRows.length && <div className="gp-empty">Inga aktiviteter matchar filtren. Välj fler alternativ eller återställ filtren.</div>}</div> : <div className="gp-stage" ref={stage} data-testid="gantt-scroll">
      <div className="gp-grid" style={{ width: gridWidth }}>
        <div className="gp-grid-header"><div className="gp-tree gp-tree-header" style={{ width: treeWidth }}><span className="gp-name">Aktivitet</span><span className="gp-status-space" />{COLUMNS.filter(c => columns.includes(c.id)).map(c => <span key={c.id} style={{ width: c.width }}>{c.name}</span>)}</div><div className="gp-time-header" style={{ width: timelineWidth }}>
          <div>{viewport.topHeader.map((tick, i) => <span key={i} style={{ flex: tick.flex }}>{tick.name}</span>)}</div><div>{viewport.bottomHeader.map((tick, i) => <span key={i} style={{ flex: tick.flex }}>{tick.name}</span>)}</div>
        </div></div>
        <div className="gp-grid-body">
          <div className="gp-grid-lines" style={{ left: treeWidth, width: timelineWidth }}>{viewport.bottomHeader.map((tick, i) => <span key={i} style={{ flex: tick.flex }} />)}{(() => { const c = coords({ start_date: today(), end_date: today() }); return c.isVisible && <i className="gp-today" style={{ left: `${c.leftPct}%` }} />; })()}</div>
          <svg className="gp-dependencies" style={{ left: treeWidth, width: timelineWidth, height: rows.length * ROW_HEIGHT }} aria-hidden="true"><defs><marker id="gp-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="context-stroke" /></marker></defs>
            {projectsData.dependencies.map(dep => {
              const a = rowMap.get(dep.predecessor_id), b = rowMap.get(dep.successor_id), pred = itemMap.get(dep.predecessor_id), succ = itemMap.get(dep.successor_id);
              if (a === undefined || b === undefined || !pred || !succ) return null;
              const p = coords(pred), s = coords(succ); if (!p.isVisible && !s.isVisible) return null;
              const x1 = (p.leftPct + (pred.is_milestone ? 0 : p.widthPct)) / 100 * timelineWidth, x2 = s.leftPct / 100 * timelineWidth, y1 = a * ROW_HEIGHT + 15, y2 = b * ROW_HEIGHT + 15;
              return <path key={dep.id} className={conflicts.some(c => c.id === dep.id) ? 'conflict' : ''} d={`M${x1},${y1} H${x1 + 12} V${y2 - 11} H${x2 - 10} V${y2} H${x2}`} markerEnd="url(#gp-arrow)" />;
            })}
          </svg>
          {rows.map(row => {
            const item = row.type === 'item' ? itemMap.get(row.id) || row.data : row.data;
            const c = coords(row.type === 'item' ? item : coordData(item));
            const hasConflict = conflicts.some(dep => dep.predecessor_id === row.id || dep.successor_id === row.id);
            const title = `${item.name}\n${formatShortDate(item.start_date || item.computedStartDate)} – ${formatShortDate(item.end_date || item.computedEndDate)}${hasConflict ? '\nBeroendekonflikt' : ''}${!canEdit ? '\nLäsläge' : ''}`;
            return <div className={`gp-row gp-row-${row.type} ${selectedId === row.id ? 'selected' : ''}`} key={row.id}>
              <div className="gp-tree" style={{ width: treeWidth }}>
                <div className="gp-name" style={{ paddingLeft: row.type === 'item' && level !== 'TASKS' ? 42 : row.type === 'phase' ? 22 : 6 }}>
                  {row.type !== 'item' && <button className="gp-expander" onClick={() => toggle(row.id)} aria-label={`${collapsed.has(row.id) ? 'Expandera' : 'Fäll ihop'} ${item.name}`}>{collapsed.has(row.id) ? '›' : '⌄'}</button>}
                  <span className={`gp-row-symbol ${row.type}`}>{row.type === 'project' ? '▰' : row.type === 'phase' ? '▱' : item.is_milestone ? '◆' : '·'}</span>
                  <button className="gp-item-name" title={item.name} onClick={() => { setSelectedId(row.id); if (row.type === 'item') editItem(item); }} onDoubleClick={() => { if (row.type === 'phase' && canEdit) setPhaseModal({ phase: item, projectId: row.projectId }); }}>{item.name}</button>
                </div>
                <span className="gp-status-space"><span className={`gp-dot ${(item.status || 'GREEN').toLowerCase()}`} title={STATUS[item.status]} aria-label={STATUS[item.status]} /></span>
                {columns.includes('dates') && <span className="gp-extra" style={{ width: 170 }}>{formatShortDate(item.start_date || item.computedStartDate)} – {formatShortDate(item.end_date || item.computedEndDate)}</span>}
                {columns.includes('progress') && <span className="gp-extra" style={{ width: 55 }}>{item.computedProgress ?? item.progress ?? 0}%</span>}
                {columns.includes('owner') && <span className="gp-extra" style={{ width: 95 }}>{item.primaryAssignee || item.owner_name || '–'}</span>}
              </div>
              <div className="gp-timeline" style={{ width: timelineWidth }}>
                {c.isVisible && (row.type !== 'item' ? <div className={`gp-summary ${row.type}`} style={{ left: `${c.leftPct}%`, width: `${c.widthPct}%` }} title={title} /> : <div
                  className={`gp-bar ${item.is_milestone ? 'milestone' : item.status.toLowerCase()} ${canEdit ? 'editable' : 'readonly'} ${drag?.id === item.id ? 'dragging' : ''} ${hasConflict ? 'has-conflict' : ''}`}
                  style={{ left: `${c.leftPct}%`, width: item.is_milestone ? undefined : `max(7px, ${c.widthPct}%)` }}
                  title={title} role="button" tabIndex={0} aria-label={`${item.is_milestone ? 'Milstolpe' : 'Aktivitet'}: ${item.name}`} aria-disabled={!canEdit || saving}
                  data-item-id={item.id} onPointerDown={event => startDrag(event, row.data, 'move')} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={finishDrag}
                  onClick={() => { if (!suppressClick.current) setSelectedId(item.id); }} onDoubleClick={() => editItem(row.data)} onKeyDown={event => { if (event.key === 'Enter') editItem(row.data); }}>
                  {!item.is_milestone && <><span className="gp-progress" style={{ width: `${item.progress || 0}%` }} /><span className="gp-bar-label">{item.name}</span>{canEdit && <><span className="gp-resize start" aria-label={`Ändra start: ${item.name}`} onPointerDown={event => startDrag(event, row.data, 'start')} /><span className="gp-resize end" aria-label={`Ändra slut: ${item.name}`} onPointerDown={event => startDrag(event, row.data, 'end')} /></>}</>}
                </div>)}
              </div>
            </div>;
          })}
          {!rows.length && <div className="gp-empty">Inga aktiviteter matchar filtren.<button className="gp-link" onClick={() => setFilters({ ...ALL_FILTERS })}>Återställ filter</button></div>}
        </div>
      </div>
    </div>}
    {drag && <div className={`gp-drag-info ${drag.error ? 'invalid' : ''}`} role="status">{drag.error || `${formatShortDate(drag.dates.start_date)} – ${formatShortDate(drag.dates.end_date)}`} <small>Esc avbryter · {zoom === 'DAY' || zoom === 'WEEK' ? '15 min' : '1 dag'} per steg</small></div>}
    <footer className="gp-footer"><span>Visar {tableRows.length} av {projectsData.flatWorkItems.length} aktiviteter</span><span>{canEdit ? 'Dra för att flytta · Dra kanten för att ändra längd · Dubbelklicka för detaljer' : 'Läsläge · Du kan filtrera och spara din vy'}</span></footer>
    {itemModal && <WorkItemModal isOpen onClose={() => setItemModal(null)} initialItem={itemModal.item} defaultPhaseId={itemModal.phaseId || filtered[0]?.phases[0]?.id} />}
    {phaseModal && <PhaseModal isOpen onClose={() => setPhaseModal(null)} initialPhase={phaseModal.phase} defaultProjectId={phaseModal.projectId} />}
    {dependencyModal && <DependencyModal isOpen onClose={() => setDependencyModal(false)} />}
  </div>;
}
