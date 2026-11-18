// CDP-check: startsidans statistikfält fäller ut detaljlistor vid hover/fokus.
// Verifierar att varje kort visar rätt detaljer (projekt, röda, gula, medarbetare).
// Kör: node scripts/check-dashboard-hover.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9341;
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

  // --- Verifiera struktur på de fyra statistikfälten ---
  const structure = await cdp.eval(`(() => {
    const cards = [...document.querySelectorAll('.dashboard-stat')];
    return cards.map((card) => {
      const label = card.querySelector('.dashboard-stat-head > div > span')?.textContent?.trim() || '';
      const value = card.querySelector('.dashboard-stat-head strong')?.textContent?.trim() || '';
      const items = [...card.querySelectorAll('.dashboard-stat-item')];
      const avatars = [...card.querySelectorAll('.avatar')];
      const detail = card.querySelector('.dashboard-stat-detail');
      return {
        label,
        value,
        itemCount: items.length + avatars.length,
        itemNames: items.map((i) => i.querySelector('.dashboard-stat-item-name')?.textContent?.trim() || ''),
        detailHeight: detail ? detail.offsetHeight : null
      };
    });
  })()`);
  log(`STRUKTUR: ${JSON.stringify(structure)}`);
  if (structure.length !== 4) fail(`förväntade 4 statistikfält, fick ${structure.length}`);

  const [proj, red, yellow, people] = structure;
  if (proj.label !== 'Projekt' || Number(proj.value) !== 4) fail(`Projekt-fältet felaktigt: ${JSON.stringify(proj)}`);
  if (proj.itemCount !== 4) fail(`Projekt-fältet ska lista 4 projekt, fick ${proj.itemCount}`);
  if (red.label !== 'Röda projekt') fail(`Röd-fältet har fel etikett: ${red.label}`);
  if (yellow.label !== 'Gula projekt') fail(`Gul-fältet har fel etikett: ${yellow.label}`);
  if (people.label !== 'Medarbetare' || Number(people.value) !== 16) fail(`Medarbetare-fältet felaktigt: ${JSON.stringify(people)}`);
  if (people.itemCount !== 16) fail(`Medarbetare-fältet ska lista 16 personer, fick ${people.itemCount}`);
  log('STRUKTUR OK: 4 projekt, röda/gula projekt och 16 medarbetare listas i detaljerna');

  // --- Detaljerna ska vara ihopfällda (höjd 0) i viloläge ---
  const collapsed = structure.every((c) => c.detailHeight === 0);
  if (!collapsed) fail(`detaljerna ska vara ihopfällda i viloläge, fick ${JSON.stringify(structure.map((c) => c.detailHeight))}`);
  log('VILOLÄGE OK: detaljlistorna är ihopfällda (höjd 0)');

  // --- Hover över Projekt-fältet → detaljen ska fällas ut ---
  const box = await cdp.eval(`(() => {
    const card = document.querySelector('.dashboard-stat');
    const r = card.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await wait(600);
  const hovered = await cdp.eval(`(() => {
    const card = document.querySelector('.dashboard-stat');
    const detail = card.querySelector('.dashboard-stat-detail');
    return { detailHeight: detail ? detail.offsetHeight : null };
  })()`);
  log(`HOVER: ${JSON.stringify(hovered)}`);
  if (!hovered.detailHeight || hovered.detailHeight === 0) fail('Projekt-detaljen fällde inte ut vid hover');
  log('HOVER OK: Projekt-fältet fäller ut detaljen vid hover');

  // --- Screenshot med hover aktiv ---
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.writeFileSync(path.join(process.cwd(), 'dashboard-hover.png'), Buffer.from(shot.data, 'base64'));
  log('SCREENSHOT: dashboard-hover.png');

  log('ALLA CHECKS OK (startsida: statistikfält fäller ut detaljer vid hover)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
