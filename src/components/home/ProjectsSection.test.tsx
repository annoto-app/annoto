import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { askData, feed, projectData } from '../../lib/home/fixtures';
import type { ProjectRow } from '../../lib/home/projects';
import { ProjectsSection } from './ProjectsSection';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }

async function store(withProjectType = true): Promise<WorkspaceStore> {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjectTypes();
  if (withProjectType) {
    const id = await ws.getState().createType({ name: 'Project' });
    await ws.getState().updateType(id, { properties: [{ id: 'wp', name: 'Type', kind: 'label', choices: ['Work', 'Personal'] }] });
  }
  return ws;
}

const TOP = [
  { key: 'APP-2509', title: 'Order samples', status: 'blocked', due: '2026-09-30', url: 'https://app.clickup.com/t/9' },
  { key: 'APP-2508', title: 'Design review', status: 'in review', due: '2026-09-30', url: null },
];
const ORION = feed('orion-pro', projectData({ openCount: 8, overdueCount: 8, topTasks: TOP }), { title: 'Orion Pro' });
const row = (name: string, extra: Partial<ProjectRow> = {}): ProjectRow => ({
  key: name, name, group: 'Work', objectId: `obj-${name}`, clickup: null, signals: [], next: null, chip: null, detail: 'edited 2 days ago',
  overdue: 0, lastActivity: '2026-10-17T00:00:00.000Z', waiting: [], ...extra,
});
const orionRow = (extra: Partial<ProjectRow> = {}) => row('Orion Pro', {
  objectId: null, clickup: ORION, next: { key: 'APP-2509', text: 'Order samples', note: 'blocked' }, chip: { text: '8 overdue', late: true }, detail: null, overdue: 8, ...extra,
});

async function show(rows: ProjectRow[], openExternal = vi.fn(), withProjectType = true) {
  const ws = await store(withProjectType);
  render(<NavProvider><NavProbe /><WorkspaceProvider store={ws}><ProjectsSection rows={rows} openExternal={openExternal} /></WorkspaceProvider></NavProvider>);
  return { ws, openExternal };
}

