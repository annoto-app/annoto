// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ProseMirrorJSON } from '../../types/domain';
import { mergeDoc } from './mergeDoc';

const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });
const h = (text: string): ProseMirrorJSON => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [{ type: 'text', text }],
});
const p = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const task = (id: string, text: string, checked: boolean): ProseMirrorJSON => ({
  type: 'taskItem',
  attrs: { id, checked, state: checked ? 'done' : 'todo' },
  content: [p(text)],
});
const taskList = (...items: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'taskList', content: items });

function taskIds(node: ProseMirrorJSON): string[] {
  const own = node.type === 'taskItem' ? [String(node.attrs?.id)] : [];
  return [...own, ...(node.content ?? []).flatMap(taskIds)];
}

const table = (...rows: string[][]): ProseMirrorJSON => ({
  type: 'table',
  content: rows.map((cells, r) => ({ type: 'tableRow', content: cells.map((t) => ({ type: r ? 'tableCell' : 'tableHeader', content: [p(t)] })) })),
});

describe('mergeDoc', () => {
  it('keeps a table whole while the other device edits around it', () => {
    const base = doc(h('Team'), table(['Name', 'Role'], ['Ada', 'Lead']));
    const local = doc(h('Team'), table(['Name', 'Role'], ['Ada', 'Lead'], ['Grace', 'Engineer']));
    const remote = doc(h('Team'), table(['Name', 'Role'], ['Ada', 'Lead']), p('phone'));
    expect(mergeDoc(base, local, remote)).toEqual({ doc: doc(h('Team'), table(['Name', 'Role'], ['Ada', 'Lead'], ['Grace', 'Engineer']), p('phone')), conflict: false });
  });

  it('keeps the local table as a copy when both devices changed it', () => {
    const base = doc(table(['Name'], ['Ada']));
    const r = mergeDoc(base, doc(table(['Name'], ['Ada L.'])), doc(table(['Name'], ['Ada Lovelace'])));
    expect(r.conflict).toBe(true);
  });

  it("keeps both sides' additions to a daily", () => {
    const r = mergeDoc(doc(h('Notes')), doc(h('Notes'), p('mac')), doc(h('Notes'), p('phone')));
    expect(r).toEqual({ doc: doc(h('Notes'), p('mac'), p('phone')), conflict: false });
  });

  it('no base: the shared template appears once', () => {
    const r = mergeDoc(null, doc(h('Notes'), p('mac')), doc(h('Notes'), p('phone')));
    expect(r).toEqual({ doc: doc(h('Notes'), p('mac'), p('phone')), conflict: false });
  });

  it('merges different items of one task list', () => {
    const base = doc(taskList(task('t1', 'a', false), task('t2', 'b', false)));
    const local = doc(taskList(task('t1', 'a', true), task('t2', 'b', false)));
    const remote = doc(taskList(task('t1', 'a', false), task('t2', 'b', false), task('t3', 'c', false)));
    const r = mergeDoc(base, local, remote);
    expect(r.conflict).toBe(false);
    expect(r.doc).toEqual(doc(taskList(task('t1', 'a', true), task('t2', 'b', false), task('t3', 'c', false))));
  });

  it('overlapping edits keep remote and flag a conflict', () => {
    const remote = doc(p('x2'));
    const r = mergeDoc(doc(p('x')), doc(p('x1')), remote);
    expect(r.conflict).toBe(true);
    expect(r.doc).toEqual(remote);
  });

  it("two sides' todos never share an id", () => {
    const base = doc(taskList(task('t1', 'a', false)));
    const local = doc(taskList(task('t1', 'a', false), task('dup', 'mac', false)));
    const remote = doc(taskList(task('t1', 'a', false), task('dup', 'phone', false)));
    const r = mergeDoc(base, local, remote);
    const ids = taskIds(r.doc);
    expect(r.conflict).toBe(false);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });

  it('an output the schema rejects becomes a conflict', () => {
    const remote = doc(h('Notes'));
    const r = mergeDoc(doc(h('Notes')), doc(h('Notes'), { type: 'paragraph', content: [h('Not here')] }), remote);
    expect(r).toEqual({ doc: remote, conflict: true });
  });

  it("merges a newer Annoto's block like any other, keeping it as it is", () => {
    const future = { type: 'futureChart', attrs: { series: [1, 2] }, content: [p('Q1')] };
    const r = mergeDoc(doc(p('a'), future), doc(p('a2'), future), doc(p('a'), future, p('phone')));
    expect(r).toEqual({ doc: doc(p('a2'), future, p('phone')), conflict: false });
  });

  describe('adjacent edits', () => {
    it('keeps a local edit and a remote append after it', () => {
      const r = mergeDoc(doc(p('a')), doc(p('a2')), doc(p('a'), p('phone')));
      expect(r).toEqual({ doc: doc(p('a2'), p('phone')), conflict: false });
    });

    it('merges a checked todo with an appended todo', () => {
      const base = doc(taskList(task('t1', 'a', false), task('t2', 'b', false)));
      const local = doc(taskList(task('t1', 'a', false), task('t2', 'b', true)));
      const remote = doc(taskList(task('t1', 'a', false), task('t2', 'b', false), task('t3', 'c', false)));
      const r = mergeDoc(base, local, remote);
      expect(r).toEqual({
        doc: doc(taskList(task('t1', 'a', false), task('t2', 'b', true), task('t3', 'c', false))),
        conflict: false,
      });
    });

    it('merges edits to neighbouring blocks', () => {
      const r = mergeDoc(doc(p('a'), p('b')), doc(p('a2'), p('b')), doc(p('a'), p('b2')));
      expect(r).toEqual({ doc: doc(p('a2'), p('b2')), conflict: false });
    });

    it('still conflicts when both sides edit the same block differently', () => {
      const remote = doc(p('a'), p('b2'));
      const r = mergeDoc(doc(p('a'), p('b')), doc(p('a'), p('b1')), remote);
      expect(r).toEqual({ doc: remote, conflict: true });
    });
  });

  describe('list attributes', () => {
    const ol = (start: number, ...items: string[]): ProseMirrorJSON => ({
      type: 'orderedList',
      attrs: { start },
      content: items.map((t) => ({ type: 'listItem', content: [p(t)] })),
    });

    it("keeps remote's change to a list start", () => {
      const r = mergeDoc(doc(p('x'), ol(1, 'A')), doc(p('x2'), ol(1, 'A')), doc(p('x'), ol(5, 'A')));
      expect(r).toEqual({ doc: doc(p('x2'), ol(5, 'A')), conflict: false });
    });

    it('keeps the start of an untouched list with identical items', () => {
      const base = doc(ol(1, 'A'), p('m'), ol(7, 'A'));
      const r = mergeDoc(base, doc(ol(1, 'A'), p('m2'), ol(7, 'A')), base);
      expect(r).toEqual({ doc: doc(ol(1, 'A'), p('m2'), ol(7, 'A')), conflict: false });
    });
  });
});
