// Overlay root — modal dialogs live outside the app shell so they survive re-renders.
let container = null;

function ensure() {
  if (!container) {
    container = document.createElement('div');
    container.id = 'overlay-root';
    document.body.appendChild(container);
  }
  return container;
}

// renderFn receives the container and a close callback.
export function openOverlay(renderFn) {
  closeOverlay();
  const el = ensure();
  renderFn(el, () => closeOverlay());
}

export function closeOverlay() {
  if (container) container.innerHTML = '';
  document.dispatchEvent(new CustomEvent('overlay-closed'));
}
