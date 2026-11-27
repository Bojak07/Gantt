// Ports src/components/common/AccountPanel.jsx — login gate + account management.
import { api } from '../../services/api.js';
import { getState, loadSession } from '../../state/store.js';
import { ROLE_IDS, ROLE_NAMES } from '../../utils/roles.js';
import { esc } from '../../utils/dom.js';
import { mountBeams } from '../dashboard/Beams.js';
import { mountGhostFibers } from '../dashboard/GhostFibers.js';
import { mountLightfall } from '../dashboard/Lightfall.js';

const BACKGROUND_OPTIONS = [
  { id: 'lightfall', label: 'Lightfall' },
  { id: 'beams-ember', label: 'Beams · Ember' },
  { id: 'ghost-fibers-ember', label: 'Ghost Fibers · Ember' }
];
const BACKGROUND_STORAGE_KEY = 'zupaviz-login-background';
// Set right before the freshly-created account signs out, so the gate can
// show a one-time confirmation after the reload.
const ACCOUNT_CREATED_FLAG = 'zupaviz-account-created';

function getStoredBackground() {
  try {
    const stored = window.localStorage.getItem(BACKGROUND_STORAGE_KEY);
    return BACKGROUND_OPTIONS.some((option) => option.id === stored) ? stored : 'lightfall';
  } catch {
    return 'lightfall';
  }
}

const BACKGROUND_PROPS = {
  'beams-ember': {
    color: '#ff8a4c', beamWidth: 140, rotation: 20, speed: 0.6, waveLength: 233, depth: 1,
    sharpness: 0.6, fillLight: 0.2, glow: 0.85, brightness: 1.6, grain: 0.35,
    mouseInteraction: true, mouseStrength: 0.6, intro: true, fade: 0.2,
    opacity: 0.72, lightMode: true, quality: 0.6, dpr: 1.25
  },
  'ghost-fibers-ember': {
    glowColor: '#ea580c', lineColor: '#9a3412', secondaryColor: '#be123c',
    gradient: 'depth', layers: 2, waves: 1, twist: 0.9, volume: 0.7, spread: 1,
    rotation: 8, perspective: 0.65, threads: 36, density: 0.65, thickness: 1,
    fiberStyle: 'dashes', foldGlow: 1, speed: 0.7, flow: 0.9, rollSpeed: 0.15,
    depthOfField: 0.65, particles: 0.3, sparkle: 0.7, glow: 0.8, brightness: 1,
    vignette: 0.3, grain: 0.06, mouseInteraction: true, mouseStrength: 1,
    pulseOnClick: true, intro: true, lightMode: true, dpr: 0.85
  },
  'lightfall': {
    colors: ['#421a4f', '#8b5cf6', '#60a5fa'], speed: 0.2, streakCount: 6,
    streakWidth: 0.8, streakLength: 1.4, glow: 0.8, density: 0.7, twinkle: 0.5,
    zoom: 2.4, backgroundGlow: 0, headGlow: 0.7, depth: 0.8, bloom: 0.3,
    opacity: 0.65, mouseInteraction: true, mouseStrength: 0.3, holdToWarp: false,
    intro: true, lightMode: true, dpr: 1.5
  }
};

function mountBackground(container, id) {
  const props = BACKGROUND_PROPS[id] || BACKGROUND_PROPS.lightfall;
  if (id === 'beams-ember') return mountBeams(container, props);
  if (id === 'ghost-fibers-ember') return mountGhostFibers(container, props);
  return mountLightfall(container, props);
}

