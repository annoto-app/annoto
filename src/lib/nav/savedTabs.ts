import type { OpenTabs } from '../../stores/useLayoutStore';
import { SETTINGS_SECTIONS, type ViewTarget } from './target';

/*
 * The open tabs, kept on this device (localStorage) so a restart finds them. Only where each one is, by id: never a
 * title or a text. What comes back is not trusted: an unknown shape, or an object deleted since, is left out.
 */
const KEY = 'annoto-tabs';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLAIN = ['home', 'calendar', 'tasks', 'inbox', 'trash'] as const;

const text = (v: unknown): v is string => typeof v === 'string' && v !== '';
const day = (v: unknown): v is string => typeof v === 'string' && DAY.test(v);

function readTarget(v: unknown): ViewTarget | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as Record<string, unknown>;
  const plain = PLAIN.find((k) => k === t.kind);
  if (plain) return { kind: plain };
  if (t.kind === 'object' && text(t.objectId)) return { kind: 'object', objectId: t.objectId };
  if (t.kind === 'day' && day(t.date)) return { kind: 'day', date: t.date };
  if (t.kind === 'week' && day(t.start)) return { kind: 'week', start: t.start };
  if (t.kind === 'tag' && text(t.tagId)) return { kind: 'tag', tagId: t.tagId };
  if (t.kind === 'type' && text(t.typeId)) return { kind: 'type', typeId: t.typeId };
  if (t.kind === 'collection' && text(t.collectionId)) return { kind: 'collection', collectionId: t.collectionId };
  if (t.kind === 'settings') return { kind: 'settings', section: SETTINGS_SECTIONS.find((s) => s === t.section) };
  return null;
}

/** Keeps the tabs, and the day they were last used. */
export function saveTabs({ targets, active }: OpenTabs, today: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ day: today, active, targets }));
  } catch {
    /* storage refused: the next start opens on the Home alone */
  }
}

function read(): { day: unknown; active: unknown; targets: unknown[] } | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!saved || typeof saved !== 'object') return null;
    const { day: on, active, targets } = saved as Record<string, unknown>;
    return Array.isArray(targets) ? { day: on, active, targets } : null;
  } catch {
    return null;
  }
}

/**
 * The tabs a start opens with: the ones left open, whose objects still exist. The first start of a day is in front
 * on the Home, the day's own page, with the tabs beside it; later the same day, the tab you were on is.
 */
export function savedTabs(today: string, isThere: (target: ViewTarget) => boolean): OpenTabs {
  const home: ViewTarget = { kind: 'home' };
  const saved = read();
  if (!saved) return { targets: [home], active: 0 };
  const kept = saved.targets.map(readTarget).map((target, was) => ({ target, was }))
    .filter((t): t is { target: ViewTarget; was: number } => t.target !== null && isThere(t.target));
  const targets = kept.map((t) => t.target);
  const front = kept.findIndex((t) => t.was === saved.active);
  if (saved.day === today && front !== -1) return { targets, active: front };
  const at = targets.findIndex((t) => t.kind === 'home');
  return at === -1 ? { targets: [home, ...targets], active: 0 } : { targets, active: at };
}
