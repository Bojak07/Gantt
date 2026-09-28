# Agent Handoff — Implementationsplan (Project Planning Hub)

Date: 2026-09-28 (uppdaterad) · Baseline: `npm test` 20/20 pass, `npm run build` clean,
`node scripts/smoke.mjs` all checks pass, Node v24.19.0.
Plan: se `IMPL_PLAN.md`. Denna fil är statusspårare + API-kontrakt.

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
- **README.md**: start (docker + npm), 5–7 min demo-flöde steg-för-steg, kända
  begränsningar, komplett API-tabell. Skrivs på svenska.
- Filer att behålla: `IMPL_PLAN.md`, `HANDOFF.md`, `Plan.md` (arkiverat), `README.md`.

## Nästa steg (om mer arbete behövs)

1. (Valfritt) Uppgift 8: Jira-stub — mock/import av Jira-nycklar till aktiviteter.
2. Eventuell städning: `[data-theme="dark"]`-CSS kvar som dead code i tokens/main.css.
3. Om tid: test för share-knappens modal (frontendentest finns ej i projektet idag).
