// Tasks panel: today's list with add / complete / delete+undo / select / inline edit / drag reorder, plus backlog.
import { $, el, clear } from './dom.js';
import { icon } from './icons.js';
import {
  addTask,
  toggleTask,
  deleteTask,
  restoreTask,
  setActiveTask,
  renameTask,
  reorderTask,
  bringBacklogToToday,
  tasksForDay,
  backlogTasks,
} from '../core/actions.js';
import { toast } from './toast.js';

const MAX_DOTS = 8;

export function createTasksView({ root, store }) {
  const list = $('#taskList', root);
  const backlog = $('#backlog', root);
  const backlogList = $('#backlogList', root);
  const backlogCount = $('#backlogCount', root);
  const backlogToggle = $('#backlogToggle', root);
  const bring = $('#backlogBring', root);
  const count = $('#taskCount', root);
  const empty = $('#taskEmpty', root);
  const form = $('#taskForm', root);
  const input = $('#taskInput', root);
  const estimate = $('#taskEstimate', root);

  for (let n = 1; n <= MAX_DOTS; n++) {
    estimate.append(new Option(`${n}×`, String(n), false, n === 1));
  }

  let editingId = null;
  let backlogExpanded = false;
  let dragId = null;
  let dragDay = null;

  function render(state) {
    const today = tasksForDay(state);
    const backlogItems = backlogTasks(state);
    const doneCount = today.filter((t) => t.done).length;
    count.textContent = today.length ? `${doneCount} of ${today.length}` : '';
    empty.hidden = today.length > 0 || backlogItems.length > 0;
    renderList(list, today, state);
    renderList(backlogList, backlogItems, state);
    backlog.hidden = backlogItems.length === 0;
    backlogCount.textContent = String(backlogItems.length);
    backlog.classList.toggle('is-open', backlogExpanded);
    backlogList.hidden = !backlogExpanded;
    bring.hidden = !backlogExpanded;
    backlogToggle.setAttribute('aria-expanded', String(backlogExpanded));
  }

  function renderList(ul, items, state) {
    // Keep the editor alive while its task is being edited in this list.
    if (editingId && items.some((x) => x.id === editingId) && ul.querySelector('.task-edit')) return;
    clear(ul);
    for (const t of items) ul.append(row(t, state, items));
  }

  function titleNode(t, { editing = false } = {}) {
    const span = el('span', {
      class: 'task-title',
      text: t.title,
      title: 'Double-click to edit',
      tabindex: '0',
      role: 'radio',
      'aria-checked': String(store.get().activeTaskId === t.id),
      ondblclick: (e) => {
        e.stopPropagation();
        startEdit(e.currentTarget);
      },
      onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          if (!t.done) setActiveTask(store, t.id);
        } else if (e.key === 'F2') {
          e.preventDefault();
          startEdit(e.currentTarget);
        }
      },
    });
    return span;
  }

  function row(t, state, items) {
    const active = state.activeTaskId === t.id;
    const li = el(
      'li',
      {
        class: `task${t.done ? ' is-done' : ''}${active ? ' is-active' : ''}`,
        dataset: { id: t.id },
        draggable: true,
      },
      el('span', { class: 'task-grip icon', html: icon('grip') }),
      el(
        'button',
        {
          class: 'task-check',
          type: 'button',
          'aria-label': t.done ? 'Mark as not done' : 'Mark as done',
          onclick: (e) => {
            e.stopPropagation();
            const wasDone = t.done;
            toggleTask(store, t.id);
            if (!wasDone) toast('Task completed', { iconName: 'check', duration: 1600 });
          },
        },
        el('span', { class: 'icon', html: icon('check') }),
      ),
      titleNode(t),
      t.estimate <= MAX_DOTS
        ? el(
            'span',
            { class: 'task-est', title: `${t.spent} of ${t.estimate} sessions` },
            Array.from({ length: t.estimate }, (_, i) => el('i', { class: `est-dot${i < t.spent ? ' is-filled' : ''}` })),
          )
        : el('span', { class: 'task-est-text', text: `${t.spent}/${t.estimate}` }),
      el(
        'button',
        {
          class: 'task-del icon-btn sm',
          type: 'button',
          'aria-label': 'Delete task',
          onclick: (e) => {
            e.stopPropagation();
            const wasActive = store.get().activeTaskId === t.id;
            const removed = deleteTask(store, t.id);
            if (removed) {
              toast('Task deleted', {
                iconName: 'trash',
                action: {
                  label: 'Undo',
                  onClick: () => {
                    restoreTask(store, removed);
                    if (wasActive) setActiveTask(store, removed.id);
                  },
                },
              });
            }
          },
        },
        el('span', { class: 'icon', html: icon('x') }),
      ),
    );

    li.addEventListener('click', (e) => {
      if (editingId || e.target.closest('button')) return;
      if (!t.done) setActiveTask(store, t.id);
    });

    li.addEventListener('dragstart', (e) => {
      dragId = t.id;
      dragDay = t.day;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', t.id);
      li.classList.add('is-dragging');
    });
    li.addEventListener('dragend', () => {
      dragId = null;
      dragDay = null;
      li.classList.remove('is-dragging');
      for (const n of li.parentElement?.querySelectorAll('.is-over-before, .is-over-after') ?? []) {
        n.classList.remove('is-over-before', 'is-over-after');
      }
    });
    li.addEventListener('dragover', (e) => {
      if (!dragId || dragDay !== t.day || t.done) return;
      e.preventDefault();
      const after = e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
      li.classList.toggle('is-over-before', !after);
      li.classList.toggle('is-over-after', after);
    });
    li.addEventListener('dragleave', () => li.classList.remove('is-over-before', 'is-over-after'));
    li.addEventListener('drop', (e) => {
      if (!dragId || dragDay !== t.day) return;
      e.preventDefault();
      const from = e.dataTransfer.getData('text/plain') || dragId;
      const after = e.clientY > li.getBoundingClientRect().top + li.offsetHeight / 2;
      const ids = items.map((x) => x.id);
      const to = ids[ids.indexOf(t.id) + (after ? 1 : 0)] ?? null;
      reorderTask(store, { day: t.day, from, to });
    });

    return li;
  }

  function startEdit(titleEl) {
    const li = titleEl.closest('li');
    const id = li?.dataset.id;
    const task = store.get().tasks.find((t) => t.id === id);
    if (!task) return;
    editingId = id;
    const editor = el('input', { class: 'task-edit', type: 'text', value: task.title, maxlength: 200, 'aria-label': 'Edit task' });
    titleEl.replaceWith(editor);
    editor.focus();
    editor.select();
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      const title = save ? editor.value.trim() : task.title;
      // Commit in place: the list must not be rebuilt under the pointer (it would swallow the next click).
      const changed = save && !!title && title !== task.title;
      if (changed) renameTask(store, id, title);
      const fresh = titleNode(store.get().tasks.find((x) => x.id === id) ?? task);
      editor.replaceWith(fresh);
      editingId = null;
      fresh.focus();
    };
    editor.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    editor.addEventListener('blur', () => finish(true));
    editor.addEventListener('click', (e) => e.stopPropagation());
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = addTask(store, { title: input.value, estimate: Number(estimate.value) });
    if (t) {
      input.value = '';
      input.focus();
      toast('Task added', { iconName: 'plus', duration: 1400 });
    }
  });
  input.addEventListener('keydown', (e) => e.stopPropagation());

  backlogToggle.addEventListener('click', () => {
    backlogExpanded = !backlogExpanded;
    backlog.classList.toggle('is-open', backlogExpanded);
    backlogList.hidden = !backlogExpanded;
    bring.hidden = !backlogExpanded;
    backlogToggle.setAttribute('aria-expanded', String(backlogExpanded));
  });
  bring.addEventListener('click', () => {
    bringBacklogToToday(store);
    backlogExpanded = false;
    toast('Backlog moved to today', { iconName: 'calendar' });
  });

  store.on('tasks', render);

  return {
    render,
    focusInput: () => input.focus(),
  };
}
