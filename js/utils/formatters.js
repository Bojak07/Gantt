/**
 * Formatting utilities for numbers, currencies, and statuses.
 */

/** Valutor som appen stödjer (basvaluta är alltid USD). */
export const CURRENCY_CODES = ['USD', 'SEK', 'EUR'];

/**
 * Formaterar ett belopp i basvalutan USD till vald valuta.
 * rates: { USD: 1, SEK: 10.5, EUR: 0.88 } (1 USD = X).
 * Exempel: formatMoney(1500, 'SEK', rates) → "15 750 SEK".
 */
export function formatMoney(amountUsd, currency = 'USD', rates = { USD: 1 }) {
  const rate = rates[currency] ?? 1;
  const value = Math.round((amountUsd || 0) * rate);
  return `${value.toLocaleString('sv-SE')} ${currency}`;
}

/**
 * Kompakt format för presentationsvyn: 1 050 000 → "1,1 mkr",
 * 1 000 000 → "1 mkr", 1 500 → "1,5 tkr". En decimal, round half up,
 * avrundat heltal utan decimal ("1 mkr" inte "1,0 mkr").
 */
export function formatMoneyCompact(amountUsd, currency = 'USD', rates = { USD: 1 }) {
  const value = Math.round((amountUsd || 0) * (rates[currency] ?? 1));
  if (value < 1000) return value.toLocaleString('sv-SE');
  const divisor = value >= 1000000 ? 1000000 : 1000;
  const suffix = currency === 'SEK'
    ? (value >= 1000000 ? 'mkr' : 'tkr')
    : currency === 'EUR'
      ? (value >= 1000000 ? 'm€' : 't€')
      : (value >= 1000000 ? 'm$' : 't$');
  const rounded = Math.round((value / divisor) * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',');
  return `${text} ${suffix}`;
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