describe('ProjectsSection', () => {
  it('groups Work, Personal, Unsorted, showing Unsorted only when it has rows', async () => {
    await show([row('A'), row('B', { group: 'Personal' })]);
    expect(screen.getByText('Work')).toBeInTheDocument();
    expect(screen.getByText('Personal')).toBeInTheDocument();
    expect(screen.queryByText('Unsorted')).toBeNull();
    expect(screen.getAllByText('edited 2 days ago')).toHaveLength(2);
  });

  it('names no group when every project sits in the same one', async () => {
    await show([row('A', { group: 'Unsorted' }), row('B', { group: 'Unsorted' })]);
    expect(screen.queryByText('Unsorted')).toBeNull();
    expect(screen.getByText('A')).toBeInTheDocument();
  });

  it('a row says what is next and one number', async () => {
    await show([orionRow()]);
    const r = screen.getByRole('button', { name: /orion pro/i });
    expect(within(r).getByText('8 overdue')).toBeInTheDocument();
    expect(within(r).getByText(/next:/)).toHaveTextContent('next: APP-2509 Order samples · blocked');
  });

  it('a row says how many people are waiting on it', async () => {
    await show([orionRow({ waiting: [feed('a1', askData(), { who: 'Tom' }), feed('a2', askData(), { who: 'Sam' })] })]);
    expect(screen.getByRole('button', { name: /orion pro/i })).toHaveTextContent(/· 2 waiting/);
  });

  it('an expanded ClickUp project lists who is waiting on it before its tasks; each opens its thread', async () => {
    const tom = feed('a1', askData({ askedAt: new Date(Date.now() - 50 * 3600e3).toISOString() }), { who: 'Tom', title: 'Confirm the knob', url: 'https://slack.com/t' });
    const { openExternal } = await show([orionRow({ waiting: [tom] })]);
    fireEvent.click(screen.getByRole('button', { name: /orion pro/i }));
    const list = screen.getByRole('region', { name: /orion pro in clickup/i });
    const person = within(list).getByRole('button', { name: /tom confirm the knob/i });
    expect(within(person).getByLabelText('waiting 2 days')).toBeInTheDocument();
    expect(within(list).getByText('Waiting on you').compareDocumentPosition(within(list).getByText('Order samples')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(person);
    expect(openExternal).toHaveBeenCalledWith('https://slack.com/t');
  });

  it('an Annoto project opens its page', async () => {
    captured = null;
    await show([row('Taxes', { objectId: 'p1' })]);
    fireEvent.click(screen.getByRole('button', { name: /taxes/i }));
    expect(captured).toEqual({ kind: 'object', objectId: 'p1' });
  });

  it('a ClickUp project expands to its top open tasks, each opening in ClickUp, and how many more there are', async () => {
    const { openExternal } = await show([orionRow()]);
    fireEvent.click(screen.getByRole('button', { name: /orion pro/i }));
    const list = screen.getByRole('region', { name: /orion pro in clickup/i });
    expect(within(list).getByText('Design review')).toBeInTheDocument();
    expect(within(list).getByText('+6 more in ClickUp')).toBeInTheDocument();
    fireEvent.click(within(list).getByRole('button', { name: /order samples/i }));
    expect(openExternal).toHaveBeenCalledWith('https://app.clickup.com/t/9');
  });

  it("names the project's own tracker, not always ClickUp", async () => {
    await show([orionRow({ clickup: { ...ORION, source: 'linear' } })]);
    fireEvent.click(screen.getByRole('button', { name: /orion pro/i }));
    const list = screen.getByRole('region', { name: /orion pro in linear/i });
    expect(within(list).getByText('+6 more in Linear')).toBeInTheDocument();
  });

  it('Escape closes the list and returns focus to the row', async () => {
    await show([orionRow()]);
    const trigger = screen.getByRole('button', { name: /orion pro/i });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('region', { name: /orion pro in clickup/i }), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: /orion pro in clickup/i })).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('"Track in Annoto" creates the project once and opens it, even on a double click', async () => {
    captured = null;
    const { ws } = await show([orionRow()]);
    fireEvent.click(screen.getByRole('button', { name: /orion pro/i }));
    const track = screen.getByRole('button', { name: /track in annoto/i });
    fireEvent.click(track);
    fireEvent.click(track);
    await waitFor(() => expect(captured?.kind).toBe('object'));
    await new Promise((r) => setTimeout(r, 50));
    const created = ws.getState().objects.filter((o) => o.title === 'Orion Pro');
    expect(created).toHaveLength(1);
    expect(captured).toEqual({ kind: 'object', objectId: created[0].id });
  });

  it('offers "Track in Annoto" only when there is a Project type', async () => {
    await show([orionRow()], vi.fn(), false);
    fireEvent.click(screen.getByRole('button', { name: /orion pro/i }));
    expect(screen.queryByRole('button', { name: /track in annoto/i })).toBeNull();
  });

  it('shows the 5 most pressing with "+N more", an overdue one of the last group among them', async () => {
    await show([...Array.from({ length: 9 }, (_, i) => row(`P${i}`)), row('Late', { group: 'Unsorted', overdue: 1 })]);
    expect(screen.getByRole('button', { name: /^Late/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^P8/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+5 more' }));
    expect(screen.getByRole('button', { name: /^P8/ })).toBeInTheDocument();
  });

  it('shows all when just one would be left out', async () => {
    await show(Array.from({ length: 6 }, (_, i) => row(`P${i}`)));
    expect(screen.getByRole('button', { name: /^P5/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
  });

  describe('nothing in motion', () => {
    it('without a Project type, one click adds it with the Area label that groups Work and Personal', async () => {
      const { ws } = await show([], vi.fn(), false);
      expect(document.querySelector('.an-empty')).toHaveTextContent('No Project type yetAdd one to see the projects you are working on.');
      fireEvent.click(screen.getByRole('button', { name: 'Add a Project type' }));
      await screen.findByRole('button', { name: 'New project' });
      const type = ws.getState().objectTypes.find((t) => t.name === 'Project');
      expect(type?.properties.find((d) => d.name === 'Area')?.choices).toEqual(['Work', 'Personal']);
      expect(document.querySelector('.an-empty')).toHaveTextContent('No projects yetNew project');
    });

    it('with the type but no project yet, "New project" creates one and opens it', async () => {
      const { ws } = await show([]);
      fireEvent.click(screen.getByRole('button', { name: 'New project' }));
      await waitFor(() => expect(captured?.kind).toBe('object'));
      const created = ws.getState().objects.find((o) => captured?.kind === 'object' && o.id === captured.objectId);
      expect(created?.typeId).toBe(ws.getState().objectTypes.find((t) => t.name === 'Project')?.id);
    });

    it('with projects that did not move lately, says so', async () => {
      const ws = await store();
      const typeId = ws.getState().objectTypes.find((t) => t.name === 'Project')!.id;
      await ws.getState().createObjectTitled('Old garden', typeId);
      render(<NavProvider><WorkspaceProvider store={ws}><ProjectsSection rows={[]} openExternal={vi.fn()} /></WorkspaceProvider></NavProvider>);
      expect(document.querySelector('.an-empty')).toHaveTextContent('No project moved in the last 14 days');
      expect(document.querySelector('.an-empty button')).toBeNull();
    });

    it('from the keyboard, adding the type moves focus on to "New project"', async () => {
      await show([], vi.fn(), false);
      const add = screen.getByRole('button', { name: 'Add a Project type' });
      add.focus();
      fireEvent.click(add);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New project' })));
    });
  });
});
