import type { ProseMirrorJSON } from '../../../types/domain';
import { asTaskState, type TaskState } from '../../tasks/types';

/** Icon keys a block's tile can show (mapped to Lucide in the UI). */
export const BLOCK_ICONS = ['list', 'scale', 'link', 'drop', 'target', 'flag', 'star', 'book', 'zap', 'heart', 'coffee', 'globe'] as const;
export type BlockIconKey = (typeof BLOCK_ICONS)[number];

/** A block's tile colour — the object-type palette, so both themes just work. */
export const BLOCK_COLORS = ['slate', 'blue', 'indigo', 'violet', 'magenta', 'red', 'orange', 'amber', 'green', 'teal'] as const;
export type BlockColor = (typeof BLOCK_COLORS)[number];

export const asBlockIcon = (v: unknown, fallback: BlockIconKey): BlockIconKey =>
  (BLOCK_ICONS as readonly string[]).includes(v as string) ? (v as BlockIconKey) : fallback;
export const asBlockColor = (v: unknown, fallback: BlockColor): BlockColor =>
  (BLOCK_COLORS as readonly string[]).includes(v as string) ? (v as BlockColor) : fallback;

// ── Checklist ─────────────────────────────────────────────────────────────────

/** Done / total over the checklist's todos (nested ones included). */
export function checklistProgress(node: ProseMirrorJSON): { done: number; total: number } {
  let done = 0;
  let total = 0;
  const walk = (n: ProseMirrorJSON) => {
    if (n.type === 'taskItem') {
      total += 1;
      if (asTaskState(n.attrs?.state, n.attrs?.checked) === 'done') done += 1;
    }
    (n.content ?? []).forEach(walk);
  };
  walk(node);
  return { done, total };
}

// ── Decision ──────────────────────────────────────────────────────────────────

export interface DecisionOption { id: string; title: string; pros: string[]; cons: string[] }

export function parseOptions(raw: unknown): DecisionOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object')
    .map((o, i) => ({
      id: typeof o.id === 'string' && o.id ? o.id : `opt-${i}`,
      title: typeof o.title === 'string' ? o.title : '',
      pros: Array.isArray(o.pros) ? o.pros.filter((x): x is string => typeof x === 'string') : [],
      cons: Array.isArray(o.cons) ? o.cons.filter((x): x is string => typeof x === 'string') : [],
    }));
}

export const updateOption = (opts: DecisionOption[], id: string, patch: Partial<DecisionOption>): DecisionOption[] =>
  opts.map((o) => (o.id === id ? { ...o, ...patch } : o));

export const removeOption = (opts: DecisionOption[], id: string): DecisionOption[] => opts.filter((o) => o.id !== id);

/** Replace line `i` of a pros/cons list; `null` removes it. */
export function editLine(lines: string[], i: number, text: string | null): string[] {
  if (text === null) return lines.filter((_, j) => j !== i);
  return lines.map((l, j) => (j === i ? text : l));
}

export const insertLine = (lines: string[], after: number): string[] => [...lines.slice(0, after + 1), '', ...lines.slice(after + 1)];

// ── Tracker ───────────────────────────────────────────────────────────────────

export const TRACKER_MAX_GOAL = 24;
export const clampGoal = (g: number): number => Math.min(TRACKER_MAX_GOAL, Math.max(1, Math.round(g) || 1));

/** Tapping pip `i` fills up to it; tapping the last filled pip steps back one. */
export const pipValue = (value: number, i: number): number => (i + 1 === value ? i : i + 1);

// ── Link preview ──────────────────────────────────────────────────────────────

/** 'example.com/x' → 'https://example.com/x'; anything unparsable → null. */
export function normalizeUrl(input: string): string | null {
  const t = input.trim();
  if (!t) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export type { TaskState };
