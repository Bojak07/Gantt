# Agent Handoff — Implementationsplan (Project Planning Hub)

## Kundfeedback 2026-10-22 – aktuell version

Användaren valde bildförslag **A: utfällbara checkboxfilter** och inbyggd inloggning.
Det ersätter tidigare avgränsningar om ingen dragning och inga konton nedan.

- Ny kompakt PlanView, 30 px-rader, valbara extrakolumner och en gemensam
  scrollbehållare med fast aktivitetsträd och rubrik.
- Fritt flerval för projekt/team/tribe/domain/status, alla/inga/valfri kombination;
  samma resultat i Gantt och tabell. Inställningar sparas per konto via API.
- Dra för att flytta, kantdra för start/slut, flytta milstolpar. PATCH-sparande
  med förväntade originaldatum skyddar mot överskrivning; fel återställer preview.
- Beroenden uppdateras visuellt och varnar i båda riktningarna, även när en
  föregångare flyttas. Ingen automatisk kaskadflyttning.
- Datum + tid i formulär/API, dag/vecka med timmar, gamla månads-/årslägen kvar.
  Svensk visning, UTC-datetime, äldre datum kvar som heldagar. ICS tar med tid.
- Konton: ADMIN/EDITOR/VIEWER. Första administratören skapas i appen; sedan
  skapar administratörer övriga konton. Sessioner och roller verifieras i API:t.
  Läsare kan spara sin egen vy. SSO och lösenordsåterställning ingår inte.
- Backend-Dockerfile kopierar nu även `shared/` (tids-/schemalogik).
- Testerna använder en separat databas och startar egna servrar på lediga portar.

Verifierat: **30/30 tester**, smoke-test godkänt. Webbläsare med isolerat dataset:
50 aktiviteter, 67 rader inklusive grupper, 30 px radhöjd, fungerande scrollning;
flytt, kantdragning och milstolpe sparas, två projekt/inga projekt fungerar,
filter och datum överlever omladdning, läsare kan inte dra.
Se README för start och detaljer. Inga commits skapade.

Tidigare `browser-check.mjs` använder gamla PlanView-selektorer och saknar
inloggningsflöde; använd inte dess Plan-test för den nya vyn utan uppdatering.

Date: 2026-09-29 · **Svara på svenska.** Maskin: Windows, Git Bash (sh), Node v24.19.0.
Baseline (verifierad 2026-09-29): `npm test` 0 fail · `npm run build` clean ·
`node scripts/browser-check.mjs` alla steps OK (TEST 1–5, inkl. org-filter + riktiga
musklick) · docker-stack körs (backend healthy :3001, frontend :8081).
Projekt: `C:\Users\jakob.ternstrom\Desktop\Gantt` (git-repo, ocommitade ändringar —
commita INTE om det inte efterfrågas). Plan: se `IMPL_PLAN.md`.

## Bugfix-pass (2026-09-28) — klart

Fyra rapporterade UI-buggar fixade, utrusna (docker rebuild) och verifierade live i
headless Chrome (`node scripts/browser-check.mjs` — alla steps OK 2026-09-28):

1. **Resursvyn: listan gick ej att scrolla.** Rötorsak: `.matrix-container` har
   `overflow: hidden` → som flex-item med `min-height: 0` krympte den till kvarvarande
   höjd och klippte tabellen istället för att sidan scrollades. Fix: `> * { flex-shrink: 0; }`
   i `.resources-view-container` — **samma mönster förebyggdes i alla 4 vyer**
   (`.presentation-view-container`, `.portfolio-view`, `.management-view`). Mätt: resursvyn
   overflow 1596 px, `scrollTop` fungerar; presentations Plan-sektion overflow 1141 px.
2. **Presentations-banner var svart** → uppdaterat 2026-09-28 efter användarfeedback:
   användaren ville ha "Strategisk portfölj"-texten och bakgrundsfärgen bort. Fix i
   `src/styles/presentation.css`: bannern är nu ett neutralt kort (`background:
   var(--bg-secondary); border: 1px solid var(--border-color); box-shadow:
   var(--shadow-sm)`) — ingen gradient alls. I `PresentationView.jsx` renderas badge +
   `<h2 class="presentation-banner-title">` bara när ett projekt är valt; i portföljscope
   visar bannern bara raden "N projekt · M resurser · K team" + KPI:erna. Textfärger via
   tokens (`--text-primary/-secondary/-muted`); KPI:erna Gröna/Gula/Röda behåller inline
   `--status-*`-färger. `@media print`-override oförändrat. Verifierat: `bannerBg:
   "none"` (ingen gradient), `bannerTitle: null` utan val, 4 projekt-rader.
