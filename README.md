# Project Planning Hub (T4 Gymnasieingenjör)

Verktyg som ersätter Excel för planering, uppföljning och presentation av projekt.
Modern, clean design (inspiration: Monday.com) — få huvudvyer, konsekventa knappar och
färger, låg komplexitet.

**Fem huvudvyer:** Start · Portfölj · Plan · Resurser · Management
(Plan stöder eget projekturval; Resurser och Management använder valt projekt.
Presentation är ingen huvudvy — den startas via knappen **Starta presentation** i Management.)
Startsidan visas efter inloggning och anpassar välkomsttext, sammanfattning och
genvägar efter användarens roll. Inloggningsskärmen har en animerad bakgrund —
växla mellan Lightfall, Beams · Ember och Ghost Fibers · Ember från React Bits
med bakgrundsväljaren; valet sparas lokalt i webbläsaren. Effekterna respekterar
inställningen för reducerad rörelse. Se `THIRD_PARTY_NOTICES.txt` för
licensinformation.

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

### Inloggning och roller

Appen är förseedad med demoanvändare. Klicka på **Konto** i sidhuvudet för att
logga ut. Admin kan hantera konton, ändra roller och tilldela projektåtkomst.
Projektägare behåller åtkomst; övriga projektroller ser bara projekt där de är
medlemmar. VD/Ledning ser hela portföljen.

| Roll | Användarnamn | Lösenord | Nuvarande åtkomst |
|---|---|---|---|
| Admin | `admin` | `admin123` | Konton, roller och projektmedlemskap; inte automatiskt projektens ekonomi |
| VD / Ledning | `vd1` | `vd123` | Hela portföljen, ledningsöversikt och budgetsammanfattning |
| Säljchef | `saljchef` | `saljchef123` | Tilldelade projekt; sälj-pipeline är inte implementerad |
| Säljare | `saljare` | `saljare123` | Tilldelade projekt, utan ekonomidetaljer |
| Projektledare | `pl1` | `pl123` | Ägda/tilldelade projekt, plan, risker och beslut |
| Utförare | `utforare` | `utforare123` | Tilldelade projekt och plan i läsläge; uppgiftsrapportering återstår |
| CFO / Ekonomi | `cfo` | `cfo123` | Ekonomidetaljer i tilldelade projekt, läsläge |
| Operations Manager | `chef` | `chef123` | Ägda/tilldelade projekt, plan, resurser och management |
| PMO | `pmo` | `pmo123` | Tilldelade projekt, resurser och management |

Rollerna kontrolleras i API:t på varje endpoint, och projektåtkomst kontrolleras
separat från rollen. Resurser och ändringshistorik begränsas till projektens
tilldelningsomfattning; bara Admin och VD har organisationsövergripande resursvy.
CFO ser ekonomiska detaljer för sina projekt; VD ser projektsammanfattning men
inte aktivitetsbudgetar. Ekonomisk redigering,
sälj-pipeline, utförarflöde och full PMO-governance är ännu inte implementerade.

**Extern gäst** är ingen inloggningsroll — extern åtkomst sker via en
tokeniserad, skrivskyddad länk till ett projekt. Länkarna saknar ännu
utgångsdatum; de kan återkallas från Management.

Sessioner sparas med hashad token i databasen och en HttpOnly/SameSite-cookie.
Lösenord lagras med salt och scrypt. Vid HTTPS: sätt `COOKIE_SECURE=true`.
Demoåterställning raderar inte konton eller filterval.

### Valuta och belopp

Basvalutan är **USD** — alla belopp i databasen lagras och matas in i USD
(formulärens etikett är "Budget (USD)"). I **Management**-vyn väljer du valuta
(USD, SEK eller EUR) med valutaväljaren i headern; valet sparas per användare
och gäller alla belopp i appen: portfölj, plan, management, presentation och
PDF-export. Delade read-only-länkar visar alltid USD.

Omräkningen använder en **fast växelkurs** som sätts i `.env`:

```env
FX_USD_SEK=10.50   # 1 USD = 10,50 SEK
FX_USD_EUR=0.88    # 1 USD = 0,88 EUR
```

