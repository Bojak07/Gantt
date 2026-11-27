// Ports src/components/common/SettingsPanel.jsx — accent color picker (portal-free).
import { getState, saveAccent } from '../../state/store.js';
import { esc } from '../../utils/dom.js';

const PRESETS = [
  { name: 'Blå', value: '#2563eb' },
  { name: 'Cyan', value: '#0891b2' },
  { name: 'Grön', value: '#059669' },
  { name: 'Oliv', value: '#4d7c0f' },
  { name: 'Amber', value: '#d97706' },
  { name: 'Röd', value: '#dc2626' },
  { name: 'Rosa', value: '#db2777' },
  { name: 'Lila', value: '#7c3aed' }
];

export function renderSettingsPanel(container, close) {
  const s = getState();
  const accent = s.preferences.accent || null;
  let custom = accent && !PRESETS.some((p) => p.value === accent) ? accent : '#421a4f';

  container.innerHTML = `
    <div class="modal-overlay" id="settings-overlay">
      <section class="modal-card settings-card" role="dialog" aria-modal="true" aria-label="Inställningar" id="settings-card">
        <div class="modal-header">
          <h2>Inställningar</h2>
          <button class="btn btn-icon" id="settings-close" aria-label="Stäng inställningar">×</button>
        </div>
        <div class="modal-body">
          <div>
            <h3>Accentfärg</h3>
            <p class="settings-hint">
              Används för IDAG-markeringen i Gantt och för knappar, markeringar och länkar.
              Färgen sparas per användare.
            </p>
            <div class="settings-swatches">
              <button type="button" class="settings-swatch settings-swatch-default ${!accent ? 'active' : ''}" id="settings-default" title="Standardfärg" aria-label="Standardfärg">
                <i class="fa-solid fa-palette"></i>
              </button>
              ${PRESETS.map((p) => `
                <button type="button" class="settings-swatch ${accent === p.value ? 'active' : ''}" style="background:${esc(p.value)}" data-value="${esc(p.value)}" title="${esc(p.name)}" aria-label="${esc(p.name)}"></button>`).join('')}
              <label class="settings-swatch settings-swatch-custom" title="Egen färg">
                <input type="color" id="settings-custom" value="${esc(custom)}" aria-label="Välj egen accentfärg" />
                <i class="fa-solid fa-plus"></i>
              </label>
            </div>
          </div>
        </div>
      </section>
    </div>`;

  container.querySelector('#settings-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'settings-overlay') close();
  });
  container.querySelector('#settings-close').addEventListener('click', () => close());
  container.querySelector('#settings-default').addEventListener('click', () => { saveAccent(null); });
  container.querySelectorAll('.settings-swatch[data-value]').forEach((btn) => {
    btn.addEventListener('click', () => saveAccent(btn.dataset.value));
  });
  container.querySelector('#settings-custom').addEventListener('input', (e) => {
    custom = e.target.value;
    saveAccent(e.target.value);
  });
}
