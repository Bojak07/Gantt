// Ports src/components/plan/WorkItemModal.jsx.
import { api } from '../../services/api.js';
import { isDateOnly, localToIso, validSchedule, wallTime } from '../../utils/schedule.js';
import { getState, getDerived, refreshAll, addToast } from '../../state/store.js';
import { computeSuggestions } from '../../utils/capacitySuggestions.js';
import { esc } from '../../utils/dom.js';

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

export function renderWorkItemModal(container, close, initialItem = null, defaultPhaseId = null) {
  const s = getState();
  const derived = getDerived();
  const canSeeFinanceDetails = derived.canSeeFinanceDetails;

  const selectedProject = s.projectsData.projects.find((p) => p.id === s.selectedProjectId);

  const form = initialItem
    ? {
        name: initialItem.name || '',
        description: initialItem.description || '',
        phaseId: initialItem.phase_id || defaultPhaseId || '',
        startDate: null,
        endDate: null,
        progress: initialItem.progress || 0,
        status: normalizeStatus(initialItem.status),
        isMilestone: Boolean(initialItem.is_milestone),
        milestoneStatus: initialItem.milestone_status === 'DONE' ? 'DONE' : 'NOT_STARTED',
        priority: initialItem.priority || 'MEDIUM',
        budget: Number(initialItem.budget) || 0,
        assignedPersonId: initialItem.assignments?.[0]?.person_id || '',
        allocatedHours: initialItem.assignments?.[0]?.allocated_hours || 80,
        dependencies: Array.isArray(initialItem.dependencies) ? [...initialItem.dependencies] : [],
        timed: false
      }
    : {
        name: '',
        description: '',
        phaseId: defaultPhaseId || selectedProject?.phases?.[0]?.id || s.projectsData.flatPhases[0]?.id || '',
        startDate: nextMonthStart(),
        endDate: lastDayOf(nextMonthStart()),
        progress: 0,
        status: 'GREEN',
        isMilestone: false,
        milestoneStatus: 'NOT_STARTED',
        priority: 'MEDIUM',
        budget: 0,
        assignedPersonId: '',
        allocatedHours: 80,
        dependencies: [],
        timed: false
      };

  if (initialItem) {
    const start = initialItem.start_date || nextMonthStart();
    const end = initialItem.end_date || lastDayOf(start);
    const hasTime = !isDateOnly(start);
    form.timed = hasTime;
    form.startDate = hasTime ? wallTime(start).slice(0, 16) : start;
    form.endDate = hasTime ? wallTime(end).slice(0, 16) : end;
  }

  let saving = false;
  let closed = false;

  // Beroendeval: andra aktiviteter i samma projekt som vald fas
  const phaseProjectId = (phId) => s.projectsData.flatPhases.find((ph) => ph.id === phId)?.project_id;
  const currentProjectId = phaseProjectId(initialItem?.phase_id || form.phaseId);
  const dependencyOptions = currentProjectId
    ? s.projectsData.flatWorkItems.filter((i) => {
        if (initialItem && i.id === initialItem.id) return false;
        const iPhase = s.projectsData.flatPhases.find((ph) => ph.id === i.phase_id);
        return iPhase && iPhase.project_id === currentProjectId;
      })
    : [];

  // Resursförslag: ledig kapacitet under aktivitetens period (milstolpe = startdatum)
  function capacitySuggestions() {
    if (!s.capacityData || !form.startDate) return null;
    const start = String(form.startDate).slice(0, 10);
    const end = form.isMilestone ? start : String(form.endDate || form.startDate).slice(0, 10);
    return computeSuggestions(s.capacityData, start, end);
  }

  function render() {
    if (closed) return;
    const suggestions = capacitySuggestions();

    container.innerHTML = `
      <div class="modal-overlay" id="work-item-modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="${initialItem?.id ? 'Redigera aktivitet' : 'Ny aktivitet / milstolpe'}">
          <div class="modal-header">
            <h3 class="modal-title">
              <i class="fa-solid fa-list-check" aria-hidden="true"></i>
              ${initialItem?.id ? 'Redigera aktivitet' : 'Ny aktivitet / milstolpe'}
            </h3>
            <button class="btn-icon" id="work-item-modal-close" type="button" aria-label="Stäng">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <form id="work-item-form">
            <div class="modal-body">
              <div class="form-group">
                <label class="form-label" for="wi-name">Aktivitetsnamn *</label>
                <input type="text" class="form-input" id="wi-name" placeholder="t.ex. 2.4 Bygga inloggningssida" value="${esc(form.name)}" required />
              </div>

              <div class="form-group">
                <label class="form-label" for="wi-phase">Fas *</label>
                <select class="form-select" id="wi-phase" required>
                  ${s.projectsData.projects.map((proj) => `
                    <optgroup label="${esc(proj.name)}">
                      ${(proj.phases || []).map((ph) => `<option value="${esc(ph.id)}" ${form.phaseId === ph.id ? 'selected' : ''}>${esc(ph.name)}</option>`).join('')}
                    </optgroup>`).join('')}
                </select>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="wi-start">Start${form.timed ? ' och tid' : 'datum'} *</label>
                  <input id="wi-start" type="${form.timed ? 'datetime-local' : 'date'}" class="form-input" value="${esc(form.startDate)}" required />
                </div>

                <div class="form-group">
                  <label class="form-label" for="wi-end">Slut${form.timed ? ' och tid' : 'datum'} *</label>
                  <input id="wi-end" type="${form.timed ? 'datetime-local' : 'date'}" class="form-input" value="${esc(form.endDate)}" ${form.isMilestone ? 'disabled' : ''} required />
                </div>
              </div>

              <label class="gp-time-toggle">
                <input type="checkbox" id="wi-timed" ${form.timed ? 'checked' : ''} />
                Ange klockslag <small>Europe/Stockholm · annars heldag</small>
              </label>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="wi-status">Status</label>
                  <select class="form-select" id="wi-status">
                    <option value="GREEN" ${form.status === 'GREEN' ? 'selected' : ''}>Grön</option>
                    <option value="YELLOW" ${form.status === 'YELLOW' ? 'selected' : ''}>Gul</option>
                    <option value="RED" ${form.status === 'RED' ? 'selected' : ''}>Röd</option>
                  </select>
                </div>

                ${form.isMilestone ? `
                  <div class="form-group">
                    <label class="form-label" for="wi-milestone-status">Milstolpestatus</label>
                    <select class="form-select" id="wi-milestone-status">
                      <option value="NOT_STARTED" ${form.milestoneStatus === 'NOT_STARTED' ? 'selected' : ''}>Ej påbörjad</option>
                      <option value="DONE" ${form.milestoneStatus === 'DONE' ? 'selected' : ''}>Klar</option>
                    </select>
                  </div>` : `
                  <div class="form-group">
                    <label class="form-label" for="wi-progress">Hur mycket är klart? (${form.progress} %)</label>
                    <input type="range" min="0" max="100" step="5" class="form-input progress-range" id="wi-progress" value="${esc(String(form.progress))}" />
                  </div>`}
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label" for="wi-person">Ansvarig person</label>
                  <select class="form-select" id="wi-person">
                    <option value="">-- Ej tilldelad --</option>
                    ${s.hierarchyData.people.map((p) => `<option value="${esc(p.id)}" ${form.assignedPersonId === p.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.role)})</option>`).join('')}
                  </select>
                </div>

                <div class="form-group">
                  <label class="form-label" for="wi-hours">Tilldelade timmar</label>
                  <input type="number" min="0" max="1000" class="form-input" id="wi-hours" value="${esc(String(form.allocatedHours))}" />
                </div>
              </div>

              ${suggestions && suggestions.people?.length ? `
                <div class="capacity-suggestions">
                  <div class="suggestion-subhead">
                    <i class="fa-solid fa-lightbulb" aria-hidden="true"></i>
                    Förslag baserat på ledig kapacitet
                  </div>
                  <div class="suggestion-list">
                    ${suggestions.people.slice(0, 5).map((sugg) => `
                      <div class="suggestion-row">
                        <span class="suggestion-avatar">${esc(sugg.person.avatar_initials)}</span>
                        <span class="suggestion-name">${esc(sugg.person.name)} <small>(${esc(sugg.person.role)})</small></span>
                        <span class="suggestion-reason">${sugg.pct} % ledig ${esc(suggestions.periodLabel)}</span>
                        <button type="button" class="suggestion-assign" data-person-id="${esc(sugg.person.id)}">Tilldela</button>
                      </div>`).join('')}
                  </div>
                  ${suggestions.teams && suggestions.teams.length > 0 ? `
                    <div class="suggestion-subhead">Team</div>
                    <div class="suggestion-list">
                      ${suggestions.teams.slice(0, 3).map((t) => `
                        <div class="suggestion-row">
                          <span class="suggestion-team-icon"><i class="fa-solid fa-users" aria-hidden="true"></i></span>
                          <span class="suggestion-name">${esc(t.team.name)}</span>
                          <span class="suggestion-reason">${t.pct} % ledig ${esc(suggestions.periodLabel)} · mest ledig: ${esc(t.mostFree.person.name)}</span>
                          <button type="button" class="suggestion-assign" data-person-id="${esc(t.mostFree.person.id)}">Tilldela</button>
                        </div>`).join('')}
                    </div>
                  ` : ''}
                </div>` : ''}

              <div class="form-row">
                ${canSeeFinanceDetails ? `<div class="form-group">
                  <label class="form-label" for="wi-budget">Budget (USD)</label>
                  <input type="number" min="0" step="1000" class="form-input" id="wi-budget" value="${esc(String(form.budget))}" />
                </div>` : ''}

                <div class="form-group">
                  <label class="form-label" for="wi-priority">Prioritet</label>
                  <select class="form-select" id="wi-priority">
                    <option value="LOW" ${form.priority === 'LOW' ? 'selected' : ''}>Låg</option>
                    <option value="MEDIUM" ${form.priority === 'MEDIUM' ? 'selected' : ''}>Medelhög</option>
                    <option value="HIGH" ${form.priority === 'HIGH' ? 'selected' : ''}>Hög</option>
                    <option value="CRITICAL" ${form.priority === 'CRITICAL' ? 'selected' : ''}>Kritisk</option>
                  </select>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="wi-dep-add">Beroenden (aktiviteter som måste slutföras först)</label>
                <select class="form-select" id="wi-dep-add">
                  <option value="">+ Lägg till beroende...</option>
                  ${dependencyOptions.map((i) => `<option value="${esc(i.id)}" ${form.dependencies.includes(i.id) ? 'disabled' : ''}>${esc(i.name)}</option>`).join('')}
                </select>
                ${form.dependencies.length > 0 ? `
                  <div class="dep-chips">
                    ${form.dependencies.map((depId) => {
                      const dep = s.projectsData.flatWorkItems.find((i) => i.id === depId);
                      return `<span class="dep-chip">
                        <i class="fa-solid fa-arrow-right-long" aria-hidden="true"></i>
                        ${esc(dep ? dep.name : depId)}
                        <button type="button" class="dep-chip-remove" data-dep-id="${esc(depId)}" title="Ta bort beroende" aria-label="Ta bort beroende">
                          <i class="fa-solid fa-xmark"></i>
                        </button>
                      </span>`;
                    }).join('')}
                  </div>` : ''}
              </div>

              <div class="form-row milestone-row">
                <div class="form-group milestone-check">
                  <input type="checkbox" id="wi-milestone" ${form.isMilestone ? 'checked' : ''} />
                  <label for="wi-milestone" class="form-label">
                    Är milstolpe (diamant, noll tid)
                  </label>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label" for="wi-description">Beskrivning / anteckningar</label>
                <textarea class="form-textarea" id="wi-description" rows="3" placeholder="Vad ska göras och när räknas det som klart?">${esc(form.description)}</textarea>
              </div>
            </div>

            <div class="modal-footer">
              ${initialItem?.id ? `<button type="button" class="btn btn-danger" id="wi-delete">
                <i class="fa-solid fa-trash-can"></i>
                <span>Ta bort</span>
              </button>` : ''}
              <button type="button" class="btn btn-secondary" id="wi-cancel">Avbryt</button>
              <button type="submit" class="btn btn-primary" id="wi-submit" ${saving ? 'disabled' : ''}>
                <i class="fa-solid fa-floppy-disk"></i>
                <span>${saving ? 'Sparar…' : initialItem?.id ? 'Spara ändringar' : 'Skapa aktivitet'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>`;

      const overlay = container.querySelector('#work-item-modal-overlay');
      overlay.addEventListener('click', (e) => { if (e.target === overlay) dismiss(); });
      container.querySelector('#work-item-modal-close').addEventListener('click', dismiss);
      container.querySelector('#wi-cancel').addEventListener('click', dismiss);

      container.querySelector('#wi-name').addEventListener('input', (e) => { form.name = e.target.value; });
      container.querySelector('#wi-phase').addEventListener('change', (e) => { form.phaseId = e.target.value; });
      container.querySelector('#wi-start').addEventListener('change', (e) => { form.startDate = e.target.value; });
      container.querySelector('#wi-end').addEventListener('change', (e) => { form.endDate = e.target.value; });
      container.querySelector('#wi-timed').addEventListener('change', (e) => {
        const enabled = e.target.checked;
        form.timed = enabled;
        form.startDate = enabled && form.startDate ? `${form.startDate.slice(0, 10)}T09:00` : form.startDate.slice(0, 10);
        form.endDate = enabled && form.endDate ? `${form.endDate.slice(0, 10)}T17:00` : form.endDate.slice(0, 10);
        render();
      });
      container.querySelector('#wi-status').addEventListener('change', (e) => { form.status = e.target.value; });

      const milestoneStatusSelect = container.querySelector('#wi-milestone-status');
      milestoneStatusSelect?.addEventListener('change', (e) => { form.milestoneStatus = e.target.value; });

      const progressRange = container.querySelector('#wi-progress');
      progressRange?.addEventListener('input', (e) => {
        form.progress = Number(e.target.value);
        container.querySelector('#wi-progress')?.closest('.form-group')?.querySelector('label')?.setAttribute('for', 'wi-progress');
        const label = container.querySelector('#wi-progress')?.closest('.form-group')?.querySelector('label');
        if (label) label.textContent = `Hur mycket är klart? (${form.progress} %)`;
      });

      container.querySelector('#wi-person').addEventListener('change', (e) => { form.assignedPersonId = e.target.value; });
      container.querySelector('#wi-hours').addEventListener('change', (e) => { form.allocatedHours = e.target.value; });
      container.querySelector('#wi-budget')?.addEventListener('change', (e) => { form.budget = e.target.value; });
      container.querySelector('#wi-priority').addEventListener('change', (e) => { form.priority = e.target.value; });

      container.querySelectorAll('.suggestion-assign').forEach((btn) => {
        btn.addEventListener('click', () => { form.assignedPersonId = btn.dataset.personId; render(); });
      });

      container.querySelector('#wi-dep-add').addEventListener('change', (e) => {
        const depId = e.target.value;
        if (depId && !form.dependencies.includes(depId)) {
          form.dependencies.push(depId);
          render();
        }
      });
      container.querySelectorAll('.dep-chip-remove').forEach((btn) => {
        btn.addEventListener('click', () => {
          form.dependencies = form.dependencies.filter((d) => d !== btn.dataset.depId);
          render();
        });
      });

      container.querySelector('#wi-milestone').addEventListener('change', (e) => {
        form.isMilestone = e.target.checked;
        render();
      });

      container.querySelector('#wi-description').addEventListener('input', (e) => { form.description = e.target.value; });

      container.querySelector('#work-item-form').addEventListener('submit', onSubmit);
      container.querySelector('#wi-delete')?.addEventListener('click', onDelete);
    }

  function dismiss() {
    closed = true;
    close();
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!String(form.name).trim()) {
      addToast('Ange ett namn på aktiviteten.', 'error');
      return;
    }
    if (!form.phaseId) {
      addToast('Välj en fas.', 'error');
      return;
    }

    saving = true;
    render();

    try {
      const selectedPerson = s.hierarchyData.people.find((p) => p.id === form.assignedPersonId);
      const assignments = form.assignedPersonId
        ? [
            {
              person_id: form.assignedPersonId,
              team_id: selectedPerson?.team_id || null,
              allocated_hours: Number(form.allocatedHours) || 40,
              allocation_pct: 100,
              role_in_task: selectedPerson?.role || 'Medarbetare'
            }
          ]
        : [];

      const payload = {
        phase_id: form.phaseId,
        name: form.name,
        description: form.description,
        start_date: form.timed ? localToIso(form.startDate) : form.startDate,
        end_date: form.timed ? localToIso(form.isMilestone ? form.startDate : form.endDate) : form.isMilestone ? form.startDate : form.endDate,
        progress: Number(form.progress),
        status: form.status,
        is_milestone: form.isMilestone ? 1 : 0,
        milestone_status: form.isMilestone ? form.milestoneStatus : undefined,
        priority: form.priority,
        ...(canSeeFinanceDetails ? { budget: Number(form.budget) || 0 } : {}),
        assignments,
        dependencies: form.dependencies
      };

      const scheduleError = validSchedule(payload.start_date, payload.end_date, form.isMilestone);
      if (scheduleError) throw new Error(scheduleError);

      if (initialItem?.id) {
        await api.updateWorkItem(initialItem.id, payload);
        addToast('Aktiviteten uppdaterades.', 'success');
      } else {
        await api.createWorkItem(payload);
        addToast('Aktiviteten skapades.', 'success');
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
    if (!window.confirm(`Ta bort "${initialItem.name}"? Detta kan inte ångras.`)) return;
    try {
      await api.deleteWorkItem(initialItem.id);
      addToast('Aktiviteten togs bort.', 'success');
      await refreshAll();
      closed = true;
      close();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  render();
}
