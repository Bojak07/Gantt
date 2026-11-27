// Client-side ICS export (ported from server/routes/projects.js) — for the
// "Kalender" button in the Plan view. Buffer isn't available in the browser,
// so byte length uses TextEncoder instead.
import { isDateOnly } from './schedule.js';

const byteLength = (s) => new TextEncoder().encode(s).length;
export { isDateOnly };

function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function foldIcsLine(line) {
  if (byteLength(line) <= 75) return [line];
  // RFC 5545 §2.1: a line over 75 octets is split into a first part plus
  // continuation parts; each continuation begins with a single space and
  // must stay within 75 octets including that space.
  const parts = [];
  let current = '';
  let currentLen = 0;
  for (const ch of line) {
    const len = byteLength(ch);
    const limit = parts.length === 0 ? 75 : 74; // continuation part gains a leading space
    if (currentLen + len > limit) {
      parts.push(current);
      current = ch;
      currentLen = len;
    } else {
      current += ch;
      currentLen += len;
    }
  }
  if (current) parts.push(current);
  return [parts[0], ...parts.slice(1).map((p) => ' ' + p)];
}

export function buildMilestonesIcs(project, items) {
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const toIcsDate = (iso) => String(iso).slice(0, 10).replace(/-/g, '');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ZupaViz//ProjectPlanningHub//SV',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`${project.name} — Milstolpar`)}`
  ];

  items.forEach((item) => {
    const start = toIcsDate(item.start_date);
    const endDay = new Date(`${String(item.start_date).slice(0, 10)}T00:00:00Z`);
    endDay.setUTCDate(endDay.getUTCDate() + 1);
    const end = endDay.toISOString().slice(0, 10).replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${item.id}@zupaviz`,
      `DTSTAMP:${dtStamp}`,
      isDateOnly(item.start_date) ? `DTSTART;VALUE=DATE:${start}` : `DTSTART:${new Date(item.start_date).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      // RFC 5545 §3.6.1: a timed point milestone has DTSTART and no DTEND.
      ...(isDateOnly(item.start_date) ? [`DTEND;VALUE=DATE:${end}`] : []),
      `SUMMARY:${escapeIcsText(item.name)}`,
      `DESCRIPTION:${escapeIcsText(project.name)}`,
      'END:VEVENT'
    );
  });
  lines.push('END:VCALENDAR');

  return lines.flatMap(foldIcsLine).join('\r\n') + '\r\n';
}

export function downloadIcs(project, items) {
  const ics = buildMilestonesIcs(project, items);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `milestones-${project.code || project.id}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
