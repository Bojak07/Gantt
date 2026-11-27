// Ports src/components/management/ManagementView.jsx.
// Renders on every store commit (main.js); risk/issue RAID data is fetched
// lazily per scope change and re-renders the live main element on completion.
import { depTypeLabel, CURRENCY_CODES } from '../../utils/formatters.js';
import { api } from '../../services/api.js';
import { formatShortDate, CURRENT_YEAR } from '../../utils/dateUtils.js';
import { getState, getDerived, refreshAll, addToast, setCurrentView, currency, saveCurrency } from '../../state/store.js';
import { openOverlay } from '../../state/overlay.js';
import { renderDecisionModal } from './DecisionModal.js';
import { esc } from '../../utils/dom.js';

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };
const STATUS_ORDER = ['GREEN', 'YELLOW', 'RED'];
const LEVEL_LABELS = { HIGH: 'Hög', MEDIUM: 'Medel', LOW: 'Låg' };

const toDateStr = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// R/G/Y utnyttjande (samma regler som i Resursvyn)
function utilizationClass(pct) {
  const v = Number(pct) || 0;
  if (v > 100) return 'overbooked';
  if (v >= 90) return 'high';
  return 'optimal';
}

function riskBadgeClass(impact) {
  const v = (impact || 'MEDIUM').toLowerCase();
  if (v === 'high') return 'red';
  if (v === 'medium') return 'yellow';
  return 'green';
}

const L = {
  riskData: { risks: [], issues: [] },
  riskToken: 0,
  lastScope: null,
  shareLink: null,
  shareBusy: false,
  shareCopied: false
};

function fetchRisks(scopedProjects) {
  const ids = scopedProjects.map((p) => p.id);
  const scope = ids.join('|');
  if (L.lastScope === scope) return;
  L.lastScope = scope;

  const token = ++L.riskToken;
  Promise.all([
    Promise.all(ids.map((id) => api.getRisks(id).catch(() => []))),
    Promise.all(ids.map((id) => api.getIssues(id).catch(() => [])))
  ]).then(([riskSets, issueSets]) => {
    if (token !== L.riskToken) return;
    L.riskData = { risks: riskSets.flat(), issues: issueSets.flat() };
    const main = document.getElementById('main-content');
    if (main && getState().currentView === 'management') renderManagementView(main);
  }).catch(() => {
    if (token !== L.riskToken) return;
    L.riskData = { risks: [], issues: [] };
    const main = document.getElementById('main-content');
    if (main && getState().currentView === 'management') renderManagementView(main);
  });
}

