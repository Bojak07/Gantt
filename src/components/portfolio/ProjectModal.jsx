import React, { useState, useEffect } from 'react';
import { api } from '../../services/api.js';
import { useApp } from '../../context/AppContext.jsx';

// Dynamiska standardvärden förankrade i dagens datum (inga hardkodade år)
const nextMonthStart = () => {
  const n = new Date();
  const y = n.getFullYear() + (n.getMonth() === 11 ? 1 : 0);
  const m = n.getMonth() === 11 ? 1 : n.getMonth() + 1;
  return `${y}-${String(m).padStart(2, '0')}-01`;
};

const defaultEnd = () => {
  const [y, m] = nextMonthStart().split('-').map(Number);
  const endMonthNum = m + 5;
  const ey = y + Math.floor((endMonthNum - 1) / 12);
  const em = ((endMonthNum - 1) % 12) + 1;
  const last = new Date(Date.UTC(ey, em, 0)).getUTCDate();
  return `${ey}-${String(em).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
};

export default function ProjectModal({ isOpen, onClose, initialProject = null }) {
  const { hierarchyData, refreshAll, addToast, canSeeFinanceDetails } = useApp();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('GREEN');
  const [startDate, setStartDate] = useState(nextMonthStart());
  const [endDate, setEndDate] = useState(defaultEnd());
  const [ownerId, setOwnerId] = useState('');
  const [budget, setBudget] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initialProject) {
      setName(initialProject.name || '');
      setCode(initialProject.code || '');
      setDescription(initialProject.description || '');
      setStatus(initialProject.status || 'GREEN');
      setStartDate(initialProject.start_date || nextMonthStart());
      setEndDate(initialProject.end_date || defaultEnd());
      setOwnerId(initialProject.owner_id || '');
      setBudget(initialProject.budget != null ? String(initialProject.budget) : '');
    } else {
      setName('');
      setCode('');
      setDescription('');
      setStatus('GREEN');
      setStartDate(nextMonthStart());
      setEndDate(defaultEnd());
      setOwnerId('');
      setBudget('');
    }
  }, [initialProject, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      addToast('Projektnamn och kod är obligatoriska.', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        code,
        description,
        status,
        start_date: startDate,
        end_date: endDate,
        owner_id: ownerId || null,
        ...(canSeeFinanceDetails ? { budget: budget !== '' ? Number(budget) : 0 } : {})
      };

      if (initialProject?.id) {
        await api.updateProject(initialProject.id, payload);
        addToast('Projektet uppdaterades.', 'success');
      } else {
        await api.createProject(payload);
        addToast('Projektet skapades.', 'success');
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
    if (!window.confirm(`Vill du verkligen ta bort projektet "${initialProject.name}"? Alla dess faser och aktiviteter tas bort.`)) return;
    try {
      await api.deleteProject(initialProject.id);
      addToast('Projektet togs bort.', 'success');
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
            <i className="fa-solid fa-folder-plus" style={{ marginRight: '8px', color: 'var(--primary)' }}></i>
            {initialProject?.id ? 'Redigera projekt' : 'Nytt projekt'}
          </h3>
          <button className="btn-icon" onClick={onClose} type="button">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Projektnamn *</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="t.ex. Global Digitalisering"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Kod *</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="t.ex. DX-MAIN"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Beskrivning</label>
              <textarea
                className="form-textarea"
                rows="2"
                placeholder="Omfattning, affärsvärde och nyckelresultat…"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              ></textarea>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Status</label>
                <select className="form-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="GREEN">Grön</option>
                  <option value="YELLOW">Gul</option>
                  <option value="RED">Röd</option>
                </select>
              </div>

              {canSeeFinanceDetails && <div className="form-group">
                <label className="form-label">Budget (USD)</label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  className="form-input"
                  placeholder="0"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </div>}
            </div>

            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Startdatum</label>
                <input
                  type="date"
                  className="form-input"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Slutdatum</label>
                <input
                  type="date"
                  className="form-input"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Ansvarig (person)</label>
              <select className="form-select" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                <option value="">-- Ej tilldelad --</option>
                {hierarchyData.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="modal-footer">
            {initialProject?.id && (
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
              <span>{saving ? 'Sparar…' : initialProject?.id ? 'Spara ändringar' : 'Skapa projekt'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