export function renderAccountPanel(container, close) {
  const s = getState();
  const managing = Boolean(s.user);
  const canManageAccounts = s.user?.role === 'ADMIN';

  const form = { name: '', email: '', password: '' };
  let success = '';
  try {
    const created = window.sessionStorage.getItem(ACCOUNT_CREATED_FLAG);
    if (created) {
      success = `Kontot '${created}' har skapats. Logga in med det nya kontot eller logga in som administratör.`;
      window.sessionStorage.removeItem(ACCOUNT_CREATED_FLAG);
    }
  } catch { /* ignore */ }
  let users = [];
  let projectOptions = [];
  let savingUserId = null;
  let error = '';
  let busy = false;
  let background = getStoredBackground();
  let bgCleanup = null;
  let disposed = false;

  function formHtml() {
    return `
      <form id="account-form" class="account-form">
        ${(managing || s.setupRequired) ? `<label>Namn<input class="form-input" id="af-name" value="${esc(form.name)}" required maxlength="100" autocomplete="name" /></label>` : ''}
        <label>E-post<input class="form-input" id="af-email" type="email" value="${esc(form.email)}" required autocomplete="${managing || s.setupRequired ? 'off' : 'username'}" /></label>
        <label>Lösenord<input class="form-input" id="af-password" type="password" value="${esc(form.password)}" required autocomplete="${managing || s.setupRequired ? 'new-password' : 'current-password'}" /></label>
        ${managing ? `<p class="account-hint">Nytt konto skapas med roll Säljare. Logga ut, logga in som administratör och ändra roll i listan ovan.</p>` : ''}
        ${(error || s.error) ? `<p role="alert" class="account-error">${esc(error || s.error)}</p>` : ''}
        ${success ? `<p role="status">${esc(success)}</p>` : ''}
        <button class="btn btn-primary" type="submit" id="af-submit" ${busy ? 'disabled' : ''}>${busy ? 'Vänta…' : managing ? 'Skapa konto' : s.setupRequired ? 'Skapa konto och fortsätt' : 'Logga in'}</button>
      </form>`;
  }

  function usersHtml() {
    if (!managing || !canManageAccounts) return '';
    return `
      <h3>Konton och åtkomst</h3>
      <ul class="account-users">${users.map((account) => `
        <li>
          <span class="account-user-identity">${esc(account.name)}<small>${esc(account.email || account.username)}</small></span>
          <label>Roll
            <select class="form-select" data-user-role="${account.id}" ${account.id === s.user.id || savingUserId === account.id ? 'disabled' : ''}>
              ${ROLE_IDS.map((id) => `<option value="${id}" ${account.role === id ? 'selected' : ''}>${ROLE_NAMES[id]}</option>`).join('')}
            </select>
          </label>
          <label>Projektåtkomst
            <select class="form-select account-project-select" data-user-projects="${account.id}" multiple aria-label="Projektåtkomst för ${esc(account.name)}" ${savingUserId === account.id ? 'disabled' : ''}>
              ${projectOptions.map((project) => `<option value="${project.id}" ${(account.projectIds || []).includes(project.id) ? 'selected' : ''}>${esc(project.name)}</option>`).join('')}
            </select>
          </label>
        </li>`).join('')}</ul>
      <p class="account-scope-hint">Projektägare behåller sin åtkomst. Övrig projektåtkomst följer de valda medlemskapen.</p>
      <h3>Nytt konto</h3>`;
  }

  function switchRoleHtml() {
    if (!managing || s.user.role !== 'ADMIN') return '';
    return `
      <div class="account-switch-role">
        <h3>Byt roll (demo)</h3>
        <p class="account-switch-hint">Klicka för att se appen som en annan roll.</p>
        <div class="switch-role-buttons">
          ${Object.entries(ROLE_NAMES).map(([id, label]) => `<button class="btn ${s.user.role === id ? 'btn-primary' : 'btn-secondary'}" data-switch-role="${id}" ${s.user.role === id ? 'disabled' : ''}>${label}</button>`).join('')}
        </div>
      </div>`;
  }

  function backgroundPickerHtml() {
    if (managing) return '';
    return `
      <label class="login-background-picker">
        <span><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Testa bakgrund</span>
        <select id="background-picker" aria-label="Testa bakgrund">
          ${BACKGROUND_OPTIONS.map((option) => `<option value="${option.id}" ${background === option.id ? 'selected' : ''}>${option.label}</option>`).join('')}
        </select>
        <small>Sparas lokalt</small>
      </label>`;
  }

  function buildAndMount() {
    if (disposed) return;
    if (bgCleanup) { bgCleanup(); bgCleanup = null; }
    container.innerHTML = `
      <div class="${managing ? 'modal-overlay' : 'account-gate'}" id="account-gate">
        ${!managing ? '<div class="login-background" id="login-background" aria-hidden="true"></div>' : ''}
        <section class="modal-card account-card" role="${managing ? 'dialog' : 'presentation'}" aria-modal="${managing ? 'true' : 'false'}" aria-label="${managing ? 'Konton' : 'Inloggning'}" id="account-card">
          <div class="modal-header">
            <h2>${managing ? 'Konton' : s.setupRequired ? 'Skapa administratörskonto' : 'Logga in'}</h2>
            ${managing ? '<button class="btn btn-icon" id="account-close" aria-label="Stäng konton">×</button>' : ''}
          </div>
          <div class="modal-body">
            ${!managing ? `<p class="account-intro">${s.setupRequired ? 'Skapa det första administratörskontot för ZupaViz. Därefter kan du lägga till användare och tilldela roller.' : 'ZupaViz · Din projektplan och sparade vy.'}</p>` : ''}
            ${managing ? `<p>Inloggad som ${esc(s.user.name)} · ${ROLE_NAMES[s.user.role] || ''}</p>
              <button class="btn btn-secondary" id="account-logout">Logga ut</button>
              ${switchRoleHtml()}` : ''}
            ${(!managing || canManageAccounts) ? `<div>${usersHtml()}</div>${formHtml()}` : ''}
          </div>
        </section>
        ${backgroundPickerHtml()}
      </div>`;
    wireEvents();
    if (!managing) {
      const bgEl = container.querySelector('#login-background');
      bgCleanup = mountBackground(bgEl, background);
    }
  }

  function refresh() {
    buildAndMount();
  }

  function wireEvents() {
    const overlay = container.querySelector('#account-gate');
    const card = container.querySelector('#account-card');
    if (managing) {
      overlay?.addEventListener('click', (e) => { if (e.target === overlay) close(); });
      card?.addEventListener('click', (e) => e.stopPropagation());
      container.querySelector('#account-close')?.addEventListener('click', () => close());
    }

    const form = container.querySelector('#account-form');
    if (form) {
      const nameInput = container.querySelector('#af-name');
      const emailInput = container.querySelector('#af-email');
      const passwordInput = container.querySelector('#af-password');
      nameInput?.addEventListener('input', (e) => { form.name = e.target.value; });
      emailInput?.addEventListener('input', (e) => { form.email = e.target.value; });
      passwordInput?.addEventListener('input', (e) => { form.password = e.target.value; });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        busy = true; error = ''; success = '';
        refresh();
        const payload = { name: form.name, email: form.email, password: form.password };
        if (managing) {
          // Self-creation: the new account signs in as SALJARE and the admin
          // session is lost (the client SDK cannot create other users' sessions).
          // Sign out + reload so the gate reopens from a clean state.
          try {
            await api.createUser(payload);
            try { window.sessionStorage.setItem(ACCOUNT_CREATED_FLAG, payload.name); } catch { /* ignore */ }
            await api.logout();
            window.location.reload();
          } catch (err) {
            error = err.message; busy = false; refresh();
          }
          return;
        }
        try {
          if (s.setupRequired) {
            // First run: setupFirstUser signs out by design — log straight in.
            await api.setup(payload);
            await api.login({ email: payload.email, password: payload.password });
          } else {
            await api.login({ email: payload.email, password: payload.password });
          }
          await loadSession();
        } catch (err) {
          error = err.message;
        }
        busy = false;
        refresh();
      });
    }

    container.querySelectorAll('[data-switch-role]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        busy = true; error = '';
        refresh();
        try {
          await api.switchRole(btn.dataset.switchRole);
          window.location.reload();
        } catch (err) {
          error = err.message; busy = false; refresh();
        }
      });
    });

    container.querySelector('#account-logout')?.addEventListener('click', async () => {
      await api.logout();
      window.location.reload();
    });

    container.querySelectorAll('[data-user-role]').forEach((sel) => {
      sel.addEventListener('change', async (e) => {
        const userId = sel.dataset.userRole;
        savingUserId = userId; error = ''; refresh();
        try {
          await api.updateUserRole(userId, e.target.value);
          users = users.map((account) => account.id === userId ? { ...account, role: e.target.value } : account);
        } catch (err) {
          error = err.message;
        } finally {
          savingUserId = null; refresh();
        }
      });
    });

    container.querySelectorAll('[data-user-projects]').forEach((sel) => {
      sel.addEventListener('change', async (e) => {
        const userId = sel.dataset.userProjects;
        const projectIds = Array.from(sel.options).filter((o) => o.selected).map((o) => o.value);
        savingUserId = userId; error = ''; refresh();
        try {
          await api.setUserProjects(userId, projectIds);
          users = users.map((account) => account.id === userId ? { ...account, projectIds } : account);
        } catch (err) {
          error = err.message;
        } finally {
          savingUserId = null; refresh();
        }
      });
    });

    container.querySelector('#background-picker')?.addEventListener('change', (e) => {
      background = e.target.value;
      try { window.localStorage.setItem(BACKGROUND_STORAGE_KEY, background); } catch { /* ignore */ }
      refresh();
    });
  }

  buildAndMount();
  if (managing && canManageAccounts) {
    Promise.all([api.getUsers(), api.getProjectOptions()])
      .then(([accounts, projects]) => { users = accounts; projectOptions = projects; refresh(); })
      .catch((err) => { error = err.message; refresh(); });
  }

  return {
    unmount() {
      disposed = true;
      if (bgCleanup) { bgCleanup(); bgCleanup = null; }
    }
  };
}

// Gate shown when not signed in — full-page login gate.
export function renderAccountGate(root) {
  const mount = renderAccountPanel(root, () => {});
  return () => mount.unmount();
}
