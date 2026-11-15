// CDP-check: mäter kontomodalens geometri per roll (topp klippas?).
// Kör: node scripts/check-account-modal.mjs [url] [bredd,höjd]
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const SIZE = process.argv[3] || '1440,900';
const PORT = 9339;
const profile = mkdtempSync(path.join(tmpdir(), 'chrome-'));

const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profile}`,
    `--window-size=${SIZE}`,
    'about:blank'
  ],
  { stdio: 'ignore', windowsHide: true }
);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log(msg);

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
  for (let i = 0; i < 30; i++) {
    if (await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false)) return;
    await wait(500);
  }
  throw new Error('inloggning misslyckades');
}

async function logout(cdp) {
  await cdp.eval(`fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'ProjectPlanningHub' } }).catch(() => {})`);
  await cdp.send('Page.navigate', { url: APP });
  for (let i = 0; i < 40; i++) {
    if (await cdp.eval(`!!document.querySelector('.account-card')`).catch(() => false)) return;
    await wait(500);
  }
  throw new Error('login-skärmen kom inte tillbaka');
}

const measure = `(() => {
  const card = document.querySelector('.modal-card.account-card');
  if (!card) return { error: 'card saknas' };
  const cs = getComputedStyle(card);
  const r = card.getBoundingClientRect();
  const header = card.querySelector('.modal-header');
  const hr = header ? header.getBoundingClientRect() : null;
  const body = card.querySelector('.modal-body');
  const br = body ? body.getBoundingClientRect() : null;
  const closeBtn = card.querySelector('.modal-header .btn-icon');
  const cr = closeBtn ? closeBtn.getBoundingClientRect() : null;
  return {
    viewport: { w: innerWidth, h: innerHeight },
    card: { top: r.top, bottom: r.bottom, height: r.height, scrollHeight: card.scrollHeight, clientHeight: card.clientHeight, overflow: cs.overflow, maxHeight: cs.maxHeight },
    header: hr ? { top: hr.top, bottom: hr.bottom } : null,
    body: br ? { top: br.top, bottom: br.bottom, scrollHeight: body.scrollHeight, clientHeight: body.clientHeight } : null,
    closeBtn: cr ? { top: cr.top, bottom: cr.bottom, visible: cr.top >= 0 && cr.bottom <= innerHeight } : null
  };
})()`;

async function openAccountPanel(cdp) {
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim().includes('Konto')); if (!b) throw new Error('Konto-knapp saknas'); b.click(); })()`);
  for (let i = 0; i < 20; i++) {
    if (await cdp.eval(`!!document.querySelector('.modal-overlay .modal-card')`).catch(() => false)) return;
    await wait(300);
  }
  throw new Error('kontopanelen öppnade sig inte');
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
  for (let i = 0; i < 60; i++) {
    if (await cdp.eval(`!!(document.querySelector('.nav-tab-btn') || document.querySelector('.account-card'))`).catch(() => false)) break;
    await wait(500);
  }
  await wait(800);

  const roles = [
    ['vd1', 'vd123', 'VD'],
    ['chef', 'chef123', 'CHEF'],
    ['pl1', 'pl123', 'PL'],
    ['saljare', 'saljare123', 'SALJARE']
  ];

  for (const [u, p, label] of roles) {
    await logout(cdp);
    await login(cdp, u, p);
    await wait(1000);
    await openAccountPanel(cdp);
    await wait(400);
    const m = await cdp.eval(measure);
    log(`--- ${label} (${SIZE}) ---`);
    log(JSON.stringify(m, null, 1));
    const clipped = m.closeBtn ? m.closeBtn.top < 0 : (m.header && m.header.top < 0);
    log(clipped ? '>>> TOPP KLIPPAS (stängknapp/header ovanför vyn)' : '>>> topp syns');
  }

  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
