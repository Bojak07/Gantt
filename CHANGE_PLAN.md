# Ändringsplan — ZupaViz (Gantt)

Status: Godkänd av ägaren 2026-11-12. Denna plan åsidosätter motsvarande beslut i
`IMPL_PLAN.md` och `HANDOFF.md` (särskilt "presentation som femte flik").

## Regler för implementation

- React 19 + Vite + Express + SQLite (`node:sqlite`). Bygg på befintlig kod, följ befintliga mönster.
- All användartext på svenska.
- Inget mörkt/ljust läge — enbart egna färger (avsnitt 2).
- Efter varje avsnitt: `npm test`, `npm run build`, verifiera i webbläsare.
- Uppdatera `README.md` när beteende ändras (demo-inloggningar, valuta, roller).

## 1. Gantt & milstolpar

### 1.1 Milstolpe-status istället för procent

- Milstolpar (`work_items.is_milestone = 1`) visar inte progress-%.
- Nytt fält `milestone_status` på `work_items`: `NOT_STARTED` ("Ej påbörjad") / `DONE` ("Klar"). Standard `NOT_STARTED`.
- Manuell statusväljare i `WorkItemModal` för milstolpar (progress-fältet döljs för milstolpar).
- **Automatisk status:** en milstolpe blir `DONE` när **alla dess direkta föregångare**
  (rader i `dependencies` där `successor_id` = milstolpen, samma projekt) har `progress = 100`.
  Regeln utvärderas server-side när en föregångares progress sparas.
  Om en föregångare senare sjunker under 100 % återställs statusen till `NOT_STARTED`
  (sista skrivningen gäller — manuell status i modalen kan alltså skrivas över av regeln).
- Gantt-diamant: vit border (`milestone-neutral`) → grön border när `DONE`.
- Tabellens "Klart"-kolumn visar status-texten ("Ej påbörjad"/"Klar") för milstolpar istället för %.

### 1.2 Portfölj: milstolpar per projekt

- Portföljkort visar antal milstolpar och antal klara, t.ex. "Milstolpar: 3/5".

### 1.3 Horisontell scroll

- **Avstådd** (ägarbeslut). Behåll centrerad viewport (`getCenteredViewport`) och `overflow-x: hidden`.

## 2. Egna färger (per användare)

- Accentfärg väljs i inställningsmenyn. Används för:
  - "IDAG"-markeringen i Gantt (idag röd `#ef4444`, `.today-marker` i `src/styles/gantt.css`),
  - generella UI-accenter (knappar, markeringar, länkar).
- Projekt- och teamfärger **fördelas automatiskt** (palett i ordningsföljd), ingen manuell färgväljare.
- Färgerna används **bara i Gantt-staplar** (bars per projekt/team).
- Spara/läs via `GET/PUT /api/auth/preferences` (per inloggat konto).

## 3. Resursrekommendationer

- Vid tilldelning (assignment) visas förslag på **personer och team**.
- Förslagen baseras på **ledig kapacitet** = total tillgänglig kapacitet (timmar) − planerade timmar, för aktuell period.
- Sortering: **mest ledig först**.
- Varje förslag visar orsak, t.ex. "40 % ledig v. 12–14".

## 4. Management & presentation

- **Presentationsfliken tas bort ur headern.**
- I Managementvyn: knapp "Starta presentation" som navigerar till presentationsvyn
  (vyn finns kvar som vy/ruta, ej som huvudflik).
- **Valutaväljare** (SEK, EUR, USD) i Management. **Basvaluta: USD** (verktyget används av banker).
- Omräkning: **fast kurs i `.env`** — `FX_USD_SEK`, `FX_USD_EUR` (USD = 1).
- Alla belopp i Management, presentation och PDF följer valet.
- Valuta + siffertformat gäller **app-vidt** (alla belopp).

## 5. Mer begripliga siffror

- Tusentalsavgränsare app-vidt, svenskt format (t.ex. 1 050 000).
- **mkr/tkr bara i presentationsvyn:**
  - ≥ 1 000 000 → "X mkr" (1 050 000 → "1,1 mkr")
  - 1 000–999 999 → "X tkr"
  - < 1 000 → vanligt tal
  - 1 decimal, round half up, ".0" stryks (1 000 000 → "1 mkr").

## 6. Säkerhet & roller

- Ersätt `ADMIN/EDITOR/VIEWER` med: **VD, Chef, Projektledare, Säljare, Extern**.
- Inloggning: användarnamn + lösenord (scrypt-hash, som idag). Varje konto har en roll.
- **Backend verifierar behörighet på varje endpoint** (server-side, inte bara dolt i UI).
- "Sina/egna projekt" = nytt fält `projects.owner_account_id` (refererar till app-konto;
  det befintliga `owner_id` pekar på people/resurser och används inte för detta). Seed tilldelar ägare.

| Roll | Ser | Redigerar |
|---|---|---|
| VD | Allt (fokus Management + presentation) | Konton |
| Chef | Sina projekt, resurser, management | Projekt, aktiviteter, tilldelning |
| Projektledare | Sina projekt | Aktiviteter, risker, beslut |
| Säljare | Egna projekt: status, milstolpar, budget | Inget |
| Extern | Read-only share-länk | Inget |

- VD hanterar konton (skapa/redigera/ta bort).
- Seed: **en demo-användare per roll**; README listar demo-inloggningarna.
- Ingen migration behövs (localhost, DB kan re-seedas).

## 7. Verifiering (ingen funktionsändring)

- Sanity-check av seed-data:
  - Datum: start < slut, milstolpar inom projektperiod, beroenden rimliga (föregångare före efterföljare).
  - Mattan: budgetsummor (rollups), kapacitet/utnyttjande, progressvärden.
- `.ics`-export: verifiera att klockslag tas med för tidsatta milstolpar
  (finns redan: `GET /api/projects/:id/milestones.ics`).
- **HR är borttaget från plannen** — det finns ingen HR-funktionalitet i verktyget.

## Bekräftade antaganden

- **A1:** "Kopplade till och före milstolpen" = direkta föregångare via `dependencies`
  (transitivitet hanteras implicit — en ej klar mellanaktivitet är själv en föregångare).
- **A2:** Accentfärg = "IDAG"-markeringen i Gantt + generella UI-accenter.
- **A3:** Nytt fält `projects.owner_account_id`.
- **A4:** Fast FX-kurs i `.env`.
- **A5:** mkr/tkr bara i presentationsvyn.
- **A6:** Kommaseparator (svenskt decimalformat).
