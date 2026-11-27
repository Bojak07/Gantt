// Calendar dates remain all-day; timed values are ISO instants. Display zone is explicit.
export const TIME_ZONE = 'Europe/Stockholm';
export const DAY = 86400000;
export const isDateOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '');
const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export function wallTime(value) {
  if (isDateOnly(value)) return `${value}T00:00:00`;
  const parts = Object.fromEntries(formatter.formatToParts(new Date(value)).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function localToIso(value) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value || '');
  if (!match) throw new Error('Ange ett giltigt datum och klockslag.');
  const desired = `${match[1]}T${match[2]}:${match[3]}:${match[4] || '00'}`;
  const wall = Date.parse(`${desired}Z`);
  let instant = wall;
  for (let i = 0; i < 4; i++) {
    const offset = Date.parse(`${wallTime(new Date(instant).toISOString())}Z`) - instant;
    instant = wall - offset;
  }
  const iso = new Date(instant).toISOString();
  if (wallTime(iso) !== desired) throw new Error('Klockslaget finns inte i svensk tid (sommartidsomställning).');
  return iso;
}

export function nextDate(value, days = 1) {
  return new Date(Date.parse(`${value}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

export function instant(value, end = false) {
  return isDateOnly(value)
    ? Date.parse(localToIso(`${end ? nextDate(value) : value}T00:00`))
    : Date.parse(value);
}

export function validSchedule(start, end, milestone = false) {
  const valid = value => {
    if (typeof value !== 'string') return false;
    if (isDateOnly(value)) return Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
    const date = value.slice(0, 10);
    const hour = Number(value.slice(11, 13)), minute = Number(value.slice(14, 16));
    return Number.isFinite(Date.parse(value)) && valid(date) && hour < 24 && minute < 60 && (value.length < 19 || Number(value.slice(17, 19)) < 60);
  };
  if (!valid(start) || !valid(end)) return 'Datum måste vara YYYY-MM-DD eller ISO-datetime med tidszon.';
  if (isDateOnly(start) !== isDateOnly(end)) return 'Start och slut måste båda ha klockslag eller båda vara heldagar.';
  if (milestone && instant(start) !== instant(end)) return 'En milstolpe ska ha samma start och slut.';
  if (!milestone && (isDateOnly(start) ? start > end : instant(start) >= instant(end))) return 'Slut måste vara efter start.';
  return null;
}

export const canonicalDate = value => isDateOnly(value) ? value : new Date(value).toISOString();
export const timelineTime = value => Date.parse(`${wallTime(value)}Z`);
export function rangeEnd(item) {
  return item.is_milestone ? instant(item.start_date) : instant(item.end_date, true);
}
export function dependencyConflicts(items, dependencies) {
  const byId = new Map(items.map(item => [item.id, item]));
  return dependencies.flatMap(dep => {
    const predecessor = byId.get(dep.predecessor_id), successor = byId.get(dep.successor_id);
    return predecessor && successor && instant(successor.start_date) < rangeEnd(predecessor)
      ? [{ ...dep, predecessor_name: predecessor.name, successor_name: successor.name }] : [];
  });
}

export function shiftSchedule(item, amount, mode = 'move', timed = !isDateOnly(item.start_date)) {
  const convert = (value, delta, end) => {
    if (!timed) return nextDate(value, Math.round(delta / DAY));
    const base = isDateOnly(value) ? `${value}T${end ? '17:00' : '09:00'}` : wallTime(value).slice(0, 16);
    const shifted = new Date(Date.parse(`${base}:00Z`) + delta).toISOString().slice(0, 16);
    return localToIso(shifted);
  };
  const start_date = convert(item.start_date, mode === 'end' ? 0 : amount, false);
  const end_date = item.is_milestone ? start_date : convert(item.end_date, mode === 'start' ? 0 : amount, true);
  return { start_date, end_date };
}
