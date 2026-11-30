import type { PropertyDef } from '../../types/domain';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { newId } from '../db/ids';
import { ensureMeetingType } from '../calendar/meetingNotes';

/** Set once the first-launch wizard has been seen (finished or skipped) on this computer. */
export const ONBOARDED_KEY = 'annoto.onboarded';

type FlagStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The wizard opens on a desktop's first launch: an empty workspace, never seen before. The web build always opens
 *  an existing vault; without storage it could not remember, so it would show at every start: it is skipped. */
export function shouldOnboard(input: { desktop: boolean; objectCount: number; storage: FlagStorage | null }): boolean {
  if (!input.desktop || input.objectCount > 0 || !input.storage) return false;
  return input.storage.getItem(ONBOARDED_KEY) !== '1';
}

/** The webview's localStorage, or null where it is blocked. */
export function browserStorage(): FlagStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function markOnboarded(storage: FlagStorage | null): void {
  try {
    storage?.setItem(ONBOARDED_KEY, '1');
  } catch (e) {
    // ponytail: a full or blocked storage only means the wizard may show again on an empty workspace.
    console.warn('Could not remember the onboarding was seen:', e);
  }
}

export type StarterId = 'project' | 'person' | 'meeting' | 'book';

export interface Starter {
  id: StarterId;
  /** The chip's label: what the person keeps track of. */
  label: string;
  /** The type's name, as the rest of the app finds it (findProjectType, findPersonType, findMeetingType). */
  name: string;
  hint: string;
  icon: string;
  color: string;
}

export const STARTERS: readonly Starter[] = [
  { id: 'project', label: 'Projects', name: 'Project', hint: 'Status, area, due date', icon: 'box', color: 'orange' },
  { id: 'person', label: 'People', name: 'Person', hint: 'Role, email', icon: 'user', color: 'violet' },
  { id: 'meeting', label: 'Meetings', name: 'Meeting', hint: 'Date, people', icon: 'calendar', color: 'teal' },
  { id: 'book', label: 'Books', name: 'Book', hint: 'Author, rating', icon: 'book', color: 'amber' },
];

const prop = (name: string, kind: PropertyDef['kind'], choices?: string[]): PropertyDef => ({ id: newId(), name, kind, ...(choices ? { choices } : {}) });

/** Properties per starter; Meeting's come from ensureMeetingType, the shape the calendar's meeting notes expect. */
const PROPERTIES: Record<Exclude<StarterId, 'meeting'>, () => PropertyDef[]> = {
  // Area's Work/Personal choices group the Home's projects (lib/home/projects workPersonalDef).
  project: () => [prop('Status', 'label', ['Todo', 'Doing', 'Done']), prop('Area', 'label', ['Work', 'Personal']), prop('Due', 'date')],
  person: () => [prop('Role', 'text'), prop('Email', 'text')],
  book: () => [prop('Author', 'text'), prop('Rating', 'number')],
};

/** Creates the chosen starter types; a type of the same name (any case) is left as it is. */
export async function addStarterTypes(ws: WorkspaceStore, ids: StarterId[]): Promise<void> {
  for (const starter of STARTERS.filter((s) => ids.includes(s.id))) {
    const exists = ws.getState().objectTypes.some((t) => t.name.toLowerCase() === starter.name.toLowerCase());
    if (exists) continue;
    if (starter.id === 'meeting') {
      await ensureMeetingType(ws);
      continue;
    }
    const id = await ws.getState().createType({ name: starter.name, icon: starter.icon, color: starter.color });
    await ws.getState().updateType(id, { properties: PROPERTIES[starter.id]() });
  }
}
