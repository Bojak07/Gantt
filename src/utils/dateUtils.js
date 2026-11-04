/**
 * Timeline date mathematics, viewport windowing, and fit-to-view coordinate calculations.
 * All timeline math anchors to the current year by default (new Date().getFullYear())
 * and every function accepts an explicit `year` for year-by-year navigation.
 */

import { DAY, isDateOnly, timelineTime, wallTime } from '../../shared/schedule.js';
export const CURRENT_YEAR = Number(wallTime(new Date().toISOString()).slice(0, 4));

export const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun',
  'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dec'
];

/**
 * Builds quarter descriptors for a given year.
 */
export function getQuarters(year) {
  return [
    { name: `Q1 ${year}`, months: ['Jan', 'Feb', 'Mar'], startMonth: 0, endMonth: 2 },
    { name: `Q2 ${year}`, months: ['Apr', 'Maj', 'Jun'], startMonth: 3, endMonth: 5 },
    { name: `Q3 ${year}`, months: ['Jul', 'Aug', 'Sep'], startMonth: 6, endMonth: 8 },
    { name: `Q4 ${year}`, months: ['Okt', 'Nov', 'Dec'], startMonth: 9, endMonth: 11 }
  ];
}

export const QUARTERS = getQuarters(CURRENT_YEAR);

/**
 * Returns the UTC start (Jan 1 00:00:00) of a calendar year.
 */
export function getYearStartUTC(year = CURRENT_YEAR) {
  return new Date(Date.UTC(year, 0, 1));
}

export const YEAR_START_DATE = getYearStartUTC();

/**
 * Parses YYYY-MM-DD to UTC Date object.
 */
