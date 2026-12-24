// Transient messages, bottom-center, optional action (e.g. Undo).
import { el, $ } from './dom.js';
import { icon } from './icons.js';

export function toast(message, { iconName = 'check', duration = 3200, action = null } = {}) {
  const root = $('#toastRoot');
  if (!root) return () => {};
  const node = el(
    'div',
    { class: 'toast' },
    el('span', { class: 'icon', html: icon(iconName) }),
    el('span', { class: 'toast-text', text: message }),
    action && el('button', { class: 'toast-action', type: 'button', text: action.label }),
  );
  const dismiss = () => {
    node.classList.remove('is-in');
    setTimeout(() => node.remove(), 320);
  };
  if (action) node.querySelector('.toast-action').addEventListener('click', (e) => {
    e.stopPropagation();
    action.onClick();
    dismiss();
  });
  root.append(node);
  requestAnimationFrame(() => node.classList.add('is-in'));
  const timer = setTimeout(dismiss, duration);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    dismiss();
  });
  return dismiss;
}
