import React, { useEffect, useRef, useState } from 'react';

export default function CheckboxFilter({ label, options, values, onChange, align = 'left' }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState('');
  const root = useRef(null), button = useRef(null);
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!root.current?.contains(e.target)) setOpen(false); };
    const escape = e => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  const ids = options.filter(option => values == null || values.includes(option.id)).map(option => option.id);
  const count = ids.length;
  const toggle = id => {
    const next = ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
    onChange(next.length === options.length && options.length ? null : next);
  };
  return <div className={`gp-filter gp-filter-${align}`} ref={root}>
    <button type="button" ref={button} className={`btn btn-secondary btn-compact gp-filter-button ${count !== options.length ? 'btn-toggled' : ''}`} aria-expanded={open} aria-label={`${label}: ${values == null ? 'Alla' : `${count} av ${options.length}`}`} onClick={() => setOpen(!open)}>
      {label} <span>{values == null ? 'Alla' : `${count}/${options.length}`}</span><span aria-hidden="true">⌄</span>
    </button>
    {open && <div className="gp-filter-menu" role="group" aria-label={label}>
      <strong>{label}</strong>
      <input className="form-input" aria-label={`Sök ${label.toLocaleLowerCase('sv-SE')}`} placeholder={`Sök ${label.toLocaleLowerCase('sv-SE')}`} value={query} onChange={e => setQuery(e.target.value)} autoFocus />
      <div className="gp-filter-actions"><button className="btn-link" type="button" onClick={() => onChange(null)}>Välj alla</button><button className="btn-link" type="button" onClick={() => onChange([])}>Välj inga</button></div>
      <div className="gp-filter-options">{options.filter(o => o.name.toLocaleLowerCase('sv-SE').includes(query.toLocaleLowerCase('sv-SE'))).map(option => <label key={option.id}>
        <input type="checkbox" checked={ids.includes(option.id)} onChange={() => toggle(option.id)} />{option.color && <span className={`gp-dot ${option.color}`} />}<span>{option.name}</span>
      </label>)}</div>
      {!options.length && <small>Inga alternativ.</small>}<small>{count} valda av {options.length}</small>
    </div>}
  </div>;
}
