import { describe, it, expect } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { findMeetingType, findPersonType } from '../calendar/meetingNotes';
import { findProjectType, workPersonalDef } from '../home/projects';
import { addStarterTypes, markOnboarded, shouldOnboard } from './onboarding';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, v); } };
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  return ws;
}

describe('shouldOnboard', () => {
  it('shows the wizard on a desktop with an empty workspace, once', () => {
    const storage = memoryStorage();
    expect(shouldOnboard({ desktop: true, objectCount: 0, storage })).toBe(true);
    markOnboarded(storage);
    expect(shouldOnboard({ desktop: true, objectCount: 0, storage })).toBe(false);
  });

  it('skips a workspace that already holds notes', () => {
    expect(shouldOnboard({ desktop: true, objectCount: 3, storage: memoryStorage() })).toBe(false);
  });

  it('skips the web build, which always opens an existing vault', () => {
    expect(shouldOnboard({ desktop: false, objectCount: 0, storage: memoryStorage() })).toBe(false);
  });

  it('skips when nothing can remember it was shown, rather than showing it at every start', () => {
    expect(shouldOnboard({ desktop: true, objectCount: 0, storage: null })).toBe(false);
  });
});

describe('addStarterTypes', () => {
  it('creates only the chosen types, Project grouped by Work and Personal on the Home', async () => {
    const ws = await setup();
    await addStarterTypes(ws, ['project', 'person']);
    const types = ws.getState().objectTypes;
    const project = findProjectType(types);
    expect(project).not.toBeNull();
    expect(workPersonalDef(project!)).not.toBeNull();
    expect(findPersonType(types)).not.toBeNull();
    expect(findMeetingType(types)).toBeNull();
    expect(types.some((t) => t.name === 'Book')).toBe(false);
  });

  it('creates the Meeting type the calendar uses for meeting notes', async () => {
    const ws = await setup();
    await addStarterTypes(ws, ['meeting']);
    const meeting = findMeetingType(ws.getState().objectTypes);
    expect(meeting?.properties.map((p) => p.kind)).toEqual(['date', 'object']);
  });

  it('never makes a second type of a name that exists', async () => {
    const ws = await setup();
    await ws.getState().createType({ name: 'book' });
    await addStarterTypes(ws, ['book']);
    expect(ws.getState().objectTypes.filter((t) => t.name.toLowerCase() === 'book')).toHaveLength(1);
  });
});
