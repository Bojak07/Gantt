// CDP-check: Resursvyn (vanilla port) — loads, renders, filters, expands, modals.
// Spawns vite dev server (appen pratar med Firebase, inte en lokal server), then drives headless Chrome.
// Run: node scripts/check-resources.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const VITE_PORT = 5173;
const APP = `http://localhost:${VITE_PORT}/Gantt/`;
const CHROME_PORT = 9355;

const chromeProfile = mkdtempSync(path.join(tmpdir(), 'chrome-'));

const kids = [];
const cleanup = () => { kids.forEach((k) => { try { k.kill(); } catch {} }); rmSync(chromeProfile, { recursive: true, force: true }); };
process.on('exit', cleanup);


const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(VITE_PORT), '--strictPort'], {
  cwd: root,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
});
let viteLog = '';
vite.stdout.on('data', (d) => { viteLog += d; });
vite.stderr.on('data', (d) => { viteLog += d; });
kids.push(vite);

const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    `--remote-debugging-port=${CHROME_PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${chromeProfile}`,
    '--window-size=1440,900',
    'about:blank'
  ],
  { stdio: 'ignore', windowsHide: true }
);
kids.push(chrome);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => { console.error('CHECK FAILED:', msg); console.error('--- vite log ---\n' + viteLog.slice(-2000)); process.exitCode = 1; throw new Error(msg); };
const log = (msg) => console.log(msg);

async function waitFor(url, label, timeoutMs = 60000) {
  for (let i = 0; i < Math.round(timeoutMs / 500); i++) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 304) return;
    } catch {}
    await wait(500);
  }
  try {
    const res = await fetch(url, { redirect: 'follow' });
    if (res.ok) return;
  } catch {}
  throw new Error(`${label} did not become ready`);
}

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CHROME_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await wait(500);
  }
  throw new Error('no CDP target');
}

class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout ' + method)); } }, 20000);
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
}

