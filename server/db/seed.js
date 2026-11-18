import { scryptSync } from 'node:crypto';
import { getDatabase } from './database.js';
import { logChange } from '../services/audit.js';
import { initAuth } from '../routes/auth.js';

const CURRENT_YEAR = new Date().getFullYear();

// Demo-användare med fasta ID:n (idempotent upsert — bevaras vid reset).
// Lösenorden listas i README.md.
const DEMO_USERS = [
  ['user-admin', 'admin', 'Alex Admin', 'ADMIN', 'admin123'],
  ['user-vd', 'vd1', 'Anna Andersson', 'VD', 'vd123'],
  ['user-chef', 'chef', 'Björn Berg', 'OPERATIONS_MANAGER', 'chef123'],
  ['user-sales-manager', 'saljchef', 'Elin Ek', 'SALJCHEF', 'saljchef123'],
  ['user-executor', 'utforare', 'Filip Fors', 'UTFORARE', 'utforare123'],
  ['user-cfo', 'cfo', 'Greta Gran', 'CFO', 'cfo123'],
  ['user-pl', 'pl1', 'Carla Costa', 'PROJEKTLEDARE', 'pl123'],
  ['user-saljare', 'saljare', 'David Dahl', 'SALJARE', 'saljare123'],
  ['user-pmo', 'pmo', 'Hanna Holm', 'PMO', 'pmo123']
];

export function ensureDemoUsers(db = getDatabase()) {
  initAuth(db);
  const insert = db.prepare(`
    INSERT OR IGNORE INTO app_users (id, username, name, role, password_hash, salt, preferences)
    VALUES (?, ?, ?, ?, ?, ?, '{}')
  `);
  DEMO_USERS.forEach(([id, username, name, role, password]) => {
    const salt = `zupaviz-${username}`;
    const hash = scryptSync(password, salt, 64).toString('hex');
    insert.run(id, username, name, role, hash, salt);
  });
}

