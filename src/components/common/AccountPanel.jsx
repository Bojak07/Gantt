import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../context/AppContext.jsx';
import { api } from '../../services/api.js';
import Beams from '../dashboard/Beams.jsx';
import GhostFibers from '../dashboard/GhostFibers.jsx';
import Lightfall from '../dashboard/Lightfall.jsx';
import { ROLE_IDS, ROLE_NAMES } from '../../../shared/roles.js';
export { ROLE_NAMES } from '../../../shared/roles.js';

const BACKGROUND_OPTIONS = [
  { id: 'lightfall', label: 'Lightfall' },
  { id: 'beams-ember', label: 'Beams · Ember' },
  { id: 'ghost-fibers-ember', label: 'Ghost Fibers · Ember' }
];
const BACKGROUND_STORAGE_KEY = 'zupaviz-login-background';

function getStoredBackground() {
  try {
    const stored = window.localStorage.getItem(BACKGROUND_STORAGE_KEY);
    return BACKGROUND_OPTIONS.some((option) => option.id === stored) ? stored : 'lightfall';
  } catch {
    return 'lightfall';
  }
}

export default function AccountPanel({ onClose }) {
  const { user, setupRequired, loadSession, error: appError } = useApp();
  const [name, setName] = useState(''), [username, setUsername] = useState(''), [password, setPassword] = useState('');
  const [role, setRole] = useState('SALJARE'), [users, setUsers] = useState([]);
  const [projectOptions, setProjectOptions] = useState([]);
  const [savingUserId, setSavingUserId] = useState(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [success, setSuccess] = useState('');
  const [background, setBackground] = useState(getStoredBackground);
  const managing = Boolean(user);
  const canManageAccounts = user?.role === 'ADMIN';
  const handleBackgroundChange = (event) => {
    const value = event.target.value;
    setBackground(value);
    try { window.localStorage.setItem(BACKGROUND_STORAGE_KEY, value); } catch { /* localStorage ej tillgängligt */ }
  };
  useEffect(() => {
    if (!canManageAccounts) return;
    Promise.all([api.getUsers(), api.getProjectOptions()])
      .then(([accounts, projects]) => { setUsers(accounts); setProjectOptions(projects); })
      .catch(err => setError(err.message));
  }, [canManageAccounts]);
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
  const switchRole = async id => {
    setBusy(true); setError('');
    try { await api.switchRole(id); window.location.reload(); }
    catch (err) { setError(err.message); setBusy(false); }
  };
  const updateUserRole = async (userId, nextRole) => {
    setSavingUserId(userId); setError('');
    try {
      await api.updateUserRole(userId, nextRole);
      setUsers(current => current.map(account => account.id === userId ? { ...account, role: nextRole } : account));
    } catch (err) { setError(err.message); }
    finally { setSavingUserId(null); }
  };
  const updateUserProjects = async (userId, event) => {
    const projectIds = Array.from(event.target.selectedOptions, option => option.value);
    setSavingUserId(userId); setError('');
    try {
      await api.setUserProjects(userId, projectIds);
      setUsers(current => current.map(account => account.id === userId ? { ...account, projectIds } : account));
    } catch (err) { setError(err.message); }
    finally { setSavingUserId(null); }
  };
  const backgroundElement = background === 'beams-ember' ? (
    <Beams
      color="#ff8a4c"
      beamWidth={140}
      rotation={20}
      speed={0.6}
      waveLength={233}
      depth={1}
      sharpness={0.6}
      fillLight={0.2}
      glow={0.85}
      brightness={1.6}
      grain={0.35}
      mouseInteraction
      mouseStrength={0.6}
      intro
      fade={0.2}
      opacity={0.72}
      lightMode
      quality={0.6}
      dpr={1.25}
    />
  ) : background === 'ghost-fibers-ember' ? (
    <GhostFibers
      glowColor="#ea580c"
      lineColor="#9a3412"
      secondaryColor="#be123c"
      gradient="depth"
      layers={2}
      waves={1}
      twist={0.9}
      volume={0.7}
      spread={1}
      rotation={8}
      perspective={0.65}
      threads={36}
      density={0.65}
      thickness={1}
      fiberStyle="dashes"
      foldGlow={1}
      speed={0.7}
      flow={0.9}
      rollSpeed={0.15}
      depthOfField={0.65}
      particles={0.3}
      sparkle={0.7}
      glow={0.8}
      brightness={1}
      vignette={0.3}
      grain={0.06}
      mouseInteraction
      mouseStrength={1}
      pulseOnClick
      intro
      lightMode
      dpr={0.85}
    />
  ) : (
    <Lightfall
      colors={['#421a4f', '#8b5cf6', '#60a5fa']}
      speed={0.2}
      streakCount={6}
      streakWidth={0.8}
      streakLength={1.4}
      glow={0.8}
      density={0.7}
      twinkle={0.5}
      zoom={2.4}
      backgroundGlow={0}
      headGlow={0.7}
      depth={0.8}
      bloom={0.3}
      opacity={0.65}
      mouseInteraction
      mouseStrength={0.3}
      holdToWarp={false}
      intro
      lightMode
      dpr={1.5}
    />
  );

  // Portal till body: headerns backdrop-filter gör annars headern till
  // containing block för position:fixed, och modalen centreras fel.
  return createPortal(<div className={managing ? 'modal-overlay' : 'account-gate'} onClick={managing ? onClose : undefined}>
    {!managing && <div className="login-background" aria-hidden="true">{backgroundElement}</div>}
    <section className="modal-card account-card" role={managing ? 'dialog' : undefined} aria-modal={managing || undefined} aria-label={managing ? 'Konton' : 'Inloggning'} onClick={e => e.stopPropagation()}>
      <div className="modal-header"><h2>{managing ? 'Konton' : setupRequired ? 'Skapa administratörskonto' : 'Logga in'}</h2>{managing && <button className="btn btn-icon" onClick={onClose} aria-label="Stäng konton">×</button>}</div>
      <div className="modal-body">
        {!managing && <p className="account-intro">{setupRequired ? 'Skapa det första administratörskontot för ZupaViz. Därefter kan du lägga till användare och tilldela roller.' : 'ZupaViz · Din projektplan och sparade vy.'}</p>}
        {managing && <><p>Inloggad som {user.name} · {ROLE_NAMES[user.role]}</p><button className="btn btn-secondary" onClick={async () => { await api.logout(); window.location.reload(); }}>Logga ut</button>
          {user.role === 'ADMIN' && <div className="account-switch-role">
            <h3>Byt roll (demo)</h3>
            <p className="account-switch-hint">Klicka för att se appen som en annan roll.</p>
            <div className="switch-role-buttons">
              {Object.entries(ROLE_NAMES).map(([id, label]) => (
                <button key={id} className={`btn ${user.role === id ? 'btn-primary' : 'btn-secondary'}`} disabled={user.role === id || busy} onClick={() => switchRole(id)}>{label}</button>
              ))}
            </div>
          </div>}
        </>}
        {(!managing || canManageAccounts) && <>
          {managing && <>
            <h3>Konton och åtkomst</h3>
            <ul className="account-users">{users.map(account => (
              <li key={account.id}>
                <span className="account-user-identity">{account.name}<small>{account.username}</small></span>
                <label>Roll
                  <select className="form-select" value={account.role} disabled={account.id === user.id || savingUserId === account.id} onChange={event => updateUserRole(account.id, event.target.value)}>
                    {ROLE_IDS.map(id => <option key={id} value={id}>{ROLE_NAMES[id]}</option>)}
                  </select>
                </label>
                <label>Projektåtkomst
                  <select className="form-select account-project-select" multiple value={account.projectIds || []} disabled={savingUserId === account.id} onChange={event => updateUserProjects(account.id, event)} aria-label={`Projektåtkomst för ${account.name}`}>
                    {projectOptions.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
                  </select>
                </label>
              </li>
            ))}</ul>
            <p className="account-scope-hint">Projektägare behåller sin åtkomst. Övrig projektåtkomst följer de valda medlemskapen.</p>
            <h3>Nytt konto</h3>
          </>}
          <form onSubmit={submit} className="account-form">
            {(managing || setupRequired) && <label>Namn<input className="form-input" value={name} onChange={e => setName(e.target.value)} required maxLength={100} autoComplete="name" /></label>}
            <label>Användarnamn<input className="form-input" value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={100} autoComplete={managing ? 'off' : 'username'} /></label>
            <label>Lösenord<input className="form-input" type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete={managing || setupRequired ? 'new-password' : 'current-password'} /></label>
            {managing && <label>Roll<select className="form-select" value={role} onChange={e => setRole(e.target.value)}>{ROLE_IDS.map(id => <option key={id} value={id}>{ROLE_NAMES[id]}</option>)}</select></label>}
            {(error || appError) && <p role="alert" className="account-error">{error || appError}</p>}{success && <p role="status">{success}</p>}
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Vänta…' : managing ? 'Skapa konto' : setupRequired ? 'Skapa konto och fortsätt' : 'Logga in'}</button>
          </form>
        </>}
      </div>
    </section>
    {!managing && (
      <label className="login-background-picker">
        <span><i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Testa bakgrund</span>
        <select value={background} onChange={handleBackgroundChange}>
          {BACKGROUND_OPTIONS.map((option) => (
            <option value={option.id} key={option.id}>{option.label}</option>
          ))}
        </select>
        <small>Sparas lokalt</small>
      </label>
    )}
  </div>, document.body);
}
