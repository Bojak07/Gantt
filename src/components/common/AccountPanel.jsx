import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
export const ROLE_NAMES = { ADMIN: 'Administratör', EDITOR: 'Redigerare', VIEWER: 'Läsare' };

export default function AccountPanel({ onClose }) {
  const { user, setupRequired, loadSession, error: appError } = useApp();
  const [name, setName] = useState(''), [username, setUsername] = useState(''), [password, setPassword] = useState('');
  const [role, setRole] = useState('VIEWER'), [users, setUsers] = useState([]);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [success, setSuccess] = useState('');
  const managing = Boolean(user);
  useEffect(() => { if (user?.role === 'ADMIN') api.getUsers().then(setUsers).catch(err => setError(err.message)); }, [user]);
  const submit = async e => {
    e.preventDefault(); setBusy(true); setError(''); setSuccess('');
    try {
      const payload = { name, username, password, role };
      if (managing) {
        await api.createUser(payload); setUsers(await api.getUsers());
        setName(''); setUsername(''); setPassword(''); setSuccess('Kontot har skapats.');
      } else { await (setupRequired ? api.setup(payload) : api.login(payload)); await loadSession(); }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  return <div className={managing ? 'modal-overlay' : 'account-gate'} onClick={managing ? onClose : undefined}>
    <section className="modal-card account-card" role={managing ? 'dialog' : undefined} aria-modal={managing || undefined} aria-label={managing ? 'Konton' : 'Inloggning'} onClick={e => e.stopPropagation()}>
      <div className="modal-header"><h2>{managing ? 'Konton' : setupRequired ? 'Skapa administratörskonto' : 'Logga in'}</h2>{managing && <button className="btn btn-icon" onClick={onClose} aria-label="Stäng konton">×</button>}</div>
      <div className="modal-body">
        {!managing && <p className="account-intro">{setupRequired ? 'Skapa det första kontot för Project Planning Hub. Därefter kan du lägga till redigerare och läsare.' : 'Project Planning Hub · Din projektplan och sparade vy.'}</p>}
        {managing && <><p>Inloggad som {user.name} · {ROLE_NAMES[user.role]}</p><button className="btn btn-secondary" onClick={async () => { await api.logout(); window.location.reload(); }}>Logga ut</button></>}
        {(!managing || user.role === 'ADMIN') && <>
          {managing && <><ul className="account-users">{users.map(u => <li key={u.id}><span>{u.name}<small>{u.username}</small></span><span>{ROLE_NAMES[u.role]}</span></li>)}</ul><h3>Nytt konto</h3></>}
          <form onSubmit={submit} className="account-form">
            {(managing || setupRequired) && <label>Namn<input className="form-input" value={name} onChange={e => setName(e.target.value)} required maxLength={100} autoComplete="name" /></label>}
            <label>Användarnamn<input className="form-input" value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={100} autoComplete={managing ? 'off' : 'username'} /></label>
            <label>Lösenord<input className="form-input" type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete={managing || setupRequired ? 'new-password' : 'current-password'} /></label>
            {managing && <label>Roll<select className="form-select" value={role} onChange={e => setRole(e.target.value)}>{Object.entries(ROLE_NAMES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
            {(error || appError) && <p role="alert" className="account-error">{error || appError}</p>}{success && <p role="status">{success}</p>}
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Vänta…' : managing ? 'Skapa konto' : setupRequired ? 'Skapa konto och fortsätt' : 'Logga in'}</button>
          </form>
        </>}
      </div>
    </section>
  </div>;
}
