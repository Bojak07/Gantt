/**
 * Formatting utilities for numbers, currencies, and statuses.
 */

export function formatCurrency(amount) {
  return `${Math.round(amount || 0).toLocaleString('sv-SE')} kr`;
}

export function formatPercent(value) {
  return `${Math.round(value || 0)}%`;
}

export function formatHours(hours) {
  return `${Math.round(hours || 0)}h`;
}

/** Läsbar text för beroendetyp (FS/SS/FF/SF). */
export const DEP_TYPE_LABELS = {
  FS: 'Väntar på slut',
  SS: 'Startar samtidigt',
  FF: 'Slutar samtidigt',
  SF: 'Start före slut'
};

export function depTypeLabel(type) {
  return DEP_TYPE_LABELS[type] || type || '';
}