Ändra värdena och starta om backend (`docker compose up -d --build backend`).
Presentationen visar belopp i kompakt format: `1 050 000` → `1,1 mkr`,
`1 000 000` → `1 mkr`, `1 500` → `1,5 tkr` (SEK använder mkr/tkr, USD m$/t$,
EUR m€/t€). Alla övriga belopp använder tusentalsavgränsare, t.ex. `15 750 SEK`.

### Planvyns filter och tidslinje

Öppna **Filter** i Planvyn och klicka på **Projekt, Status, Domän, Tribe** eller **Team** för att visa kryssrutorna.
Varje grupp stöder **Välj alla**, **Välj inga** och valfria kombinationer. Flera val
i samma grupp betyder något av alternativen; grupperna kombineras med OCH.
En helt tom grupp ger noll träffar. Utan organisationsfilter visas också
aktiviteter som saknar tilldelning. Filter, kolumner och zoom sparas på kontot
och återställs vid nästa inloggning. Alla projektval gäller både Gantt och tabell.

Vyn har 30 px höga rader. Med **Kolumner** kan du visa eller dölja **Period**
och **Ansvarig**. Status visas med gröna, gula och röda prickar.
Fäll ut eller ihop grupper i tidslinjens verktygsrad.
Kalenderexport visas när exakt ett projekt är valt.

**Egna färger:** i **Inställningar** väljer du accentfärg (används för
"IDAG"-markeringen och UI-accenter). Projekt- och teamfärger fördelas
automatiskt och används i Gantt-staplar. Valet sparas per användare.

För administratörer och redigerare:

- Dra vänster/höger kant för att ändra enbart start/slut.
- Klicka på en aktivitet eller milstolpe för att ändra datum i formuläret.
- Släpp för att spara direkt; **Esc** eller avbruten pekgest återställer förhandsvisningen.
- Fel vid sparande visas och flytten återställs. Samtidiga datumändringar avvisas
  med 409 och data laddas om, så en annan användares datum inte skrivs över.
- Beroendepilar följer med. Konflikter markeras och listas; andra aktiviteter
  flyttas inte automatiskt. Även en flytt av en föregångare kontrolleras.

**Dag / Vecka** visar klockslag och använder 15-minuterssteg vid dragning.
**1M / 3M / 6M / 12M / År** behålls med dagssteg. Mushjulet scrollar normalt;
Ctrl + mushjul ändrar zoom. Dubbelklicka en stapel eller klicka namnet för formuläret.

Formulärets **Ange klockslag** växlar mellan heldag och datum + tid.
Svensk tid (`Europe/Stockholm`) används vid visning och inmatning; datetime lagras
som ISO UTC med tidszon. Befintliga datum i `YYYY-MM-DD` behålls som heldagar med
inkluderande slutdatum. Ett datetime-slut är exkluderande. `.ics` exporterar
klockslag i UTC; en tidsatt milstolpe är en tidpunkt, enligt
[RFC 5545 §3.6.1](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.6.1).

### Återställa demo-data

Knappen **"Återställ demo"** i appens header (eller `POST /api/demo/reset`)
återseedar hela exempeldataset.

---

## Demo-flöde (5–7 minuter)

Seed-datan täcker allt: 4 projekt i olika R/G/Y-statusar, faser, aktiviteter
med budget, ≥2 beroenden, milstolpar, full resurshierarki (Domain → Tribe →
Team → Resurs), risker, problem och beslutslogg.

1. **Start (0:00)** — Logga in och se användarnamn, roll, en rollanpassad
   översikt och genvägar till de vyer du har behörighet till.
2. **Portfölj (0:30)** — Se projektkort med R/G/Y-badge, aktuell fas,
   nästa milstolpe (auto), total budget och
   "senast uppdaterad". Sök i fältet, filtrera på status eller fas.
   Klicka **"Nytt projekt"**, fyll i minimalt fältuppsättning, spara —
   projektet syns i listan. Klicka på ett projektkort → öppnar projektet.
