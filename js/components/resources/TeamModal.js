// Ports the Add / Edit Squad modal from src/components/resources/ResourcesView.jsx.
import { api } from '../../services/api.js';
import { getState, refreshAll, addToast } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

export function renderTeamModal(container, close, team = null, defaultTribeId = '') {
  const s = getState();
  const tribes = s.hierarchyData.tribes;

  const form = team
    ? {
        name: team.name || '',
        code: team.code || '',
        tribe_id: team.tribe_id || '',
        focus_area: team.focus_area || ''
      }
    : {
        name: '',
        code: '',
        tribe_id: defaultTribeId || '',
        focus_area: ''
      };

  let saving = false;
  let closed = false;

  function render() {
    if (closed) return;
    container.innerHTML = `
      <div class="modal-overlay" id="team-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${team?.id ? 'Redigera team' : 'Lägg till team'}">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid ${team?.id ? 'fa-pen' : 'fa-people-group'} modal-title-icon" aria-hidden="true"></i>
              ${team?.id ? `Redigera team — ${esc(team.name)}` : 'Lägg till team'}
            </h3>
            <button class="btn-icon" id="team-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="team-form">
            <div class="modal-body">
              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="team-name">Teamnamn *</label>
                  <input type="text" class="form-input" id="team-name" placeholder="T.ex. Payments Platform" value="${esc(form.name)}" required />
                </div>
                <div class="form-group">
                  <label class="form-label" for="team-code">Kod *</label>
                  <input type="text" class="form-input" id="team-code" placeholder="T.ex. PAY" maxlength="6" value="${esc(form.code)}" required />
                </div>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="team-tribe">Tribe *</label>
                  <select class="form-select" id="team-tribe" required>
                    <option value="">Välj tribe…</option>
                    ${tribes.map((tr) => `<option value="${esc(tr.id)}" ${form.tribe_id === tr.id ? 'selected' : ''}>${esc(tr.name)} (${esc(tr.code)})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="team-focus-area">Fokusområde</label>
                  <input type="text" class="form-input" id="team-focus-area" placeholder="T.ex. ISO 20022-migration" value="${esc(form.focus_area)}" />
                </div>
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" id="team-modal-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="team-modal-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-check"></i>
                <span>${saving ? 'Sparar…' : team?.id ? 'Spara ändringar' : 'Lägg till team'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

    container.querySelector('#team-modal-overlay').addEventListener('pointerdown', (e) => {
      if (e.target === e.currentTarget) dismiss();
    });
    container.querySelector('#team-modal-close').addEventListener('click', dismiss);
    container.querySelector('#team-modal-cancel').addEventListener('click', dismiss);
    container.querySelector('#team-name').addEventListener('input', (e) => { form.name = e.target.value; });
    container.querySelector('#team-code').addEventListener('input', (e) => { form.code = e.target.value; });
    container.querySelector('#team-tribe').addEventListener('change', (e) => { form.tribe_id = e.target.value; });
    container.querySelector('#team-focus-area').addEventListener('input', (e) => { form.focus_area = e.target.value; });
    container.querySelector('#team-form').addEventListener('submit', onSubmit);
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
          code: form.code.trim(),
          tribe_id: form.tribe_id,
          focus_area: form.focus_area.trim()
        };
        if (team?.id) {
          await api.updateTeam(team.id, payload);
          addToast(`Updated squad ${payload.name}`, 'success');
        } else {
          await api.createTeam(payload);
          addToast(`Added squad ${payload.name} (${payload.code.toUpperCase()})`, 'success');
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
