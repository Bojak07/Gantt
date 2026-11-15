// CDP-check avsnitt 4: valuta (USD/SEK/EUR) + presentation via Management.
// Verifierar: ingen Presentation-tab i headern, /api/fx, valutaväljare i Management,
// valutasbyte ändrar belopp app-vidt (portfölj + plantabell), "Starta presentation"
// navigerar, presentations-KPI använder kompakt format (mkr/tkr), valutan överlever reload.
// Kör: node scripts/check-currency.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9337;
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

// "1 250 000 SEK" → { value: 1250000, code: 'SEK' }
function parseMoney(text) {
  const m = String(text).match(/^([\d\s]+)\s*(USD|SEK|EUR)$/);
  if (!m) return null;
  return { value: Number(m[1].replace(/\s/g, '')), code: m[2] };
}

// Oberoende kompaktimplementation (SEK): 1 050 000 → "1,1 mkr", 1 000 000 → "1 mkr", 1 500 → "1,5 tkr"
function compactSeK(value) {
  if (value < 1000) return value.toLocaleString('sv-SE');
  const divisor = value >= 1000000 ? 1000000 : 1000;
  const suffix = value >= 1000000 ? 'mkr' : 'tkr';
  const rounded = Math.round((value / divisor) * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
  return `${text} ${suffix}`;
}

const clickTab = (cdp, label) => cdp.eval(`(() => { const t = [...document.querySelectorAll('.nav-tab-btn')].find(x => x.textContent.trim() === ${JSON.stringify(label)}); if (!t) throw new Error('tab saknas: ' + ${JSON.stringify(label)}); t.click(); })()`);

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

  // Idempotens: nollställ valutan till USD (standard) så checken startar från känd state
  await cdp.eval(`fetch('/api/auth/preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ProjectPlanningHub' }, body: JSON.stringify({ currency: 'USD' }) }).then(r => { if (!r.ok) throw new Error('preferences reset misslyckades: ' + r.status); })`);
  await cdp.send('Page.reload');
  let reloaded0 = false;
  for (let i = 0; i < 60 && !reloaded0; i++) {
    reloaded0 = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
    if (!reloaded0) await wait(500);
  }
  if (!reloaded0) fail('appen laddade inte efter reset');
  await wait(1000);

  // --- 1. Ingen Presentation-tab i headern ---
  const hasPresentationTab = await cdp.eval(`[...document.querySelectorAll('.nav-tab-btn')].some(t => t.textContent.trim() === 'Presentation')`);
  if (hasPresentationTab) fail('Presentation-tabben finns fortfarande i headern');
  log('HEADER OK: ingen Presentation-tab');

  // --- 2. /api/fx ---
  const fx = await cdp.eval(`fetch('/api/fx').then(r => r.json())`);
  log(`FX: ${JSON.stringify(fx)}`);
  if (fx.base !== 'USD') fail(`basvalutan ska vara USD, fick ${fx.base}`);
  if (fx.rates.USD !== 1) fail('FX_USD_SEK: USD-kursen ska vara 1');
  if (!(fx.rates.SEK > 1)) fail('SEK-kursen saknas eller är ogiltig');
  if (!(fx.rates.EUR > 0)) fail('EUR-kursen saknas eller är ogiltig');
  const sekRate = fx.rates.SEK;

  // --- 3. Valutaväljare i Management ---
  await clickTab(cdp, 'Management');
  await wait(1200);
  const picker = await cdp.eval(`(() => {
    const sel = document.querySelector('.mgmt-currency-picker select');
    if (!sel) return null;
    return { options: [...sel.options].map(o => o.value), value: sel.value };
  })()`);
  if (!picker) fail('valutaväljaren (.mgmt-currency-picker) saknas i Management');
  if (JSON.stringify(picker.options) !== JSON.stringify(['USD', 'SEK', 'EUR'])) fail(`valutaväljaren ska ha USD/SEK/EUR, fick ${JSON.stringify(picker.options)}`);
  if (picker.value !== 'USD') fail(`standardvalutan ska vara USD, fick ${picker.value}`);
  log('VALUTAVÄLJARE OK: USD/SEK/EUR i Management, standard USD');

  // --- 4. Portföljbelopp i USD ---
  await clickTab(cdp, 'Portfölj');
  await wait(1200);
  const readPortfolioBudgets = () => cdp.eval(`(() => {
    const items = [...document.querySelectorAll('.project-card-meta .meta-item')].filter(g => (g.querySelector('.meta-label')?.textContent || '').includes('Total budget'));
    return items.map(g => (g.querySelector('.meta-value')?.textContent || '').trim());
  })()`);
  const usdTexts = await readPortfolioBudgets();
  if (usdTexts.length === 0) fail('hittade inga portföljkort med "Total budget"');
  const usdParsed = usdTexts.map((t) => parseMoney(t));
  if (usdParsed.some((p) => !p || p.code !== 'USD')) fail(`portföljbeloppen ska vara USD, fick ${JSON.stringify(usdTexts)}`);
  const totalUsd = usdParsed.reduce((s, p) => s + p.value, 0);
  log(`PORTFÖLJ (USD): ${JSON.stringify(usdTexts)} (summa ${totalUsd})`);

  // --- 5. Byt till SEK → beloppen ska omräknas app-vidt ---
  await clickTab(cdp, 'Management');
  await wait(800);
  await cdp.eval(`(() => {
    const sel = document.querySelector('.mgmt-currency-picker select');
    if (!sel) throw new Error('valutaväljaren saknas');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(sel, 'SEK');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await wait(600);

  await clickTab(cdp, 'Portfölj');
  await wait(1000);
  const sekTexts = await readPortfolioBudgets();
  const sekParsed = sekTexts.map((t) => parseMoney(t));
  if (sekParsed.some((p) => !p || p.code !== 'SEK')) fail(`portföljbeloppen ska vara SEK efter valutasbyte, fick ${JSON.stringify(sekTexts)}`);
  usdParsed.forEach((p, i) => {
    const expected = Math.round(p.value * sekRate);
    if (sekParsed[i].value !== expected) fail(`portföljbelopp ${i}: förväntat ${expected} SEK (från ${p.value} USD), fick ${sekParsed[i].value}`);
  });
  log(`PORTFÖLJ (SEK): ${JSON.stringify(sekTexts)} — omräkning stämmer`);

  // Plantabellen ska också visa SEK (växla först till tabellvy)
  await clickTab(cdp, 'Plan');
  await wait(1500);
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.zoom-btn')].find(x => x.title === 'Visa som tabell'); if (!b) throw new Error('tabellvy-knappen saknas'); b.click(); })()`);
  await wait(800);
  const planBudgets = await cdp.eval(`(() => {
    return [...document.querySelectorAll('.plan-table .pt-num')].map(td => (td.textContent || '').trim()).filter(t => /(USD|SEK|EUR)$/.test(t));
  })()`);
  if (planBudgets.length === 0) fail('hittade inga belopp i plantabellen');
  if (planBudgets.some((t) => !t.endsWith(' SEK'))) fail(`plantabellens belopp ska vara SEK, fick ${JSON.stringify(planBudgets.slice(0, 5))}`);
  log(`PLANTABELL (SEK): ${planBudgets.length} belopp, t.ex. ${JSON.stringify(planBudgets.slice(0, 3))}`);

  // --- 6. "Starta presentation" i Management → presentationsvyn ---
  await clickTab(cdp, 'Management');
  await wait(800);
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.mgmt-header-actions button')].find(x => x.textContent.includes('Starta presentation')); if (!b) throw new Error('Starta presentation-knappen saknas'); b.click(); })()`);
  let presVisible = false;
  for (let i = 0; i < 20 && !presVisible; i++) {
    presVisible = await cdp.eval(`!!document.querySelector('.presentation-view-container, .presentation-kpi-row')`).catch(() => false);
    if (!presVisible) await wait(300);
  }
  if (!presVisible) fail('presentationsvyn öppnade inte efter "Starta presentation"');
  log('PRESENTATION OK: "Starta presentation" i Management öppnar presentationsvyn');

  // --- 7. Presentations-KPI i kompakt SEK-format ---
  const kpi = await cdp.eval(`(() => {
    const item = [...document.querySelectorAll('.presentation-kpi-item')].find(i => (i.querySelector('.presentation-kpi-label')?.textContent || '').trim() === 'Total budget');
    return item?.querySelector('.presentation-kpi-num')?.textContent?.trim() || null;
  })()`);
  if (!kpi) fail('KPI "Total budget" hittades inte i presentationen');
  const expectedKpi = compactSeK(Math.round(totalUsd * sekRate));
  log(`KPI: faktisk "${kpi}", förväntad "${expectedKpi}"`);
  if (kpi !== expectedKpi) fail(`presentations-KPI ska vara kompakt SEK-format (${expectedKpi}), fick "${kpi}"`);
  log('KPI OK: kompakt format (mkr/tkr) i presentationen');

  // Projekttabellen i presentationen ska visa fullt SEK-format
  const tableBudgets = await cdp.eval(`(() => {
    return [...document.querySelectorAll('.presentation-table tbody tr')].map(r => (r.children[4]?.textContent || '').trim());
  })()`);
  if (tableBudgets.length === 0) fail('projekttabellen i presentationen hittades inte');
  if (tableBudgets.some((t) => !/^\d[\d\s]* SEK$/.test(t))) fail(`projekttabellens belopp ska vara "X SEK", fick ${JSON.stringify(tableBudgets)}`);
  log(`PRESENTATIONSTABELL OK: ${JSON.stringify(tableBudgets)}`);

  // --- 8. Valutan ska överleva reload (sparas per användare) ---
  await cdp.send('Page.reload');
  let reloaded = false;
  for (let i = 0; i < 60 && !reloaded; i++) {
    reloaded = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
    if (!reloaded) await wait(500);
  }
  if (!reloaded) fail('appen laddade inte efter reload');
  await wait(1200);
  await clickTab(cdp, 'Management');
  await wait(1000);
  const persisted = await cdp.eval(`document.querySelector('.mgmt-currency-picker select')?.value || null`);
  if (persisted !== 'SEK') fail(`valutan ska vara SEK efter reload (sparas per användare), fick ${persisted}`);
  log('PERSISTENS OK: valutan (SEK) överlever reload');

  log('ALLA CHECKS OK (avsnitt 4: valuta + presentation via Management)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
