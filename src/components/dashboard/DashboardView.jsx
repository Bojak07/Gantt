import React from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { ROLE_NAMES } from '../common/AccountPanel.jsx';
import { VIEW_ITEMS } from '../../utils/navigation.js';
import '../../styles/dashboard.css';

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

export default function DashboardView() {
  const {
    user,
    projectsData,
    hierarchyData,
    decisions,
    setCurrentView,
    setSelectedProjectId,
    formatMoney
  } = useApp();

  const role = user?.role;
  const roleIntro = ROLE_INTROS[role] || ROLE_INTROS.SALJARE;
  const projects = projectsData.projects;
  const people = hierarchyData.people;
  const roleViews = VIEW_ITEMS.filter((item) => item.id !== 'dashboard' && item.roles.includes(role));
  const statusCounts = ['RED', 'YELLOW'].map((status) => {
    const items = projects.filter((project) => project.status === status);
    return {
      label: STATUS_LABELS[status],
      value: items.length,
      status,
      items
    };
  });
  const roleMetric = ['VD', 'OPERATIONS_MANAGER', 'PMO'].includes(role)
    ? { label: 'Medarbetare', value: hierarchyData.people.length, icon: 'fa-users' }
    : role === 'PROJEKTLEDARE'
      ? { label: 'Beslut i loggen', value: decisions.length, icon: 'fa-scale-balanced' }
      : role === 'CFO'
        ? { label: 'Projektbudget', value: formatMoney(projects.reduce((sum, project) => sum + (Number(project.totalBudget) || 0), 0)), icon: 'fa-wallet' }
      : {
          label: 'Projekt inom din åtkomst',
          value: projects.length,
          icon: 'fa-folder-open'
        };

  const openView = (viewId) => {
    if (viewId === 'presentation') setSelectedProjectId(null);
    setCurrentView(viewId);
  };

  // Detaljlistor som visas när man håller pekaren (eller fokus) över ett statistikfält.
  const projectDetail = (
    <ul className="dashboard-stat-list">
      {projects.length === 0 && <li className="dashboard-stat-empty">Inga projekt</li>}
      {projects.map((project) => (
        <li key={project.id} className="dashboard-stat-item">
          <span className={`status-dot status-dot-${(project.status || 'YELLOW').toLowerCase()}`}></span>
          <span className="dashboard-stat-item-name">{project.name}</span>
        </li>
      ))}
    </ul>
  );

  const statusDetail = (status, items) => (
    <ul className="dashboard-stat-list">
      {items.length === 0 && (
        <li className="dashboard-stat-empty">Inga {status === 'RED' ? 'röda' : 'gula'} projekt</li>
      )}
      {items.map((project) => (
        <li key={project.id} className="dashboard-stat-item">
          <span className={`status-dot status-dot-${status.toLowerCase()}`}></span>
          <span className="dashboard-stat-item-name">{project.name}</span>
        </li>
      ))}
    </ul>
  );

  const roleMetricDetail = ['VD', 'OPERATIONS_MANAGER', 'PMO'].includes(role) ? (
    <ul className="dashboard-stat-list dashboard-stat-list-avatars">
      {people.length === 0 && <li className="dashboard-stat-empty">Inga medarbetare</li>}
      {people.map((person) => (
        <li key={person.id} title={`${person.name} — ${person.role}`}>
          <span className="avatar">{person.avatar_initials || '?'}</span>
        </li>
      ))}
    </ul>
  ) : role === 'PROJEKTLEDARE' ? (
    <ul className="dashboard-stat-list">
      {decisions.length === 0 && <li className="dashboard-stat-empty">Inga beslut</li>}
      {decisions.slice(0, 6).map((decision) => (
        <li key={decision.id} className="dashboard-stat-item">
          <span className="dashboard-stat-item-name">{decision.title}</span>
        </li>
      ))}
    </ul>
  ) : role === 'CFO' ? (
    <ul className="dashboard-stat-list">
      {projects.length === 0 && <li className="dashboard-stat-empty">Inga projekt</li>}
      {projects.map((project) => (
        <li key={project.id} className="dashboard-stat-item dashboard-stat-item-budget">
          <span className="dashboard-stat-item-name">{project.name}</span>
          <span className="dashboard-stat-item-sub">{formatMoney(project.totalBudget)}</span>
        </li>
      ))}
    </ul>
  ) : (
    <ul className="dashboard-stat-list">
      {projects.length === 0 && <li className="dashboard-stat-empty">Inga projekt</li>}
      {projects.map((project) => (
        <li key={project.id} className="dashboard-stat-item">
          <span className="dashboard-stat-item-name">{project.name}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="dashboard-view">
      <div className="dashboard-content">
        <section className="dashboard-hero">
          <div className="dashboard-hero-copy">
            <p className="dashboard-eyebrow">ZupaViz · DIN ARBETSÖVERSIKT</p>
            <h1>Välkommen {user?.username}</h1>
            <span className="dashboard-role"><i className="fa-solid fa-id-badge" aria-hidden="true"></i>{ROLE_NAMES[role] || role}</span>
            <p className="dashboard-intro">{roleIntro.title}</p>
            <p className="dashboard-description">{roleIntro.description}</p>
          </div>
          <div className="dashboard-hero-side">
            <div className="dashboard-hero-mark" aria-hidden="true">
              <i className="fa-solid fa-layer-group"></i>
            </div>
          </div>
        </section>

        <section className="dashboard-stats" aria-label="Översikt">
          <article className="dashboard-stat" tabIndex={0}>
            <div className="dashboard-stat-head">
              <span className="dashboard-stat-icon"><i className="fa-solid fa-folder-open" aria-hidden="true"></i></span>
              <div><strong>{projects.length}</strong><span>Projekt</span></div>
            </div>
            <div className="dashboard-stat-detail">
              <div className="dashboard-stat-detail-inner">{projectDetail}</div>
            </div>
          </article>
          {statusCounts.map((stat) => (
            <article className={`dashboard-stat dashboard-stat-${stat.status.toLowerCase()}`} key={stat.status} tabIndex={0}>
              <div className="dashboard-stat-head">
                <span className="dashboard-stat-icon"><i className={`fa-solid ${stat.status === 'RED' ? 'fa-circle-exclamation' : 'fa-triangle-exclamation'}`} aria-hidden="true"></i></span>
                <div><strong>{stat.value}</strong><span>{stat.label}</span></div>
              </div>
              <div className="dashboard-stat-detail">
                <div className="dashboard-stat-detail-inner">{statusDetail(stat.status, stat.items)}</div>
              </div>
            </article>
          ))}
          <article className="dashboard-stat" tabIndex={0}>
            <div className="dashboard-stat-head">
              <span className="dashboard-stat-icon"><i className={`fa-solid ${roleMetric.icon}`} aria-hidden="true"></i></span>
              <div><strong>{roleMetric.value}</strong><span>{roleMetric.label}</span></div>
            </div>
            <div className="dashboard-stat-detail">
              <div className="dashboard-stat-detail-inner">{roleMetricDetail}</div>
            </div>
          </article>
        </section>

        <section className="dashboard-focus">
          <span className="dashboard-focus-icon"><i className="fa-solid fa-compass" aria-hidden="true"></i></span>
          <div>
            <h2>Ditt fokus som {ROLE_NAMES[role] || 'användare'}</h2>
            <p>{roleIntro.focus}</p>
          </div>
        </section>

        <section className="dashboard-views">
          <div className="dashboard-section-heading">
            <div>
              <p className="dashboard-eyebrow">DINA VERKTYG</p>
              <h2>Gå till en vy</h2>
            </div>
            <span>{roleViews.length} tillgängliga vyer</span>
          </div>
          <div className="dashboard-view-grid">
            {roleViews.map((view) => (
              <button
                className="dashboard-view-card"
                key={view.id}
                type="button"
                onClick={() => openView(view.id)}
              >
                <span className="dashboard-view-icon"><i className={`fa-solid ${view.icon}`} aria-hidden="true"></i></span>
                <span className="dashboard-view-copy">
                  <strong>{view.label}</strong>
                  <span>{view.hint}</span>
                </span>
                <i className="fa-solid fa-arrow-right dashboard-view-arrow" aria-hidden="true"></i>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
