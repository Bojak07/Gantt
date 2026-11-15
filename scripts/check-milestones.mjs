// CDP-check avsnitt 1: milstolpe-status (Ej påbörjad/Klar), grön diamant,
// automatisk regel vid föregångares progress, portfölj-statistik.
// Kör: node scripts/check-milestones.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9334;
const profile = mkdtempSync(path.join(tmpdir(), 'chrome-'));

const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    '--window-size=1440,900',
    'about:blank'
  ],
  { stdio: 'ignore', windowsHide: true }
);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
const log = (msg) => { out.push(msg); console.log(msg); };
const fail = (msg) => { console.error('CHECK FAILED:', msg); process.exitCode = 1; throw new Error(msg); };

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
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

  // Vänta på att appen laddat (huvudapp eller inloggningspanel)
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await cdp.eval(`!!(document.querySelector('.nav-tab-btn') || document.querySelector('.account-card'))`).catch(() => false);
    if (!ready) await wait(500);
  }
  if (!ready) fail('app did not load');
  await wait(1000);

  // --- Inloggning / setup ---
  const needsAuth = await cdp.eval(`!!document.querySelector('.account-card')`);
  if (needsAuth) {
    const isSetup = await cdp.eval(`document.querySelector('.account-card h2')?.textContent?.includes('Skapa administratörskonto') ?? false`);
    log(`AUTH: ${isSetup ? 'setup (skapa admin)' : 'login'}`);
    const setVal = (labelText, value) => `(() => {
      const label = [...document.querySelectorAll('.account-card label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(labelText)}));
      if (!label) throw new Error('label saknas: ' + ${JSON.stringify(labelText)});
      const input = label.querySelector('input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`;
    if (isSetup) await cdp.eval(setVal('Namn', 'Admin'));
    await cdp.eval(setVal('Användarnamn', 'admin'));
    await cdp.eval(setVal('Lösenord', 'adminpass123'));
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('.account-card button')].find(x => x.textContent.includes('Skapa konto') || x.textContent.includes('Logga in')); if (!b) throw new Error('knapp saknas'); b.click(); })()`);
    let loggedIn = false;
    for (let i = 0; i < 30 && !loggedIn; i++) {
      loggedIn = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
      if (!loggedIn) await wait(500);
    }
    if (!loggedIn) fail('inloggning misslyckades');
    log('AUTH: inloggad');
  }

  // --- Plan-vyn: Gantt-diamanter ---
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.trim()==='Plan')?.click(); })()`);
  await wait(1500);
  const diamonds = await cdp.eval(`(() => ({
    done: document.querySelectorAll('.gantt-milestone-diamond.milestone-done').length,
    neutral: document.querySelectorAll('.gantt-milestone-diamond.milestone-neutral').length,
    total: document.querySelectorAll('.gantt-milestone-diamond').length
  }))()`);
  log(`DIAMANDER: ${JSON.stringify(diamonds)}`);
  if (diamonds.total !== 6) fail(`förväntade 6 milstolpediamanter, fick ${diamonds.total}`);
  if (diamonds.done !== 3) fail(`förväntade 3 gröna (DONE) diamanter, fick ${diamonds.done}`);
  if (diamonds.neutral !== 3) fail(`förväntade 3 neutrala diamanter, fick ${diamonds.neutral}`);
  log('DIAMANDER OK: 3 DONE (grön border) + 3 NOT_STARTED (neutral)');

  // --- Tabellvy: "Klart"-kolumn visar status-text för milstolpar ---
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.zoom-btn')].find(x => x.title === 'Visa som tabell'); if (!b) throw new Error('tabell-knapp saknas'); b.click(); })()`);
  await wait(800);
  const tableRows = await cdp.eval(`(() => {
    const rows = [...document.querySelectorAll('.plan-table tbody tr')];
    return rows.map(tr => {
      const name = tr.querySelector('.pt-item-name')?.textContent?.trim() || '';
      const num = tr.querySelector('.pt-num')?.textContent?.trim() || '';
      return { name, num };
    }).filter(r => r.name.startsWith('Milstolpe'));
  })()`);
  log(`TABELL milstolpar: ${JSON.stringify(tableRows)}`);
  const expect = {
    'Milstolpe – Design godkänd': 'Klar',
    'Milstolpe – Betaversion klar': 'Ej påbörjad',
    'Milstolpe – Go-live': 'Ej påbörjad',
    'Milstolpe – Krav godkända': 'Klar',
    'Milstolpe – Betalsystem i drift': 'Ej påbörjad',
    'Milstolpe – Säkerhet godkänd': 'Klar'
  };
  for (const [name, status] of Object.entries(expect)) {
    const row = tableRows.find((r) => r.name === name);
    if (!row) fail(`tabellrad saknas: ${name}`);
    if (row.num !== status) fail(`${name}: förväntade "${status}", fick "${row.num}"`);
  }
  const nonMilestone = await cdp.eval(`(() => {
    const tr = [...document.querySelectorAll('.plan-table tbody tr')].find(t => !t.querySelector('.pt-item-name')?.textContent?.startsWith('Milstolpe'));
    return tr?.querySelector('.pt-num')?.textContent?.trim() || '';
  })()`);
  if (!nonMilestone.endsWith('%')) fail(`icke-milstolpe ska visa %, fick "${nonMilestone}"`);
  log('TABELL OK: milstolpar visar "Klar"/"Ej påbörjad", övriga visar %');

  // --- Portfölj: Milstolpar X/Y ---
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Portfölj'))?.click(); })()`);
  await wait(1000);
  const portfolio = await cdp.eval(`(() => {
    const cards = [...document.querySelectorAll('.project-card')];
    return cards.map(c => {
      const name = c.querySelector('.project-card-name')?.textContent?.trim() || '';
      const meta = [...c.querySelectorAll('.meta-item')].find(m => m.textContent.includes('Milstolpar'));
      return { name, milestones: meta ? meta.querySelector('.meta-value')?.textContent?.trim() : null };
    });
  })()`);
  log(`PORTFÖLJ: ${JSON.stringify(portfolio)}`);
  const expectPortfolio = { 'kundportal': '1/3', 'betalsystem': '1/2', 'moln': '1/1' };
  for (const [frag, val] of Object.entries(expectPortfolio)) {
    const card = portfolio.find((c) => c.name.toLowerCase().includes(frag));
    if (!card) fail(`portfölkort saknas: ${frag}`);
    if (card.milestones !== val) fail(`${frag}: förväntade "Milstolpar ${val}", fick "${card.milestones}"`);
  }
  const fraud = portfolio.find((c) => c.name.toLowerCase().includes('bedrag') || c.name.toLowerCase().includes('fraud') || c.name.toLowerCase().includes('analys'));
  if (fraud && fraud.milestones !== '0/0') fail(`projekt utan milstolpar: förväntade "0/0", fick "${fraud.milestones}"`);
  log('PORTFÖLJ OK: milstolpar-statistik visas per projekt');

  // --- Automatisk regel: föregångares progress → milstolpen DONE ---
  const apiPut = (id, body) => `fetch('/api/projects/work-items/${id}', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ProjectPlanningHub' }, body: JSON.stringify(${JSON.stringify(body)}) }).then(r => r.json())`;
  const apiGet = () => `fetch('/api/projects', { headers: { 'X-Requested-With': 'ProjectPlanningHub' } }).then(r => r.json())`;
  const milestoneStatus = (data, id) => data.flatWorkItems.find((i) => i.id === id)?.milestone_status;

  await cdp.eval(apiPut('item-1-3-2', { progress: 100 }));
  await wait(300);
  let data = await cdp.eval(apiGet());
  log(`REGEL: item-1-3-2 progress=100 → item-1-3-3 = ${milestoneStatus(data, 'item-1-3-3')}`);
  if (milestoneStatus(data, 'item-1-3-3') !== 'DONE') fail('automatisk regel: item-1-3-3 blev inte DONE när föregångaren nådde 100 %');

  await cdp.eval(apiPut('item-1-3-2', { progress: 20 }));
  await wait(300);
  data = await cdp.eval(apiGet());
  log(`REGEL: item-1-3-2 progress=20 → item-1-3-3 = ${milestoneStatus(data, 'item-1-3-3')}`);
  if (milestoneStatus(data, 'item-1-3-3') !== 'NOT_STARTED') fail('automatisk regel: item-1-3-3 återställdes inte till NOT_STARTED');
  log('REGEL OK: DONE vid 100 %, återställs när föregångaren sjunker');

  // --- Manuell status via modalen (bevaras trots att regeln finns) ---
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.trim()==='Plan')?.click(); })()`);
  await wait(1200);
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.zoom-btn')].find(x => x.title === 'Visa som tabell'); if (!b) throw new Error('tabell-knapp saknas'); b.click(); })()`);
  await wait(600);
  // Klicka raden för "Milstolpe – Go-live"
  await cdp.eval(`(() => {
    const tr = [...document.querySelectorAll('.plan-table tbody tr')].find(t => t.querySelector('.pt-item-name')?.textContent?.trim() === 'Milstolpe – Go-live');
    if (!tr) throw new Error('rad saknas: Milstolpe – Go-live');
    tr.click();
  })()`);
  await wait(800);
  const modalState = await cdp.eval(`(() => {
    const modal = document.querySelector('.gp-modal, .modal-card, [role="dialog"]');
    if (!modal) return { error: 'modal saknas' };
    const hasSlider = !!modal.querySelector('input[type="range"]');
    const sel = [...modal.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'NOT_STARTED'));
    return { hasSlider, hasMilestoneSelect: !!sel, selValue: sel?.value || null };
  })()`);
  log(`MODAL: ${JSON.stringify(modalState)}`);
  if (modalState.error) fail(modalState.error);
  if (modalState.hasSlider) fail('progress-slider ska vara dold för milstolpar');
  if (!modalState.hasMilestoneSelect) fail('milstolpestatus-select saknas i modalen');
  if (modalState.selValue !== 'NOT_STARTED') fail(`modalens startvärde förväntades NOT_STARTED, fick ${modalState.selValue}`);

  // Sätt till "Klar" och spara
  await cdp.eval(`(() => {
    const modal = document.querySelector('.gp-modal, .modal-card, [role="dialog"]');
    const sel = [...modal.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'NOT_STARTED'));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, 'DONE');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const form = modal.querySelector('form');
    if (!form) throw new Error('form saknas');
    form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  await wait(1200);
  data = await cdp.eval(apiGet());
  const manualStatus = milestoneStatus(data, 'item-1-4-3');
  log(`MANUELL: item-1-4-3 efter "Klar" i modalen = ${manualStatus}`);
  if (manualStatus !== 'DONE') fail('manuell status "Klar" bevarades inte (regeln ska inte köra vid status-spar)');

  // Verifiera grön diamant i Gantt-vyn
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.zoom-btn')].find(x => x.title === 'Visa som tidslinje'); if (!b) throw new Error('gantt-knapp saknas'); b.click(); })()`);
  await wait(1000);
  const doneCount = await cdp.eval(`document.querySelectorAll('.gantt-milestone-diamond.milestone-done').length`);
  log(`DIAMANDER efter manuell DONE: ${doneCount} gröna`);
  if (doneCount !== 4) fail(`förväntade 4 gröna diamanter efter manuell DONE, fick ${doneCount}`);

  // Återställ till "Ej påbörjad" (seed-tillstånd)
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.zoom-btn')].find(x => x.title === 'Visa som tabell'); if (!b) throw new Error('tabell-knapp saknas'); b.click(); })()`);
  await wait(600);
  await cdp.eval(`(() => {
    const tr = [...document.querySelectorAll('.plan-table tbody tr')].find(t => t.querySelector('.pt-item-name')?.textContent?.trim() === 'Milstolpe – Go-live');
    if (!tr) throw new Error('rad saknas: Milstolpe – Go-live');
    tr.click();
  })()`);
  await wait(800);
  await cdp.eval(`(() => {
    const modal = document.querySelector('.gp-modal, .modal-card, [role="dialog"]');
    const sel = [...modal.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'NOT_STARTED'));
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, 'NOT_STARTED');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const form = modal.querySelector('form');
    form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  })()`);
  await wait(1200);
  data = await cdp.eval(apiGet());
  const restored = milestoneStatus(data, 'item-1-4-3');
  log(`ÅTERSTÄLLD: item-1-4-3 = ${restored}`);
  if (restored !== 'NOT_STARTED') fail('item-1-4-3 återställdes inte till NOT_STARTED');

  log('ALLA CHECKS OK (avsnitt 1: milstolpar)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
