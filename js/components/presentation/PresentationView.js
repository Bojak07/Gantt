// Ports src/components/presentation/PresentationView.jsx.
// Full-screen read-only portfolio/project presentation. Arrow keys switch sections.
import { depTypeLabel } from '../../utils/formatters.js';
import { api } from '../../services/api.js';
import {
  MONTH_NAMES, QUARTERS, calculateBarCoordinates, formatShortDate,
  describeNextMilestone, CURRENT_YEAR
} from '../../utils/dateUtils.js';
import { getState, getDerived, setSelectedProjectId, formatMoney, formatMoneyCompact } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

const SECTIONS = [
  { id: 'oversikt', label: 'Översikt', icon: 'fa-circle-info' },
  { id: 'plan', label: 'Plan', icon: 'fa-chart-gantt' },
  { id: 'resurser', label: 'Resurser', icon: 'fa-users-gear' },
  { id: 'risker', label: 'Risker & Beroenden', icon: 'fa-triangle-exclamation' }
];

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };
const LEVEL_LABELS = { HIGH: 'Hög', MEDIUM: 'Medel', LOW: 'Låg' };

function statusBadge(status) {
  return `<span class="badge badge-${esc((status || 'YELLOW').toLowerCase())}">${esc(STATUS_LABELS[status] || status || 'Okänd')}</span>`;
}

function riskBadgeClass(impact) {
  const v = (impact || 'MEDIUM').toLowerCase();
  if (v === 'high') return 'red';
  if (v === 'medium') return 'yellow';
  return 'green';
}

const L = {
  sectionIdx: 0,
  showTasks: true,
  riskData: { risks: [], issues: [] },
  riskToken: 0,
  lastScope: null
};

let bound = false;

function bindGlobalOnce() {
  if (bound) return;
  bound = true;

  document.addEventListener('keydown', (event) => {
    if (getState().currentView !== 'presentation') return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (event.key === 'ArrowRight') L.sectionIdx = Math.min(SECTIONS.length - 1, L.sectionIdx + 1);
    else L.sectionIdx = Math.max(0, L.sectionIdx - 1);
    reRenderLive();
  });

  document.addEventListener('fullscreenchange', () => {
    if (getState().currentView === 'presentation') reRenderLive();
  });
}

function reRenderLive() {
  const main = document.getElementById('main-content');
  if (main && getState().currentView === 'presentation') renderPresentationView(main);
}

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
    reRenderLive();
  }).catch(() => {
    if (token !== L.riskToken) return;
    L.riskData = { risks: [], issues: [] };
    reRenderLive();
  });
}

