// Ports the Add / Edit Specialist modal from src/components/resources/ResourcesView.jsx.
import { api } from '../../services/api.js';
import { getState, refreshAll, addToast } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

export function renderPersonModal(container, close, person = null, options = {}) {
  const s = getState();
  const teams = s.hierarchyData.teams;
  const tribes = s.hierarchyData.tribes;

  const form = person
    ? {
        name: person.name || '',
        email: person.email || '',
        role: person.role || '',
        team_id: person.team_id || '',
        default_weekly_hours: person.default_weekly_hours ?? 40
      }
    : {
        name: '',
        email: '',
        role: '',
        team_id: options.teamId || '',
        default_weekly_hours: 40
      };

  let saving = false;
  let closed = false;

  function render() {
    if (closed) return;
    container.innerHTML = `
      <div class="modal-overlay" id="person-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${person?.id ? 'Redigera resurs' : 'Lägg till resurs'}">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid ${person?.id ? 'fa-pen' : 'fa-user-plus'} modal-title-icon" aria-hidden="true"></i>
              ${person?.id ? `Redigera resurs — ${esc(person.name)}` : 'Lägg till resurs'}
            </h3>
            <button class="btn-icon" id="person-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="person-form">
            <div class="modal-body">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="person-name">Namn *</label>
                  <input type="text" class="form-input" id="person-name" placeholder="T.ex. Ada Lovelace" value="${esc(form.name)}" required />
                </div>
                <div class="form-group">
                  <label class="form-label" for="person-role">Roll / titel *</label>
                  <input type="text" class="form-input" id="person-role" placeholder="T.ex. Senior backend-utvecklare" value="${esc(form.role)}" required />
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="person-email">E-post *</label>
                <input type="email" class="form-input" id="person-email" placeholder="name@company.com" value="${esc(form.email)}" required />
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="person-team">Team</label>
                  <select class="form-select" id="person-team">
                    <option value="">Inget team (ej tilldelad)</option>
                    ${tribes.map((tribe) => {
                      const tribeTeams = teams.filter((t) => t.tribe_id === tribe.id);
                      if (tribeTeams.length === 0) return '';
                      return `
                        <optgroup label="${esc(tribe.name)}">
                          ${tribeTeams.map((t) => `<option value="${esc(t.id)}" ${form.team_id === t.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.code)})</option>`).join('')}
                        </optgroup>`;
                    }).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="person-weekly-hours">Standard veckotimmar</label>
                  <input type="number" min="1" max="80" step="1" class="form-input" id="person-weekly-hours" value="${esc(form.default_weekly_hours)}" />
                </div>
              </div>

              <span class="form-hint">
                Månadskapaciteten beräknas dagbaserat: (veckotimmar ÷ 5) × arbetsdagar i månaden — t.ex. 40 h/vecka → 21 arbetsdagar · 168,0 h.
              </span>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" id="person-modal-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="person-modal-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-check"></i>
                <span>${saving ? 'Sparar…' : person?.id ? 'Spara ändringar' : 'Lägg till resurs'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

    container.querySelector('#person-modal-overlay').addEventListener('pointerdown', (e) => {
      if (e.target === e.currentTarget) dismiss();
    });
    container.querySelector('#person-modal-close').addEventListener('click', dismiss);
    container.querySelector('#person-modal-cancel').addEventListener('click', dismiss);
    container.querySelector('#person-name').addEventListener('input', (e) => { form.name = e.target.value; });
    container.querySelector('#person-role').addEventListener('input', (e) => { form.role = e.target.value; });
    container.querySelector('#person-email').addEventListener('input', (e) => { form.email = e.target.value; });
    container.querySelector('#person-team').addEventListener('change', (e) => { form.team_id = e.target.value; });
    container.querySelector('#person-weekly-hours').addEventListener('input', (e) => { form.default_weekly_hours = e.target.value; });
    container.querySelector('#person-form').addEventListener('submit', onSubmit);
  }

  function dismiss() {
    if (closed) return;
    closed = true;
    close();
  }

  function onSubmit(event) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    render();
    (async () => {
      try {
        const payload = {
          name: form.name.trim(),
          email: form.email.trim(),
          role: form.role.trim(),
          team_id: form.team_id || null,
          default_weekly_hours: Number(form.default_weekly_hours) || 40
        };
        if (person?.id) {
          await api.updatePerson(person.id, payload);
          addToast(`Updated specialist ${payload.name}`, 'success');
        } else {
          await api.createPerson(payload);
          addToast(`Added specialist ${payload.name}`, 'success');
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