3. **Bara ett projekt i presentationsurvalet** (samma i sektionen Plan). Avsett beteende
   (`IMPL_PLAN.md` §3: de fyra sista vyerna är per valt projekt) men ingen UX-indikering.
   Fix i `PresentationView.jsx`: knapp **"Visa hela portföljen"** i kontrollraden när ett
   projekt är valt (sätter `selectedProjectId=null`), annars label **"Hela portföljen"**.
   Mätt: valt projekt → 1 rad + knapp; klick → 4 rader + label.
4. **Planvyn: "Klart" och "Ansvarig" för nära varandra** i tree-body. Rötorsak:
   "ANSVARIG" (versaler, 11px bold) är ~64 px bred men kolumnen var 40 px → flöt över mot
   "KLART" (45 px). Fix i `src/styles/gantt.css`: `.tree-header-col-assignee` +
   `.tree-meta-assignee` 40 → 72 px.

## Org-filter i Planvyn (2026-09-28) — klart

Användaren bekräftade att tribe- och domain-nivåer ska läggas till i Planvyns filter
(IMPL_PLAN uppgift 2 "Filter: team/tribe/domain" är nu uppfyllt). Tre oberoende selects
"Alla domäner" / "Alla tribes" / "Alla teams" i toolbar:n (AND-semantik, i ordningen
Domain → Tribe → Team), matchning via `teamOrgMap` (team-id → tribe-id → domain-id från
`hierarchyData`). Filtrerar både Gantt-träet (`visibleRows`) och tabellvyn (`tableRows`).
Verifierat: npm test 0 fail, build clean, docker rebuild, browser-check inkl. nytt TEST 4
(alla steps OK: baseline 21 rader, varje domän/tribe reducerar, ALL återställer).

**Notera:** `scripts/browser-check.mjs` TEST 3 är reparerat — multi-rads evals i kort form
`(() => ({...}))()` gav "Unexpected end of input" i CDP-expression-parsern; alla evals är nu
i blockform `(() => { ... return {...}; })()` med `evalStep(label, expr)` så fel pekar på
exakt steg.

## Presentationstext (2026-09-29) — KLART · 5 MIN · KUNDVÄND VISSNING

Tre versioner samma dag: (1) 15-min-text med alla påståenden verifierade mot koden
(portfölj sök + status- + fas-filter, plan-tabellens kolumner, ICS-knapp, management-
kort, presentationssektioner, share = strikt read-only); (2) "Gör om presentationen
till att vara fem minuter" → `PRESENTATION_15MIN.md` ersattes av `PRESENTATION_5MIN.md`
(15-min-filen borttagen; ej commitad → finns ej i git, regenerera om den behövs);
(3) "presentationen är för kunden/beställaren — mer som en vissning för vad vi tror
kunden vill ha utifrån projektbeskrivningen" → `PRESENTATION_5MIN.md` omskriven i
kundvänd vissnings-ton: "ni" i stället för "man", varje vy kopplad till vad
beskrivningen säger, avslut = "det här är en vissning — nästa steg är er feedback".
Ca 730 ord ≈ 5 min @140 ord/min, 8 avsnitt med tidsmarkörer; [hakparenteser] =
scenriktning som inte läses upp. Samma verifierade påståenden — ingen ny kodsanning
behövdes. Stav-/svarsfelen som noterades 2026-09-29 (rubrik "7.Extern",
"endata-läsbar" ×3, motstridigt Jira-uttalande) är fixade i 5-min-versionen.

## Öppna frågor (ej blockerande)

