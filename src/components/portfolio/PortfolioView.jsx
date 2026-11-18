import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
import { describeNextMilestone } from '../../utils/dateUtils.js';
import ProjectModal from './ProjectModal.jsx';
import '../../styles/portfolio.css';

const STATUS_LABELS = { GREEN: 'Grön', YELLOW: 'Gul', RED: 'Röd' };

function formatUpdated(iso) {
  if (!iso) return '–';
  const d = new Date(String(iso).replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function PortfolioView() {
  const { projectsData, setCurrentView, setSelectedProjectId, setPlanProjectId, refreshAll, addToast, canManageProjects: canEdit, canSeeFinanceSummary, formatMoney } = useApp();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [phaseFilter, setPhaseFilter] = useState('ALL');

  const projects = projectsData.projects;

  const phaseOptions = useMemo(
    () => Array.from(new Set(projects.map((p) => p.phase).filter(Boolean))).sort(),
    [projects]
  );

  const filtered = projects.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || (p.name || '').toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'ALL' || p.status === statusFilter;
    const matchesPhase = phaseFilter === 'ALL' || p.phase === phaseFilter;
    return matchesSearch && matchesStatus && matchesPhase;
  });

  const openCreate = () => {
    setEditingProject(null);
    setModalOpen(true);
  };

  const openEdit = (project) => {
    setEditingProject(project);
    setModalOpen(true);
  };

  const openProject = (project) => {
    setSelectedProjectId(project.id);
    setPlanProjectId(project.id);
    setCurrentView('plan');
  };

  const handleDeleteProject = async (project) => {
    if (!window.confirm(`Vill du verkligen ta bort projektet "${project.name}"? Alla dess faser och aktiviteter tas bort.`)) return;
    try {
      await api.deleteProject(project.id);
      addToast('Projektet togs bort.', 'success');
      await refreshAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const milestoneStats = (p) => {
    const items = (p.phases || []).flatMap((ph) => ph.workItems || []);
    const milestones = items.filter((i) => i.is_milestone);
    return { total: milestones.length, done: milestones.filter((i) => i.milestone_status === 'DONE').length };
  };

  const count = (s) => projects.filter((p) => p.status === s).length;
  const summaryCards = [
    { key: 'total', label: 'Projekt totalt', value: projects.length, icon: 'fa-folder-open', tone: 'active' },
    { key: 'green', label: 'Gröna projekt', value: count('GREEN'), icon: 'fa-circle-check', tone: 'ontrack' },
    { key: 'yellow', label: 'Gula projekt', value: count('YELLOW'), icon: 'fa-triangle-exclamation', tone: 'atrisk' },
    { key: 'red', label: 'Röda projekt', value: count('RED'), icon: 'fa-circle-xmark', tone: 'critical' }
  ];

  return (
    <div className="portfolio-view">
      <div className="portfolio-header">
        <div>
          <h2 className="portfolio-title">Portfölj</h2>
          <p className="portfolio-subtitle">
            Klicka på ett projekt för att öppna dess plan.
          </p>
        </div>
        {canEdit && <div className="portfolio-header-actions">
          <button className="btn btn-primary" onClick={openCreate}>
            <i className="fa-solid fa-plus"></i>
            <span>Nytt projekt</span>
          </button>
        </div>}
      </div>

      {/* Sammanfattningskort ur data */}
      <div className="portfolio-summary-grid">
        {summaryCards.map((card) => (
          <div key={card.key} className="summary-card">
            <span className={`summary-card-icon ${card.tone}`}>
              <i className={`fa-solid ${card.icon}`}></i>
            </span>
            <div>
              <div className="summary-card-value">{card.value}</div>
              <div className="summary-card-label">{card.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Sök + filter */}
      <div className="portfolio-filters">
        <div className="form-group portfolio-search">
          <input
            type="text"
            className="form-input"
            placeholder="Sök projekt (namn eller beskrivning)…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="form-group">
          <select className={`form-select ${statusFilter !== 'ALL' ? 'is-active' : ''}`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">Alla statusar</option>
            <option value="GREEN">Grön</option>
            <option value="YELLOW">Gul</option>
            <option value="RED">Röd</option>
          </select>
        </div>
        <div className="form-group">
          <select className={`form-select ${phaseFilter !== 'ALL' ? 'is-active' : ''}`} value={phaseFilter} onChange={(e) => setPhaseFilter(e.target.value)}>
            <option value="ALL">Alla faser</option>
            {phaseOptions.map((ph) => (
              <option key={ph} value={ph}>{ph}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Översiktskort per projekt */}
      <div className="portfolio-cards">
        {filtered.map((p) => (
          <div key={p.id} className="project-card" onClick={() => openProject(p)}>
            <div className="project-card-top">
              <span className={`badge badge-${(p.status || 'YELLOW').toLowerCase()}`}>
                {STATUS_LABELS[p.status] || p.status || 'Okänd'}
              </span>
              <span className="project-card-phase">
                <i className="fa-solid fa-layer-group"></i>
                {p.phase || 'Ingen fas'}
              </span>
            </div>

            <div>
              <div className="project-card-name">
                <span className="badge badge-domain">{p.code}</span>
                {p.name}
              </div>
              <div className="project-card-summary">{p.description || 'Ingen sammanfattning'}</div>
            </div>

            <div className="project-card-meta">
              <div className="meta-item">
                <span className="meta-label"><i className="fa-solid fa-flag"></i> Nästa milstolpe</span>
                <span className="meta-value">
                  {describeNextMilestone(p.nextMilestone)}
                </span>
              </div>
              <div className="meta-item">
                <span className="meta-label"><i className="fa-solid fa-diamond"></i> Milstolpar</span>
                <span className="meta-value">{milestoneStats(p).done}/{milestoneStats(p).total}</span>
              </div>
              {canSeeFinanceSummary && <div className="meta-item">
                <span className="meta-label"><i className="fa-solid fa-wallet"></i> Total budget</span>
                <span className="meta-value">{formatMoney(p.totalBudget)}</span>
              </div>}
              <div className="meta-item">
                <span className="meta-label"><i className="fa-solid fa-clock"></i> Senast uppdaterad</span>
                <span className="meta-value">{formatUpdated(p.updated_at)}</span>
              </div>
              <div className="meta-item">
                <span className="meta-label"><i className="fa-solid fa-user"></i> Ansvarig</span>
                <span className="meta-value">{p.owner_name || 'Ej tilldelad'}</span>
              </div>
            </div>

            <div className="project-card-actions" onClick={(e) => e.stopPropagation()}>
              <button className="btn-icon" title="Öppna projekt" onClick={() => openProject(p)}>
                <i className="fa-solid fa-arrow-right"></i>
              </button>
              {canEdit && <><button className="btn-icon" title="Redigera projekt" onClick={() => openEdit(p)}>
                <i className="fa-solid fa-pen"></i>
              </button>
              <button className="btn-icon" title="Ta bort projekt" onClick={() => handleDeleteProject(p)}>
                <i className="fa-solid fa-trash-can"></i>
              </button></>}
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="portfolio-empty">
            <i className="fa-solid fa-folder-open"></i>
            Inga projekt matchar sökningen eller filtren.
          </div>
        )}
      </div>

      <ProjectModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        initialProject={editingProject}
      />
    </div>
  );
}
