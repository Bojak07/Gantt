// CDP-check avsnitt 3: resursrekommendationer vid tilldelning i WorkItemModal.
// Verifierar att förslag på personer/team visas med orsak ("X % ledig v. A–B"),
// sorterade mest ledig först, och att "Tilldela" sätter person-selecten.
// Kör: node scripts/check-suggestions.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9336;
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

  // --- Gå till Plan-vyn och öppna WorkItemModal (ny aktivitet i första fasen) ---
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.trim()==='Plan')?.click(); })()`);
  await wait(1500);
  await cdp.eval(`(() => { const b = document.querySelector('button.tree-row-action[title="Lägg till aktivitet i fasen"]'); if (!b) throw new Error('plus-knapp för ny aktivitet saknas'); b.click(); })()`);
  let modalOpen = false;
  for (let i = 0; i < 20 && !modalOpen; i++) {
    modalOpen = await cdp.eval(`!!document.querySelector('.capacity-suggestions, .form-label')`).catch(() => false);
    if (!modalOpen) await wait(300);
  }
  if (!modalOpen) fail('WorkItemModal öppnade inte');
  await wait(500);

  // --- Förslagsblocket ska synas med orsakstext och veckoperiod ---
  const suggestions = await cdp.eval(`(() => {
    const block = document.querySelector('.capacity-suggestions');
    if (!block) return null;
    const lists = [...block.querySelectorAll('.suggestion-list')];
    const rows = (list) => [...list.querySelectorAll('.suggestion-row')].map((r) => ({
      name: r.querySelector('.suggestion-name')?.textContent?.trim() || '',
      reason: r.querySelector('.suggestion-reason')?.textContent?.trim() || ''
    }));
    const subheads = [...block.querySelectorAll('.suggestion-subhead')].map((s) => s.textContent.trim());
    return { subheads, people: rows(lists[0]), teams: lists[1] ? rows(lists[1]) : [] };
  })()`);
  if (!suggestions) fail('förslagsblocket (.capacity-suggestions) saknas i modalen');
  log(`FÖRSLAG: ${JSON.stringify(suggestions)}`);
  if (suggestions.people.length === 0) fail('inga personförslag visas');
  if (suggestions.people.length > 5) fail(`för många personförslag (max 5), fick ${suggestions.people.length}`);
  const reasonRe = /^\d+ % ledig v\. \d+(–\d+)?$/;
  suggestions.people.forEach((p) => {
    if (!reasonRe.test(p.reason)) fail(`personförslagets orsak ska vara "X % ledig v. A(–B)", fick "${p.reason}"`);
  });
  const pcts = suggestions.people.map((p) => parseInt(p.reason, 10));
  for (let i = 1; i < pcts.length; i++) {
    if (pcts[i] > pcts[i - 1]) fail(`personförslagen ska sorteras mest ledig först, fick ${JSON.stringify(pcts)}`);
  }

  // Veckoperioden ska stämma med modalens faktiska start-/slutdatum (oberoende ISO-vecka)
  const isoWeekOfStr = (s) => {
    const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  };
  const dates = await cdp.eval(`(() => ({
    start: document.querySelector('#activity-start')?.value || '',
    end: document.querySelector('#activity-end')?.value || ''
  }))()`);
  if (!dates.start || !dates.end) fail('start-/slutdatum hittades inte i modalen');
  const w1 = isoWeekOfStr(dates.start);
  const w2 = isoWeekOfStr(dates.end);
  const expectedLabel = w1 === w2 ? `v. ${w1}` : `v. ${w1}–${w2}`;
  const actualLabel = suggestions.people[0].reason.split(' ledig ')[1];
  log(`PERIOD: datum ${dates.start} → ${dates.end}, förväntad ${expectedLabel}, faktisk ${actualLabel}`);
  if (actualLabel !== expectedLabel) fail(`veckoperioden stämmer inte med datumen (förväntad ${expectedLabel}, fick ${actualLabel})`);
  log('PERSONER OK: orsakstext med veckoperiod, sorterat mest ledig först');

  if (suggestions.subheads.length < 2 || !suggestions.subheads[1].includes('Team')) fail('team-avsnittet saknas i förslagen');
  if (suggestions.teams.length === 0) fail('inga teamförslag visas');
  if (suggestions.teams.length > 3) fail(`för många teamförslag (max 3), fick ${suggestions.teams.length}`);
  suggestions.teams.forEach((t) => {
    if (!t.reason.includes('mest ledig:')) fail(`teamförslaget ska visa "mest ledig: <namn>", fick "${t.reason}"`);
  });
  log('TEAM OK: teamförslag med "mest ledig"-info');

  // --- Klicka "Tilldela" på första personraden → person-selecten ska uppdateras ---
  const firstName = suggestions.people[0].name;
  await cdp.eval(`(() => { const b = document.querySelector('.capacity-suggestions .suggestion-list .suggestion-assign'); if (!b) throw new Error('Tilldela-knapp saknas'); b.click(); })()`);
  await wait(400);
  const assigned = await cdp.eval(`(() => {
    const group = [...document.querySelectorAll('.form-group')].find((g) => g.querySelector('label')?.textContent.trim() === 'Ansvarig person');
    const sel = group?.querySelector('select');
    if (!sel) return null;
    const opt = [...sel.options].find((o) => o.textContent.trim() === ${JSON.stringify(firstName)});
    return { value: sel.value, optionValue: opt ? opt.value : null };
  })()`);
  if (!assigned) fail('person-selecten ("Ansvarig person") hittades inte');
  log(`TILLDELAD: ${JSON.stringify(assigned)}`);
  if (!assigned.optionValue) fail(`hittade inget select-alternativ för "${firstName}"`);
  if (assigned.value !== assigned.optionValue) fail(`"Tilldela" satte inte person-selecten (value=${assigned.value}, förväntat ${assigned.optionValue})`);
  log('TILLDELAD OK: "Tilldela" sätter ansvarig person');

  log('ALLA CHECKS OK (avsnitt 3: resursrekommendationer)');
  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
