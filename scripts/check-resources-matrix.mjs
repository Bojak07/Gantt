// CDP-check: Resurser-sidan — kombinerat KPI-kort (planerat av totalt),
// ingen working-days-strip och stapeldiagram (kolumner) i matrisens månadsceller.
// Kör: node scripts/check-resources-matrix.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9342;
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

  // --- Inloggning som VD ---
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
    await cdp.eval(setVal('Användarnamn', 'vd1'));
    await cdp.eval(setVal('Lösenord', 'vd123'));
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('.account-card button')].find(x => x.textContent.includes('Logga in') || x.textContent.includes('Skapa konto')); if (!b) throw new Error('knapp saknas'); b.click(); })()`);
    let loggedIn = false;
    for (let i = 0; i < 30 && !loggedIn; i++) {
      loggedIn = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
      if (!loggedIn) await wait(500);
    }
    if (!loggedIn) fail('inloggning misslyckades');
    log('AUTH: inloggad som VD');
  }
  await wait(1200);

  // --- Gå till Resurser-vyn ---
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.nav-tab-btn')].find(x => x.textContent.includes('Resurser')); if (!b) throw new Error('Resurser-tabben saknas'); b.click(); })()`);
  let onResources = false;
  for (let i = 0; i < 30 && !onResources; i++) {
    onResources = await cdp.eval(`!!document.querySelector('.resource-kpi-grid')`).catch(() => false);
    if (!onResources) await wait(500);
  }
  if (!onResources) fail('Resurser-vyn laddade inte');
  await wait(800);
  log('NAV: på Resurser-sidan');

  // --- 1. Kombinerat KPI-kort: planerat av totalt ---
  const kpis = await cdp.eval(`(() => {
    const cards = [...document.querySelectorAll('.resource-kpi-grid .kpi-card')];
    return cards.map((c) => ({
      header: c.querySelector('.kpi-header > span')?.textContent?.trim() || '',
      value: c.querySelector('.kpi-value')?.textContent?.replace(/\\s+/g, ' ').trim() || ''
    }));
  })()`);
  log(`KPI: ${JSON.stringify(kpis)}`);
  if (kpis.length !== 3) fail(`förväntade 3 KPI-kort, fick ${kpis.length}`);
  const combined = kpis[0];
  if (!/Kapacitet/.test(combined.header)) fail(`första kortet ska vara kapacitet/behov, fick: ${combined.header}`);
  if (!/h\s+av\s+[\d\s]+h/.test(combined.value)) fail(`värdet ska vara "planerat h av totalt h", fick: ${combined.value}`);
  if (kpis.some((k) => /Total tillgänglig kapacitet|Planerat aktivitetsbehov/.test(k.header))) fail('gamla separata KPI-kort finns kvar');
  log('KPI OK: ett kombinerat kort med planerat av totalt');

  // --- 2. Ingen working-days-strip på sidan ---
  const strips = await cdp.eval(`document.querySelectorAll('.working-days-strip').length`);
  if (strips !== 0) fail(`working-days-strip ska vara borttagen, fick ${strips}`);
  log('STRIP OK: ingen working-days-strip på sidan');

  // --- 3. Stapeldiagram i matrisens månadsceller (Resurser-vy) ---
  const bars = await cdp.eval(`(() => {
    const tracks = [...document.querySelectorAll('.util-bar-track')];
    const cells = tracks.map((track) => {
      const bar = track.querySelector('.util-bar');
      const badge = track.parentElement.querySelector('.util-badge-box');
      const pctText = badge ? badge.querySelector('span')?.textContent?.trim() || '' : '';
      const pct = Number(pctText.replace('%', ''));
      const trackH = track.clientHeight;
      const barH = bar ? bar.getBoundingClientRect().height : 0;
      return { pct, ratio: trackH > 0 ? barH / trackH : 0 };
    });
    return {
      count: tracks.length,
      withBar: cells.filter((c) => c.ratio > 0.005).length,
      mismatches: cells.filter((c) => c.pct > 0 && Math.abs(c.ratio - Math.min(100, c.pct) / 100) > 0.02).length,
      sample: cells.slice(0, 6)
    };
  })()`);
  log(`BARS (resurser): ${JSON.stringify(bars)}`);
  if (bars.count < 12) fail(`förväntade minst 12 staplar i matrisen, fick ${bars.count}`);
  if (bars.withBar === 0) fail('inga staplar har synlig höjd');
  if (bars.mismatches > 0) fail(`${bars.mismatches} staplar matchar inte cellens utnyttjandeprocent`);
  log('BARS OK: staplarnas höjd matchar planerat/kapacitet per månad');

  // --- 4. Team & tribes-vyn har också staplar ---
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.view-mode-pill')].find(x => x.textContent.includes('Team')); if (!b) throw new Error('Team-pillen saknas'); b.click(); })()`);
  await wait(800);
  const squadBars = await cdp.eval(`(() => {
    const tracks = [...document.querySelectorAll('.util-bar-track')];
    return {
      count: tracks.length,
      withBar: tracks.filter((t) => {
        const bar = t.querySelector('.util-bar');
        return t.clientHeight > 0 && bar.getBoundingClientRect().height / t.clientHeight > 0.005;
      }).length
    };
  })()`);
  log(`BARS (team): ${JSON.stringify(squadBars)}`);
  if (squadBars.count === 0) fail('Team-vyn har inga staplar');
  log('BARS OK: Team & tribes-vyn har staplar');

  // --- Screenshot ---
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.writeFileSync(path.join(process.cwd(), 'resources-matrix.png'), Buffer.from(shot.data, 'base64'));
  log('SCREENSHOT: resources-matrix.png');

  log('ALLA CHECKS OK (resurser: kombinerat KPI, ingen strip, stapeldiagram i matrisen)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
