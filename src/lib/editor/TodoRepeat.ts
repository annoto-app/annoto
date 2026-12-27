import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { todayIso } from '../date/day';
import { asTaskState, type TaskState } from '../tasks/types';
import type { ProseMirrorJSON } from '../../types/domain';
import {
  isUntouchedSuccessor, pillRule, todoPill, todoSuccessor, withRuleAttrs, withoutRuleAttrs,
} from './repeatTodo';

const key = new PluginKey('todoRepeat');

/** Position of the to-do's own date pill (not a nested to-do's), or null. */
export function pillPos(item: PMNode, itemPos: number): number | null {
  let found: number | null = null;
  item.descendants((node, pos) => {
    if (found !== null || node.type.name === 'taskItem') return false;
    if (node.type.name === 'dueDate' && typeof node.attrs.date === 'string' && node.attrs.date) {
      found = itemPos + 1 + pos;
      return false;
    }
    return true;
  });
  return found;
}

/** Done: the next occurrence goes in right after, and the rule moves to it. */
function spawn(tr: Transaction, item: PMNode, pos: number, ids: Set<string>): void {
  const next = todoSuccessor(item.toJSON() as ProseMirrorJSON, todayIso());
  const at = pillPos(item, pos);
  if (!next || at === null || ids.has(String(next.attrs?.id))) return;
  tr.setNodeMarkup(at, undefined, withoutRuleAttrs(item.nodeAt(at - pos - 1)?.attrs));
  tr.insert(pos + item.nodeSize, tr.doc.type.schema.nodeFromJSON(next));
}

/** Back from done: an untouched next occurrence goes away and its rule comes back. */
function pullBack(tr: Transaction, item: PMNode, pos: number): void {
  const afterPos = pos + item.nodeSize;
  const after = tr.doc.nodeAt(afterPos);
  const at = pillPos(item, pos);
  const json = after?.toJSON() as ProseMirrorJSON | undefined;
  const rule = json ? pillRule(todoPill(json)?.attrs) : null;
  if (!after || !rule || at === null || !isUntouchedSuccessor(item.toJSON() as ProseMirrorJSON, json, todayIso())) return;
  tr.delete(afterPos, afterPos + after.nodeSize);
  tr.setNodeMarkup(at, undefined, withRuleAttrs(item.nodeAt(at - pos - 1)?.attrs, rule));
}

function states(doc: PMNode): Map<string, TaskState> {
  const out = new Map<string, TaskState>();
  doc.descendants((node) => {
    if (node.type.name === 'taskItem' && node.attrs.id) out.set(node.attrs.id as string, asTaskState(node.attrs.state, node.attrs.checked));
  });
  return out;
}

/**
 * Repeating to-dos in the editor: a to-do ticked done gets its next occurrence, and ticking it back takes an
 * untouched one away (lib/editor/repeatTodo has the rules). Appended to the tick's transaction, so one undo
 * takes back both. It reacts to a state change only, so a doc loaded already done is left as it is.
 */
export const TodoRepeat = Extension.create({
  name: 'todoRepeat',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some((t) => t.docChanged)) return null;
          const before = states(oldState.doc);
          const ids = new Set(states(newState.doc).keys());
          const changes: { pos: number; toDone: boolean }[] = [];
          newState.doc.descendants((node, pos) => {
            if (node.type.name !== 'taskItem') return true;
            const prev = before.get(node.attrs.id as string);
            const now = asTaskState(node.attrs.state, node.attrs.checked);
            if (prev !== undefined && prev !== now && (now === 'done' || prev === 'done')) changes.push({ pos, toDone: now === 'done' });
            return true;
          });
          if (changes.length === 0) return null;
          const tr = newState.tr;
          // Last first, so the positions of the earlier ones still hold.
          for (const change of changes.reverse()) {
            // A nested one handled first may have grown its parent: read the parent as it is now.
            const pos = tr.mapping.map(change.pos);
            const item = tr.doc.nodeAt(pos);
            if (!item) continue;
            if (change.toDone) spawn(tr, item, pos, ids);
            else pullBack(tr, item, pos);
          }
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
