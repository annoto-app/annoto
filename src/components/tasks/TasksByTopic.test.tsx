import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import type { ProseMirrorJSON } from '../../types/domain';
import type { SortLevel } from '../../lib/collections/columnSort';
import { addDays, todayIso } from '../../lib/date/day';
import { createTestClient } from '../../lib/db/testClient';
import { createRepos } from '../../lib/db/index';
import { runMigrations } from '../../lib/db/migrations';
import { MeaningProvider } from '../../stores/MeaningContext';
import { NavProvider } from '../../stores/NavContext';
import type { MeaningState, MeaningStore } from '../../stores/useMeaningStore';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { CollectionRoute } from '../collection/CollectionRoute';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

const LONG_AGO = '2024-03-05';
const todos = (...texts: string[]): ProseMirrorJSON => ({
  type: 'doc',
  content: [{ type: 'taskList', content: texts.map((t) => ({ type: 'taskItem', attrs: { id: t, state: 'open', checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })) }],
});

async function setup(nearOf?: (ids: { kitchen: string; offsite: string }) => MeaningState['near'], sort: SortLevel[] = []) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const all = await repos.objectTypes.findAll();
  const [page, daily] = ['Page', 'Daily Note'].map((n) => all.find((t) => t.name === n)!.id);
  const project = (await repos.objectTypes.create({ name: 'Project', properties: [{ id: 's', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] }] })).id;
  const kitchen = (await repos.objects.create({ typeId: project, title: 'Kitchen renovation' })).id;
  const offsite = (await repos.objects.create({ typeId: page, title: 'Ideas for the offsite' })).id;
  const day = (await repos.objects.create({ typeId: daily, title: LONG_AGO })).id;
  await repos.objectDocs.save(day, todos('Measure the kitchen window', 'Book trains for the offsite', 'Find someone to move the sink', 'Buy stamps'));
  const store = createWorkspaceStore(repos, page);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  await store.getState().loadTasks();
  await store.getState().loadCollectionDefs();
  await store.getState().updateCollectionDef('tasks', { views: store.getState().collectionDefs.find((d) => d.id === 'tasks')!.views.map((v) => ({ ...v, sort })) });
  const meaning = nearOf ? createStore<Partial<MeaningState>>(() => ({ model: { state: 'ready', bytes: 0, have: 0 }, size: { notes: 3, bytes: 0 }, near: nearOf({ kitchen, offsite }) })) as unknown as MeaningStore : null;
  render(<MeaningProvider store={meaning}><WorkspaceProvider store={store}><NavProvider><CollectionRoute defId="tasks" /><Toaster /></NavProvider></WorkspaceProvider></MeaningProvider>);
  return { store, meaning, kitchen, offsite, day, doc: async () => JSON.stringify(await repos.objectDocs.get(day)) };
}
const heads = () => [...document.querySelectorAll('.topic__h')].map((h) => `${h.querySelector('.topic__name')!.textContent} ${h.querySelector('.app-count')!.textContent}`);
const openGroup = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const rowOf = (text: string) => screen.getByText(text).closest('li')!;

beforeEach(() => useToasts.setState({ toasts: [] }));

