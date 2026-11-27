// Ports src/components/plan/DependencyModal.jsx.
import { depTypeLabel } from '../../utils/formatters.js';
import { api } from '../../services/api.js';
import { getState, refreshAll, addToast } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

export function renderDependencyModal(container, close) {
  const s = getState();

  const form = {
    predecessorId: '',
    successorId: '',
    depType: 'FS'
  };

  let saving = false;
  let closed = false;

  const itemLabel = (id) => {
    const item = s.projectsData.flatWorkItems.find((i) => i.id === id);
    if (!item) return id;
    const phase = s.projectsData.flatPhases.find((ph) => ph.id === item.phase_id);
    const project = s.projectsData.projects.find((p) => p.id === (phase?.project_id || item.project_id));
    return [project?.code || project?.name, phase?.name, item.name].filter(Boolean).join(' / ');
  };

  function render() {
    if (closed) return;
    container.innerHTML = `
      <div class="modal-overlay" id="dep-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="Beroenden mellan aktiviteter">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid fa-arrow-right-long" aria-hidden="true"></i>
              Beroenden mellan aktiviteter
            </h3>
            <button class="btn-icon" id="dep-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="dep-form">
            <div class="modal-body">
              <div class="form-group">
                <label class="form-label" for="dep-pred">Föregående aktivitet (sluts först) *</label>
                <select class="form-select" id="dep-pred" required>
                  <option value="">-- Välj aktivitet --</option>
                  ${s.projectsData.flatWorkItems.map((i) => `<option value="${esc(i.id)}" ${form.predecessorId === i.id ? 'selected' : ''}>${esc(itemLabel(i.id))}</option>`).join('')}
                </select>
              </div>

              <div class="form-group">
                <label class="form-label" for="dep-succ">Efterföljande aktivitet (väntar på föregående) *</label>
                <select class="form-select" id="dep-succ" required>
                  <option value="">-- Välj aktivitet --</option>
                  ${s.projectsData.flatWorkItems.map((i) => `<option value="${esc(i.id)}" ${form.successorId === i.id ? 'selected' : ''}>${esc(itemLabel(i.id))}</option>`).join('')}
                </select>
                <p class="dep-hint">Den efterföljande aktiviteten kan börja först när den föregående är klar.</p>
              </div>


              <div class="form-group">
                <label class="form-label">Befintliga beroenden (${s.projectsData.dependencies.length})</label>
                ${s.projectsData.dependencies.length === 0 ? `
                  <p class="dep-empty">Inga beroenden har definierats.</p>` : `
                  <div class="dep-list">
                    ${s.projectsData.dependencies.map((dep) => `
                      <div class="dep-list-item">
                        <i class="fa-solid fa-arrow-right-long" aria-hidden="true"></i>
                        <span class="dep-list-label">${esc(itemLabel(dep.predecessor_id))} → ${esc(itemLabel(dep.successor_id))}</span>
                        <span class="dep-list-type">${esc(depTypeLabel(dep.type))}</span>
                        <button type="button" class="btn-icon dep-delete" data-dep-id="${esc(dep.id)}" title="Ta bort beroende" aria-label="Ta bort beroende">
                          <i class="fa-solid fa-trash-can"></i>
                        </button>
                      </div>`).join('')}
                  </div>`}
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" id="dep-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="dep-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-floppy-disk"></i>
                <span>${saving ? 'Sparar...' : 'Lägg till beroende'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

      const overlay = container.querySelector('#dep-modal-overlay');
      overlay.addEventListener('click', (e) => { if (e.target === overlay) dismiss(); });
      container.querySelector('#dep-modal-close').addEventListener('click', dismiss);
      container.querySelector('#dep-cancel').addEventListener('click', dismiss);

      container.querySelector('#dep-pred').addEventListener('change', (e) => { form.predecessorId = e.target.value; });
      container.querySelector('#dep-succ').addEventListener('change', (e) => { form.successorId = e.target.value; });

      container.querySelector('#dep-form').addEventListener('submit', onSubmit);

      container.querySelectorAll('.dep-delete').forEach((btn) => {
        btn.addEventListener('click', () => handleDelete(btn.dataset.depId));
      });
    }

  function dismiss() {
    closed = true;
    close();
  }

  async function handleDelete(depId) {
    try {
      await api.deleteDependency(depId);
      addToast('Beroendet togs bort.', 'success');
      await refreshAll();
      if (!closed) render();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!form.predecessorId || !form.successorId) {
      addToast('Välj både föregående och efterföljande aktivitet.', 'error');
      return;
    }
    if (form.predecessorId === form.successorId) {
      addToast('Föregående och efterföljande måste vara olika aktiviteter.', 'error');
      return;
    }

    saving = true;
    render();

    try {
      await api.createDependency({
        predecessor_id: form.predecessorId,
        successor_id: form.successorId,
        type: form.depType
      });
      addToast('Beroendet skapades.', 'success');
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

  render();
}
