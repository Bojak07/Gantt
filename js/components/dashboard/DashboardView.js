// Ports src/components/dashboard/DashboardView.jsx.
import { getState, setCurrentView, setSelectedProjectId, formatMoney } from '../../state/store.js';
import { ROLE_NAMES } from '../../utils/roles.js';
import { VIEW_ITEMS } from '../../utils/navigation.js';
import { esc } from '../../utils/dom.js';

const ROLE_INTROS = {
  ADMIN: {
    title: 'Här hanterar du konton, roller och arbetsytans åtkomst.',
    description: 'Projektdata visas bara när den har tilldelats enligt användarens behörighet.',
    focus: 'Ge varje person minsta behörighet som behövs och tilldela endast relevanta projekt.'
  },
  VD: {
    title: 'Här får du överblick över hela verksamheten.',
    description: 'Följ portföljens status och ekonomiska sammanfattning, resurser och viktiga beslut.',
    focus: 'Håll koll på projekt som behöver uppmärksamhet och följ upp portföljens utveckling.'
  },
  SALJCHEF: {
    title: 'Här ser du de projekt som du eller ditt säljteam har tilldelats.',
    description: 'Följ projektöversikten. Sälj-pipeline och affärsöverlämning planeras som en separat funktion.',
    focus: 'Håll säljansvar och projektåtkomst avgränsade till rätt team.'
  },
  SALJARE: {
    title: 'Här ser du de projekt som har tilldelats dig.',
    description: 'Följ projektstatus och milstolpar utan åtkomst till interna ekonomidetaljer.',
    focus: 'Använd projektöversikten för att hitta rätt status och nästa viktiga milstolpe.'
  },
  PROJEKTLEDARE: {
    title: 'Här ser du vad som händer i dina projekt.',
    description: 'Följ planen, arbeta med risker och beslut och förbered en projektpresentation.',
    focus: 'Håll aktiviteter, milstolpar och beslut i rörelse genom hela projektet.'
  },
  UTFORARE: {
    title: 'Här ser du de projekt som du har tilldelats.',
    description: 'Få överblick över projektplanen. Utförarspecifik uppgiftsrapportering byggs i en senare etapp.',
    focus: 'Fokusera på din tilldelning och flagga hinder i projektets arbetsflöde.'
  },
  CFO: {
    title: 'Här ser du ekonomiska uppgifter för dina tilldelade projekt.',
    description: 'Ekonomiska detaljer är avskilda från projektplanering och begränsade till din åtkomst.',
    focus: 'Följ budgetar och ekonomiskt utfall för projekt inom ditt ansvarsområde.'
  },
  OPERATIONS_MANAGER: {
    title: 'Här samlar du projekt, planering och resurser.',
    description: 'Följ teamens arbete och öppna verktyg för att planera och prioritera leveransen.',
    focus: 'Fördela arbetet, följ projektens framdrift och fånga upp hinder i tid.'
  },
  PMO: {
    title: 'Här följer du portföljens projekt inom din tilldelning.',
    description: 'Följ leveransstatus, resurser och beslut. Standarder och stage gates byggs vidare senare.',
    focus: 'Synliggör avvikelser och stöd konsekvent projektstyrning.'
  }
};

const STATUS_LABELS = {
  RED: 'Röda projekt',
  YELLOW: 'Gula projekt'
};

