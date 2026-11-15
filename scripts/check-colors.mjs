// CDP-check avsnitt 2: egna färger (accentfärg per användare + automatiska
// projekt-/teamfärger på Gantt-staplarna).
// Kör: node scripts/check-colors.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9335;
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

  // --- Gå till Plan-vyn (tidslinje) ---
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.trim()==='Plan')?.click(); })()`);
  await wait(1500);

  // --- Standardläge: idag-markering röd, staplar färgade per projekt/team ---
  const defaults = await cdp.eval(`(() => {
    const marker = document.querySelector('.today-marker');
    const bars = [...document.querySelectorAll('.gantt-bar-item')];
    const barColors = [...new Set(bars.map(b => getComputedStyle(b).getPropertyValue('--bar-color').trim()))];
    const brackets = [...new Set([...document.querySelectorAll('.gantt-bracket-project')].map(b => getComputedStyle(b).getPropertyValue('--bar-color').trim()))];
    const legend = document.querySelector('.plan-legend')?.textContent || '';
    return {
      todayBg: marker ? getComputedStyle(marker).backgroundColor : null,
      barCount: bars.length,
      barColors,
      bracketColors: brackets,
      legend
    };
  })()`);
  log(`STANDARD: ${JSON.stringify(defaults)}`);
  if (defaults.todayBg !== 'rgb(239, 68, 68)') fail(`idag-markeringen ska vara röd i standardläge, fick ${defaults.todayBg}`);
  if (defaults.barCount < 10) fail(`förväntade många Gantt-staplar, fick ${defaults.barCount}`);
  if (defaults.barColors.length < 3) fail(`staplarna ska ha flera olika projekt/team-färger, fick ${JSON.stringify(defaults.barColors)}`);
  if (!defaults.bracketColors.includes('#4f46e5')) fail(`projekt-klammern ska ha palettens första färg #4f46e5, fick ${JSON.stringify(defaults.bracketColors)}`);
  if (!defaults.legend.includes('Färg = projekt/team')) fail(`legenden ska nämna "Färg = projekt/team", fick "${defaults.legend}"`);
  log('STANDARD OK: röd idag-markering, staplar färgade per projekt/team, legend uppdaterad');

  // --- Öppna inställningspanelen och välj accentfärg (blå) ---
  await cdp.eval(`(() => { const b = document.querySelector('button[aria-label="Inställningar"]'); if (!b) throw new Error('inställningsknapp saknas'); b.click(); })()`);
  await wait(600);
  const panelOpen = await cdp.eval(`!!document.querySelector('.settings-card')`);
  if (!panelOpen) fail('inställningspanelen öppnade inte');
  await cdp.eval(`(() => { const s = document.querySelector('.settings-swatch[title="Blå"]'); if (!s) throw new Error('blå swatch saknas'); s.click(); })()`);
  await wait(800);

  const accentState = await cdp.eval(`(() => {
    const root = getComputedStyle(document.documentElement);
    const marker = document.querySelector('.today-marker');
    const btn = document.querySelector('.btn-primary');
    return {
      primary: root.getPropertyValue('--primary').trim(),
      todayBg: marker ? getComputedStyle(marker).backgroundColor : null,
      btnBg: btn ? getComputedStyle(btn).backgroundColor : null
    };
  })()`);
  log(`ACCENT: ${JSON.stringify(accentState)}`);
  if (accentState.primary !== '#2563eb') fail(`--primary ska bli #2563eb, fick ${accentState.primary}`);
  if (accentState.todayBg !== 'rgb(37, 99, 235)') fail(`idag-markeringen ska bli blå, fick ${accentState.todayBg}`);
  if (accentState.btnBg !== 'rgb(37, 99, 235)') fail(`primärknappen ska bli blå, fick ${accentState.btnBg}`);
  log('ACCENT OK: idag-markering + UI-accenter byter till vald färg');

  // --- Stapelfärgerna påverkas inte av accentvalet ---
  const barsAfterAccent = await cdp.eval(`(() => [...new Set([...document.querySelectorAll('.gantt-bar-item')].map(b => getComputedStyle(b).getPropertyValue('--bar-color').trim()))])()`);
  if (JSON.stringify(barsAfterAccent) !== JSON.stringify(defaults.barColors)) fail('stapel-färgerna ändrades av accentvalet');
  log('STAPLAR OK: projekt-/teamfärgerna är oförändrade av accentvalet');

  // --- Stäng panelen, ladda om → accenten ska vara sparad per användare ---
  await cdp.eval(`(() => { document.querySelector('.settings-card .modal-header .btn-icon')?.click(); })()`);
  await wait(400);
  await cdp.eval(`location.reload()`);
  let reloaded = false;
  for (let i = 0; i < 40 && !reloaded; i++) {
    reloaded = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
    if (!reloaded) await wait(500);
  }
  if (!reloaded) fail('appen laddade inte efter reload');
  await wait(1200);
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.trim()==='Plan')?.click(); })()`);
  await wait(1500);
  const persisted = await cdp.eval(`(() => {
    const root = getComputedStyle(document.documentElement);
    const marker = document.querySelector('.today-marker');
    return { primary: root.getPropertyValue('--primary').trim(), todayBg: marker ? getComputedStyle(marker).backgroundColor : null };
  })()`);
  log(`PERSISTERAD: ${JSON.stringify(persisted)}`);
  if (persisted.primary !== '#2563eb') fail(`accenten bevarades inte efter reload (--primary=${persisted.primary})`);
  if (persisted.todayBg !== 'rgb(37, 99, 235)') fail(`idag-markeringen bevarades inte efter reload (${persisted.todayBg})`);
  log('PERSISTERAD OK: accentfärgen sparas per användare och överlever reload');

  // --- Återställ till standardfärg ---
  await cdp.eval(`(() => { const b = document.querySelector('button[aria-label="Inställningar"]'); if (!b) throw new Error('inställningsknapp saknas'); b.click(); })()`);
  await wait(600);
  await cdp.eval(`(() => { const s = document.querySelector('.settings-swatch[title="Standardfärg"]'); if (!s) throw new Error('standard-swatch saknas'); s.click(); })()`);
  await wait(800);
  const resetState = await cdp.eval(`(() => {
    const root = getComputedStyle(document.documentElement);
    const marker = document.querySelector('.today-marker');
    return { primary: root.getPropertyValue('--primary').trim(), todayBg: marker ? getComputedStyle(marker).backgroundColor : null };
  })()`);
  log(`ÅTERSTÄLLD: ${JSON.stringify(resetState)}`);
  if (resetState.primary !== '#421a4f') fail(`--primary ska återgå till standard #421a4f, fick ${resetState.primary}`);
  if (resetState.todayBg !== 'rgb(239, 68, 68)') fail(`idag-markeringen ska återgå till röd, fick ${resetState.todayBg}`);
  log('ÅTERSTÄLLD OK: standardfärgen återgår');

  log('ALLA CHECKS OK (avsnitt 2: egna färger)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
