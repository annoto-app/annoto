import { useCallback, useMemo, useRef, useState } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { datePropsOn } from '../../lib/date/calendar';
import { dateLabel } from '../../lib/date/day';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { runToastAction, showToast, undoKeyHint } from '../toast/toastStore';

/** One reschedule: the date properties of an object that go from one day to another. */
interface Move { objectId: string; defIds: string[]; from: string; to: string }

/** An object's pending property values, shown before the write lands; `token` tells moves of the same object apart. */
interface Pending { token: number; values: Record<string, string> }

/**
 * Drag-to-reschedule with an optimistic update: the item shows on its new day at once, the date
 * properties are written in the background, and a toast offers Undo (or says the write failed,
 * in which case the item goes back to what is stored).
 */
export function useReschedule(objects: AnnotoObject[], today: string) {
  const store = useWorkspaceStoreApi();
  const [pending, setPending] = useState<ReadonlyMap<string, Pending>>(new Map());
  // The toast of the last move: ⌘Z runs its Undo while it is on screen.
  const lastToast = useRef<string | null>(null);
  const token = useRef(0);

  /** Write `value` into the move's properties; false when the store reports an error. */
  const write = useCallback(async (m: Move, value: string): Promise<boolean> => {
    const mine = ++token.current;
    const values = Object.fromEntries(m.defIds.map((id) => [id, value]));
    setPending((p) => new Map(p).set(m.objectId, { token: mine, values }));
    let ok = true;
    for (const defId of m.defIds) {
      await store.getState().setPropertyValue(m.objectId, defId, value);
      if (store.getState().error) { ok = false; break; }
    }
    // A later move of the same object owns the pending entry now: leave it.
    setPending((p) => {
      if (p.get(m.objectId)?.token !== mine) return p;
      const next = new Map(p);
      next.delete(m.objectId);
      return next;
    });
    return ok;
  }, [store]);

  const fail = useCallback(() => {
    lastToast.current = showToast({ key: 'calendar', tone: 'error', text: "Couldn't move it. Try again." });
  }, []);

  const move = useCallback(async (o: AnnotoObject, type: ObjectType, from: string, to: string) => {
    const defIds = datePropsOn(o, type, from);
    if (from === to || defIds.length === 0) return;
    const m: Move = { objectId: o.id, defIds, from, to };
    if (!(await write(m, to))) return fail();
    const putBack = async () => { if (!(await write(m, m.from))) fail(); };
    lastToast.current = showToast({
      key: 'calendar',
      tone: 'done',
      text: `Moved to ${dateLabel(to, today)}`,
      action: { label: 'Undo', hint: undoKeyHint(), run: () => void putBack() },
    });
  }, [write, fail, today]);

  /** Undoes the last move if its toast still shows; says whether it did. */
  const undo = useCallback(() => (lastToast.current ? runToastAction(lastToast.current) : false), []);

  // The objects as they will be once the pending writes land.
  const shown = useMemo(
    () => (pending.size === 0 ? objects : objects.map((o) => {
      const p = pending.get(o.id);
      return p ? { ...o, properties: { ...(o.properties ?? {}), ...p.values } } : o;
    })),
    [objects, pending],
  );

  return { shown, move, undo };
}
