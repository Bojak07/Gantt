import React, { useState, useEffect } from 'react';
import { depTypeLabel } from '../../utils/formatters.js';
import { api } from '../../services/api.js';
import { useApp } from '../../context/AppContext.jsx';

export default function DependencyModal({ isOpen, onClose }) {
  const { projectsData, refreshAll, addToast } = useApp();
  const [predecessorId, setPredecessorId] = useState('');
  const [successorId, setSuccessorId] = useState('');
  const [depType, setDepType] = useState('FS');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPredecessorId('');
    setSuccessorId('');
    setDepType('FS');
  }, [isOpen]);

  if (!isOpen) return null;

  const itemLabel = (id) => {
    const item = projectsData.flatWorkItems.find((i) => i.id === id);
    if (!item) return id;
    const phase = projectsData.flatPhases.find((ph) => ph.id === item.phase_id);
    const project = projectsData.projects.find((p) => p.id === (phase?.project_id || item.project_id));
    return [project?.code || project?.name, phase?.name, item.name].filter(Boolean).join(' / ');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!predecessorId || !successorId) {
      addToast('Välj både föregående och efterföljande aktivitet.', 'error');
      return;
    }
    if (predecessorId === successorId) {
      addToast('Föregående och efterföljande måste vara olika aktiviteter.', 'error');
      return;
    }

    setSaving(true);
    try {
      await api.createDependency({
        predecessor_id: predecessorId,
        successor_id: successorId,
        type: depType
      });
      addToast('Beroendet skapades.', 'success');
      await refreshAll();
      onClose();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (dep) => {
    try {
      await api.deleteDependency(dep.id);
      addToast('Beroendet togs bort.', 'success');
      await refreshAll();
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            <i className="fa-solid fa-arrow-right-long" style={{ marginRight: '8px', color: 'var(--primary)' }}></i>
            Beroenden mellan aktiviteter
          </h3>
          <button className="btn-icon" onClick={onClose} type="button">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label className="form-label">Föregående aktivitet (sluts först) *</label>
              <select
                className="form-select"
                value={predecessorId}
                onChange={(e) => setPredecessorId(e.target.value)}
                required
              >
                <option value="">-- Välj aktivitet --</option>
                {projectsData.flatWorkItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {itemLabel(i.id)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Efterföljande aktivitet (väntar på föregående) *</label>
              <select
                className="form-select"
                value={successorId}
                onChange={(e) => setSuccessorId(e.target.value)}
                required
              >
                <option value="">-- Välj aktivitet --</option>
                {projectsData.flatWorkItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {itemLabel(i.id)}
                  </option>
                ))}
              </select>
              <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Den efterföljande aktiviteten kan börja först när den föregående är klar.
              </p>
            </div>

            <div className="form-group">
              <label className="form-label">Befintliga beroenden ({projectsData.dependencies.length})</label>
              {projectsData.dependencies.length === 0 ? (
                <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Inga beroenden har definierats.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                  {projectsData.dependencies.map((dep) => (
                    <div
                      key={dep.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '12px',
                        padding: '6px 8px',
                        background: 'var(--bg-tertiary)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '6px'
                      }}
                    >
                      <i className="fa-solid fa-arrow-right-long" style={{ color: 'var(--primary)' }}></i>
                      <span style={{ flex: 1 }}>{itemLabel(dep.predecessor_id)} → {itemLabel(dep.successor_id)}</span>
                      <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>{depTypeLabel(dep.type)}</span>
                      <button type="button" className="btn-icon" title="Ta bort beroende" onClick={() => handleDelete(dep)}>
                        <i className="fa-solid fa-trash-can"></i>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Avbryt
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <i className="fa-solid fa-floppy-disk"></i>
              <span>{saving ? 'Sparar...' : 'Lägg till beroende'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