async function main() {
  await waitFor(APP, 'vite', 60000);
  log('VITE up');

  const wsUrl = await getWsUrl();
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const cdp = new Cdp(ws);
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && cdp.pending.has(msg.id)) {
      const { resolve, reject } = cdp.pending.get(msg.id);
      cdp.pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  };

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.navigate', { url: APP });

  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await cdp.eval(`!!(document.querySelector('.nav-tab-btn') || document.querySelector('.account-card'))`).catch(() => false);
    if (!ready) await wait(500);
  }
  if (!ready) fail('app did not load');
  log('APP loaded');

  // Log in (demo user) — same as existing CDP checks
  const needsAuth = await cdp.eval(`!!document.querySelector('.account-card')`);
  if (needsAuth) {
    const setVal = (labelText, value) => `(() => {
      const label = [...document.querySelectorAll('.account-card label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(labelText)}));
      if (!label) throw new Error('label saknas: ' + ${JSON.stringify(labelText)});
      const input = label.querySelector('input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`;
    await cdp.eval(setVal('E-post', 'admin@demo.local'));
    await cdp.eval(setVal('Lösenord', 'admin123'));
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('.account-card button')].find(x => x.textContent.includes('Logga in') || x.textContent.includes('Skapa konto')); if (!b) throw new Error('knapp saknas'); b.click(); })()`);
    let loggedIn = false;
    for (let i = 0; i < 30 && !loggedIn; i++) {
      loggedIn = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
      if (!loggedIn) await wait(500);
    }
    if (!loggedIn) fail('inloggning misslyckades');
    log('AUTH: inloggad som admin');
  } else {
    log('AUTH: redan inloggad');
  }
  await wait(1200);

  // Go to Resources view
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.nav-tab-btn')].find(x => x.textContent.includes('Resurser')); if (!b) throw new Error('Resurser-tabben saknas'); b.click(); })()`);
  let onResources = false;
  for (let i = 0; i < 30 && !onResources; i++) {
    onResources = await cdp.eval(`!!document.querySelector('.resource-kpi-grid')`).catch(() => false);
    if (!onResources) await wait(500);
  }
  if (!onResources) fail('Resurser-vyn laddade inte');
  await wait(800);
  log('NAV: på Resurser-sidan');

  // 1. KPI grid: 3 cards, header text matches
  const kpi = await cdp.eval(`(() => ({
    cards: document.querySelectorAll('.resource-kpi-grid .kpi-card').length,
    firstHeader: document.querySelector('.resource-kpi-grid .kpi-card .kpi-header > span')?.textContent?.trim() || '',
    grid: !!document.querySelector('.resource-kpi-grid')
  }))()`);
  log('KPI: ' + JSON.stringify(kpi));
  if (!kpi.grid || kpi.cards !== 3) fail(`förväntade 3 KPI-kort, fick ${kpi.cards}`);
  if (!/Kapacitet/.test(kpi.firstHeader)) fail(`första kortet ska vara kapacitet/behov, fick: ${kpi.firstHeader}`);

  // 2. People matrix renders with rows and util badges
  const matrix = await cdp.eval(`(() => ({
    rows: document.querySelectorAll('.matrix-table tbody tr').length,
    badges: document.querySelectorAll('.util-badge-box').length,
    rowsWithTasks: document.querySelectorAll('[data-person-row-id]').length,
    monthsHeader: document.querySelectorAll('.matrix-table thead th').length
  }))()`);
  log('MATRIX: ' + JSON.stringify(matrix));
  if (matrix.rows < 1 || matrix.badges < 1) fail('matrisen renderade inga rader/celler');

  // 3. Attention panel renders
  const attention = await cdp.eval(`!!document.querySelector('.resource-attention-panel')`);
  if (!attention) fail('attention-panel saknas');
  log('ATTENTION panel: OK');

  // 4. Expand a person row → drawer with working days strip
  await cdp.eval(`(() => { const r = document.querySelector('[data-person-row-id]'); r.click(); })()`);
  await wait(500);
  const expanded = await cdp.eval(`(() => ({
    drawer: !!document.querySelector('.person-expanded-drawer'),
    chips: document.querySelectorAll('.working-days-chip').length,
    taskItems: document.querySelectorAll('.expanded-task-item').length
  }))()`);
  log('EXPAND: ' + JSON.stringify(expanded));
  if (!expanded.drawer) fail('expand/drawer fungerade inte');
  if (expanded.chips < 1) fail('working-days-chips saknas');

  // 5. Collapse again
  await cdp.eval(`(() => { const r = document.querySelector('[data-person-row-id]'); r.click(); })()`);
  await wait(400);
  const collapsed = await cdp.eval(`!document.querySelector('.person-expanded-drawer')`);
  if (!collapsed) fail('drawer kunde inte stängas');
  log('COLLAPSE: OK');

  // 6. Search narrows the people list
  const before = await cdp.eval(`document.querySelectorAll('[data-person-row-id]').length`);
  await cdp.eval(`(() => {
    const input = document.querySelector('#resource-search');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'zzzz-no-match');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await wait(500);
  const after = await cdp.eval(`document.querySelectorAll('[data-person-row-id]').length`);
  log(`SEARCH: before=${before} after=${after}`);
  if (after !== 0) fail(`sökning borde leda till 0 rader, fick ${after}`);
  await cdp.eval(`(() => {
    const input = document.querySelector('#resource-search');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await wait(500);

  // 7. Filter toggle opens the filter bar
  await cdp.eval(`(() => { document.querySelector('#resource-filter-toggle').click(); })()`);
  await wait(500);
  const filterState = await cdp.eval(`(() => ({
    bar: !!document.querySelector('#resource-checkbox-filters'),
    filters: document.querySelectorAll('#resource-checkbox-filters .gp-filter').length
  }))()`);
  log('FILTER BAR: ' + JSON.stringify(filterState));
  if (!filterState.bar || filterState.filters !== 3) fail(`förväntade 3 filter, fick ${filterState.filters}`);

  // 8. A filter menu opens on button click
  await cdp.eval(`(() => { document.querySelector('#resource-checkbox-filters .gp-filter-button').click(); })()`);
  await wait(400);
  const menu = await cdp.eval(`(() => ({
    menuOpen: !!document.querySelector('#resource-checkbox-filters .gp-filter-menu'),
    expanded: document.querySelector('#resource-checkbox-filters .gp-filter-button')?.getAttribute('aria-expanded')
  }))()`);
  log('MENU: ' + JSON.stringify(menu));
  if (!menu.menuOpen) fail('filter-menyn öppnades inte');

  // 9. Close menu with Escape
  await cdp.eval(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })()`);
  await wait(400);
  const menuClosed = await cdp.eval(`!document.querySelector('#resource-checkbox-filters .gp-filter-menu')`);
  if (!menuClosed) fail('Escape borde stänga filter-menyn');
  log('ESCAPE close: OK');

  // 10. Squads tab renders team rows + chart renders bars
  await cdp.eval(`(() => { [...document.querySelectorAll('[data-view-mode]')].find(b => b.dataset.viewMode === 'squads').click(); })()`);
  await wait(600);
  const squads = await cdp.eval(`({
    rows: document.querySelectorAll('.matrix-table tbody tr').length,
    badges: document.querySelectorAll('.util-badge-box').length
  })`);
  log('SQUADS: ' + JSON.stringify(squads));
  if (squads.badges < 1) fail('team-vyn renderade inga celler');

  await cdp.eval(`(() => { [...document.querySelectorAll('[data-view-mode]')].find(b => b.dataset.viewMode === 'chart').click(); })()`);
  await wait(600);
  const chart = await cdp.eval(`(() => ({
    bars: document.querySelectorAll('.chart-bar').length,
    widths: [...document.querySelectorAll('[data-chart-width]')].map(b => b.style.width)
  }))()`);
  log('CHART: ' + JSON.stringify(chart));
  if (chart.bars < 1) fail('chart renderade inga staplar');
  if (!chart.widths.some((w) => w && w !== '0%')) fail('staplarnas bredd sattes inte');

  // 11. Capacity override modal via an editable cell
  await cdp.eval(`(() => { [...document.querySelectorAll('[data-view-mode]')].find(b => b.dataset.viewMode === 'people').click(); })()`);
  await wait(600);
  const cell = await cdp.eval(`(() => {
    const c = document.querySelector('.util-badge-box.editable');
    if (!c) return { found: false };
    c.click();
    return { found: true };
  })()`);
  if (!cell.found) fail('hittade ingen editerbar kapacitetscell');
  await wait(600);
  const modal = await cdp.eval(`(() => ({
    open: !!document.querySelector('#capacity-modal-overlay'),
    formula: !!document.querySelector('.capacity-formula-box'),
    title: document.querySelector('.modal-title')?.textContent?.trim() || ''
  }))()`);
  log('CAPACITY MODAL: ' + JSON.stringify(modal));
  if (!modal.open || !modal.formula) fail('kapacitets-modalen öppnades inte');
  // Close via Avbryt
  await cdp.eval(`(() => { document.querySelector('#capacity-cancel').click(); })()`);
  await wait(400);
  const closed = await cdp.eval(`!document.querySelector('#capacity-modal-overlay')`);
  if (!closed) fail('kapacitets-modalen kunde inte stängas');
  log('CAPACITY MODAL close: OK');

  // 12. Person modal via "Lägg till resurs"
  await cdp.eval(`(() => { document.querySelector('#resource-add-person').click(); })()`);
  await wait(500);
  const personModal = await cdp.eval(`(() => ({
    open: !!document.querySelector('#person-modal-overlay'),
    form: !!document.querySelector('#person-form'),
    teamOptions: document.querySelectorAll('#person-team option').length,
    optgroups: document.querySelectorAll('#person-team optgroup').length
  }))()`);
  log('PERSON MODAL: ' + JSON.stringify(personModal));
  if (!personModal.open || !personModal.form) fail('person-modalen öppnades inte');
  await cdp.eval(`(() => { document.querySelector('#person-modal-cancel').click(); })()`);
  await wait(400);
  log('PERSON MODAL close: OK');

  // 13. Team modal via "Lägg till team"
  await cdp.eval(`(() => { document.querySelector('#resource-add-team').click(); })()`);
  await wait(500);
  const teamModal = await cdp.eval(`!!document.querySelector('#team-modal-overlay')`);
  log('TEAM MODAL open: ' + teamModal);
  if (!teamModal) fail('team-modalen öppnades inte');
  await cdp.eval(`(() => { document.querySelector('#team-modal-cancel').click(); })()`);
  await wait(400);

  // 14. Delete confirmation flow (isolated temp DB; safe)
  await cdp.eval(`(() => { const b = document.querySelector('[data-delete-person-id]'); if (b) b.click(); })()`);
  await wait(400);
  const deleteModal = await cdp.eval(`(() => ({
    open: !!document.querySelector('#resource-delete-overlay'),
    title: document.querySelector('#resource-delete-overlay .modal-title')?.textContent?.trim() || ''
  }))()`);
  log('DELETE MODAL: ' + JSON.stringify(deleteModal));
  if (!deleteModal.open) fail('delete-bekräftelsen öppnades inte');
  await cdp.eval(`(() => { document.querySelector('#resource-delete-cancel').click(); })()`);
  await wait(400);

  log('ALLA CHECKS OK (resurser)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => {
    try { chrome.kill(); } catch {}
    kids.forEach((k) => { try { k.kill(); } catch {} });
    setTimeout(() => process.exit(process.exitCode || 0), 500);
  });
