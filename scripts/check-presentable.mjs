// CDP-check: presenterbar version. Verifierar att appen laddar, inloggning
// fungerar, Gantt-vyn renderas, och att tabbarna stämmer per roll.
// Kör: node scripts/check-presentable.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9338;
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

const setVal = (labelText, value) => `(() => {
  const label = [...document.querySelectorAll('.account-card label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(labelText)}));
  if (!label) throw new Error('label saknas: ' + ${JSON.stringify(labelText)});
  const input = label.querySelector('input');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
})()`;

async function login(cdp, username, password) {
  await cdp.eval(setVal('Användarnamn', username));
  await cdp.eval(setVal('Lösenord', password));
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.account-card button')].find(x => x.textContent.includes('Logga in')); if (!b) throw new Error('logga in-knapp saknas'); b.click(); })()`);
  let loggedIn = false;
  for (let i = 0; i < 30 && !loggedIn; i++) {
    loggedIn = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
    if (!loggedIn) await wait(500);
  }
  if (!loggedIn) fail(`inloggning misslyckades för ${username}`);
}

async function logout(cdp) {
  // Logga ut via API så nästa inloggning startar friskt.
  await cdp.eval(`fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'ProjectPlanningHub' } }).catch(() => {})`);
  await cdp.send('Page.navigate', { url: APP });
  let ready = false;
  for (let i = 0; i < 40 && !ready; i++) {
    ready = await cdp.eval(`!!document.querySelector('.account-card')`).catch(() => false);
    if (!ready) await wait(500);
  }
  if (!ready) fail('login-skärmen kom inte tillbaka efter logout');
  await wait(500);
}

const visibleTabs = () => `[...document.querySelectorAll('.nav-tab-btn')].map(t => t.textContent.trim())`;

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

  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await cdp.eval(`!!(document.querySelector('.nav-tab-btn') || document.querySelector('.account-card'))`).catch(() => false);
    if (!ready) await wait(500);
  }
  if (!ready) fail('app did not load');
  await wait(800);

  const needsAuth = await cdp.eval(`!!document.querySelector('.account-card')`);
  if (!needsAuth) fail('förväntade mig login-skärmen (seed-användare finns)');
  log('APP LADDAD: login-skärm visas');

  // --- VD: alla fyra tabbar + Gantt renderas ---
  await login(cdp, 'vd1', 'vd123');
  await wait(1200);
  const vdTabs = await cdp.eval(visibleTabs());
  log(`VD tabbar: ${JSON.stringify(vdTabs)}`);
  for (const t of ['Portfölj', 'Plan', 'Resurser', 'Management']) {
    if (!vdTabs.includes(t)) fail(`VD saknar tabben ${t}`);
  }
  // Gantt-vyn ska ha staplar (bars) — navigera först till Plan-tabben
  await cdp.eval(`(() => { const t = [...document.querySelectorAll('.nav-tab-btn')].find(x => x.textContent.trim() === 'Plan'); if (!t) throw new Error('Plan-tabben saknas'); t.click(); })()`);
  await wait(1500);
  const ganttBars = await cdp.eval(`document.querySelectorAll('.gantt-bar-item, .gantt-milestone-diamond').length`);
  log(`Gantt-element: ${ganttBars}`);
  if (ganttBars === 0) fail('Gantt-vyn renderade inga staplar/milstolpar');
  log('VD OK: alla tabbar + Gantt renderas');

  // --- CHEF: alla fyra tabbar ---
  await logout(cdp);
  await login(cdp, 'chef', 'chef123');
  await wait(1000);
  const chefTabs = await cdp.eval(visibleTabs());
  log(`CHEF tabbar: ${JSON.stringify(chefTabs)}`);
  for (const t of ['Portfölj', 'Plan', 'Resurser', 'Management']) {
    if (!chefTabs.includes(t)) fail(`CHEF saknar tabben ${t}`);
  }
  log('CHEF OK: alla tabbar');

  // --- PROJEKTLEDARE: Portfölj, Plan, Management (inga Resurser) ---
  await logout(cdp);
  await login(cdp, 'pl1', 'pl123');
  await wait(1000);
  const plTabs = await cdp.eval(visibleTabs());
  log(`PL tabbar: ${JSON.stringify(plTabs)}`);
  for (const t of ['Portfölj', 'Plan', 'Management']) {
    if (!plTabs.includes(t)) fail(`PL saknar tabben ${t}`);
  }
  if (plTabs.includes('Resurser')) fail('PL ska inte se Resurser-tabben');
  log('PL OK: Portfölj/Plan/Management, ingen Resurser');

  // --- SALJARE: Portfölj, Plan (inga Resurser/Management) ---
  await logout(cdp);
  await login(cdp, 'saljare', 'saljare123');
  await wait(1000);
  const salTabs = await cdp.eval(visibleTabs());
  log(`SALJARE tabbar: ${JSON.stringify(salTabs)}`);
  for (const t of ['Portfölj', 'Plan']) {
    if (!salTabs.includes(t)) fail(`SALJARE saknar tabben ${t}`);
  }
  if (salTabs.includes('Resurser')) fail('SALJARE ska inte se Resurser-tabben');
  if (salTabs.includes('Management')) fail('SALJARE ska inte se Management-tabben');
  log('SALJARE OK: Portfölj/Plan, ingen Resurser/Management');

  log('ALLA CHECKS OK (presenterbar version: laddning, inloggning, Gantt, tabbar per roll)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