- "Hela portföljen"-labeln i presentationskontrollraden: användaren frågade om den är
  nödvändig. Svarat att den är en statusindikator (motstycke till "Visa hela
  portföljen"-knappen) och rekommenderat att behålla; borttagning erbjudet. Användaren
  har inte beslutat — rör ej utan bekräftelse.
- Användaren rapporterade en gång att "han inte kan trycka på något" i presentationsvyn
  — verifierat MED RIKTIGA MUSKLICK (TEST 5) att allt i kontrollraden är klickbart;
  svarat med förklaring (vad som är/är ej interaktivt) + hard-refresh-tip. Om rapporten
  kommer igen: kör TEST 5 först.

## UX-städning + nya exempelnamn (2026-11-03) — klart

- Seed: alla projekt/faser/aktiviteter har nya, lättbegripliga svenska exempelnamn
  ("Projekt A – Flytt till molnet" → "Fas 1 – Grundplattform" → "1.1 Sätta upp molnmiljö",
  "Milstolpe – …"). Bokstäverna A–D följer startdatum (= API:ts sortering). Org-namn,
  roller, risker, problem och beslut också på svenska. ID:n oförändrade (tester OK).
  Befintlig DB behåller gamla namn tills "Återställ demo" körs.
- Globalt projektval flyttat till headern (gäller Plan/Resurser/Management/Presentation,
  delar `selectedProjectId`). Plan-trädet följer nu valet (tidigare bara tabellen).
- Plan: verktygsrad i två rader (vy/sök/Filter + skapa-knappar; tidslinjekontroller +
  legend + "Idag"). Filter (status/domän/tribe/team/nivå) i utfällbar rad med räknare
  och "Rensa filter". Trädet: R/G/Y-prick, svenska datum ("15 jan – 30 nov"), allt utfällt
  som standard, hovringsknappar (lägg till/redigera/ta bort), tomläge.
- Svenska månader/datum i hela appen (`dateUtils`), beroendetyper i klartext
  (`depTypeLabel`), "Progress" → "Klart", startvy = Portfölj, brand "ZupaViz",
  `lang="sv"`, ThemeProvider + dark-tokens borttagna (ThemeContext.jsx är nu oanvänd).
- Portfölj/Presentation visar inte längre passerade milstolpar som "nästa".
- Tema: användarens ZupaViz-palett (`--bg-main`, `--accent-main` #421a4f m.fl.) ligger överst i
  `src/styles/tokens.css`; appens tokens (`--primary`, `--bg-primary` …) mappas på den. Byt
  färger där, inte i komponenterna. Brand = **ZupaViz**.
- Tidslinjen är centrerad: `getCenteredViewport(zoom, centerDate)` i `dateUtils.js` ger ett
  fönster (1 mån=31 d, 3 mån=91, 6 mån=183, 12 mån=365, 2 år=731) med centerDate exakt i mitten
  och anpassat till bredden (ingen sidscroll). Standard = idag; ‹ › bläddrar ett halvt fönster,
  "Idag" centrerar igen. "Helår" ersatt av "2 år" (12 mån finns kvar). Mushjul scrollar rader;
  Ctrl+hjul zoomar.
- Alla `<select>` har egen stil (main.css, sektionen "Dropdowns"): egen pil, accentfärgad fokus,
  `.is-active` när ett filter är satt.

## Mission

Implementera `IMPL_PLAN.md` (T4-lämning): R/G/Y-status, portfölj med sök/filter/kort,
Gantt-tabell + aktivitetsbudget, 4-nivå-resursvy, presentation med sektioner + PDF,
RAID-light, tokeniserad read-only share, .ics-export, docker, README/API-dok.

## Fastslagna beslut (rör ej)

- Status = **GREEN / YELLOW / RED** (DB-värden) för projects, phases, work_items. Progress = eget %fält.
- Inget mörkt läge. Presentation = femte fliken.
- Resurshierarki = exakt Domain → Tribe → Team → Resurs (person). Ingen "specialist"-roll.
- Beroende = enkel FS-länk aktivitet→aktivitet. Ingen critical path / drag-drop / auto-scheduling.
- All användartext på svenska. Share = strikt read-only.

## Uppgiftsstatus (IMPL_PLAN.md avsnitt 5) — NU

| # | Uppgift | Status |
|---|---------|--------|
| 1 | Portföljvy (sök, filter, kort, skapa, klick→projekt) | ✅ klar |
| 2 | Plan/Gantt (tabellvy, budget, zoom 1M/3M/6M/12M/År, filter, beroendepilar + kolumn) | ✅ klar |
| 3 | Resurser (4-nivå i UI, tilldelning, behov per team över tid) | ✅ klar |
| 4 | Management + Presentation (4 sektioner, helskärm, PDF via skrivdialog, "Starta presentation") | ✅ klar |
| 5 | RAID-light + beslutslogg (risks/issues routes + UI, decisions `?project_id=`) | ✅ klar |
| 6 | Extern share (token, `/share/:token` read-only, SPA-fallback) + .ics-export + **share-knapp i Management** | ✅ klar |
| 7 | Docker (Dockerfile, Dockerfile.frontend, nginx.conf, docker-compose.yml, .env/.env.example) + README + API-dok + seed | ✅ klar — `docker compose up --build` verifierad live (se nedan) |
| 8 | Jira-stub (valfritt) | ⬜ ej gjord (valfritt, ej startat) |

**Docker verifierad live (2026-09-28)**: `docker compose up --build` — backend healthy,
UI 200 på **http://localhost:8081**, API-proxy OK (4 projekt), `/share/:token`-fallback OK.
Två saker att veta:
- `Index.html` → `index.html` (git mv): Vite i Linux-containern är case-känslig och
  hittar bara `index.html` (Windows-lokalt bygg gick igenom med versal I).
- Port 8080 är upptagen av `stoat-caddy-1` på denna maskin → `FRONTEND_PORT=8081` i
  `.env` (konfigurerbart via `.env`; default i `.env.example` är 8080).

## Värt att veta

- **Smoke-test**: `node scripts/smoke.mjs` startar servern (direct-run-på, som i docker)
  på port 3999, verifierar enriched projects, share read-only (inkl. att PUT på
  `/api/share/:token` nekas), ICS (CRLF + VEVENT), risks/issues CRUD, decisions-filter.
- **Share-knapp** (ny i denna pass): ManagementView → "Dela projekt" (endast när ett
  projekt är valt) → modal med länk `window.location.origin + /share/:token` + kopiera.
  ShareView renderas standalone på `/share/`-rutor (App.jsx). Nginx har SPA-fallback
  (`try_files $uri $uri/ /index.html`) så länkar fungerar i docker; Vite gör samma i dev.
- **Docker-layout**: backend `node:24-alpine` (`npm ci --omit=dev`), frontend multi-stage
  (vite build → `nginx:1.27-alpine`), compose: backend :3001 (healthcheck wget, volume
  `./server/db:/app/server/db` för SQLite-persistens) + frontend :8080 (SPA + /api-proxy
  till `backend:3001`). `PORT` i `.env` = host-port för API. `.dockerignore` utesluter
  node_modules/dist/db-filer/.env.
- **DB**: `server/db/gantt_platform.db` (SQLite, `node:sqlite`, Node ≥ 22.13).
  Auto-seeds när tom; `POST /api/demo/reset` återseedar; "Återställ demo" i header.
  Testkörs re-seedat — ändrad .db är normal.
- **Dev utan docker**: `npm run dev` = server :3001 + vite :5173 (proxy /api).
- **Browser-check**: `node scripts/browser-check.mjs [url]` (default http://localhost:8081)
  startar headless Chrome via CDP och verifierar resursvyn-scroll, presentationens banner
  (neutral bakgrund utan val, ingen "Strategisk portfölj"-titel; projektnamn + scope-knapp
  med valt projekt), presentations-scope (valda projekt ↔ hela portföljen),
  Plan-sektionens scroll, Planvyns org-filter (TEST 4: varje domän/tribe reducerar
  synliga aktivitetsrader, ALL återställer) och riktiga musklick i presentationsvyn
  (TEST 5: `Input.dispatchMouseEvent` + `elementFromPoint`-hit-test — sektionstabbar
  och kontroller ska vara översta och byta sektion; programmatiskt `.click()` räcker
  EJ då det klickar genom overlays).
- **"Alla nivåer" i Planvyn** (`PlanView.jsx`) filtrerar plantreets nivåer (Alla nivåer /
  Endast projekt / Endast faser / Endast aktiviteter = Projekt → Fas → Aktivitet). Det är
  INTE resurshierarkin Domain → Tribe → Team → Resurs (den finns i Resurservyn).
- **Org-filter i Planvyn**: "Alla domäner"/"Alla tribes"/"Alla teams" (AND-semantik) —
  se "Org-filter i Planvyn"-sektionen ovan. Rör ej utan behov.
  Kräver att appen körs. Kräver Chrome på standardplatsen (se skriptets spawn).
- **README.md**: start (docker + npm), 5–7 min demo-flöde steg-för-steg, kända
  begränsningar, komplett API-tabell. Skrivs på svenska.
- Filer att behålla: `IMPL_PLAN.md`, `HANDOFF.md`, `Plan.md` (arkiverat), `README.md`,
  `PRESENTATION_5MIN.md` (5-min presentationstext, se ovan).

## Nästa steg (i ordning)

1. (Valfritt) Uppgift 8: Jira-stub — mock/import av Jira-nycklar till aktiviteter.
2. Eventuell städning: `[data-theme="dark"]`-CSS kvar som dead code i tokens/main.css.
3. Alla ändringar är ocommitade i git-repot — commita först när användaren efterfrårar.

## Pitfalls / lärdomar

- **Kontextstörning (agenten crashade ×2 2026-09-29):** ett grep utan tight
  include_pattern matchade den minifierade `dist/assets/index-*.js`-bundle → ett enda
  resultat ≈ 50k+ token > 131k-kontexten. REGEL: grep ALDRIG i dist/; include_pattern =
  exakt relativ sökväg (t.ex. `src/components/plan/PlanView.jsx`); wildcardar
  (`src/**/*.jsx`) matchar INTE på denna maskin; läsning i linjeintervall
  (start_line/end_line) hellre än hel fil. Token-budget ~131k, fem andra personer kan
  prompta parallellt → batcha verktygsanrop, håll output liten. Inga subagenter
  (instabla — användarens order).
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
