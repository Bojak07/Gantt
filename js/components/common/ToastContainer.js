// Ports src/components/common/ToastContainer.jsx — bottom-right toast pile.
import { esc } from '../../utils/dom.js';

export function renderToastsInto(container, toasts) {
  if (!container) return;
  if (!toasts || toasts.length === 0) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `<div class="toast-container">${toasts.map((toast) => {
    const icon = toast.type === 'success'
      ? 'fa-circle-check text-green-400'
      : toast.type === 'error'
        ? 'fa-circle-exclamation text-red-400'
        : 'fa-circle-info text-blue-400';
    return `<div class="toast toast-${esc(toast.type)}"><i class="fa-solid ${icon}" aria-hidden="true"></i><span>${esc(toast.message)}</span></div>`;
  }).join('')}</div>`;
}
