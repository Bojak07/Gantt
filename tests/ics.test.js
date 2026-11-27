import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMilestonesIcs } from '../js/utils/ics.js';

const project = { id: 'proj-1', name: 'Projekt B – Ny kundportal', code: 'PROJ-B' };

test('buildMilestonesIcs returns a valid CRLF VCALENDAR with one VEVENT per milestone', () => {
  const items = [
    { id: 'item-a', name: 'Milstolpe – Design godkänd', start_date: '2026-03-15', end_date: '2026-03-15' },
    { id: 'item-b', name: 'Milstolpe – Go-live', start_date: '2026-11-30', end_date: '2026-11-30' }
  ];
  const ics = buildMilestonesIcs(project, items);

  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  assert.match(ics, /^VERSION:2\.0$/m);
  assert.match(ics, /^PRODID:-\/\/ZupaViz\/\/ProjectPlanningHub\/\/SV$/m);
  assert.match(ics, /^CALSCALE:GREGORIAN$/m);
  assert.match(ics, /^METHOD:PUBLISH$/m);
  assert.match(ics, /^X-WR-CALNAME:Projekt B – Ny kundportal — Milstolpar$/m);

  const events = ics.match(/BEGIN:VEVENT/g) || [];
  assert.equal(events.length, 2);
  assert.match(ics, /UID:item-a@zupaviz/);
  assert.match(ics, /UID:item-b@zupaviz/);
  assert.match(ics, /SUMMARY:Milstolpe – Design godkänd/);
  assert.match(ics, /DESCRIPTION:Projekt B – Ny kundportal/);

  // All-day (date-only) milestones use a DTSTART;VALUE=DATE and a DTEND (exclusive).
  assert.match(ics, /DTSTART;VALUE=DATE:20260315/);
  assert.match(ics, /DTEND;VALUE=DATE:20260316/);

  // CRLF line endings throughout: every LF follows a CR, every CR precedes an LF.
  assert.ok(!/(?<!\r)\n/.test(ics), 'no bare LF allowed');
  assert.ok(!/\r(?!\n)/.test(ics), 'no bare CR allowed');
  assert.ok(ics.endsWith('\r\n'));
});

test('buildMilestonesIcs escapes commas, semicolons and newlines in text fields', () => {
  const items = [
    { id: 'item-c', name: 'Milstolpe, med; komma\noch radbyte', start_date: '2026-05-10', end_date: '2026-05-10' }
  ];
  const ics = buildMilestonesIcs(project, items);
  assert.match(ics, /SUMMARY:Milstolpe\\, med\\; komma\\noch radbyte/);
});

test('buildMilestonesIcs folds lines longer than 75 bytes', () => {
  const longName = 'Milstolpe – ' + 'x'.repeat(120);
  const items = [{ id: 'item-d', name: longName, start_date: '2026-05-10', end_date: '2026-05-10' }];
  const ics = buildMilestonesIcs(project, items);
  const physical = ics.split('\r\n').filter((l) => l.length > 0);
  for (const line of physical) {
    assert.ok(new TextEncoder().encode(line).length <= 75, `line too long: ${line.slice(0, 60)}…`);
  }
  // Continuation lines must start with a single space.
  const summaryLines = physical.filter((l) => l.startsWith('SUMMARY:'));
  assert.equal(summaryLines.length, 1);
  const continuation = physical.slice(physical.indexOf(summaryLines[0]) + 1).filter((l) => l.startsWith(' '));
  assert.ok(continuation.length > 0, 'expected at least one folded continuation line');
});

test('timed milestones use a UTC instant and no DTEND', () => {
  const items = [
    { id: 'item-t', name: 'Milstolpe – Tidsatt', start_date: '2026-05-10T12:00:00.000Z', end_date: '2026-05-10T12:00:00.000Z' }
  ];
  const ics = buildMilestonesIcs(project, items);
  assert.match(ics, /DTSTART:20260510T120000Z/);
  const eventBlock = ics.split('BEGIN:VEVENT')[1].split('END:VEVENT')[0];
  assert.ok(!/DTEND/.test(eventBlock), 'timed milestone must not have DTEND');
});

test('buildMilestonesIcs produces an empty VCALENDAR for no milestones', () => {
  const ics = buildMilestonesIcs(project, []);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
  assert.ok(!/BEGIN:VEVENT/.test(ics));
});
