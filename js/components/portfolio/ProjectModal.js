// Ports src/components/portfolio/ProjectModal.jsx.
import { api } from '../../services/api.js';
import { getState, getDerived, refreshAll, addToast } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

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

export function renderProjectModal(container, close, initialProject = null) {
  const s = getState();
  const derived = getDerived();
  const canSeeFinanceDetails = derived.canSeeFinanceDetails;

  const form = initialProject
    ? {
        name: initialProject.name || '',
        code: initialProject.code || '',
        description: initialProject.description || '',
        status: initialProject.status || 'GREEN',
        startDate: initialProject.start_date || nextMonthStart(),
        endDate: initialProject.end_date || defaultEnd(),
        ownerId: initialProject.owner_id || '',
        budget: initialProject.budget != null ? String(initialProject.budget) : ''
      }
    : {
        name: '',
        code: '',
        description: '',
        status: 'GREEN',
        startDate: nextMonthStart(),
        endDate: defaultEnd(),
        ownerId: '',
        budget: ''
      };

  let saving = false;
  let closed = false;

  const people = s.hierarchyData.people;

  function render() {
    if (closed) return;
    container.innerHTML = `
      <div class="modal-overlay" id="project-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${initialProject?.id ? 'Redigera projekt' : 'Nytt projekt'}">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid fa-folder-plus" aria-hidden="true"></i>
              ${initialProject?.id ? 'Redigera projekt' : 'Nytt projekt'}
            </h3>
            <button class="btn-icon" id="project-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="project-form">
            <div class="modal-body">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="pf-name">Projektnamn *</label>
                  <input type="text" class="form-input" id="pf-name" placeholder="t.ex. Global Digitalisering" value="${esc(form.name)}" required />
                </div>

                <div class="form-group">
                  <label class="form-label" for="pf-code">Kod *</label>
                  <input type="text" class="form-input" id="pf-code" placeholder="t.ex. DX-MAIN" value="${esc(form.code)}" required />
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="pf-description">Beskrivning</label>
                <textarea class="form-textarea" id="pf-description" rows="2" placeholder="Omfattning, affärsvärde och nyckelresultat…">${esc(form.description)}</textarea>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="pf-status">Status</label>
                  <select class="form-select" id="pf-status">
                    <option value="GREEN" ${form.status === 'GREEN' ? 'selected' : ''}>Grön</option>
                    <option value="YELLOW" ${form.status === 'YELLOW' ? 'selected' : ''}>Gul</option>
                    <option value="RED" ${form.status === 'RED' ? 'selected' : ''}>Röd</option>
                  </select>
                </div>

                ${canSeeFinanceDetails ? `<div class="form-group">
                  <label class="form-label" for="pf-budget">Budget (USD)</label>
                  <input type="number" min="0" step="1000" class="form-input" id="pf-budget" placeholder="0" value="${esc(form.budget)}" />
                </div>` : ''}
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="pf-start">Startdatum</label>
                  <input type="date" class="form-input" id="pf-start" value="${esc(form.startDate)}" />
                </div>

                <div class="form-group">
                  <label class="form-label" for="pf-end">Slutdatum</label>
                  <input type="date" class="form-input" id="pf-end" value="${esc(form.endDate)}" />
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="pf-owner">Ansvarig (person)</label>
                <select class="form-select" id="pf-owner">
                  <option value="">-- Ej tilldelad --</option>
                  ${people.map((p) => `<option value="${esc(p.id)}" ${form.ownerId === p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.role)})</option>`).join('')}
                </select>
              </div>
            </div>

            <div class="modal-footer">
              ${initialProject?.id ? `<button type="button" class="btn btn-danger" id="pf-delete">
                <i class="fa-solid fa-trash-can"></i>
                <span>Ta bort</span>
              </button>` : ''}
              <button type="button" class="btn btn-secondary" id="pf-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="pf-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-floppy-disk"></i>
                <span>${saving ? 'Sparar…' : initialProject?.id ? 'Spara ändringar' : 'Skapa projekt'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

      const overlay = container.querySelector('#project-modal-overlay');
      overlay.addEventListener('click', (e) => { if (e.target === overlay) dismiss(); });
      container.querySelector('#project-modal-close').addEventListener('click', dismiss);
      container.querySelector('#pf-cancel').addEventListener('click', dismiss);

      container.querySelector('#pf-name').addEventListener('input', (e) => { form.name = e.target.value; });
      container.querySelector('#pf-code').addEventListener('input', (e) => { form.code = e.target.value; });
      container.querySelector('#pf-description').addEventListener('input', (e) => { form.description = e.target.value; });
      container.querySelector('#pf-status').addEventListener('change', (e) => { form.status = e.target.value; });
      container.querySelector('#pf-budget')?.addEventListener('input', (e) => { form.budget = e.target.value; });
      container.querySelector('#pf-start').addEventListener('change', (e) => { form.startDate = e.target.value; });
      container.querySelector('#pf-end').addEventListener('change', (e) => { form.endDate = e.target.value; });
      container.querySelector('#pf-owner').addEventListener('change', (e) => { form.ownerId = e.target.value; });

      container.querySelector('#project-form').addEventListener('submit', onSubmit);

      container.querySelector('#pf-delete')?.addEventListener('click', onDelete);
    }

  function dismiss() {
    closed = true;
    close();
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!String(form.name).trim() || !String(form.code).trim()) {
      addToast('Projektnamn och kod är obligatoriska.', 'error');
      return;
    }

    saving = true;
    render();

    try {
      const payload = {
        name: form.name,
        code: form.code,
        description: form.description,
        status: form.status,
        start_date: form.startDate,
        end_date: form.endDate,
        owner_id: form.ownerId || null,
        ...(canSeeFinanceDetails ? { budget: form.budget !== '' ? Number(form.budget) : 0 } : {})
      };

      if (initialProject?.id) {
        await api.updateProject(initialProject.id, payload);
        addToast('Projektet uppdaterades.', 'success');
      } else {
        await api.createProject(payload);
        addToast('Projektet skapades.', 'success');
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
    if (!window.confirm(`Vill du verkligen ta bort projektet "${initialProject.name}"? Alla dess faser och aktiviteter tas bort.`)) return;
    try {
      await api.deleteProject(initialProject.id);
      addToast('Projektet togs bort.', 'success');
      await refreshAll();
      closed = true;
      close();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  render();
}