export function renderManagementView(container) {
  const s = getState();
  const derived = getDerived();
  const canEditActivities = derived.canEditActivities;
  const canManageDecisions = derived.canManageDecisions;

  const projects = s.projectsData.projects;
  const workItems = s.projectsData.flatWorkItems;
  const projById = {};
  projects.forEach((p) => { projById[p.id] = p; });

  const scopedProjects = s.selectedProjectId
    ? projects.filter((p) => p.id === s.selectedProjectId)
    : projects;

  fetchRisks(scopedProjects);

  const statusCounts = STATUS_ORDER.map((status) => ({
    status,
    count: scopedProjects.filter((p) => p.status === status).length
  }));
  const maxStatusCount = Math.max(1, ...statusCounts.map((st) => st.count));

  // Kommande milstolpar — nästa 90 dagar
  const upcomingMilestones = (() => {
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

    return [...milestones, ...projectEnds].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
  })();

  const openRisks = L.riskData.risks
    .filter((r) => r.status === 'OPEN')
    .sort((a, b) => {
      const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      return (order[a.impact] ?? 3) - (order[b.impact] ?? 3);
    })
    .slice(0, 5);

  const openIssues = L.riskData.issues
    .filter((i) => i.status === 'OPEN')
    .sort((a, b) => {
      const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      return (order[a.severity] ?? 3) - (order[b.severity] ?? 3);
    })
    .slice(0, 5);

  // Viktiga beroenden — länkar mellan aktiviteter (mellan team först)
  const criticalDependencies = (() => {
    const itemById = {};
    workItems.forEach((w) => { itemById[w.id] = w; });
    const scopeIds = new Set(scopedProjects.map((p) => p.id));

    return s.projectsData.dependencies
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
  })();

  const teamSituation = (() => {
    if (!s.capacityData?.teamAggregates) return [];
    return Object.values(s.capacityData.teamAggregates)
      .map((tm) => {
        const months = Object.values(tm.monthlyData || {});
        const capacity = months.reduce((sum, m) => sum + (Number(m.capacity) || 0), 0);
        const demand = months.reduce((sum, m) => sum + (Number(m.demand) || 0), 0);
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
  })();

  const strainedCount = teamSituation.filter((t) => t.utilizationPct > 100).length;
  const availableCount = teamSituation.filter((t) => t.utilizationPct < 90).length;

  const scopedDecisions = s.selectedProjectId ? s.decisions.filter((d) => d.project_id === s.selectedProjectId) : s.decisions;

  const scopeLabel = s.selectedProjectId
    ? `Projekt: ${projById[s.selectedProjectId]?.name || ''}`
    : `Hela portföljen · ${CURRENT_YEAR}`;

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
    if (!s.selectedProjectId || L.shareBusy) return;
    L.shareBusy = true;
    setShareButtonLabel(container);
    try {
      const res = await api.createShare(s.selectedProjectId);
      L.shareLink = `${window.location.origin}${res.url}`;
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      L.shareBusy = false;
      renderCurrentOrLive(container);
    }
  };

  const copyShareLink = async () => {
    if (!L.shareLink) return;
    try {
      await navigator.clipboard.writeText(L.shareLink);
      L.shareCopied = true;
      patchShareCopyButton(container, true);
      setTimeout(() => { L.shareCopied = false; patchShareCopyButton(container, false); }, 2000);
    } catch {
      addToast('Kunde inte kopiera länken.', 'error');
    }
  };

  // ----- HTML build -----
  container.innerHTML = `
    <div class="management-view">
      <div class="management-header">
        <div>
          <h2 class="management-title">Management</h2>
          <span class="management-subtitle">
            Status, milstolpar, risker, beroenden och resursläge — ${esc(scopeLabel)}
          </span>
        </div>
        <div class="mgmt-header-actions">
          <label class="mgmt-currency-picker" title="Valuta för alla belopp i appen (sparas per användare)">
            <i class="fa-solid fa-coins"></i>
            <select id="mgmt-currency" aria-label="Valuta">
              ${CURRENCY_CODES.map((c) => `<option value="${esc(c)}" ${currency() === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </label>
          ${canEditActivities && s.selectedProjectId ? `
            <button type="button" class="btn btn-secondary" id="mgmt-share" ${L.shareBusy ? 'disabled' : ''}>
              <i class="fa-solid ${L.shareBusy ? 'fa-spinner fa-spin' : 'fa-link'}"></i>
              <span>${L.shareBusy ? 'Skapar länk…' : 'Dela projekt'}</span>
            </button>` : ''}
          ${canManageDecisions ? `
            <button type="button" class="btn btn-secondary" id="mgmt-log-decision">
              <i class="fa-solid fa-file-signature"></i>
              <span>Logga beslut</span>
            </button>` : ''}
          <button type="button" class="btn btn-primary" id="mgmt-presentation">
            <i class="fa-solid fa-display"></i>
            <span>Starta presentation</span>
          </button>
        </div>
      </div>

      <div class="mgmt-grid">
        <div class="mgmt-card">
          <div class="mgmt-card-header">
            <i class="fa-solid fa-gauge-high mgmt-card-icon"></i>
            <span>Status</span>
            <span class="mgmt-card-count">${scopedProjects.length} projekt</span>
          </div>
          <div class="mgmt-card-body">
            ${statusCounts.map(({ status, count }) => `
              <div class="status-row">
                <span class="badge badge-${esc(status.toLowerCase())}">${esc(STATUS_LABELS[status])}</span>
                <div class="status-bar">
                  <div class="status-bar-fill status-bar-fill-${esc(status.toLowerCase())}" data-bar-width="${(count / maxStatusCount) * 100}"></div>
                </div>
                <span class="status-row-count">${count}</span>
              </div>`).join('')}
          </div>
        </div>

        <div class="mgmt-card">
          <div class="mgmt-card-header">
            <i class="fa-solid fa-flag mgmt-card-icon"></i>
            <span>Nästa milstolpar</span>
            <span class="mgmt-card-count">nästa 90 dagar</span>
          </div>
          <div class="mgmt-card-body">
            ${upcomingMilestones.length === 0 ? `
              <div class="mgmt-empty">Inga milstolpar eller projektdeadlines de närmaste 90 dagarna.</div>
            ` : upcomingMilestones.map((m, idx) => `
              <div class="briefing-row">
                <span class="briefing-row-date">${esc(formatShortDate(m.date))}</span>
                <div class="briefing-row-main">
                  <span class="briefing-row-name">${esc(m.name)}</span>
                  ${m.projectCode ? `<span class="badge badge-domain">${esc(m.projectCode)}</span>` : ''}
                </div>
                ${m.kind === 'project-end' ? '<i class="fa-solid fa-building-flag mgmt-row-kind" title="Projektets slutdatum"></i>' : ''}
              </div>`).join('')}
          </div>
        </div>

        <div class="mgmt-card">
          <div class="mgmt-card-header">
            <i class="fa-solid fa-triangle-exclamation mgmt-card-icon risk"></i>
            <span>Topp risker &amp; problem</span>
            <span class="mgmt-card-count">${openRisks.length} risker · ${openIssues.length} problem</span>
          </div>
          <div class="mgmt-card-body">
            ${openRisks.length === 0 && openIssues.length === 0 ? `
              <div class="mgmt-empty">Inga öppna risker eller problem.</div>
            ` : `
              ${openRisks.map((r) => `
                <div class="briefing-row">
                  <span class="badge badge-${esc(riskBadgeClass(r.impact))}">Risk</span>
                  <div class="briefing-row-main">
                    <span class="briefing-row-name" title="${esc(r.title)}">${esc(r.title)}</span>
                    <span class="briefing-row-sub">${esc(projById[r.project_id]?.code || '—')} · påverkan ${esc(LEVEL_LABELS[r.impact] || '—')}</span>
                  </div>
                </div>`).join('')}
              ${openIssues.map((i) => `
                <div class="briefing-row">
                  <span class="badge badge-${esc(riskBadgeClass(i.severity))}">Problem</span>
                  <div class="briefing-row-main">
                    <span class="briefing-row-name" title="${esc(i.title)}">${esc(i.title)}</span>
                    <span class="briefing-row-sub">${esc(projById[i.project_id]?.code || '—')} · allvarlighet ${esc(LEVEL_LABELS[i.severity] || '—')}</span>
                  </div>
                </div>`).join('')}
            `}
          </div>
        </div>

        <div class="mgmt-card">
          <div class="mgmt-card-header">
            <i class="fa-solid fa-arrows-turn-right mgmt-card-icon"></i>
            <span>Topp beroenden</span>
            <span class="mgmt-card-count">${criticalDependencies.length} länkar</span>
          </div>
          <div class="mgmt-card-body">
            ${criticalDependencies.length === 0 ? `
              <div class="mgmt-empty">Inga beroenden registrerade.</div>
            ` : criticalDependencies.map((d) => `
              <div class="dep-row">
                <div class="dep-row-main">
                  <span class="briefing-row-name" title="${esc(`${d.predName} → ${d.succName}`)}">
                    ${esc(d.predName)} <i class="fa-solid fa-arrow-right-long dep-arrow"></i> ${esc(d.succName)}
                  </span>
                  <span class="briefing-row-sub">${esc(d.predTeam || 'Ej tilldelat')} → ${esc(d.succTeam || 'Ej tilldelat')}</span>
                </div>
                <span class="dep-squad-tag ${d.crossTeam ? 'cross' : 'same'}">${d.crossTeam ? 'Mellan team' : 'Inom team'}</span>
                <span class="dep-type-tag" title="Beroendetyp: ${esc(d.type)}">${esc(depTypeLabel(d.type))}</span>
              </div>`).join('')}
          </div>
        </div>
      </div>

      <div class="mgmt-card full">
        <div class="mgmt-card-header">
          <i class="fa-solid fa-users-gear mgmt-card-icon"></i>
          <span>Resursläge</span>
          <span class="mgmt-card-count">${strainedCount} överbokade · ${availableCount} med ledig kapacitet</span>
        </div>
        <div class="mgmt-card-body mgmt-card-body-table">
          <table class="squad-table">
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
              ${teamSituation.map((t) => {
                const cls = utilizationClass(t.utilizationPct);
                return `
                  <tr>
                    <td>
                      <div class="squad-cell">
                        <span class="badge badge-team">${esc(t.code)}</span>
                        <span>${esc(t.name)}</span>
                      </div>
                    </td>
                    <td class="squad-num">${t.capacity.toLocaleString()} h</td>
                    <td class="squad-num">${t.demand.toLocaleString()} h</td>
                    <td class="squad-num">${t.utilizationPct}%</td>
                    <td><span class="util-chip ${cls}">${cls === 'overbooked' ? 'Överbokad' : cls === 'high' ? 'Hög belastning' : 'Ledig kapacitet'}</span></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mgmt-card full">
        <div class="mgmt-card-header">
          <i class="fa-solid fa-scroll mgmt-card-icon"></i>
          <span>Beslutslogg</span>
          <span class="mgmt-card-count">${scopedDecisions.length} beslut</span>
        </div>
        <div class="mgmt-card-body mgmt-card-body-table">
          <table class="decision-table">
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
              ${scopedDecisions.length === 0 ? `
                <tr><td colspan="6" class="mgmt-empty">Inga beslut har loggats ännu.</td></tr>
              ` : scopedDecisions.map((d) => `
                <tr>
                  <td class="decision-date">${esc(formatShortDate(d.date))}</td>
                  <td>
                    <div class="decision-main">${esc(d.title)}</div>
                    ${d.decision_summary ? `<div class="decision-summary" title="${esc(d.decision_summary)}">${esc(d.decision_summary)}</div>` : ''}
                  </td>
                  <td>
                    <div class="squad-cell">
                      ${d.project_code ? `<span class="badge badge-domain">${esc(d.project_code)}</span>` : ''}
                      <span>${esc(d.project_name || '—')}</span>
                    </div>
                  </td>
                  <td>
                    <div class="squad-cell">
                      <span class="avatar">${esc(d.person_avatar || '—')}</span>
                      <span>${esc(d.person_name || 'Ej tilldelad')}</span>
                    </div>
                  </td>
                  <td>
                    <span class="impact-chip impact-${esc((d.impact_status || 'NEUTRAL').toLowerCase())}">
                      ${esc((d.impact_status || 'NEUTRAL') === 'POSITIVE' ? 'Positiv' : (d.impact_status || 'NEUTRAL') === 'NEGATIVE' ? 'Negativ' : 'Neutral')}
                    </span>
                  </td>
                  <td>
                    ${canManageDecisions ? `<div class="table-actions">
                      <button type="button" class="btn-icon" title="Redigera beslut" data-decision-edit="${esc(d.id)}">
                        <i class="fa-solid fa-pen"></i>
                      </button>
                      <button type="button" class="btn-icon" title="Ta bort beslut" data-decision-delete="${esc(d.id)}">
                        <i class="fa-solid fa-trash-can"></i>
                      </button>
                    </div>` : ''}
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${L.shareLink ? `
        <div class="modal-overlay" id="mgmt-share-overlay">
          <div class="modal-card" role="dialog" aria-modal="true" aria-label="Extern delning">
            <div class="modal-header">
              <h3 class="modal-title">
                <i class="fa-solid fa-link"></i>
                Extern delning
              </h3>
              <button type="button" class="btn-icon" id="mgmt-share-close" title="Stäng">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div class="modal-body">
              <p class="mgmt-modal-text">
                Denna länk öppnar en <strong>endast läslig</strong> vy av projektet — mottagaren
                kan se plan, resurser, risker och beslutslogg men ändra inget.
              </p>
              <div class="mgmt-share-row">
                <input type="text" class="mgmt-share-input" id="mgmt-share-input" readonly value="${esc(L.shareLink)}" />
                <button type="button" class="btn btn-primary" id="mgmt-share-copy">
                  <i class="fa-solid ${L.shareCopied ? 'fa-check' : 'fa-copy'}"></i>
                  <span>${L.shareCopied ? 'Kopierad!' : 'Kopiera'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>` : ''}
    </div>`;

  // ----- Wire dynamic pieces -----
  container.querySelectorAll('[data-bar-width]').forEach((el) => {
    el.style.width = `${parseFloat(el.dataset.barWidth)}%`;
  });

  container.querySelector('#mgmt-currency')?.addEventListener('change', (e) => { saveCurrency(e.target.value); });

  container.querySelector('#mgmt-share')?.addEventListener('click', () => {
    handleShare();
  });
  container.querySelector('#mgmt-log-decision')?.addEventListener('click', () => {
    openOverlay((ov, close) => renderDecisionModal(ov, close, null));
  });
  container.querySelector('#mgmt-presentation')?.addEventListener('click', () => setCurrentView('presentation'));

  container.querySelectorAll('[data-decision-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const decision = s.decisions.find((d) => d.id === btn.dataset.decisionEdit);
      if (!decision) return;
      openOverlay((ov, close) => renderDecisionModal(ov, close, decision));
    });
  });
  container.querySelectorAll('[data-decision-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const decision = s.decisions.find((d) => d.id === btn.dataset.decisionDelete);
      if (decision) handleDeleteDecision(decision);
    });
  });

  if (L.shareLink) {
    const overlay = container.querySelector('#mgmt-share-overlay');
    overlay?.addEventListener('pointerdown', (e) => {
      if (e.target === overlay) { L.shareLink = null; renderManagementView(container); }
    });
    container.querySelector('#mgmt-share-close')?.addEventListener('click', () => { L.shareLink = null; renderManagementView(container); });
    container.querySelector('#mgmt-share-copy')?.addEventListener('click', () => copyShareLink());
    container.querySelector('#mgmt-share-input')?.addEventListener('focus', (e) => e.target.select());
  }
}

// Re-render the current main element (live) — used after async work finishes.
function renderCurrentOrLive(container) {
  const main = document.getElementById('main-content') || container;
  if (main?.querySelector('.management-view') && getState().currentView === 'management') renderManagementView(main);
}

function setShareButtonLabel(container) {
  const btn = container.querySelector('#mgmt-share');
  if (!btn) return;
  btn.disabled = L.shareBusy;
  btn.innerHTML = `<i class="fa-solid ${L.shareBusy ? 'fa-spinner fa-spin' : 'fa-link'}"></i><span>${L.shareBusy ? 'Skapar länk…' : 'Dela projekt'}</span>`;
}

function patchShareCopyButton(container, copied) {
  const live = document.getElementById('main-content') || container;
  const btn = live.querySelector('#mgmt-share-copy');
  if (!btn) return;
  btn.innerHTML = `<i class="fa-solid ${copied ? 'fa-check' : 'fa-copy'}"></i><span>${copied ? 'Kopierad!' : 'Kopiera'}</span>`;
}
