// CDP-check: verifierar scroll i Resursvyn + presentations-banner/scope i en riktig browser.
// Kör: node scripts/browser-check.mjs [app-url]
// Utan URL startas vite-dev lokalt (appen pratar med Firebase, inte en lokal server).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const PORT = 9333;
const profile = mkdtempSync(path.join(tmpdir(), 'chrome-'));

const PORT_VITE = 5173;
let vite = null;
let APP = process.argv[2];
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

if (!APP) {
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT_VITE), '--strictPort'], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  APP = `http://localhost:${PORT_VITE}/Gantt/`;
}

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
  if (vite) {
    await waitFor(APP, 'vite', 60000);
    log('VITE up');
  }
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

  // Vänta på inloggningsportalen eller nav-tabbar, logga sedan in om nötigt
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
    await cdp.eval(setVal('E-post', 'vd@demo.local'));
    await cdp.eval(setVal('Lösenord', 'vd1234'));
    await cdp.eval(`(() => { const b = [...document.querySelectorAll('.account-card button')].find(x => x.textContent.includes('Logga in') || x.textContent.includes('Skapa konto')); if (!b) throw new Error('knapp saknas'); b.click(); })()`);
  }

  // Vänta på att appen laddat (grid renderade)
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

  // Presentation når man via Management ("Starta presentation")
  await cdp.eval(`(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Management'))?.click(); })()`);
  await wait(800);
  await cdp.eval(`document.querySelector('#mgmt-presentation')?.click()`);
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

  await evalStep('till Start-sidan', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Start'))?.click(); })()`);
  await wait(700);
  await evalStep('öppna Portfölj via dashboard', `(() => { [...document.querySelectorAll('.dashboard-view-card')].find(b => b.dataset.openView === 'portfolio')?.click(); })()`);
  await wait(800);
  await evalStep('klicka projektkort', `document.querySelector('.project-card')?.click()`);
  await wait(800);
  await evalStep('till Management', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Management'))?.click(); })()`);
  await wait(800);
  await evalStep('klicka Starta presentation', `(() => { document.querySelector('#mgmt-presentation')?.click(); })()`);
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

  // --- TEST 4: Planvyn org-filter (domän + tribe) via filter-bar ---
  await evalStep('klicka Plan-tab (org-filter)', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.trim()==='Plan')?.click(); })()`);
  // Vänta tills Plan-vyn renderats och toolbar-knappen finns
  let planReady = false;
  for (let i = 0; i < 40 && !planReady; i++) {
    planReady = await evalStep('Plan ready?', `!!document.querySelector('#plan-filter-toggle')`);
    if (!planReady) await wait(400);
  }
  if (!planReady) throw new Error('Planvyn renderades inte');
  // Plan-vyn öppnar ibland redan med filterbaren öppen (t.ex. projektfilter från en kort-klick)
  let filterBarReady = await evalStep('filter-bar synlig?', `!!document.querySelector('#plan-filter-bar')`);
  if (!filterBarReady) {
    await evalStep('öppna filter-bar', `(() => { document.querySelector('#plan-filter-toggle')?.click(); return true; })()`);
    for (let i = 0; i < 20 && !filterBarReady; i++) {
      filterBarReady = await evalStep('Filter-bar ready?', `!!document.querySelector('#plan-filter-bar')`);
      if (!filterBarReady) await wait(300);
    }
  }
  if (!filterBarReady) throw new Error('Filteragren renderades inte');

  const filterMenuHtml = (label) => `(() => {
    const f = [...document.querySelectorAll('#plan-filter-bar .gp-filter')].find(el => el.querySelector('.gp-filter-button')?.textContent.includes(${JSON.stringify(label)}));
    if (!f) return null;
    return { button: !!f.querySelector('.gp-filter-button'), menu: !!f.querySelector('.gp-filter-menu') };
  })()`;

  const openFilter = async (label) => {
    const st = await evalStep(`menynöppen ${label}`, filterMenuHtml(label));
    if (st?.menu) return;
    await evalStep(`öppna ${label}-filter`, `(() => {
      const btn = [...document.querySelectorAll('#plan-filter-bar .gp-filter-button')].find(b => b.textContent.includes(${JSON.stringify(label)}));
      if (!btn) throw new Error('filter-knapp saknas: ' + ${JSON.stringify(label)});
      btn.click();
      return true;
    })()`);
    await wait(300);
  };

  const filterOptions = async (label) => {
    await openFilter(label);
    const opts = await evalStep(`lista ${label}`, `(() => {
      const menu = [...document.querySelectorAll('#plan-filter-bar .gp-filter')].find(el => el.querySelector('.gp-filter-button')?.textContent.includes(${JSON.stringify(label)}))?.querySelector('.gp-filter-menu');
      return [...(menu?.querySelectorAll('input[type="checkbox"]') || [])].map(c => c.dataset.optionId);
    })()`);
    // rensa menyn tillbaka till "alla valda" och enbart lista (läs raderna igen)
    await evalStep(`återställ ${label}-filter för visning`, `(() => {
      const menu = [...document.querySelectorAll('#plan-filter-bar .gp-filter')].find(el => el.querySelector('.gp-filter-button')?.textContent.includes(${JSON.stringify(label)}))?.querySelector('.gp-filter-menu');
      menu?.querySelector('[data-action="all"]')?.click();
      return true;
    })()`);
    await wait(400);
    return opts;
  };

  const setFilter = async (label, optionId) => {
    await openFilter(label);
    await evalStep(`rensa ${label}`, `(() => {
      const menu = [...document.querySelectorAll('#plan-filter-bar .gp-filter')].find(el => el.querySelector('.gp-filter-button')?.textContent.includes(${JSON.stringify(label)}))?.querySelector('.gp-filter-menu');
      if (!menu) throw new Error('menyn saknas');
      menu.querySelector('[data-action="none"]')?.click();
    })()`);
    await wait(400);
    await evalStep(`sätt ${label}=${optionId}`, `(() => {
      const menu = [...document.querySelectorAll('#plan-filter-bar .gp-filter')].find(el => el.querySelector('.gp-filter-button')?.textContent.includes(${JSON.stringify(label)}))?.querySelector('.gp-filter-menu');
      if (!menu) throw new Error('menyn saknas efter rensning');
      const cb = [...menu.querySelectorAll('input[type="checkbox"]')].find(c => c.dataset.optionId === ${JSON.stringify(optionId)});
      if (!cb) throw new Error('checkbox saknas för ' + ${JSON.stringify(optionId)});
      cb.click();
      return true;
    })()`);
    await wait(400);
    return await evalStep(`räkna rader efter ${label}=${optionId}`, `document.querySelectorAll('.tree-row-item').length`);
  };

  const resetFilter = async (label) => {
    await openFilter(label);
    await evalStep(`återställ ${label}-filter`, `(() => {
      const menu = [...document.querySelectorAll('#plan-filter-bar .gp-filter')].find(el => el.querySelector('.gp-filter-button')?.textContent.includes(${JSON.stringify(label)}))?.querySelector('.gp-filter-menu');
      menu?.querySelector('[data-action="all"]')?.click();
      return true;
    })()`);
    await wait(400);
  };

  const baselineItems = await evalStep('läs baseline', `document.querySelectorAll('.tree-row-item').length`);
  const domOptions = await filterOptions('Domän');
  const trbOptions = await filterOptions('Tribe');
  log(`PLAN ORG FILTER baseline=${baselineItems} domäner=${domOptions.length} tribes=${trbOptions.length}`);

  let domChanged = false, trbChanged = false;
  for (const d of domOptions) {
    const n = await setFilter('Domän', d);
    if (n > baselineItems) throw new Error(`domän-filter ${d}: fler rader (${n}) än baseline (${baselineItems})`);
    if (n < baselineItems) domChanged = true;
    await resetFilter('Domän');
  }
  for (const t of trbOptions) {
    const n = await setFilter('Tribe', t);
    if (n > baselineItems) throw new Error(`tribe-filter ${t}: fler rader (${n}) än baseline (${baselineItems})`);
    if (n < baselineItems) trbChanged = true;
    await resetFilter('Tribe');
  }
  if (!domChanged) throw new Error('ingen domän reducerade antalet synliga aktiviteter (förväntat minst en)');
  if (!trbChanged) throw new Error('ingen tribe reducerade antalet synliga aktiviteter (förväntat minst en)');
  await resetFilter('Domän');
  await resetFilter('Tribe');
  const restored = await evalStep('återställd räkning', `document.querySelectorAll('.tree-row-item').length`);
  if (restored !== baselineItems) throw new Error(`återställning misslyckades: ${restored} != ${baselineItems}`);
  log(`PLAN ORG FILTER OK: baseline ${baselineItems} rader — domän- och tribe-filter reducerar, alla återställer`);

  // --- TEST 5: Riktiga musklick (hit-test) i presentationsvyn ---
  await evalStep('till Presentation (real click)', `(() => { const tabs=[...document.querySelectorAll('.nav-tab-btn')]; tabs.find(t=>t.textContent.includes('Management'))?.click(); })()`);
  await wait(600);
  await evalStep('klicka Starta presentation (real click)', `(() => { document.querySelector('#mgmt-presentation')?.click(); })()`);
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
  .finally(() => {
    try { chrome.kill(); } catch {}
    for (const k of [vite]) { try { k?.kill(); } catch {} }
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  });
