# Project Planning Hub (T4 Gymnasieingenjör)

Verktyg som ersätter Excel för planering, uppföljning och presentation av projekt.
Modern, clean design (inspiration: Monday.com) — få huvudvyer, konsekventa knappar och
färger, låg komplexitet. Vanilla JS + Vite + Firebase (Auth & Firestore), publicerad
på GitHub Pages.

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

### Lokal utveckling

Kräver Node.js ≥ 24.12 (firebase-paketen kräver den versionen).

```bash
npm install
npm run dev
```

UI: http://localhost:5173

Produktionsbygge: `npm run build` (innehåller `dist/`), förhandsvisning: `npm run preview`.

### Firebase-uppsättning (produktion)

Appen använder **Firebase Authentication** (Email/password) och **Cloud Firestore**.
Konfigurationen i `js/services/firebase.js` är den publika klientkonfigurationen för
projektet och är säkert att committa.

1. Skapa eller välj Firebase-projekt i [konsolen](https://console.firebase.google.com/).
2. Aktivera **Email/password** under Authentication → Sign-in method.
3. Publicera `firestore.rules` (Firestore → Rules) — rules är den enda skrivskyddsfilen
   som kan pushas utan admin-privilegium. **Aldrig** committa privat nyckel.
4. Ladda ner servicekonto-nyckeln (Project Settings → Service accounts → Generate new
   private key) och spara den som `Rules/serviceAccount.json`. Mappen `Rules/` är
   gitignorerad — nyckeln kan aldrig hamna i git.
5. Seeda demo-datan: `npm run seed` (idempotent — skapas endast om tomt/saknas).

### Deploy (GitHub Pages)

`.github/workflows/deploy-pages.yml` byggs och publicerar `dist/` på varje push till
`Bojak07Gantt`/`main` (publicerat repo). Appen körs under basen `/Gantt/` (se
`vite.config.js`). Inga hemligheter krävs i workflowen.

### Inloggning och roller

Appen är förseedad med demoanvändare. Klicka på **Konto** i sidhuvudet för att logga
ut. Admin hanterar konton, roller och projektmedlemskap. Projektägare behåller
åtkomst; övriga projektroller ser bara projekt där de är medlemmar. VD/Ledning ser
hela portföljen.

| Roll | E-post | Lösenord | Nuvarande åtkomst |
|---|---|---|---|
| Admin | `admin@demo.local` | `admin123` | Konton, roller och projektmedlemskap; inte automatiskt projektens ekonomi |
| VD / Ledning | `vd@demo.local` | `vd1234` | Hela portföljen, ledningsöversikt och budgetsammanfattning |
| Operations Manager | `chef@demo.local` | `chef123` | Ägda/tilldelade projekt, plan, resurser och management |
| Säljchef | `saljchef@demo.local` | `saljchef123` | Tilldelade projekt; sälj-pipeline är inte implementerad |
| Projektledare | `projektledare@demo.local` | `pl1234` | Ägda/tilldelade projekt, plan, risker och beslut |
| Utförare | `utforare@demo.local` | `utforare123` | Tilldelade projekt och plan i läsläge; uppgiftsrapportering återstår |
| CFO / Ekonomi | `cfo@demo.local` | `cfo123` | Ekonomidetaljer i tilldelade projekt, läsläge |
| Säljare | `saljare@demo.local` | `saljare123` | Tilldelade projekt, utan ekonomidetaljer |
| PMO | `pmo@demo.local` | `pmo123` | Tilldelade projekt, resurser och management |

Rollerna kontrolleras i appen vid varje åtgärd (Firestore-ruleseten är den skarpa
grinden: klient-side filtrering är bara UX). Projektåtkomst kontrolleras separat från
rollen. Resurser och ändringshistorik begränsas till projektens tilldelningsomfattning;
bara Admin och VD har organisationsövergripande resursvy. CFO ser ekonomiska detaljer
för sina projekt; VD ser projektsammanfattning men inte aktivitetsbudgetar. Ekonomisk
redigering, sälj-pipeline, utförarflöde och full PMO-governance är ännu inte
implementerade.

**Extern gäst** är ingen inloggningsroll — extern åtkomst sker via en tokeniserad,
skrivskyddad länk till ett projekt (`#/share/<token>`). Länkarna saknar ännu
utgångsdatum; de kan återkallas från Management.

Demo-återställning raderar inte konton eller filterval.

### Valuta och belopp

Basvalutan är **USD** — alla belopp lagras och matas in i USD (formulärets etikett är
"Budget (USD)"). I **Management**-vyn väljer du valuta (USD, SEK eller EUR) med
valutaväljaren i headern; valet sparas per användare och gäller alla belopp i appen:
portfölj, plan, management, presentation och PDF-export. Delade read-only-länkar visar
alltid USD.

Omräkningen använder en **fast växelkurs** som sätts i `.env` (se `.env.example`):

```env
VITE_FX_USD_SEK=10.50
VITE_FX_USD_EUR=0.88
```

Om en variabel saknas används default-värdena 10.5 (SEK) respektive 0.88 (EUR).
Ändra värdena i `.env` och starta om dev-servern (`npm run dev`).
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

Knappen **"Återställ demo"** i appens header (endast Admin, VD och Operations Manager)
rensar data-collections och seedar hela exempeldataset igen — körs klient-side mot
Firestore. Auth-konton och filterval behålls.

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
2. **Plan/Gantt (1:30)** — Växla mellan **Gantt** och **Tabell** i verktygsraden.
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
   **"Dela projekt"** → kopiera länken → öppna i ett nytt fönster. Vyn är
   helt **read-only** (inga ändringar via delnings-sidan). I Plan:
   kalenderknappen laddar ner en **.ics-fil** med alla milstolpar — importera
   den i Outlook/Google Calendar.

---

## Kända begränsningar

- Inget mörkt läge, ingen critical path eller automatisk omplanering.
- Status är endast Röd/Gul/Grön; separata statusar som "on track / at risk /
  completed" finns medvetet inte (progress % är det egna fältet).
- PDF-export sker via webbläsarens skrivdialog ("Spara som PDF"), inte som
  servergenererad fil.
- Share-länkar är read-only och tokeniserade; återkallande av en token
  finns i appen (Management) men inte i webb-URL:en.
- Inbyggda konton och roller; ingen SSO eller självbetjänad lösenordsåterställning.
- Jira-integration (Jira-nycklar på aktiviteter) är valfri och ej
  inkluderad i denna leverans.

---

## Arkitektur

En statisk SPA (Vite) som körs i webbläsaren, med Firebase Auth och Cloud Firestore
för autentisering och data. Inga egna egna backend-servrar — allt sker klient-side;
Firestore-rules är den skarpa skrivskyddet.

Hash-routing (`#/share/<token>`) så att en extern länk fungerar på GitHub Pages utan
serverside SPA-fallback — allt annat ligger på SPA-roten `#/`.

```
index.html      App-skal (Vite-inmatning)
js/             Vanilla JS-app (ES-moduler): entrypoint, vyer, komponenter,
                services (auth/api/firestore), state, utils, data
css/            Alla stilar (en fil per vy/komponent)
Rules/          Sekreter — serviceAccount.json (gitignorerad)
public/         favicon.svg (undantag från fil-strukturen)
README.md       Denna fil — finns utanför mapparna
AGENTS.md       Projektregler för agenter — utanför mapparna
tests/          node:test-testsviter (demo-seed + ICS-export)
scripts/        Seed- och browser-check-skript
explainer/      Delad dokumentation, utanför mapparna
```

**Demo-kontonas e-post** används som identifierare (se tabellen ovan); bara **Admin**
kan hantera konton.

---

## Tester & verifiering

```bash
npm test                 # 14 tester: demo-seed + ICS-export (node --test)
node scripts/seed-firebase.mjs   # idempotent seed (idempotent, körs mot Firebase)
node scripts/browser-check.mjs   # VD-login, presentation/filter/klick (CDP)
node scripts/check-resources.mjs # admin, resurser-vy
node scripts/check-share.mjs     # chef delar projekt (bevis på att inget budget leaker)
npm run build            # produktions-bygge (dist/)
```

Browser-checks kräver att dev-servern körs (scripts spawnar den själv om ingen URL
skickas) och att Chrome finns tillgänglig för CDP. Se `AGENTS.md` för struktur- och
nyckelpitfalls.


