// Ports src/components/plan/PhaseModal.jsx.
import { api } from '../../services/api.js';
import { getState, refreshAll, addToast } from '../../state/store.js';
import { CURRENT_YEAR } from '../../utils/dateUtils.js';
import { esc } from '../../utils/dom.js';

export function renderPhaseModal(container, close, initialPhase = null, defaultProjectId = null) {
  const s = getState();

  const form = initialPhase
    ? {
        name: initialPhase.name || '',
        projectId: initialPhase.project_id || defaultProjectId || s.projectsData.projects[0]?.id || '',
        startDate: initialPhase.start_date || `${CURRENT_YEAR}-01-01`,
        endDate: initialPhase.end_date || `${CURRENT_YEAR}-03-31`,
        status: initialPhase.status === 'YELLOW' || initialPhase.status === 'RED' ? initialPhase.status : 'GREEN',
        progress: initialPhase.progress || initialPhase.computedProgress || 0
      }
    : {
        name: '',
        projectId: defaultProjectId || s.projectsData.projects[0]?.id || '',
        startDate: `${CURRENT_YEAR}-01-01`,
        endDate: `${CURRENT_YEAR}-03-31`,
        status: 'GREEN',
        progress: 0
      };

  let saving = false;
  let closed = false;

  function render() {
    if (closed) return;
    container.innerHTML = `
      <div class="modal-overlay" id="phase-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${initialPhase?.id ? 'Redigera fas' : 'Ny fas'}">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid fa-layer-group" aria-hidden="true"></i>
              ${initialPhase?.id ? 'Redigera fas' : 'Ny fas'}
            </h3>
            <button class="btn-icon" id="phase-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="phase-form">
            <div class="modal-body">
              <div class="form-group">
                <label class="form-label" for="pm-name">Fasnamn *</label>
                <input type="text" class="form-input" id="pm-name" placeholder="t.ex. Fas 3 – Test" value="${esc(form.name)}" required />
              </div>

              <div class="form-group">
                <label class="form-label" for="pm-project">Projekt *</label>
                <select class="form-select" id="pm-project" ${initialPhase?.id ? 'disabled' : ''} required>
                  ${s.projectsData.projects.map((p) => `<option value="${esc(p.id)}" ${form.projectId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                </select>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="pm-start">Startdatum *</label>
                  <input type="date" class="form-input" id="pm-start" value="${esc(form.startDate)}" required />
                </div>

                <div class="form-group">
                  <label class="form-label" for="pm-end">Slutdatum *</label>
                  <input type="date" class="form-input" id="pm-end" value="${esc(form.endDate)}" required />
                </div>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="pm-status">Status</label>
                  <select class="form-select" id="pm-status">
                    <option value="GREEN" ${form.status === 'GREEN' ? 'selected' : ''}>Grön</option>
                    <option value="YELLOW" ${form.status === 'YELLOW' ? 'selected' : ''}>Gul</option>
                    <option value="RED" ${form.status === 'RED' ? 'selected' : ''}>Röd</option>
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="pm-progress">Hur mycket är klart? (${form.progress} %)</label>
                  <input type="range" min="0" max="100" step="5" class="form-input progress-range" id="pm-progress" value="${esc(String(form.progress))}" />
                </div>
              </div>
            </div>

            <div class="modal-footer">
              ${initialPhase?.id ? `<button type="button" class="btn btn-danger" id="pm-delete">
                <i class="fa-solid fa-trash-can"></i>
                <span>Ta bort</span>
              </button>` : ''}
              <button type="button" class="btn btn-secondary" id="pm-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="pm-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-floppy-disk"></i>
                <span>${saving ? 'Sparar…' : initialPhase?.id ? 'Spara ändringar' : 'Skapa fas'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

      const overlay = container.querySelector('#phase-modal-overlay');
      overlay.addEventListener('click', (e) => { if (e.target === overlay) dismiss(); });
      container.querySelector('#phase-modal-close').addEventListener('click', dismiss);
      container.querySelector('#pm-cancel').addEventListener('click', dismiss);

      container.querySelector('#pm-name').addEventListener('input', (e) => { form.name = e.target.value; });
      container.querySelector('#pm-project').addEventListener('change', (e) => { form.projectId = e.target.value; });
      container.querySelector('#pm-start').addEventListener('change', (e) => { form.startDate = e.target.value; });
      container.querySelector('#pm-end').addEventListener('change', (e) => { form.endDate = e.target.value; });
      container.querySelector('#pm-status').addEventListener('change', (e) => { form.status = e.target.value; });
      container.querySelector('#pm-progress').addEventListener('input', (e) => {
        form.progress = Number(e.target.value);
        container.querySelector('#pm-progress').closest('.form-group').querySelector('label').textContent = `Hur mycket är klart? (${form.progress} %)`;
      });

      container.querySelector('#phase-form').addEventListener('submit', onSubmit);
      container.querySelector('#pm-delete')?.addEventListener('click', onDelete);
    }

  function dismiss() {
    closed = true;
    close();
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!String(form.name).trim()) {
      addToast('Ange ett fasnamn.', 'error');
      return;
    }
    if (!form.projectId) {
      addToast('Välj ett projekt.', 'error');
      return;
    }

    saving = true;
    render();

    try {
      const basePayload = {
        name: form.name,
        start_date: form.startDate,
        end_date: form.endDate,
        status: form.status,
        progress: Number(form.progress) || 0
      };

      if (initialPhase?.id) {
        // Server PUT ignores project_id — phase stays in its original project
        await api.updatePhase(initialPhase.id, basePayload);
        addToast('Fasen uppdaterades.', 'success');
      } else {
        await api.createPhase({ ...basePayload, project_id: form.projectId });
        addToast('Fasen skapades.', 'success');
      }

      await refreshAll();
      closed = true;
      close();
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      saving = false;
      if (!closed) render();
    }
  }

  async function onDelete() {
    if (!window.confirm(`Ta bort fasen "${initialPhase.name}"? Aktiviteterna i fasen tas också bort.`)) return;
    try {
      await api.deletePhase(initialPhase.id);
      addToast('Fasen togs bort.', 'success');
      await refreshAll();
      closed = true;
      close();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  render();
}
