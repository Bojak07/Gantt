# Project Planning Hub (T4 Gymnasieingenjör)

Verktyg som ersätter Excel för planering, uppföljning och presentation av projekt.
Modern, clean design (inspiration: Monday.com) — få huvudvyer, konsekventa knappar och
färger, låg komplexitet.

**Fem huvudvyer:** Portfölj · Plan · Resurser · Management · Presentation
(de fyra sista filtrerar på valt projekt; Portfölj är toppnivå).

**Status är alltid Röd/Gul/Grön** (RED/YELLOW/GREEN) för projekt och aktiviteter.
Progress är ett eget %fält (0 % = ej startad, 100 % = klar).

---

## Starta systemet

### Med Docker (rekommenderat — kräver Docker Desktop)

```bash
docker compose up --build
```

| Tjänst     | Adress                          |
|------------|---------------------------------|
| UI (nginx) | http://localhost:8081 (se `.env`) |
| API (Express + SQLite) | http://localhost:3001/api/health |

- Konfiguration via `.env` (kopia av `.env.example`). `PORT` styr vilken
  host-port API:et exponeras på (inuti containern lyssnar det alltid på 3001).
  `FRONTEND_PORT` styr UI:ets host-port (standard 8080; satt till 8081 i
  medföljande `.env` eftersom 8080 är upptaget av en annan tjänst på denna
  maskin).
- Databasen (SQLite, `server/db/gantt_platform.db`) hängs in som volume och
  **persisterar mellan omstarter**. Den är auto-seedad vid första start.
- Stoppa med `docker compose down`.

### Utan Docker (utveckling)

Kräver Node.js ≥ 22.13 (`node:sqlite` är inbyggt).

```bash
npm install
npm run dev        # backend på :3001 + Vite på :5173 (proxy för /api)
```

UI: http://localhost:5173

### Återställa demo-data

Knappen **"Återställ demo"** i appens header (eller `POST /api/demo/reset`)
återseedar hela exempeldataset.

---

## Demo-flöde (5–7 minuter)

Seed-datan täcker allt: 4 projekt i olika R/G/Y-statusar, faser, aktiviteter
med budget, ≥2 beroenden, milstolpar, full resurshierarki (Domain → Tribe →
Team → Resurs), risker, problem och beslutslogg.

1. **Portfölj (0:00)** — Öppna http://localhost:8080. Se projektkort med
   R/G/Y-badge, aktuell fas, nästa milstolpe (auto), total budget och
   "senast uppdaterad". Sök i fältet, filtrera på status eller fas.
   Klicka **"Nytt projekt"**, fyll i minimalt fältuppsättning, spara —
   projektet syns i listan. Klicka på ett projektkort → öppnar projektet.
2. **Plan/Gantt (1:30)** — Vägla mellan **Gantt** och **Tabell** i verktygsraden.
   Tabellen visar start, slut, progress %, ansvarig/team, budget, status och
   beroenden. Byt zoom: **1M / 3M / 6M / 12M / År** (även mushjulet).
   Filter: status (R/G/Y), team, nivå (projekt/fas/aktivitet).
   Lägg till aktivitet via **"Ny aktivitet"** (start, slut, progress, budget,
   status, ansvarig). Milstolpar ritas med egen symbol (diamant) som skiljer
   sig från aktivitetsstaplar.
3. **Beroenden (3:00)** — Aktiverade beroenden ("blocked by/depends on")
   visas som pilar/linjer i Gantt och som kolumn i tabellen. Seed-datan
   innehåller minst 2 beroenden; lägg till fler via **"Beroenden"**.
4. **Resurser (4:00)** — Hierarkin **Domain → Tribe → Team → Resurs** visas
   som trädet till vänster. Tabellen summerar behov per team över tid
   (utnyttjande % med R/G/Y-färgläggning). Tilldela person/team till
   aktiviteter via aktivitetens modal.
5. **Management (5:00)** — Dashboard: statusfördelning (R/G/Y), nästa
   milstolpar, topp risker & problem, topp beroenden och resursläge per team.
   Beslutslogg nedan — **"Logga beslut"** (beslut, datum, ansvarig).
6. **Presentation (5:30)** — Klicka **"Starta presentation"** i Management.
   Fyra sektioner: **Översikt, Plan, Resurser, Risker/Beroenden** — navigera
   med knapparna eller piltangenterna. Hela skärmen via **Helskärm**.
   **"Exportera PDF"** öppnar skrivdialogen → välj "Spara som PDF".