export function renderDashboardView(container) {
  const s = getState();
  const role = s.user?.role;
  const roleIntro = ROLE_INTROS[role] || ROLE_INTROS.SALJARE;
  const projects = s.projectsData.projects;
  const people = s.hierarchyData.people;
  const decisions = s.decisions;
  const roleViews = VIEW_ITEMS.filter((item) => item.id !== 'dashboard' && item.roles.includes(role));
  const statusCounts = ['RED', 'YELLOW'].map((status) => {
    const items = projects.filter((project) => project.status === status);
    return { label: STATUS_LABELS[status], value: items.length, status, items };
  });
  const roleMetric = ['VD', 'OPERATIONS_MANAGER', 'PMO'].includes(role)
    ? { label: 'Medarbetare', value: people.length, icon: 'fa-users' }
    : role === 'PROJEKTLEDARE'
      ? { label: 'Beslut i loggen', value: decisions.length, icon: 'fa-scale-balanced' }
      : role === 'CFO'
        ? { label: 'Projektbudget', value: formatMoney(projects.reduce((sum, project) => sum + (Number(project.totalBudget) || 0), 0)), icon: 'fa-wallet' }
        : { label: 'Projekt inom din åtkomst', value: projects.length, icon: 'fa-folder-open' };

  const openView = (viewId) => {
    if (viewId === 'presentation') setSelectedProjectId(null);
    setCurrentView(viewId);
  };

  const projectDetail = `
    <ul class="dashboard-stat-list">
      ${projects.length === 0 ? '<li class="dashboard-stat-empty">Inga projekt</li>' : ''}
      ${projects.map((project) => `
        <li class="dashboard-stat-item">
          <span class="status-dot status-dot-${esc((project.status || 'YELLOW').toLowerCase())}"></span>
          <span class="dashboard-stat-item-name">${esc(project.name)}</span>
        </li>`).join('')}
    </ul>`;

  const statusDetail = (status, items) => `
    <ul class="dashboard-stat-list">
      ${items.length === 0 ? `<li class="dashboard-stat-empty">Inga ${status === 'RED' ? 'röda' : 'gula'} projekt</li>` : ''}
      ${items.map((project) => `
        <li class="dashboard-stat-item">
          <span class="status-dot status-dot-${esc(status.toLowerCase())}"></span>
          <span class="dashboard-stat-item-name">${esc(project.name)}</span>
        </li>`).join('')}
    </ul>`;

  const roleMetricDetail = ['VD', 'OPERATIONS_MANAGER', 'PMO'].includes(role) ? `
    <ul class="dashboard-stat-list dashboard-stat-list-avatars">
      ${people.length === 0 ? '<li class="dashboard-stat-empty">Inga medarbetare</li>' : ''}
      ${people.map((person) => `
        <li title="${esc(`${person.name} — ${person.role}`)}">
          <span class="avatar">${esc(person.avatar_initials || '?')}</span>
        </li>`).join('')}
    </ul>` : role === 'PROJEKTLEDARE' ? `
    <ul class="dashboard-stat-list">
      ${decisions.length === 0 ? '<li class="dashboard-stat-empty">Inga beslut</li>' : ''}
      ${decisions.slice(0, 6).map((decision) => `
        <li class="dashboard-stat-item">
          <span class="dashboard-stat-item-name">${esc(decision.title)}</span>
        </li>`).join('')}
    </ul>` : role === 'CFO' ? `
    <ul class="dashboard-stat-list">
      ${projects.length === 0 ? '<li class="dashboard-stat-empty">Inga projekt</li>' : ''}
      ${projects.map((project) => `
        <li class="dashboard-stat-item dashboard-stat-item-budget">
          <span class="dashboard-stat-item-name">${esc(project.name)}</span>
          <span class="dashboard-stat-item-sub">${esc(formatMoney(project.totalBudget))}</span>
        </li>`).join('')}
    </ul>` : `
    <ul class="dashboard-stat-list">
      ${projects.length === 0 ? '<li class="dashboard-stat-empty">Inga projekt</li>' : ''}
      ${projects.map((project) => `
        <li class="dashboard-stat-item">
          <span class="dashboard-stat-item-name">${esc(project.name)}</span>
        </li>`).join('')}
    </ul>`;

  container.innerHTML = `
    <div class="dashboard-view">
      <div class="dashboard-content">
        <section class="dashboard-hero">
          <div class="dashboard-hero-copy">
            <p class="dashboard-eyebrow">ZupaViz · DIN ARBETSÖVERSIKT</p>
            <h1>Välkommen ${esc(s.user?.username ?? '')}</h1>
            <span class="dashboard-role"><i class="fa-solid fa-id-badge" aria-hidden="true"></i>${esc(ROLE_NAMES[role] || role || '')}</span>
            <p class="dashboard-intro">${esc(roleIntro.title)}</p>
            <p class="dashboard-description">${esc(roleIntro.description)}</p>
          </div>
          <div class="dashboard-hero-side">
            <div class="dashboard-hero-mark" aria-hidden="true">
              <i class="fa-solid fa-layer-group"></i>
            </div>
          </div>
        </section>

        <section class="dashboard-stats" aria-label="Översikt">
          <article class="dashboard-stat" tabindex="0">
            <div class="dashboard-stat-head">
              <span class="dashboard-stat-icon"><i class="fa-solid fa-folder-open" aria-hidden="true"></i></span>
              <div><strong>${projects.length}</strong><span>Projekt</span></div>
            </div>
            <div class="dashboard-stat-detail">
              <div class="dashboard-stat-detail-inner">${projectDetail}</div>
            </div>
          </article>
          ${statusCounts.map((stat) => `
            <article class="dashboard-stat dashboard-stat-${esc(stat.status.toLowerCase())}" tabindex="0">
              <div class="dashboard-stat-head">
                <span class="dashboard-stat-icon"><i class="fa-solid ${stat.status === 'RED' ? 'fa-circle-exclamation' : 'fa-triangle-exclamation'}" aria-hidden="true"></i></span>
                <div><strong>${stat.value}</strong><span>${esc(stat.label)}</span></div>
              </div>
              <div class="dashboard-stat-detail">
                <div class="dashboard-stat-detail-inner">${statusDetail(stat.status, stat.items)}</div>
              </div>
            </article>`).join('')}
          <article class="dashboard-stat" tabindex="0">
            <div class="dashboard-stat-head">
              <span class="dashboard-stat-icon"><i class="fa-solid ${esc(roleMetric.icon)}" aria-hidden="true"></i></span>
              <div><strong>${esc(String(roleMetric.value))}</strong><span>${esc(roleMetric.label)}</span></div>
            </div>
            <div class="dashboard-stat-detail">
              <div class="dashboard-stat-detail-inner">${roleMetricDetail}</div>
            </div>
          </article>
        </section>

        <section class="dashboard-focus">
          <span class="dashboard-focus-icon"><i class="fa-solid fa-compass" aria-hidden="true"></i></span>
          <div>
            <h2>Ditt fokus som ${esc(ROLE_NAMES[role] || 'användare')}</h2>
            <p>${esc(roleIntro.focus)}</p>
          </div>
        </section>

        <section class="dashboard-views">
          <div class="dashboard-section-heading">
            <div>
              <p class="dashboard-eyebrow">DINA VERKTYG</p>
              <h2>Gå till en vy</h2>
            </div>
            <span>${roleViews.length} tillgängliga vyer</span>
          </div>
          <div class="dashboard-view-grid">
            ${roleViews.map((view) => `
              <button class="dashboard-view-card" type="button" data-open-view="${esc(view.id)}">
                <span class="dashboard-view-icon"><i class="fa-solid ${esc(view.icon)}" aria-hidden="true"></i></span>
                <span class="dashboard-view-copy">
                  <strong>${esc(view.label)}</strong>
                  <span>${esc(view.hint)}</span>
                </span>
                <i class="fa-solid fa-arrow-right dashboard-view-arrow" aria-hidden="true"></i>
              </button>`).join('')}
          </div>
        </section>
      </div>
    </div>`;

  container.querySelectorAll('[data-open-view]').forEach((btn) => {
    btn.addEventListener('click', () => openView(btn.dataset.openView));
  });
}