function d(monthOffset, day) {
  // Returns YYYY-MM-DD relative to CURRENT_YEAR
  const month = Math.max(1, Math.min(12, monthOffset));
  const maxDay = new Date(CURRENT_YEAR, month, 0).getDate();
  const safeDay = Math.min(day, maxDay);
  return `${CURRENT_YEAR}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function seedDatabase(db = getDatabase()) {
  db.exec('PRAGMA foreign_keys = OFF;');

  // Clean existing tables
  const tables = [
    'project_members',
    'share_tokens',
    'risks',
    'issues',
    'decision_log',
    'assignments',
    'dependencies',
    'capacity_records',
    'work_items',
    'phases',
    'projects',
    'people',
    'teams',
    'tribes',
    'domains',
    'change_history'
  ];

  tables.forEach((t) => {
    try { db.exec(`DELETE FROM ${t};`); } catch(e) { /* table may not exist yet */ }
  });

  // Ensure decision_log table exists
  db.exec(`CREATE TABLE IF NOT EXISTS decision_log (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    project_id TEXT,
    date TEXT NOT NULL,
    person_id TEXT,
    decision_summary TEXT,
    impact_status TEXT DEFAULT 'NEUTRAL',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
    FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE SET NULL
  );`);

  db.exec('PRAGMA foreign_keys = ON;');

  // 1. Domains
  const insertDomain = db.prepare(`
    INSERT INTO domains (id, name, code, description)
    VALUES (?, ?, ?, ?)
  `);

  const domainsData = [
    ['dom-1', 'Kund & kanaler', 'KUND', 'Allt kunden ser och använder: webb, app och självservice.'],
    ['dom-2', 'Plattform & drift', 'PLATT', 'Gemensam teknisk grund: system, moln, betalningar och integrationer.'],
    ['dom-3', 'Säkerhet & regelefterlevnad', 'SÄK', 'Inloggning, säkerhet, bedrägeriskydd och regelkrav.']
  ];
  domainsData.forEach((row) => insertDomain.run(...row));

  // 2. Tribes
  const insertTribe = db.prepare(`
    INSERT INTO tribes (id, domain_id, name, code, lead_name)
    VALUES (?, ?, ?, ?, ?)
  `);

  const tribesData = [
    ['trb-1-1', 'dom-1', 'Kundupplevelse', 'KUNDUPP', 'Marcus Vance'],
    ['trb-1-2', 'dom-1', 'Integrationer', 'INTEGR', 'Elena Rostova'],
    ['trb-2-1', 'dom-2', 'Moln & drift', 'MOLN', 'Sophia Lin'],
    ['trb-2-2', 'dom-2', 'Betalningar', 'BETAL', 'David Sterling'],
    ['trb-3-1', 'dom-3', 'Säkerhet', 'SÄKER', 'Vikram Patel'],
    ['trb-3-2', 'dom-3', 'Regelefterlevnad', 'REGEL', 'Rachel Green']
  ];
  tribesData.forEach((row) => insertTribe.run(...row));

  // 3. Teams
  const insertTeam = db.prepare(`
    INSERT INTO teams (id, tribe_id, name, code, focus_area)
    VALUES (?, ?, ?, ?, ?)
  `);

  const teamsData = [
    ['team-1-1-1', 'trb-1-1', 'Team Mobilapp', 'MOBIL', 'Mobilappen för iOS och Android'],
    ['team-1-1-2', 'trb-1-1', 'Team Webb', 'WEBB', 'Webbplats, kundportal och designsystem'],
    ['team-1-2-1', 'trb-1-2', 'Team API', 'API', 'Kopplingar mellan system och partners'],
    ['team-2-1-1', 'trb-2-1', 'Team Drift', 'DRIFT', 'Molnmiljö, servrar och automatisering'],
    ['team-2-2-1', 'trb-2-2', 'Team Betalningar', 'BETAL', 'Betalflöden och avräkning'],
    ['team-3-1-1', 'trb-3-1', 'Team Inloggning', 'INLOGG', 'Säker inloggning och behörigheter'],
    ['team-3-2-1', 'trb-3-2', 'Team Analys', 'ANALYS', 'Dataanalys och bedrägeriskydd']
  ];
  teamsData.forEach((row) => insertTeam.run(...row));

  // 4. People
  const insertPerson = db.prepare(`
  INSERT INTO people (id, team_id, name, email, role, avatar_initials, default_weekly_hours)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const peopleData = [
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
  ];
  peopleData.forEach((row) => insertPerson.run(...row));

  // 5. Projects — dates relative to CURRENT_YEAR
  const insertProject = db.prepare(`
    INSERT INTO projects (id, name, code, description, status, start_date, end_date, owner_id, owner_account_id, budget)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const projectsArr = [
    ['proj-1', 'Projekt B – Ny kundportal', 'PROJ-B', 'Exempelprojekt: ny webbportal och mobilapp för kunderna.', 'GREEN', d(1, 15), d(11, 30), 'pers-1', 'user-chef', 2900000.00],
    ['proj-2', 'Projekt C – Nytt betalsystem', 'PROJ-C', 'Exempelprojekt: snabbare betalningar mellan banker.', 'YELLOW', d(2, 1), d(9, 30), 'pers-11', 'user-chef', 1400000.00],
    ['proj-3', 'Projekt D – Bedrägeriskydd', 'PROJ-D', 'Exempelprojekt: upptäcka misstänkta transaktioner automatiskt.', 'RED', d(3, 1), d(10, 31), 'pers-14', 'user-pl', 1350000.00],
    ['proj-4', 'Projekt A – Flytt till molnet', 'PROJ-A', 'Exempelprojekt: flytta system och databaser till molnet.', 'GREEN', d(1, 10), d(8, 31), 'pers-9', 'user-saljare', 1100000.00]
  ];
  projectsArr.forEach((row) => insertProject.run(...row));

  // 6. Phases
  const insertPhase = db.prepare(`
    INSERT INTO phases (id, project_id, name, sort_order, start_date, end_date, status, progress)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const phasesData = [
    ['ph-1-1', 'proj-1', 'Fas 1 – Förstudie & design', 1, d(1, 15), d(3, 31), 'GREEN', 100],
    ['ph-1-2', 'proj-1', 'Fas 2 – Utveckling', 2, d(3, 1), d(6, 30), 'GREEN', 75],
    ['ph-1-3', 'proj-1', 'Fas 3 – Säkerhet & test', 3, d(5, 15), d(8, 31), 'YELLOW', 40],
    ['ph-1-4', 'proj-1', 'Fas 4 – Lansering', 4, d(8, 1), d(11, 30), 'GREEN', 0],

    ['ph-2-1', 'proj-2', 'Fas 1 – Kravanalys', 1, d(2, 1), d(4, 15), 'GREEN', 100],
    ['ph-2-2', 'proj-2', 'Fas 2 – Utveckling', 2, d(4, 1), d(7, 31), 'YELLOW', 60],
    ['ph-2-3', 'proj-2', 'Fas 3 – Test & lansering', 3, d(7, 15), d(9, 30), 'GREEN', 0],

    ['ph-3-1', 'proj-3', 'Fas 1 – Data & analys', 1, d(3, 1), d(5, 31), 'GREEN', 80],
    ['ph-3-2', 'proj-3', 'Fas 2 – Integration', 2, d(5, 1), d(8, 31), 'RED', 35],
    ['ph-3-3', 'proj-3', 'Fas 3 – Granskning', 3, d(8, 15), d(10, 31), 'GREEN', 0],

    ['ph-4-1', 'proj-4', 'Fas 1 – Grundplattform', 1, d(1, 10), d(3, 31), 'GREEN', 100],
    ['ph-4-2', 'proj-4', 'Fas 2 – Databaser & drift', 2, d(3, 15), d(6, 15), 'YELLOW', 70],
    ['ph-4-3', 'proj-4', 'Fas 3 – Flytt av system', 3, d(6, 1), d(8, 31), 'GREEN', 10]
  ];
  phasesData.forEach((row) => insertPhase.run(...row));

  // 7. Work Items
  const insertWorkItem = db.prepare(`
    INSERT INTO work_items (id, phase_id, name, description, start_date, end_date, progress, status, is_milestone, priority, budget, milestone_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const workItemsData = [
    ['item-1-1-1', 'ph-1-1', '1.1 Designskisser', 'Skisser, färger och komponenter för portalen', d(1, 15), d(2, 28), 100, 'GREEN', 0, 'HIGH', 180000, 'NOT_STARTED'],
    ['item-1-1-2', 'ph-1-1', '1.2 Teknisk arkitektur', 'Hur systemet ska byggas och hänga ihop', d(1, 20), d(3, 15), 100, 'GREEN', 0, 'CRITICAL', 240000, 'NOT_STARTED'],
    ['item-1-1-3', 'ph-1-1', 'Milstolpe – Design godkänd', 'Design och arkitektur godkänns av styrgruppen', d(3, 31), d(3, 31), 100, 'GREEN', 1, 'CRITICAL', 60000, 'DONE'],

    ['item-1-2-1', 'ph-1-2', '2.1 Bygga mobilappen', 'Konto, kort och transaktioner i appen', d(3, 1), d(5, 15), 85, 'GREEN', 0, 'HIGH', 420000, 'NOT_STARTED'],
    ['item-1-2-2', 'ph-1-2', '2.2 Bygga API-kopplingar', 'Kopplingar mellan portalen och bankens system', d(3, 15), d(5, 31), 70, 'GREEN', 0, 'HIGH', 260000, 'NOT_STARTED'],
    ['item-1-2-3', 'ph-1-2', '2.3 Bygga webbportalen', 'Kundportalen i webbläsaren', d(4, 1), d(6, 30), 60, 'GREEN', 0, 'MEDIUM', 300000, 'NOT_STARTED'],

    ['item-1-3-1', 'ph-1-3', '3.1 Säker inloggning', 'Inloggning med BankID och biometri', d(5, 15), d(7, 15), 50, 'GREEN', 0, 'CRITICAL', 350000, 'NOT_STARTED'],
    ['item-1-3-2', 'ph-1-3', '3.2 Säkerhetstest', 'Extern part testar säkerheten', d(7, 1), d(8, 15), 20, 'YELLOW', 0, 'HIGH', 150000, 'NOT_STARTED'],
    ['item-1-3-3', 'ph-1-3', 'Milstolpe – Betaversion klar', 'Testgrupp får börja använda portalen', d(8, 31), d(8, 31), 0, 'GREEN', 1, 'CRITICAL', 90000, 'NOT_STARTED'],

    ['item-1-4-1', 'ph-1-4', '4.1 Lansering steg 1', 'Första kundgruppen flyttas över', d(8, 1), d(10, 15), 0, 'GREEN', 0, 'HIGH', 380000, 'NOT_STARTED'],
    ['item-1-4-2', 'ph-1-4', '4.2 Lansering steg 2', 'Resterande kunder flyttas över', d(9, 15), d(11, 15), 0, 'YELLOW', 0, 'MEDIUM', 320000, 'NOT_STARTED'],
    ['item-1-4-3', 'ph-1-4', 'Milstolpe – Go-live', 'Alla kunder använder nya portalen', d(11, 30), d(11, 30), 0, 'GREEN', 1, 'CRITICAL', 120000, 'NOT_STARTED'],

    ['item-2-1-1', 'ph-2-1', '1.1 Kartlägga betalformat', 'Gå igenom vilka meddelandeformat som behövs', d(2, 1), d(3, 31), 100, 'GREEN', 0, 'HIGH', 220000, 'NOT_STARTED'],
    ['item-2-1-2', 'ph-2-1', 'Milstolpe – Krav godkända', 'Kraven godkänns av beställaren', d(4, 15), d(4, 15), 100, 'GREEN', 1, 'HIGH', 80000, 'DONE'],
    ['item-2-2-1', 'ph-2-2', '2.1 Bygga betalmotorn', 'Kärnan som hanterar betalningarna', d(4, 1), d(6, 30), 65, 'GREEN', 0, 'CRITICAL', 450000, 'NOT_STARTED'],
    ['item-2-2-2', 'ph-2-2', '2.2 Koppla till andra banker', 'Anslutning till clearinghus', d(5, 1), d(7, 31), 50, 'YELLOW', 0, 'HIGH', 280000, 'NOT_STARTED'],
    ['item-2-3-1', 'ph-2-3', '3.1 Certifiering & test', 'Belastningstest och godkännande', d(7, 15), d(9, 15), 0, 'GREEN', 0, 'CRITICAL', 200000, 'NOT_STARTED'],
    ['item-2-3-2', 'ph-2-3', 'Milstolpe – Betalsystem i drift', 'Nya betalsystemet tas i bruk', d(9, 30), d(9, 30), 0, 'GREEN', 1, 'CRITICAL', 100000, 'NOT_STARTED'],

    ['item-3-1-1', 'ph-3-1', '1.1 Samla in data', 'Bygga flöde som samlar transaktionsdata', d(3, 1), d(4, 30), 90, 'GREEN', 0, 'HIGH', 260000, 'NOT_STARTED'],
    ['item-3-1-2', 'ph-3-1', '1.2 Träna analysmodell', 'Modell som hittar avvikande transaktioner', d(4, 1), d(5, 31), 70, 'YELLOW', 0, 'HIGH', 310000, 'NOT_STARTED'],
    ['item-3-2-1', 'ph-3-2', '2.1 Koppla in modellen', 'Modellen bedömer transaktioner i realtid', d(5, 1), d(7, 31), 35, 'RED', 0, 'CRITICAL', 340000, 'NOT_STARTED'],
    ['item-3-2-2', 'ph-3-2', '2.2 Bygga granskningsverktyg', 'Verktyg där handläggare granskar larm', d(6, 15), d(8, 31), 30, 'RED', 0, 'MEDIUM', 180000, 'NOT_STARTED'],
    ['item-3-3-1', 'ph-3-3', '3.1 Extern granskning', 'Oberoende part granskar modellen', d(8, 15), d(10, 31), 0, 'GREEN', 0, 'CRITICAL', 220000, 'NOT_STARTED'],

    ['item-4-1-1', 'ph-4-1', '1.1 Sätta upp molnmiljö', 'Grundläggande molninfrastruktur', d(1, 10), d(3, 15), 100, 'GREEN', 0, 'HIGH', 200000, 'NOT_STARTED'],
    ['item-4-1-2', 'ph-4-1', 'Milstolpe – Säkerhet godkänd', 'Säkerhetsgranskning av molnmiljön klar', d(3, 31), d(3, 31), 100, 'GREEN', 1, 'HIGH', 70000, 'DONE'],
    ['item-4-2-1', 'ph-4-2', '2.1 Flytta databaser', 'Databaser flyttas till molnet', d(3, 15), d(5, 31), 80, 'YELLOW', 0, 'HIGH', 260000, 'NOT_STARTED'],
    ['item-4-2-2', 'ph-4-2', '2.2 Automatisera driftsättning', 'Automatiska uppdateringar och övervakning', d(4, 1), d(6, 15), 60, 'GREEN', 0, 'MEDIUM', 190000, 'NOT_STARTED'],
    ['item-4-3-1', 'ph-4-3', '3.1 Flytta gamla system', 'Äldre system flyttas och stängs av', d(6, 1), d(8, 31), 10, 'GREEN', 0, 'CRITICAL', 330000, 'NOT_STARTED']
  ];
  workItemsData.forEach((row) => insertWorkItem.run(...row));

  // 8. Assignments
  const insertAssignment = db.prepare(`
    INSERT INTO assignments (id, work_item_id, person_id, team_id, allocated_hours, allocation_pct, role_in_task)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const assignmentsData = [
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
  ];
  assignmentsData.forEach((row) => insertAssignment.run(...row));

  // 9. Dependencies
  const insertDependency = db.prepare(`
    INSERT INTO dependencies (id, predecessor_id, successor_id, type)
    VALUES (?, ?, ?, ?)
  `);

  const dependenciesData = [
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
  ];
  dependenciesData.forEach((row) => insertDependency.run(...row));

  // 10. Risks & Issues (RAID-light)
  const insertRisk = db.prepare(`
    INSERT INTO risks (id, project_id, title, description, likelihood, impact, status, owner_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const risksData = [
    ['risk-1', 'proj-1', 'Beroende av en enda leverantör', 'Inloggningslösningen kommer från en leverantör; byte blir dyrt.', 'MEDIUM', 'HIGH', 'OPEN', 'pers-3'],
    ['risk-2', 'proj-2', 'Sen tillgång till testmiljö', 'Testmiljön hos clearinghuset blir klar först i juni; kort tid för test.', 'HIGH', 'HIGH', 'OPEN', 'pers-11'],
    ['risk-3', 'proj-3', 'Modellen träffar för dåligt', 'Analysmodellen hittar färre bedrägerier än målet (92 %).', 'HIGH', 'HIGH', 'OPEN', 'pers-14'],
    ['risk-4', 'proj-3', 'Granskningen kan växa', 'Extern granskare kan kräva fler tester.', 'MEDIUM', 'MEDIUM', 'CLOSED', 'pers-15'],
    ['risk-5', 'proj-4', 'Dolda beroenden i gamla system', 'Gamla system kan ha kopplingar som ingen känner till.', 'MEDIUM', 'HIGH', 'OPEN', 'pers-9']
  ];
  risksData.forEach((row) => insertRisk.run(...row));

  const insertIssue = db.prepare(`
    INSERT INTO issues (id, project_id, title, description, severity, status, owner_id, resolved_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const issuesData = [
    ['issue-1', 'proj-3', 'Granskningsverktyget kraschar', 'Verktyget kraschar när fler än 10 000 ärenden visas.', 'HIGH', 'OPEN', 'pers-15', null],
    ['issue-2', 'proj-2', 'Betalningar tappas vid hög belastning', '0,4 % av meddelandena försvinner i belastningstest.', 'HIGH', 'OPEN', 'pers-12', null],
    ['issue-3', 'proj-1', 'Två olika designsystem i portalen', 'Gamla och nya komponenter krockade i webbportalen.', 'MEDIUM', 'CLOSED', 'pers-5', d(6, 15)]
  ];
  issuesData.forEach((row) => insertIssue.run(...row));

  // 11. Capacity Records — dynamic year
  const insertCapacity = db.prepare(`
    INSERT INTO capacity_records (id, person_id, year_month, capacity_hours, notes)
    VALUES (?, ?, ?, ?, ?)
  `);

  const ym = (m) => `${CURRENT_YEAR}-${String(m).padStart(2, '0')}`;
  peopleData.forEach(([pId]) => {
    insertCapacity.run(`cap-${pId}-${ym(8)}`,  pId, ym(8),  140, 'Semester i augusti');
    insertCapacity.run(`cap-${pId}-${ym(12)}`, pId, ym(12), 120, 'Jul- och nyårsledighet');
  });

  // 12. Decision Log — seed with sample strategic decisions
  const insertDecision = db.prepare(`
    INSERT INTO decision_log (id, title, project_id, date, person_id, decision_summary, impact_status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const decisionsData = [
    ['dec-1', 'Samma kod för iOS och Android', 'proj-1', d(1, 22), 'pers-1', 'Mobilappen byggs med ett gemensamt ramverk för att halvera underhållet.', 'POSITIVE'],
    ['dec-2', 'Tidigarelägga lanseringen av betalsystemet', 'proj-2', d(2, 10), 'pers-11', 'Styrgruppen beslutade att flytta lanseringen från Q4 till Q3.', 'POSITIVE'],
    ['dec-3', 'Extra insats för analysmodellen', 'proj-3', d(4, 5), 'pers-14', 'Modellen når inte målet. En extra sprint med mer träningsdata godkändes.', 'NEGATIVE'],
    ['dec-4', 'Välja molnleverantör', 'proj-4', d(1, 15), 'pers-9', 'En leverantör valdes som primär molnmiljö tack vare bättre kostnadsuppföljning.', 'POSITIVE'],
    ['dec-5', 'Skjuta upp lansering steg 2', 'proj-1', d(5, 20), 'pers-1', 'Steg 2 flyttas tre månader för att hålla kvaliteten.', 'NEUTRAL']
  ];
  decisionsData.forEach((row) => insertDecision.run(...row));

  // 13. Demo-användare (fasta ID:n, upsert — bevaras även vid reset)
  ensureDemoUsers(db);
  const addMember = db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)');
  [
    ['proj-1', 'user-executor'],
    ['proj-1', 'user-cfo'],
    ['proj-2', 'user-cfo'],
    ['proj-3', 'user-cfo'],
    ['proj-4', 'user-sales-manager'],
    ['proj-1', 'user-pmo'],
    ['proj-2', 'user-pmo'],
    ['proj-3', 'user-pmo'],
    ['proj-4', 'user-pmo']
  ].forEach(member => addMember.run(...member));

  // Log initial change
  logChange(db, 'SYSTEM', 'ALL', 'RESET', 'Demodata återställd till ursprungligt läge.');

  return { success: true, message: 'Database successfully seeded.' };
}
