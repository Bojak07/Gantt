# AGENTS.md — ZupaViz (Gantt)

Projektregler och lärdomar för agenter som jobbar i denna kodbas.
Se `README.md` för aktuellt tillstånd, funktioner och demo-inloggningar.

## Pitfalls / lärdomar

- **Kontextstörning:** ett grep utan tight include_pattern matchade förut den
  minifierade `dist/assets/index-*.js`-bundle → ett enda resultat ≈ 50k+ token. REGEL:
  grep ALDRIG i `dist/`; include_pattern = exakt relativ sökväg (t.ex. `js/components/plan/PlanView.js`);
  wildcardar (`js/**/*.js`) matchar INTE på denna maskin; läsning i linjeintervall
  (start_line/end_line) hellre än hel fil.
  - **Selfhostade modeller:** token-budget ~131k, två personer kan prompta
    parallellt → batcha verktygsanrop, håll output liten.
  - **Cloud-modeller:** behöver inte oroa sig om token-budgeten.
  - Inga subagenter (instabla — användarens order).
- CDP: programmatiskt `.click()` klickar GENOM overlays — för "kan inte trycka"-
  rapporter verifiera med riktiga klick: `Input.dispatchMouseEvent` +
  `document.elementFromPoint`. Multi-rads evals: ALLTID blockform
  `(() => { ... return {...}; })()`; kort form `(() => ({...}))()` ger SyntaxError.
  Umlauter (ö, å, ä) i eval-strängar är OK.
- Terminal: bakgrundsprocesser dör när kommandot slutar — skriv script som spawnar
  child (mönster: scripts/browser-check.mjs, scripts/check-share.mjs). Inga
  `$VAR`/`$(...)` i kommandon. `tasklist` är UTF-16 → `grep -a`.
- Filer är CRLF; Vite är case-känslig (entry `index.html`, liten i). Git repo:
  `dist/` är gitignored.
- **Firebase (live projekt `gantt-9d2f2`):**
  - Rules **publiceras i Firebase Console** (Firestore → Rules) — `firestore.rules`
    i repot är källan, men deployn är manuell. Kolla konsolen efter envägen ändrade regler.
  - Private service-konto-nyckel ligger i `Rules/serviceAccount.json` (gitignorerad).
    **Skriv aldrig ut nyckeln** — aldrig i output, aldrig i commit.
  - `scripts/seed-firebase.mjs` är idempotent; testa den aldrig mot tom mock-data.
    Seed-skriptet använder DEMO_ACCOUNTS från `js/data/demoSeed.js`.
  - Alle inloggningsloopar körs i webbläsaren via Firebase Auth; demo-credentials
    (se README) är publicerade — håll dem åtskilda från riktiga miljön.
- **Browser-checks:** `scripts/browser-check.mjs` (VD: presentation/filter/klick),
  `scripts/check-resources.mjs` (admin, resurer-vy), `scripts/check-share.mjs`
  (chef skapar delnings-länk, budget får inte leaka). Scripten spawnar vite dev
  (strictPort 5173) vid behov; passera URL för att återanvända en igång process.
  `check-share.mjs` använder CHROME_PORT 9366.