2. **Plan/Gantt (1:30)** — Vägla mellan **Gantt** och **Tabell** i verktygsraden.
   Tabellen visar start, slut, progress %, ansvarig/team, budget, status och
   beroenden. Byt zoom: **1M / 3M / 6M / 12M / År** (även mushjulet).
   Filter: status (R/G/Y), team, nivå (projekt/fas/aktivitet).
   Lägg till aktivitet via **"Ny aktivitet"** (start, slut, progress, budget,
   status, ansvarig). Milstolpar ritas med egen symbol (diamant) som skiljer
   sig från aktivitetsstaplar. En milstolpe har status **Ej påbörjad**/**Klar**
   (inte progress-%); diamantens border är vit tills den blir grön när
   milstolpen är klar — automatiskt när alla dess direkta föregångare når 100 %.
3. **Beroenden (3:00)** — Aktiverade beroenden ("blocked by/depends on")
   visas som pilar/linjer i Gantt och som kolumn i tabellen. Seed-datan
   innehåller minst 2 beroenden; lägg till fler via **"Beroenden"**.
4. **Resurser (4:00)** — Hierarkin **Domain → Tribe → Team → Resurs** visas
   som trädet till vänster. Tabellen summerar behov per team över tid
   (utnyttjande % med R/G/Y-färgläggning). Tilldela person/team till
   aktiviteter via aktivitetens modal. Vid tilldelning visas förslag på
   personer/team baserade på ledig kapacitet (mest ledig först), med orsak
   t.ex. "40 % ledig v. 12–14".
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

- Inget mörkt läge, ingen critical path eller automatisk omplanering.
- Status är endast Röd/Gul/Grön; separata statusar som "on track / at risk /
  completed" finns medvetet inte (progress % är det egna fältet).
- PDF-export sker via webbläsarens skrivdialog ("Spara som PDF"), inte som
  servergenererad fil.
- Share-länkar är read-only och tokeniserade; återkallande av en token
  finns i API:t (`DELETE /api/projects/:id/share`) men inte i UI:t.
- Inbyggda konton och roller; ingen SSO eller självbetjänad lösenordsåterställning.
- Jira-integration (Jira-nycklar på aktiviteter) är valfri och ej
  inkluderad i denna leverans.

---

## API

Basis: `http://localhost:3001/api` (via UI:ets proxy `/api`).
Statusvärden: `GREEN` / `YELLOW` / `RED`.
Privata API-anrop kräver sessionscookie. Alla muterande anrop kräver
`X-Requested-With: ProjectPlanningHub`; klienten sätter den automatiskt.
Läsare får bara ändra sina egna filterinställningar. Datumfält på aktiviteter
accepterar `YYYY-MM-DD` eller ISO datetime med `Z`/UTC-offset och valideras före sparande.

| Metod | Endpoint | Beskrivning |
|-------|----------|-------------|
| GET | `/api/health` | Hälsokoll |
| GET | `/api/auth/session` | Aktuell användare och om första administratören måste skapas |
| POST | `/api/auth/setup` | Skapa första administratören, endast när konton saknas |
| POST | `/api/auth/login` / `/api/auth/logout` | Inloggning / ogiltigförklara session |
| GET / POST | `/api/auth/users` | Lista/skapa konton, endast administratör |
| GET / PUT | `/api/auth/preferences` | Egna sparade vyinställningar |
| PATCH | `/api/projects/work-items/:id/schedule` | Spara datum, kräver `start_date`, `end_date`, `expected_start`, `expected_end`; returnerar objekt + `conflicts` |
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
npm test                 # 44 tester, separat tillfällig databas och isolerade API-portar
node scripts/smoke.mjs   # Live-smoke: startar servern, kollar nyckel-API:t
npm run build            # Vite-produktionsbygge
```

Tester och smoke-test arbetar i `.test-data/` och återställer inte användarens databas.
Gantt-vyn är även manuellt verifierad i webbläsaren med 50 aktiviteter:
checkboxar (alla/inga/två projekt), sparade filter efter omladdning, dragning,
kantdragning, milstolpar, läsläge samt scrollning med synkade 30 px-rader.
Det äldre `scripts/browser-check.mjs` använder den tidigare layoutens selektorer
och är inte verifieringsskript för den nya vyn.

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