export function renderPresentationView(container) {
  bindGlobalOnce();

  const s = getState();
  const derived = getDerived();
  const canSeeFinanceSummary = derived.canSeeFinanceSummary;

  const scopedProjects = s.selectedProjectId
    ? s.projectsData.projects.filter((p) => p.id === s.selectedProjectId)
    : s.projectsData.projects;
  const scopeTitle = s.selectedProjectId
    ? (scopedProjects[0]?.name || 'Projekt')
    : 'Strategisk portfölj';

  fetchRisks(scopedProjects);

  const fullscreen = Boolean(document.fullscreenElement);

  // --- Beräkningar för Översikt ---
  const totalBudget = scopedProjects.reduce((sum, p) => sum + (Number(p.totalBudget) || Number(p.budget) || 0), 0);
  const avgProgress = scopedProjects.length > 0
    ? Math.round(scopedProjects.reduce((sum, p) => sum + (p.progress ?? p.computedProgress ?? 0), 0) / scopedProjects.length)
    : 0;
  const statusCounts = { GREEN: 0, YELLOW: 0, RED: 0 };
  scopedProjects.forEach((p) => { if (statusCounts[p.status] !== undefined) statusCounts[p.status] += 1; });

  // --- Resurser: teamsummering ---
  const teamSummary = !s.capacityData?.teamAggregates ? [] : Object.values(s.capacityData.teamAggregates)
    .map((tm) => {
      const months = Object.values(tm.monthlyData || {});
      const capacity = months.reduce((sum, m) => sum + (Number(m.capacity) || 0), 0);
      const demand = months.reduce((sum, m) => sum + (Number(m.demand) || 0), 0);
      const utilizationPct = capacity > 0 ? Math.round((demand / capacity) * 100) : 0;
      return { id: tm.id, name: tm.name, code: tm.code, capacity, demand: Math.round(demand), utilizationPct };
    })
    .sort((a, b) => b.utilizationPct - a.utilizationPct);

  const utilChip = (pct) => (pct > 100 ? 'Överbokad' : pct >= 90 ? 'Hög belastning' : 'Ledig kapacitet');
  const utilCls = (pct) => (pct > 100 ? 'overbooked' : pct >= 90 ? 'high' : 'optimal');

  // --- Risker & beroenden ---
  const openRisks = L.riskData.risks.filter((r) => r.status === 'OPEN');
  const openIssues = L.riskData.issues.filter((i) => i.status === 'OPEN');
  const workItems = s.projectsData.flatWorkItems;
  const itemById = {};
  workItems.forEach((w) => { itemById[w.id] = w; });
  const scopeIds = new Set(scopedProjects.map((p) => p.id));
  const dependencies = s.projectsData.dependencies
    .map((dep) => {
      const pred = itemById[dep.predecessor_id];
      const succ = itemById[dep.successor_id];
      if (!pred || !succ || !scopeIds.has(succ.project_id)) return null;
      return { id: dep.id, predName: pred.name, succName: succ.name, type: dep.type };
    })
    .filter(Boolean);

  const section = SECTIONS[L.sectionIdx];

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) container.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  };

  container.innerHTML = `
    <div class="presentation-view-container ${fullscreen ? 'is-fullscreen' : ''}">
      <div class="presentation-controls no-print">
        <div class="presentation-section-tabs">
          ${SECTIONS.map((sec, i) => `
            <button type="button" class="presentation-tab ${i === L.sectionIdx ? 'active' : ''}" data-pres-tab="${i}">
              <i class="fa-solid ${esc(sec.icon)}"></i>
              <span>${esc(sec.label)}</span>
            </button>`).join('')}
        </div>
        <div class="presentation-control-actions">
          ${s.selectedProjectId ? `
            <button type="button" class="btn btn-secondary" id="pres-show-portfolio" title="Visa alla projekt i portföljen">
              <i class="fa-solid fa-border-all"></i>
              <span>Visa hela portföljen</span>
            </button>` : `
            <span class="presentation-scope-label" title="Presentationen visar alla projekt i portföljen">
              <i class="fa-solid fa-border-all"></i>
              Hela portföljen
            </span>`}
          <button type="button" class="btn btn-secondary" id="pres-prev" ${L.sectionIdx === 0 ? 'disabled' : ''} title="Föregående sektion (←)">
            <i class="fa-solid fa-arrow-left"></i>
          </button>
          <span class="presentation-section-counter">${L.sectionIdx + 1} / ${SECTIONS.length}</span>
          <button type="button" class="btn btn-secondary" id="pres-next" ${L.sectionIdx === SECTIONS.length - 1 ? 'disabled' : ''} title="Nästa sektion (→)">
            <i class="fa-solid fa-arrow-right"></i>
          </button>
          <button type="button" class="btn btn-secondary" id="pres-fullscreen" title="Helskärm">
            <i class="fa-solid ${fullscreen ? 'fa-compress' : 'fa-expand'}"></i>
            <span>${fullscreen ? 'Lämnar helskärm' : 'Helskärm'}</span>
          </button>
          <button type="button" class="btn btn-primary" id="pres-print" title="Spara som PDF via skrivdialogen">
            <i class="fa-solid fa-file-pdf"></i>
            <span>Exportera PDF</span>
          </button>
        </div>
      </div>

      ${section.id === 'oversikt' ? oversiktHtml(scopedProjects, scopeTitle, canSeeFinanceSummary, totalBudget, avgProgress, statusCounts) : ''}

      ${section.id === 'plan' ? planHtml(scopedProjects) : ''}

      ${section.id === 'resurser' ? resurserHtml(teamSummary, utilChip, utilCls) : ''}

      ${section.id === 'risker' ? riskerHtml(openRisks, openIssues, dependencies) : ''}
    </div>`;

  // ----- Wire -----
  container.querySelectorAll('[data-pres-tab]').forEach((btn) => {
    btn.addEventListener('click', () => { L.sectionIdx = Number(btn.dataset.presTab); renderPresentationView(container); });
  });
  container.querySelector('#pres-show-portfolio')?.addEventListener('click', () => setSelectedProjectId(null));
  container.querySelector('#pres-prev')?.addEventListener('click', () => { L.sectionIdx = Math.max(0, L.sectionIdx - 1); renderPresentationView(container); });
  container.querySelector('#pres-next')?.addEventListener('click', () => { L.sectionIdx = Math.min(SECTIONS.length - 1, L.sectionIdx + 1); renderPresentationView(container); });
  container.querySelector('#pres-fullscreen')?.addEventListener('click', toggleFullscreen);
  container.querySelector('#pres-print')?.addEventListener('click', () => window.print());
  container.querySelector('#pres-toggle-tasks')?.addEventListener('click', () => { L.showTasks = !L.showTasks; renderPresentationView(container); });

  // Apply dynamic bar geometry via element.style
  container.querySelectorAll('[data-bar-left]').forEach((el) => {
    const left = parseFloat(el.dataset.barLeft);
    const width = el.dataset.barWidth != null && el.dataset.barWidth !== '' ? parseFloat(el.dataset.barWidth) : null;
    if (el.classList.contains('pres-milestone-diamond')) {
      el.style.left = `calc(${left}% - 6px)`;
    } else {
      el.style.left = `${left}%`;
      if (width != null) el.style.width = `${width}%`;
    }
  });
}

