// Demo dataset — shared between the node seed script (scripts/seed-firebase.mjs)
// and the browser-side "Återställ demo" reseed. Pure data, no side effects.
// Accounts (emails + passwords) are pre-seeded via the seed script; data references
// accounts by role, resolved to uids at seed time.

export const DEMO_ACCOUNTS = [
  { role: 'ADMIN',              name: 'Alex Admin',   username: 'admin',         password: 'admin123',   email: 'admin@demo.local' },
  { role: 'VD',                 name: 'Anna Andersson', username: 'vd',          password: 'vd1234',     email: 'vd@demo.local' },
  { role: 'OPERATIONS_MANAGER', name: 'Björn Berg',   username: 'chef',         password: 'chef123',    email: 'chef@demo.local' },
  { role: 'SALJCHEF',           name: 'Elin Ek',      username: 'saljchef',     password: 'saljchef123', email: 'saljchef@demo.local' },
  { role: 'PROJEKTLEDARE',      name: 'Carla Costa',  username: 'pl',           password: 'pl1234',     email: 'projektledare@demo.local' },
  { role: 'UTFORARE',           name: 'Filip Fors',   username: 'utforare',     password: 'utforare123', email: 'utforare@demo.local' },
  { role: 'CFO',                name: 'Greta Gran',   username: 'cfo',          password: 'cfo123',     email: 'cfo@demo.local' },
  { role: 'SALJARE',            name: 'David Dahl',   username: 'saljare',      password: 'saljare123', email: 'saljare@demo.local' },
  { role: 'PMO',                name: 'Hanna Holm',   username: 'pmo',          password: 'pmo123',     email: 'pmo@demo.local' }
];

// Switch-role (demo) credentials: role → { email, password }. Demo passwords are
// public (documented in README) — only usable by the ADMIN-only role switcher.
export const DEMO_ROLE_CREDENTIALS = Object.fromEntries(
  DEMO_ACCOUNTS.map(({ role, email, password }) => [role, { email, password }])
);

const CURRENT_YEAR = new Date().getFullYear();

