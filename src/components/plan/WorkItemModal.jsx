import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api.js';
import { isDateOnly, localToIso, validSchedule, wallTime } from '../../../shared/schedule.js';
import { useApp } from '../../context/AppContext.jsx';
import { computeSuggestions } from '../../utils/capacitySuggestions.js';

// Dynamic defaults anchored to the current date (no hardcoded years)
// getMonth() är 0-baserad (jan=0) medan mallen är 1-baserad → +2 för nästa månad
const nextMonthStart = () => {
  const n = new Date();
  const y = n.getFullYear() + (n.getMonth() === 11 ? 1 : 0);
  const m = n.getMonth() === 11 ? 1 : n.getMonth() + 2;
  return `${y}-${String(m).padStart(2, '0')}-01`;
};

const lastDayOf = (dateStr) => {
  const [y, m] = String(dateStr).split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
};

// Status är endast GREEN / YELLOW / RED — äldre värden normaliseras till GREEN
const normalizeStatus = (status) => {
  const s = String(status || '').toUpperCase();
  return s === 'YELLOW' || s === 'RED' ? s : 'GREEN';
};

export default function WorkItemModal({ isOpen, onClose, initialItem = null, defaultPhaseId = null }) {
  const { projectsData, hierarchyData, selectedProjectId, refreshAll, addToast, capacityData, canSeeFinanceDetails } = useApp();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [phaseId, setPhaseId] = useState(defaultPhaseId || '');
  const [startDate, setStartDate] = useState(nextMonthStart());
  const [endDate, setEndDate] = useState(lastDayOf(nextMonthStart()));
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('GREEN');
  const [isMilestone, setIsMilestone] = useState(false);
  const [milestoneStatus, setMilestoneStatus] = useState('NOT_STARTED');
  const [priority, setPriority] = useState('MEDIUM');
  const [budget, setBudget] = useState(0);
  const [assignedPersonId, setAssignedPersonId] = useState('');
  const [allocatedHours, setAllocatedHours] = useState(80);
  const [dependencies, setDependencies] = useState([]);
  const [saving, setSaving] = useState(false);
  const [timed, setTimed] = useState(false);

  useEffect(() => {
    if (initialItem) {
      setName(initialItem.name || '');
      setDescription(initialItem.description || '');
      setPhaseId(initialItem.phase_id || defaultPhaseId || '');
      const start = initialItem.start_date || nextMonthStart();
      const end = initialItem.end_date || lastDayOf(start);
      const hasTime = !isDateOnly(start);
      setTimed(hasTime);
      setStartDate(hasTime ? wallTime(start).slice(0, 16) : start);
      setEndDate(hasTime ? wallTime(end).slice(0, 16) : end);
      setProgress(initialItem.progress || 0);
      setStatus(normalizeStatus(initialItem.status));
      setIsMilestone(Boolean(initialItem.is_milestone));
      setMilestoneStatus(initialItem.milestone_status === 'DONE' ? 'DONE' : 'NOT_STARTED');
      setPriority(initialItem.priority || 'MEDIUM');
      setBudget(Number(initialItem.budget) || 0);

      if (initialItem.assignments && initialItem.assignments.length > 0) {
        setAssignedPersonId(initialItem.assignments[0].person_id || '');
        setAllocatedHours(initialItem.assignments[0].allocated_hours || 80);
      } else {
        setAssignedPersonId('');
        setAllocatedHours(80);
      }
      setDependencies(Array.isArray(initialItem.dependencies) ? initialItem.dependencies : []);
    } else {
      setTimed(false);
      setName('');
      setDescription('');
      const selectedProject = projectsData.projects.find((p) => p.id === selectedProjectId);
      setPhaseId(defaultPhaseId || selectedProject?.phases?.[0]?.id || projectsData.flatPhases[0]?.id || '');
      setStartDate(nextMonthStart());
      setEndDate(lastDayOf(nextMonthStart()));
      setProgress(0);
      setStatus('GREEN');
      setIsMilestone(false);
      setMilestoneStatus('NOT_STARTED');
      setPriority('MEDIUM');
      setBudget(0);
      setAssignedPersonId('');
      setAllocatedHours(80);
      setDependencies([]);
    }
  }, [initialItem, defaultPhaseId, projectsData.flatPhases, projectsData.projects, selectedProjectId, isOpen]);

  // Resursförslag: ledig kapacitet under aktivitetens period (milstolpe = startdatum)
  const capacitySuggestions = useMemo(() => {
    if (!capacityData || !startDate) return null;
    const start = String(startDate).slice(0, 10);
    const end = isMilestone ? start : String(endDate || startDate).slice(0, 10);
    return computeSuggestions(capacityData, start, end);
  }, [capacityData, startDate, endDate, isMilestone]);

  if (!isOpen) return null;

  // Beroendeval: andra aktiviteter i samma projekt som vald fas
  const phaseProjectId = (phId) => projectsData.flatPhases.find((ph) => ph.id === phId)?.project_id;
  const currentProjectId = phaseProjectId(initialItem?.phase_id || phaseId);
  const dependencyOptions = currentProjectId
    ? projectsData.flatWorkItems.filter((i) => {
        if (initialItem && i.id === initialItem.id) return false;
        const iPhase = projectsData.flatPhases.find((ph) => ph.id === i.phase_id);
        return iPhase && iPhase.project_id === currentProjectId;
      })
    : [];

  const handleAddDependency = (value) => {
    if (!value || dependencies.includes(value)) return;
    setDependencies([...dependencies, value]);
  };

  const handleRemoveDependency = (depId) => {
    setDependencies(dependencies.filter((d) => d !== depId));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      addToast('Ange ett namn på aktiviteten.', 'error');
      return;
    }
    if (!phaseId) {
      addToast('Välj en fas.', 'error');
      return;
    }

    setSaving(true);
    try {
      const selectedPerson = hierarchyData.people.find((p) => p.id === assignedPersonId);
      const assignments = assignedPersonId
        ? [
            {
              person_id: assignedPersonId,
              team_id: selectedPerson?.team_id || null,
              allocated_hours: Number(allocatedHours) || 40,
              allocation_pct: 100,
              role_in_task: selectedPerson?.role || 'Medarbetare'
            }
          ]
        : [];

      const payload = {
        phase_id: phaseId,
        name,
        description,
        start_date: timed ? localToIso(startDate) : startDate,
        end_date: timed ? localToIso(isMilestone ? startDate : endDate) : isMilestone ? startDate : endDate,
        progress: Number(progress),
        status,
        is_milestone: isMilestone ? 1 : 0,
        milestone_status: isMilestone ? milestoneStatus : undefined,
        priority,
        ...(canSeeFinanceDetails ? { budget: Number(budget) || 0 } : {}),
        assignments,
        dependencies
      };

      const scheduleError = validSchedule(payload.start_date, payload.end_date, isMilestone);
      if (scheduleError) throw new Error(scheduleError);

      if (initialItem?.id) {
        await api.updateWorkItem(initialItem.id, payload);
        addToast('Aktiviteten uppdaterades.', 'success');
      } else {
        await api.createWorkItem(payload);
        addToast('Aktiviteten skapades.', 'success');
      }

      await refreshAll();
      onClose();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Ta bort "${initialItem.name}"? Detta kan inte ångras.`)) return;
    try {
      await api.deleteWorkItem(initialItem.id);
      addToast('Aktiviteten togs bort.', 'success');
      await refreshAll();
      onClose();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            <i className="fa-solid fa-list-check" style={{ marginRight: '8px', color: 'var(--primary)' }}></i>
            {initialItem?.id ? 'Redigera aktivitet' : 'Ny aktivitet / milstolpe'}
          </h3>
          <button className="btn-icon" onClick={onClose} type="button">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label className="form-label">Aktivitetsnamn *</label>
              <input
                type="text"
                className="form-input"
                placeholder="t.ex. 2.4 Bygga inloggningssida"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Fas *</label>
              <select
                className="form-select"
                value={phaseId}
                onChange={(e) => setPhaseId(e.target.value)}
                required
              >
                {projectsData.projects.map((proj) => (
                  <optgroup key={proj.id} label={proj.name}>
                    {(proj.phases || []).map((ph) => (
                      <option key={ph.id} value={ph.id}>
                        {ph.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label" htmlFor="activity-start">Start{timed ? ' och tid' : 'datum'} *</label>
                <input
                  id="activity-start"
                  type={timed ? 'datetime-local' : 'date'}
                  className="form-input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="activity-end">Slut{timed ? ' och tid' : 'datum'} *</label>
                <input
                  id="activity-end"
                  type={timed ? 'datetime-local' : 'date'}
                  className="form-input"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  disabled={isMilestone}
                  required
                />
              </div>
            </div>

            <label className="gp-time-toggle">
              <input type="checkbox" checked={timed} onChange={event => {
                const enabled = event.target.checked;
                setTimed(enabled);
                setStartDate(value => enabled && value ? `${value.slice(0, 10)}T09:00` : value.slice(0, 10));
                setEndDate(value => enabled && value ? `${value.slice(0, 10)}T17:00` : value.slice(0, 10));
              }} />
              Ange klockslag <small>Europe/Stockholm · annars heldag</small>
            </label>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Status</label>
                <select
                  className="form-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="GREEN">Grön</option>
                  <option value="YELLOW">Gul</option>
                  <option value="RED">Röd</option>
                </select>
              </div>

              {isMilestone ? (
                <div className="form-group">
                  <label className="form-label">Milstolpestatus</label>
                  <select
                    className="form-select"
                    value={milestoneStatus}
                    onChange={(e) => setMilestoneStatus(e.target.value)}
                  >
                    <option value="NOT_STARTED">Ej påbörjad</option>
                    <option value="DONE">Klar</option>
                  </select>
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label">Hur mycket är klart? ({progress} %)</label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    className="form-input"
                    style={{ padding: '4px' }}
                    value={progress}
                    onChange={(e) => setProgress(e.target.value)}
                  />
                </div>
              )}
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Ansvarig person</label>
                <select
                  className="form-select"
                  value={assignedPersonId}
                  onChange={(e) => setAssignedPersonId(e.target.value)}
                >
                  <option value="">-- Ej tilldelad --</option>
                  {hierarchyData.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Tilldelade timmar</label>
                <input
                  type="number"
                  min="0"
                  max="1000"
                  className="form-input"
                  value={allocatedHours}
                  onChange={(e) => setAllocatedHours(e.target.value)}
                />
              </div>
            </div>

            {capacitySuggestions && (
              <div className="capacity-suggestions">
                <div className="suggestion-subhead">
                  <i className="fa-solid fa-lightbulb"></i>
                  Förslag baserat på ledig kapacitet
                </div>
                <div className="suggestion-list">
                  {capacitySuggestions.people.slice(0, 5).map((s) => (
                    <div key={s.person.id} className="suggestion-row">
                      <span className="suggestion-avatar">{s.person.avatar_initials}</span>
                      <span className="suggestion-name">{s.person.name} <small>({s.person.role})</small></span>
                      <span className="suggestion-reason">{s.pct} % ledig {capacitySuggestions.periodLabel}</span>
                      <button type="button" className="suggestion-assign" onClick={() => setAssignedPersonId(s.person.id)}>
                        Tilldela
                      </button>
                    </div>
                  ))}
                </div>
                {capacitySuggestions.teams.length > 0 && (
                  <>
                    <div className="suggestion-subhead">Team</div>
                    <div className="suggestion-list">
                      {capacitySuggestions.teams.slice(0, 3).map((t) => (
                        <div key={t.team.id} className="suggestion-row">
                          <span className="suggestion-team-icon"><i className="fa-solid fa-users"></i></span>
                          <span className="suggestion-name">{t.team.name}</span>
                          <span className="suggestion-reason">{t.pct} % ledig {capacitySuggestions.periodLabel} · mest ledig: {t.mostFree.person.name}</span>
                          <button type="button" className="suggestion-assign" onClick={() => setAssignedPersonId(t.mostFree.person.id)}>
                            Tilldela
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="form-row">
              {canSeeFinanceDetails && <div className="form-group">
                <label className="form-label">Budget (USD)</label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  className="form-input"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </div>}

              <div className="form-group">
                <label className="form-label">Prioritet</label>
                <select
                  className="form-select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="LOW">Låg</option>
                  <option value="MEDIUM">Medelhög</option>
                  <option value="HIGH">Hög</option>
                  <option value="CRITICAL">Kritisk</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Beroenden (aktiviteter som måste slutföras först)</label>
              <select
                className="form-select"
                value=""
                onChange={(e) => handleAddDependency(e.target.value)}
              >
                <option value="">+ Lägg till beroende...</option>
                {dependencyOptions.map((i) => (
                  <option key={i.id} value={i.id} disabled={dependencies.includes(i.id)}>
                    {i.name}
                  </option>
                ))}
              </select>
              {dependencies.length > 0 && (
                <div className="dep-chips">
                  {dependencies.map((depId) => {
                    const dep = projectsData.flatWorkItems.find((i) => i.id === depId);
                    return (
                      <span key={depId} className="dep-chip">
                        <i className="fa-solid fa-arrow-right-long"></i>
                        {dep ? dep.name : depId}
                        <button
                          type="button"
                          className="dep-chip-remove"
                          title="Ta bort beroende"
                          onClick={() => handleRemoveDependency(depId)}
                        >
                          <i className="fa-solid fa-xmark"></i>
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="form-row" style={{ alignItems: 'center' }}>
              <div className="form-group" style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
                <input
                  type="checkbox"
                  id="chk-milestone"
                  checked={isMilestone}
                  onChange={(e) => setIsMilestone(e.target.checked)}
                />
                <label htmlFor="chk-milestone" className="form-label" style={{ cursor: 'pointer' }}>
                  Är milstolpe (diamant, noll tid)
                </label>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Beskrivning / anteckningar</label>
              <textarea
                className="form-textarea"
                rows="3"
                placeholder="Vad ska göras och när räknas det som klart?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              ></textarea>
            </div>
          </div>

          <div className="modal-footer">
            {initialItem?.id && (
              <button type="button" className="btn btn-danger" onClick={handleDelete}>
                <i className="fa-solid fa-trash-can"></i>
                <span>Ta bort</span>
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Avbryt
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <i className="fa-solid fa-floppy-disk"></i>
              <span>{saving ? 'Sparar…' : initialItem?.id ? 'Spara ändringar' : 'Skapa aktivitet'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
