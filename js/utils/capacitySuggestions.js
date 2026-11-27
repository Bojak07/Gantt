/**
 * Resursrekommendationer: beräknar ledig kapacitet per person och team
 * för en given period, baserat på kapacitetsmatrisen (GET /api/capacity/matrix).
 * Ledig kapacitet = total tillgänglig kapacitet (timmar) − planerade timmar.
 */
import { isoWeekOf, parseDateUTC } from './dateUtils.js';

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * Returnerar alla 'YYYY-MM'-månader som perioden [startStr, endStr] rör (inklusive).
 */
export function overlappingMonths(startStr, endStr) {
  const start = parseDateUTC(startStr);
  const end = parseDateUTC(endStr);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const months = [];
  let cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  while (cursor <= last) {
    months.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`);
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return months;
}

/**
 * Beräknar förslag på personer och team med mest ledig kapacitet under perioden.
 * capacityData = svar från GET /api/capacity/matrix.
 * Returnerar null om perioden inte överlappar matrisens månader.
 */
export function computeSuggestions(capacityData, startStr, endStr) {
  if (!capacityData || !Array.isArray(capacityData.peopleMetrics) || !startStr || !endStr) return null;
  const periodStart = parseDateUTC(startStr);
  const periodEnd = parseDateUTC(endStr);
  if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime()) || periodEnd < periodStart) return null;

  const knownMonths = new Set(capacityData.months || []);
  const months = overlappingMonths(startStr, endStr).filter((m) => knownMonths.has(m));
  if (months.length === 0) return null;

  const people = capacityData.peopleMetrics
    .map((pm) => {
      let capacity = 0;
      let demand = 0;
      months.forEach((m) => {
        const md = pm.monthlyData?.[m];
        if (md) {
          capacity += md.capacityHours || 0;
          demand += md.demandHours || 0;
        }
      });
      const free = Math.max(0, round1(capacity - demand));
      const pct = capacity > 0 ? Math.round((free / capacity) * 100) : 0;
      return { person: pm.person, capacity: Math.round(capacity), demand: round1(demand), free, pct };
    })
    .sort((a, b) => b.free - a.free || a.person.name.localeCompare(b.person.name, 'sv'));

  const teamMap = new Map();
  people.forEach((entry) => {
    const key = entry.person.team_id || 'unassigned-team';
    if (!teamMap.has(key)) {
      teamMap.set(key, {
        team: { id: key, name: entry.person.team_name || 'Ej tilldelat team' },
        capacity: 0,
        demand: 0,
        members: []
      });
    }
    const t = teamMap.get(key);
    t.capacity += entry.capacity;
    t.demand += entry.demand;
    t.members.push(entry);
  });

  const teams = [...teamMap.values()]
    .map((t) => {
      const free = Math.max(0, round1(t.capacity - t.demand));
      const pct = t.capacity > 0 ? Math.round((free / t.capacity) * 100) : 0;
      const mostFree = t.members.reduce((best, m) => (m.free > best.free ? m : best), t.members[0]);
      return { team: t.team, capacity: Math.round(t.capacity), demand: round1(t.demand), free, pct, mostFree };
    })
    .sort((a, b) => b.free - a.free || a.team.name.localeCompare(b.team.name, 'sv'));

  const startWeek = isoWeekOf(startStr);
  const endWeek = isoWeekOf(endStr);
  const periodLabel = startWeek === endWeek ? `v. ${startWeek}` : `v. ${startWeek}–${endWeek}`;

  return { people, teams, periodLabel };
}
