// CDP-check: verifierar scroll i Resursvyn + presentations-banner/scope i en riktig browser.
// Kör: node scripts/browser-check.mjs   (kräver att appen körs, t.ex. via docker på :8081)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9333;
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
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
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

  // Vänta på att appen laddat (projects renderade)
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false);
    if (!ready) await wait(500);
  }
  if (!ready) throw new Error('app did not load');
  await wait(1500); // vänta på fetch-data

  // --- TEST 1: Resursvyn scroll ---
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Resurser'))?.click(); })()`);
  await wait(800);
  const res = await cdp.eval(`(() => {
    const c = document.querySelector('.resources-view-container');
    if (!c) return { error: 'no .resources-view-container' };
    const r = c.getBoundingClientRect();
    const parent = c.parentElement.getBoundingClientRect();
    return {
      containerScrollHeight: c.scrollHeight,
      containerClientHeight: c.clientHeight,
      containerTop: Math.round(r.top), containerBottom: Math.round(r.bottom),
      viewportH: window.innerHeight,
      parentH: Math.round(parent.height),
      tableRows: document.querySelectorAll('.matrix-table tbody tr').length,
      tableBottom: Math.round(document.querySelector('.matrix-table')?.getBoundingClientRect().bottom || -1)
    };
  })()`);
  log('RESOURCES METRICS: ' + JSON.stringify(res));
  if (res.error) throw new Error(res.error);
  const overflow = res.containerScrollHeight - res.containerClientHeight;
  log(`scrollable overflow = ${overflow}px (clientH=${res.containerClientHeight}, scrollH=${res.containerScrollHeight}, viewport=${res.viewportH}, tableBottom=${res.tableBottom})`);
  const scrolled = await cdp.eval(`(() => { const c = document.querySelector('.resources-view-container'); c.scrollTop = 400; return c.scrollTop; })()`);
  log(`after c.scrollTop=400 → scrollTop=${scrolled}`);
  await wait(200);
  const scrolled2 = await cdp.eval(`document.querySelector('.resources-view-container').scrollTop`);
  log(`re-read scrollTop=${scrolled2}`);
  // Muswheel-test: scrolla över tabellen
  const wheel = await cdp.eval(`(() => {
    const tbl = document.querySelector('.matrix-table');
    if (!tbl) return 'no table';
    const rect = tbl.getBoundingClientRect();
    const evt = new WheelEvent('wheel', { deltaY: 600, clientX: rect.left + 200, clientY: rect.top + 20, bubbles: true, cancelable: true });
    const target = document.elementFromPoint(rect.left + 200, rect.top + 20) || tbl;
    target.dispatchEvent(evt);
    const c = document.querySelector('.resources-view-container');
    return { before: c.scrollTop, targetTag: target.tagName + '.' + target.className, targetScrollH: target.scrollHeight, targetClientH: target.clientHeight };
  })()`);
  await wait(200);
  const wheelAfter = await cdp.eval(`document.querySelector('.resources-view-container').scrollTop`);
  log(`wheel over table: ${JSON.stringify(wheel)} → container.scrollTop=${wheelAfter}`);

  // --- TEST 2: Presentation utan valt projekt ---
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Presentation'))?.click(); })()`);
  await wait(800);
  const presNoSel = await cdp.eval(`(() => {
    const banner = document.querySelector('.presentation-banner');
    const cs = banner ? getComputedStyle(banner) : null;
    const rows = document.querySelectorAll('.presentation-table tbody tr').length;
    const title = document.querySelector('.presentation-banner-title');
    return {
      bannerBg: cs ? cs.backgroundImage : null,
      bannerTitle: title ? title.textContent : null,
      overviewRows: rows
    };
  })()`);
  log('PRESENTATION (no selection): ' + JSON.stringify(presNoSel));
  if (presNoSel.bannerTitle) throw new Error('bannern ska inte visa "Strategisk portfölj" när inget projekt är valt');
  if (presNoSel.bannerBg && presNoSel.bannerBg.includes('gradient')) throw new Error('bannern ska ha neutral bakgrund (ingen gradient)');

  // --- TEST 3: Presentation med valt projekt (klicka ett projektkort) ---
  const evalStep = async (label, expr) => {
    try { return await cdp.eval(expr); }
    catch (e) { throw new Error(`steg ${label}: ${e.message}`); }
  };

  await evalStep('klicka Portfolj-tab', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Portfölj'))?.click(); })()`);
  await wait(600);
  await evalStep('klicka projektkort', `document.querySelector('.project-card')?.click()`);
  await wait(600);
  await evalStep('klicka Presentation-tab', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Presentation'))?.click(); })()`);
  await wait(800);
  const presSel = await evalStep('läs scope-tilld', `(() => {
    const rows = document.querySelectorAll('.presentation-table tbody tr').length;
    const btns = Array.from(document.querySelectorAll('.presentation-control-actions button')).map(b => b.textContent);
    return { scopeTitle: document.querySelector('.presentation-banner-title')?.textContent, overviewRows: rows, scopeBtnVisible: btns.some(t => t.includes('portföljen')) };
  })()`);
  log('PRESENTATION (project selected): ' + JSON.stringify(presSel));
  if (!presSel.scopeTitle) throw new Error('bannern ska visa projektets namn när ett projekt är valt');
  if (!presSel.scopeBtnVisible) throw new Error('scope-knapp "Visa hela portföljen" saknas när projekt är valt');

  // Klicka "Visa hela portföljen" → urvalet ska växla tillbaka till alla projekt
  await evalStep('klicka Visa-hela-portfoljen', `(() => { Array.from(document.querySelectorAll('.presentation-control-actions button')).find(b => b.textContent.includes('portföljen'))?.click(); })()`);
  await wait(800);
  const presUnscoped = await evalStep('läs scope efter vaxling', `(() => {
    const rows = document.querySelectorAll('.presentation-table tbody tr').length;
    const label = Array.from(document.querySelectorAll('.presentation-scope-label')).map(e => e.textContent);
    return { scopeTitle: document.querySelector('.presentation-banner-title')?.textContent, overviewRows: rows, scopeLabel: label.some(t => t.includes('portföljen')) };
  })()`);
  log('PRESENTATION (scope switched back): ' + JSON.stringify(presUnscoped));
  if (presUnscoped.overviewRows !== presNoSel.overviewRows) throw new Error(`scope-växling misslyckades: förväntade ${presNoSel.overviewRows} rader, fick ${presUnscoped.overviewRows}`);

  // Plan-sektionen är hög → presentationscontainern ska vara scrollbar
  await evalStep('klicka Plan-tab', `(() => { Array.from(document.querySelectorAll('.presentation-tab')).find(t => t.textContent.includes('Plan'))?.click(); })()`);
  await wait(600);
  const planScroll = await evalStep('mät Plan-scroll', `(() => {
    const c = document.querySelector('.presentation-view-container');
    return { scrollH: c.scrollHeight, clientH: c.clientHeight };
  })()`);
  log(`PRESENTATION Plan section: overflow=${planScroll.scrollH - planScroll.clientH}px (scrollH=${planScroll.scrollH}, clientH=${planScroll.clientH})`);

  // --- TEST 4: Planvyn org-filter (domän + tribe) ---
  await evalStep('klicka Plan-tab (org-filter)', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.trim()==='Plan')?.click(); })()`);
  await wait(800);
  const orgInfo = await evalStep('läs org-filter', `(() => {
    const sels = [...document.querySelectorAll('.gantt-toolbar select')];
    const find = (txt) => sels.find(s => s.options[0] && s.options[0].textContent === txt);
    const domSel = find('Alla domäner');
    const trbSel = find('Alla tribes');
    if (!domSel || !trbSel) return { error: 'domän-/tribe-filter saknas i Planvyns toolbar' };
    return {
      domains: [...domSel.options].slice(1).map(o => o.value),
      tribes: [...trbSel.options].slice(1).map(o => o.value),
      baselineItems: document.querySelectorAll('.tree-row-item').length
    };
  })()`);
  if (orgInfo.error) throw new Error(orgInfo.error);
  log('PLAN ORG FILTER info: ' + JSON.stringify(orgInfo));

  const setFilter = async (label, value) => {
    await evalStep(`sätt ${label}=${value}`, `(() => {
      const sels = [...document.querySelectorAll('.gantt-toolbar select')];
      const sel = sels.find(s => s.options[0] && s.options[0].textContent === ${JSON.stringify(label)});
      if (!sel) throw new Error('select saknas: ' + ${JSON.stringify(label)});
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, ${JSON.stringify(value)});
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await wait(400);
    return await evalStep(`räkna rader efter ${label}=${value}`, `document.querySelectorAll('.tree-row-item').length`);
  };

  let domChanged = false, trbChanged = false;
  for (const d of orgInfo.domains) {
    const n = await setFilter('Alla domäner', d);
    if (n > orgInfo.baselineItems) throw new Error(`domän-filter ${d}: fler rader (${n}) än baseline (${orgInfo.baselineItems})`);
    if (n < orgInfo.baselineItems) domChanged = true;
  }
  for (const t of orgInfo.tribes) {
    const n = await setFilter('Alla tribes', t);
    if (n > orgInfo.baselineItems) throw new Error(`tribe-filter ${t}: fler rader (${n}) än baseline (${orgInfo.baselineItems})`);
    if (n < orgInfo.baselineItems) trbChanged = true;
  }
  if (!domChanged) throw new Error('ingen domän reducerade antalet synliga aktiviteter (förväntat minst en)');
  if (!trbChanged) throw new Error('ingen tribe reducerade antalet synliga aktiviteter (förväntat minst en)');
  await setFilter('Alla domäner', 'ALL');
  await setFilter('Alla tribes', 'ALL');
  const restored = await evalStep('återställd räkning', `document.querySelectorAll('.tree-row-item').length`);
  if (restored !== orgInfo.baselineItems) throw new Error(`återställning misslyckades: ${restored} != ${orgInfo.baselineItems}`);
  log(`PLAN ORG FILTER OK: baseline ${orgInfo.baselineItems} rader — domän- och tribe-filter reducerar, ALL återställer`);

  // --- TEST 5: Riktiga musklick (hit-test) i presentationsvyn ---
  await evalStep('till Presentation (real click)', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Presentation'))?.click(); })()`);
  await wait(800);

  const hit = (expr) => evalStep('hit-test', expr);
  const planTabHit = await hit(`(() => {
    const btn = [...document.querySelectorAll('.presentation-tab')].find(b => b.textContent.includes('Plan'));
    if (!btn) return { error: 'ingen Plan-sektionstab' };
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const top = document.elementFromPoint(cx, cy);
    return { cx: Math.round(cx), cy: Math.round(cy), top: top ? top.tagName + '.' + top.className : null, clickable: !!(top && btn.contains(top)) };
  })()`);
  if (planTabHit.error) throw new Error(planTabHit.error);
  log('HIT-TEST Plan-sektionstab: ' + JSON.stringify(planTabHit));
  if (!planTabHit.clickable) throw new Error('något ligger ovanför Plan-tabben: ' + planTabHit.top);

  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: planTabHit.cx, y: planTabHit.cy, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: planTabHit.cx, y: planTabHit.cy, button: 'left', clickCount: 1 });
  await wait(500);
  const afterRealClick = await evalStep('aktiva sektion efter riktigt klick', `(() => {
    const active = document.querySelector('.presentation-tab.active');
    const title = document.querySelector('.presentation-section-title')?.textContent;
    return { activeTab: active ? active.textContent : null, sectionTitle: title || null };
  })()`);
  log('EFTER RIKTIGT MUSKLICK: ' + JSON.stringify(afterRealClick));
  if (!afterRealClick.activeTab || !afterRealClick.activeTab.includes('Plan')) throw new Error('riktigt musklick bytte ej till Plan-sektionen');

  // Övriga kontroller: bara hit-test (vad är överst vid centrum?)
  const otherHits = await evalStep('hit-test övriga kontroller', `(() => {
    const results = [];
    const btns = [...document.querySelectorAll('.presentation-control-actions button')];
    btns.forEach((b, i) => {
      const r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      results.push({ btn: b.textContent.trim().slice(0, 20) || ('icon ' + i), clickable: !!(top && b.contains(top)), top: top ? top.tagName : null });
    });
    const scopeLabel = document.querySelector('.presentation-scope-label');
    if (scopeLabel) {
      const r = scopeLabel.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      results.push({ btn: 'scope-label (ej klickbar, span)', clickable: !!(top && scopeLabel.contains(top)), top: top ? top.tagName : null });
    }
    return results;
  })()`);
  log('HIT-TEST övriga kontroller: ' + JSON.stringify(otherHits));
  if (otherHits.some(h => !h.clickable && !h.btn.includes('scope-label'))) throw new Error('någon kontroll täcks av annat element: ' + JSON.stringify(otherHits));
  log('REAL CLICK OK: sektionstabbar och kontroller är klickbara med riktiga musklick');

  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
