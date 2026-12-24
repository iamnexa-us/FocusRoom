// Tiny DOM helpers.
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/**
 * el('button', { class: 'btn', text: 'Hi', onclick: fn, dataset: { id } }, child1, child2)
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/** Replace <i data-icon="name"> placeholders with inline SVG. */
export function mountIcons(root = document) {
  for (const node of root.querySelectorAll('i[data-icon]')) {
    const span = document.createElement('span');
    span.className = 'icon';
    span.innerHTML = icon(node.dataset.icon);
    node.replaceWith(span);
  }
}

export function setIcon(button, name) {
  const holder = button.querySelector('.icon');
  if (holder) holder.innerHTML = icon(name);
  else button.innerHTML = icon(name);
}

/** True while the user is typing text somewhere (global shortcuts must not fire). Range/checkbox inputs don't count. */
export const isTyping = (target) =>
  !!target &&
  typeof target.closest === 'function' &&
  !!target.closest('input:not([type="range"]):not([type="checkbox"]):not([type="button"]), textarea, select, [contenteditable="true"]');

export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
