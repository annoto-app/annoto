import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { dueTone, formatDueLabel } from '../tasks/format';
import { describeRule } from '../tasks/repeat';
import { isoDayOf } from '../date/day';
import { isDuration } from '../tasks/time';
import { dsIconElement } from '../icons/dsIconDom';
import { pillDuration, pillRule, pillTime } from './repeatTodo';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REPEAT_ICON_PX = 11;

/** Label and tone come from the date against today, so a pill written as "Today" reads right tomorrow.
 *  A repeating pill wears the repeat glyph and says its rule on hover and to a screen reader. */
function paint(dom: HTMLElement, node: PMNode): void {
  const { date, label } = node.attrs;
  const rule = pillRule(node.attrs);
  dom.replaceChildren();
  dom.removeAttribute('title');
  if (typeof date !== 'string' || !DAY.test(date)) {
    dom.className = 'due-pill';
    dom.textContent = String(label || date || '');
    return;
  }
  const today = isoDayOf(new Date());
  const text = formatDueLabel(date, today, pillTime(node.attrs), pillDuration(node.attrs));
  dom.className = `due-pill due-pill--${dueTone(date, today)}${rule ? ' due-pill--repeat' : ''}`;
  if (rule) {
    const words = describeRule(rule);
    dom.append(dsIconElement('Repeat', REPEAT_ICON_PX, words));
    dom.dataset.tooltip = `${words}. Click it, or type ! in this to-do, to change it.`;
  }
  dom.append(text);
}

/** Inline atom: a scheduled date on a todo ("Jun 16" pill), optionally repeating (see lib/editor/repeatTodo). */
export const DueDate = Node.create({
  name: 'dueDate',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      date: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-date'),
        renderHTML: (a) => ({ 'data-date': a.date as string }),
      },
      label: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-label'),
        renderHTML: (a) => ({ 'data-label': a.label as string }),
      },
      // The repeat rule (RRULE subset, lib/tasks/repeat), or null. `label` holds a copy for older versions.
      repeat: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-repeat'),
        renderHTML: (a) => (a.repeat ? { 'data-repeat': a.repeat as string } : {}),
      },
      // The time of day, 'HH:MM' (lib/tasks/time), or null. `label` holds a copy for older versions.
      time: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-time'),
        renderHTML: (a) => (a.time ? { 'data-time': a.time as string } : {}),
      },
      // How long it lasts from its time, in minutes (lib/tasks/time), or null. `label` holds a copy for older versions.
      duration: {
        default: null,
        parseHTML: (el) => {
          const minutes = Number(el.getAttribute('data-duration'));
          return isDuration(minutes) ? minutes : null;
        },
        renderHTML: (a) => (a.duration ? { 'data-duration': String(a.duration) } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-due-date]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-due-date': '', class: 'due-pill' }),
      // No `@` prefix: `@` now opens the object-link menu, so the glyph would
      // read as a link. The pill's own shape/colour already marks it as a date.
      // A repeating or timed pill's label is its stored copy: show the date (and time) instead.
      pillRule(node.attrs) || pillTime(node.attrs)
        ? [node.attrs.date, pillTime(node.attrs)].filter(Boolean).join(' ')
        : String(node.attrs.label || node.attrs.date),
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('span');
      dom.setAttribute('data-due-date', '');
      dom.setAttribute('data-date', String(node.attrs.date ?? ''));
      paint(dom, node);
      return {
        dom,
        update: (next) => {
          if (next.type.name !== 'dueDate') return false;
          dom.setAttribute('data-date', String(next.attrs.date ?? ''));
          paint(dom, next);
          return true;
        },
      };
    };
  },
});