// -----------------------------------------------------------------------------------
// Section templates
// -----------------------------------------------------------------------------------
function oversiktHtml(scopedProjects, scopeTitle, canSeeFinanceSummary, totalBudget, avgProgress, statusCounts) {
  return `
    <div class="presentation-section">
      <div class="presentation-banner">
        <div>
          ${scopedProjects[0] && getState().selectedProjectId ? `
            <span class="badge badge-domain pres-banner-badge">${esc(scopeTitle)}</span>
            <h2 class="presentation-banner-title">${esc(scopeTitle)} — ${CURRENT_YEAR}</h2>` : ''}
          <p class="presentation-banner-sub">
            ${getState().selectedProjectId
              ? esc(scopedProjects[0]?.description || 'Ingen beskrivning')
              : `${scopedProjects.length} projekt · ${getState().hierarchyData.people.length} resurser · ${getState().hierarchyData.teams.length} team`}
          </p>
        </div>
        <div class="presentation-kpi-row">
          ${canSeeFinanceSummary ? `
            <div class="presentation-kpi-item">
              <span class="presentation-kpi-num">${esc(formatMoneyCompact(totalBudget))}</span>
              <span class="presentation-kpi-label">Total budget</span>
            </div>` : ''}
          <div class="presentation-kpi-item">
            <span class="presentation-kpi-num">${avgProgress}%</span>
            <span class="presentation-kpi-label">Klart i snitt</span>
          </div>
          <div class="presentation-kpi-item">
            <span class="presentation-kpi-num presentation-kpi-num-green">${statusCounts.GREEN}</span>
            <span class="presentation-kpi-label">Gröna</span>
          </div>
          <div class="presentation-kpi-item">
            <span class="presentation-kpi-num presentation-kpi-num-yellow">${statusCounts.YELLOW}</span>
            <span class="presentation-kpi-label">Gula</span>
          </div>
          <div class="presentation-kpi-item">
            <span class="presentation-kpi-num presentation-kpi-num-red">${statusCounts.RED}</span>
            <span class="presentation-kpi-label">Röda</span>
          </div>
        </div>
      </div>

      ${getState().selectedProjectId && scopedProjects[0] ? `
        <div class="presentation-fact-grid">
          <div class="presentation-fact">
            <span class="presentation-fact-label">Status</span>
            <span class="presentation-fact-value">${statusBadge(scopedProjects[0].status)}</span>
          </div>
          <div class="presentation-fact">
            <span class="presentation-fact-label">Aktuell fas</span>
            <span class="presentation-fact-value">${esc(scopedProjects[0].phase || '–')}</span>
          </div>
          <div class="presentation-fact">
            <span class="presentation-fact-label">Nästa milstolpe</span>
            <span class="presentation-fact-value">${scopedProjects[0].nextMilestone && describeNextMilestone(scopedProjects[0].nextMilestone, '')
              ? esc(describeNextMilestone(scopedProjects[0].nextMilestone))
              : 'Inga kommande milstolpar'}</span>
          </div>
          <div class="presentation-fact">
            <span class="presentation-fact-label">Ansvarig</span>
            <span class="presentation-fact-value">${esc(scopedProjects[0].owner_name || 'Ej tilldelad')}</span>
          </div>
          <div class="presentation-fact">
            <span class="presentation-fact-label">Tidsperiod</span>
            <span class="presentation-fact-value">${esc(formatShortDate(scopedProjects[0].start_date))} – ${esc(formatShortDate(scopedProjects[0].end_date))}</span>
          </div>
        </div>` : ''}

      <div class="matrix-container pres-pad">
        <h3 class="presentation-section-title">Projekt i urvalet</h3>
        <table class="presentation-table">
          <thead>
            <tr>
              <th>Projekt</th>
              <th>Status</th>
              <th>Fas</th>
              <th>Klart</th>
              ${canSeeFinanceSummary ? '<th>Budget</th>' : ''}
              <th>Nästa milstolpe</th>
            </tr>
          </thead>
          <tbody>
            ${scopedProjects.map((p) => `
              <tr>
                <td><span class="badge badge-domain">${esc(p.code)}</span> ${esc(p.name)}</td>
                <td>${statusBadge(p.status)}</td>
                <td>${esc(p.phase || '–')}</td>
                <td>${esc(String(p.progress ?? p.computedProgress ?? 0))}%</td>
                ${canSeeFinanceSummary ? `<td>${esc(formatMoney(Number(p.totalBudget) || Number(p.budget) || 0))}</td>` : ''}
                <td>${esc(describeNextMilestone(p.nextMilestone, '–'))}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function planHtml(scopedProjects) {
  return `
    <div class="presentation-section">
      <div class="presentation-section-head">
        <h3 class="presentation-section-title">Årsplan ${CURRENT_YEAR} — faser och aktiviteter</h3>
        <button type="button" class="btn btn-secondary no-print" id="pres-toggle-tasks">
          <i class="fa-solid ${L.showTasks ? 'fa-eye-slash' : 'fa-list-check'}"></i>
          <span>${L.showTasks ? 'Dölj aktiviteter' : 'Visa aktiviteter'}</span>
        </button>
      </div>
      <div class="matrix-container pres-pad">
        <div class="pres-plan-table">
          <div class="pres-plan-table-head-row">
            <div class="pres-plan-label-col pres-plan-head-label">Projekt / Fas / Aktivitet</div>
            <div class="pres-plan-quarters">
              ${QUARTERS.map((q) => `<div class="pres-plan-quarter">${esc(q.name)}</div>`).join('')}
            </div>
          </div>
          <div class="pres-plan-month-row">
            <div class="pres-plan-label-col"></div>
            <div class="pres-plan-months">
              ${MONTH_NAMES.map((m) => `<div class="pres-plan-month">${esc(m)}</div>`).join('')}
            </div>
          </div>
          ${scopedProjects.map((proj) => planProjectHtml(proj)).join('')}
        </div>
      </div>
    </div>`;
}

function planProjectHtml(proj) {
  const projCoords = calculateBarCoordinates(proj.computedStartDate || proj.start_date, proj.computedEndDate || proj.end_date);
  return `
    <div class="pres-plan-project-block">
      <div class="pres-plan-project-row">
        <div class="pres-plan-label-col pres-plan-project-label">
          <span class="badge badge-domain">${esc(proj.code)}</span>
          <span class="pres-plan-project-name">${esc(proj.name)}</span>
          <span class="pres-status-right">${statusBadge(proj.status)}</span>
        </div>
        <div class="pres-plan-track">
          <div class="pres-plan-project-bar" data-bar-left="${projCoords.leftPct}" data-bar-width="${projCoords.widthPct}">
            <span>${esc(String(proj.progress ?? proj.computedProgress ?? 0))}%</span>
          </div>
        </div>
      </div>
      ${(proj.phases || []).map((ph) => planPhaseHtml(ph)).join('')}
    </div>`;
}

function planPhaseHtml(ph) {
  const phCoords = calculateBarCoordinates(ph.computedStartDate || ph.start_date, ph.computedEndDate || ph.end_date);
  return `
    <div class="pres-plan-phase-row">
      <div class="pres-plan-label-col pres-plan-phase-label">
        <i class="fa-solid fa-diagram-next pres-plan-phase-icon"></i>
        <span class="pres-plan-phase-name">${esc(ph.name)}</span>
        <span class="pres-status-right">${statusBadge(ph.status)}</span>
      </div>
      <div class="pres-plan-track">
        <div class="pres-plan-phase-bar" data-bar-left="${phCoords.leftPct}" data-bar-width="${phCoords.widthPct}"></div>
      </div>
    </div>
    ${L.showTasks ? (ph.workItems || []).map((item) => planItemHtml(item)).join('') : ''}`;
}

function planItemHtml(item) {
  const itemCoords = calculateBarCoordinates(item.start_date, item.end_date);
  return `
    <div class="pres-plan-item-row">
      <div class="pres-plan-label-col pres-plan-item-label">
        <i class="fa-solid ${item.is_milestone ? 'fa-diamond' : 'fa-check'} pres-plan-item-icon"></i>
        <span class="pres-plan-item-name">${esc(item.name)}</span>
        <span class="pres-status-right">${statusBadge(item.status)}</span>
      </div>
      <div class="pres-plan-track">
        ${item.is_milestone ? `
          <div class="pres-milestone-diamond" data-bar-left="${itemCoords.leftPct}" title="Milstolpe: ${esc(item.name)} (${esc(formatShortDate(item.start_date))})"></div>
        ` : `
          <div class="pres-task-bar gantt-bar-item gantt-bar-${esc((item.status || 'YELLOW').toLowerCase())}" data-bar-left="${itemCoords.leftPct}" data-bar-width="${itemCoords.widthPct}" title="${esc(`${item.name} (${item.progress}%)`)}"></div>
        `}
      </div>
    </div>`;
}

function resurserHtml(teamSummary, utilChip, utilCls) {
  return `
    <div class="presentation-section">
      <div class="presentation-section-head">
        <h3 class="presentation-section-title">Resursläge per team — ${CURRENT_YEAR}</h3>
        <span class="presentation-section-note">Hierarki: Domain → Tribe → Team → Resurs</span>
      </div>
      <div class="matrix-container pres-pad">
        <table class="presentation-table">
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
            ${teamSummary.map((t) => `
              <tr>
                <td><span class="badge badge-team">${esc(t.code)}</span> ${esc(t.name)}</td>
                <td>${t.capacity.toLocaleString('sv-SE')} h</td>
                <td>${t.demand.toLocaleString('sv-SE')} h</td>
                <td>${t.utilizationPct}%</td>
                <td><span class="util-chip ${utilCls(t.utilizationPct)}">${esc(utilChip(t.utilizationPct))}</span></td>
              </tr>`).join('')}
            ${teamSummary.length === 0 ? `<tr><td colspan="5" class="mgmt-empty">Inga team registrerade.</td></tr>` : ''}
          </tbody>
        </table>
      </div>
    </div>`;
}

function riskerHtml(openRisks, openIssues, dependencies) {
  return `
    <div class="presentation-section">
      <div class="presentation-section-head">
        <h3 class="presentation-section-title">Öppna risker, problem och beroenden</h3>
      </div>
      <div class="presentation-two-col">
        <div class="matrix-container pres-pad">
          <h3 class="presentation-subtitle">Risker (${openRisks.length})</h3>
          <ul class="presentation-list">
            ${openRisks.map((r) => `
              <li>
                <span class="badge badge-${esc(riskBadgeClass(r.impact))}">${esc(LEVEL_LABELS[r.impact] || 'Medel')}</span>
                ${esc(r.title)}
                ${r.owner_name ? `<span class="presentation-muted"> — ${esc(r.owner_name)}</span>` : ''}
              </li>`).join('')}
            ${openRisks.length === 0 ? '<li class="presentation-muted">Inga öppna risker.</li>' : ''}
          </ul>
          <h3 class="presentation-subtitle pres-margin-top">Problem (${openIssues.length})</h3>
          <ul class="presentation-list">
            ${openIssues.map((i) => `
              <li>
                <span class="badge badge-${esc(riskBadgeClass(i.severity))}">${esc(LEVEL_LABELS[i.severity] || 'Medel')}</span>
                ${esc(i.title)}
              </li>`).join('')}
            ${openIssues.length === 0 ? '<li class="presentation-muted">Inga öppna problem.</li>' : ''}
          </ul>
        </div>
        <div class="matrix-container pres-pad">
          <h3 class="presentation-subtitle">Beroenden (${dependencies.length})</h3>
          <ul class="presentation-list">
            ${dependencies.map((d) => `
              <li>
                ${esc(d.predName)} <i class="fa-solid fa-arrow-right-long pres-arrow"></i> ${esc(d.succName)}
                <span class="presentation-muted"> (${esc(depTypeLabel(d.type))})</span>
              </li>`).join('')}
            ${dependencies.length === 0 ? '<li class="presentation-muted">Inga beroenden registrerade.</li>' : ''}
          </ul>
        </div>
      </div>
    </div>`;
}
