import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../context/AppContext.jsx';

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

export default function SettingsPanel({ onClose }) {
  const { preferences, saveAccent } = useApp();
  const accent = preferences.accent || null;
  const [custom, setCustom] = useState(accent && !PRESETS.some((p) => p.value === accent) ? accent : '#421a4f');

  // Portal till body: headerns backdrop-filter gör annars headern till
  // containing block för position:fixed, och modalen centreras fel.
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <section
        className="modal-card settings-card"
        role="dialog"
        aria-modal="true"
        aria-label="Inställningar"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>Inställningar</h2>
          <button className="btn btn-icon" onClick={onClose} aria-label="Stäng inställningar">×</button>
        </div>
        <div className="modal-body">
          <div>
            <h3>Accentfärg</h3>
            <p className="settings-hint">
              Används för IDAG-markeringen i Gantt och för knappar, markeringar och länkar.
              Färgen sparas per användare.
            </p>
            <div className="settings-swatches">
              <button
                type="button"
                className={`settings-swatch settings-swatch-default ${!accent ? 'active' : ''}`}
                onClick={() => saveAccent(null)}
                title="Standardfärg"
                aria-label="Standardfärg"
              >
                <i className="fa-solid fa-palette"></i>
              </button>
              {PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  className={`settings-swatch ${accent === p.value ? 'active' : ''}`}
                  style={{ background: p.value }}
                  onClick={() => saveAccent(p.value)}
                  title={p.name}
                  aria-label={p.name}
                ></button>
              ))}
              <label className="settings-swatch settings-swatch-custom" title="Egen färg">
                <input
                  type="color"
                  value={custom}
                  onChange={(e) => { setCustom(e.target.value); saveAccent(e.target.value); }}
                  aria-label="Välj egen accentfärg"
                />
                <i className="fa-solid fa-plus"></i>
              </label>
            </div>
          </div>
        </div>
      </section>
    </div>,
    document.body
  );
}
