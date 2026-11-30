import { Node, mergeAttributes } from '@tiptap/core';
import { dueTone, formatDueLabel } from '../tasks/format';
import { isoDayOf } from '../date/day';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Label and tone come from the date against today, so a pill written as "Today" reads right tomorrow. */
function paint(dom: HTMLElement, date: unknown, label: unknown): void {
  if (typeof date !== 'string' || !DAY.test(date)) {
    dom.className = 'due-pill';
    dom.textContent = String(label || date || '');
    return;
  }
  const today = isoDayOf(new Date());
  dom.className = `due-pill due-pill--${dueTone(date, today)}`;
  dom.textContent = formatDueLabel(date, today);
}

/** Inline atom: a scheduled date on a todo ("Jun 16" pill). */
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
      String(node.attrs.label || node.attrs.date),
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('span');
      dom.setAttribute('data-due-date', '');
      dom.setAttribute('data-date', String(node.attrs.date ?? ''));
      paint(dom, node.attrs.date, node.attrs.label);
      return {
        dom,
        update: (next) => {
          if (next.type.name !== 'dueDate') return false;
          dom.setAttribute('data-date', String(next.attrs.date ?? ''));
          paint(dom, next.attrs.date, next.attrs.label);
          return true;
        },
      };
    };
  },
});