describe('what is overdue, by topic', () => {
  it('groups by project, offers a note for the unsure ones, and keeps the rest apart, folded', async () => {
    await setup();
    // The project itself has no date: it is not overdue.
    expect(heads()).toEqual(['Kitchen renovation 1', 'Suggestions 1', 'Without a note 2']);
    expect(document.querySelector('.app-agenda__h.ov')).toHaveTextContent('Overdue4');
    expect(rowOf('Measure the kitchen window')).toHaveTextContent(/months late$/);
    expect(screen.queryByText('Buy stamps')).toBeNull();
  });

  it('takes a suggestion by a link at the end of the to-do, and Undo takes the link back', async () => {
    const { offsite, doc } = await setup();
    const before = await doc();
    fireEvent.click(screen.getByRole('button', { name: 'File under Ideas for the offsite' }));
    await waitFor(() => expect(heads()).toEqual(['Kitchen renovation 1', 'Ideas for the offsite 1', 'Without a note 2']));
    expect(await doc()).toContain(offsite);
    expect(screen.getByText('Book trains for the offsite')).toBeInTheDocument(); // the group's name is not said again
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Undo/ })));
    await waitFor(() => expect(heads()).toContain('Suggestions 1'));
    expect(await doc()).toBe(before);
  });

  it('files under a note with a one-word title too: once, and it leaves the suggestions', async () => {
    const { store, doc } = await setup();
    await act(async () => { await store.getState().createObjectTitled('Stamps'); });
    expect(heads()).toEqual(['Kitchen renovation 1', 'Suggestions 2', 'Without a note 1']);
    fireEvent.click(screen.getByRole('button', { name: 'File under Stamps' }));
    await waitFor(() => expect(heads()).toEqual(['Kitchen renovation 1', 'Stamps 1', 'Suggestions 1', 'Without a note 1']));
    expect((await doc()).match(/wikilink/g)).toHaveLength(1);
  });

  it('moves the keyboard to the row that took the place of one just filed', async () => {
    await setup();
    screen.getByRole('button', { name: 'File under Ideas for the offsite' }).focus();
    fireEvent.click(document.activeElement!);
    await waitFor(() => expect(heads()).toContain('Ideas for the offsite 1'));
    await waitFor(() => expect(document.activeElement?.closest('li')).toHaveTextContent('Book trains for the offsite'));
  });

  it('lists a late Task object with no to-dos of its own as a row, not as a group of itself', async () => {
    const { store, kitchen } = await setup();
    const type = store.getState().objectTypes.find((t) => t.name === 'Project')!;
    await act(async () => {
      await store.getState().updateType(type.id, { properties: [...type.properties, { id: 'due', name: 'Due', kind: 'date' }] });
      const brochure = await store.getState().createObjectTitled('Brochure', type.id);
      for (const id of [brochure, kitchen]) await store.getState().setPropertyValue(id, 'due', LONG_AGO);
      await store.getState().loadTasks();
    });
    expect(heads()).toEqual(['Kitchen renovation 2', 'Suggestions 1', 'Without a note 2']);
    expect(rowOf('Brochure')).toHaveTextContent(/^Brochure\d+ months late$/);
    expect(within(rowOf('Brochure')).queryByRole('button', { name: 'File under…' })).toBeNull();
  });

  it('files one by hand under a note picked from a list', async () => {
    await setup();
    openGroup(/^Without a note/);
    fireEvent.click(within(rowOf('Buy stamps')).getByRole('button', { name: 'File under…' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Find a note' }), { target: { value: 'kit' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Find a note' }), { key: 'Enter' });
    await waitFor(() => expect(heads()).toContain('Kitchen renovation 2'));
  });

  it('asks by meaning for those no title points to, once each, and only offers what is near enough', async () => {
    const asked: string[] = [];
    await setup((ids) => async (question) => {
      asked.push(question);
      return question.includes('sink')
        ? [{ objectId: 'a-day', score: 0.6, pieces: [] }, { objectId: ids.kitchen, score: 0.41, pieces: [] }, { objectId: ids.offsite, score: 0.2, pieces: [] }]
        : [{ objectId: ids.kitchen, score: 0.27, pieces: [] }, { objectId: ids.offsite, score: 0.26, pieces: [] }];
    });
    await waitFor(() => expect(heads()).toEqual(['Kitchen renovation 1', 'Suggestions 2', 'Without a note 1']));
    expect(within(rowOf('Find someone to move the sink')).getByRole('button', { name: 'File under Kitchen renovation' })).toBeInTheDocument();
    expect(asked.sort()).toEqual(['Buy stamps', 'Find someone to move the sink']);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm all 2' }));
    await waitFor(() => expect(heads()).toEqual(['Kitchen renovation 2', 'Ideas for the offsite 1', 'Without a note 1']));
  });

  it('asks again by meaning once there are more notes to be near to', async () => {
    let asked = 0;
    const { meaning } = await setup(() => async () => { asked += 1; return []; });
    await waitFor(() => expect(asked).toBe(2));
    await act(async () => meaning!.setState({ size: { notes: 4, bytes: 0 } }));
    await waitFor(() => expect(asked).toBe(4));
  });

  it('shows the whole to-do when the person ended it with the name themselves', async () => {
    const { store } = await setup();
    await act(async () => { await store.getState().saveDoc(store.getState().tasks.find((t) => t.taskId === 'Buy stamps')!.objectId, todos('Plan the Kitchen renovation')); });
    expect(screen.getByText('Plan the Kitchen renovation')).toBeInTheDocument();
  });

  it('says so when Undo comes after the line was changed', async () => {
    const { store, day } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'File under Ideas for the offsite' }));
    await screen.findByText('Filed under Ideas for the offsite');
    await act(async () => { await store.getState().saveDoc(day, todos('Book trains and buses')); });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Undo/ })));
    expect(await screen.findByText(/A to-do changed since/)).toBeInTheDocument();
  });

  it.each<[string, SortLevel[], RegExp]>([
    ['the latest to slip first in a group', [], /^Buy stamps.*Find someone/],
    ["a group in the view's own sort, when it has one", [{ prop: 'title', dir: 'desc' }], /^Find someone.*Buy stamps/],
  ])('lists %s', async (_, sort, order) => {
    const { store } = await setup(undefined, sort);
    await act(async () => { await store.getState().setTaskDue([{ taskId: 'Buy stamps', date: addDays(todayIso(), -1) }]); });
    openGroup(/^Without a note/);
    expect([...document.querySelectorAll('.topic__rows')].at(-1)).toHaveTextContent(order);
  });

  it('lists what is for today apart, and counts only that beside the title', async () => {
    const { store } = await setup();
    await act(async () => { await store.getState().setTaskDue([{ taskId: 'Buy stamps', date: todayIso() }, { taskId: 'Find someone to move the sink', date: addDays(todayIso(), 2) }]); });
    expect(heads()).toEqual(['Kitchen renovation 1', 'Suggestions 1']);
    expect(document.querySelector('.app-topbar .app-count')).toHaveTextContent('1');
  });
});
