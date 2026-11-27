// Ports src/components/plan/CheckboxFilter.jsx.
// Parent owns open state and outside-click handling — the component only renders.
import { esc } from '../../utils/dom.js';

// options: [{ id, name, color? }] — values: null (all) or an array of ids.
// open: whether this filter's menu is visible. onOpenChange(open) is called on
// toggle so the parent can re-render and close other menus.
export function renderCheckboxFilter(container, { label, options, values, onChange, align = 'left', open = false, onOpenChange }) {
  const selected = () => options.filter((option) => values == null || values.includes(option.id)).map((option) => option.id);

  const count = selected().length;

  container.innerHTML = `
    <div class="gp-filter gp-filter-${align}">
      <button type="button" class="btn btn-secondary btn-compact gp-filter-button ${count !== options.length ? 'btn-toggled' : ''}" aria-expanded="${open}" aria-label="${esc(`${label}: ${values == null ? 'Alla' : `${count} av ${options.length}`}`)}">
        ${esc(label)} <span>${values == null ? 'Alla' : `${count}/${options.length}`}</span><span aria-hidden="true">⌄</span>
      </button>
      ${open ? `
        <div class="gp-filter-menu" role="group" aria-label="${esc(label)}">
          <strong>${esc(label)}</strong>
          <input class="form-input" data-filter-search placeholder="Sök ${esc(label.toLowerCase('sv-SE'))}" aria-label="Sök ${esc(label.toLowerCase('sv-SE'))}" />
          <div class="gp-filter-actions">
            <button class="btn-link" type="button" data-action="all">Välj alla</button>
            <button class="btn-link" type="button" data-action="none">Välj inga</button>
          </div>
          <div class="gp-filter-options" data-filter-options>
            ${options.map((option) => `
              <label>
                <input type="checkbox" data-option-id="${esc(option.id)}" ${selected().includes(option.id) ? 'checked' : ''} />
                ${option.color ? `<span class="gp-dot ${esc(option.color)}"></span>` : ''}
                <span>${esc(option.name)}</span>
              </label>`).join('')}
          </div>
          ${!options.length ? '<small>Inga alternativ.</small>' : ''}
          <small>${count} valda av ${options.length}</small>
        </div>` : ''}
    </div>`;

  const button = container.querySelector('.gp-filter-button');
  button?.addEventListener('click', (e) => {
    e.stopPropagation();
    onOpenChange?.(!open);
  });

  if (!open) return;

  const menu = container.querySelector('.gp-filter-menu');
  menu.addEventListener('click', (e) => e.stopPropagation());

  const searchInput = container.querySelector('[data-filter-search]');
  const optionsBox = container.querySelector('[data-filter-options]');
  searchInput?.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase('sv-SE');
    optionsBox.querySelectorAll('label').forEach((labelEl) => {
      const name = labelEl.querySelector('span:last-child')?.textContent || '';
      labelEl.style.display = !q || name.toLowerCase('sv-SE').includes(q) ? '' : 'none';
    });
  });

  menu.querySelector('[data-action="all"]')?.addEventListener('click', () => onChange(null));
  menu.querySelector('[data-action="none"]')?.addEventListener('click', () => onChange([]));

  menu.querySelectorAll('input[type="checkbox"][data-option-id]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const current = selected();
      const next = current.includes(cb.dataset.optionId)
        ? current.filter((value) => value !== cb.dataset.optionId)
        : [...current, cb.dataset.optionId];
      onChange(next.length === options.length && options.length ? null : next);
    });
  });
}
