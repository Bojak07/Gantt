import React, { useState } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { ROLE_NAMES } from '../common/AccountPanel.jsx';
import { VIEW_ITEMS } from '../../utils/navigation.js';
import Beams from './Beams.jsx';
import GhostFibers from './GhostFibers.jsx';
import Lightfall from './Lightfall.jsx';
import '../../styles/dashboard.css';

const BACKGROUND_OPTIONS = [
  { id: 'lightfall', label: 'Lightfall' },
  { id: 'beams-ember', label: 'Beams · Ember' },
  { id: 'ghost-fibers-ember', label: 'Ghost Fibers · Ember' }
];

const ROLE_INTROS = {
  VD: {
    title: 'Här får du överblick över hela verksamheten.',
    description: 'Följ projektens status och gå vidare till resurser, management eller presentation.',
    focus: 'Håll koll på projekt som behöver uppmärksamhet och följ upp portföljens utveckling.'
  },
  CHEF: {
    title: 'Här samlar du projekt, planering och resurser.',
    description: 'Följ teamens arbete och öppna de verktyg du behöver för att planera och prioritera.',
    focus: 'Fördela arbetet, följ projektens framdrift och fånga upp hinder i tid.'
  },
  PROJEKTLEDARE: {
    title: 'Här ser du vad som händer i dina projekt.',
    description: 'Följ planen, arbeta med risker och beslut och förbered en projektpresentation.',
    focus: 'Håll aktiviteter, milstolpar och beslut i rörelse genom hela projektet.'
  },
  SALJARE: {
    title: 'Här får du en snabb bild av projektläget.',
    description: 'Följ projektstatus, budget och milstolpar i portföljen och projektplanen.',
    focus: 'Använd projektöversikten för att hitta rätt status och nästa viktiga milstolpe.'
  }
};

const STATUS_LABELS = {
  RED: 'Röda projekt',
  YELLOW: 'Gula projekt'
};

export default function DashboardView() {
  const {
    user,
    preferences,
    saveDashboardBackground,
    addToast,
    projectsData,
    hierarchyData,
    decisions,
    setCurrentView,
    setSelectedProjectId,
    formatMoney
  } = useApp();

  const [backgroundSaving, setBackgroundSaving] = useState(false);
  const role = user?.role;
  const selectedBackground = BACKGROUND_OPTIONS.some((option) => option.id === preferences.dashboardBackground)
    ? preferences.dashboardBackground
    : 'lightfall';
  const roleIntro = ROLE_INTROS[role] || ROLE_INTROS.SALJARE;
  const projects = projectsData.projects;
  const roleViews = VIEW_ITEMS.filter((item) => item.id !== 'dashboard' && item.roles.includes(role));
  const statusCounts = ['RED', 'YELLOW'].map((status) => ({
    label: STATUS_LABELS[status],
    value: projects.filter((project) => project.status === status).length,
    status
  }));
  const roleMetric = role === 'VD' || role === 'CHEF'
    ? { label: 'Medarbetare', value: hierarchyData.people.length, icon: 'fa-users' }
    : role === 'PROJEKTLEDARE'
      ? { label: 'Beslut i loggen', value: decisions.length, icon: 'fa-scale-balanced' }
      : {
          label: 'Projektbudget',
          value: formatMoney(projects.reduce((sum, project) => sum + (Number(project.totalBudget) || 0), 0)),
          icon: 'fa-wallet'
        };

  const openView = (viewId) => {
    if (viewId === 'presentation') setSelectedProjectId(null);
    setCurrentView(viewId);
  };

  const handleBackgroundChange = async (event) => {
    setBackgroundSaving(true);
    try {
      await saveDashboardBackground(event.target.value);
    } catch (error) {
      addToast(`Kunde inte spara bakgrundsvalet: ${error.message}`, 'error');
    } finally {
      setBackgroundSaving(false);
    }
  };

  return (
    <div className="dashboard-view">
      <div className="dashboard-background" aria-hidden="true">
        {selectedBackground === 'beams-ember' ? (
          <Beams
            color="#ff8a4c"
            beamWidth={140}
            rotation={20}
            speed={0.6}
            waveLength={233}
            depth={1}
            sharpness={0.6}
            fillLight={0.2}
            glow={0.85}
            brightness={1.6}
            grain={0.35}
            mouseInteraction
            mouseStrength={0.6}
            intro
            fade={0.2}
            opacity={0.72}
            lightMode
            quality={0.6}
            dpr={1.25}
          />
        ) : selectedBackground === 'ghost-fibers-ember' ? (
          <GhostFibers
            glowColor="#ea580c"
            lineColor="#9a3412"
            secondaryColor="#be123c"
            gradient="depth"
            layers={2}
            waves={1}
            twist={0.9}
            volume={0.7}
            spread={1}
            rotation={8}
            perspective={0.65}
            threads={36}
            density={0.65}
            thickness={1}
            fiberStyle="dashes"
            foldGlow={1}
            speed={0.7}
            flow={0.9}
            rollSpeed={0.15}
            depthOfField={0.65}
            particles={0.3}
            sparkle={0.7}
            glow={0.8}
            brightness={1}
            vignette={0.3}
            grain={0.06}
            mouseInteraction
            mouseStrength={1}
            pulseOnClick
            intro
            lightMode
            dpr={0.85}
          />
        ) : (
          <Lightfall
            colors={['#421a4f', '#8b5cf6', '#60a5fa']}
            speed={0.2}
            streakCount={6}
            streakWidth={0.8}
            streakLength={1.4}
            glow={0.8}
            density={0.7}
            twinkle={0.5}
            zoom={2.4}
            backgroundGlow={0}
            headGlow={0.7}
            depth={0.8}
            bloom={0.3}
            opacity={0.65}
            mouseInteraction
            mouseStrength={0.3}
            holdToWarp={false}
            intro
            lightMode
            dpr={1.5}
          />
        )}
      </div>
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
            <label className="dashboard-background-picker">
              <span><i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Testa bakgrund</span>
              <select value={selectedBackground} onChange={handleBackgroundChange} disabled={backgroundSaving}>
                {BACKGROUND_OPTIONS.map((option) => (
                  <option value={option.id} key={option.id}>{option.label}</option>
                ))}
              </select>
              <small aria-live="polite">{backgroundSaving ? 'Sparar…' : 'Sparas på ditt konto'}</small>
            </label>
            <div className="dashboard-hero-mark" aria-hidden="true">
              <i className="fa-solid fa-layer-group"></i>
            </div>
          </div>
        </section>

        <section className="dashboard-stats" aria-label="Översikt">
          <article className="dashboard-stat">
            <span className="dashboard-stat-icon"><i className="fa-solid fa-folder-open" aria-hidden="true"></i></span>
            <div><strong>{projects.length}</strong><span>Projekt</span></div>
          </article>
          {statusCounts.map((stat) => (
            <article className={`dashboard-stat dashboard-stat-${stat.status.toLowerCase()}`} key={stat.status}>
              <span className="dashboard-stat-icon"><i className={`fa-solid ${stat.status === 'RED' ? 'fa-circle-exclamation' : 'fa-triangle-exclamation'}`} aria-hidden="true"></i></span>
              <div><strong>{stat.value}</strong><span>{stat.label}</span></div>
            </article>
          ))}
          <article className="dashboard-stat">
            <span className="dashboard-stat-icon"><i className={`fa-solid ${roleMetric.icon}`} aria-hidden="true"></i></span>
            <div><strong>{roleMetric.value}</strong><span>{roleMetric.label}</span></div>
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
