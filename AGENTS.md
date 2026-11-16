# AGENTS.md — ZupaViz (Gantt)

Projektregler och lärdomar för agenter som jobbar i denna kodbas.
Se `README.md` för aktuellt tillstånd, funktioner och demo-inloggningar.

## Pitfalls / lärdomar

- **Kontextstörning (agenten crashade ×2 2026-09-29):** ett grep utan tight
  include_pattern matchade den minifierade `dist/assets/index-*.js`-bundle → ett enda
  resultat ≈ 50k+ token. REGEL: grep ALDRIG i dist/; include_pattern =
  exakt relativ sökväg (t.ex. `src/components/plan/PlanView.jsx`); wildcardar
  (`src/**/*.jsx`) matchar INTE på denna maskin; läsning i linjeintervall
  (start_line/end_line) hellre än hel fil.
  - **Selfhostade modeller:** token-budget ~131k, två personer kan prompta
    parallellt → batcha verktygsanrop, håll output liten.
  - **Cloud-modeller:** behöver inte oroa sig om token-budgeten.
  - Inga subagenter (instabla — användarens order).
- Rebuilda frontend-containern efter varje frontend-ändring
  (`docker compose up -d --build frontend`), annars testar du mot gammal dist.
- CDP: programmatiskt `.click()` klickar GENOM overlays — för "kan inte trycka"-
  rapporter verifiera med riktiga klick: `Input.dispatchMouseEvent` +
  `document.elementFromPoint` (mönstret i browser-check TEST 5). Multi-rads evals:
  ALLTID blockform `(() => { ... return {...}; })()`; kort form `(() => ({...}))()` ger
  SyntaxError. Umlauter (ö, å, ä) i eval-strängar är OK.
- Terminal: bakgrundsprocesser dör när kommandot slutar — skriv script som spawnar
  child (mönster: smoke.mjs/browser-check.mjs). Inga `$VAR`/`$(...)` i kommandon.
  `tasklist` är UTF-16 → `grep -a`.
- Filer är CRLF; Vite i Linux-containern är case-känslig (entry `index.html`, liten i).
  `dist/` är git-tracked (gamla hash-ade assets visas deleted/untracked — normalt).
  Root `style.css` + `script.js` är legacy (används ej av Vite-appen).
- DB: SQLite `server/db/gantt_platform.db` (`node:sqlite`), auto-seed när tom,
  `POST /api/demo/reset` återseedar ("Återställ demo" i header); testkörs re-seedar .db.
