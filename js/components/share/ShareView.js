// Ports src/components/share/ShareView.jsx — read-only shared view (no store, no side effects).
import { api } from '../../services/api.js';
import { formatShortDate } from '../../utils/dateUtils.js';
import { formatMoney } from '../../utils/formatters.js';
import { esc } from '../../utils/dom.js';

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };

function formatDate(iso) {
  if (!iso) return '–';
  if (iso.includes('T')) return formatShortDate(iso);
  const d = new Date(String(iso).slice(0, 10));
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('sv-SE');
}

export function mountShareView(container, token) {
  let cancelled = false;

  const renderLoading = () => {
    container.innerHTML = `
      <div class="share-view share-center">
        <i class="fa-solid fa-spinner fa-spin"></i>
        <p>Laddar projekt…</p>
      </div>`;
  };

  const renderError = (message) => {
    container.innerHTML = `
      <div class="share-view share-center">
        <i class="fa-solid fa-link-slash"></i>
        <p>${esc(message)}</p>
      </div>`;
  };

  const renderBundle = (bundle) => {
    const { project, workItems, dependencies, hierarchy, risks, issues, decisions } = bundle;
    const peopleByTeam = {};
    hierarchy.people.forEach((p) => {
      if (!peopleByTeam[p.team_id]) peopleByTeam[p.team_id] = [];
      peopleByTeam[p.team_id].push(p.name);
    });
    const depsFor = (itemId) =>
      dependencies.filter((d) => d.successor_id === itemId).map((d) => d.predecessor_name).join(', ');

    container.innerHTML = `
      <div class="share-view">
        <div class="share-banner">
          <i class="fa-solid fa-share-nodes"></i>
          <span>Visas via delad länk — endast läsbar</span>
        </div>

        <div class="share-header">
          <div>
            <h1 class="share-title">
              <span class="badge badge-domain">${esc(project.code)}</span>
              ${esc(project.name)}
            </h1>
            <p class="share-subtitle">${esc(project.description || '')}</p>
          </div>
          <span class="badge badge-${esc((project.status || 'YELLOW').toLowerCase())}">
            ${esc(STATUS_LABELS[project.status] || project.status || '')}
          </span>
        </div>

        <section class="share-section">
          <h2><i class="fa-solid fa-circle-info"></i> Översikt</h2>
          <div class="share-grid">
            <div class="share-fact">
              <span class="share-fact-label">Fas</span>
              <span class="share-fact-value">${esc(project.phase || '–')}</span>
            </div>
            <div class="share-fact">
              <span class="share-fact-label">Nästa milstolpe</span>
              <span class="share-fact-value">${project.nextMilestone ? esc(`${project.nextMilestone.name} (${formatDate(project.nextMilestone.date)})`) : 'Inga kommande milstolpar'}</span>
            </div>
            <div class="share-fact">
              <span class="share-fact-label">Total budget</span>
              <span class="share-fact-value">${project.totalBudget != null ? esc(formatMoney(project.totalBudget, 'USD')) : '–'}</span>
            </div>
            <div class="share-fact">
              <span class="share-fact-label">Ansvarig</span>
              <span class="share-fact-value">${esc(project.owner_name || 'Ej tilldelad')}</span>
            </div>
            <div class="share-fact">
              <span class="share-fact-label">Tidsperiod</span>
              <span class="share-fact-value">${esc(formatDate(project.start_date))} – ${esc(formatDate(project.end_date))}</span>
            </div>
            <div class="share-fact">
              <span class="share-fact-label">Senast uppdaterad</span>
              <span class="share-fact-value">${esc(formatDate(project.updated_at))}</span>
            </div>
          </div>
        </section>

        <section class="share-section">
          <h2><i class="fa-solid fa-chart-gantt"></i> Plan</h2>
          <table class="share-table">
            <thead>
              <tr>
                <th>Aktivitet</th>
                <th>Start</th>
                <th>Slut</th>
                <th>Klart</th>
                <th>Ansvarig</th>
                <th>Team</th>
                <th>Status</th>
                <th>Beror på</th>
              </tr>
            </thead>
            <tbody>
              ${workItems.map((w) => `
                <tr>
                  <td>
                    ${w.is_milestone ? '<i class="fa-solid fa-diamond share-milestone-icon" title="Milstolpe"></i>' : ''}
                    ${esc(w.name)}
                  </td>
                  <td>${esc(formatDate(w.start_date))}</td>
                  <td>${esc(formatDate(w.end_date))}</td>
                  <td>${esc(String(w.progress || 0))}%</td>
                  <td>${esc(w.primaryAssignee || '–')}</td>
                  <td>${esc((w.assignments || []).map((a) => a.team_name).filter(Boolean).join(', ') || '–')}</td>
                  <td>
                    <span class="badge badge-${esc((w.status || 'YELLOW').toLowerCase())}">
                      ${esc(STATUS_LABELS[w.status] || w.status || '')}
                    </span>
                  </td>
                  <td class="share-deps">${esc(depsFor(w.id) || '–')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </section>

        <section class="share-section">
          <h2><i class="fa-solid fa-users-gear"></i> Resurser</h2>
          <div class="share-team-grid">
            ${hierarchy.teams.map((t) => `
              <div class="share-team-card">
                <div class="share-team-name">${esc(t.name)}</div>
                <div class="share-team-people">${esc((peopleByTeam[t.id] || []).join(', ') || 'Inga personer')}</div>
              </div>`).join('')}
            ${hierarchy.teams.length === 0 ? '<p class="share-muted">Inga team registrerade.</p>' : ''}
          </div>
        </section>

        <section class="share-section">
          <h2><i class="fa-solid fa-triangle-exclamation"></i> Risker &amp; Issue</h2>
          <div class="share-two-col">
            <div>
              <h3>Risker</h3>
              <ul class="share-list">
                ${(risks || []).map((r) => `
                  <li>
                    <span class="share-state share-state-${esc((r.status || 'OPEN').toLowerCase())}">${esc(r.status === 'CLOSED' ? 'Stängd' : 'Öppen')}</span>
                    ${esc(r.title)}
                  </li>`).join('')}
                ${(risks || []).length === 0 ? '<li class="share-muted">Inga risker registrerade.</li>' : ''}
              </ul>
            </div>
            <div>
              <h3>Issue</h3>
              <ul class="share-list">
                ${(issues || []).map((i) => `
                  <li>
                    <span class="share-state share-state-${esc((i.status || 'OPEN').toLowerCase())}">${esc(i.status === 'CLOSED' ? 'Stängd' : 'Öppen')}</span>
                    ${esc(i.title)}
                  </li>`).join('')}
                ${(issues || []).length === 0 ? '<li class="share-muted">Inga issue registrerade.</li>' : ''}
              </ul>
            </div>
          </div>
        </section>

        <section class="share-section">
          <h2><i class="fa-solid fa-clipboard-list"></i> Beslutslogg</h2>
          <ul class="share-list">
            ${(decisions || []).map((d) => `
              <li>
                <span class="share-decision-date">${esc(formatDate(d.date))}</span>
                ${esc(d.decision || d.decision_summary || d.text || '')}
                ${d.person_name ? `<span class="share-muted"> — ${esc(d.person_name)}</span>` : ''}
              </li>`).join('')}
            ${(decisions || []).length === 0 ? '<li class="share-muted">Inga beslut registrerade.</li>' : ''}
          </ul>
        </section>

        <footer class="share-footer">
          <i class="fa-solid fa-lock"></i>
          <span>Read-only delad vy. Inga ändringar kan göras via denna länk.</span>
        </footer>
      </div>`;
  };

  renderLoading();
  api
    .getShare(token)
    .then((bundle) => {
      if (!cancelled) renderBundle(bundle);
    })
    .catch((err) => {
      if (!cancelled) renderError(err.message || 'Dela-länken är inte giltig eller har tagits bort.');
    });

  return () => { cancelled = true; };
}
