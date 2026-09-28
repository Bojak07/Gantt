# Implementationsplan — Project Planning Hub (T4 Gymnasieingenjör)

## 1. Kontext
Verktyg som ersätter Excel för planering, uppföljning och presentation av projekt. Modern,
clean, professionell design (inspiration: Monday.com). Få huvudvyer, konsekventa knappar/färger/ikoner,
låg komplexitet – användaren ska förstå gränssnittet utan utbildning.

Tech: Behåll den befintliga stacken (React 19 + Vite + Express + `node:sqlite`) och kodkonventionerna.
Bygg på det som finns, skriv inte om från noll. Systemet ska startas med
`docker compose up --build` (frontend + backend + databas), konfiguration via `.env`/`.env.example`.

## 2. Beslut som är fastslagna (ändra ej utan att fråga)
- Inget mörkt läge.
- Status = endast R/G/Y (Röd/Gul/Grön) för både projekt och aktiviteter. Ingen "on track / at risk /
  delayed / completed / not started". Progress är ett eget %fält (0 % = ej startad, 100 % = klar).
- Presentation = egen huvudvy (femte fliken), inte undersida under Management. "Starta presentation"-
  knapp i Management hoppar dit.
- Resurshierarki = exakt 4 nivåer: Domain → Tribe → Team → Resurs (person). Ingen "specialist"-roll.
- Ingen critical path, ingen drag/drop, ingen auto-scheduling.
- Beroenden = enkel länk ("blocked by/depends on") aktivitet → aktivitet, visualiserad med pilar i
  Gantt och/eller som kolumn i tabellen.

## 3. Navigation (5 huvudvyer)
Portfölj (toppnivå, alla projekt) · Plan · Resurser · Management · Presentation
(de fyra sista är per valt projekt).

## 4. Nuvarande läge (verifierat mot repos 2026-09-28 — se HANDOFF.md)
Förebart: 5-vyernavigation, 4-nivåhierarki i schemat, Gantt med zoom/milstolpar/beroenden,
resursvy med kapacitetsmatris, decision log, CRUD via modaler, seed + reset.
Saknas/ofullständigt: R/G/Y-status (idag ON_TRACK/AT_RISK/…), portfölj-sök/filter + översiktskort,
aktivitetsbudget, share-länk, .ics-export, risker/issues-tabeller, presentation med sektioner,
docker, README/API-dok.

## 5. Uppgiftslista (ordning — varje uppgift demonstrerbar innan nästa)
1. **Portföljvy**: lista projekt (sök text + filter status R/G/Y, gärna fas), "Skapa nytt projekt"
   (knapp/modal), klick → projektvy, översiktskort: status R/G/Y, fas, nästa milstolpe (auto =
   närmaste framtida), total budget (summa), sammanfattning, senast uppdaterad (auto).
2. **Plan/Gantt – komplettera**: tabellvy över aktiviteter (start, slut, progress %, ansvarig/team,
   budget, resursbehov, status), milstolpar med egen symbol (diamant) i skiljande färg, zoom
   1/3/6/12 mån + årsöversikt, filter team/tribe/domain + status, beroenden "blocked by/depends on"
   per aktivitet (pilar i Gantt + kolumn i tabellen).
3. **Resurser – komplettera**: hierarkin Domain → Tribe → Team → Resurs synlig i UI:t, tilldelning av
   person/team till aktiviteter, resursvy som summerar behov per team över tid (enkel tabell räcker).
4. **Management + Presentation**: Managementvy (status, nästa milstolpar, topp risker/issues, topp
   beroenden, resursläge). Presentation (egen huvudvy): helskärm + sektioner Översikt, Plan, Resurser,
   Risker/Beroenden, enkel navigation (knappar/piltangenter), PDF-export. "Starta presentation"-knapp.
5. **RAID-light + Beslutslogg**: listor Risker, Issues, Dependencies. Beslutslogg: beslut (text),
   datum, ansvarig.
6. **Extern delning + Kalender**: tokeniserad share-länk (generera token, ruta /share/:token, helt
   read-only — inga mutationer via delnings-API:t). .ics-export av milstolpar (giltig ICS, VEVENT per
   milstolpe).
7. **Dokument + seed**: README (docker compose up --build, demo-flöde 5–7 min, kända begränsningar),
   API-dokumentation (minst endpointlista), seed-data: exempelprojekt som täcker allt (flera
   aktiviteter i olika R/G/Y, ≥2 beroenden, milstolpar, full resurshierarki, risker/issues,
   beslutslogg), seed körs automatiskt vid första start.
8. **(valfritt, endast om tid kvar): Jira-stub** — mock/import av Jira-nycklar till aktiviteter.

## 6. Minimikrav på API (anpassat till befintlig struktur — se HANDOFF.md för kontraktet)
- GET/POST /api/projects, GET /api/projects/:id
- GET/POST/PUT /api/projects/:id/activities (här: /api/projects/work-items)
- GET /api/resources (hierarki)
- GET /api/projects/:id/risks, GET /api/projects/:id/decisions
- POST /api/projects/:id/share (skapar token), GET /api/share/:token (read-only data)
- GET /api/projects/:id/milestones.ics
- GET /api/projects/:id/presentation.pdf (eller PDF genereras client-side)

## 7. Definition of done — kundens acceptanskriterier
- ✅ docker compose up --build startar utan fel.
- ✅ Portfölj: skapa projekt och se det i listan.
- ✅ Plan: lägga in aktiviteter + milstolpar, se dem i Gantt med zoom 3/6/12 mån + år.
- ✅ Beroenden: minst 2 beroenden, tydligt synliga.
- ✅ Resurser: resursbehov per team/tribe/domain.
- ✅ Management: dashboard + presentationsläge + PDF-export.
- ✅ Extern delning: share-länk öppnas och är read-only.
- ✅ Kalender: .ics laddas ner och milstolpar importeras i kalender.

## 8. Allmänna regler
- All användartext på svenska.
- Konsekvent UI: samma knappar, samma R/G/Y-färger för status överallt, samma ikoner.
- Ingen dataläckage: share-länkar strikt read-only.
- Arbete iterativt: en uppgift i taget, kör applikationen och verifiera dess del av avsnitt 7
  innan nästa.
- Håll avgränsningarna i avsnitt 2 – ingen scope creep.
