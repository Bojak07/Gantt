// Small vanilla-DOM helpers shared across views.

// Escape text for safe interpolation into HTML.
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

// Create a detached element from an HTML string. Throws if the string has
// leading text before the first element.
export function el(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  if (template.content.childElementCount !== 1) {
    return template.content;
  }
  return template.content.firstElementChild;
}

// Run fn on every store change and once immediately; return an unsubscribe fn.
export function subscribeOn(subscribers, fn) {
  subscribers.add(fn);
  fn();
  return () => subscribers.delete(fn);
}