export function parseDateUTC(dateStr) {
  if (dateStr?.includes('T')) return new Date(timelineTime(dateStr));
  if (!dateStr) return new Date();
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * Returns total days between two UTC dates inclusive.
 */
export function getDaysBetweenUTC(startDate, endDate) {
  const diff = endDate.getTime() - startDate.getTime();
  return Math.max(1, Math.floor(diff / (1000 * 60 * 60 * 24)) + 1);
}

/**
 * Total days in a calendar year (leap-year safe: 365 or 366).
 */
export function getTotalYearDays(year = CURRENT_YEAR) {
  return getDaysBetweenUTC(getYearStartUTC(year), new Date(Date.UTC(year, 11, 31)));
}

export const TOTAL_YEAR_DAYS = getTotalYearDays();

/**
 * Returns date window and header ticks for a given zoom level, offset index, and year.
 */
export function getTimelineViewport(zoomLevel = 'YEAR', offsetIndex = 0, year = CURRENT_YEAR, anchorDate = wallTime(new Date().toISOString()).slice(0, 10)) {
  if (zoomLevel === 'DAY' || zoomLevel === 'WEEK') {
    const anchor = new Date(`${anchorDate}T00:00:00Z`);
    if (zoomLevel === 'WEEK') anchor.setUTCDate(anchor.getUTCDate() - (anchor.getUTCDay() + 6) % 7);
    const days = zoomLevel === 'DAY' ? 1 : 7;
    const start = anchor.getTime() + offsetIndex * days * DAY;
    const topHeader = Array.from({ length: days }, (_, i) => ({ name: new Intl.DateTimeFormat('sv-SE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(start + i * DAY)), flex: 1 }));
    const step = zoomLevel === 'DAY' ? 1 : 4;
    const bottomHeader = Array.from({ length: days * 24 / step }, (_, i) => ({ name: `${String(i * step % 24).padStart(2, '0')}${zoomLevel === 'DAY' ? ':00' : ''}`, flex: 1 }));
    return { startDate: new Date(start), endDate: new Date(start + days * DAY - 1), totalDays: days, topHeader, bottomHeader, label: days === 1 ? topHeader[0].name : `${topHeader[0].name} – ${topHeader[6].name}` };
  }
  let startDate, endDate, topHeader = [], bottomHeader = [], label = '';
  const quarters = getQuarters(year);

  switch (zoomLevel) {
    case '1M': {
      // 1 Month view (offsetIndex 0..11)
      const mIdx = Math.max(0, Math.min(11, offsetIndex));
      startDate = new Date(Date.UTC(year, mIdx, 1));
      endDate = new Date(Date.UTC(year, mIdx + 1, 0, 23, 59, 59));
      const totalDays = endDate.getUTCDate();
      label = `${MONTH_NAMES[mIdx]} ${year}`;

      topHeader = [{ name: `${MONTH_NAMES[mIdx]} ${year}`, flex: 1 }];
      bottomHeader = [];
      for (let d = 1; d <= totalDays; d++) {
        const dateObj = new Date(Date.UTC(year, mIdx, d));
        const dayOfWeek = ['S', 'M', 'T', 'O', 'T', 'F', 'L'][dateObj.getUTCDay()];
        bottomHeader.push({
          name: `${d}`,
          sub: dayOfWeek,
          flex: 1
        });
      }
      break;
    }

    case '3M': {
      // 3 Months / Quarter view (offsetIndex 0..3)
      const qIdx = Math.max(0, Math.min(3, offsetIndex));
      const q = quarters[qIdx];
      startDate = new Date(Date.UTC(year, q.startMonth, 1));
      endDate = new Date(Date.UTC(year, q.endMonth + 1, 0, 23, 59, 59));
      label = q.name;

      topHeader = q.months.map((m, i) => ({ name: `${m} ${year}`, flex: new Date(Date.UTC(year, q.startMonth + i + 1, 0)).getUTCDate() }));
      const qDays = Math.floor((endDate - startDate) / DAY) + 1;
      const weekCells = [];
      for (let day = 0; day < qDays; day++) {
        const week = isoWeek(new Date(startDate.getTime() + day * DAY));
        const last = weekCells[weekCells.length - 1];
        if (last && last.week === week) {
          last.flex += 1;
        } else {
          weekCells.push({ week, flex: 1 });
        }
      }
      bottomHeader = weekCells.map((c) => ({ name: c.flex >= 4 ? `v${c.week}` : '', flex: c.flex }));
      break;
    }

    case '6M': {
      // 6 Months / Half-Year view (offsetIndex 0..1)
      const hIdx = Math.max(0, Math.min(1, offsetIndex));
      const startM = hIdx * 6;
      const endM = startM + 5;
      startDate = new Date(Date.UTC(year, startM, 1));
      endDate = new Date(Date.UTC(year, endM + 1, 0, 23, 59, 59));
      label = hIdx === 0 ? `Jan–jun ${year}` : `Jul–dec ${year}`;

      topHeader = (hIdx === 0 ? [quarters[0], quarters[1]] : [quarters[2], quarters[3]]).map((q) => ({ name: q.name, flex: (Date.UTC(year, q.endMonth + 1, 1) - Date.UTC(year, q.startMonth, 1)) / DAY }));
      bottomHeader = MONTH_NAMES.slice(startM, endM + 1).map((m, i) => ({ name: m, flex: new Date(Date.UTC(year, startM + i + 1, 0)).getUTCDate() }));
      break;
    }

    case '12M':
    case 'YEAR':
    default: {
      startDate = getYearStartUTC(year);
      endDate = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
      label = `Helår ${year}`;

      topHeader = quarters.map((q) => ({ name: q.name, flex: (Date.UTC(year, q.endMonth + 1, 1) - Date.UTC(year, q.startMonth, 1)) / DAY }));
      bottomHeader = MONTH_NAMES.map((m, i) => ({ name: m, flex: new Date(Date.UTC(year, i + 1, 0)).getUTCDate() }));
      break;
    }
  }

  const totalDays = getDaysBetweenUTC(startDate, endDate);

  return {
    startDate,
    endDate,
    totalDays,
    topHeader,
    bottomHeader,
    label
  };
}

/**
 * Calculates bar coordinates (% left and % width) fitting perfectly inside the current viewport window.
 */
export function calculateFitCoordinates(startStr, endStr, viewportStartDate, totalViewportDays) {
  if (!startStr || !endStr || !viewportStartDate || !totalViewportDays) {
    return { leftPct: 0, widthPct: 0, isVisible: false };
  }

  const taskStart = parseDateUTC(startStr);
  const taskEnd = parseDateUTC(endStr);
  const vpStart = viewportStartDate;

  const diffStartMs = taskStart.getTime() - vpStart.getTime();
  const startDayOffset = diffStartMs / (1000 * 60 * 60 * 24);

  const durationDays = Math.max(0, (taskEnd - taskStart) / DAY) + (isDateOnly(endStr) ? 1 : 0);

  const leftPct = (startDayOffset / totalViewportDays) * 100;
  const widthPct = (durationDays / totalViewportDays) * 100;

  const isVisible = (widthPct === 0 ? leftPct >= 0 : leftPct + widthPct > 0) && leftPct < 100;

  const clampedLeft = Math.max(0, Math.min(100, leftPct));
  const rightEdge = Math.min(100, leftPct + widthPct);
  const clampedWidth = Math.max(0, rightEdge - clampedLeft);

  return {
    leftPct: clampedLeft,
    widthPct: clampedWidth,
    rawLeft: leftPct,
    rawWidth: widthPct,
    isVisible
  };
}

/**
 * Calculates bar coordinates spanning the full calendar year (current year by default).
 */
export function calculateBarCoordinates(startStr, endStr, year = CURRENT_YEAR) {
  return calculateFitCoordinates(startStr, endStr, getYearStartUTC(year), getTotalYearDays(year));
}

/**
 * Formaterar YYYY-MM-DD till svenskt kortformat, t.ex. "15 jan".
 */
export function formatShortDate(dateStr) {
  if (!dateStr) return '';
  if (dateStr.includes('T')) {
    const wall = wallTime(dateStr);
    return `${Number(wall.slice(8, 10))} ${MONTH_NAMES[Number(wall.slice(5, 7)) - 1]} ${wall.slice(11, 16)}`;
  }
  const parts = dateStr.split('-');
  if (parts.length < 3) return dateStr;
  const month = (MONTH_NAMES[parseInt(parts[1], 10) - 1] || '').toLowerCase();
  return `${parseInt(parts[2], 10)} ${month}`;
}

/**
 * Text för "nästa milstolpe". API:t faller tillbaka på en passerad milstolpe
 * om inga framtida finns – då säger vi det tydligt i stället.
 */
export function describeNextMilestone(nm, emptyText = 'Inga kommande milstolpar') {
  if (!nm || !nm.date) return emptyText;
  const n = new Date();
  const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  if (nm.date < today) return emptyText;
  return `${nm.name} (${formatShortDate(nm.date)})`;
}

// ---------------------------------------------------------------------------
// Centrerad tidslinje: varje zoomnivå visar ett fönster med valt datum
// (standard = idag) exakt i mitten. Fönstret passar alltid på skärmen.
// ---------------------------------------------------------------------------

/** Antal dagar per zoomnivå (udda tal → mittdagen hamnar exakt i mitten). */
export const ZOOM_SPAN_DAYS = { '1M': 31, '3M': 91, '6M': 183, '12M': 365, 'YEAR': 731 };

export const ZOOM_LABELS = { '1M': '1 mån', '3M': '3 mån', '6M': '6 mån', '12M': '12 mån', 'YEAR': '2 år' };

const DAY_MS = 24 * 60 * 60 * 1000;

export function todayISO() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

export function toISODateUTC(date) {
  return date.toISOString().slice(0, 10);
}

export function addDaysISO(dateStr, days) {
  return toISODateUTC(new Date(parseDateUTC(dateStr).getTime() + days * DAY_MS));
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / DAY_MS + 1) / 7);
}

/**
 * Bygger ett fönster på ZOOM_SPAN_DAYS[zoomLevel] dagar med centerDate i mitten.
 * Header-cellerna har flex = antal dagar de täcker, så de linjerar med staplarna.
 */
export function getCenteredViewport(zoomLevel = 'YEAR', centerDate = todayISO()) {
  const span = ZOOM_SPAN_DAYS[zoomLevel] || ZOOM_SPAN_DAYS.YEAR;
  const half = Math.floor(span / 2);
  const center = parseDateUTC(centerDate);
  const startDate = new Date(center.getTime() - half * DAY_MS);
  const endDate = new Date(startDate.getTime() + (span - 1) * DAY_MS);
  const today = todayISO();

  const days = [];
  for (let i = 0; i < span; i++) days.push(new Date(startDate.getTime() + i * DAY_MS));

  // Gruppera på- varandra-följande dagar med samma nyckel till celler
  const group = (keyFn, nameFn) => {
    const cells = [];
    days.forEach((d) => {
      const key = keyFn(d);
      const last = cells[cells.length - 1];
      if (last && last.key === key) {
        last.flex += 1;
        if (toISODateUTC(d) === today) last.current = true;
      } else {
        cells.push({ key, flex: 1, first: d, current: toISODateUTC(d) === today });
      }
    });
    return cells.map((c) => ({ ...nameFn(c), flex: c.flex, current: c.current }));
  };

  const monthKey = (d) => `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
  const monthWithYear = (c) => ({ name: c.flex >= 6 ? `${MONTH_NAMES[c.first.getUTCMonth()]} ${c.first.getUTCFullYear()}` : '' });
  const monthOnly = (c) => ({ name: c.flex >= 10 ? MONTH_NAMES[c.first.getUTCMonth()] : '' });

  let topHeader;
  let bottomHeader;
  switch (zoomLevel) {
    case '1M':
      topHeader = group(monthKey, monthWithYear);
      bottomHeader = group(
        (d) => toISODateUTC(d),
        (c) => ({ name: String(c.first.getUTCDate()), sub: ['S', 'M', 'T', 'O', 'T', 'F', 'L'][c.first.getUTCDay()] })
      );
      break;
    case '3M':
    case '6M':
      topHeader = group(monthKey, monthWithYear);
      bottomHeader = group(
        (d) => `${d.getUTCFullYear()}-w${isoWeek(d)}`,
        (c) => ({ name: c.flex >= 4 ? `v${isoWeek(c.first)}` : '' })
      );
      break;
    case '12M':
    case 'YEAR':
    default:
      topHeader = group((d) => String(d.getUTCFullYear()), (c) => ({ name: c.flex >= 20 ? String(c.first.getUTCFullYear()) : '' }));
      bottomHeader = group(monthKey, monthOnly);
      break;
  }

  const fmt = (d) => `${formatShortDate(toISODateUTC(d))} ${d.getUTCFullYear()}`;
  return {
    startDate,
    endDate,
    totalDays: span,
    halfSpan: half,
    topHeader,
    bottomHeader,
    label: `${fmt(startDate)} – ${fmt(endDate)}`
  };
}
