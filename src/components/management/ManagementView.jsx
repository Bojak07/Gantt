import React, { useMemo, useState, useEffect } from 'react';
import { depTypeLabel, CURRENCY_CODES } from '../../utils/formatters.js';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
import { formatShortDate, CURRENT_YEAR } from '../../utils/dateUtils.js';
import DecisionModal from './DecisionModal.jsx';
import '../../styles/management.css';

// R/G/Y utnyttjande (samma regler som i Resursvyn)
function utilizationClass(pct) {
  const v = Number(pct) || 0;
  if (v > 100) return 'overbooked';
  if (v >= 90) return 'high';
  return 'optimal';
}

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };
const STATUS_ORDER = ['GREEN', 'YELLOW', 'RED'];
const LEVEL_LABELS = { HIGH: 'Hög', MEDIUM: 'Medel', LOW: 'Låg' };

const toDateStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function ManagementView() {
  const { projectsData, capacityData, decisions, selectedProjectId, setCurrentView, refreshAll, addToast, canEditActivities, canManageDecisions, currency, saveCurrency } = useApp();
  const [decisionModal, setDecisionModal] = useState(null); // null | { mode: 'create' } | { mode: 'edit', decision }
  const [riskData, setRiskData] = useState({ risks: [], issues: [] });
  const [shareLink, setShareLink] = useState(null); // Genererad share-länk (read-only)
  const [shareBusy, setShareBusy] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const projects = projectsData.projects;
  const workItems = projectsData.flatWorkItems;
  const projById = useMemo(() => {
    const map = {};
    projects.forEach((p) => { map[p.id] = p; });
    return map;
  }, [projects]);

  // Om ett projekt är valt visas dess risker/problem, annars hela portföljen
  const scopedProjects = useMemo(
    () => (selectedProjectId
      ? projects.filter((p) => p.id === selectedProjectId)
      : projects),
    [projects, selectedProjectId]
  );

  // Hämta risker & issue ur RAID-loggarna (per projekt i omfånget)
  useEffect(() => {
    let cancelled = false;
    const scope = scopedProjects.map((p) => p.id);
    Promise.all([
      Promise.all(scope.map((id) => api.getRisks(id).catch(() => []))),
      Promise.all(scope.map((id) => api.getIssues(id).catch(() => [])))
    ])
      .then(([riskSets, issueSets]) => {
        if (cancelled) return;
        setRiskData({
          risks: riskSets.flat(),
          issues: issueSets.flat()
        });
      })
      .catch(() => {
        if (!cancelled) setRiskData({ risks: [], issues: [] });
      });
    return () => { cancelled = true; };
  }, [scopedProjects]);

  /* (a) Status — antal projekt per R/G/Y */
  const statusCounts = useMemo(
    () => STATUS_ORDER.map((status) => ({
      status,
      count: scopedProjects.filter((p) => p.status === status).length
    })),
    [scopedProjects]
  );
  const maxStatusCount = Math.max(1, ...statusCounts.map((s) => s.count));

  /* (b) Kommande milstolpar — nästa 90 dagar */
  const upcomingMilestones = useMemo(() => {
    const today = new Date();
    const horizon = new Date(today);
    horizon.setDate(today.getDate() + 90);
    const t0 = toDateStr(today);
    const t1 = toDateStr(horizon);

    const scopeIds = new Set(scopedProjects.map((p) => p.id));

    const milestones = workItems
      .filter((w) => w.is_milestone && scopeIds.has(w.project_id) && w.start_date >= t0 && w.start_date <= t1)
      .map((w) => ({
        date: w.start_date,
        name: w.name,
        projectCode: projById[w.project_id]?.code,
        kind: 'milestone'
      }));

    const projectEnds = scopedProjects
      .filter((p) => p.status !== 'RED' && p.end_date >= t0 && p.end_date <= t1)
      .map((p) => ({
        date: p.end_date,
        name: `${p.name} — projektets slut`,
        projectCode: p.code,
        kind: 'project-end'
      }));

    return [...milestones, ...projectEnds]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
  }, [workItems, scopedProjects, projById]);

  /* (c) Topp risker & problem — ur risk-/problemloggarna */
  const openRisks = useMemo(
    () => riskData.risks
      .filter((r) => r.status === 'OPEN')
      .sort((a, b) => {
        const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
        return (order[a.impact] ?? 3) - (order[b.impact] ?? 3);
      })
      .slice(0, 5),
    [riskData.risks]
  );
  const openIssues = useMemo(
    () => riskData.issues
      .filter((i) => i.status === 'OPEN')
      .sort((a, b) => {
        const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
        return (order[a.severity] ?? 3) - (order[b.severity] ?? 3);
      })
      .slice(0, 5),
    [riskData.issues]
  );

  /* (d) Viktiga beroenden — länkar mellan aktiviteter (mellan team först) */
  const criticalDependencies = useMemo(() => {
    const itemById = {};
    workItems.forEach((w) => { itemById[w.id] = w; });
    const scopeIds = new Set(scopedProjects.map((p) => p.id));

    return projectsData.dependencies
      .map((dep) => {
        const pred = itemById[dep.predecessor_id];
        const succ = itemById[dep.successor_id];
        if (!pred || !succ || !scopeIds.has(succ.project_id)) return null;
        const predTeam = pred.assignments?.[0]?.team_name || null;
        const succTeam = succ.assignments?.[0]?.team_name || null;
        return {
          id: dep.id,
          type: dep.type,
          predName: pred.name,
          succName: succ.name,
          predTeam,
          succTeam,
          projectCode: projById[succ.project_id]?.code,
          crossTeam: Boolean(predTeam && succTeam && predTeam !== succTeam)
        };
      })
      .filter(Boolean)
      .sort((a, b) => (b.crossTeam - a.crossTeam))
      .slice(0, 6);
  }, [projectsData.dependencies, workItems, scopedProjects, projById]);

  /* (e) Resursläge — teamkapacitet per team, R/G/Y */
  const teamSituation = useMemo(() => {
    if (!capacityData?.teamAggregates) return [];
    return Object.values(capacityData.teamAggregates)
      .map((tm) => {
        const months = Object.values(tm.monthlyData || {});
        const capacity = months.reduce((s, m) => s + (Number(m.capacity) || 0), 0);
        const demand = months.reduce((s, m) => s + (Number(m.demand) || 0), 0);
        const utilizationPct = capacity > 0 ? Math.round((demand / capacity) * 100) : 0;
        return {
          id: tm.id,
          name: tm.name,
          code: tm.code,
          capacity,
          demand: Math.round(demand),
          utilizationPct
        };
      })
      .sort((a, b) => b.utilizationPct - a.utilizationPct);
  }, [capacityData?.teamAggregates]);

  const strainedCount = teamSituation.filter((s) => s.utilizationPct > 100).length;
  const availableCount = teamSituation.filter((s) => s.utilizationPct < 90).length;

  const scopedDecisions = useMemo(
    () => (selectedProjectId ? decisions.filter((d) => d.project_id === selectedProjectId) : decisions),
    [decisions, selectedProjectId]
  );

  const handleDeleteDecision = async (decision) => {
    if (!window.confirm(`Vill du ta bort beslutet "${decision.title}"?`)) return;
    try {
      await api.deleteDecision(decision.id);
      addToast('Beslutet togs bort.', 'success');
      await refreshAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleShare = async () => {
    if (!selectedProjectId) return;
    setShareBusy(true);
    try {
      const res = await api.createShare(selectedProjectId);
      setShareLink(`${window.location.origin}${res.url}`);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setShareBusy(false);
    }
  };

  const copyShareLink = async () => {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {
      addToast('Kunde inte kopiera länken.', 'error');
    }
  };

  const scopeLabel = selectedProjectId
    ? `Projekt: ${projById[selectedProjectId]?.name || ''}`
    : `Hela portföljen · ${CURRENT_YEAR}`;

  return (
    <div className="management-view">
      {/* Rubrik */}
      <div className="management-header">
        <div>
          <h2 className="management-title">Management</h2>
          <span className="management-subtitle">
            Status, milstolpar, risker, beroenden och resursläge — {scopeLabel}
          </span>
        </div>
        <div className="mgmt-header-actions">
          <label className="mgmt-currency-picker" title="Valuta för alla belopp i appen (sparas per användare)">
            <i className="fa-solid fa-coins"></i>
            <select value={currency} onChange={(e) => saveCurrency(e.target.value)} aria-label="Valuta">
              {CURRENCY_CODES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          {canEditActivities && selectedProjectId && (
            <button type="button" className="btn btn-secondary" onClick={handleShare} disabled={shareBusy}>
              <i className={`fa-solid ${shareBusy ? 'fa-spinner fa-spin' : 'fa-link'}`}></i>
              <span>{shareBusy ? 'Skapar länk…' : 'Dela projekt'}</span>
            </button>
          )}
          {canManageDecisions && <button type="button" className="btn btn-secondary" onClick={() => setDecisionModal({ mode: 'create' })}>
            <i className="fa-solid fa-file-signature"></i>
            <span>Logga beslut</span>
          </button>}
          <button type="button" className="btn btn-primary" onClick={() => setCurrentView('presentation')}>
            <i className="fa-solid fa-display"></i>
            <span>Starta presentation</span>
          </button>
        </div>
      </div>

      {/* Övre rutnät: fyra kort */}
      <div className="mgmt-grid">
        {/* (a) Status R/G/Y */}
        <div className="mgmt-card">
          <div className="mgmt-card-header">
            <i className="fa-solid fa-gauge-high mgmt-card-icon"></i>
            <span>Status</span>
            <span className="mgmt-card-count">{scopedProjects.length} projekt</span>
          </div>
          <div className="mgmt-card-body">
            {statusCounts.map(({ status, count }) => (
              <div key={status} className="status-row">
                <span className={`badge badge-${status.toLowerCase()}`}>
                  {STATUS_LABELS[status]}
                </span>
                <div className="status-bar">
                  <div
                    className="status-bar-fill"
                    style={{
                      width: `${(count / maxStatusCount) * 100}%`,
                      background: `var(--status-${status.toLowerCase()})`
                    }}
                  ></div>
                </div>
                <span className="status-row-count">{count}</span>
              </div>
            ))}
          </div>
        </div>

        {/* (b) Kommande milstolpar */}
        <div className="mgmt-card">
          <div className="mgmt-card-header">
            <i className="fa-solid fa-flag mgmt-card-icon"></i>
            <span>Nästa milstolpar</span>
            <span className="mgmt-card-count">nästa 90 dagar</span>
          </div>
          <div className="mgmt-card-body">
            {upcomingMilestones.length === 0 ? (
              <div className="mgmt-empty">Inga milstolpar eller projektdeadlinear de närmaste 90 dagarna.</div>
            ) : (
              upcomingMilestones.map((m, idx) => (
                <div key={idx} className="briefing-row">
                  <span className="briefing-row-date">{formatShortDate(m.date)}</span>
                  <div className="briefing-row-main">
                    <span className="briefing-row-name">{m.name}</span>
                    {m.projectCode && <span className="badge badge-domain">{m.projectCode}</span>}
                  </div>
                  {m.kind === 'project-end' && <i className="fa-solid fa-building-flag mgmt-row-kind" title="Projektets slutdatum"></i>}
                </div>
              ))
            )}
          </div>
        </div>

        {/* (c) Topp risker & problem */}
        <div className="mgmt-card">
          <div className="mgmt-card-header">
            <i className="fa-solid fa-triangle-exclamation mgmt-card-icon risk"></i>
            <span>Topp risker &amp; problem</span>
            <span className="mgmt-card-count">{openRisks.length} risker · {openIssues.length} problem</span>
          </div>
          <div className="mgmt-card-body">
            {openRisks.length === 0 && openIssues.length === 0 ? (
              <div className="mgmt-empty">Inga öppna risker eller problem.</div>
            ) : (
              <>
                {openRisks.map((r) => (
                  <div key={r.id} className="briefing-row">
                    <span className={`badge badge-${(r.impact || 'MEDIUM').toLowerCase() === 'high' ? 'red' : (r.impact || 'MEDIUM').toLowerCase() === 'medium' ? 'yellow' : 'green'}`}>
                      Risk
                    </span>
                    <div className="briefing-row-main">
                      <span className="briefing-row-name" title={r.title}>{r.title}</span>
                      <span className="briefing-row-sub">
                        {projById[r.project_id]?.code || '—'} · påverkan {LEVEL_LABELS[r.impact] || '—'}
                      </span>
                    </div>
                  </div>
                ))}
                {openIssues.map((i) => (
                  <div key={i.id} className="briefing-row">
                    <span className={`badge badge-${(i.severity || 'MEDIUM').toLowerCase() === 'high' ? 'red' : (i.severity || 'MEDIUM').toLowerCase() === 'medium' ? 'yellow' : 'green'}`}>
                      Problem
                    </span>
                    <div className="briefing-row-main">
                      <span className="briefing-row-name" title={i.title}>{i.title}</span>
                      <span className="briefing-row-sub">
                        {projById[i.project_id]?.code || '—'} · allvarlighet {LEVEL_LABELS[i.severity] || '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        {/* (d) Viktiga beroenden */}
        <div className="mgmt-card">
          <div className="mgmt-card-header">
            <i className="fa-solid fa-arrows-turn-right mgmt-card-icon"></i>
            <span>Topp beroenden</span>
            <span className="mgmt-card-count">{criticalDependencies.length} länkar</span>
          </div>
          <div className="mgmt-card-body">
            {criticalDependencies.length === 0 ? (
              <div className="mgmt-empty">Inga beroenden registrerade.</div>
            ) : (
              criticalDependencies.map((d) => (
                <div key={d.id} className="dep-row">
                  <div className="dep-row-main">
                    <span className="briefing-row-name" title={`${d.predName} → ${d.succName}`}>
                      {d.predName} <i className="fa-solid fa-arrow-right-long dep-arrow"></i> {d.succName}
                    </span>
                    <span className="briefing-row-sub">
                      {d.predTeam || 'Ej tilldelat'} → {d.succTeam || 'Ej tilldelat'}
                    </span>
                  </div>
                  <span className={`dep-squad-tag ${d.crossTeam ? 'cross' : 'same'}`}>
                    {d.crossTeam ? 'Mellan team' : 'Inom team'}
                  </span>
                  <span className="dep-type-tag" title={`Beroendetyp: ${d.type}`}>{depTypeLabel(d.type)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* (e) Resursläge */}
      <div className="mgmt-card full">
        <div className="mgmt-card-header">
          <i className="fa-solid fa-users-gear mgmt-card-icon"></i>
          <span>Resursläge</span>
          <span className="mgmt-card-count">
            {strainedCount} överbokade · {availableCount} med ledig kapacitet
          </span>
        </div>
        <div className="mgmt-card-body mgmt-card-body-table">
          <table className="squad-table">
            <thead>
              <tr>
                <th>Team</th>
                <th>Tillgänglig kapacitet</th>
                <th>Planerat behov</th>
                <th>Snittutnyttjande</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {teamSituation.map((s) => {
                const cls = utilizationClass(s.utilizationPct);
                return (
                  <tr key={s.id}>
                    <td>
                      <div className="squad-cell">
                        <span className="badge badge-team">{s.code}</span>
                        <span>{s.name}</span>
                      </div>
                    </td>
                    <td className="squad-num">{s.capacity.toLocaleString()} h</td>
                    <td className="squad-num">{s.demand.toLocaleString()} h</td>
                    <td className="squad-num">{s.utilizationPct}%</td>
                    <td>
                      <span className={`util-chip ${cls}`}>
                        {cls === 'overbooked' ? 'Överbokad' : cls === 'high' ? 'Hög belastning' : 'Ledig kapacitet'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* (f) Beslutslogg */}
      <div className="mgmt-card full">
        <div className="mgmt-card-header">
          <i className="fa-solid fa-scroll mgmt-card-icon"></i>
          <span>Beslutslogg</span>
          <span className="mgmt-card-count">{scopedDecisions.length} beslut</span>
        </div>
        <div className="mgmt-card-body mgmt-card-body-table">
          <table className="decision-table">
            <thead>
              <tr>
                <th>Datum</th>
                <th>Beslut</th>
                <th>Projekt</th>
                <th>Ansvarig</th>
                <th>Påverkan</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {scopedDecisions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="mgmt-empty">Inga beslut har loggats ännu.</td>
                </tr>
              ) : (
                scopedDecisions.map((d) => (
                  <tr key={d.id}>
                    <td className="decision-date">{formatShortDate(d.date)}</td>
                    <td>
                      <div className="decision-main">{d.title}</div>
                      {d.decision_summary && (
                        <div className="decision-summary" title={d.decision_summary}>{d.decision_summary}</div>
                      )}
                    </td>
                    <td>
                      <div className="squad-cell">
                        {d.project_code && <span className="badge badge-domain">{d.project_code}</span>}
                        <span>{d.project_name || '—'}</span>
                      </div>
                    </td>
                    <td>
                      <div className="squad-cell">
                        <span className="avatar">{d.person_avatar || '—'}</span>
                        <span>{d.person_name || 'Ej tilldelad'}</span>
                      </div>
                    </td>
                    <td>
                      <span className={`impact-chip impact-${(d.impact_status || 'NEUTRAL').toLowerCase()}`}>
                        {(d.impact_status || 'NEUTRAL') === 'POSITIVE' ? 'Positiv' : (d.impact_status || 'NEUTRAL') === 'NEGATIVE' ? 'Negativ' : 'Neutral'}
                      </span>
                    </td>
                    <td>
                      {canManageDecisions && <div className="table-actions">
                        <button
                          type="button"
                          className="btn-icon"
                          title="Redigera beslut"
                          onClick={() => setDecisionModal({ mode: 'edit', decision: d })}
                        >
                          <i className="fa-solid fa-pen"></i>
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Ta bort beslut"
                          onClick={() => handleDeleteDecision(d)}
                        >
                          <i className="fa-solid fa-trash-can"></i>
                        </button>
                      </div>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DecisionModal
        isOpen={Boolean(decisionModal)}
        onClose={() => setDecisionModal(null)}
        initialDecision={decisionModal?.mode === 'edit' ? decisionModal.decision : null}
      />

      {/* Extern delning: tokeniserad read-only share-länk */}
      {shareLink && (
        <div className="modal-overlay" onClick={() => setShareLink(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                <i className="fa-solid fa-link" style={{ marginRight: '8px', color: 'var(--primary)' }}></i>
                Extern delning
              </h3>
              <button type="button" className="btn-icon" onClick={() => setShareLink(null)} title="Stäng">
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div className="modal-body">
              <p style={{ marginBottom: '12px' }}>
                Denna länk öppnar en <strong>endast läslig</strong> vy av projektet — mottagaren
                kan se plan, resurser, risker och beslutslogg men ändra inget.
              </p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  readOnly
                  value={shareLink}
                  onFocus={(e) => e.target.select()}
                  style={{
                    flex: 1, padding: '8px 10px', fontSize: '13px',
                    border: '1px solid var(--border)', borderRadius: '6px',
                    background: 'var(--surface)', color: 'var(--text)'
                  }}
                />
                <button type="button" className="btn btn-primary" onClick={copyShareLink}>
                  <i className={`fa-solid ${shareCopied ? 'fa-check' : 'fa-copy'}`}></i>
                  <span>{shareCopied ? 'Kopierad!' : 'Kopiera'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
