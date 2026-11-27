// Light-only theme — same as the old ThemeContext (fast decision: no dark mode).
export function initTheme() {
  document.documentElement.setAttribute('data-theme', 'light');
}