7. **Extern delning + kalender (6:00)** — I Management (med projekt valt):
   **"Dela projekt"** → kopiera länken → öppna i ett nytt fönster. Vyxn är
   helt **read-only** (inga ändringar via delnings-API:t). I Plan:
   kalanderknappen laddar ner en **.ics-fil** med alla milstolpar — importera
   den i Outlook/Google Calendar.

---

## Kända begränsningar

- Inget mörkt läge, ingen critical path, ingen drag/drop, ingen
  auto-scheduling — avsiktligt avgränsat i briefen.
- Status är endast Röd/Gul/Grön; separata statusar som "on track / at risk /
  completed" finns medvetet inte (progress % är det egna fältet).
- PDF-export sker via webbläsarens skrivdialog ("Spara som PDF"), inte som
  servergenererad fil.
- Share-länkar är read-only och tokeniserade; återkallande av en token
  finns i API:t (`DELETE /api/projects/:id/share`) men inte i UI:t.
- En användare i taget — inga konton eller inloggningshantering.
- Jira-integration (Jira-nycklar på aktiviteter) är valfri och ej
  inkluderad i denna leverans.

---

## API

Basis: `http://localhost:3001/api` (via UI:ets proxy `/api`).
Statusvärden: `GREEN` / `YELLOW` / `RED`.

| Metod | Endpoint | Beskrivning |
|-------|----------|-------------|
| GET | `/api/health` | Hälsokoll |
| GET | `/api/projects` | Alla projekt + `status`, `phase`, `nextMilestone`, `totalBudget`, `updated_at`, `progress`; work items med `budget` |
| POST | `/api/projects/projects` | Skapa projekt |
| PUT | `/api/projects/projects/:id` | Uppdatera projekt (uppdaterar `updated_at`) |
| DELETE | `/api/projects/projects/:id` | Ta bort projekt |
| GET | `/api/projects/:id` | Detaljvy för ett projekt |
| POST / PUT / DELETE | `/api/projects/phases` (+`/:id`) | Faser |
| POST / PUT / DELETE | `/api/projects/work-items` (+`/:id`) | Aktiviteter (accepterar `budget`) |
| GET | `/api/hierarchy` | Resurshierarkin Domain → Tribe → Team → Resurs |
| POST / PUT / DELETE | `/api/hierarchy/domains\|tribes\|teams\|people` (+`/:id`) | Hierarki-admin |
| GET | `/api/capacity/matrix` | Behov per team/tribe/domain över tid |
| GET / POST | `/api/assignments` | Tilldelningar person/team → aktivitet |
| GET / POST | `/api/dependencies` (+DELETE `/:id`) | Beroenden (FS-länk aktivitet→aktivitet) |
| GET | `/api/history` | Ändringshistorik |
| GET | `/api/decisions?project_id=` | Beslutslogg (valfritt project-filter) |
| POST / PUT / DELETE | `/api/decisions` (+`/:id`) | Beslut |
| GET / POST | `/api/projects/:id/risks` | Risker (likelihood/impact HIGH/MEDIUM/LOW, OPEN/CLOSED) |
| PUT / DELETE | `/api/risks/:id` | Risk |
| GET / POST | `/api/projects/:id/issues` | Problem (severity, resolved_at vid CLOSE) |
| PUT / DELETE | `/api/issues/:id` | Problem |
| POST | `/api/projects/:id/share` | Skapa tokeniserad share-länk → `{token, url:'/share/'+token}` |
| GET | `/api/share/:token` | Read-only bundle: `project, phases, workItems, dependencies, hierarchy, risks, issues, decisions`. **Inga mutationer.** |
| DELETE | `/api/projects/:id/share` | Återkalla share-token |
| GET | `/api/projects/:id/milestones.ics` | Giltig ICS (VEVENT per milstolpe, CRLF) |
| POST | `/api/demo/reset` | Återseeda demo-data |

Share-vyn renderas av samma React-app på rutorna `/share/:token`
(SPA-fallback i nginx; Vite-dev-servern gör samma sak i utveckling).

---

## Tester & verifiering

```bash
npm test                 # 20 tester (API, beräkningar, RAID, share, ICS)
node scripts/smoke.mjs   # Live-smoke: startar servern, kollar nyckel-API:t
npm run build            # Vite-produktionsbygge
```

## Struktur

```
server/            Express API (routes/), SQLite (db/), beräkningar (services/)
src/               React-app: components/ (portfolio, plan, resources,
                   management, presentation, share), services/api.js, styles/
tests/             node:test-suite (API + beräkningar)
scripts/smoke.mjs  Live-smoke-test
Dockerfile         Backend (node:24-alpine)
Dockerfile.frontend  Vite-build → nginx (SPA-fallback + /api-proxy)
docker-compose.yml   backend :3001 + frontend :8080
```