function d(baseYear, monthOffset, day) {
  const month = Math.max(1, Math.min(12, monthOffset));
  const maxDay = new Date(baseYear, month, 0).getDate();
  const safeDay = Math.min(day, maxDay);
  return `${baseYear}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function demoSeed(baseYear = CURRENT_YEAR) {
  const dd = (m, day) => d(baseYear, m, day);
  const ym = (m) => `${baseYear}-${String(m).padStart(2, '0')}`;

  const people = [
    ['pers-1', 'team-1-1-1', 'Marcus Vance', 'marcus.vance@exempel.se', 'Produktchef', 'MV', 40],
    ['pers-2', 'team-1-1-1', 'Liam Chen', 'liam.chen@exempel.se', 'UX-designer', 'LC', 40],
    ['pers-3', 'team-1-1-1', 'Elena Rostova', 'elena.rostova@exempel.se', 'Arkitekt', 'ER', 40],
    ['pers-4', 'team-1-1-1', 'Sara Connor', 'sara.connor@exempel.se', 'Apputvecklare', 'SC', 40],
    ['pers-5', 'team-1-1-2', 'Maya Lin', 'maya.lin@exempel.se', 'Frontendutvecklare', 'ML', 40],
    ['pers-6', 'team-1-1-2', 'Alex Mercer', 'alex.mercer@exempel.se', 'Webbutvecklare', 'AM', 40],
    ['pers-7', 'team-1-2-1', 'Kavita Rao', 'kavita.rao@exempel.se', 'API-ansvarig', 'KR', 40],
    ['pers-8', 'team-1-2-1', 'Thomas Burke', 'thomas.burke@exempel.se', 'Integrationsutvecklare', 'TB', 40],
    ['pers-9', 'team-2-1-1', 'Sophia Lin', 'sophia.lin@exempel.se', 'Molnarkitekt', 'SL', 40],
    ['pers-10', 'team-2-1-1', 'Jordan Hayes', 'jordan.hayes@exempel.se', 'Drifttekniker', 'JH', 40],
    ['pers-11', 'team-2-2-1', 'David Sterling', 'david.sterling@exempel.se', 'Betalningsansvarig', 'DS', 40],
    ['pers-12', 'team-2-2-1', 'Chloe Bennett', 'chloe.bennett@exempel.se', 'Betalningsutvecklare', 'CB', 40],
    ['pers-13', 'team-3-1-1', 'Vikram Patel', 'vikram.patel@exempel.se', 'Säkerhetschef', 'VP', 40],
    ['pers-14', 'team-3-1-1', 'Aris Thorne', 'aris.thorne@exempel.se', 'Säkerhetsexpert', 'AT', 40],
    ['pers-15', 'team-3-2-1', 'Rachel Green', 'rachel.green@exempel.se', 'Regelansvarig', 'RG', 40],
    ['pers-16', 'team-3-2-1', 'Tariq Mansoor', 'tariq.mansoor@exempel.se', 'Dataanalytiker', 'TM', 40]
  ].map(([id, team_id, name, email, role, avatar_initials, default_weekly_hours]) => ({
    id, team_id, name, email, role, avatar_initials, default_weekly_hours
  }));

  const projects = [
    { id: 'proj-1', name: 'Projekt B – Ny kundportal', code: 'PROJ-B', description: 'Exempelprojekt: ny webbportal och mobilapp för kunderna.', status: 'GREEN', start_date: dd(1, 15), end_date: dd(11, 30), owner_id: 'pers-1', owner_account_role: 'OPERATIONS_MANAGER', budget: 2900000.00 },
    { id: 'proj-2', name: 'Projekt C – Nytt betalsystem', code: 'PROJ-C', description: 'Exempelprojekt: snabbare betalningar mellan banker.', status: 'YELLOW', start_date: dd(2, 1), end_date: dd(9, 30), owner_id: 'pers-11', owner_account_role: 'OPERATIONS_MANAGER', budget: 1400000.00 },
    { id: 'proj-3', name: 'Projekt D – Bedrägeriskydd', code: 'PROJ-D', description: 'Exempelprojekt: upptäcka misstänkta transaktioner automatiskt.', status: 'RED', start_date: dd(3, 1), end_date: dd(10, 31), owner_id: 'pers-14', owner_account_role: 'PROJEKTLEDARE', budget: 1350000.00 },
    { id: 'proj-4', name: 'Projekt A – Flytt till molnet', code: 'PROJ-A', description: 'Exempelprojekt: flytta system och databaser till molnet.', status: 'GREEN', start_date: dd(1, 10), end_date: dd(8, 31), owner_id: 'pers-9', owner_account_role: 'SALJARE', budget: 1100000.00 }
  ];

  const phases = [
    ['ph-1-1', 'proj-1', 'Fas 1 – Förstudie & design', 1, dd(1, 15), dd(3, 31), 'GREEN', 100],
    ['ph-1-2', 'proj-1', 'Fas 2 – Utveckling', 2, dd(3, 1), dd(6, 30), 'GREEN', 75],
    ['ph-1-3', 'proj-1', 'Fas 3 – Säkerhet & test', 3, dd(5, 15), dd(8, 31), 'YELLOW', 40],
    ['ph-1-4', 'proj-1', 'Fas 4 – Lansering', 4, dd(8, 1), dd(11, 30), 'GREEN', 0],
    ['ph-2-1', 'proj-2', 'Fas 1 – Kravanalys', 1, dd(2, 1), dd(4, 15), 'GREEN', 100],
    ['ph-2-2', 'proj-2', 'Fas 2 – Utveckling', 2, dd(4, 1), dd(7, 31), 'YELLOW', 60],
    ['ph-2-3', 'proj-2', 'Fas 3 – Test & lansering', 3, dd(7, 15), dd(9, 30), 'GREEN', 0],
    ['ph-3-1', 'proj-3', 'Fas 1 – Data & analys', 1, dd(3, 1), dd(5, 31), 'GREEN', 80],
    ['ph-3-2', 'proj-3', 'Fas 2 – Integration', 2, dd(5, 1), dd(8, 31), 'RED', 35],
    ['ph-3-3', 'proj-3', 'Fas 3 – Granskning', 3, dd(8, 15), dd(10, 31), 'GREEN', 0],
    ['ph-4-1', 'proj-4', 'Fas 1 – Grundplattform', 1, dd(1, 10), dd(3, 31), 'GREEN', 100],
    ['ph-4-2', 'proj-4', 'Fas 2 – Databaser & drift', 2, dd(3, 15), dd(6, 15), 'YELLOW', 70],
    ['ph-4-3', 'proj-4', 'Fas 3 – Flytt av system', 3, dd(6, 1), dd(8, 31), 'GREEN', 10]
  ].map(([id, project_id, name, sort_order, start_date, end_date, status, progress]) =>
    ({ id, project_id, name, sort_order, start_date, end_date, status, progress }));

  const workItems = [
    ['item-1-1-1', 'ph-1-1', '1.1 Designskisser', 'Skisser, färger och komponenter för portalen', dd(1, 15), dd(2, 28), 100, 'GREEN', 0, 'HIGH', 180000, 'NOT_STARTED'],
    ['item-1-1-2', 'ph-1-1', '1.2 Teknisk arkitektur', 'Hur systemet ska byggas och hänga ihop', dd(1, 20), dd(3, 15), 100, 'GREEN', 0, 'CRITICAL', 240000, 'NOT_STARTED'],
    ['item-1-1-3', 'ph-1-1', 'Milstolpe – Design godkänd', 'Design och arkitektur godkänns av styrgruppen', dd(3, 31), dd(3, 31), 100, 'GREEN', 1, 'CRITICAL', 60000, 'DONE'],
    ['item-1-2-1', 'ph-1-2', '2.1 Bygga mobilappen', 'Konto, kort och transaktioner i appen', dd(3, 1), dd(5, 15), 85, 'GREEN', 0, 'HIGH', 420000, 'NOT_STARTED'],
    ['item-1-2-2', 'ph-1-2', '2.2 Bygga API-kopplingar', 'Kopplingar mellan portalen och bankens system', dd(3, 15), dd(5, 31), 70, 'GREEN', 0, 'HIGH', 260000, 'NOT_STARTED'],
    ['item-1-2-3', 'ph-1-2', '2.3 Bygga webbportalen', 'Kundportalen i webbläsaren', dd(4, 1), dd(6, 30), 60, 'GREEN', 0, 'MEDIUM', 300000, 'NOT_STARTED'],
    ['item-1-3-1', 'ph-1-3', '3.1 Säker inloggning', 'Inloggning med BankID och biometri', dd(5, 15), dd(7, 15), 50, 'GREEN', 0, 'CRITICAL', 350000, 'NOT_STARTED'],
    ['item-1-3-2', 'ph-1-3', '3.2 Säkerhetstest', 'Extern part testar säkerheten', dd(7, 1), dd(8, 15), 20, 'YELLOW', 0, 'HIGH', 150000, 'NOT_STARTED'],
    ['item-1-3-3', 'ph-1-3', 'Milstolpe – Betaversion klar', 'Testgrupp får börja använda portalen', dd(8, 31), dd(8, 31), 0, 'GREEN', 1, 'CRITICAL', 90000, 'NOT_STARTED'],
    ['item-1-4-1', 'ph-1-4', '4.1 Lansering steg 1', 'Första kundgruppen flyttas över', dd(8, 1), dd(10, 15), 0, 'GREEN', 0, 'HIGH', 380000, 'NOT_STARTED'],
    ['item-1-4-2', 'ph-1-4', '4.2 Lansering steg 2', 'Resterande kunder flyttas över', dd(9, 15), dd(11, 15), 0, 'YELLOW', 0, 'MEDIUM', 320000, 'NOT_STARTED'],
    ['item-1-4-3', 'ph-1-4', 'Milstolpe – Go-live', 'Alla kunder använder nya portalen', dd(11, 30), dd(11, 30), 0, 'GREEN', 1, 'CRITICAL', 120000, 'NOT_STARTED'],
    ['item-2-1-1', 'ph-2-1', '1.1 Kartlägga betalformat', 'Gå igenom vilka meddelandeformat som behövs', dd(2, 1), dd(3, 31), 100, 'GREEN', 0, 'HIGH', 220000, 'NOT_STARTED'],
    ['item-2-1-2', 'ph-2-1', 'Milstolpe – Krav godkända', 'Kraven godkänns av beställaren', dd(4, 15), dd(4, 15), 100, 'GREEN', 1, 'HIGH', 80000, 'DONE'],
    ['item-2-2-1', 'ph-2-2', '2.1 Bygga betalmotorn', 'Kärnan som hanterar betalningarna', dd(4, 1), dd(6, 30), 65, 'GREEN', 0, 'CRITICAL', 450000, 'NOT_STARTED'],
    ['item-2-2-2', 'ph-2-2', '2.2 Koppla till andra banker', 'Anslutning till clearinghus', dd(5, 1), dd(7, 31), 50, 'YELLOW', 0, 'HIGH', 280000, 'NOT_STARTED'],
    ['item-2-3-1', 'ph-2-3', '3.1 Certifiering & test', 'Belastningstest och godkännande', dd(7, 15), dd(9, 15), 0, 'GREEN', 0, 'CRITICAL', 200000, 'NOT_STARTED'],
    ['item-2-3-2', 'ph-2-3', 'Milstolpe – Betalsystem i drift', 'Nya betalsystemet tas i bruk', dd(9, 30), dd(9, 30), 0, 'GREEN', 1, 'CRITICAL', 100000, 'NOT_STARTED'],
    ['item-3-1-1', 'ph-3-1', '1.1 Samla in data', 'Bygga flöde som samlar transaktionsdata', dd(3, 1), dd(4, 30), 90, 'GREEN', 0, 'HIGH', 260000, 'NOT_STARTED'],
    ['item-3-1-2', 'ph-3-1', '1.2 Träna analysmodell', 'Modell som hittar avvikande transaktioner', dd(4, 1), dd(5, 31), 70, 'YELLOW', 0, 'HIGH', 310000, 'NOT_STARTED'],
    ['item-3-2-1', 'ph-3-2', '2.1 Koppla in modellen', 'Modellen bedömer transaktioner i realtid', dd(5, 1), dd(7, 31), 35, 'RED', 0, 'CRITICAL', 340000, 'NOT_STARTED'],
    ['item-3-2-2', 'ph-3-2', '2.2 Bygga granskningsverktyg', 'Verktyg där handläggare granskar larm', dd(6, 15), dd(8, 31), 30, 'RED', 0, 'MEDIUM', 180000, 'NOT_STARTED'],
    ['item-3-3-1', 'ph-3-3', '3.1 Extern granskning', 'Oberoende part granskar modellen', dd(8, 15), dd(10, 31), 0, 'GREEN', 0, 'CRITICAL', 220000, 'NOT_STARTED'],
    ['item-4-1-1', 'ph-4-1', '1.1 Sätta upp molnmiljö', 'Grundläggande molninfrastruktur', dd(1, 10), dd(3, 15), 100, 'GREEN', 0, 'HIGH', 200000, 'NOT_STARTED'],
    ['item-4-1-2', 'ph-4-1', 'Milstolpe – Säkerhet godkänd', 'Säkerhetsgranskning av molnmiljön klar', dd(3, 31), dd(3, 31), 100, 'GREEN', 1, 'HIGH', 70000, 'DONE'],
    ['item-4-2-1', 'ph-4-2', '2.1 Flytta databaser', 'Databaser flyttas till molnet', dd(3, 15), dd(5, 31), 80, 'YELLOW', 0, 'HIGH', 260000, 'NOT_STARTED'],
    ['item-4-2-2', 'ph-4-2', '2.2 Automatisera driftsättning', 'Automatiska uppdateringar och övervakning', dd(4, 1), dd(6, 15), 60, 'GREEN', 0, 'MEDIUM', 190000, 'NOT_STARTED'],
    ['item-4-3-1', 'ph-4-3', '3.1 Flytta gamla system', 'Äldre system flyttas och stängs av', dd(6, 1), dd(8, 31), 10, 'GREEN', 0, 'CRITICAL', 330000, 'NOT_STARTED']
  ].map(([id, phase_id, name, description, start_date, end_date, progress, status, is_milestone, priority, budget, milestone_status]) =>
    ({ id, phase_id, name, description, start_date, end_date, progress, status, is_milestone: Boolean(is_milestone), milestone_status, priority, budget }));

  const assignments = [
    ['asgn-1', 'item-1-1-1', 'pers-2', 'team-1-1-1', 180, 100, 'UX-designer'],
    ['asgn-2', 'item-1-1-1', 'pers-5', 'team-1-1-2', 120, 75, 'Frontendutvecklare'],
    ['asgn-3', 'item-1-1-2', 'pers-3', 'team-1-1-1', 160, 100, 'Arkitekt'],
    ['asgn-4', 'item-1-1-2', 'pers-9', 'team-2-1-1', 160, 100, 'Molnarkitekt'],
    ['asgn-5', 'item-1-1-3', 'pers-1', 'team-1-1-1', 40, 50, 'Beslutsfattare'],
    ['asgn-6', 'item-1-1-3', 'pers-3', 'team-1-1-1', 40, 50, 'Arkitekt'],
    ['asgn-7', 'item-1-2-1', 'pers-4', 'team-1-1-1', 320, 100, 'Apputvecklare'],
    ['asgn-8', 'item-1-2-1', 'pers-2', 'team-1-1-1', 140, 50, 'UX-designer'],
    ['asgn-9', 'item-1-2-2', 'pers-7', 'team-1-2-1', 280, 100, 'API-ansvarig'],
    ['asgn-10', 'item-1-2-2', 'pers-8', 'team-1-2-1', 240, 100, 'Integrationsutvecklare'],
    ['asgn-11', 'item-1-2-3', 'pers-5', 'team-1-1-2', 260, 100, 'Frontendutvecklare'],
    ['asgn-12', 'item-1-2-3', 'pers-6', 'team-1-1-2', 260, 100, 'Webbutvecklare'],
    ['asgn-13', 'item-1-3-1', 'pers-13', 'team-3-1-1', 220, 100, 'Säkerhetschef'],
    ['asgn-14', 'item-1-3-1', 'pers-14', 'team-3-1-1', 180, 100, 'Säkerhetsexpert'],
    ['asgn-15', 'item-1-3-2', 'pers-13', 'team-3-1-1', 160, 100, 'Säkerhetschef'],
    ['asgn-16', 'item-1-3-3', 'pers-1', 'team-1-1-1', 40, 50, 'Produktchef'],
    ['asgn-17', 'item-1-4-1', 'pers-3', 'team-1-1-1', 200, 80, 'Arkitekt'],
    ['asgn-18', 'item-1-4-1', 'pers-9', 'team-2-1-1', 180, 80, 'Molnarkitekt'],
    ['asgn-19', 'item-1-4-2', 'pers-4', 'team-1-1-1', 180, 80, 'Apputvecklare'],
    ['asgn-20', 'item-1-4-3', 'pers-1', 'team-1-1-1', 40, 100, 'Produktchef'],
    ['asgn-21', 'item-2-1-1', 'pers-11', 'team-2-2-1', 240, 100, 'Betalningsansvarig'],
    ['asgn-22', 'item-2-1-1', 'pers-12', 'team-2-2-1', 240, 100, 'Betalningsutvecklare'],
    ['asgn-23', 'item-2-1-2', 'pers-11', 'team-2-2-1', 40, 50, 'Betalningsansvarig'],
    ['asgn-24', 'item-2-2-1', 'pers-11', 'team-2-2-1', 320, 100, 'Betalningsansvarig'],
    ['asgn-25', 'item-2-2-1', 'pers-10', 'team-2-1-1', 200, 70, 'Drifttekniker'],
    ['asgn-26', 'item-2-2-2', 'pers-12', 'team-2-2-1', 300, 100, 'Betalningsutvecklare'],
    ['asgn-27', 'item-2-3-1', 'pers-15', 'team-3-2-1', 180, 80, 'Regelansvarig'],
    ['asgn-28', 'item-2-3-2', 'pers-11', 'team-2-2-1', 40, 100, 'Betalningsansvarig'],
    ['asgn-29', 'item-3-1-1', 'pers-16', 'team-3-2-1', 280, 100, 'Dataanalytiker'],
    ['asgn-30', 'item-3-1-2', 'pers-16', 'team-3-2-1', 260, 100, 'Dataanalytiker'],
    ['asgn-31', 'item-3-1-2', 'pers-14', 'team-3-1-1', 160, 60, 'Säkerhetsexpert'],
    ['asgn-32', 'item-3-2-1', 'pers-7', 'team-1-2-1', 200, 70, 'API-ansvarig'],
    ['asgn-33', 'item-3-2-1', 'pers-16', 'team-3-2-1', 240, 100, 'Dataanalytiker'],
    ['asgn-34', 'item-3-2-2', 'pers-6', 'team-1-1-2', 200, 70, 'Webbutvecklare'],
    ['asgn-35', 'item-3-2-2', 'pers-15', 'team-3-2-1', 160, 80, 'Regelansvarig'],
    ['asgn-36', 'item-3-3-1', 'pers-15', 'team-3-2-1', 220, 100, 'Regelansvarig'],
    ['asgn-37', 'item-4-1-1', 'pers-9', 'team-2-1-1', 260, 100, 'Molnarkitekt'],
    ['asgn-38', 'item-4-1-1', 'pers-10', 'team-2-1-1', 260, 100, 'Drifttekniker'],
    ['asgn-39', 'item-4-1-2', 'pers-13', 'team-3-1-1', 40, 50, 'Säkerhetschef'],
    ['asgn-40', 'item-4-2-1', 'pers-9', 'team-2-1-1', 240, 80, 'Molnarkitekt'],
    ['asgn-41', 'item-4-2-2', 'pers-10', 'team-2-1-1', 280, 100, 'Drifttekniker'],
    ['asgn-42', 'item-4-3-1', 'pers-3', 'team-1-1-1', 180, 60, 'Arkitekt'],
    ['asgn-43', 'item-4-3-1', 'pers-8', 'team-1-2-1', 240, 90, 'Integrationsutvecklare']
  ].map(([id, work_item_id, person_id, team_id, allocated_hours, allocation_pct, role_in_task]) =>
    ({ id, work_item_id, person_id, team_id, allocated_hours, allocation_pct, role_in_task }));

  const dependencies = [
    ['dep-1', 'item-1-1-1', 'item-1-2-1', 'FS'],
    ['dep-2', 'item-1-1-1', 'item-1-2-3', 'FS'],
    ['dep-3', 'item-1-1-2', 'item-1-1-3', 'FS'],
    ['dep-4', 'item-1-1-3', 'item-1-2-1', 'FS'],
    ['dep-5', 'item-1-1-3', 'item-1-2-2', 'FS'],
    ['dep-6', 'item-1-2-1', 'item-1-3-1', 'FS'],
    ['dep-7', 'item-1-2-2', 'item-1-3-1', 'FS'],
    ['dep-8', 'item-1-3-1', 'item-1-3-2', 'FS'],
    ['dep-9', 'item-1-3-2', 'item-1-3-3', 'FS'],
    ['dep-10', 'item-1-3-3', 'item-1-4-1', 'FS'],
    ['dep-11', 'item-1-4-1', 'item-1-4-2', 'FS'],
    ['dep-12', 'item-1-4-2', 'item-1-4-3', 'FS'],
    ['dep-13', 'item-2-1-1', 'item-2-1-2', 'FS'],
    ['dep-14', 'item-2-1-2', 'item-2-2-1', 'FS'],
    ['dep-15', 'item-2-2-1', 'item-2-2-2', 'SS'],
    ['dep-16', 'item-2-2-2', 'item-2-3-1', 'FS'],
    ['dep-17', 'item-2-3-1', 'item-2-3-2', 'FS'],
    ['dep-18', 'item-3-1-1', 'item-3-1-2', 'FS'],
    ['dep-19', 'item-3-1-2', 'item-3-2-1', 'FS'],
    ['dep-20', 'item-3-2-1', 'item-3-2-2', 'SS'],
    ['dep-21', 'item-3-2-2', 'item-3-3-1', 'FS'],
    ['dep-22', 'item-4-1-1', 'item-4-1-2', 'FS'],
    ['dep-23', 'item-4-1-2', 'item-4-2-1', 'FS'],
    ['dep-24', 'item-4-2-1', 'item-4-2-2', 'SS'],
    ['dep-25', 'item-4-2-2', 'item-4-3-1', 'FS']
  ].map(([id, predecessor_id, successor_id, type]) => ({ id, predecessor_id, successor_id, type }));

  const risks = [
    { id: 'risk-1', project_id: 'proj-1', title: 'Beroende av en enda leverantör', description: 'Inloggningslösningen kommer från en leverantör; byte blir dyrt.', likelihood: 'MEDIUM', impact: 'HIGH', status: 'OPEN', owner_id: 'pers-3' },
    { id: 'risk-2', project_id: 'proj-2', title: 'Sen tillgång till testmiljö', description: 'Testmiljön hos clearinghuset blir klar först i juni; kort tid för test.', likelihood: 'HIGH', impact: 'HIGH', status: 'OPEN', owner_id: 'pers-11' },
    { id: 'risk-3', project_id: 'proj-3', title: 'Modellen träffar för dåligt', description: 'Analysmodellen hittar färre bedrägerier än målet (92 %).', likelihood: 'HIGH', impact: 'HIGH', status: 'OPEN', owner_id: 'pers-14' },
    { id: 'risk-4', project_id: 'proj-3', title: 'Granskningen kan växa', description: 'Extern granskare kan kräva fler tester.', likelihood: 'MEDIUM', impact: 'MEDIUM', status: 'CLOSED', owner_id: 'pers-15' },
    { id: 'risk-5', project_id: 'proj-4', title: 'Dolda beroenden i gamla system', description: 'Gamla system kan ha kopplingar som ingen känner till.', likelihood: 'MEDIUM', impact: 'HIGH', status: 'OPEN', owner_id: 'pers-9' }
  ];

  const issues = [
    { id: 'issue-1', project_id: 'proj-3', title: 'Granskningsverktyget kraschar', description: 'Verktyget kraschar när fler än 10 000 ärenden visas.', severity: 'HIGH', status: 'OPEN', owner_id: 'pers-15', resolved_at: null },
    { id: 'issue-2', project_id: 'proj-2', title: 'Betalningar tappas vid hög belastning', description: '0,4 % av meddelandena försvinner i belastningstest.', severity: 'HIGH', status: 'OPEN', owner_id: 'pers-12', resolved_at: null },
    { id: 'issue-3', project_id: 'proj-1', title: 'Två olika designsystem i portalen', description: 'Gamla och nya komponenter krockade i webbportalen.', severity: 'MEDIUM', status: 'CLOSED', owner_id: 'pers-5', resolved_at: dd(6, 15) }
  ];

  const decisions = [
    { id: 'dec-1', title: 'Samma kod för iOS och Android', project_id: 'proj-1', date: dd(1, 22), person_id: 'pers-1', decision_summary: 'Mobilappen byggs med ett gemensamt ramverk för att halvera underhållet.', impact_status: 'POSITIVE' },
    { id: 'dec-2', title: 'Tidigarelägga lanseringen av betalsystemet', project_id: 'proj-2', date: dd(2, 10), person_id: 'pers-11', decision_summary: 'Styrgruppen beslutade att flytta lanseringen från Q4 till Q3.', impact_status: 'POSITIVE' },
    { id: 'dec-3', title: 'Extra insats för analysmodellen', project_id: 'proj-3', date: dd(4, 5), person_id: 'pers-14', decision_summary: 'Modellen når inte målet. En extra sprint med mer träningsdata godkändes.', impact_status: 'NEGATIVE' },
    { id: 'dec-4', title: 'Välja molnleverantör', project_id: 'proj-4', date: dd(1, 15), person_id: 'pers-9', decision_summary: 'En leverantör valdes som primär molnmiljö tack vare bättre kostnadsuppföljning.', impact_status: 'POSITIVE' },
    { id: 'dec-5', title: 'Skjuta upp lansering steg 2', project_id: 'proj-1', date: dd(5, 20), person_id: 'pers-1', decision_summary: 'Steg 2 flyttas tre månader för att hålla kvaliteten.', impact_status: 'NEUTRAL' }
  ];

  const capacityRecords = [];
  people.forEach((p) => {
    capacityRecords.push({ id: `cap-${p.id}-${ym(8)}`, person_id: p.id, year_month: ym(8), capacity_hours: 140, notes: 'Semester i augusti' });
    capacityRecords.push({ id: `cap-${p.id}-${ym(12)}`, person_id: p.id, year_month: ym(12), capacity_hours: 120, notes: 'Jul- och nyårsledighet' });
  });

  const domains = [
    { id: 'dom-1', name: 'Kund & kanaler', code: 'KUND', description: 'Allt kunden ser och använder: webb, app och självservice.' },
    { id: 'dom-2', name: 'Plattform & drift', code: 'PLATT', description: 'Gemensam teknisk grund: system, moln, betalningar och integrationer.' },
    { id: 'dom-3', name: 'Säkerhet & regelefterlevnad', code: 'SÄK', description: 'Inloggning, säkerhet, bedrägeriskydd och regelkrav.' }
  ];

  const tribes = [
    { id: 'trb-1-1', domain_id: 'dom-1', name: 'Kundupplevelse', code: 'KUNDUPP', lead_name: 'Marcus Vance' },
    { id: 'trb-1-2', domain_id: 'dom-1', name: 'Integrationer', code: 'INTEGR', lead_name: 'Elena Rostova' },
    { id: 'trb-2-1', domain_id: 'dom-2', name: 'Moln & drift', code: 'MOLN', lead_name: 'Sophia Lin' },
    { id: 'trb-2-2', domain_id: 'dom-2', name: 'Betalningar', code: 'BETAL', lead_name: 'David Sterling' },
    { id: 'trb-3-1', domain_id: 'dom-3', name: 'Säkerhet', code: 'SÄKER', lead_name: 'Vikram Patel' },
    { id: 'trb-3-2', domain_id: 'dom-3', name: 'Regelefterlevnad', code: 'REGEL', lead_name: 'Rachel Green' }
  ];

  const teams = [
    { id: 'team-1-1-1', tribe_id: 'trb-1-1', name: 'Team Mobilapp', code: 'MOBIL', focus_area: 'Mobilappen för iOS och Android' },
    { id: 'team-1-1-2', tribe_id: 'trb-1-1', name: 'Team Webb', code: 'WEBB', focus_area: 'Webbplats, kundportal och designsystem' },
    { id: 'team-1-2-1', tribe_id: 'trb-1-2', name: 'Team API', code: 'API', focus_area: 'Kopplingar mellan system och partners' },
    { id: 'team-2-1-1', tribe_id: 'trb-2-1', name: 'Team Drift', code: 'DRIFT', focus_area: 'Molnmiljö, servrar och automatisering' },
    { id: 'team-2-2-1', tribe_id: 'trb-2-2', name: 'Team Betalningar', code: 'BETAL', focus_area: 'Betalflöden och avräkning' },
    { id: 'team-3-1-1', tribe_id: 'trb-3-1', name: 'Team Inloggning', code: 'INLOGG', focus_area: 'Säker inloggning och behörigheter' },
    { id: 'team-3-2-1', tribe_id: 'trb-3-2', name: 'Team Analys', code: 'ANALYS', focus_area: 'Dataanalys och bedrägeriskydd' }
  ];

  // project_members entries: [project_id, member_role] (resolved to uids at seed time)
  const projectMembers = [
    ['proj-1', 'UTFORARE'],
    ['proj-1', 'CFO'],
    ['proj-2', 'CFO'],
    ['proj-3', 'CFO'],
    ['proj-4', 'SALJCHEF'],
    ['proj-1', 'PMO'],
    ['proj-2', 'PMO'],
    ['proj-3', 'PMO'],
    ['proj-4', 'PMO']
  ];

  return {
    domains, tribes, teams, people, projects, phases, workItems, assignments,
    dependencies, risks, issues, decisions, capacityRecords, projectMembers
  };
}
