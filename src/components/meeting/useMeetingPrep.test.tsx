import { describe, it, expect } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { createCalendarStore } from '../../stores/useCalendarStore';
import { CalendarProvider } from '../../stores/CalendarContext';
import { addDays, todayIso } from '../../lib/date/day';
import { seedPrep } from '../../lib/calendar/prepFixtures';
import { useNotePrep } from './useMeetingPrep';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const seeded = await seedPrep(ws);
  const offline = async (): Promise<never> => { throw new Error('offline'); };
  const calendar = createCalendarStore(repos.calendar, { list: async () => [], probe: offline, add: offline, update: offline, remove: offline, fetch: offline }, { now: () => new Date() });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <CalendarProvider store={calendar}><WorkspaceProvider store={ws}>{children}</WorkspaceProvider></CalendarProvider>
  );
  return { ws, wrapper, ...seeded };
}

describe('useNotePrep', () => {
  it("a Meeting note still to come gets the prep of the people in its People field", async () => {
    const { ws, wrapper, meeting, ada, weekly } = await setup();
    const dateId = meeting.properties.find((p) => p.kind === 'date')!.id;
    const peopleId = meeting.properties.find((p) => p.kind === 'object')!.id;
    const id = await ws.getState().createObjectTitled('1:1 with Ada', meeting.id);
    await ws.getState().setPropertyValue(id, dateId, addDays(todayIso(), 1));
    await ws.getState().setPropertyValue(id, peopleId, [ada]);
    const note = ws.getState().objects.find((o) => o.id === id)!;
    const { result } = renderHook(() => useNotePrep(note, new Date()), { wrapper });
    await waitFor(() => expect(result.current?.lastTime?.noteId).toBe(weekly));
  });

  it('a Meeting note whose day is over, or another kind of note, has none', async () => {
    const { ws, wrapper, own, roadmap } = await setup();
    const past = ws.getState().objects.find((o) => o.id === own)!;
    const page = ws.getState().objects.find((o) => o.id === roadmap)!;
    const { result } = renderHook(() => [useNotePrep(past, new Date()), useNotePrep(page, new Date())], { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toEqual([null, null]);
  });
});
