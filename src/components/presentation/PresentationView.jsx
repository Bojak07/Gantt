import React, { useState, useEffect, useMemo, useRef } from 'react';
import { depTypeLabel } from '../../utils/formatters.js';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
import { MONTH_NAMES, QUARTERS, calculateBarCoordinates, formatShortDate, describeNextMilestone, CURRENT_YEAR } from '../../utils/dateUtils.js';

const SECTIONS = [
  { id: 'oversikt', label: 'Översikt', icon: 'fa-circle-info' },
  { id: 'plan', label: 'Plan', icon: 'fa-chart-gantt' },
  { id: 'resurser', label: 'Resurser', icon: 'fa-users-gear' },
  { id: 'risker', label: 'Risker & Beroenden', icon: 'fa-triangle-exclamation' }
];

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };
const LEVEL_LABELS = { HIGH: 'Hög', MEDIUM: 'Medel', LOW: 'Låg' };

function StatusBadge({ status }) {
  return (
    <span className={`badge badge-${(status || 'YELLOW').toLowerCase()}`}>
      {STATUS_LABELS[status] || status || 'Okänd'}
    </span>
  );
}

function barClass(status) {
  return `gantt-bar-${(status || 'YELLOW').toLowerCase()}`;
}

export default function PresentationView() {
  const { projectsData, hierarchyData, capacityData, selectedProjectId, setSelectedProjectId, canSeeFinanceSummary, formatMoney, formatMoneyCompact } = useApp();
  const [sectionIdx, setSectionIdx] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [showTasks, setShowTasks] = useState(true);
  const [riskData, setRiskData] = useState({ risks: [], issues: [] });
  const containerRef = useRef(null);

  const scopedProjects = useMemo(
    () => (selectedProjectId
      ? projectsData.projects.filter((p) => p.id === selectedProjectId)
      : projectsData.projects),
    [projectsData.projects, selectedProjectId]
  );
  const scopeTitle = selectedProjectId
    ? (scopedProjects[0]?.name || 'Projekt')
    : 'Strategisk portfölj';

  // Risker & problem för vald omfång (per projekt i urvalet)
  useEffect(() => {
    let cancelled = false;
    const ids = scopedProjects.map((p) => p.id);
    Promise.all([
      Promise.all(ids.map((id) => api.getRisks(id).catch(() => []))),
      Promise.all(ids.map((id) => api.getIssues(id).catch(() => [])))
    ])
      .then(([riskSets, issueSets]) => {
        if (!cancelled) setRiskData({ risks: riskSets.flat(), issues: issueSets.flat() });
      });
    return () => { cancelled = true; };
  }, [scopedProjects]);

  const goNext = () => setSectionIdx((i) => Math.min(SECTIONS.length - 1, i + 1));
  const goPrev = () => setSectionIdx((i) => Math.max(0, i - 1));

  // Piltangenter byter sektion
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  useEffect(() => {
    const onFsChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handlePrint = () => window.print();

  // --- Beräkningar för Översikt ---
  const totalBudget = scopedProjects.reduce((sum, p) => sum + (Number(p.totalBudget) || Number(p.budget) || 0), 0);
  const avgProgress = scopedProjects.length > 0
    ? Math.round(scopedProjects.reduce((sum, p) => sum + (p.progress ?? p.computedProgress ?? 0), 0) / scopedProjects.length)
    : 0;
  const statusCounts = { GREEN: 0, YELLOW: 0, RED: 0 };
  scopedProjects.forEach((p) => { if (statusCounts[p.status] !== undefined) statusCounts[p.status] += 1; });

  // --- Resurser: teamsummering ---
  const teamSummary = useMemo(() => {
    if (!capacityData?.teamAggregates) return [];
    return Object.values(capacityData.teamAggregates)
      .map((tm) => {
        const months = Object.values(tm.monthlyData || {});
        const capacity = months.reduce((s, m) => s + (Number(m.capacity) || 0), 0);
        const demand = months.reduce((s, m) => s + (Number(m.demand) || 0), 0);
        const utilizationPct = capacity > 0 ? Math.round((demand / capacity) * 100) : 0;
        return { id: tm.id, name: tm.name, code: tm.code, capacity, demand: Math.round(demand), utilizationPct };
      })
      .sort((a, b) => b.utilizationPct - a.utilizationPct);
  }, [capacityData?.teamAggregates]);

  const utilChip = (pct) => (pct > 100 ? 'Överbokad' : pct >= 90 ? 'Hög belastning' : 'Ledig kapacitet');
  const utilCls = (pct) => (pct > 100 ? 'overbooked' : pct >= 90 ? 'high' : 'optimal');

  // --- Risker & beroenden ---
  const openRisks = riskData.risks.filter((r) => r.status === 'OPEN');
  const openIssues = riskData.issues.filter((i) => i.status === 'OPEN');
  const workItems = projectsData.flatWorkItems;
  const itemById = useMemo(() => {
    const map = {};
    workItems.forEach((w) => { map[w.id] = w; });
    return map;
  }, [workItems]);
  const scopeIds = useMemo(() => new Set(scopedProjects.map((p) => p.id)), [scopedProjects]);
  const dependencies = useMemo(
    () => projectsData.dependencies
      .map((dep) => {
        const pred = itemById[dep.predecessor_id];
        const succ = itemById[dep.successor_id];
        if (!pred || !succ || !scopeIds.has(succ.project_id)) return null;
        return { id: dep.id, predName: pred.name, succName: succ.name, type: dep.type };
      })
      .filter(Boolean),
    [projectsData.dependencies, itemById, scopeIds]
  );

  const section = SECTIONS[sectionIdx];

  return (
    <div className={`presentation-view-container ${fullscreen ? 'is-fullscreen' : ''}`} ref={containerRef}>
      {/* Kontrollrad */}
      <div className="presentation-controls no-print">
        <div className="presentation-section-tabs">
          {SECTIONS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              className={`presentation-tab ${i === sectionIdx ? 'active' : ''}`}
              onClick={() => setSectionIdx(i)}
            >
              <i className={`fa-solid ${s.icon}`}></i>
              <span>{s.label}</span>
            </button>
          ))}
        </div>
        <div className="presentation-control-actions">
          {selectedProjectId ? (
            <button type="button" className="btn btn-secondary" onClick={() => setSelectedProjectId(null)} title="Visa alla projekt i portföljen">
              <i className="fa-solid fa-border-all"></i>
              <span>Visa hela portföljen</span>
            </button>
          ) : (
            <span className="presentation-scope-label" title="Presentationen visar alla projekt i portföljen">
              <i className="fa-solid fa-border-all"></i>
              Hela portföljen
            </span>
          )}
          <button type="button" className="btn btn-secondary" onClick={goPrev} disabled={sectionIdx === 0} title="Föregående sektion (←)">
            <i className="fa-solid fa-arrow-left"></i>
          </button>
          <span className="presentation-section-counter">{sectionIdx + 1} / {SECTIONS.length}</span>
          <button type="button" className="btn btn-secondary" onClick={goNext} disabled={sectionIdx === SECTIONS.length - 1} title="Nästa sektion (→)">
            <i className="fa-solid fa-arrow-right"></i>
          </button>
          <button type="button" className="btn btn-secondary" onClick={toggleFullscreen} title="Helskärm">
            <i className={`fa-solid ${fullscreen ? 'fa-compress' : 'fa-expand'}`}></i>
            <span>{fullscreen ? 'Lämnar helskärm' : 'Helskärm'}</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={handlePrint} title="Spara som PDF via skrivdialogen">
            <i className="fa-solid fa-file-pdf"></i>
            <span>Exportera PDF</span>
          </button>
        </div>
      </div>

      {/* Sektion: Översikt */}
      {section.id === 'oversikt' && (
        <div className="presentation-section">
          <div className="presentation-banner">
            <div>
              {selectedProjectId && (
                <>
                  <span className="badge badge-domain" style={{ marginBottom: '8px' }}>{scopeTitle}</span>
                  <h2 className="presentation-banner-title">{scopeTitle} — {CURRENT_YEAR}</h2>
                </>
              )}
              <p className="presentation-banner-sub">
                {selectedProjectId
                  ? (scopedProjects[0]?.description || 'Ingen beskrivning')
                  : `${scopedProjects.length} projekt · ${hierarchyData.people.length} resurser · ${hierarchyData.teams.length} team`}
              </p>
            </div>
            <div className="presentation-kpi-row">
              {canSeeFinanceSummary && <div className="presentation-kpi-item">
                <span className="presentation-kpi-num">{formatMoneyCompact(totalBudget)}</span>
                <span className="presentation-kpi-label">Total budget</span>
              </div>}
              <div className="presentation-kpi-item">
                <span className="presentation-kpi-num">{avgProgress}%</span>
                <span className="presentation-kpi-label">Klart i snitt</span>
              </div>
              <div className="presentation-kpi-item">
                <span className="presentation-kpi-num" style={{ color: 'var(--status-green)' }}>{statusCounts.GREEN}</span>
                <span className="presentation-kpi-label">Gröna</span>
              </div>
              <div className="presentation-kpi-item">
                <span className="presentation-kpi-num" style={{ color: 'var(--status-yellow)' }}>{statusCounts.YELLOW}</span>
                <span className="presentation-kpi-label">Gula</span>
              </div>
              <div className="presentation-kpi-item">
                <span className="presentation-kpi-num" style={{ color: 'var(--status-red)' }}>{statusCounts.RED}</span>
                <span className="presentation-kpi-label">Röda</span>
              </div>
            </div>
          </div>

          {selectedProjectId && scopedProjects[0] && (
            <div className="presentation-fact-grid">
              <div className="presentation-fact">
                <span className="presentation-fact-label">Status</span>
                <span className="presentation-fact-value"><StatusBadge status={scopedProjects[0].status} /></span>
              </div>
              <div className="presentation-fact">
                <span className="presentation-fact-label">Aktuell fas</span>
                <span className="presentation-fact-value">{scopedProjects[0].phase || '–'}</span>
              </div>
              <div className="presentation-fact">
                <span className="presentation-fact-label">Nästa milstolpe</span>
                <span className="presentation-fact-value">
                  {scopedProjects[0].nextMilestone && describeNextMilestone(scopedProjects[0].nextMilestone, '') 
                    ? describeNextMilestone(scopedProjects[0].nextMilestone)
                    : 'Inga kommande milstolpar'}
                </span>
              </div>
              <div className="presentation-fact">
                <span className="presentation-fact-label">Ansvarig</span>
                <span className="presentation-fact-value">{scopedProjects[0].owner_name || 'Ej tilldelad'}</span>
              </div>
              <div className="presentation-fact">
                <span className="presentation-fact-label">Tidsperiod</span>
                <span className="presentation-fact-value">{formatShortDate(scopedProjects[0].start_date)} – {formatShortDate(scopedProjects[0].end_date)}</span>
              </div>
            </div>
          )}

          <div className="matrix-container" style={{ padding: '20px' }}>
            <h3 className="presentation-section-title">Projekt i urvalet</h3>
            <table className="presentation-table">
              <thead>
                <tr>
                  <th>Projekt</th>
                  <th>Status</th>
                  <th>Fas</th>
                  <th>Klart</th>
                  {canSeeFinanceSummary && <th>Budget</th>}
                  <th>Nästa milstolpe</th>
                </tr>
              </thead>
              <tbody>
                {scopedProjects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="badge badge-domain">{p.code}</span> {p.name}
                    </td>
                    <td><StatusBadge status={p.status} /></td>
                    <td>{p.phase || '–'}</td>
                    <td>{p.progress ?? p.computedProgress ?? 0}%</td>
                    {canSeeFinanceSummary && <td>{formatMoney(Number(p.totalBudget) || Number(p.budget) || 0)}</td>}
                    <td>{describeNextMilestone(p.nextMilestone, '–')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sektion: Plan */}
      {section.id === 'plan' && (
        <div className="presentation-section">
          <div className="presentation-section-head">
            <h3 className="presentation-section-title">Årsplan {CURRENT_YEAR} — faser och aktiviteter</h3>
            <button type="button" className="btn btn-secondary no-print" onClick={() => setShowTasks(!showTasks)}>
              <i className={`fa-solid ${showTasks ? 'fa-eye-slash' : 'fa-list-check'}`}></i>
              <span>{showTasks ? 'Dölj aktiviteter' : 'Visa aktiviteter'}</span>
            </button>
          </div>
          <div className="matrix-container" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
              <div style={{ display: 'flex', height: '36px', background: 'var(--bg-tertiary)', borderBottom: '1px solid var(--border-color)' }}>
                <div style={{ width: '420px', padding: '8px 16px', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center' }}>
                  Projekt / Fas / Aktivitet
                </div>
                <div style={{ flex: 1, display: 'flex' }}>
                  {QUARTERS.map((q) => (
                    <div key={q.name} style={{ flex: 1, textAlign: 'center', fontSize: '12px', fontWeight: 800, borderRight: '1px solid var(--border-color)', lineHeight: '36px', color: 'var(--text-primary)', background: 'rgba(255, 255, 255, 0.02)' }}>
                      {q.name}
                    </div>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', height: '28px', background: 'var(--bg-secondary)', borderBottom: '2px solid var(--border-color)' }}>
                <div style={{ width: '420px' }}></div>
                <div style={{ flex: 1, display: 'flex' }}>
                  {MONTH_NAMES.map((m, idx) => (
                    <div key={m + idx} style={{ flex: 1, textAlign: 'center', fontSize: '11px', fontWeight: 700, borderRight: '1px solid var(--border-subtle)', lineHeight: '28px', color: 'var(--text-secondary)' }}>
                      {m}
                    </div>
                  ))}
                </div>
              </div>
              {scopedProjects.map((proj) => {
                const projCoords = calculateBarCoordinates(proj.computedStartDate || proj.start_date, proj.computedEndDate || proj.end_date);
                return (
                  <div key={proj.id} style={{ display: 'flex', flexDirection: 'column', borderBottom: '2px solid var(--border-color)' }}>
                    <div style={{ display: 'flex', minHeight: '48px', background: 'var(--bg-tertiary)', alignItems: 'center' }}>
                      <div style={{ width: '420px', padding: '0 16px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className="badge badge-domain">{proj.code}</span>
                        <span style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)' }}>{proj.name}</span>
                        <span style={{ marginLeft: 'auto' }}><StatusBadge status={proj.status} /></span>
                      </div>
                      <div style={{ flex: 1, height: '100%', position: 'relative', display: 'flex', alignItems: 'center', padding: '0 8px' }}>
                        <div
                          style={{
                            position: 'absolute',
                            left: `${projCoords.leftPct}%`,
                            width: `${projCoords.widthPct}%`,
                            height: '18px',
                            background: 'linear-gradient(90deg, var(--accent-main), var(--accent-hover))',
                            borderRadius: '5px',
                            boxShadow: '0 2px 8px rgba(66, 26, 79, 0.3)',
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0 8px',
                            color: '#fff',
                            fontSize: '11px',
                            fontWeight: 700
                          }}
                        >
                          <span>{proj.progress ?? proj.computedProgress ?? 0}%</span>
                        </div>
                      </div>
                    </div>
                    {proj.phases.map((ph) => {
                      const phCoords = calculateBarCoordinates(ph.computedStartDate || ph.start_date, ph.computedEndDate || ph.end_date);
                      return (
                        <React.Fragment key={ph.id}>
                          <div style={{ display: 'flex', minHeight: '38px', background: 'var(--bg-secondary)', alignItems: 'center', borderBottom: '1px solid var(--border-subtle)' }}>
                            <div style={{ width: '420px', padding: '0 16px 0 32px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <i className="fa-solid fa-diagram-next" style={{ color: 'var(--color-phase)', fontSize: '12px' }}></i>
                              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{ph.name}</span>
                              <span style={{ marginLeft: 'auto' }}><StatusBadge status={ph.status} /></span>
                            </div>
                            <div style={{ flex: 1, height: '100%', position: 'relative', display: 'flex', alignItems: 'center', padding: '0 8px' }}>
                              <div
                                style={{
                                  position: 'absolute',
                                  left: `${phCoords.leftPct}%`,
                                  width: `${phCoords.widthPct}%`,
                                  height: '10px',
                                  background: 'var(--accent-pop)',
                                  borderRadius: '3px'
                                }}
                              ></div>
                            </div>
                          </div>
                          {showTasks && ph.workItems?.map((item) => {
                            const itemCoords = calculateBarCoordinates(item.start_date, item.end_date);
                            return (
                              <div key={item.id} style={{ display: 'flex', minHeight: '32px', background: 'var(--bg-primary)', alignItems: 'center', borderBottom: '1px dashed var(--border-subtle)' }}>
                                <div style={{ width: '420px', padding: '0 16px 0 54px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <i className={`fa-solid ${item.is_milestone ? 'fa-diamond' : 'fa-check'}`} style={{ fontSize: '10px', color: item.is_milestone ? 'var(--status-yellow)' : 'var(--text-muted)' }}></i>
                                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{item.name}</span>
                                  <span style={{ marginLeft: 'auto' }}><StatusBadge status={item.status} /></span>
                                </div>
                                <div style={{ flex: 1, height: '100%', position: 'relative', display: 'flex', alignItems: 'center', padding: '0 8px' }}>
                                  {item.is_milestone ? (
                                    <div
                                      style={{
                                        position: 'absolute',
                                        left: `calc(${itemCoords.leftPct}% - 6px)`,
                                        width: '12px',
                                        height: '12px',
                                        background: '#f59e0b',
                                        transform: 'rotate(45deg)',
                                        borderRadius: '2px',
                                        border: '1px solid #fff'
                                      }}
                                      title={`Milstolpe: ${item.name} (${formatShortDate(item.start_date)})`}
                                    ></div>
                                  ) : (
                                    <div
                                      className={`gantt-bar-item ${barClass(item.status)}`}
                                      style={{
                                        position: 'absolute',
                                        left: `${itemCoords.leftPct}%`,
                                        width: `${itemCoords.widthPct}%`,
                                        height: '8px',
                                        borderRadius: '2px'
                                      }}
                                      title={`${item.name} (${item.progress}%)`}
                                    ></div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Sektion: Resurser */}
      {section.id === 'resurser' && (
        <div className="presentation-section">
          <div className="presentation-section-head">
            <h3 className="presentation-section-title">Resursläge per team — {CURRENT_YEAR}</h3>
            <span className="presentation-section-note">Hierarki: Domain → Tribe → Team → Resurs</span>
          </div>
          <div className="matrix-container" style={{ padding: '20px' }}>
            <table className="presentation-table">
              <thead>
                <tr>
                  <th>Team</th>
                  <th>Tillgänglig kapacitet</th>
                  <th>Planerat behov</th>
                  <th>Utnyttjande</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {teamSummary.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <span className="badge badge-team">{t.code}</span> {t.name}
                    </td>
                    <td>{t.capacity.toLocaleString('sv-SE')} h</td>
                    <td>{t.demand.toLocaleString('sv-SE')} h</td>
                    <td>{t.utilizationPct}%</td>
                    <td><span className={`util-chip ${utilCls(t.utilizationPct)}`}>{utilChip(t.utilizationPct)}</span></td>
                  </tr>
                ))}
                {teamSummary.length === 0 && (
                  <tr><td colSpan={5} className="mgmt-empty">Inga team registrerade.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sektion: Risker & Beroenden */}
      {section.id === 'risker' && (
        <div className="presentation-section">
          <div className="presentation-section-head">
            <h3 className="presentation-section-title">Öppna risker, problem och beroenden</h3>
          </div>
          <div className="presentation-two-col">
            <div className="matrix-container" style={{ padding: '20px' }}>
              <h3 className="presentation-subtitle">Risker ({openRisks.length})</h3>
              <ul className="presentation-list">
                {openRisks.map((r) => (
                  <li key={r.id}>
                    <span className={`badge badge-${(r.impact || 'MEDIUM').toLowerCase() === 'high' ? 'red' : (r.impact || 'MEDIUM').toLowerCase() === 'medium' ? 'yellow' : 'green'}`}>
                      {LEVEL_LABELS[r.impact] || 'Medel'}
                    </span>
                    {r.title}
                    {r.owner_name ? <span className="presentation-muted"> — {r.owner_name}</span> : null}
                  </li>
                ))}
                {openRisks.length === 0 && <li className="presentation-muted">Inga öppna risker.</li>}
              </ul>
              <h3 className="presentation-subtitle" style={{ marginTop: '16px' }}>Problem ({openIssues.length})</h3>
              <ul className="presentation-list">
                {openIssues.map((i) => (
                  <li key={i.id}>
                    <span className={`badge badge-${(i.severity || 'MEDIUM').toLowerCase() === 'high' ? 'red' : (i.severity || 'MEDIUM').toLowerCase() === 'medium' ? 'yellow' : 'green'}`}>
                      {LEVEL_LABELS[i.severity] || 'Medel'}
                    </span>
                    {i.title}
                  </li>
                ))}
                {openIssues.length === 0 && <li className="presentation-muted">Inga öppna problem.</li>}
              </ul>
            </div>
            <div className="matrix-container" style={{ padding: '20px' }}>
              <h3 className="presentation-subtitle">Beroenden ({dependencies.length})</h3>
              <ul className="presentation-list">
                {dependencies.map((d) => (
                  <li key={d.id}>
                    {d.predName} <i className="fa-solid fa-arrow-right-long" style={{ margin: '0 4px', opacity: 0.6 }}></i> {d.succName}
                    <span className="presentation-muted"> ({depTypeLabel(d.type)})</span>
                  </li>
                ))}
                {dependencies.length === 0 && <li className="presentation-muted">Inga beroenden registrerade.</li>}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
