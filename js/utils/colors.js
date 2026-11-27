// Palett för automatisk färgfördelning av projekt och team i Gantt.
// Färgen bestäms av ordningsföljden i respektive lista (ingen manuell valjare).
export const GANTT_PALETTE = [
  '#4f46e5', // indigo
  '#0e7490', // cyan
  '#b45309', // amber
  '#be185d', // pink
  '#15803d', // grön
  '#7c3aed', // violet
  '#b91c1c', // röd
  '#0f766e', // teal
  '#a16207', // senap
  '#4338ca', // blå
  '#9d174d', // rosé
  '#3f6212'  // oliv
];

export function paletteColor(index) {
  return GANTT_PALETTE[Math.abs(index) % GANTT_PALETTE.length];
}

function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex({ r, g, b }) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

// amount > 0 → ljusare (mot vitt), amount < 0 → mörkare (mot svart), 0..1
export function shade(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const target = amount > 0 ? 255 : 0;
  const t = Math.min(1, Math.abs(amount));
  return rgbToHex({
    r: r + (target - r) * t,
    g: g + (target - g) * t,
    b: b + (target - b) * t
  });
}
