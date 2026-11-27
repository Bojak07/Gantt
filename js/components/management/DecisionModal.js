// Ports src/components/management/DecisionModal.jsx.
import { api } from '../../services/api.js';
import { getState, refreshAll, addToast } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

const todayStr = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};

export function renderDecisionModal(container, close, initialDecision = null) {
  const s = getState();

  const form = initialDecision
    ? {
        title: initialDecision.title || '',
        projectId: initialDecision.project_id || '',
        date: initialDecision.date || todayStr(),
        personId: initialDecision.person_id || '',
        summary: initialDecision.decision_summary || '',
        impactStatus: initialDecision.impact_status || 'NEUTRAL'
      }
    : {
        title: '',
        projectId: '',
        date: todayStr(),
        personId: '',
        summary: '',
        impactStatus: 'NEUTRAL'
      };

  let saving = false;
  let closed = false;

  function render() {
    if (closed) return;
    container.innerHTML = `
      <div class="modal-overlay" id="decision-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${initialDecision?.id ? 'Redigera beslut' : 'Logga beslut'}">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid fa-file-signature" aria-hidden="true"></i>
              ${initialDecision?.id ? 'Redigera beslut' : 'Logga beslut'}
            </h3>
            <button class="btn-icon" id="decision-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="decision-form">
            <div class="modal-body">
              <div class="form-group">
                <label class="form-label" for="dm-title">Beslutstitel *</label>
                <input type="text" class="form-input" id="dm-title" placeholder="t.ex. Skjuta upp lanseringen två veckor" value="${esc(form.title)}" required />
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="dm-project">Projekt</label>
                  <select class="form-select" id="dm-project">
                    <option value="">-- Inget projekt --</option>
                    ${s.projectsData.projects.map((p) => `<option value="${esc(p.id)}" ${form.projectId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="dm-date">Datum *</label>
                  <input type="date" class="form-input" id="dm-date" value="${esc(form.date)}" required />
                </div>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="dm-person">Ansvarig</label>
                  <select class="form-select" id="dm-person">
                    <option value="">-- Ej tilldelad --</option>
                    ${s.hierarchyData.people.map((p) => `<option value="${esc(p.id)}" ${form.personId === p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.role)})</option>`).join('')}
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="dm-impact">Påverkan</label>
                  <select class="form-select" id="dm-impact">
                    <option value="POSITIVE" ${form.impactStatus === 'POSITIVE' ? 'selected' : ''}>Positiv</option>
                    <option value="NEUTRAL" ${form.impactStatus === 'NEUTRAL' ? 'selected' : ''}>Neutral</option>
                    <option value="NEGATIVE" ${form.impactStatus === 'NEGATIVE' ? 'selected' : ''}>Negativ</option>
                  </select>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="dm-summary">Sammanfattning / motivering</label>
                <textarea class="form-textarea" id="dm-summary" rows="3" placeholder="Varför beslutet togs och vad det påverkar…">${esc(form.summary)}</textarea>
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" id="decision-modal-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="decision-modal-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-floppy-disk"></i>
                <span>${saving ? 'Sparar…' : (initialDecision?.id ? 'Spara ändringar' : 'Logga beslut')}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

    container.querySelector('#decision-modal-overlay').addEventListener('pointerdown', (e) => {
      if (e.target === e.currentTarget) dismiss();
    });
    container.querySelector('#decision-modal-close').addEventListener('click', dismiss);
    container.querySelector('#decision-modal-cancel').addEventListener('click', dismiss);
    container.querySelector('#dm-title').addEventListener('input', (e) => { form.title = e.target.value; });
    container.querySelector('#dm-project').addEventListener('change', (e) => { form.projectId = e.target.value; });
    container.querySelector('#dm-date').addEventListener('input', (e) => { form.date = e.target.value; });
    container.querySelector('#dm-person').addEventListener('change', (e) => { form.personId = e.target.value; });
    container.querySelector('#dm-impact').addEventListener('change', (e) => { form.impactStatus = e.target.value; });
    container.querySelector('#dm-summary').addEventListener('input', (e) => { form.summary = e.target.value; });
    container.querySelector('#decision-form').addEventListener('submit', onSubmit);
  }

  function dismiss() {
    if (closed) return;
    closed = true;
    close();
  }

  function onSubmit(event) {
    event.preventDefault();
    if (!form.title.trim() || !form.date) {
      addToast('Titel och datum är obligatoriska.', 'error');
      return;
    }
    saving = true;
    render();
    (async () => {
      try {
        const payload = {
          title: form.title,
          project_id: form.projectId || null,
          date: form.date,
          person_id: form.personId || null,
          decision_summary: form.summary,
          impact_status: form.impactStatus
        };

        if (initialDecision?.id) {
          await api.updateDecision(initialDecision.id, payload);
          addToast('Beslutet uppdaterades.', 'success');
        } else {
          await api.createDecision(payload);
          addToast('Beslutet loggades.', 'success');
        }

        await refreshAll();
        dismiss();
      } catch (err) {
        addToast(err.message, 'error');
        saving = false;
        render();
      }
    })();
  }

  render();
}
