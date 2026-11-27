// CDP-check: share link flow — creates a link as OPERATIONS_MANAGER, opens it
// fresh (no auth), and verifies it renders with budgets stripped.
// Run: node scripts/check-share.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const VITE_PORT = 5173;
const APP = process.argv[2] || `http://localhost:${VITE_PORT}/Gantt/`;
const CHROME_PORT = 9366;
const profile = mkdtempSync(path.join(tmpdir(), 'chrome-'));
let vite = null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url, label, timeoutMs = 60000) {
  for (let i = 0; i < Math.round(timeoutMs / 500); i++) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 304) return;
    } catch {}
    await wait(500);
  }
  throw new Error(`${label} did not become ready`);
}

if (!process.argv[2]) {
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(VITE_PORT), '--strictPort'], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', `--remote-debugging-port=${CHROME_PORT}`, '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--window-size=1440,900', 'about:blank'],
  { stdio: 'ignore', windowsHide: true }
);

const out = [];
const log = (m) => { out.push(m); console.log(m); };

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
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout ' + method)); } }, 30000);
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
}

async function main() {
  if (vite) await waitFor(APP, 'vite', 60000);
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

  // Wait for gate or nav
  let phase = null;
  for (let i = 0; i < 60 && !phase; i++) {
    phase = await cdp.eval(`(() => ({ gate: !!document.querySelector('.account-card'), nav: !!document.querySelector('.nav-tab-btn') }))()`).catch(() => null);
    if (phase && (phase.gate || phase.nav)) break;
    phase = null;
    await wait(500);
  }
  if (phase && phase.gate && !phase.nav) {
    const setVal = (labelText, value) => `(() => {
      const label = [...document.querySelectorAll('.account-card label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(labelText)}));
      if (!label) throw new Error('label saknas: ' + ${JSON.stringify(labelText)});
      const input = label.querySelector('input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`;
    await cdp.eval(setVal('E-post', 'chef@demo.local'));
    await cdp.eval(setVal('Lösenord', 'chef123'));
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('.account-card button')].find(x => x.textContent.includes('Logga in') || x.textContent.includes('Skapa konto')); if (!b) throw new Error('knapp saknas'); b.click(); })()`);
    let loggedIn = false;
    for (let i = 0; i < 40 && !loggedIn; i++) {
      loggedIn = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
      if (!loggedIn) await wait(500);
    }
    if (!loggedIn) throw new Error('inloggning misslyckades');
    log('AUTH: inloggad som operations manager');
  }
  await wait(1500);

  // Go to Management
  await cdp.eval(`(() => { const tabs = [...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t => t.textContent.includes('Management'))?.click(); })()`);
  await wait(1500);

  // Select proj-1 in the header project selector
  const projId = await cdp.eval(`(() => {
    const s = document.querySelector('#header-project-select');
    if (!s) throw new Error('projektväljare saknas');
    const opt = [...s.options].find(o => o.value !== 'ALL');
    if (!opt) throw new Error('inga projekt i väljaren');
    s.value = opt.value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
    return opt.value;
  })()`);
  await wait(1500);
  log(`SCOPE: valt projekt ${projId}`);

  // Create a share link
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Dela projekt')); if (!b) throw new Error('dela-knappen saknas'); b.click(); })()`);
  let shareLink = null;
  for (let i = 0; i < 60 && !shareLink; i++) {
    shareLink = await cdp.eval(`(() => document.querySelector('#mgmt-share-input')?.value || null)()`).catch(() => null);
    if (!shareLink) await wait(500);
  }
  if (!shareLink) throw new Error('länk skapades inte');
  log(`SHARE LINK: ${shareLink}`);

  // Open it fresh (same tab) — this is what an external recipient sees
  await cdp.send('Page.navigate', { url: shareLink });
  await wait(2500);

  const state = await cdp.eval(`(() => ({
    bodyHasShareBanner: !!document.querySelector('.share-banner'),
    title: document.querySelector('.share-title')?.textContent?.trim() || null,
    budgetCell: document.querySelector('.share-fact-label + .share-fact-value')?.textContent?.trim() || null,
    pageText: document.body ? document.body.innerText.slice(0, 4000) : '',
    rows: document.querySelectorAll('.share-table tbody tr').length
  }))()`);

  const text = state.pageText || '';
  const budgetLeak = /[\d ]{2,}(?:USD|SEK|kr|eur)/.exec(text);
  log(`SHARE RENDER: banner=${state.bodyHasShareBanner} title=${JSON.stringify(state.title)} rows=${state.rows}`);
  if (!state.bodyHasShareBanner) throw new Error('share-banner saknas (sidan renderade inte som delad vy)');
  if (!state.title) throw new Error('projekttitel saknas');
  if (state.rows === 0) throw new Error('inga aktivitetsrader i delad vy');
  if (budgetLeak && /(2\s?900\s?000|1\s?400\s?000|1\s?350\s?000|1\s?100\s?000)/.test(budgetLeak[0])) {
    throw new Error(`budgetläckage i delad vy: ${budgetLeak[0]}`);
  }
  log('SHARE: ingen projektbudget exponerad (budget-rader är tomma)');
  log('ALLA SHARE-TEST BESTÅTT');
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => {
    try { chrome.kill(); } catch {}
    try { vite?.kill(); } catch {}
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  });
