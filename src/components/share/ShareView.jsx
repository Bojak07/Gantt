import React, { useState, useEffect } from 'react';
import { api } from '../../services/api.js';
import '../../styles/tokens.css';
import '../../styles/share.css';
import { formatShortDate } from '../../utils/dateUtils.js';

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };

function formatDate(iso) {
  if (!iso) return '–';
  if (iso.includes('T')) return formatShortDate(iso);
  const d = new Date(String(iso).slice(0, 10));
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('sv-SE');
}

function formatBudget(value) {
  return `${(Number(value) || 0).toLocaleString('sv-SE')} kr`;
}

export default function ShareView() {
  const token = window.location.pathname.split('/').filter(Boolean).pop();
  const [state, setState] = useState({ loading: true, error: null, bundle: null });

  useEffect(() => {
    let cancelled = false;
    api
      .getShare(token)
      .then((bundle) => {
        if (!cancelled) setState({ loading: false, error: null, bundle });
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, error: err.message || 'Dela-länken är inte giltig eller har tagits bort.', bundle: null });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (state.loading) {
    return (
      <div className="share-view share-center">
        <i className="fa-solid fa-spinner fa-spin"></i>
        <p>Laddar projekt…</p>
      </div>
    );
  }

  if (state.error) {
    return (
      <div className="share-view share-center">
        <i className="fa-solid fa-link-slash"></i>
        <p>{state.error}</p>
      </div>
    );
  }

  const { project, workItems, dependencies, hierarchy, risks, issues, decisions } = state.bundle;
  const peopleByTeam = {};
  hierarchy.people.forEach((p) => {
    if (!peopleByTeam[p.team_id]) peopleByTeam[p.team_id] = [];
    peopleByTeam[p.team_id].push(p.name);
  });
  const depsFor = (itemId) =>
    dependencies.filter((d) => d.successor_id === itemId).map((d) => d.predecessor_name).join(', ');

  return (
    <div className="share-view">
      <div className="share-banner">
        <i className="fa-solid fa-share-nodes"></i>
        <span>Visas via delad länk — endast läsbar</span>
      </div>

      <div className="share-header">
        <div>
          <h1 className="share-title">
            <span className="badge badge-domain">{project.code}</span>
            {project.name}
          </h1>
          <p className="share-subtitle">{project.description}</p>
        </div>
        <span className={`badge badge-${(project.status || 'YELLOW').toLowerCase()}`}>
          {STATUS_LABELS[project.status] || project.status}
        </span>
      </div>

      <section className="share-section">
        <h2><i className="fa-solid fa-circle-info"></i> Översikt</h2>
        <div className="share-grid">
          <div className="share-fact">
            <span className="share-fact-label">Fas</span>
            <span className="share-fact-value">{project.phase || '–'}</span>
          </div>
          <div className="share-fact">
            <span className="share-fact-label">Nästa milstolpe</span>
            <span className="share-fact-value">
              {project.nextMilestone ? `${project.nextMilestone.name} (${formatDate(project.nextMilestone.date)})` : 'Inga kommande milstolpar'}
            </span>
          </div>
          <div className="share-fact">
            <span className="share-fact-label">Total budget</span>
            <span className="share-fact-value">{formatBudget(project.totalBudget)}</span>
          </div>
          <div className="share-fact">
            <span className="share-fact-label">Ansvarig</span>
            <span className="share-fact-value">{project.owner_name || 'Ej tilldelad'}</span>
          </div>
          <div className="share-fact">
            <span className="share-fact-label">Tidsperiod</span>
            <span className="share-fact-value">{formatDate(project.start_date)} – {formatDate(project.end_date)}</span>
          </div>
          <div className="share-fact">
            <span className="share-fact-label">Senast uppdaterad</span>
            <span className="share-fact-value">{formatDate(project.updated_at)}</span>
          </div>
        </div>
      </section>

      <section className="share-section">
        <h2><i className="fa-solid fa-chart-gantt"></i> Plan</h2>
        <table className="share-table">
          <thead>
            <tr>
              <th>Aktivitet</th>
              <th>Start</th>
              <th>Slut</th>
              <th>Progress</th>
              <th>Ansvarig</th>
              <th>Team</th>
              <th>Status</th>
              <th>Beror på</th>
            </tr>
          </thead>
          <tbody>
            {workItems.map((w) => (
              <tr key={w.id}>
                <td>
                  {w.is_milestone ? <i className="fa-solid fa-diamond share-milestone-icon" title="Milstolpe"></i> : null}
                  {w.name}
                </td>
                <td>{formatDate(w.start_date)}</td>
                <td>{formatDate(w.end_date)}</td>
                <td>{w.progress || 0}%</td>
                <td>{w.primaryAssignee}</td>
                <td>{w.assignments.map((a) => a.team_name).filter(Boolean).join(', ') || '–'}</td>
                <td>
                  <span className={`badge badge-${(w.status || 'YELLOW').toLowerCase()}`}>
                    {STATUS_LABELS[w.status] || w.status}
                  </span>
                </td>
                <td className="share-deps">{depsFor(w.id) || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="share-section">
        <h2><i className="fa-solid fa-users-gear"></i> Resurser</h2>
        <div className="share-team-grid">
          {hierarchy.teams.map((t) => (
            <div key={t.id} className="share-team-card">
              <div className="share-team-name">{t.name}</div>
              <div className="share-team-people">
                {(peopleByTeam[t.id] || []).join(', ') || 'Inga personer'}
              </div>
            </div>
          ))}
          {hierarchy.teams.length === 0 && <p className="share-muted">Inga team registrerade.</p>}
        </div>
      </section>

      <section className="share-section">
        <h2><i className="fa-solid fa-triangle-exclamation"></i> Risker &amp; Issue</h2>
        <div className="share-two-col">
          <div>
            <h3>Risker</h3>
            <ul className="share-list">
              {(risks || []).map((r) => (
                <li key={r.id}>
                  <span className={`share-state share-state-${(r.status || 'OPEN').toLowerCase()}`}>{r.status === 'CLOSED' ? 'Stängd' : 'Öppen'}</span>
                  {r.title}
                </li>
              ))}
              {(risks || []).length === 0 && <li className="share-muted">Inga risker registrerade.</li>}
            </ul>
          </div>
          <div>
            <h3>Issue</h3>
            <ul className="share-list">
              {(issues || []).map((i) => (
                <li key={i.id}>
                  <span className={`share-state share-state-${(i.status || 'OPEN').toLowerCase()}`}>{i.status === 'CLOSED' ? 'Stängd' : 'Öppen'}</span>
                  {i.title}
                </li>
              ))}
              {(issues || []).length === 0 && <li className="share-muted">Inga issue registrerade.</li>}
            </ul>
          </div>
        </div>
      </section>

      <section className="share-section">
        <h2><i className="fa-solid fa-clipboard-list"></i> Beslutslogg</h2>
        <ul className="share-list">
          {(decisions || []).map((d) => (
            <li key={d.id}>
              <span className="share-decision-date">{formatDate(d.date)}</span>
              {d.decision || d.text || ''}
              {d.person_name ? <span className="share-muted"> — {d.person_name}</span> : null}
            </li>
          ))}
          {(decisions || []).length === 0 && <li className="share-muted">Inga beslut registrerade.</li>}
        </ul>
      </section>

      <footer className="share-footer">
        <i className="fa-solid fa-lock"></i>
        <span>Read-only delad vy. Inga ändringar kan göras via denna länk.</span>
      </footer>
    </div>
  );
}
