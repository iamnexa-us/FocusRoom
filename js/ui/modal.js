// Animated modal + promise-based confirm dialog. The app behind it is made inert (focus trap).
import { el, $, setIcon } from './dom.js';

let openHandle = null;

export function openModal({ title, subtitle = '', content, footer = null, onClose = null, className = '' }) {
  closeModal();

  const closeBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close' });
  setIcon(closeBtn, 'x');

  const card = el(
    'div',
    { class: `modal-card ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el(
      'header',
      { class: 'modal-head' },
      el('div', { class: 'modal-heading' }, el('h2', { class: 'modal-title', text: title }), subtitle && el('p', { class: 'modal-subtitle', text: subtitle })),
      closeBtn,
    ),
    el('div', { class: 'modal-body' }, content),
    footer && el('footer', { class: 'modal-foot' }, footer),
  );
  const backdrop = el('div', { class: 'modal-backdrop' });
  $('#modalRoot').append(backdrop, card);

  const app = $('#app');
  const previouslyFocused = document.activeElement;
  let closed = false;
  let focusTimer = null;
  app.inert = true;

  function onKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(focusTimer);
    document.removeEventListener('keydown', onKey, true);
    card.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    setTimeout(() => {
      card.remove();
      backdrop.remove();
    }, 320);
    app.inert = false;
    if (openHandle?.close === close) openHandle = null;
    if (previouslyFocused && app.contains(previouslyFocused)) previouslyFocused.focus?.();
    onClose?.();
  }

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);

  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    card.classList.add('is-open');
  });
  // Focus the most useful control: an explicit autofocus, then the primary action, then the first field.
  focusTimer = setTimeout(() => {
    const target =
      card.querySelector('[autofocus], .modal-foot .btn.primary, .modal-body input, .modal-body button, .modal-foot .btn') || closeBtn;
    target.focus?.();
  }, 80);

  openHandle = { close, card };
  return openHandle;
}

export function closeModal() {
  openHandle?.close();
}

export function isModalOpen() {
  return !!openHandle;
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const h = openModal({
      title,
      content: el('p', { class: 'modal-text', text: message }),
      footer: el(
        'div',
        { class: 'modal-actions' },
        el('button', { class: 'btn ghost', type: 'button', text: 'Cancel', autofocus: true, onclick: () => {
          h.close();
        } }),
        el('button', { class: `btn ${danger ? 'danger' : 'primary'}`, type: 'button', text: confirmLabel, onclick: () => {
          settled = true;
          h.close();
          resolve(true);
        } }),
      ),
      onClose: () => {
        if (!settled) resolve(false);
      },
    });
  });
}
