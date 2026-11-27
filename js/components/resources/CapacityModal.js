// Ports the capacity override modal from src/components/resources/ResourcesView.jsx.
import { api } from '../../services/api.js';
import { refreshAll, addToast } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

function getWorkingDaysInMonth(year, month) {
  // month is 1-indexed (1 = Jan)
  const daysInMonth = new Date(year, month, 0).getDate();
  let workingDays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) workingDays++;
  }
  return workingDays;
}

function getDynamicMonthlyCapacity(year, month, weeklyHours = 40) {
  const workingDays = getWorkingDaysInMonth(year, month);
  return Math.round((weeklyHours / 5) * workingDays * 10) / 10;
}

export function renderCapacityModal(container, close, { personId, personName, month, currentHours, weeklyHours }) {
  const capModalYear = Number(month.split('-')[0]);
  const capModalMonth = Number(month.split('-')[1]);
  const capModalWorkingDays = getWorkingDaysInMonth(capModalYear, capModalMonth);
  const capModalBaseline = getDynamicMonthlyCapacity(capModalYear, capModalMonth, weeklyHours);

  const form = { hours: String(currentHours), notes: '' };
  let saving = false;
  let closed = false;

  function render() {
    if (closed) return;
    container.innerHTML = `
      <div class="modal-overlay" id="capacity-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="Justera månadskapacitet">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid fa-clock-rotate-left modal-title-icon" aria-hidden="true"></i>
              Justera månadskapacitet
            </h3>
            <button class="btn-icon" id="capacity-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="capacity-form">
            <div class="modal-body">
              <div class="modal-note">
                Uppdaterar kapacitet för <strong>${esc(personName)}</strong> i <strong>${esc(month)}</strong>.
              </div>

              <div class="capacity-formula-box">
                <i class="fa-solid fa-calculator" aria-hidden="true"></i>
                <span>
                  Dagbaserad baslinje: <strong>${capModalWorkingDays} arbetsdagar</strong> × (
                  <strong>${weeklyHours} h/vecka ÷ 5</strong>) = <strong>${capModalBaseline.toFixed(1)} h</strong>
                </span>
              </div>

              <div class="form-group">
                <label class="form-label" for="capacity-hours">Tillgängliga kapacitetstimmar *</label>
                <input
                  type="number"
                  min="0"
                  max="300"
                  class="form-input"
                  id="capacity-hours"
                  value="${esc(form.hours)}"
                  required
                />
                <span class="form-hint">
                  Baslinje = (veckotimmar ÷ 5) × antalet arbetsdagar i månaden — t.ex. 40 h/vecka · 21 arbetsdagar → 168,0 h. Ange totalt antal tillgängliga timmar denna månad.
                </span>
              </div>

              <div class="form-group">
                <label class="form-label" for="capacity-notes">Justeringsanledning / anteckningar</label>
                <input
                  type="text"
                  class="form-input"
                  id="capacity-notes"
                  placeholder="T.ex. godkänd semester, helgdagar, uppstart"
                  value="${esc(form.notes)}"
                />
              </div>
            </div>

            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" id="capacity-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="capacity-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-check"></i>
                <span>${saving ? 'Sparar…' : 'Uppdatera kapacitet'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

    container.querySelector('#capacity-modal-overlay').addEventListener('pointerdown', (e) => {
      if (e.target === e.currentTarget) dismiss();
    });
    container.querySelector('#capacity-modal-close').addEventListener('click', dismiss);
    container.querySelector('#capacity-cancel').addEventListener('click', dismiss);
    container.querySelector('#capacity-hours').addEventListener('input', (e) => { form.hours = e.target.value; });
    container.querySelector('#capacity-notes').addEventListener('input', (e) => { form.notes = e.target.value; });
    container.querySelector('#capacity-form').addEventListener('submit', onSubmit);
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
        await api.updateCapacityRecord({
          person_id: personId,
          year_month: month,
          capacity_hours: Number(form.hours),
          notes: form.notes
        });
        addToast(`Updated capacity for ${personName} (${month})`, 'success');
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
