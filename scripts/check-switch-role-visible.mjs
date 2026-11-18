// CDP-check: "Byt roll (demo)"-knapparna syns utan scroll för Admin.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const APP = process.argv[2] || 'http://localhost:8081';
const PORT = 9340;
const profile = mkdtempSync(path.join(tmpdir(), 'chrome-'));

const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--window-size=1440,900', 'about:blank'],
  { stdio: 'ignore', windowsHide: true }
);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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

  // Logga in som Admin
  await cdp.eval(setVal('Användarnamn', 'admin'));
  await cdp.eval(setVal('Lösenord', 'admin123'));
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('.account-card button')].find(x => x.textContent.includes('Logga in')); b.click(); })()`);
  for (let i = 0; i < 30; i++) {
    if (await cdp.eval(`!!document.querySelector('.nav-tab-btn')`).catch(() => false)) break;
    await wait(500);
  }
  await wait(1000);

  // Öppna kontopanelen
  await cdp.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim().includes('Konto')); b.click(); })()`);
  for (let i = 0; i < 20; i++) {
    if (await cdp.eval(`!!document.querySelector('.modal-overlay .modal-card')`).catch(() => false)) break;
    await wait(300);
  }
  await wait(400);

  const m = await cdp.eval(`(() => {
    const btns = [...document.querySelectorAll('.switch-role-buttons .btn')];
    return {
      viewportH: innerHeight,
      buttons: btns.map(b => { const r = b.getBoundingClientRect(); return { label: b.textContent.trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), visible: r.top >= 0 && r.bottom <= innerHeight && !b.disabled }; })
    };
  })()`);
  console.log(JSON.stringify(m, null, 1));
  const allVisible = m.buttons.every((b) => b.visible || b.label === 'Admin');
  console.log(allVisible ? 'OK: alla rollknappar syns (VD-knappen är disabled som aktuell roll)' : 'FAIL: någon knapp syns inte');
  if (!allVisible) process.exitCode = 1;

  ws.close();
}

main()
  .catch((e) => { console.error('CHECK FAILED:', e.message); process.exitCode = 1; })
  .finally(() => { try { chrome.kill(); } catch {} });
